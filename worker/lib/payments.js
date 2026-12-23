// Fail-closed payment orchestration designed to eliminate double charges:
// 1. At most ONE open Stripe Checkout Session per submission at any moment.
// 2. Always verify existing Stripe sessions before creating a new one; if Stripe cannot be
//    reached or an open session cannot be confirmed expired, fail closed (do NOT create a new session).
// 3. Reconcile already-paid sessions automatically so missed webhooks never lead to a second charge
//    or accidental deletion during cron cleanup.
// 4. Automatically refund any duplicate or orphan payment caught at webhook time.

import { sendSubmissionConfirmationEmail } from "./email.js";
import {
  createStripeCheckoutSession,
  expireCheckoutSession,
  refundPaymentIntent,
  retrieveCheckoutSession,
} from "./stripe.js";
import { parseJsonArray } from "./utils.js";

const REUSE_MIN_REMAINING_MS = 5 * 60 * 1000; // Reuse open session if >5 min left before expiry

function isRealStripeSessionId(value) {
  const s = String(value || "").trim();
  if (!s) return false;
  if (s.startsWith("promo:") || s === "seed") return false;
  return true;
}

function normalizePaymentIntentId(session) {
  if (!session || !session.payment_intent) return "";
  if (typeof session.payment_intent === "string") return session.payment_intent.trim();
  if (typeof session.payment_intent === "object" && session.payment_intent.id) {
    return String(session.payment_intent.id).trim();
  }
  return "";
}

function formatEpochSqlUtc(epochSeconds) {
  if (!Number.isFinite(Number(epochSeconds)) || Number(epochSeconds) <= 0) return null;
  return new Date(Number(epochSeconds) * 1000).toISOString().replace("T", " ").slice(0, 19);
}

export function normalizeClientDraftId(raw) {
  const cleaned = String(raw || "").trim();
  if (!cleaned || cleaned.length > 80) return "";
  if (!/^[a-zA-Z0-9_-]+$/.test(cleaned)) return "";
  return cleaned;
}

export async function computeSubmissionFingerprint({ email, title, markdown }) {
  const normEmail = String(email || "").trim().toLowerCase();
  const normTitle = String(title || "").trim().toLowerCase().replace(/\s+/g, " ");
  const normBody = String(markdown || "").trim().replace(/\r\n/g, "\n");
  const payload = `${normEmail}\n${normTitle}\n${normBody}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getKnownStripeSessionIds(env, submissionId, fallbackSessionId = "") {
  const ids = [];
  const seen = new Set();

  const add = (candidate) => {
    const clean = String(candidate || "").trim();
    if (!isRealStripeSessionId(clean) || seen.has(clean)) return;
    seen.add(clean);
    ids.push(clean);
  };

  if (env && env.DB && submissionId) {
    try {
      const { results } = await env.DB.prepare(
        `SELECT session_id FROM submission_checkout_sessions
         WHERE submission_id = ?
         ORDER BY created_at DESC`
      )
        .bind(submissionId)
        .all();
      for (const row of results || []) {
        add(row.session_id);
      }
    } catch {
      // Fall back to submissions.stripe_session_id if table doesn't exist yet
    }
  }

  add(fallbackSessionId);
  return ids;
}

export async function recordCheckoutSession(
  env,
  {
    sessionId,
    submissionId,
    attemptNumber = 1,
    status = "open",
    paymentIntentId = "",
    amountCents = 0,
    currency = "usd",
    checkoutUrl = "",
    expiresAt = null,
    refundId = "",
  }
) {
  if (!env || !env.DB || !isRealStripeSessionId(sessionId)) return;
  try {
    await env.DB.prepare(
      `INSERT INTO submission_checkout_sessions (
        session_id, submission_id, attempt_number, status, payment_intent_id,
        amount_cents, currency, checkout_url, expires_at, refund_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(session_id) DO UPDATE SET
        status = excluded.status,
        payment_intent_id = CASE WHEN excluded.payment_intent_id != '' THEN excluded.payment_intent_id ELSE submission_checkout_sessions.payment_intent_id END,
        amount_cents = CASE WHEN excluded.amount_cents > 0 THEN excluded.amount_cents ELSE submission_checkout_sessions.amount_cents END,
        currency = CASE WHEN excluded.currency != '' THEN excluded.currency ELSE submission_checkout_sessions.currency END,
        checkout_url = CASE WHEN excluded.checkout_url != '' THEN excluded.checkout_url ELSE submission_checkout_sessions.checkout_url END,
        expires_at = COALESCE(excluded.expires_at, submission_checkout_sessions.expires_at),
        refund_id = CASE WHEN excluded.refund_id != '' THEN excluded.refund_id ELSE submission_checkout_sessions.refund_id END,
        updated_at = datetime('now')`
    )
      .bind(
        String(sessionId).trim(),
        String(submissionId || "").trim(),
        Number(attemptNumber) || 1,
        String(status || "open"),
        String(paymentIntentId || "").trim(),
        Number(amountCents) || 0,
        String(currency || "usd").toLowerCase(),
        String(checkoutUrl || ""),
        expiresAt,
        String(refundId || "").trim()
      )
      .run();
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "checkout_session_ledger_write_failed",
        sessionId,
        submissionId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

export async function reconcilePaidSubmission(
  env,
  { submissionId, session, siteUrl, sendConfirmation = true }
) {
  const sessionId = String((session && session.id) || "").trim();
  const paymentIntentId = normalizePaymentIntentId(session);
  const amountCents = Number((session && session.amount_total) || 0) || 0;
  const currency = String((session && session.currency) || "usd").toLowerCase();

  await recordCheckoutSession(env, {
    sessionId,
    submissionId,
    status: "paid",
    paymentIntentId,
    amountCents,
    currency,
    checkoutUrl: (session && session.url) || "",
    expiresAt: formatEpochSqlUtc(session && session.expires_at),
  });

  const updateResult = await env.DB.prepare(
    `UPDATE submissions
     SET status = 'paid',
         stripe_session_id = ?,
         stripe_payment_intent_id = ?,
         amount_paid_cents = ?,
         currency = ?,
         payment_status_detail = 'paid',
         checkout_lock_until = NULL,
         updated_at = datetime('now')
     WHERE id = ? AND status = 'pending_payment'`
  )
    .bind(sessionId, paymentIntentId, amountCents, currency, submissionId)
    .run();

  const transitioned = Boolean(updateResult && updateResult.meta && updateResult.meta.changes > 0);

  if (transitioned && sendConfirmation) {
    try {
      const submission = await env.DB.prepare(
        `SELECT id, title, author_name, email, word_count, genres_json, rejected_by_json, promo_code
         FROM submissions
         WHERE id = ?`
      )
        .bind(submissionId)
        .first();

      if (submission && submission.email) {
        const resolvedSiteUrl = String(siteUrl || env.SITE_URL || "https://class-m-lit.com").replace(
          /\/+$/,
          ""
        );
        await sendSubmissionConfirmationEmail(env, {
          to: submission.email,
          authorName: submission.author_name,
          title: submission.title,
          submissionId: submission.id,
          wordCount: Number(submission.word_count) || 0,
          genres: parseJsonArray(submission.genres_json),
          rejectedBy: parseJsonArray(submission.rejected_by_json),
          promoCode: submission.promo_code || "",
          siteUrl: resolvedSiteUrl,
        });
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "submission_confirmation_email_failed",
          submissionId,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return { transitioned, sessionId, paymentIntentId, amountCents, currency };
}

/**
 * Inspects every Stripe session linked to a submission and guarantees at most ONE open
 * session can exist. Fails closed (never opens a new checkout session) whenever Stripe
 * state is uncertain or an existing open session cannot be confirmed expired.
 */
export async function verifyAndPrepareCheckout(
  env,
  {
    submission,
    title,
    email,
    feeCents,
    siteUrl,
    allowReuseOpen = true,
    fetchImpl = fetch,
    nowMs = Date.now(),
  }
) {
  if (!submission || !submission.id) {
    return { outcome: "invalid", error: "Missing submission record." };
  }

  if (submission.status === "paid" || submission.status === "published") {
    return { outcome: "already_paid", submission };
  }

  if (submission.status !== "pending_payment") {
    return { outcome: "closed", submission };
  }

  if (!env || !env.STRIPE_SECRET_KEY) {
    return { outcome: "stripe_unconfigured", error: "Server is missing STRIPE_SECRET_KEY." };
  }

  // 1. Inspect every prior Stripe session associated with this submission
  const knownSessionIds = await getKnownStripeSessionIds(
    env,
    submission.id,
    submission.stripe_session_id
  );

  const openSessions = [];

  for (const sessionId of knownSessionIds) {
    const check = await retrieveCheckoutSession(env, sessionId, { fetchImpl });
    if (!check.ok || !check.session) {
      console.error(
        JSON.stringify({
          event: "stripe_session_verify_failed_closed",
          submissionId: submission.id,
          sessionId,
          status: check.status,
          error: check.error,
        })
      );
      return {
        outcome: "uncertain_blocked",
        error:
          "We could not verify your existing checkout status with Stripe, so we did not start a new payment session to prevent any risk of double charging. Please try again in a minute.",
      };
    }

    const session = check.session;
    const piId = normalizePaymentIntentId(session);
    const amountCents = Number(session.amount_total || 0) || 0;
    const currency = String(session.currency || "usd").toLowerCase();

    if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
      await reconcilePaidSubmission(env, {
        submissionId: submission.id,
        session,
        siteUrl,
        sendConfirmation: true,
      });
      console.log(
        JSON.stringify({
          event: "stripe_session_reconciled_before_new_checkout",
          submissionId: submission.id,
          sessionId: session.id,
          paymentIntentId: piId,
        })
      );
      return { outcome: "already_paid", submission, sessionId: session.id };
    }

    if (session.status === "complete") {
      await recordCheckoutSession(env, {
        sessionId: session.id,
        submissionId: submission.id,
        status: "complete",
        paymentIntentId: piId,
        amountCents,
        currency,
        checkoutUrl: session.url || "",
        expiresAt: formatEpochSqlUtc(session.expires_at),
      });
      return {
        outcome: "payment_processing",
        submission,
        sessionId: session.id,
        error:
          "A payment for this submission is already processing. We did not start a new checkout so you cannot be charged twice.",
      };
    }

    await recordCheckoutSession(env, {
      sessionId: session.id,
      submissionId: submission.id,
      status: session.status || "expired",
      paymentIntentId: piId,
      amountCents,
      currency,
      checkoutUrl: session.url || "",
      expiresAt: formatEpochSqlUtc(session.expires_at),
    });

    if (session.status === "open") {
      openSessions.push(session);
    }
  }

  // 2. If an open session exists, either reuse it (expiring any extras) or expire all open sessions first
  if (openSessions.length > 0) {
    const primary = openSessions[0];
    const remainingMs = primary.expires_at
      ? Number(primary.expires_at) * 1000 - nowMs
      : REUSE_MIN_REMAINING_MS + 1;
    const canReusePrimary = Boolean(
      allowReuseOpen && primary.url && remainingMs > REUSE_MIN_REMAINING_MS
    );

    const sessionsToExpire = canReusePrimary ? openSessions.slice(1) : openSessions;

    for (const s of sessionsToExpire) {
      const expRes = await expireCheckoutSession(env, s.id, { fetchImpl });
      const latest = expRes.session;

      if (
        latest &&
        (latest.payment_status === "paid" || latest.payment_status === "no_payment_required")
      ) {
        await reconcilePaidSubmission(env, {
          submissionId: submission.id,
          session: latest,
          siteUrl,
          sendConfirmation: true,
        });
        return { outcome: "already_paid", submission, sessionId: latest.id };
      }

      if (latest && latest.status === "complete") {
        return {
          outcome: "payment_processing",
          submission,
          sessionId: latest.id,
          error:
            "A payment for this submission is already processing. We did not start a new checkout so you cannot be charged twice.",
        };
      }

      if (!expRes.ok || !latest || latest.status !== "expired") {
        console.error(
          JSON.stringify({
            event: "stripe_session_expire_failed_closed",
            submissionId: submission.id,
            sessionId: s.id,
            error: expRes.error,
          })
        );
        return {
          outcome: "uncertain_blocked",
          error:
            "We could not safely close your previous checkout session, so we did not open a second one to guarantee you cannot be double-charged. Please try again shortly.",
        };
      }

      await recordCheckoutSession(env, {
        sessionId: s.id,
        submissionId: submission.id,
        status: "expired",
        expiresAt: formatEpochSqlUtc(latest.expires_at),
      });
    }

    if (canReusePrimary) {
      await env.DB.prepare(
        "UPDATE submissions SET stripe_session_id = ?, checkout_lock_until = NULL, updated_at = datetime('now') WHERE id = ? AND status = 'pending_payment'"
      )
        .bind(primary.id, submission.id)
        .run();

      console.log(
        JSON.stringify({
          event: "stripe_checkout_reused_open_session",
          submissionId: submission.id,
          stripeSessionId: primary.id,
        })
      );

      return {
        outcome: "reuse_session",
        checkoutUrl: primary.url,
        sessionId: primary.id,
      };
    }
  }

  // 3. Acquire atomic D1 checkout lock so concurrent requests cannot race to create two Stripe sessions
  const lockRes = await env.DB.prepare(
    `UPDATE submissions
     SET checkout_lock_until = datetime('now', '+45 seconds'),
         updated_at = datetime('now')
     WHERE id = ?
       AND status = 'pending_payment'
       AND (checkout_lock_until IS NULL OR checkout_lock_until <= datetime('now'))`
  )
    .bind(submission.id)
    .run();

  const locked = Boolean(lockRes && lockRes.meta && lockRes.meta.changes === 1);
  if (!locked) {
    // Re-check status in case it transitioned to paid right before lock
    const refreshed = await env.DB.prepare("SELECT status FROM submissions WHERE id = ?")
      .bind(submission.id)
      .first();
    if (refreshed && (refreshed.status === "paid" || refreshed.status === "published")) {
      return { outcome: "already_paid", submission };
    }
    return {
      outcome: "checkout_in_progress",
      error:
        "A checkout session is already being prepared for this submission. Please wait a few seconds and try again.",
    };
  }

  let attempt = 1;
  try {
    // Derive attempt number from confirmed-expired sessions only, so a network timeout
    // during Stripe session creation reuses the EXACT same Idempotency-Key on retry
    // (Stripe returns the original session rather than creating a second payable session).
    let expiredCount = 0;
    try {
      const cntRow = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM submission_checkout_sessions
         WHERE submission_id = ? AND status = 'expired'`
      )
        .bind(submission.id)
        .first();
      expiredCount = Number(cntRow && cntRow.cnt) || 0;
    } catch {
      expiredCount = knownSessionIds.length;
    }
    attempt = expiredCount + 1;

    const idempotencyKey = `checkout:${submission.id}:v${attempt}`;
    const created = await createStripeCheckoutSession(
      env,
      {
        submissionId: submission.id,
        title,
        email,
        feeCents,
        siteUrl,
        idempotencyKey,
      },
      { fetchImpl }
    );

    if (!created.ok || !created.data || !created.data.url) {
      console.error(
        JSON.stringify({
          event: "stripe_checkout_failed",
          submissionId: submission.id,
          attempt,
          status: created.status,
          error: created.error || "unknown",
        })
      );
      return {
        outcome: "stripe_error",
        status: created.status || 502,
        error: "Could not initialize Stripe checkout.",
      };
    }

    await recordCheckoutSession(env, {
      sessionId: created.data.id,
      submissionId: submission.id,
      attemptNumber: attempt,
      status: created.data.status || "open",
      paymentIntentId: normalizePaymentIntentId(created.data),
      amountCents: Number(created.data.amount_total || feeCents) || feeCents,
      currency: String(created.data.currency || "usd").toLowerCase(),
      checkoutUrl: created.data.url,
      expiresAt: formatEpochSqlUtc(created.data.expires_at),
    });

    await env.DB.prepare(
      `UPDATE submissions
       SET stripe_session_id = ?,
           checkout_attempt_count = ?,
           checkout_lock_until = NULL,
           updated_at = datetime('now')
       WHERE id = ? AND status = 'pending_payment'`
    )
      .bind(created.data.id, attempt, submission.id)
      .run();

    return {
      outcome: "created_session",
      checkoutUrl: created.data.url,
      sessionId: created.data.id,
      attempt,
    };
  } finally {
    // Always release lock on unexpected exceptions so user isn't stuck for 45s
    await env.DB.prepare(
      "UPDATE submissions SET checkout_lock_until = NULL WHERE id = ? AND checkout_lock_until IS NOT NULL"
    )
      .bind(submission.id)
      .run()
      .catch(() => {});
  }
}

/**
 * Last-line-of-defense automatic refund when a duplicate charge or orphan payment
 * ever lands at the Stripe webhook.
 */
export async function autoRefundPayment(
  env,
  { paymentIntentId, sessionId, submissionId, kind = "duplicate", fetchImpl = fetch }
) {
  const cleanPi = String(paymentIntentId || "").trim();
  if (!cleanPi) {
    console.error(
      JSON.stringify({
        event: `stripe_${kind}_charge_missing_payment_intent`,
        submissionId,
        sessionId,
      })
    );
    return { refunded: false, error: "Missing payment_intent ID for automatic refund." };
  }

  const refundRes = await refundPaymentIntent(
    env,
    {
      paymentIntentId: cleanPi,
      reason: kind === "duplicate" ? "duplicate" : "requested_by_customer",
      idempotencyKey: `auto-refund:${kind}:${cleanPi}`,
      metadata: {
        submission_id: submissionId || "",
        checkout_session_id: sessionId || "",
        auto_refund_reason: kind,
      },
    },
    { fetchImpl }
  );

  if (refundRes.ok && refundRes.refund) {
    await recordCheckoutSession(env, {
      sessionId,
      submissionId: submissionId || "",
      status: kind === "duplicate" ? "refunded_duplicate" : "refunded_orphan",
      paymentIntentId: cleanPi,
      refundId: refundRes.refund.id || "",
    });
    console.error(
      JSON.stringify({
        event: `stripe_${kind}_charge_auto_refunded`,
        submissionId,
        sessionId,
        paymentIntentId: cleanPi,
        refundId: refundRes.refund.id,
      })
    );
    return { refunded: true, refundId: refundRes.refund.id };
  }

  await recordCheckoutSession(env, {
    sessionId,
    submissionId: submissionId || "",
    status: "refund_failed",
    paymentIntentId: cleanPi,
  });
  console.error(
    JSON.stringify({
      event: `stripe_${kind}_charge_refund_failed`,
      submissionId,
      sessionId,
      paymentIntentId: cleanPi,
      status: refundRes.status,
      error: refundRes.error,
    })
  );
  return { refunded: false, error: refundRes.error };
}

/**
 * Used by scheduled maintenance before deleting an abandoned `pending_payment` draft:
 * - Reconciles to `paid` if any associated Stripe session was actually paid (webhook missed).
 * - Expires any still-open Stripe session so an old tab can never pay for a deleted draft.
 * - Fails closed (skips deletion) if Stripe cannot be reached.
 */
export async function verifyDraftSafeToDelete(
  env,
  submission,
  { siteUrl, fetchImpl = fetch } = {}
) {
  const knownSessionIds = await getKnownStripeSessionIds(
    env,
    submission.id,
    submission.stripe_session_id
  );

  if (knownSessionIds.length === 0) {
    return { safeToDelete: true, action: "delete" };
  }

  if (!env || !env.STRIPE_SECRET_KEY) {
    return { safeToDelete: false, action: "skip_uncertain" };
  }

  for (const sessionId of knownSessionIds) {
    const check = await retrieveCheckoutSession(env, sessionId, { fetchImpl });
    if (!check.ok || !check.session) {
      return { safeToDelete: false, action: "skip_uncertain" };
    }

    const session = check.session;
    if (session.payment_status === "paid" || session.payment_status === "no_payment_required") {
      await reconcilePaidSubmission(env, {
        submissionId: submission.id,
        session,
        siteUrl,
        sendConfirmation: true,
      });
      return { safeToDelete: false, action: "reconciled_paid" };
    }

    if (session.status === "complete") {
      return { safeToDelete: false, action: "skip_processing" };
    }

    if (session.status === "open") {
      const exp = await expireCheckoutSession(env, session.id, { fetchImpl });
      const latest = exp.session;
      if (
        latest &&
        (latest.payment_status === "paid" || latest.payment_status === "no_payment_required")
      ) {
        await reconcilePaidSubmission(env, {
          submissionId: submission.id,
          session: latest,
          siteUrl,
          sendConfirmation: true,
        });
        return { safeToDelete: false, action: "reconciled_paid" };
      }
      if (!exp.ok || !latest || latest.status !== "expired") {
        return { safeToDelete: false, action: "skip_uncertain" };
      }
      await recordCheckoutSession(env, {
        sessionId: session.id,
        submissionId: submission.id,
        status: "expired",
        expiresAt: formatEpochSqlUtc(latest.expires_at),
      });
    }
  }

  return { safeToDelete: true, action: "delete" };
}
