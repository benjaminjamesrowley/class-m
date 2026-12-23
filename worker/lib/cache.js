// Versioned Edge Cache API & ETag revalidation helpers for public D1-backed endpoints.
//
// Why versioned keys + ETag + Cache-Control: no-cache:
// 1. `caches.default` is local to a single Cloudflare data center (PoP), so calling
//    `cache.delete()` from `/admin/` only purges the admin's PoP, leaving other PoPs stale.
// 2. Including D1's `site_meta.data_version` (bumped automatically by SQLite triggers on any
//    D1 change AND explicitly by admin write handlers) in both the cache key and ETag makes
//    invalidations instantaneous and global across every PoP and browser.
// 3. Returning `Cache-Control: no-cache` + `ETag` forces browsers to revalidate on every load
//    (receiving an instant 304 when nothing changed, or fresh 200 the millisecond D1 updates)
//    without Cloudflare's default Browser Cache TTL overriding freshness.

const DATA_VERSION_KEY = "data_version";
const SHELL_REVISION = "s2";
const EDGE_VERSIONED_TTL_SECONDS = 3600;

export const CLIENT_REVALIDATE_CACHE = "no-cache";
export const CDN_BYPASS_CACHE = "no-store";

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
    // Ignore cache API unavailability
  }
  return null;
}

export async function getDataVersion(env) {
  if (!env || !env.DB) return "0";
  try {
    const row = await env.DB.prepare(
      "SELECT value FROM site_meta WHERE key = ?"
    )
      .bind(DATA_VERSION_KEY)
      .first();
    const val = row && row.value !== undefined && row.value !== null ? String(row.value).trim() : "";
    return val || "0";
  } catch {
    return "0";
  }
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

export function buildEtag(version, key) {
  return `W/"${SHELL_REVISION}-v${version}-${key}"`;
}

function normalizeEtagValue(tag) {
  return String(tag || "").trim().replace(/^W\//i, "");
}

export function ifNoneMatchMatches(request, etag) {
  if (!request || !etag) return false;
  const header = request.headers.get("If-None-Match");
  if (!header) return false;
  const target = normalizeEtagValue(etag);
  return header.split(",").some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === "*" || normalizeEtagValue(trimmed) === target;
  });
}

export function notModifiedResponse(etag) {
  return new Response(null, {
    status: 304,
    headers: {
      ETag: etag,
      "Cache-Control": CLIENT_REVALIDATE_CACHE,
      "Cloudflare-CDN-Cache-Control": CDN_BYPASS_CACHE,
    },
  });
}

export function withClientCacheHeaders(response, etag = "") {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", CLIENT_REVALIDATE_CACHE);
  headers.set("Cloudflare-CDN-Cache-Control", CDN_BYPASS_CACHE);
  if (etag) {
    headers.set("ETag", etag);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function buildCacheKey(origin, path, version = "") {
  if (version) {
    return new Request(`${origin}/__cv/${SHELL_REVISION}-${encodeURIComponent(version)}${path}`, {
      method: "GET",
    });
  }
  return new Request(`${origin}${path}`, { method: "GET" });
}

export async function getCachedResponse(origin, path, version = "") {
  const cache = getDefaultCache();
  if (!cache) return null;
  try {
    return (await cache.match(buildCacheKey(origin, path, version))) || null;
  } catch {
    return null;
  }
}

export function putCachedResponse(origin, path, response, ctx, version = "") {
  const cache = getDefaultCache();
  if (!cache || !response || !response.ok) return;

  // Store an immutable versioned copy in the local PoP cache while keeping client responses
  // set to `no-cache` so browsers always revalidate against the latest D1 data_version.
  const cloned = response.clone();
  const edgeHeaders = new Headers(cloned.headers);
  edgeHeaders.set("Cache-Control", `public, max-age=${EDGE_VERSIONED_TTL_SECONDS}`);
  edgeHeaders.delete("Cloudflare-CDN-Cache-Control");
  edgeHeaders.delete("CDN-Cache-Control");
  edgeHeaders.delete("Set-Cookie");

  const edgeResponse = new Response(cloned.body, {
    status: cloned.status,
    statusText: cloned.statusText,
    headers: edgeHeaders,
  });

  const task = cache.put(buildCacheKey(origin, path, version), edgeResponse).catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  }
}

export async function purgePublicCaches(origin, { slugs = [], includePublications = false } = {}) {
  const cache = getDefaultCache();
  if (!cache) return;

  const paths = new Set(["/api/stories"]);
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
    Array.from(paths).map((path) =>
      cache.delete(buildCacheKey(origin, path)).catch(() => {})
    )
  );
}
