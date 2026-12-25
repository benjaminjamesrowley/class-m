import {
  checkAdminPageAccess,
  readCookie,
  timingSafeSecretEqual,
  verifyCloudflareAccessJwt,
  withAdminSecurityHeaders,
} from "./lib/auth.js";
import { runPendingSubmissionMaintenance } from "./lib/cron.js";
import { jsonResponse } from "./lib/utils.js";
import { handleCreateCheckout, handleResumeCheckout } from "./routes/create-checkout.js";
import { handleStripeWebhook } from "./routes/stripe-webhook.js";
import {
  handleArchivePage,
  handleConstellationPage,
  handleGetPublications,
  handleGetStories,
  handleGetStoriesBatch,
  handleGetStoryBySlug,
  handleRobotsTxt,
  handleSitemapXml,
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
  handleAdminSubmissionById,
  handleAdminSubmissions,
  handleAdminUpdatePublicationNote,
} from "./routes/admin.js";

const STAGING_COOKIE_NAME = "class_m_staging_auth";

function isStagingEnv(env) {
  return String((env && env.ENVIRONMENT) || "").toLowerCase() === "staging";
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

  // Option 1: Cryptographically verified Cloudflare Zero Trust Access JWT
  // (opt-in via STAGING_TRUST_CF_ACCESS="true" + CF_ACCESS_TEAM_DOMAIN + STAGING_CF_ACCESS_AUD/CF_ACCESS_AUD)
  const trustCfAccess = String(env.STAGING_TRUST_CF_ACCESS || "").toLowerCase() === "true";
  if (trustCfAccess) {
    const accessResult = await verifyCloudflareAccessJwt(request, env, {
      audienceOverride: env.STAGING_CF_ACCESS_AUD || env.CF_ACCESS_AUD || "",
    });
    if (accessResult.valid) {
      return { response: null, setCookie: null };
    }
  }

  // Option 2: Signed session cookie or HTTP Basic Auth via STAGING_PASSWORD secret (any username works)
  const expectedPassword = String(env.STAGING_PASSWORD || "").trim();
  if (expectedPassword) {
    const expectedCookieToken = await computeStagingCookieToken(expectedPassword);
    const providedCookieToken = readCookie(request, STAGING_COOKIE_NAME);
    if (providedCookieToken && (await timingSafeSecretEqual(providedCookieToken, expectedCookieToken))) {
      return { response: null, setCookie: null };
    }

    const authHeader = request.headers.get("Authorization") || "";
    if (authHeader.startsWith("Basic ")) {
      try {
        const decoded = atob(authHeader.slice(6).trim());
        const colonIdx = decoded.indexOf(":");
        const providedPassword = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded;
        if (await timingSafeSecretEqual(providedPassword, expectedPassword)) {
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
    const requireAccessOnly = String(env.ADMIN_REQUIRE_CF_ACCESS || "").toLowerCase() === "true";
    if (expectedAdmin && !requireAccessOnly && url.pathname.startsWith("/api/admin/")) {
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      if (bearerMatch && (await timingSafeSecretEqual(bearerMatch[1].trim(), expectedAdmin))) {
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

      // Admin APIs (always returned with no-store, noindex, and security headers)
      if (pathname.startsWith("/api/admin/")) {
        let adminRes;
        const adminSubMatch = pathname.match(/^\/api\/admin\/submissions\/([^/]+)\/?$/);
        if (pathname === "/api/admin/submissions") {
          adminRes =
            method !== "GET"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminSubmissions(request, env);
        } else if (adminSubMatch) {
          adminRes =
            method !== "GET"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminSubmissionById(request, env, adminSubMatch[1]);
        } else if (pathname === "/api/admin/insights") {
          adminRes =
            method !== "GET"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminInsights(request, env);
        } else if (pathname === "/api/admin/publish") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminPublish(request, env, ctx);
        } else if (pathname === "/api/admin/decline") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminDecline(request, env);
        } else if (pathname === "/api/admin/delist") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminDelist(request, env, ctx);
        } else if (pathname === "/api/admin/delete") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminDelete(request, env, ctx);
        } else if (pathname === "/api/admin/publications") {
          adminRes =
            method !== "GET"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminPublications(request, env);
        } else if (pathname === "/api/admin/publications/add") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminAddPublication(request, env, ctx);
        } else if (pathname === "/api/admin/publications/rename") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminRenamePublication(request, env, ctx);
        } else if (pathname === "/api/admin/publications/remove") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminRemovePublication(request, env, ctx);
        } else if (pathname === "/api/admin/publications/consolidate") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminConsolidatePublication(request, env, ctx);
        } else if (pathname === "/api/admin/publications/note") {
          adminRes =
            method !== "POST"
              ? jsonResponse({ error: "Method not allowed." }, 405)
              : await handleAdminUpdatePublicationNote(request, env, ctx);
        } else {
          adminRes = jsonResponse({ error: "Not found." }, 404);
        }
        return withAdminSecurityHeaders(adminRes);
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse({ error: "Not found." }, 404);
      }

      // Protect /admin and /admin/* HTML shell before serving static assets
      if (pathname === "/admin" || pathname.startsWith("/admin/")) {
        const pageGate = await checkAdminPageAccess(request, env);
        if (!pageGate.allowed) {
          return pageGate.response;
        }
        if (env.ASSETS) {
          const assetRes = await env.ASSETS.fetch(request);
          return withAdminSecurityHeaders(assetRes);
        }
        return withAdminSecurityHeaders(new Response("Not found", { status: 404 }));
      }

      // Dynamic SEO & Archive routes (sitemap.xml, robots.txt, crawlable /archive/)
      if (method === "GET" || method === "HEAD") {
        if (pathname === "/robots.txt") {
          return handleRobotsTxt(request, env);
        }

        if (pathname === "/sitemap.xml") {
          return await handleSitemapXml(request, env, ctx);
        }

        if (pathname === "/archive" || pathname === "/archive/") {
          return await handleArchivePage(request, env, ctx);
        }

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
