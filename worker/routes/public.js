import seedPublications from "../../src/_data/publications.json";
import siteConfig from "../../src/_data/site.json";
import { getCachedResponse, putCachedResponse } from "../lib/cache.js";
import { escapeHtml, sanitizeHttpUrl } from "../lib/markdown.js";
import { jsonResponse, parseJsonArray, slugify, storyRowToDetail, storyRowToSummary } from "../lib/utils.js";

const PUBLIC_JSON_CACHE = "public, max-age=60, s-maxage=300";
const PUBLIC_HTML_CACHE = "public, max-age=60, s-maxage=300";

function renderStatusDocument({ title, eyebrow, heading, body, noIndex = false, status = 200 }) {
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

  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": status === 410 ? "public, max-age=300" : "no-store",
    },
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
  const wordPart = `<span>·</span><span>${story.wordCount} words (${story.readMinutes} min)</span>`;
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
    rewriter = rewriter
      .on("#story-overlay", {
        element(el) {
          el.removeAttribute("hidden");
        },
      })
      .on("#overlay-star-id", {
        element(el) {
          el.setInnerContent(`CLASS-M // ${initialStory.slug.toUpperCase()}`);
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
  headers.set("Cache-Control", PUBLIC_HTML_CACHE);

  return new Response(transformed.body, {
    status: 200,
    headers,
  });
}

// =========================================================================
// GET /api/stories — Lightweight metadata-only catalog (scales to 10k+ stars)
// =========================================================================
export async function handleGetStories(request, env, ctx) {
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const url = new URL(request.url);
  const cached = await getCachedResponse(url.origin, "/api/stories");
  if (cached) return cached;

  const { results } = await env.DB.prepare(
    `SELECT s.slug, s.title, s.author_id,
            COALESCE(NULLIF(a.name, ''), s.author_name) AS author_name,
            s.genres_json, s.rejected_by_json, s.word_count,
            COALESCE(s.published_at, s.created_at) AS display_date
     FROM submissions s
     LEFT JOIN authors a ON a.id = s.author_id
     WHERE s.status = 'published'
     ORDER BY COALESCE(s.published_at, s.created_at) DESC`
  ).all();

  const stories = (results || []).map(storyRowToSummary);
  const response = jsonResponse(
    { stories, total: stories.length },
    200,
    { "Cache-Control": PUBLIC_JSON_CACHE }
  );

  putCachedResponse(url.origin, "/api/stories", response, ctx);
  return response;
}

// =========================================================================
// GET /api/stories/:slug — Full story body + author bio (lazy-loaded on click)
// =========================================================================
export async function handleGetStoryBySlug(request, env, ctx, rawSlug) {
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const slug = slugify(decodeURIComponent(rawSlug || ""));
  if (!slug) return jsonResponse({ error: "Story not found." }, 404);

  const url = new URL(request.url);
  const cachePath = `/api/stories/${encodeURIComponent(slug)}`;
  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return cached;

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
    return jsonResponse({ error: "Story not found." }, 404);
  }

  if (row.status === "delisted") {
    return jsonResponse(
      { delisted: true, slug, message: "This story has been delisted from the Class-M archive." },
      410,
      { "Cache-Control": "public, max-age=300" }
    );
  }

  const detail = storyRowToDetail(row);
  const response = jsonResponse(detail, 200, { "Cache-Control": PUBLIC_JSON_CACHE });
  putCachedResponse(url.origin, cachePath, response, ctx);
  return response;
}

// =========================================================================
// GET /api/stories/batch?slugs=a,b,c — Batched story detail prefetch (max 20)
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
    return jsonResponse({ stories: {} }, 200, { "Cache-Control": "public, max-age=60" });
  }

  const cachePath = `/api/stories/batch?slugs=${uniqueSlugs.map(encodeURIComponent).join(",")}`;
  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return cached;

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

  const response = jsonResponse(
    { stories: storiesBySlug },
    200,
    { "Cache-Control": "public, max-age=60, s-maxage=60" }
  );
  putCachedResponse(url.origin, cachePath, response, ctx);
  return response;
}

// =========================================================================
// GET /api/publications & /publications.json — Static seed + D1-approved venues
// =========================================================================
export async function handleGetPublications(request, env, ctx) {
  const url = new URL(request.url);
  const cachePath = "/api/publications";
  const cached = await getCachedResponse(url.origin, cachePath);
  if (cached) return cached;

  const seen = new Map();
  for (const name of Array.isArray(seedPublications) ? seedPublications : []) {
    const clean = String(name || "").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }

  if (env.DB) {
    try {
      const { results } = await env.DB.prepare("SELECT name FROM publications").all();
      for (const row of results || []) {
        const clean = String(row.name || "").trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.set(clean.toLowerCase(), clean);
        }
      }
    } catch (err) {
      // Gracefully fall back to seed list if publications table hasn't been migrated yet
      console.error(
        JSON.stringify({
          event: "publications_query_warning",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  const merged = Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  const response = jsonResponse(merged, 200, {
    "Cache-Control": "public, max-age=300, s-maxage=600",
  });
  putCachedResponse(url.origin, cachePath, response, ctx);
  return response;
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
  if (cached) return cached;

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
    return renderStatusDocument({
      title: "Star Not Found",
      eyebrow: "SIGNAL LOST // 404",
      heading: "No Star at These Coordinates",
      body: "We could not locate a story at this address in the Class-M archive.",
      noIndex: true,
      status: 404,
    });
  }

  if (row.status === "delisted") {
    return renderStatusDocument({
      title: "Story Delisted",
      eyebrow: "TRANSMISSION ARCHIVED // SIGNAL LOST",
      heading: "This Story Has Been Delisted",
      body: `The story previously located at this address has been delisted and is no longer part of the ${siteConfig.name || "CLASS-M"} archive.`,
      noIndex: true,
      status: 410,
    });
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
  });

  putCachedResponse(url.origin, canonicalPath, response, ctx);
  return response;
}

// =========================================================================
// GET /constellation/(genre|rejected-by|author)/:slug/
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

  let displayName = param
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
  let count = 0;

  if (env.DB) {
    try {
      if (type === "author") {
        const author = await env.DB.prepare("SELECT name FROM authors WHERE id = ?")
          .bind(param)
          .first();
        if (author && author.name) {
          displayName = author.name;
        } else {
          const sub = await env.DB.prepare(
            "SELECT author_name FROM submissions WHERE author_id = ? AND status = 'published' LIMIT 1"
          )
            .bind(param)
            .first();
          if (sub && sub.author_name) displayName = sub.author_name;
        }
      } else {
        const col = type === "genre" ? "genres_json" : "rejected_by_json";
        const { results } = await env.DB.prepare(
          `SELECT ${col} AS list_json FROM submissions WHERE status = 'published'`
        ).all();
        for (const row of results || []) {
          const items = parseJsonArray(row.list_json);
          for (const item of items) {
            if (slugify(item) === param) {
              displayName = item;
              count += 1;
              break;
            }
          }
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
  return applyShellRewriter(assetRes, {
    pageTitle,
    pageDescription,
    ogType: "website",
    canonicalUrl: `${siteUrl}${canonicalPath}`,
    initialGenreSlug: type === "genre" ? param : "",
    initialVenueSlug: type === "rejected-by" ? param : "",
    initialAuthorId: type === "author" ? param : "",
  });
}
