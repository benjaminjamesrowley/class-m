import { runPendingSubmissionMaintenance } from "./lib/cron.js";
import { jsonResponse } from "./lib/utils.js";
import { handleCreateCheckout, handleResumeCheckout } from "./routes/create-checkout.js";
import { handleStripeWebhook } from "./routes/stripe-webhook.js";
import {
  handleConstellationPage,
  handleGetPublications,
  handleGetStories,
  handleGetStoriesBatch,
  handleGetStoryBySlug,
  handleStoryPage,
} from "./routes/public.js";
import {
  handleAdminAddPublication,
  handleAdminConsolidatePublication,
  handleAdminDecline,
  handleAdminDelete,
  handleAdminDelist,
  handleAdminInsights,
  handleAdminPublications,
  handleAdminPublish,
  handleAdminRemovePublication,
  handleAdminRenamePublication,
  handleAdminSubmissions,
  handleAdminUpdatePublicationNote,
} from "./routes/admin.js";

async function handleHealth(env) {
  let dbOk = false;
  let publishedStories = 0;

  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM submissions WHERE status = 'published'"
      ).first();
      dbOk = true;
      publishedStories = Number(row && row.cnt) || 0;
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
    publishedStories,
    configured: {
      d1Publishing: Boolean(env.DB),
      stripeCheckout: Boolean(env.STRIPE_SECRET_KEY),
      stripeWebhook: Boolean(env.STRIPE_WEBHOOK_SECRET),
      adminPassphrase: Boolean(env.ADMIN_SECRET),
      emailNotifications: Boolean(env.EMAIL),
      promoCodes: Boolean(env.PROMO_CODES),
      cloudflareAnalytics: Boolean(env.CF_ANALYTICS_TOKEN),
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // Public APIs
      if (pathname === "/api/health" && method === "GET") {
        return await handleHealth(env);
      }

      if (pathname === "/api/stories" && method === "GET") {
        return await handleGetStories(request, env, ctx);
      }

      if (pathname === "/api/stories/batch" && method === "GET") {
        return await handleGetStoriesBatch(request, env, ctx);
      }

      const storyApiMatch = pathname.match(/^\/api\/stories\/([^/]+)\/?$/);
      if (storyApiMatch && method === "GET") {
        return await handleGetStoryBySlug(request, env, ctx, storyApiMatch[1]);
      }

      if ((pathname === "/api/publications" || pathname === "/publications.json") && method === "GET") {
        return await handleGetPublications(request, env, ctx);
      }

      // Submissions & Stripe
      if (pathname === "/api/create-checkout") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleCreateCheckout(request, env);
      }

      if (pathname === "/api/resume-checkout") {
        if (method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleResumeCheckout(request, env);
      }

      if (pathname === "/api/stripe-webhook") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleStripeWebhook(request, env);
      }

      // Admin APIs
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
        return await handleAdminPublish(request, env, ctx);
      }

      if (pathname === "/api/admin/decline") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDecline(request, env);
      }

      if (pathname === "/api/admin/delist") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDelist(request, env, ctx);
      }

      if (pathname === "/api/admin/delete") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminDelete(request, env, ctx);
      }

      if (pathname === "/api/admin/publications") {
        if (method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminPublications(request, env);
      }

      if (pathname === "/api/admin/publications/add") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminAddPublication(request, env, ctx);
      }

      if (pathname === "/api/admin/publications/rename") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminRenamePublication(request, env, ctx);
      }

      if (pathname === "/api/admin/publications/remove") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminRemovePublication(request, env, ctx);
      }

      if (pathname === "/api/admin/publications/consolidate") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminConsolidatePublication(request, env, ctx);
      }

      if (pathname === "/api/admin/publications/note") {
        if (method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
        return await handleAdminUpdatePublicationNote(request, env, ctx);
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse({ error: "Not found." }, 404);
      }

      // Dynamic Story & Constellation HTML pages (SEO + OpenGraph + instant SSR)
      if (method === "GET" || method === "HEAD") {
        const storyPageMatch = pathname.match(/^\/story\/([^/]+)\/?$/);
        if (storyPageMatch) {
          return await handleStoryPage(request, env, ctx, storyPageMatch[1]);
        }

        const genreMatch = pathname.match(/^\/constellation\/genre\/([^/]+)\/?$/);
        if (genreMatch) {
          return await handleConstellationPage(request, env, ctx, "genre", genreMatch[1]);
        }

        const venueMatch = pathname.match(/^\/constellation\/rejected-by\/([^/]+)\/?$/);
        if (venueMatch) {
          return await handleConstellationPage(request, env, ctx, "rejected-by", venueMatch[1]);
        }

        const authorMatch = pathname.match(/^\/constellation\/author\/([^/]+)\/?$/);
        if (authorMatch) {
          return await handleConstellationPage(request, env, ctx, "author", authorMatch[1]);
        }
      }

      // Fall back to Workers Static Assets for shell pages & static assets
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

  async scheduled(event, env, ctx) {
    const task = runPendingSubmissionMaintenance(env);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },
};
