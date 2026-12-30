import siteConfig from "../../src/_data/site.json" with { type: "json" };
import {
  CACHE_POLICIES,
  buildCacheControlHeader,
  getCachedResponse,
  putCachedResponse,
  withPublicCacheHeaders,
} from "../lib/cache.js";
import { ensureFacetsBackfilled, lookupConstellationStats } from "../lib/facets.js";
import { escapeHtml, sanitizeHttpUrl } from "../lib/markdown.js";
import {
  ensureTrailingTheNormalized,
  getActivePublicationNames,
  getPublicationNotesMap,
} from "../lib/publications.js";
import {
  jsonResponse,
  normalizeDbIso,
  parseJsonArray,
  slugify,
  storyRowToDetail,
  storyRowToSummary,
} from "../lib/utils.js";

function renderStatusDocument({
  title,
  eyebrow,
  heading,
  body,
  noIndex = false,
  status = 200,
  cachePolicy = null,
}) {
  const siteName = siteConfig.name || "CLASS-M";
  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(title)} — ${escapeHtml(siteName)}</title>
    <meta name="description" content="${escapeHtml(body)}">
    ${noIndex ? '<meta name="robots" content="noindex, nofollow">' : ""}
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link
      href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Space+Mono:ital,wght@0,400;0,700;1,400&display=swap"
      rel="stylesheet"
    >
    <style>
      html, body {
        background-color: #050608;
        color: #e8e6df;
        margin: 0;
        padding: 0;
      }
    </style>
    <link rel="stylesheet" href="/css/styles.css">
  </head>
  <body>
    <main class="delisted-shell">
      <div class="delisted-card">
        <p class="eyebrow">${escapeHtml(eyebrow)}</p>
        <h1>${escapeHtml(heading)}</h1>
        <p>${escapeHtml(body)}</p>
        <a href="/" class="hud-btn hud-btn--accent" style="padding: 9px 16px;">
          ← RETURN TO MAIN CONSTELLATION
        </a>
      </div>
    </main>
  </body>
</html>`;

  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": cachePolicy ? buildCacheControlHeader(cachePolicy) : "no-store",
  };

  return new Response(html, {
    status,
    headers,
  });
}

async function fetchStarfieldShell(request, env) {
  if (!env.ASSETS) {
    throw new Error("ASSETS binding is not configured.");
  }
  const shellUrl = new URL("/", request.url);
  const assetRes = await env.ASSETS.fetch(new Request(shellUrl.toString(), { method: "GET" }));
  if (!assetRes.ok) {
    throw new Error(`Failed to load starfield shell (${assetRes.status}).`);
  }
  return assetRes;
}

function buildStoryOverlayFragments(story) {
  const authorBtn = `<button type="button" class="meta-author-link" data-filter-author="${escapeHtml(story.authorId)}">${escapeHtml(story.authorName)}</button>`;
  const datePart = story.dateFormatted
    ? `<span>·</span><time datetime="${escapeHtml(story.dateIso)}">${escapeHtml(story.dateFormatted)}</time>`
    : "";
  const wordPart = `<span>·</span><span>${story.wordCount} words (${story.readMinutes}-min read)</span>`;
  const metaHtml = `${authorBtn}${datePart}${wordPart}`;

  const genresHtml = (story.genres || [])
    .map((genre, i) => {
      const gSlug = story.genreSlugs[i] || slugify(genre);
      return `<button type="button" class="tag-chip tag-chip--genre" data-filter-genre="${escapeHtml(gSlug)}">${escapeHtml(genre)}</button>`;
    })
    .join("");

  const rejectionsHtml =
    `<span class="rejections-label">REJECTED BY:</span>` +
    (story.rejectedBy || [])
      .map((venue, i) => {
        const vSlug = story.rejectedBySlugs[i] || slugify(venue);
        return `<button type="button" class="tag-chip tag-chip--venue" data-filter-venue="${escapeHtml(vSlug)}">${escapeHtml(venue)}</button>`;
      })
      .join("");

  const safeWebsite = sanitizeHttpUrl(story.authorWebsite);
  const websiteLink = safeWebsite
    ? `<a href="${escapeHtml(safeWebsite)}" class="hud-btn hud-btn--small" target="_blank" rel="noopener noreferrer">AUTHOR SITE ↗</a>`
    : "";

  let footerHtml = "";
  if (story.authorBioHtml || safeWebsite) {
    footerHtml = `
      <div class="story-author-bio">
        <div class="author-bio-label">ABOUT THE AUTHOR</div>
        ${story.authorBioHtml ? `<div>${story.authorBioHtml}</div>` : ""}
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" class="hud-btn hud-btn--small" data-filter-author="${escapeHtml(story.authorId)}">
            VIEW AUTHOR CONSTELLATION ✦
          </button>
          ${websiteLink}
        </div>
      </div>`;
  }

  return { metaHtml, genresHtml, rejectionsHtml, footerHtml };
}

function applyShellRewriter(assetResponse, options) {
  const {
    pageTitle,
    pageDescription,
    ogType = "website",
    canonicalUrl,
    initialStory = null,
    initialGenreSlug = "",
    initialVenueSlug = "",
    initialAuthorId = "",
    cachePolicy = CACHE_POLICIES.story,
  } = options;

  const siteName = siteConfig.name || "CLASS-M";
  const fullTitle = pageTitle ? `${pageTitle} — ${siteName}` : `${siteName} — ${siteConfig.tagline}`;
  const ogTitle = pageTitle || siteName;
  const description = pageDescription || siteConfig.description || "";
  const fragments = initialStory ? buildStoryOverlayFragments(initialStory) : null;

  let rewriter = new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent(fullTitle);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", description);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        if (canonicalUrl) el.setAttribute("href", canonicalUrl);
      },
    })
    .on('meta[property="og:type"]', {
      element(el) {
        el.setAttribute("content", ogType);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute("content", ogTitle);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute("content", description);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        if (canonicalUrl) el.setAttribute("content", canonicalUrl);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute("content", ogTitle);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute("content", description);
      },
    })
    .on("#starfield-app", {
      element(el) {
        el.setAttribute("data-initial-story", initialStory ? initialStory.slug : "");
        el.setAttribute("data-initial-genre", initialGenreSlug);
        el.setAttribute("data-initial-venue", initialVenueSlug);
        el.setAttribute("data-initial-author", initialAuthorId);
      },
    });

  if (initialStory && fragments) {
    const ldJson = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ShortStory",
      headline: initialStory.title,
      name: initialStory.title,
      url: canonicalUrl || undefined,
      datePublished: initialStory.dateIso || undefined,
      wordCount: initialStory.wordCount || undefined,
      genre: initialStory.genres || undefined,
      author: {
        "@type": "Person",
        name: initialStory.authorName,
      },
      publisher: {
        "@type": "Organization",
        name: siteName,
        url: siteConfig.url || "https://class-m-lit.com",
      },
    }).replace(/<\//g, "<\\/");

    rewriter = rewriter
      .on("head", {
        element(el) {
          el.append(`<script type="application/ld+json">${ldJson}</script>`, { html: true });
        },
      })
      .on("#story-overlay", {
        element(el) {
          el.removeAttribute("hidden");
        },
      })
      .on("#overlay-star-id", {
        element(el) {
          el.setInnerContent(`CLASS-M // ${String(initialStory.title || "SIGNAL").toUpperCase()}`);
        },
      })
      .on("#overlay-story-title", {
        element(el) {
          el.setInnerContent(initialStory.title);
        },
      })
      .on("#overlay-story-meta", {
        element(el) {
          el.setInnerContent(fragments.metaHtml, { html: true });
        },
      })
      .on("#overlay-story-genres", {
        element(el) {
          el.setInnerContent(fragments.genresHtml, { html: true });
        },
      })
      .on("#overlay-story-rejections", {
        element(el) {
          el.setInnerContent(fragments.rejectionsHtml, { html: true });
        },
      })
      .on("#overlay-story-content", {
        element(el) {
          el.setAttribute("data-rendered-slug", initialStory.slug);
          el.setInnerContent(initialStory.html || "", { html: true });
        },
      })
      .on("#overlay-story-footer", {
        element(el) {
          el.setInnerContent(fragments.footerHtml, { html: true });
        },
      });
  }

  const transformed = rewriter.transform(assetResponse);
  const headers = new Headers(transformed.headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", buildCacheControlHeader(cachePolicy));

  return new Response(transformed.body, {
    status: 200,
    headers,
  });
}

function buildCompactCatalogPayload(rows, publicationNotes) {
  const genreDict = [];
  const genreIdxBySlug = new Map();
  const venueDict = [];
  const venueIdxBySlug = new Map();
  const authorDict = [];
  const authorIdxById = new Map();

  const stories = [];

  for (const row of rows || []) {
    const authorId = String(row.author_id || "");
    const authorName = String(row.author_name || "");
    let aIdx = authorIdxById.get(authorId);
    if (aIdx === undefined) {
      aIdx = authorDict.length;
      authorIdxById.set(authorId, aIdx);
      authorDict.push([authorId, authorName]);
    }

    const gIndices = [];
    for (const rawG of parseJsonArray(row.genres_json)) {
      const name = String(rawG || "").trim();
      const gSlug = slugify(name);
      if (!gSlug) continue;
      let idx = genreIdxBySlug.get(gSlug);
      if (idx === undefined) {
        idx = genreDict.length;
        genreIdxBySlug.set(gSlug, idx);
        genreDict.push([name, gSlug]);
      }
      gIndices.push(idx);
    }

    const vIndices = [];
    for (const rawV of parseJsonArray(row.rejected_by_json)) {
      const name = String(rawV || "").trim();
      const vSlug = slugify(name);
      if (!vSlug) continue;
      let idx = venueIdxBySlug.get(vSlug);
      if (idx === undefined) {
        idx = venueDict.length;
        venueIdxBySlug.set(vSlug, idx);
        venueDict.push([name, vSlug]);
      }
      vIndices.push(idx);
    }

    const dateIso = normalizeDbIso(row.display_date || row.published_at || row.created_at || "");
    const wordCount = Number(row.word_count) || 0;

    stories.push([row.slug, row.title, aIdx, dateIso, wordCount, gIndices, vIndices]);
  }

  return {
    v: 2,
    total: stories.length,
    genres: genreDict,
    venues: venueDict,
    authors: authorDict,
    stories,
    publicationNotes,
  };
}

// =========================================================================
// GET /api/stories — Lightweight metadata-only catalog (zero D1 reads on hit!)
// Supports `?v=2` dictionary-encoded format (~70% smaller + zero Worker date formatting).
// =========================================================================
export async function handleGetStories(request, env, ctx) {
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const url = new URL(request.url);
  const compact = url.searchParams.get("v") === "2";
  const cachePath = compact ? "/api/stories?v=2" : "/api/stories";

  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return withPublicCacheHeaders(cached, CACHE_POLICIES.catalog);

  await ensureTrailingTheNormalized(env);

  const [storiesRes, publicationNotes] = await Promise.all([
    env.DB.prepare(
      `SELECT s.slug, s.title, s.author_id,
              COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
              s.genres_json, s.rejected_by_json, s.word_count,
              COALESCE(s.published_at, s.created_at) AS display_date
       FROM submissions s
       LEFT JOIN authors a ON a.id = s.author_id
       WHERE s.status = 'published'
       ORDER BY COALESCE(s.published_at, s.created_at) DESC`
    ).all(),
    getPublicationNotesMap(env),
  ]);

  const rows = storiesRes.results || [];
  const payload = compact
    ? buildCompactCatalogPayload(rows, publicationNotes)
    : {
        stories: rows.map(storyRowToSummary),
        total: rows.length,
        publicationNotes,
      };

  const response = jsonResponse(payload, 200);
  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.catalog);
  return withPublicCacheHeaders(response, CACHE_POLICIES.catalog);
}

// =========================================================================
// GET /api/stories/:slug — Full story body + author bio (lazy-loaded on click)
// =========================================================================
export async function handleGetStoryBySlug(request, env, ctx, rawSlug) {
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const slug = slugify(decodeURIComponent(rawSlug || ""));
  if (!slug) {
    return jsonResponse({ error: "Story not found." }, 404, {
      "Cache-Control": buildCacheControlHeader(CACHE_POLICIES.notFound),
    });
  }

  const url = new URL(request.url);
  const cachePath = `/api/stories/${encodeURIComponent(slug)}`;

  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) {
    const policy =
      cached.status === 404
        ? CACHE_POLICIES.notFound
        : cached.status === 410
          ? CACHE_POLICIES.delisted
          : CACHE_POLICIES.story;
    return withPublicCacheHeaders(cached, policy);
  }

  const row = await env.DB.prepare(
    `SELECT s.slug, s.title, s.status, s.author_id,
            COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
            COALESCE(NULLIF(a.bio_html, ''), '') AS author_bio_html,
            COALESCE(NULLIF(a.bio_markdown, ''), s.author_bio, '') AS author_bio_markdown,
            COALESCE(NULLIF(a.website, ''), s.author_website, '') AS author_website,
            s.genres_json, s.rejected_by_json, s.word_count,
            s.markdown, s.rendered_html,
            COALESCE(s.published_at, s.created_at) AS display_date
     FROM submissions s
     LEFT JOIN authors a ON a.id = s.author_id
     WHERE s.slug = ? AND s.status IN ('published', 'delisted')
     ORDER BY CASE WHEN s.status = 'published' THEN 0 ELSE 1 END, s.updated_at DESC
     LIMIT 1`
  )
    .bind(slug)
    .first();

  if (!row) {
    const notFound = jsonResponse({ error: "Story not found." }, 404);
    putCachedResponse(url.origin, cachePath, notFound, ctx, CACHE_POLICIES.notFound);
    return withPublicCacheHeaders(notFound, CACHE_POLICIES.notFound);
  }

  if (row.status === "delisted") {
    const gone = jsonResponse(
      { delisted: true, slug, message: "This story has been delisted from the Class-M archive." },
      410
    );
    putCachedResponse(url.origin, cachePath, gone, ctx, CACHE_POLICIES.delisted);
    return withPublicCacheHeaders(gone, CACHE_POLICIES.delisted);
  }

  const detail = storyRowToDetail(row);
  const response = jsonResponse(detail, 200);
  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.story);
  return withPublicCacheHeaders(response, CACHE_POLICIES.story);
}

// =========================================================================
// GET /api/stories/batch?slugs=a,b,c — Edge-cached batched story detail prefetch
// =========================================================================
const MAX_BATCH_SLUGS = 20;

export async function handleGetStoriesBatch(request, env, ctx) {
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const url = new URL(request.url);
  const rawParam = url.searchParams.get("slugs") || "";
  const uniqueSlugs = Array.from(
    new Set(
      rawParam
        .split(",")
        .map((s) => slugify(s.trim()))
        .filter(Boolean)
    )
  )
    .slice(0, MAX_BATCH_SLUGS)
    .sort();

  if (!uniqueSlugs.length) {
    return withPublicCacheHeaders(jsonResponse({ stories: {} }, 200), CACHE_POLICIES.batch);
  }

  const cachePath = `/api/stories/batch?slugs=${uniqueSlugs.map(encodeURIComponent).join(",")}`;
  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return withPublicCacheHeaders(cached, CACHE_POLICIES.batch);

  const placeholders = uniqueSlugs.map(() => "?").join(", ");
  const { results } = await env.DB.prepare(
    `SELECT s.slug, s.title, s.status, s.author_id,
            COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
            COALESCE(NULLIF(a.bio_html, ''), '') AS author_bio_html,
            COALESCE(NULLIF(a.bio_markdown, ''), s.author_bio, '') AS author_bio_markdown,
            COALESCE(NULLIF(a.website, ''), s.author_website, '') AS author_website,
            s.genres_json, s.rejected_by_json, s.word_count,
            s.markdown, s.rendered_html,
            COALESCE(s.published_at, s.created_at) AS display_date
     FROM submissions s
     LEFT JOIN authors a ON a.id = s.author_id
     WHERE s.status = 'published' AND s.slug IN (${placeholders})`
  )
    .bind(...uniqueSlugs)
    .all();

  const storiesBySlug = {};
  for (const row of results || []) {
    storiesBySlug[row.slug] = storyRowToDetail(row);
  }

  const response = jsonResponse({ stories: storiesBySlug }, 200);
  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.batch);
  return withPublicCacheHeaders(response, CACHE_POLICIES.batch);
}

// =========================================================================
// GET /api/publications & /publications.json — Static seed + D1-approved venues
// =========================================================================
export async function handleGetPublications(request, env, ctx) {
  const url = new URL(request.url);
  const cachePath = "/api/publications";

  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return withPublicCacheHeaders(cached, CACHE_POLICIES.publications);

  const merged = await getActivePublicationNames(env);
  const response = jsonResponse(merged, 200);
  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.publications);
  return withPublicCacheHeaders(response, CACHE_POLICIES.publications);
}

// =========================================================================
// GET /story/:slug/ — Server-rendered Starfield + Story overlay (SEO + OG)
// =========================================================================
export async function handleStoryPage(request, env, ctx, rawSlug) {
  const url = new URL(request.url);
  const slug = slugify(decodeURIComponent(rawSlug || ""));
  if (!slug) {
    return renderStatusDocument({
      title: "Star Not Found",
      eyebrow: "SIGNAL LOST // 404",
      heading: "No Star at These Coordinates",
      body: "We could not locate a story at this address in the Class-M archive.",
      noIndex: true,
      status: 404,
      cachePolicy: CACHE_POLICIES.notFound,
    });
  }

  // Canonicalize trailing slash to match history.pushState URLs
  const canonicalPath = `/story/${slug}/`;
  if (url.pathname !== canonicalPath) {
    return Response.redirect(`${url.origin}${canonicalPath}${url.search}`, 301);
  }

  if (!env.DB) {
    return renderStatusDocument({
      title: "Archive Unavailable",
      eyebrow: "TELEMETRY OFFLINE // 503",
      heading: "Archive Temporarily Unavailable",
      body: "The Class-M story database is momentarily unreachable. Please try again shortly.",
      noIndex: true,
      status: 503,
    });
  }

  const cached = await getCachedResponse(url.origin, canonicalPath);
  if (cached) {
    const policy =
      cached.status === 404
        ? CACHE_POLICIES.notFound
        : cached.status === 410
          ? CACHE_POLICIES.delisted
          : CACHE_POLICIES.story;
    return withPublicCacheHeaders(cached, policy);
  }

  const row = await env.DB.prepare(
    `SELECT s.slug, s.title, s.status, s.author_id,
            COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
            COALESCE(NULLIF(a.bio_html, ''), '') AS author_bio_html,
            COALESCE(NULLIF(a.bio_markdown, ''), s.author_bio, '') AS author_bio_markdown,
            COALESCE(NULLIF(a.website, ''), s.author_website, '') AS author_website,
            s.genres_json, s.rejected_by_json, s.word_count,
            s.markdown, s.rendered_html,
            COALESCE(s.published_at, s.created_at) AS display_date
     FROM submissions s
     LEFT JOIN authors a ON a.id = s.author_id
     WHERE s.slug = ? AND s.status IN ('published', 'delisted')
     ORDER BY CASE WHEN s.status = 'published' THEN 0 ELSE 1 END, s.updated_at DESC
     LIMIT 1`
  )
    .bind(slug)
    .first();

  if (!row) {
    const notFound = renderStatusDocument({
      title: "Star Not Found",
      eyebrow: "SIGNAL LOST // 404",
      heading: "No Star at These Coordinates",
      body: "We could not locate a story at this address in the Class-M archive.",
      noIndex: true,
      status: 404,
      cachePolicy: CACHE_POLICIES.notFound,
    });
    putCachedResponse(url.origin, canonicalPath, notFound, ctx, CACHE_POLICIES.notFound);
    return notFound;
  }

  if (row.status === "delisted") {
    const gone = renderStatusDocument({
      title: "Story Delisted",
      eyebrow: "TRANSMISSION ARCHIVED // SIGNAL LOST",
      heading: "This Story Has Been Delisted",
      body: `The story previously located at this address has been delisted and is no longer part of the ${siteConfig.name || "CLASS-M"} archive.`,
      noIndex: true,
      status: 410,
      cachePolicy: CACHE_POLICIES.delisted,
    });
    putCachedResponse(url.origin, canonicalPath, gone, ctx, CACHE_POLICIES.delisted);
    return gone;
  }

  const story = storyRowToDetail(row);
  const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, "");
  const assetRes = await fetchStarfieldShell(request, env);

  const response = applyShellRewriter(assetRes, {
    pageTitle: `${story.title} by ${story.authorName}`,
    pageDescription: `A ${story.wordCount}-word story rejected by ${(story.rejectedBy || []).join(", ")} — now shining on Class-M.`,
    ogType: "article",
    canonicalUrl: `${siteUrl}${canonicalPath}`,
    initialStory: story,
    cachePolicy: CACHE_POLICIES.story,
  });

  putCachedResponse(url.origin, canonicalPath, response, ctx, CACHE_POLICIES.story);
  return response;
}

// =========================================================================
// GET /constellation/(genre|rejected-by|author)/:slug/
// Uses indexed join tables (submission_genres / submission_publications) and caches 404s.
// =========================================================================
export async function handleConstellationPage(request, env, ctx, type, rawParam) {
  const url = new URL(request.url);
  const param = slugify(decodeURIComponent(rawParam || ""));
  if (!param) {
    return Response.redirect(`${url.origin}/`, 302);
  }

  const canonicalPath = `/constellation/${type}/${param}/`;
  if (url.pathname !== canonicalPath) {
    return Response.redirect(`${url.origin}${canonicalPath}${url.search}`, 301);
  }

  const cached = await getCachedResponse(url.origin, canonicalPath);
  if (cached) {
    const policy = cached.status === 404 ? CACHE_POLICIES.notFound : CACHE_POLICIES.constellation;
    return withPublicCacheHeaders(cached, policy);
  }

  let displayName = param
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
  let count = 0;

  if (env.DB) {
    try {
      if (type === "author") {
        const stats = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt, MAX(author_name) AS author_name
           FROM submissions
           WHERE author_id = ? AND status = 'published'`
        )
          .bind(param)
          .first();
        count = Number(stats && stats.cnt) || 0;
        if (count > 0) {
          const author = await env.DB.prepare("SELECT name FROM authors WHERE id = ?")
            .bind(param)
            .first();
          if (author && author.name) {
            displayName = author.name;
          } else if (stats && stats.author_name) {
            displayName = stats.author_name;
          }
        }
      } else {
        const stats = await lookupConstellationStats(env, type, param);
        count = stats.count;
        if (stats.displayName) {
          displayName = stats.displayName;
        }
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "constellation_lookup_warning",
          type,
          param,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }

    if (count === 0) {
      const notFound = renderStatusDocument({
        title: "Constellation Not Found",
        eyebrow: "SIGNAL LOST // 404",
        heading: "No Constellation at These Coordinates",
        body: "There are currently no published stories matching this constellation in the Class-M archive.",
        noIndex: true,
        status: 404,
        cachePolicy: CACHE_POLICIES.notFound,
      });
      putCachedResponse(url.origin, canonicalPath, notFound, ctx, CACHE_POLICIES.notFound);
      return notFound;
    }
  }

  const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, "");
  let pageTitle = "";
  let pageDescription = "";

  if (type === "author") {
    pageTitle = `${displayName} — Author Constellation`;
    pageDescription = `Read rejected stories by ${displayName} in the Class-M starfield.`;
  } else if (type === "genre") {
    pageTitle = `${displayName} Constellation`;
    pageDescription =
      count > 0
        ? `Explore ${count} rejected ${displayName} ${count === 1 ? "story" : "stories"} shining in the Class-M starfield.`
        : `Explore rejected ${displayName} stories shining in the Class-M starfield.`;
  } else {
    pageTitle = `Rejected by ${displayName}`;
    pageDescription =
      count > 0
        ? `Explore ${count} ${count === 1 ? "story" : "stories"} rejected by ${displayName} — now shining on Class-M.`
        : `Explore stories rejected by ${displayName} — now shining on Class-M.`;
  }

  const assetRes = await fetchStarfieldShell(request, env);
  const response = applyShellRewriter(assetRes, {
    pageTitle,
    pageDescription,
    ogType: "website",
    canonicalUrl: `${siteUrl}${canonicalPath}`,
    initialGenreSlug: type === "genre" ? param : "",
    initialVenueSlug: type === "rejected-by" ? param : "",
    initialAuthorId: type === "author" ? param : "",
    cachePolicy: CACHE_POLICIES.constellation,
  });

  putCachedResponse(url.origin, canonicalPath, response, ctx, CACHE_POLICIES.constellation);
  return response;
}

// =========================================================================
// SEO: GET /robots.txt
// =========================================================================
export function handleRobotsTxt(request, env) {
  const url = new URL(request.url);
  const siteUrl = String((env && env.SITE_URL) || siteConfig.url || url.origin).replace(/\/+$/, "");
  const body = `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}

// =========================================================================
// SEO: GET /sitemap.xml — Dynamic XML sitemap (edge-cached, indexed queries)
// =========================================================================
function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatSitemapLastmod(ts) {
  const iso = normalizeDbIso(ts);
  return iso ? iso.slice(0, 10) : "";
}

export async function handleSitemapXml(request, env, ctx) {
  const url = new URL(request.url);
  const cachePath = "/sitemap.xml";

  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return withPublicCacheHeaders(cached, CACHE_POLICIES.sitemap);

  const siteUrl = String((env && env.SITE_URL) || siteConfig.url || url.origin).replace(/\/+$/, "");
  const entries = [
    { loc: `${siteUrl}/`, changefreq: "daily", priority: "1.0" },
    { loc: `${siteUrl}/archive/`, changefreq: "daily", priority: "0.9" },
    { loc: `${siteUrl}/submit/`, changefreq: "monthly", priority: "0.7" },
  ];

  if (env && env.DB) {
    await ensureTrailingTheNormalized(env);
    const facetsReady = await ensureFacetsBackfilled(env);

    const [storiesRes, authorsRes, genresRes, venuesRes] = await Promise.all([
      env.DB.prepare(
        `SELECT slug, COALESCE(updated_at, published_at, created_at) AS lastmod
         FROM submissions
         WHERE status = 'published'
         ORDER BY COALESCE(published_at, created_at) DESC
         LIMIT 45000`
      ).all(),
      env.DB.prepare(
        `SELECT DISTINCT author_id FROM submissions
         WHERE status = 'published' AND TRIM(COALESCE(author_id, '')) != ''
         LIMIT 5000`
      ).all(),
      facetsReady
        ? env.DB.prepare(
            `SELECT DISTINCT sg.genre_slug
             FROM submission_genres sg
             INNER JOIN submissions s ON s.id = sg.submission_id
             WHERE s.status = 'published'`
          ).all()
        : Promise.resolve({ results: [] }),
      facetsReady
        ? env.DB.prepare(
            `SELECT DISTINCT sp.pub_slug
             FROM submission_publications sp
             INNER JOIN submissions s ON s.id = sp.submission_id
             WHERE s.status = 'published'
             LIMIT 2000`
          ).all()
        : Promise.resolve({ results: [] }),
    ]);

    for (const row of storiesRes.results || []) {
      if (!row.slug) continue;
      entries.push({
        loc: `${siteUrl}/story/${encodeURIComponent(row.slug)}/`,
        lastmod: formatSitemapLastmod(row.lastmod),
        changefreq: "monthly",
        priority: "0.8",
      });
    }

    for (const row of genresRes.results || []) {
      if (!row.genre_slug) continue;
      entries.push({
        loc: `${siteUrl}/constellation/genre/${encodeURIComponent(row.genre_slug)}/`,
        changefreq: "weekly",
        priority: "0.6",
      });
    }

    for (const row of venuesRes.results || []) {
      if (!row.pub_slug) continue;
      entries.push({
        loc: `${siteUrl}/constellation/rejected-by/${encodeURIComponent(row.pub_slug)}/`,
        changefreq: "weekly",
        priority: "0.6",
      });
    }

    for (const row of authorsRes.results || []) {
      if (!row.author_id) continue;
      entries.push({
        loc: `${siteUrl}/constellation/author/${encodeURIComponent(row.author_id)}/`,
        changefreq: "weekly",
        priority: "0.6",
      });
    }
  }

  const urlsXml = entries
    .map((item) => {
      const parts = [`<loc>${escapeXml(item.loc)}</loc>`];
      if (item.lastmod) parts.push(`<lastmod>${escapeXml(item.lastmod)}</lastmod>`);
      if (item.changefreq) parts.push(`<changefreq>${escapeXml(item.changefreq)}</changefreq>`);
      if (item.priority) parts.push(`<priority>${escapeXml(item.priority)}</priority>`);
      return `  <url>${parts.join("")}</url>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;

  const response = new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": buildCacheControlHeader(CACHE_POLICIES.sitemap),
    },
  });

  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.sitemap);
  return response;
}

// =========================================================================
// SEO & DISCOVERABILITY: GET /archive/ (Paginated, crawlable HTML index)
// =========================================================================
const ARCHIVE_PAGE_SIZE = 50;

export async function handleArchivePage(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === "/archive") {
    return Response.redirect(`${url.origin}/archive/${url.search}`, 301);
  }

  const rawPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
  const requestedPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const cachePath = requestedPage === 1 ? "/archive/" : `/archive/?page=${requestedPage}`;

  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return withPublicCacheHeaders(cached, CACHE_POLICIES.archive);

  const siteName = siteConfig.name || "CLASS-M";
  const siteUrl = String((env && env.SITE_URL) || siteConfig.url || url.origin).replace(/\/+$/, "");

  let total = 0;
  let stories = [];

  if (env && env.DB) {
    await ensureTrailingTheNormalized(env);
    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM submissions WHERE status = 'published'"
    ).first();
    total = Number(countRow && countRow.cnt) || 0;

    const totalPages = Math.max(1, Math.ceil(total / ARCHIVE_PAGE_SIZE));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * ARCHIVE_PAGE_SIZE;

    const { results } = await env.DB.prepare(
      `SELECT s.slug, s.title, s.author_id,
              COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
              s.genres_json, s.rejected_by_json, s.word_count,
              COALESCE(s.published_at, s.created_at) AS display_date
       FROM submissions s
       LEFT JOIN authors a ON a.id = s.author_id
       WHERE s.status = 'published'
       ORDER BY COALESCE(s.published_at, s.created_at) DESC
       LIMIT ? OFFSET ?`
    )
      .bind(ARCHIVE_PAGE_SIZE, offset)
      .all();

    stories = (results || []).map(storyRowToSummary);
  }

  const totalPages = Math.max(1, Math.ceil(total / ARCHIVE_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const canonicalUrl = page === 1 ? `${siteUrl}/archive/` : `${siteUrl}/archive/?page=${page}`;
  const prevUrl =
    page > 1 ? (page === 2 ? `${siteUrl}/archive/` : `${siteUrl}/archive/?page=${page - 1}`) : "";
  const nextUrl = page < totalPages ? `${siteUrl}/archive/?page=${page + 1}` : "";

  const pageTitle = page === 1 ? `Latest Stories — ${siteName}` : `Latest Stories (Page ${page}) — ${siteName}`;
  const pageDesc = `Browse all ${total.toLocaleString()} rejected stories published on ${siteName}, newest first.`;

  const cardsHtml = stories.length
    ? stories
        .map((story) => {
          const genreLinks = (story.genres || [])
            .map((genre, idx) => {
              const gSlug = story.genreSlugs[idx] || slugify(genre);
              return `<a href="/constellation/genre/${encodeURIComponent(gSlug)}/" class="tag-chip tag-chip--genre">${escapeHtml(genre)}</a>`;
            })
            .join("");

          const venueLinks = (story.rejectedBy || [])
            .map((venue, idx) => {
              const vSlug = story.rejectedBySlugs[idx] || slugify(venue);
              return `<a href="/constellation/rejected-by/${encodeURIComponent(vSlug)}/" class="tag-chip tag-chip--venue">${escapeHtml(venue)}</a>`;
            })
            .join("");

          const authorHref = `/constellation/author/${encodeURIComponent(story.authorId)}/`;
          const datePart = story.dateFormatted
            ? `<span>·</span><time datetime="${escapeHtml(story.dateIso)}">${escapeHtml(story.dateFormatted)}</time>`
            : "";

          return `
            <article class="archive-card">
              <h2 class="archive-card-title">
                <a href="${escapeHtml(story.url)}">${escapeHtml(story.title)}</a>
              </h2>
              <div class="archive-card-meta">
                <a href="${escapeHtml(authorHref)}" class="meta-author-link">${escapeHtml(story.authorName)}</a>
                ${datePart}
                <span>·</span>
                <span>${story.wordCount} words (${story.readMinutes}-min read)</span>
              </div>
              ${genreLinks ? `<div class="archive-card-tags">${genreLinks}</div>` : ""}
              ${venueLinks ? `<div class="archive-card-rejections"><span class="rejections-label">REJECTED BY:</span>${venueLinks}</div>` : ""}
            </article>`;
        })
        .join("\n")
    : `<p class="form-hint">No stories have been published yet.</p>`;

  const paginationHtml =
    totalPages > 1
      ? `<nav class="archive-pagination" aria-label="Archive pagination">
          ${prevUrl ? `<a href="${escapeHtml(prevUrl)}" class="hud-btn">← NEWER STORIES</a>` : `<span class="hud-btn is-disabled" aria-disabled="true">← NEWER STORIES</span>`}
          <span class="form-hint">PAGE ${page} OF ${totalPages}</span>
          ${nextUrl ? `<a href="${escapeHtml(nextUrl)}" class="hud-btn">OLDER STORIES →</a>` : `<span class="hud-btn is-disabled" aria-disabled="true">OLDER STORIES →</span>`}
        </nav>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(pageDesc)}">
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
    ${prevUrl ? `<link rel="prev" href="${escapeHtml(prevUrl)}">` : ""}
    ${nextUrl ? `<link rel="next" href="${escapeHtml(nextUrl)}">` : ""}
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="${escapeHtml(siteName)}">
    <meta property="og:title" content="${escapeHtml(pageTitle)}">
    <meta property="og:description" content="${escapeHtml(pageDesc)}">
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
    <meta name="twitter:description" content="${escapeHtml(pageDesc)}">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link
      href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Space+Mono:ital,wght@0,400;0,700;1,400&display=swap"
      rel="stylesheet"
    >
    <style>
      html, body { background-color: #050608; color: #e8e6df; margin: 0; padding: 0; }
    </style>
    <link rel="stylesheet" href="/css/styles.css">
  </head>
  <body>
    <div class="subpage-shell" style="max-width: 960px;">
      <header class="subpage-header">
        <a href="/" class="brand-logo">
          <span class="brand-glyph" aria-hidden="true">✦</span>
          <span class="brand-name">${escapeHtml(siteName)}</span>
        </a>
        <nav class="hud-nav" aria-label="Primary navigation">
          <a href="/archive/" class="hud-btn is-active">LATEST STORIES</a>
          <a href="/submit/" class="hud-btn hud-btn--accent">SUBMIT</a>
        </nav>
      </header>

      <main class="subpage-card">
        <p class="eyebrow">ALL STORIES // LATEST FIRST</p>
        <h1>Latest Stories</h1>
        <p class="form-hint" style="margin-bottom: 22px;">
          Every published story on ${escapeHtml(siteName)}. Click any story to read, or follow a genre, journal, or author link to view its constellation.
        </p>

        <section class="archive-list" aria-label="Published stories">
          ${cardsHtml}
        </section>

        ${paginationHtml}
      </main>
    </div>
    <script>
      (function () {
        function trimRejections() {
          document.querySelectorAll(".archive-card-rejections").forEach(function (row) {
            var chips = Array.prototype.slice.call(row.querySelectorAll(".tag-chip--venue"));
            if (!chips.length) return;
            var oldMore = row.querySelector(".rejections-more");
            if (oldMore) oldMore.remove();
            chips.forEach(function (c) {
              c.hidden = false;
              c.classList.remove("is-truncated");
            });
            var maxW = row.clientWidth;
            if (maxW <= 0) return;
            var last = chips[chips.length - 1];
            if (last.offsetLeft + last.offsetWidth <= maxW) return;

            var more = document.createElement("span");
            more.className = "rejections-more";
            more.textContent = "+" + chips.length;
            row.appendChild(more);
            var moreReserve = more.offsetWidth + 6;

            var fitCount = 0;
            for (var i = 0; i < chips.length; i++) {
              if (chips[i].offsetLeft + chips[i].offsetWidth + moreReserve <= maxW) {
                fitCount = i + 1;
              } else {
                break;
              }
            }
            if (fitCount === 0) {
              fitCount = 1;
              chips[0].classList.add("is-truncated");
            }
            var hiddenNames = [];
            for (var j = fitCount; j < chips.length; j++) {
              chips[j].hidden = true;
              hiddenNames.push(chips[j].textContent || "");
            }
            if (hiddenNames.length > 0) {
              more.textContent = "+" + hiddenNames.length;
              more.title = hiddenNames.join(", ");
            } else {
              more.remove();
            }
          });
        }
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", trimRejections);
        } else {
          trimRejections();
        }
        window.addEventListener("resize", trimRejections);
      })();
    </script>
  </body>
</html>`;

  const response = new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": buildCacheControlHeader(CACHE_POLICIES.archive),
    },
  });

  putCachedResponse(url.origin, cachePath, response, ctx, CACHE_POLICIES.archive);
  return response;
}
