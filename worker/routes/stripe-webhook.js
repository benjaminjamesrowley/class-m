import {
  autoRefundPayment,
  reconcilePaidSubmission,
  recordCheckoutSession,
} from "../lib/payments.js";
import { jsonResponse, verifyStripeSignature } from "../lib/utils.js";

function extractPaymentIntentId(obj) {
  if (!obj) return "";
  const raw = obj.payment_intent;
  if (typeof raw === "string") return raw.trim();
  if (raw && typeof raw === "object" && raw.id) return String(raw.id).trim();
  return "";
}

async function resolveSubmissionForSession(env, session) {
  const metaSubId =
    session && session.metadata && session.metadata.submission_id
      ? String(session.metadata.submission_id).trim()
      : "";

  if (metaSubId) {
    const row = await env.DB.prepare("SELECT * FROM submissions WHERE id = ? LIMIT 1")
      .bind(metaSubId)
      .first();
    if (row) return { submission: row, submissionId: row.id };
  }

  const sessionId = String((session && session.id) || "").trim();
  if (sessionId) {
    try {
      const ledger = await env.DB.prepare(
        "SELECT submission_id FROM submission_checkout_sessions WHERE session_id = ? LIMIT 1"
      )
        .bind(sessionId)
        .first();
      if (ledger && ledger.submission_id) {
        const row = await env.DB.prepare("SELECT * FROM submissions WHERE id = ? LIMIT 1")
          .bind(ledger.submission_id)
          .first();
        if (row) return { submission: row, submissionId: row.id };
      }
    } catch {
      // Ignore if ledger table is absent
    }

    const bySession = await env.DB.prepare(
      "SELECT * FROM submissions WHERE stripe_session_id = ? LIMIT 1"
    )
      .bind(sessionId)
      .first();
    if (bySession) return { submission: bySession, submissionId: bySession.id };
  }

  return { submission: null, submissionId: metaSubId };
}

export async function handleStripeWebhook(request, env, { fetchImpl = fetch } = {}) {
  if (!env.DB || !env.STRIPE_WEBHOOK_SECRET) {
    return jsonResponse({ error: "Webhook not configured." }, 503);
  }

  const rawBody = await request.text();
  const sigHeader = request.headers.get("Stripe-Signature");
  const valid = await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET);

  if (!valid) {
    console.error(JSON.stringify({ event: "stripe_webhook_invalid_signature" }));
    return jsonResponse({ error: "Invalid Stripe signature." }, 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON." }, 400);
  }

  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");

  // 1. Payment completed (immediate card payment OR settled async payment)
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data && event.data.object;
    const sessionId = String((session && session.id) || "").trim();
    const paymentIntentId = extractPaymentIntentId(session);

    if (!session || session.payment_status !== "paid") {
      // Async payment still pending settlement (payment_status === 'unpaid'): record status only
      if (sessionId) {
        const { submissionId } = await resolveSubmissionForSession(env, session);
        await recordCheckoutSession(env, {
          sessionId,
          submissionId,
          status: session && session.status ? session.status : "complete",
          paymentIntentId,
          amountCents: Number((session && session.amount_total) || 0) || 0,
          currency: String((session && session.currency) || "usd").toLowerCase(),
        });
      }
      return jsonResponse({ received: true, awaitingPayment: true });
    }

    const { submission, submissionId } = await resolveSubmissionForSession(env, session);

    // Orphan payment: Stripe charged the user for a submission that does not exist in D1.
    // Err on the side of not charging anything -> auto-refund immediately!
    if (!submission) {
      const refundResult = await autoRefundPayment(env, {
        paymentIntentId,
        sessionId,
        submissionId,
        kind: "orphan",
        fetchImpl,
      });
      return jsonResponse({
        received: true,
        orphanAutoRefunded: refundResult.refunded,
      });
    }

    // Standard happy path: pending_payment -> paid
    if (submission.status === "pending_payment") {
      const result = await reconcilePaidSubmission(env, {
        submissionId: submission.id,
        session,
        siteUrl,
        sendConfirmation: true,
      });

      if (result.transitioned) {
        console.log(
          JSON.stringify({
            event: "stripe_payment_confirmed",
            submissionId: submission.id,
            stripeSessionId: sessionId,
            paymentIntentId,
            amountCents: result.amountCents,
          })
        );
        return jsonResponse({ received: true, transitioned: true });
      }

      // Transition raced with another concurrent webhook or resume check; re-read authoritative row
      const latest = await env.DB.prepare("SELECT * FROM submissions WHERE id = ? LIMIT 1")
        .bind(submission.id)
        .first();

      if (
        latest &&
        ((paymentIntentId && latest.stripe_payment_intent_id === paymentIntentId) ||
          latest.stripe_session_id === sessionId)
      ) {
        return jsonResponse({ received: true, alreadyProcessed: true });
      }

      // Another distinct payment already won -> auto-refund this second charge!
      const refundResult = await autoRefundPayment(env, {
        paymentIntentId,
        sessionId,
        submissionId: submission.id,
        kind: "duplicate",
        fetchImpl,
      });
      return jsonResponse({
        received: true,
        duplicateAutoRefunded: refundResult.refunded,
      });
    }

    // Submission was ALREADY paid, published, declined, or delisted.
    // Distinguish a harmless Stripe webhook retry of the SAME payment from a true SECOND charge.
    const samePaymentIntent = Boolean(
      paymentIntentId &&
        submission.stripe_payment_intent_id &&
        submission.stripe_payment_intent_id === paymentIntentId
    );
    const sameSession = Boolean(sessionId && submission.stripe_session_id === sessionId);

    if (samePaymentIntent || sameSession) {
      // Backfill payment_intent_id on legacy pre-migration rows if missing
      if (paymentIntentId && !submission.stripe_payment_intent_id) {
        await env.DB.prepare(
          `UPDATE submissions
           SET stripe_payment_intent_id = ?,
               amount_paid_cents = CASE WHEN amount_paid_cents = 0 THEN ? ELSE amount_paid_cents END,
               updated_at = datetime('now')
           WHERE id = ?`
        )
          .bind(paymentIntentId, Number(session.amount_total || 0) || 0, submission.id)
          .run();
      }
      await recordCheckoutSession(env, {
        sessionId,
        submissionId: submission.id,
        status: "paid",
        paymentIntentId,
        amountCents: Number(session.amount_total || 0) || 0,
        currency: String(session.currency || "usd").toLowerCase(),
      });
      return jsonResponse({ received: true, alreadyProcessed: true });
    }

    // TRUE DOUBLE CHARGE: a DIFFERENT session / payment_intent succeeded for an already-paid/promo submission!
    const refundResult = await autoRefundPayment(env, {
      paymentIntentId,
      sessionId,
      submissionId: submission.id,
      kind: "duplicate",
      fetchImpl,
    });
    return jsonResponse({
      received: true,
      duplicateAutoRefunded: refundResult.refunded,
    });
  }

  // 2. Session expired: update our ledger
  if (event.type === "checkout.session.expired") {
    const session = event.data && event.data.object;
    if (session && session.id) {
      const { submissionId } = await resolveSubmissionForSession(env, session);
      await recordCheckoutSession(env, {
        sessionId: session.id,
        submissionId,
        status: "expired",
      });
    }
    return jsonResponse({ received: true });
  }

  // 3. Refund recorded in Stripe (manual or automatic)
  if (event.type === "charge.refunded") {
    const charge = event.data && event.data.object;
    const piId = extractPaymentIntentId(charge);
    if (piId) {
      await env.DB.prepare(
        `UPDATE submissions
         SET payment_status_detail = 'refunded', updated_at = datetime('now')
         WHERE stripe_payment_intent_id = ?`
      )
        .bind(piId)
        .run();
      console.log(
        JSON.stringify({
          event: "stripe_charge_refunded",
          paymentIntentId: piId,
          amountRefunded: Number((charge && charge.amount_refunded) || 0) || 0,
        })
      );
    }
    return jsonResponse({ received: true });
  }

  // 4. Dispute / chargeback opened
  if (event.type === "charge.dispute.created") {
    const dispute = event.data && event.data.object;
    const piId = extractPaymentIntentId(dispute);
    if (piId) {
      await env.DB.prepare(
        `UPDATE submissions
         SET payment_status_detail = 'disputed', updated_at = datetime('now')
         WHERE stripe_payment_intent_id = ?`
      )
        .bind(piId)
        .run();
    }
    console.error(
      JSON.stringify({
        event: "stripe_dispute_created",
        paymentIntentId: piId,
        disputeId: dispute && dispute.id ? dispute.id : "",
        reason: dispute && dispute.reason ? dispute.reason : "",
      })
    );
    return jsonResponse({ received: true });
  }

  return jsonResponse({ received: true });
}
