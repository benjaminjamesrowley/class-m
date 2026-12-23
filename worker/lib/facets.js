// Normalized facet join-table helpers (`submission_genres` & `submission_publications`).
// Keeps indexed lookup tables synchronized alongside `genres_json` & `rejected_by_json`
// so constellation pages and publication management never full-scan `submissions`.

import { parseJsonArray, slugify } from "./utils.js";

const BACKFILL_META_KEY = "facets_backfilled_v1";
const backfilledDbs = new WeakSet();

export function resetFacetsBackfillCache() {
  // WeakSet entries expire automatically with DB instances; helper provided for test clarity.
}

function dedupeFacetItems(items) {
  const seen = new Map();
  for (const raw of Array.isArray(items) ? items : []) {
    const name = String(raw || "").trim();
    if (!name) continue;
    const slug = slugify(name);
    if (!slug || seen.has(slug)) continue;
    seen.set(slug, { name, slug });
  }
  return Array.from(seen.values());
}

export function buildFacetSyncStatements(env, submissionId, { genres, rejectedBy }) {
  if (!env || !env.DB || !submissionId) return [];
  const stmts = [
    env.DB.prepare("DELETE FROM submission_genres WHERE submission_id = ?").bind(submissionId),
    env.DB.prepare("DELETE FROM submission_publications WHERE submission_id = ?").bind(submissionId),
  ];

  for (const g of dedupeFacetItems(genres)) {
    stmts.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO submission_genres (submission_id, genre_name, genre_slug) VALUES (?, ?, ?)"
      ).bind(submissionId, g.name, g.slug)
    );
  }

  for (const p of dedupeFacetItems(rejectedBy)) {
    stmts.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO submission_publications (submission_id, pub_name, pub_slug) VALUES (?, ?, ?)"
      ).bind(submissionId, p.name, p.slug)
    );
  }

  return stmts;
}

export function buildFacetDeleteStatements(env, submissionId) {
  if (!env || !env.DB || !submissionId) return [];
  return [
    env.DB.prepare("DELETE FROM submission_genres WHERE submission_id = ?").bind(submissionId),
    env.DB.prepare("DELETE FROM submission_publications WHERE submission_id = ?").bind(submissionId),
  ];
}

export async function syncFacetsForSubmission(env, submissionId, { genres, rejectedBy }) {
  if (!env || !env.DB || !submissionId) return;
  try {
    const stmts = buildFacetSyncStatements(env, submissionId, { genres, rejectedBy });
    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "facets_sync_warning",
        submissionId,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

export async function ensureFacetsBackfilled(env) {
  if (!env || !env.DB) return false;
  if (backfilledDbs.has(env.DB)) return true;

  try {
    const flag = await env.DB.prepare("SELECT value FROM site_meta WHERE key = ?")
      .bind(BACKFILL_META_KEY)
      .first();
    if (flag && flag.value === "1") {
      backfilledDbs.add(env.DB);
      return true;
    }

    const { results } = await env.DB.prepare(
      "SELECT id, genres_json, rejected_by_json FROM submissions"
    ).all();

    const stmts = [];
    for (const row of results || []) {
      for (const g of dedupeFacetItems(parseJsonArray(row.genres_json))) {
        stmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO submission_genres (submission_id, genre_name, genre_slug) VALUES (?, ?, ?)"
          ).bind(row.id, g.name, g.slug)
        );
      }
      for (const p of dedupeFacetItems(parseJsonArray(row.rejected_by_json))) {
        stmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO submission_publications (submission_id, pub_name, pub_slug) VALUES (?, ?, ?)"
          ).bind(row.id, p.name, p.slug)
        );
      }
    }

    const chunkSize = 80;
    for (let i = 0; i < stmts.length; i += chunkSize) {
      await env.DB.batch(stmts.slice(i, i + chunkSize));
    }

    await env.DB.prepare("INSERT OR REPLACE INTO site_meta (key, value) VALUES (?, '1')")
      .bind(BACKFILL_META_KEY)
      .run();

    backfilledDbs.add(env.DB);
    return true;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "facets_backfill_warning",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return false;
  }
}

/**
 * Indexed constellation lookup for genre or rejected-by slug.
 * Reads ONLY matching join-table rows instead of scanning all published submissions.
 */
export async function lookupConstellationStats(env, type, slug) {
  if (!env || !env.DB || !slug) return { count: 0, displayName: "" };

  const ready = await ensureFacetsBackfilled(env);
  if (ready) {
    try {
      if (type === "genre") {
        const row = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt, MAX(sg.genre_name) AS display_name
           FROM submission_genres sg
           INNER JOIN submissions s ON s.id = sg.submission_id
           WHERE sg.genre_slug = ? AND s.status = 'published'`
        )
          .bind(slug)
          .first();
        return {
          count: Number(row && row.cnt) || 0,
          displayName: String((row && row.display_name) || "").trim(),
        };
      }

      if (type === "rejected-by") {
        const row = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt, MAX(sp.pub_name) AS display_name
           FROM submission_publications sp
           INNER JOIN submissions s ON s.id = sp.submission_id
           WHERE sp.pub_slug = ? AND s.status = 'published'`
        )
          .bind(slug)
          .first();
        return {
          count: Number(row && row.cnt) || 0,
          displayName: String((row && row.display_name) || "").trim(),
        };
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "facets_constellation_query_warning",
          type,
          slug,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Fallback if migration 0006 hasn't run in a local dev DB yet
  const col = type === "genre" ? "genres_json" : "rejected_by_json";
  const { results } = await env.DB.prepare(
    `SELECT ${col} AS list_json FROM submissions WHERE status = 'published'`
  ).all();
  let count = 0;
  let displayName = "";
  for (const row of results || []) {
    const items = parseJsonArray(row.list_json);
    for (const item of items) {
      if (slugify(item) === slug) {
        displayName = item;
        count += 1;
        break;
      }
    }
  }
  return { count, displayName };
}
