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

function timingSafeEqualString(a, b) {
  const strA = String(a ?? "");
  const strB = String(b ?? "");
  if (!strA || strA.length !== strB.length) return false;
  let mismatch = 0;
  for (let i = 0; i < strA.length; i++) {
    mismatch |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return mismatch === 0;
}

const STAGING_COOKIE_NAME = "class_m_staging_auth";

function isStagingEnv(env) {
  return String((env && env.ENVIRONMENT) || "").toLowerCase() === "staging";
}

function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return "";
}

async function computeStagingCookieToken(password) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(password)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode("class-m-staging-session-v1")
  );
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function checkStagingAccess(request, env, url) {
  if (!isStagingEnv(env)) return { response: null, setCookie: null };

  // Always block crawlers on staging
  if (url.pathname === "/robots.txt") {
    return {
      response: new Response("User-agent: *\nDisallow: /\n", {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }),
      setCookie: null,
    };
  }

  // Allow local wrangler dev and Stripe webhooks (which verify HMAC signature in handler)
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return { response: null, setCookie: null };
  }
  if (url.pathname === "/api/stripe-webhook") {
    return { response: null, setCookie: null };
  }

  // Option 1: Cloudflare Zero Trust Access (opt-in via STAGING_TRUST_CF_ACCESS="true" once Access app is enabled)
  const trustCfAccess = String(env.STAGING_TRUST_CF_ACCESS || "").toLowerCase() === "true";
  if (
    trustCfAccess &&
    request.headers.get("Cf-Access-Authenticated-User-Email") &&
    request.headers.get("Cf-Access-Jwt-Assertion")
  ) {
    return { response: null, setCookie: null };
  }

  // Option 2: Signed session cookie or HTTP Basic Auth via STAGING_PASSWORD secret (any username works)
  const expectedPassword = String(env.STAGING_PASSWORD || "").trim();
  if (expectedPassword) {
    const expectedCookieToken = await computeStagingCookieToken(expectedPassword);
    const providedCookieToken = readCookie(request, STAGING_COOKIE_NAME);
    if (providedCookieToken && timingSafeEqualString(providedCookieToken, expectedCookieToken)) {
      return { response: null, setCookie: null };
    }

    const authHeader = request.headers.get("Authorization") || "";
    if (authHeader.startsWith("Basic ")) {
      try {
        const decoded = atob(authHeader.slice(6).trim());
        const colonIdx = decoded.indexOf(":");
        const providedPassword = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded;
        if (timingSafeEqualString(providedPassword, expectedPassword)) {
          // Issue an HttpOnly session cookie so browsers don't re-prompt after /api/admin/* 401s
          return {
            response: null,
            setCookie: `${STAGING_COOKIE_NAME}=${expectedCookieToken}; Path=/; HttpOnly; Secure; SameSite=Lax`,
          };
        }
      } catch {
        // Invalid base64; fall through to 401
      }
    }

    // Fallback for /api/admin/* if a cached client still sends Authorization: Bearer <ADMIN_SECRET>
    const expectedAdmin = String(env.ADMIN_SECRET || "").trim();
    if (expectedAdmin && url.pathname.startsWith("/api/admin/")) {
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      if (bearerMatch && timingSafeEqualString(bearerMatch[1].trim(), expectedAdmin)) {
        return { response: null, setCookie: null };
      }
    }

    return {
      response: new Response("Authentication required for CLASS-M staging.", {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="CLASS-M Staging", charset="UTF-8"',
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }),
      setCookie: null,
    };
  }

  // Fail closed if neither Access nor STAGING_PASSWORD is configured
  return {
    response: new Response(
      "CLASS-M staging is private. Set the STAGING_PASSWORD secret or enable Cloudflare Zero Trust Access (with STAGING_TRUST_CF_ACCESS=true).",
      {
        status: 403,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }
    ),
    setCookie: null,
  };
}

function attachStagingHeaders(response, env, setCookie = null) {
  if (!isStagingEnv(env) || !response) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  if (setCookie) {
    headers.append("Set-Cookie", setCookie);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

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
    environment: String((env && env.ENVIRONMENT) || "production"),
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

    const stagingGate = await checkStagingAccess(request, env, url);
    if (stagingGate.response) {
      return stagingGate.response;
    }

    const response = await (async () => {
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
    })();

    return attachStagingHeaders(response, env, stagingGate.setCookie);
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
