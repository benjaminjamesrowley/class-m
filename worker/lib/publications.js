import seedPublications from "../../src/_data/publications.json" with { type: "json" };
import { ensureFacetsBackfilled } from "./facets.js";
import { parseJsonArray, slugify } from "./utils.js";

const TRAILING_THE_META_KEY = "publications_the_normalized_v1";
const normalizedTheDbs = new WeakSet();

function normalizeKey(name) {
  return String(name || "").trim().toLowerCase();
}

/**
 * Converts trailing-article titles like "New Yorker, The" -> "The New Yorker".
 */
export function normalizeTrailingThePublication(rawName) {
  const clean = String(rawName || "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  const match = clean.match(/^(.+),\s*the$/i);
  if (match && match[1] && match[1].trim()) {
    return `The ${match[1].trim()}`;
  }
  return clean;
}

export function normalizePublicationList(items) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(items) ? items : []) {
    const clean = normalizeTrailingThePublication(raw);
    const key = normalizeKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * One-time idempotent D1 migration converting existing "Lorem Ipsum, The" entries
 * in `publications`, `submissions`, and `submission_publications` to "The Lorem Ipsum".
 */
export async function ensureTrailingTheNormalized(env) {
  if (!env || !env.DB) return false;
  if (normalizedTheDbs.has(env.DB)) return true;

  try {
    const flag = await env.DB.prepare("SELECT value FROM site_meta WHERE key = ?")
      .bind(TRAILING_THE_META_KEY)
      .first();
    if (flag && flag.value === "1") {
      normalizedTheDbs.add(env.DB);
      return true;
    }

    // 1. Normalize `publications` table rows ending in ", The"
    const { results: pubRows } = await env.DB.prepare(
      "SELECT name, active, COALESCE(note, '') AS note FROM publications WHERE LOWER(name) LIKE '%, the'"
    ).all();

    const pubStmts = [];
    for (const row of pubRows || []) {
      const oldName = String(row.name || "").trim();
      const newName = normalizeTrailingThePublication(oldName);
      if (!newName || newName === oldName) continue;
      pubStmts.push(env.DB.prepare("DELETE FROM publications WHERE name = ?").bind(oldName));
      pubStmts.push(
        env.DB.prepare(
          `INSERT INTO publications (name, active, note, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(name) DO UPDATE SET
             active = MAX(publications.active, excluded.active),
             note = CASE WHEN publications.note != '' THEN publications.note ELSE excluded.note END,
             updated_at = datetime('now')`
        ).bind(newName, Number(row.active) ? 1 : 0, String(row.note || ""))
      );
    }
    for (let i = 0; i < pubStmts.length; i += 50) {
      await env.DB.batch(pubStmts.slice(i, i + 50));
    }

    // 2. Normalize `submissions.rejected_by_json` and `suggested_publications_json`
    const { results: subRows } = await env.DB.prepare(
      `SELECT id, rejected_by_json, suggested_publications_json
       FROM submissions
       WHERE LOWER(rejected_by_json) LIKE '%, the%'
          OR LOWER(COALESCE(suggested_publications_json, '')) LIKE '%, the%'`
    ).all();

    const subStmts = [];
    for (const row of subRows || []) {
      const origRej = parseJsonArray(row.rejected_by_json);
      const normRej = normalizePublicationList(origRej);
      const origSug = parseJsonArray(row.suggested_publications_json);
      const normSug = normalizePublicationList(origSug);

      const rejChanged = JSON.stringify(origRej) !== JSON.stringify(normRej);
      const sugChanged = JSON.stringify(origSug) !== JSON.stringify(normSug);
      if (!rejChanged && !sugChanged) continue;

      subStmts.push(
        env.DB.prepare(
          `UPDATE submissions
           SET rejected_by_json = ?, suggested_publications_json = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).bind(JSON.stringify(normRej), JSON.stringify(normSug), row.id)
      );

      // Keep `submission_publications` join table in sync if migration 0006 is present
      subStmts.push(
        env.DB.prepare("DELETE FROM submission_publications WHERE submission_id = ?").bind(row.id)
      );
      for (const pubName of normRej) {
        const pubSlug = slugify(pubName);
        if (!pubSlug) continue;
        subStmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO submission_publications (submission_id, pub_name, pub_slug) VALUES (?, ?, ?)"
          ).bind(row.id, pubName, pubSlug)
        );
      }
    }

    for (let i = 0; i < subStmts.length; i += 50) {
      try {
        await env.DB.batch(subStmts.slice(i, i + 50));
      } catch {
        // If submission_publications doesn't exist yet, fall back to updating submissions only
        const fallback = subStmts.filter((s) => s && typeof s.run === "function");
        for (const stmt of fallback) {
          await stmt.run().catch(() => {});
        }
        break;
      }
    }

    await env.DB.prepare("INSERT OR REPLACE INTO site_meta (key, value) VALUES (?, '1')")
      .bind(TRAILING_THE_META_KEY)
      .run();

    normalizedTheDbs.add(env.DB);
    return true;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "publications_trailing_the_normalize_warning",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return false;
  }
}

export function getSeedPublicationNames() {
  const seen = new Map();
  for (const name of Array.isArray(seedPublications) ? seedPublications : []) {
    const clean = String(name || "").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export async function ensurePublicationsSeeded(env) {
  if (!env || !env.DB) return false;

  try {
    const seededRow = await env.DB.prepare(
      "SELECT value FROM site_meta WHERE key = 'publications_seeded'"
    ).first();
    if (seededRow && seededRow.value === "1") {
      return true;
    }

    const seedNames = getSeedPublicationNames();
    const chunkSize = 50;
    for (let i = 0; i < seedNames.length; i += chunkSize) {
      const chunk = seedNames.slice(i, i + chunkSize);
      const stmts = chunk.map((name) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO publications (name, active, note, updated_at) VALUES (?, 1, '', datetime('now'))"
        ).bind(name)
      );
      await env.DB.batch(stmts);
    }

    await env.DB.prepare(
      "INSERT OR REPLACE INTO site_meta (key, value) VALUES ('publications_seeded', '1')"
    ).run();

    return true;
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "publications_seed_warning",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return false;
  }
}

export async function getActivePublicationNames(env) {
  if (!env || !env.DB) {
    return getSeedPublicationNames();
  }

  const seeded = await ensurePublicationsSeeded(env);
  await ensureTrailingTheNormalized(env);

  if (seeded) {
    try {
      const { results } = await env.DB.prepare(
        "SELECT name FROM publications WHERE active = 1"
      ).all();
      const names = (results || [])
        .map((r) => String(r.name || "").trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
      return names;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "publications_active_query_warning",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Fallback if migration 0003 hasn't been applied yet
  const seen = new Map();
  for (const name of getSeedPublicationNames()) {
    seen.set(name.toLowerCase(), name);
  }
  try {
    const { results } = await env.DB.prepare("SELECT name FROM publications").all();
    for (const row of results || []) {
      const clean = String(row.name || "").trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.set(clean.toLowerCase(), clean);
      }
    }
  } catch {
    // Ignore pre-migration errors
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export async function getPublicationNotesMap(env) {
  const notes = {};
  if (!env || !env.DB) return notes;

  try {
    const { results } = await env.DB.prepare(
      "SELECT name, note, active FROM publications WHERE TRIM(COALESCE(note, '')) != ''"
    ).all();
    for (const row of results || []) {
      const cleanName = String(row.name || "").trim();
      const cleanNote = String(row.note || "").trim();
      if (!cleanName || !cleanNote) continue;
      const venueSlug = slugify(cleanName);
      if (venueSlug) {
        notes[venueSlug] = {
          name: cleanName,
          note: cleanNote,
          retired: Number(row.active) === 0,
        };
      }
    }
  } catch {
    // Gracefully return empty map if migration 0003 hasn't been applied yet
  }
  return notes;
}

export async function listPublicationsWithUsage(env) {
  const seeded = await ensurePublicationsSeeded(env);
  await ensureTrailingTheNormalized(env);

  let pubRows = [];
  if (seeded) {
    const res = await env.DB.prepare(
      "SELECT name, active, COALESCE(note, '') AS note, created_at, updated_at FROM publications"
    ).all();
    pubRows = res.results || [];
  } else {
    // Fallback before migration 0003
    const fallbackNames = await getActivePublicationNames(env);
    pubRows = fallbackNames.map((name) => ({
      name,
      active: 1,
      note: "",
      created_at: "",
      updated_at: "",
    }));
  }

  const facetsReady = await ensureFacetsBackfilled(env);
  const usageByKey = new Map();

  if (facetsReady) {
    // Indexed SQL aggregation instead of scanning & JSON-parsing every submission
    const [totalsRes, liveRes] = await Promise.all([
      env.DB.prepare(
        `SELECT sp.pub_slug, MAX(sp.pub_name) AS display_name, COUNT(*) AS total_count
         FROM submission_publications sp
         GROUP BY sp.pub_slug`
      ).all(),
      env.DB.prepare(
        `SELECT sp.pub_slug, sp.pub_name, s.id, s.slug, s.title
         FROM submission_publications sp
         INNER JOIN submissions s ON s.id = sp.submission_id
         WHERE s.status = 'published'`
      ).all(),
    ]);

    for (const row of totalsRes.results || []) {
      const key = normalizeKey(row.display_name);
      if (!key) continue;
      usageByKey.set(key, {
        displayName: String(row.display_name || "").trim(),
        liveStories: [],
        totalCount: Number(row.total_count) || 0,
      });
    }

    for (const row of liveRes.results || []) {
      const key = normalizeKey(row.pub_name);
      if (!key) continue;
      if (!usageByKey.has(key)) {
        usageByKey.set(key, {
          displayName: String(row.pub_name || "").trim(),
          liveStories: [],
          totalCount: 1,
        });
      }
      usageByKey.get(key).liveStories.push({
        id: row.id,
        slug: row.slug,
        title: row.title,
      });
    }
  } else {
    const { results: subRows } = await env.DB.prepare(
      "SELECT id, slug, title, status, rejected_by_json FROM submissions"
    ).all();

    for (const row of subRows || []) {
      const venues = parseJsonArray(row.rejected_by_json);
      const seenInStory = new Set();
      for (const rawVenue of venues) {
        const venue = String(rawVenue || "").trim();
        const key = normalizeKey(venue);
        if (!key || seenInStory.has(key)) continue;
        seenInStory.add(key);

        if (!usageByKey.has(key)) {
          usageByKey.set(key, {
            displayName: venue,
            liveStories: [],
            totalCount: 0,
          });
        }
        const entry = usageByKey.get(key);
        entry.totalCount += 1;
        if (row.status === "published") {
          entry.liveStories.push({
            id: row.id,
            slug: row.slug,
            title: row.title,
          });
        }
      }
    }
  }

  const byKey = new Map();
  for (const row of pubRows) {
    const cleanName = String(row.name || "").trim();
    const key = normalizeKey(cleanName);
    if (!key) continue;
    const usage = usageByKey.get(key);
    byKey.set(key, {
      name: cleanName,
      slug: slugify(cleanName),
      active: Number(row.active) !== 0,
      note: String(row.note || "").trim(),
      inDirectory: true,
      liveCount: usage ? usage.liveStories.length : 0,
      totalCount: usage ? usage.totalCount : 0,
      liveStories: usage ? usage.liveStories : [],
    });
  }

  // Also surface any publication names present on live stories that aren't in the publications table yet
  for (const [key, usage] of usageByKey.entries()) {
    if (!byKey.has(key) && usage.liveStories.length > 0) {
      byKey.set(key, {
        name: usage.displayName,
        slug: slugify(usage.displayName),
        active: false,
        note: "",
        inDirectory: false,
        liveCount: usage.liveStories.length,
        totalCount: usage.totalCount,
        liveStories: usage.liveStories,
      });
    }
  }

  const publications = Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
  return {
    seeded,
    publications,
    activeCount: publications.filter((p) => p.active).length,
    retiredCount: publications.filter((p) => !p.active).length,
  };
}

export async function addPublication(env, rawName) {
  const name = normalizeTrailingThePublication(rawName);
  if (!name) throw new Error("Publication name is required.");
  if (name.length > 140) throw new Error("Publication name is too long (max 140 characters).");

  await ensurePublicationsSeeded(env);

  // Check for case-insensitive existing entry
  const existing = await env.DB.prepare(
    "SELECT name, active FROM publications WHERE LOWER(name) = LOWER(?) LIMIT 1"
  )
    .bind(name)
    .first();

  if (existing) {
    if (Number(existing.active) === 1) {
      throw new Error(`"${existing.name}" is already in the standard publication list.`);
    }
    await env.DB.prepare(
      "UPDATE publications SET active = 1, updated_at = datetime('now') WHERE name = ?"
    )
      .bind(existing.name)
      .run();
    return { name: existing.name, restored: true };
  }

  await env.DB.prepare(
    "INSERT INTO publications (name, active, note, updated_at) VALUES (?, 1, '', datetime('now'))"
  )
    .bind(name)
    .run();

  return { name, restored: false };
}

function replaceVenueInList(venues, oldName, newName) {
  const oldKey = normalizeKey(oldName);
  const next = [];
  const seen = new Set();
  let changed = false;

  for (const raw of venues) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const isMatch = normalizeKey(clean) === oldKey;
    if (isMatch) changed = true;

    const candidate = isMatch ? newName : clean;
    if (!candidate) continue;

    const candKey = normalizeKey(candidate);
    if (!seen.has(candKey)) {
      seen.add(candKey);
      next.push(candidate);
    }
  }

  return { list: next, changed };
}

async function rewriteVenueAcrossSubmissions(env, oldName, newNameOrNull) {
  const facetsReady = await ensureFacetsBackfilled(env);
  const oldSlug = slugify(oldName);
  const newSlug = newNameOrNull ? slugify(newNameOrNull) : "";

  let rows = [];
  if (facetsReady && oldSlug) {
    // Query ONLY submissions that actually reference this publication via the index
    const res = await env.DB.prepare(
      `SELECT s.id, s.slug, s.status, s.rejected_by_json
       FROM submissions s
       INNER JOIN submission_publications sp ON sp.submission_id = s.id
       WHERE sp.pub_slug = ?`
    )
      .bind(oldSlug)
      .all();
    rows = res.results || [];
  } else {
    const res = await env.DB.prepare(
      "SELECT id, slug, status, rejected_by_json FROM submissions"
    ).all();
    rows = res.results || [];
  }

  const updateStmts = [];
  const affectedLiveSlugs = [];
  let updatedSubmissionsCount = 0;

  for (const row of rows) {
    const current = parseJsonArray(row.rejected_by_json);
    const { list, changed } = replaceVenueInList(current, oldName, newNameOrNull);
    if (!changed) continue;

    updatedSubmissionsCount += 1;
    if (row.status === "published" || row.status === "delisted") {
      affectedLiveSlugs.push(row.slug);
    }
    updateStmts.push(
      env.DB.prepare(
        "UPDATE submissions SET rejected_by_json = ?, updated_at = datetime('now') WHERE id = ?"
      ).bind(JSON.stringify(list), row.id)
    );
    if (facetsReady && oldSlug) {
      updateStmts.push(
        env.DB.prepare(
          "DELETE FROM submission_publications WHERE submission_id = ? AND pub_slug = ?"
        ).bind(row.id, oldSlug)
      );
      if (newNameOrNull && newSlug) {
        updateStmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO submission_publications (submission_id, pub_name, pub_slug) VALUES (?, ?, ?)"
          ).bind(row.id, newNameOrNull, newSlug)
        );
      }
    }
  }

  const chunkSize = 50;
  for (let i = 0; i < updateStmts.length; i += chunkSize) {
    await env.DB.batch(updateStmts.slice(i, i + chunkSize));
  }

  return { updatedSubmissionsCount, affectedLiveSlugs };
}

export async function renamePublication(env, { oldName, newName, scope = "all", note = "" }) {
  const cleanOld = String(oldName || "").trim();
  const cleanNew = String(newName || "").trim();
  const cleanNote = String(note || "").trim().slice(0, 500);
  const cleanScope = scope === "future" ? "future" : "all";

  if (!cleanOld) throw new Error("Original publication name is required.");
  if (!cleanNew) throw new Error("New publication name is required.");
  if (cleanNew.length > 140) throw new Error("New publication name is too long (max 140 characters).");
  if (cleanOld === cleanNew) throw new Error("New name must be different from the current name.");

  await ensurePublicationsSeeded(env);

  // Prevent accidentally colliding with a distinct existing active entry (case-insensitive) — guide to Consolidate instead
  const conflicting = await env.DB.prepare(
    "SELECT name FROM publications WHERE LOWER(name) = LOWER(?) AND LOWER(name) != LOWER(?) LIMIT 1"
  )
    .bind(cleanNew, cleanOld)
    .first();

  if (conflicting) {
    throw new Error(
      `"${conflicting.name}" already exists in the list. Use Consolidate to merge "${cleanOld}" into "${conflicting.name}".`
    );
  }

  if (cleanScope === "all") {
    const { updatedSubmissionsCount, affectedLiveSlugs } = await rewriteVenueAcrossSubmissions(
      env,
      cleanOld,
      cleanNew
    );

    await env.DB.batch([
      env.DB.prepare("DELETE FROM publications WHERE LOWER(name) = LOWER(?)").bind(cleanOld),
      env.DB.prepare(
        `INSERT INTO publications (name, active, note, updated_at)
         VALUES (?, 1, '', datetime('now'))
         ON CONFLICT(name) DO UPDATE SET active = 1, updated_at = datetime('now')`
      ).bind(cleanNew),
    ]);

    return {
      oldName: cleanOld,
      newName: cleanNew,
      scope: "all",
      updatedSubmissionsCount,
      affectedLiveSlugs,
    };
  }

  // scope === "future": add newName as active, retire oldName with optional explainer note
  if (normalizeKey(cleanOld) === normalizeKey(cleanNew)) {
    throw new Error(
      'Changing only capitalization requires "All existing stories & dropdown" since both names share the same key.'
    );
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO publications (name, active, note, updated_at)
       VALUES (?, 0, ?, datetime('now'))
       ON CONFLICT(name) DO UPDATE SET active = 0, note = excluded.note, updated_at = datetime('now')`
    ).bind(cleanOld, cleanNote),
    env.DB.prepare(
      `INSERT INTO publications (name, active, note, updated_at)
       VALUES (?, 1, '', datetime('now'))
       ON CONFLICT(name) DO UPDATE SET active = 1, updated_at = datetime('now')`
    ).bind(cleanNew),
  ]);

  return {
    oldName: cleanOld,
    newName: cleanNew,
    scope: "future",
    note: cleanNote,
    updatedSubmissionsCount: 0,
    affectedLiveSlugs: [],
  };
}

export async function removePublication(env, { name, scope = "future", note = "" }) {
  const cleanName = String(name || "").trim();
  const cleanNote = String(note || "").trim().slice(0, 500);
  const cleanScope = scope === "all" ? "all" : "future";

  if (!cleanName) throw new Error("Publication name is required.");

  await ensurePublicationsSeeded(env);

  if (cleanScope === "all") {
    const { updatedSubmissionsCount, affectedLiveSlugs } = await rewriteVenueAcrossSubmissions(
      env,
      cleanName,
      null
    );

    await env.DB.prepare("DELETE FROM publications WHERE LOWER(name) = LOWER(?)")
      .bind(cleanName)
      .run();

    return {
      name: cleanName,
      scope: "all",
      updatedSubmissionsCount,
      affectedLiveSlugs,
    };
  }

  // scope === "future": check if any submission references it or if a note was given
  const { results } = await env.DB.prepare("SELECT rejected_by_json FROM submissions").all();
  const key = normalizeKey(cleanName);
  let usedAnywhere = false;
  for (const row of results || []) {
    if (parseJsonArray(row.rejected_by_json).some((v) => normalizeKey(v) === key)) {
      usedAnywhere = true;
      break;
    }
  }

  if (usedAnywhere || cleanNote) {
    await env.DB.prepare(
      `INSERT INTO publications (name, active, note, updated_at)
       VALUES (?, 0, ?, datetime('now'))
       ON CONFLICT(name) DO UPDATE SET active = 0, note = excluded.note, updated_at = datetime('now')`
    )
      .bind(cleanName, cleanNote)
      .run();

    return {
      name: cleanName,
      scope: "future",
      retired: true,
      note: cleanNote,
      updatedSubmissionsCount: 0,
      affectedLiveSlugs: [],
    };
  }

  await env.DB.prepare("DELETE FROM publications WHERE LOWER(name) = LOWER(?)")
    .bind(cleanName)
    .run();

  return {
    name: cleanName,
    scope: "future",
    retired: false,
    note: "",
    updatedSubmissionsCount: 0,
    affectedLiveSlugs: [],
  };
}

export async function consolidatePublications(env, { sourceName, targetName }) {
  const cleanSource = String(sourceName || "").trim();
  const cleanTarget = String(targetName || "").trim();

  if (!cleanSource || !cleanTarget) {
    throw new Error("Both source and target publication names are required.");
  }
  if (normalizeKey(cleanSource) === normalizeKey(cleanTarget)) {
    throw new Error("Source and target publications must be different.");
  }

  await ensurePublicationsSeeded(env);

  const { updatedSubmissionsCount, affectedLiveSlugs } = await rewriteVenueAcrossSubmissions(
    env,
    cleanSource,
    cleanTarget
  );

  await env.DB.batch([
    env.DB.prepare("DELETE FROM publications WHERE LOWER(name) = LOWER(?)").bind(cleanSource),
    env.DB.prepare(
      `INSERT INTO publications (name, active, note, updated_at)
       VALUES (?, 1, '', datetime('now'))
       ON CONFLICT(name) DO UPDATE SET active = 1, updated_at = datetime('now')`
    ).bind(cleanTarget),
  ]);

  return {
    sourceName: cleanSource,
    targetName: cleanTarget,
    updatedSubmissionsCount,
    affectedLiveSlugs,
  };
}

export async function updatePublicationNote(env, { name, note = "", active }) {
  const cleanName = String(name || "").trim();
  const cleanNote = String(note || "").trim().slice(0, 500);
  if (!cleanName) throw new Error("Publication name is required.");

  await ensurePublicationsSeeded(env);

  if (typeof active === "boolean") {
    const activeInt = active ? 1 : 0;
    await env.DB.prepare(
      `INSERT INTO publications (name, active, note, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(name) DO UPDATE SET active = excluded.active, note = excluded.note, updated_at = datetime('now')`
    )
      .bind(cleanName, activeInt, cleanNote)
      .run();
    return { name: cleanName, active, note: cleanNote };
  }

  await env.DB.prepare(
    `INSERT INTO publications (name, active, note, updated_at)
     VALUES (?, 0, ?, datetime('now'))
     ON CONFLICT(name) DO UPDATE SET note = excluded.note, updated_at = datetime('now')`
  )
    .bind(cleanName, cleanNote)
    .run();

  return { name: cleanName, note: cleanNote };
}
