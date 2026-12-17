import { countWords, jsonResponse, slugify } from "../lib/utils.js";
import { sendSubmissionConfirmationEmail } from "../lib/email.js";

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
  if (!stripeRes.ok || !stripeData.url) {
    console.error(
      JSON.stringify({
        event: "stripe_checkout_failed",
        status: stripeRes.status,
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
