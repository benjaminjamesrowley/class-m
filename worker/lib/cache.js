// Edge Cache API helpers for public D1-backed endpoints.
// In local wrangler dev or environments without caches.default, calls degrade gracefully to no-ops.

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

export function buildCacheKey(origin, path) {
  return new Request(`${origin}${path}`, { method: "GET" });
}

export async function getCachedResponse(origin, path) {
  const cache = getDefaultCache();
  if (!cache) return null;
  try {
    return (await cache.match(buildCacheKey(origin, path))) || null;
  } catch {
    return null;
  }
}

export function putCachedResponse(origin, path, response, ctx) {
  const cache = getDefaultCache();
  if (!cache || !response || !response.ok) return;
  const task = cache.put(buildCacheKey(origin, path), response.clone()).catch(() => {});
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
