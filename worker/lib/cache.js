// Edge Cache API & HTTP Cache-Control helpers for public D1-backed endpoints.
//
// Design goals for 1,000+ stories/month:
// 1. ZERO D1 queries on edge cache hits (no per-request `data_version` lookup!).
// 2. Short, entity-appropriate TTLs + `stale-while-revalidate` so Cloudflare CDN and
//    `caches.default` absorb traffic globally without flushing every story on each publish.
// 3. `purgePublicCaches()` deletes the exact edge cache keys written by `putCachedResponse()`
//    so admin publishes/edits/delists reflect immediately in the admin's PoP, while other
//    PoPs refresh automatically within 60s (catalog) to 300s (individual pages).
// 4. Short caching of 404 misses (60s) prevents crawlers from hammering D1.

const SHELL_REVISION = "s3";

export const CACHE_POLICIES = {
  catalog: {
    edgeTtlSeconds: 60,
    browserTtlSeconds: 30,
    swrSeconds: 300,
  },
  story: {
    edgeTtlSeconds: 300,
    browserTtlSeconds: 60,
    swrSeconds: 3600,
  },
  batch: {
    edgeTtlSeconds: 300,
    browserTtlSeconds: 60,
    swrSeconds: 3600,
  },
  constellation: {
    edgeTtlSeconds: 300,
    browserTtlSeconds: 60,
    swrSeconds: 1800,
  },
  publications: {
    edgeTtlSeconds: 300,
    browserTtlSeconds: 60,
    swrSeconds: 1800,
  },
  archive: {
    edgeTtlSeconds: 120,
    browserTtlSeconds: 60,
    swrSeconds: 600,
  },
  sitemap: {
    edgeTtlSeconds: 600,
    browserTtlSeconds: 300,
    swrSeconds: 3600,
  },
  notFound: {
    edgeTtlSeconds: 60,
    browserTtlSeconds: 30,
    swrSeconds: 60,
  },
  delisted: {
    edgeTtlSeconds: 300,
    browserTtlSeconds: 60,
    swrSeconds: 3600,
  },
};

const BUMP_DATA_VERSION_SQL = `INSERT OR REPLACE INTO site_meta (key, value)
VALUES (
  'data_version',
  CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
)`;

function getDefaultCache() {
  try {
    if (typeof caches !== "undefined" && caches.default) {
      return caches.default;
    }
  } catch {
    // Ignore cache API unavailability (e.g. Node unit tests)
  }
  return null;
}

export function bumpDataVersionStatement(env) {
  return env.DB.prepare(BUMP_DATA_VERSION_SQL);
}

export async function bumpDataVersion(env) {
  if (!env || !env.DB) return;
  try {
    await bumpDataVersionStatement(env).run();
  } catch {
    // Gracefully ignore if site_meta is unavailable
  }
}

export function buildCacheControlHeader(policy = CACHE_POLICIES.story) {
  const maxAge = Number(policy.browserTtlSeconds) || 0;
  const sMaxAge = Number(policy.edgeTtlSeconds) || 60;
  const swr = Number(policy.swrSeconds) || 0;
  return swr > 0
    ? `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`
    : `public, max-age=${maxAge}, s-maxage=${sMaxAge}`;
}

export function withPublicCacheHeaders(response, policy = CACHE_POLICIES.story) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", buildCacheControlHeader(policy));
  headers.delete("Cloudflare-CDN-Cache-Control");
  headers.delete("CDN-Cache-Control");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function buildCacheKey(origin, pathWithQuery) {
  return new Request(`${origin}/__edge/${SHELL_REVISION}${pathWithQuery}`, {
    method: "GET",
  });
}

export async function getCachedResponse(origin, pathWithQuery) {
  const cache = getDefaultCache();
  if (!cache) return null;
  try {
    return (await cache.match(buildCacheKey(origin, pathWithQuery))) || null;
  } catch {
    return null;
  }
}

export function putCachedResponse(
  origin,
  pathWithQuery,
  response,
  ctx,
  policy = CACHE_POLICIES.story
) {
  const cache = getDefaultCache();
  if (!cache || !response) return;

  // Cache 200 OK, 404 Not Found (short TTL), and 410 Gone
  if (response.status !== 200 && response.status !== 404 && response.status !== 410) {
    return;
  }

  const cloned = response.clone();
  const edgeHeaders = new Headers(cloned.headers);
  edgeHeaders.set("Cache-Control", `public, max-age=${Number(policy.edgeTtlSeconds) || 60}`);
  edgeHeaders.delete("Cloudflare-CDN-Cache-Control");
  edgeHeaders.delete("CDN-Cache-Control");
  edgeHeaders.delete("Set-Cookie");

  const edgeResponse = new Response(cloned.body, {
    status: cloned.status,
    statusText: cloned.statusText,
    headers: edgeHeaders,
  });

  const task = cache.put(buildCacheKey(origin, pathWithQuery), edgeResponse).catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  }
}

export async function purgePublicCaches(
  origin,
  { slugs = [], includePublications = false } = {}
) {
  const cache = getDefaultCache();
  if (!cache) return;

  const paths = new Set(["/api/stories", "/api/stories?v=2", "/archive/", "/sitemap.xml"]);
  for (const slug of slugs) {
    if (!slug) continue;
    const encoded = encodeURIComponent(slug);
    paths.add(`/api/stories/${encoded}`);
    paths.add(`/story/${encoded}/`);
  }
  if (includePublications) {
    paths.add("/api/publications");
    paths.add("/publications.json");
  }

  await Promise.all(
    Array.from(paths).map((path) => cache.delete(buildCacheKey(origin, path)).catch(() => {}))
  );
}
