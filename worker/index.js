import { jsonResponse } from "./lib/utils.js";
import { handleCreateCheckout } from "./routes/create-checkout.js";
import { handleStripeWebhook } from "./routes/stripe-webhook.js";
import {
  handleAdminDecline,
  handleAdminDelete,
  handleAdminDelist,
  handleAdminInsights,
  handleAdminPublish,
  handleAdminSubmissions,
} from "./routes/admin.js";

async function handleHealth(env) {
  let dbOk = false;
  if (env.DB) {
    try {
      await env.DB.prepare("SELECT 1").first();
      dbOk = true;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "health_db_error",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return jsonResponse({
    ok: dbOk,
    db: dbOk ? "connected" : "unavailable",
    configured: {
      stripeCheckout: Boolean(env.STRIPE_SECRET_KEY),
      stripeWebhook: Boolean(env.STRIPE_WEBHOOK_SECRET),
      adminPassphrase: Boolean(env.ADMIN_SECRET),
      githubPublish: Boolean(env.GITHUB_TOKEN && env.GITHUB_REPO),
      emailNotifications: Boolean(env.RESEND_API_KEY),
      promoCodes: Boolean(env.PROMO_CODES),
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      if (pathname === "/api/health" && method === "GET") {
        return await handleHealth(env);
      }

      if (pathname === "/api/create-checkout") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleCreateCheckout(request, env);
      }

      if (pathname === "/api/stripe-webhook") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleStripeWebhook(request, env);
      }

      if (pathname === "/api/admin/submissions") {
        if (method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminSubmissions(request, env);
      }

      if (pathname === "/api/admin/insights") {
        if (method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminInsights(request, env);
      }

      if (pathname === "/api/admin/publish") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminPublish(request, env);
      }

      if (pathname === "/api/admin/decline") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDecline(request, env);
      }

      if (pathname === "/api/admin/delist") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDelist(request, env);
      }

      if (pathname === "/api/admin/delete") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDelete(request, env);
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse({ error: "Not found." }, 404);
      }

      // Fall back to Workers Static Assets if invoked directly
      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }

      return new Response("Not found", { status: 404 });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "unhandled_worker_error",
          method,
          pathname,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return jsonResponse({ error: "Internal server error." }, 500);
    }
  },
};
