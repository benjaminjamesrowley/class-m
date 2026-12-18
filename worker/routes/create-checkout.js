import {
  countWords,
  getResumeSigningSecret,
  jsonResponse,
  slugify,
  verifyResumeToken,
} from "../lib/utils.js";
import { sendSubmissionConfirmationEmail } from "../lib/email.js";
import { escapeHtml } from "../lib/markdown.js";

function renderResumeStatusPage({ title, eyebrow, heading, body, ctaHref = "/submit/", ctaLabel = "GO TO SUBMISSION FORM →", status = 200 }) {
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

async function createStripeCheckoutSession(env, { submissionId, title, email, feeCents, siteUrl }) {
  const formBody = new URLSearchParams({
    mode: "payment",
    customer_email: email,
    success_url: `${siteUrl}/submit/?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl}/submit/?status=cancelled`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(feeCents),
    "line_items[0][price_data][product_data][name]": `Class-M Story Submission: ${title}`,
    "line_items[0][price_data][product_data][description]": "Non-refundable Class-M story submission fee",
    "metadata[submission_id]": submissionId,
  });

  const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formBody.toString(),
  });

  const stripeData = await stripeRes.json();
  return { ok: stripeRes.ok, status: stripeRes.status, data: stripeData };
}

function parsePromoCodes(raw) {
  return new Set(
    String(raw || "")
      .split(",")
      .map((code) => code.trim().toUpperCase())
      .filter(Boolean)
  );
}

export async function handleCreateCheckout(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  const maxWords = Number(env.MAX_WORD_COUNT) || 1000;
  const minRejections = Number(env.MIN_REJECTIONS) || 3;
  const feeCents = Number(env.SUBMISSION_FEE_CENTS) || 300;

  const title = String(body.title || "").trim();
  const authorName = String(body.authorName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const authorBio = String(body.authorBio || "").trim();
  const authorWebsite = String(body.authorWebsite || "").trim();
  const genres = Array.isArray(body.genres) ? body.genres.map((g) => String(g).trim()).filter(Boolean) : [];
  const rejectedBy = Array.isArray(body.rejectedBy)
    ? body.rejectedBy.map((r) => String(r).trim()).filter(Boolean)
    : [];
  const suggestedPublications = Array.isArray(body.suggestedPublications)
    ? body.suggestedPublications.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const markdown = String(body.markdown || "").trim();
  const referralSource = String(body.referralSource || "").trim().slice(0, 100);
  const referralDetail = String(body.referralDetail || "").trim().slice(0, 140);
  const rawPromoCode = String(body.promoCode || "").trim().toUpperCase();
  const wordCount = countWords(markdown);

  if (!title) return jsonResponse({ error: "Story title is required." }, 400);
  if (!authorName) return jsonResponse({ error: "Author name is required." }, 400);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: "A valid email address is required." }, 400);
  }
  if (genres.length < 1 || genres.length > 3) {
    return jsonResponse({ error: "Select between 1 and 3 genres." }, 400);
  }
  if (rejectedBy.length < minRejections) {
    return jsonResponse({ error: `Select at least ${minRejections} rejection venues.` }, 400);
  }
  if (!markdown || wordCount < 1) {
    return jsonResponse({ error: "Story text is required." }, 400);
  }
  if (wordCount > maxWords) {
    return jsonResponse({ error: `Story exceeds the ${maxWords}-word limit (${wordCount} words).` }, 400);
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
            "Invalid promo code. Clear the promo code field to proceed with $3 checkout, or check your spelling.",
        },
        400
      );
    }
    appliedPromoCode = rawPromoCode;
  }

  const submissionId = crypto.randomUUID();
  const baseSlug = slugify(title) || `star-${submissionId.slice(0, 8)}`;
  const slug = `${baseSlug}-${submissionId.slice(0, 4)}`;

  // Reuse authorId if this email has submitted before, otherwise derive from authorName
  const existingAuthor = await env.DB.prepare(
    "SELECT author_id FROM submissions WHERE email = ? ORDER BY created_at DESC LIMIT 1"
  )
    .bind(email)
    .first();

  const authorId =
    (existingAuthor && existingAuthor.author_id) ||
    slugify(authorName) ||
    `author-${submissionId.slice(0, 6)}`;

  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");

  // Free submission via valid promo code -> skip Stripe and land directly in /admin queue
  if (appliedPromoCode) {
    await env.DB.prepare(
      `INSERT INTO submissions (
        id, status, title, slug, author_id, author_name, email,
        author_bio, author_website, genres_json, rejected_by_json,
        suggested_publications_json, word_count, markdown,
        referral_source, referral_detail, promo_code, stripe_session_id
      ) VALUES (?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        `promo:${appliedPromoCode}`
      )
      .run();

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

  // Standard $3 Stripe Checkout flow
  if (!env.STRIPE_SECRET_KEY) {
    return jsonResponse({ error: "Server is missing STRIPE_SECRET_KEY." }, 503);
  }

  const { ok: stripeOk, status: stripeStatus, data: stripeData } = await createStripeCheckoutSession(
    env,
    { submissionId, title, email, feeCents, siteUrl }
  );
  if (!stripeOk || !stripeData.url) {
    console.error(
      JSON.stringify({
        event: "stripe_checkout_failed",
        status: stripeStatus,
        error: stripeData && stripeData.error ? stripeData.error.message : "unknown",
      })
    );
    return jsonResponse({ error: "Could not initialize Stripe checkout." }, 502);
  }

  await env.DB.prepare(
    `INSERT INTO submissions (
      id, status, title, slug, author_id, author_name, email,
      author_bio, author_website, genres_json, rejected_by_json,
      suggested_publications_json, word_count, markdown,
      referral_source, referral_detail, promo_code, stripe_session_id
    ) VALUES (?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`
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
      stripeData.id
    )
    .run();

  console.log(
    JSON.stringify({
      event: "submission_checkout_initialized",
      submissionId,
      stripeSessionId: stripeData.id,
      wordCount,
    })
  );

  return jsonResponse({ checkoutUrl: stripeData.url, submissionId });
}

export async function handleResumeCheckout(request, env) {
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
    "SELECT id, status, title, slug, email FROM submissions WHERE id = ? LIMIT 1"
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
  const { ok: stripeOk, status: stripeStatus, data: stripeData } = await createStripeCheckoutSession(
    env,
    {
      submissionId: row.id,
      title: row.title,
      email: row.email,
      feeCents,
      siteUrl,
    }
  );

  if (!stripeOk || !stripeData.url) {
    console.error(
      JSON.stringify({
        event: "stripe_resume_checkout_failed",
        submissionId: row.id,
        status: stripeStatus,
        error: stripeData && stripeData.error ? stripeData.error.message : "unknown",
      })
    );
    return renderResumeStatusPage({
      title: "Checkout Error",
      eyebrow: "CHECKOUT ERROR // 502",
      heading: "Could Not Open Stripe Checkout",
      body: "We hit a snag starting a new payment session. Please try this link again in a moment, or email admin@class-m-lit.com.",
      status: 502,
    });
  }

  await env.DB.prepare(
    "UPDATE submissions SET stripe_session_id = ?, updated_at = datetime('now') WHERE id = ? AND status = 'pending_payment'"
  )
    .bind(stripeData.id, row.id)
    .run();

  console.log(
    JSON.stringify({
      event: "submission_checkout_resumed",
      submissionId: row.id,
      stripeSessionId: stripeData.id,
    })
  );

  return Response.redirect(stripeData.url, 303);
}
