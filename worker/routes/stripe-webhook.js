import { jsonResponse, parseJsonArray, verifyStripeSignature } from "../lib/utils.js";
import { sendSubmissionConfirmationEmail } from "../lib/email.js";

export async function handleStripeWebhook(request, env) {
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

  if (event.type === "checkout.session.completed") {
    const session = event.data && event.data.object;
    const submissionId = session && session.metadata && session.metadata.submission_id;

    if (submissionId && session.payment_status === "paid") {
      const updateResult = await env.DB.prepare(
        `UPDATE submissions
         SET status = 'paid', updated_at = datetime('now')
         WHERE id = ? AND status = 'pending_payment'`
      )
        .bind(submissionId)
        .run();

      const transitioned = Boolean(updateResult && updateResult.meta && updateResult.meta.changes > 0);

      console.log(
        JSON.stringify({
          event: "stripe_payment_confirmed",
          submissionId,
          stripeSessionId: session.id,
          transitioned,
        })
      );

      // Idempotency gate: only send confirmation email on the first pending_payment -> paid transition
      if (transitioned) {
        try {
          const submission = await env.DB.prepare(
            `SELECT id, title, author_name, email, word_count, genres_json, rejected_by_json, promo_code
             FROM submissions
             WHERE id = ?`
          )
            .bind(submissionId)
            .first();

          if (submission && submission.email) {
            const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
            await sendSubmissionConfirmationEmail(env, {
              to: submission.email,
              authorName: submission.author_name,
              title: submission.title,
              submissionId: submission.id,
              wordCount: Number(submission.word_count) || 0,
              genres: parseJsonArray(submission.genres_json),
              rejectedBy: parseJsonArray(submission.rejected_by_json),
              promoCode: submission.promo_code || "",
              siteUrl,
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
    }
  }

  return jsonResponse({ received: true });
}
