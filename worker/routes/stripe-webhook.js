import { jsonResponse, verifyStripeSignature } from "../lib/utils.js";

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
      await env.DB.prepare(
        `UPDATE submissions
         SET status = 'paid', updated_at = datetime('now')
         WHERE id = ? AND status = 'pending_payment'`
      )
        .bind(submissionId)
        .run();

      console.log(
        JSON.stringify({
          event: "stripe_payment_confirmed",
          submissionId,
          stripeSessionId: session.id,
        })
      );
    }
  }

  return jsonResponse({ received: true });
}
