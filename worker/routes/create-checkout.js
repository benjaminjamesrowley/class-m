import {
  countWords,
  getResumeSigningSecret,
  jsonResponse,
  slugify,
  verifyResumeToken,
} from "../lib/utils.js";
import { sendSubmissionConfirmationEmail } from "../lib/email.js";
import { syncFacetsForSubmission } from "../lib/facets.js";
import { escapeHtml } from "../lib/markdown.js";
import { normalizePublicationList } from "../lib/publications.js";
import {
  computeSubmissionFingerprint,
  normalizeClientDraftId,
  verifyAndPrepareCheckout,
  verifyDraftSafeToDelete,
} from "../lib/payments.js";

function renderResumeStatusPage({
  title,
  eyebrow,
  heading,
  body,
  ctaHref = "/submit/",
  ctaLabel = "GO TO SUBMISSION FORM →",
  status = 200,
}) {
  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)} — CLASS-M</title>
    <meta name="robots" content="noindex, nofollow">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
    <style>html,body{background-color:#050608;color:#e8e6df;margin:0;padding:0;}</style>
    <link rel="stylesheet" href="/css/styles.css">
  </head>
  <body>
    <main class="delisted-shell">
      <div class="delisted-card">
        <p class="eyebrow">${escapeHtml(eyebrow)}</p>
        <h1>${escapeHtml(heading)}</h1>
        <p>${escapeHtml(body)}</p>
        <a href="${escapeHtml(ctaHref)}" class="hud-btn hud-btn--accent" style="padding: 9px 16px;">
          ${escapeHtml(ctaLabel)}
        </a>
      </div>
    </main>
  </body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parsePromoCodes(raw) {
  return new Set(
    String(raw || "")
      .split(",")
      .map((code) => code.trim().toUpperCase())
      .filter(Boolean)
  );
}

function isUniqueConstraintError(err) {
  const msg = String((err && err.message) || err || "");
  return /UNIQUE constraint failed/i.test(msg);
}

async function generateUniqueStorySlug(env, title, submissionId, excludeId = "") {
  const baseSlug = slugify(title) || `star-${submissionId.slice(0, 8)}`;

  const isTaken = async (candidate) => {
    const row = excludeId
      ? await env.DB.prepare(
          `SELECT id FROM submissions
           WHERE slug = ? AND id != ? AND status IN ('pending_payment', 'paid', 'published', 'delisted')
           LIMIT 1`
        )
          .bind(candidate, excludeId)
          .first()
      : await env.DB.prepare(
          `SELECT id FROM submissions
           WHERE slug = ? AND status IN ('pending_payment', 'paid', 'published', 'delisted')
           LIMIT 1`
        )
          .bind(candidate)
          .first();
    return Boolean(row);
  };

  if (!(await isTaken(baseSlug))) {
    return baseSlug;
  }

  const shortCandidate = `${baseSlug}-${submissionId.slice(0, 4)}`;
  if (!(await isTaken(shortCandidate))) {
    return shortCandidate;
  }

  return `${baseSlug}-${submissionId.slice(0, 8)}`;
}

async function readJsonWithSizeLimit(request, maxBytes) {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false, reason: "payload_too_large" };
    }
  }

  let rawText = "";
  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, reason: "payload_too_large" };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, reason: "invalid_json" };
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder().decode(merged);
  } else {
    try {
      rawText = await request.text();
    } catch {
      return { ok: false, reason: "invalid_json" };
    }
    if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
      return { ok: false, reason: "payload_too_large" };
    }
  }

  try {
    const body = JSON.parse(rawText);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { ok: false, reason: "invalid_json" };
    }
    return { ok: true, body };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}

async function findExistingActiveSubmission(env, { clientDraftId, fingerprint, email, title }) {
  if (clientDraftId && fingerprint) {
    const exact = await env.DB.prepare(
      `SELECT * FROM submissions
       WHERE (client_draft_id = ? OR submission_fingerprint = ?)
         AND status IN ('pending_payment', 'paid', 'published')
       ORDER BY CASE WHEN status = 'published' THEN 0 WHEN status = 'paid' THEN 1 ELSE 2 END, created_at DESC
       LIMIT 1`
    )
      .bind(clientDraftId, fingerprint)
      .first();
    if (exact) return exact;
  } else if (clientDraftId) {
    const byDraft = await env.DB.prepare(
      `SELECT * FROM submissions
       WHERE client_draft_id = ?
         AND status IN ('pending_payment', 'paid', 'published')
       ORDER BY CASE WHEN status = 'published' THEN 0 WHEN status = 'paid' THEN 1 ELSE 2 END, created_at DESC
       LIMIT 1`
    )
      .bind(clientDraftId)
      .first();
    if (byDraft) return byDraft;
  } else if (fingerprint) {
    const byFp = await env.DB.prepare(
      `SELECT * FROM submissions
       WHERE submission_fingerprint = ?
         AND status IN ('pending_payment', 'paid', 'published')
       ORDER BY CASE WHEN status = 'published' THEN 0 WHEN status = 'paid' THEN 1 ELSE 2 END, created_at DESC
       LIMIT 1`
    )
      .bind(fingerprint)
      .first();
    if (byFp) return byFp;
  }

  // Also check if this author already has an open pending_payment draft for the exact same title
  // (e.g. opened a fresh browser tab without sessionStorage and edited a typo in the story).
  const byEmailTitle = await env.DB.prepare(
    `SELECT * FROM submissions
     WHERE email = ? AND LOWER(TRIM(title)) = LOWER(TRIM(?)) AND status = 'pending_payment'
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(email, title)
    .first();

  return byEmailTitle || null;
}

function alreadyPaidJsonResponse(existing, siteUrl) {
  if (existing && existing.status === "published") {
    return jsonResponse({
      alreadyPaid: true,
      alreadyPublished: true,
      submissionId: existing.id,
      redirectUrl: `${siteUrl}/story/${encodeURIComponent(existing.slug)}/`,
      message:
        "This story has already been submitted and published — you have not been charged again.",
    });
  }
  return jsonResponse({
    alreadyPaid: true,
    submissionId: existing ? existing.id : "",
    redirectUrl: `${siteUrl}/submit/?status=success`,
    message:
      "Payment for this story has already been received and it is in our editorial queue. You have not been charged again.",
  });
}

async function handleCheckoutOutcomeForApi(prep, { submission, siteUrl }) {
  if (prep.outcome === "already_paid") {
    return alreadyPaidJsonResponse(submission, siteUrl);
  }
  if (prep.outcome === "payment_processing") {
    return jsonResponse({ error: prep.error, submissionId: submission.id }, 409);
  }
  if (prep.outcome === "checkout_in_progress") {
    return jsonResponse({ error: prep.error, submissionId: submission.id }, 409);
  }
  if (prep.outcome === "uncertain_blocked") {
    return jsonResponse({ error: prep.error, submissionId: submission.id }, 503);
  }
  if (prep.outcome === "stripe_unconfigured") {
    return jsonResponse({ error: prep.error }, 503);
  }
  if (prep.outcome === "stripe_error") {
    return jsonResponse({ error: prep.error || "Could not initialize Stripe checkout." }, 502);
  }
  if (prep.outcome === "reuse_session" || prep.outcome === "created_session") {
    console.log(
      JSON.stringify({
        event:
          prep.outcome === "reuse_session"
            ? "submission_checkout_reused"
            : "submission_checkout_initialized",
        submissionId: submission.id,
        stripeSessionId: prep.sessionId,
      })
    );
    return jsonResponse({
      checkoutUrl: prep.checkoutUrl,
      submissionId: submission.id,
      reusedSession: prep.outcome === "reuse_session",
    });
  }
  return jsonResponse({ error: prep.error || "Could not prepare checkout." }, 500);
}

export async function handleCreateCheckout(request, env, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const maxWords = Number(env.MAX_WORD_COUNT) || 1000;
  const maxChars = Number(env.MAX_CHAR_COUNT) || 10000;
  const minRejections = Number(env.MIN_REJECTIONS) || 3;
  const feeCents = Number(env.SUBMISSION_FEE_CENTS) || 300;
  const maxPayloadBytes = Math.max(32768, maxChars * 4 + 16384);

  const parsed = await readJsonWithSizeLimit(request, maxPayloadBytes);
  if (!parsed.ok) {
    if (parsed.reason === "payload_too_large") {
      return jsonResponse(
        {
          error: `Submission payload is too large. Stories must be ${maxChars.toLocaleString()} characters or fewer.`,
        },
        413
      );
    }
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }
  const body = parsed.body;

  const title = String(body.title || "").trim();
  const authorName = String(body.authorName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const authorBio = String(body.authorBio || "").trim();
  const authorWebsite = String(body.authorWebsite || "").trim();
  const genres = Array.isArray(body.genres)
    ? body.genres.map((g) => String(g).trim()).filter(Boolean)
    : [];
  const rejectedBy = normalizePublicationList(body.rejectedBy);
  const suggestedPublications = normalizePublicationList(body.suggestedPublications);
  const markdown = String(body.markdown || "").trim();
  const referralSource = String(body.referralSource || "").trim().slice(0, 100);
  const referralDetail = String(body.referralDetail || "").trim().slice(0, 140);
  const rawPromoCode = String(body.promoCode || "").trim().toUpperCase();
  const clientDraftId = normalizeClientDraftId(body.clientDraftId);

  if (!title) return jsonResponse({ error: "Story title is required." }, 400);
  if (title.length > 140) {
    return jsonResponse({ error: "Story title must be 140 characters or fewer." }, 400);
  }
  if (!authorName) return jsonResponse({ error: "Author name is required." }, 400);
  if (authorName.length > 100) {
    return jsonResponse({ error: "Author name must be 100 characters or fewer." }, 400);
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: "A valid email address is required." }, 400);
  }
  if (authorBio.length > 280) {
    return jsonResponse({ error: "Author bio must be 280 characters or fewer." }, 400);
  }
  if (authorWebsite.length > 300) {
    return jsonResponse({ error: "Author website URL must be 300 characters or fewer." }, 400);
  }
  if (genres.length < 1 || genres.length > 3) {
    return jsonResponse({ error: "Select between 1 and 3 genres." }, 400);
  }
  if (rejectedBy.length < minRejections) {
    return jsonResponse({ error: `Select at least ${minRejections} rejection venues.` }, 400);
  }
  if (rejectedBy.length > 50 || rejectedBy.some((v) => v.length > 120)) {
    return jsonResponse({ error: "Rejection venues list exceeds allowed length." }, 400);
  }
  if (suggestedPublications.length > 50 || suggestedPublications.some((v) => v.length > 120)) {
    return jsonResponse({ error: "Suggested publications list exceeds allowed length." }, 400);
  }
  if (rawPromoCode.length > 40) {
    return jsonResponse(
      {
        error:
          "Invalid promo code. Clear the promo code field to proceed with checkout, or check your spelling.",
      },
      400
    );
  }
  if (!markdown) {
    return jsonResponse({ error: "Story text is required." }, 400);
  }
  if (markdown.length > maxChars) {
    return jsonResponse(
      {
        error: `Story exceeds the ${maxChars.toLocaleString()}-character limit (${markdown.length.toLocaleString()} characters).`,
      },
      400
    );
  }

  const wordCount = countWords(markdown);
  if (wordCount < 1) {
    return jsonResponse({ error: "Story text is required." }, 400);
  }
  if (wordCount > maxWords) {
    return jsonResponse(
      { error: `Story exceeds the ${maxWords}-word limit (${wordCount} words).` },
      400
    );
  }
  if (!body.rightsConfirmed || !body.feeConfirmed) {
    return jsonResponse({ error: "You must confirm rights and the submission terms." }, 400);
  }

  if (!env.DB) {
    return jsonResponse({ error: "Server is missing D1 database binding (DB)." }, 503);
  }

  // Validate optional promo code before touching Stripe
  let appliedPromoCode = "";
  if (rawPromoCode) {
    const validCodes = parsePromoCodes(env.PROMO_CODES);
    if (!validCodes.has(rawPromoCode)) {
      return jsonResponse(
        {
          error:
            "Invalid promo code. Clear the promo code field to proceed with checkout, or check your spelling.",
        },
        400
      );
    }
    appliedPromoCode = rawPromoCode;
  }

  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
  const fingerprint = await computeSubmissionFingerprint({ email, title, markdown });

  // 1. Check whether this exact story / draft already exists in an active state
  let existing = await findExistingActiveSubmission(env, {
    clientDraftId,
    fingerprint,
    email,
    title,
  });

  if (existing) {
    if (existing.status === "paid" || existing.status === "published") {
      return alreadyPaidJsonResponse(existing, siteUrl);
    }

    if (existing.status === "pending_payment") {
      // Converting an existing pending_payment draft to a promo code:
      // first verify with Stripe that it wasn't already paid, and expire any open Stripe session
      // so the author cannot accidentally pay in another tab!
      if (appliedPromoCode) {
        const safety = await verifyDraftSafeToDelete(env, existing, { siteUrl, fetchImpl });
        if (safety.action === "reconciled_paid") {
          return alreadyPaidJsonResponse(existing, siteUrl);
        }
        if (!safety.safeToDelete) {
          return jsonResponse(
            {
              error:
                "We could not safely close your existing Stripe checkout session before applying the promo code. Please wait a minute and try again so you cannot be charged.",
            },
            503
          );
        }

        const nextSlug =
          String(existing.title || "").trim() === title
            ? existing.slug
            : await generateUniqueStorySlug(env, title, existing.id, existing.id);

        const promoUpdate = await env.DB.prepare(
          `UPDATE submissions
           SET status = 'paid',
               title = ?, slug = ?, author_name = ?, email = ?, author_bio = ?, author_website = ?,
               genres_json = ?, rejected_by_json = ?, suggested_publications_json = ?,
               word_count = ?, markdown = ?, referral_source = ?, referral_detail = ?,
               promo_code = ?, stripe_session_id = ?, payment_status_detail = 'promo',
               submission_fingerprint = ?,
               client_draft_id = CASE WHEN ? != '' THEN ? ELSE client_draft_id END,
               checkout_lock_until = NULL,
               updated_at = datetime('now')
           WHERE id = ? AND status = 'pending_payment'`
        )
          .bind(
            title,
            nextSlug,
            authorName,
            email,
            authorBio,
            authorWebsite,
            JSON.stringify(genres),
            JSON.stringify(rejectedBy),
            JSON.stringify(suggestedPublications),
            wordCount,
            markdown,
            referralSource,
            referralDetail,
            appliedPromoCode,
            `promo:${appliedPromoCode}`,
            fingerprint,
            clientDraftId,
            clientDraftId,
            existing.id
          )
          .run();

        if (!promoUpdate || !promoUpdate.meta || promoUpdate.meta.changes === 0) {
          return alreadyPaidJsonResponse(existing, siteUrl);
        }

        await syncFacetsForSubmission(env, existing.id, { genres, rejectedBy });

        let emailResult = null;
        try {
          emailResult = await sendSubmissionConfirmationEmail(env, {
            to: email,
            authorName,
            title,
            submissionId: existing.id,
            wordCount,
            genres,
            rejectedBy,
            promoCode: appliedPromoCode,
            siteUrl,
          });
        } catch (err) {
          emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
        }

        return jsonResponse({
          freeSubmission: true,
          redirectUrl: `${siteUrl}/submit/?status=success&promo=1`,
          submissionId: existing.id,
          emailResult,
        });
      }

      // Standard Stripe Checkout on an existing pending_payment draft:
      // Reuse existing open session if title/email are unchanged; otherwise confirm it's expired first.
      const allowReuseOpen =
        String(existing.title || "").trim() === title &&
        String(existing.email || "").trim().toLowerCase() === email;

      const prep = await verifyAndPrepareCheckout(env, {
        submission: existing,
        title,
        email,
        feeCents,
        siteUrl,
        allowReuseOpen,
        fetchImpl,
        nowMs,
      });

      if (prep.outcome === "reuse_session" || prep.outcome === "created_session") {
        // Persist ALL latest edits (including corrected email and updated slug if title changed!) while still pending_payment
        try {
          const nextSlug =
            String(existing.title || "").trim() === title
              ? existing.slug
              : await generateUniqueStorySlug(env, title, existing.id, existing.id);

          await env.DB.prepare(
            `UPDATE submissions
             SET title = ?, slug = ?, author_name = ?, email = ?, author_bio = ?, author_website = ?,
                 genres_json = ?, rejected_by_json = ?, suggested_publications_json = ?,
                 word_count = ?, markdown = ?, referral_source = ?, referral_detail = ?,
                 submission_fingerprint = ?,
                 client_draft_id = CASE WHEN ? != '' THEN ? ELSE client_draft_id END,
                 updated_at = datetime('now')
             WHERE id = ? AND status = 'pending_payment'`
          )
            .bind(
              title,
              nextSlug,
              authorName,
              email,
              authorBio,
              authorWebsite,
              JSON.stringify(genres),
              JSON.stringify(rejectedBy),
              JSON.stringify(suggestedPublications),
              wordCount,
              markdown,
              referralSource,
              referralDetail,
              fingerprint,
              clientDraftId,
              clientDraftId,
              existing.id
            )
            .run();
          await syncFacetsForSubmission(env, existing.id, { genres, rejectedBy });
        } catch (err) {
          if (!isUniqueConstraintError(err)) {
            console.error(
              JSON.stringify({
                event: "draft_update_warning",
                submissionId: existing.id,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          }
        }
      }

      return handleCheckoutOutcomeForApi(prep, { submission: existing, siteUrl });
    }
  }

  // 2. Brand-new submission
  const submissionId = crypto.randomUUID();
  const slug = await generateUniqueStorySlug(env, title, submissionId);

  const existingAuthor = await env.DB.prepare(
    "SELECT author_id FROM submissions WHERE email = ? ORDER BY created_at DESC LIMIT 1"
  )
    .bind(email)
    .first();

  const authorId =
    (existingAuthor && existingAuthor.author_id) ||
    slugify(authorName) ||
    `author-${submissionId.slice(0, 6)}`;

  // Free submission via valid promo code -> skip Stripe and land directly in /admin queue
  if (appliedPromoCode) {
    try {
      await env.DB.prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          author_bio, author_website, genres_json, rejected_by_json,
          suggested_publications_json, word_count, markdown,
          referral_source, referral_detail, promo_code, stripe_session_id,
          payment_status_detail, client_draft_id, submission_fingerprint
        ) VALUES (?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'promo', ?, ?)`
      )
        .bind(
          submissionId,
          title,
          slug,
          authorId,
          authorName,
          email,
          authorBio,
          authorWebsite,
          JSON.stringify(genres),
          JSON.stringify(rejectedBy),
          JSON.stringify(suggestedPublications),
          wordCount,
          markdown,
          referralSource,
          referralDetail,
          appliedPromoCode,
          `promo:${appliedPromoCode}`,
          clientDraftId,
          fingerprint
        )
        .run();
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        const winner = await findExistingActiveSubmission(env, {
          clientDraftId,
          fingerprint,
          email,
          title,
        });
        if (winner && (winner.status === "paid" || winner.status === "published")) {
          return alreadyPaidJsonResponse(winner, siteUrl);
        }
      }
      throw err;
    }

    await syncFacetsForSubmission(env, submissionId, { genres, rejectedBy });

    let emailResult = null;
    try {
      emailResult = await sendSubmissionConfirmationEmail(env, {
        to: email,
        authorName,
        title,
        submissionId,
        wordCount,
        genres,
        rejectedBy,
        promoCode: appliedPromoCode,
        siteUrl,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "promo_confirmation_email_failed",
          submissionId,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
    }

    console.log(
      JSON.stringify({
        event: "submission_created_promo",
        submissionId,
        promoCode: appliedPromoCode,
        wordCount,
      })
    );

    return jsonResponse({
      freeSubmission: true,
      redirectUrl: `${siteUrl}/submit/?status=success&promo=1`,
      submissionId,
      emailResult,
    });
  }

  // Standard Stripe Checkout flow: ALWAYS insert D1 row FIRST before calling Stripe!
  if (!env.STRIPE_SECRET_KEY) {
    return jsonResponse({ error: "Server is missing STRIPE_SECRET_KEY." }, 503);
  }

  try {
    await env.DB.prepare(
      `INSERT INTO submissions (
        id, status, title, slug, author_id, author_name, email,
        author_bio, author_website, genres_json, rejected_by_json,
        suggested_publications_json, word_count, markdown,
        referral_source, referral_detail, promo_code, stripe_session_id,
        client_draft_id, submission_fingerprint
      ) VALUES (?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, ?, ?)`
    )
      .bind(
        submissionId,
        title,
        slug,
        authorId,
        authorName,
        email,
        authorBio,
        authorWebsite,
        JSON.stringify(genres),
        JSON.stringify(rejectedBy),
        JSON.stringify(suggestedPublications),
        wordCount,
        markdown,
        referralSource,
        referralDetail,
        clientDraftId,
        fingerprint
      )
      .run();
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      // Concurrent millisecond race: another request just created the active row for this exact draft/story.
      const winner = await findExistingActiveSubmission(env, {
        clientDraftId,
        fingerprint,
        email,
        title,
      });
      if (winner) {
        if (winner.status === "paid" || winner.status === "published") {
          return alreadyPaidJsonResponse(winner, siteUrl);
        }
        const prep = await verifyAndPrepareCheckout(env, {
          submission: winner,
          title,
          email,
          feeCents,
          siteUrl,
          allowReuseOpen: true,
          fetchImpl,
          nowMs,
        });
        return handleCheckoutOutcomeForApi(prep, { submission: winner, siteUrl });
      }
    }
    throw err;
  }

  await syncFacetsForSubmission(env, submissionId, { genres, rejectedBy });

  const inserted = {
    id: submissionId,
    status: "pending_payment",
    title,
    slug,
    email,
    stripe_session_id: null,
  };

  const prep = await verifyAndPrepareCheckout(env, {
    submission: inserted,
    title,
    email,
    feeCents,
    siteUrl,
    allowReuseOpen: true,
    fetchImpl,
    nowMs,
  });

  return handleCheckoutOutcomeForApi(prep, { submission: inserted, siteUrl });
}

export async function handleResumeCheckout(
  request,
  env,
  { fetchImpl = fetch, nowMs = Date.now() } = {}
) {
  if (!env.DB) {
    return renderResumeStatusPage({
      title: "Service Unavailable",
      eyebrow: "TELEMETRY OFFLINE // 503",
      heading: "Temporarily Unavailable",
      body: "Our submission database is momentarily unavailable. Please try again in a few minutes.",
      status: 503,
    });
  }

  const url = new URL(request.url);
  const submissionId = String(url.searchParams.get("id") || "").trim();
  const sig = String(url.searchParams.get("sig") || "").trim();
  const secret = getResumeSigningSecret(env);

  if (!submissionId || !sig || !(await verifyResumeToken(submissionId, sig, secret))) {
    return renderResumeStatusPage({
      title: "Invalid Checkout Link",
      eyebrow: "SIGNAL INVALID // 400",
      heading: "This Resume Link Is Invalid",
      body: "We could not verify this payment link. You can start a fresh submission on our submit page.",
      status: 400,
    });
  }

  const row = await env.DB.prepare(
    "SELECT id, status, title, slug, email, stripe_session_id FROM submissions WHERE id = ? LIMIT 1"
  )
    .bind(submissionId)
    .first();

  if (!row) {
    return renderResumeStatusPage({
      title: "Draft Expired",
      eyebrow: "DRAFT REMOVED // 410",
      heading: "This Unfinished Draft Has Expired",
      body: "Unfinished drafts are automatically deleted after 9 days. If you would still like to submit your story, you can start a fresh submission anytime.",
      status: 410,
    });
  }

  if (row.status === "published") {
    return renderResumeStatusPage({
      title: "Already Published",
      eyebrow: "STAR LIVE",
      heading: "Your Story Is Already Live!",
      body: `"${row.title}" has already been submitted and published to the CLASS-M starfield.`,
      ctaHref: `/story/${encodeURIComponent(row.slug)}/`,
      ctaLabel: "VIEW YOUR STAR ✦",
      status: 200,
    });
  }

  if (row.status === "paid") {
    return renderResumeStatusPage({
      title: "Already Submitted",
      eyebrow: "QUEUED FOR REVIEW",
      heading: "Payment Already Received",
      body: `"${row.title}" is already in our editorial queue—no further payment is needed.`,
      ctaHref: "/",
      ctaLabel: "EXPLORE THE STARFIELD →",
      status: 200,
    });
  }

  if (row.status !== "pending_payment") {
    return renderResumeStatusPage({
      title: "Submission Closed",
      eyebrow: "STATUS UPDATE",
      heading: "This Submission Is No Longer Open",
      body: "This submission has already been processed and can no longer be resumed.",
      ctaHref: "/submit/",
      ctaLabel: "SUBMIT ANOTHER STORY →",
      status: 410,
    });
  }

  if (!env.STRIPE_SECRET_KEY) {
    return renderResumeStatusPage({
      title: "Checkout Unavailable",
      eyebrow: "CHECKOUT OFFLINE // 503",
      heading: "Checkout Temporarily Unavailable",
      body: "Payment checkout is currently unavailable. Please try again shortly or email admin@class-m-lit.com.",
      status: 503,
    });
  }

  const feeCents = Number(env.SUBMISSION_FEE_CENTS) || 300;
  const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, "");

  const prep = await verifyAndPrepareCheckout(env, {
    submission: row,
    title: row.title,
    email: row.email,
    feeCents,
    siteUrl,
    allowReuseOpen: true,
    fetchImpl,
    nowMs,
  });

  if (prep.outcome === "already_paid") {
    return renderResumeStatusPage({
      title: "Already Submitted",
      eyebrow: "QUEUED FOR REVIEW",
      heading: "Payment Already Received",
      body: `"${row.title}" has already been paid for and is in our editorial queue—no further payment is needed.`,
      ctaHref: "/",
      ctaLabel: "EXPLORE THE STARFIELD →",
      status: 200,
    });
  }

  if (prep.outcome === "payment_processing") {
    return renderResumeStatusPage({
      title: "Payment Processing",
      eyebrow: "PAYMENT IN PROGRESS",
      heading: "Your Payment Is Already Processing",
      body: `We found a payment already processing for "${row.title}". We did not start a new checkout so you cannot be charged twice.`,
      ctaHref: "/",
      ctaLabel: "EXPLORE THE STARFIELD →",
      status: 200,
    });
  }

  if (prep.outcome === "checkout_in_progress") {
    return renderResumeStatusPage({
      title: "Checkout Opening",
      eyebrow: "CHECKOUT IN PROGRESS // 409",
      heading: "Your Checkout Is Already Opening",
      body: "A payment session is already being prepared for this draft. Please wait a few seconds and refresh this page if you were not redirected.",
      ctaHref: request.url,
      ctaLabel: "TRY AGAIN →",
      status: 409,
    });
  }

  if (prep.outcome === "uncertain_blocked") {
    return renderResumeStatusPage({
      title: "Payment Verification Paused",
      eyebrow: "SAFEGUARD ACTIVE // 503",
      heading: "Could Not Verify Previous Checkout",
      body: "We could not verify your existing checkout status with Stripe, so we did not open a new payment page to guarantee you cannot be charged twice. Please try this link again in a minute, or email admin@class-m-lit.com.",
      ctaHref: request.url,
      ctaLabel: "RETRY RESUME LINK →",
      status: 503,
    });
  }

  if (prep.outcome === "reuse_session" || prep.outcome === "created_session") {
    console.log(
      JSON.stringify({
        event:
          prep.outcome === "reuse_session"
            ? "submission_checkout_resumed_existing"
            : "submission_checkout_resumed_new",
        submissionId: row.id,
        stripeSessionId: prep.sessionId,
      })
    );
    return Response.redirect(prep.checkoutUrl, 303);
  }

  return renderResumeStatusPage({
    title: "Checkout Error",
    eyebrow: "CHECKOUT ERROR // 502",
    heading: "Could Not Open Stripe Checkout",
    body: "We hit a snag starting a payment session. You have not been charged. Please try this link again in a moment, or email admin@class-m-lit.com.",
    status: 502,
  });
}
