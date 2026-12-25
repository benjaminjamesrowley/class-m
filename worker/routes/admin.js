import { fetchCloudflareInsights } from "../lib/analytics.js";
import { authorizeAdminRequest, buildAdminUnauthorizedResponse } from "../lib/auth.js";
import { bumpDataVersion, bumpDataVersionStatement, purgePublicCaches } from "../lib/cache.js";
import {
  sendAuthorDeclinedEmail,
  sendAuthorDelistedEmail,
  sendAuthorLiveEmail,
} from "../lib/email.js";
import { buildFacetDeleteStatements, buildFacetSyncStatements } from "../lib/facets.js";
import { renderMarkdown } from "../lib/markdown.js";
import { verifyDraftSafeToDelete } from "../lib/payments.js";
import {
  addPublication,
  consolidatePublications,
  ensureTrailingTheNormalized,
  listPublicationsWithUsage,
  normalizePublicationList,
  removePublication,
  renamePublication,
  updatePublicationNote,
} from "../lib/publications.js";
import { countWords, jsonResponse, slugify } from "../lib/utils.js";

function parseIsoDateOnly(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
}

function parseDbTimestampMs(ts) {
  if (!ts) return NaN;
  const normalized = String(ts).includes("T") ? String(ts) : String(ts).replace(" ", "T") + "Z";
  return Date.parse(normalized);
}

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}

function buildTimeSeries(rows, fromDateStr, toDateStr) {
  const completedRows = rows.filter((r) => r.status !== "pending_payment");

  const todayStr = formatUtcDate(new Date());
  let startStr = fromDateStr;
  let endStr = toDateStr || todayStr;

  if (!startStr) {
    if (completedRows.length > 0) {
      startStr = String(completedRows[0].created_at || todayStr).slice(0, 10);
    } else {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - 29);
      startStr = formatUtcDate(d);
    }
  }

  if (startStr > endStr) {
    startStr = endStr;
  }

  const startMs = Date.parse(`${startStr}T00:00:00Z`);
  const endMs = Date.parse(`${endStr}T00:00:00Z`);
  const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);

  let granularity = "day";
  if (spanDays > 365) {
    granularity = "month";
  } else if (spanDays > 90) {
    granularity = "week";
  }

  function bucketKeyForDateStr(dateStr) {
    if (granularity === "month") return dateStr.slice(0, 7);
    if (granularity === "week") {
      const d = new Date(`${dateStr}T00:00:00Z`);
      const day = d.getUTCDay();
      const diffToMon = (day + 6) % 7;
      d.setUTCDate(d.getUTCDate() - diffToMon);
      return formatUtcDate(d);
    }
    return dateStr;
  }

  const buckets = new Map();
  const cursor = new Date(`${startStr}T00:00:00Z`);
  const endDate = new Date(`${endStr}T00:00:00Z`);

  if (granularity === "month") {
    cursor.setUTCDate(1);
    while (cursor <= endDate) {
      const key = formatUtcDate(cursor).slice(0, 7);
      if (!buckets.has(key)) buckets.set(key, { date: key, all: 0, paid: 0 });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  } else if (granularity === "week") {
    const startKey = bucketKeyForDateStr(startStr);
    const weekCursor = new Date(`${startKey}T00:00:00Z`);
    while (weekCursor <= endDate) {
      const key = formatUtcDate(weekCursor);
      if (!buckets.has(key)) buckets.set(key, { date: key, all: 0, paid: 0 });
      weekCursor.setUTCDate(weekCursor.getUTCDate() + 7);
    }
  } else {
    while (cursor <= endDate) {
      const key = formatUtcDate(cursor);
      buckets.set(key, { date: key, all: 0, paid: 0 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  for (const row of completedRows) {
    const dayStr = String(row.created_at || "").slice(0, 10);
    if (!dayStr) continue;
    const key = bucketKeyForDateStr(dayStr);
    if (!buckets.has(key)) {
      buckets.set(key, { date: key, all: 0, paid: 0 });
    }
    const bucket = buckets.get(key);
    bucket.all += 1;
    if (!row.promo_code) {
      bucket.paid += 1;
    }
  }

  return {
    granularity,
    from: startStr,
    to: endStr,
    points: Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

const ADMIN_LIST_COLUMNS = `
  id, status, title, slug, author_id, author_name, email,
  genres_json, rejected_by_json, suggested_publications_json,
  word_count, referral_source, referral_detail, promo_code,
  payment_status_detail, status_reason, created_at, updated_at,
  published_at, reminder_sent_at
`;

function hydrateSubmissionRow(row) {
  return {
    ...row,
    genres: JSON.parse(row.genres_json || "[]"),
    rejectedBy: JSON.parse(row.rejected_by_json || "[]"),
    suggestedPublications: JSON.parse(row.suggested_publications_json || "[]"),
  };
}

export async function handleAdminSubmissions(request, env) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  await ensureTrailingTheNormalized(env);

  const url = new URL(request.url);
  const searchQuery = String(url.searchParams.get("q") || "").trim();
  const status = url.searchParams.get("status") || "paid";
  const allowed = new Set(["paid", "pending_payment", "published", "declined", "delisted", "all"]);
  const safeStatus = allowed.has(status) ? status : "paid";

  const rawPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
  const rawLimit = Number.parseInt(url.searchParams.get("limit") || "25", 10);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 25;
  const requestedPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

  let whereSql = "";
  let whereBinds = [];
  let orderSql = "ORDER BY created_at DESC";

  if (searchQuery) {
    const like = `%${searchQuery.toLowerCase()}%`;
    whereSql = `WHERE LOWER(title) LIKE ?
       OR LOWER(author_name) LIKE ?
       OR LOWER(email) LIKE ?
       OR LOWER(slug) LIKE ?
       OR LOWER(id) LIKE ?
       OR LOWER(COALESCE(promo_code, '')) LIKE ?
       OR LOWER(COALESCE(rejected_by_json, '')) LIKE ?
       OR LOWER(COALESCE(suggested_publications_json, '')) LIKE ?`;
    whereBinds = [like, like, like, like, like, like, like, like];
  } else if (safeStatus === "paid") {
    whereSql = "WHERE status = 'paid'";
    orderSql = "ORDER BY created_at ASC"; // FIFO editorial queue
  } else if (safeStatus !== "all") {
    whereSql = "WHERE status = ?";
    whereBinds = [safeStatus];
  }

  const countStmt = whereBinds.length
    ? env.DB.prepare(`SELECT COUNT(*) AS cnt FROM submissions ${whereSql}`).bind(...whereBinds)
    : env.DB.prepare(`SELECT COUNT(*) AS cnt FROM submissions ${whereSql}`);

  const [countRow, countsRes] = await Promise.all([
    countStmt.first(),
    env.DB.prepare("SELECT status, COUNT(*) AS cnt FROM submissions GROUP BY status").all(),
  ]);

  const total = Number(countRow && countRow.cnt) || 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * limit;

  const listSql = `SELECT ${ADMIN_LIST_COLUMNS} FROM submissions ${whereSql} ${orderSql} LIMIT ? OFFSET ?`;
  const listStmt = env.DB.prepare(listSql).bind(...whereBinds, limit, offset);
  const { results } = await listStmt.all();

  const statusCounts = {
    paid: 0,
    pending_payment: 0,
    published: 0,
    delisted: 0,
    declined: 0,
  };
  for (const row of countsRes.results || []) {
    if (row && row.status && Object.prototype.hasOwnProperty.call(statusCounts, row.status)) {
      statusCounts[row.status] = Number(row.cnt) || 0;
    }
  }

  const items = (results || []).map(hydrateSubmissionRow);

  return jsonResponse({
    submissions: items,
    query: searchQuery,
    status: searchQuery ? "search" : safeStatus,
    page,
    limit,
    total,
    totalPages,
    statusCounts,
  });
}

export async function handleAdminSubmissionById(request, env, rawId) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const id = decodeURIComponent(String(rawId || "")).trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);

  const row = await env.DB.prepare("SELECT * FROM submissions WHERE id = ? LIMIT 1")
    .bind(id)
    .first();

  if (!row) {
    return jsonResponse({ error: "Submission not found." }, 404);
  }

  return jsonResponse({ submission: hydrateSubmissionRow(row) });
}

export async function handleAdminInsights(request, env) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const url = new URL(request.url);
  const fromDate = parseIsoDateOnly(url.searchParams.get("from"));
  const toDate = parseIsoDateOnly(url.searchParams.get("to"));

  const clauses = [];
  const binds = [];
  if (fromDate) {
    clauses.push("created_at >= ?");
    binds.push(`${fromDate} 00:00:00`);
  }
  if (toDate) {
    clauses.push("created_at <= ?");
    binds.push(`${toDate} 23:59:59`);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const sql = `SELECT id, status, promo_code, referral_source, created_at FROM submissions ${whereSql} ORDER BY created_at ASC`;

  const stmt = binds.length ? env.DB.prepare(sql).bind(...binds) : env.DB.prepare(sql);
  const { results } = await stmt.all();
  const rows = results || [];

  const nowMs = Date.now();
  const weekMs = 7 * 24 * 60 * 60 * 1000;

  let openSubmissions = 0;
  let openOlderThanWeek = 0;
  let publishedCount = 0;
  let declinedCount = 0;
  let delistedCount = 0;
  let pendingPaymentCount = 0;
  let paidFeeCount = 0;
  let promoCount = 0;

  const referralCounts = new Map();

  for (const row of rows) {
    if (row.status === "pending_payment") {
      pendingPaymentCount += 1;
      continue;
    }

    if (row.status === "paid") {
      openSubmissions += 1;
      const createdMs = parseDbTimestampMs(row.created_at);
      if (Number.isFinite(createdMs) && nowMs - createdMs > weekMs) {
        openOlderThanWeek += 1;
      }
    } else if (row.status === "published") {
      publishedCount += 1;
    } else if (row.status === "declined") {
      declinedCount += 1;
    } else if (row.status === "delisted") {
      delistedCount += 1;
    }

    if (row.promo_code) {
      promoCount += 1;
    } else {
      paidFeeCount += 1;
    }

    const refLabel = String(row.referral_source || "").trim() || "Not specified";
    referralCounts.set(refLabel, (referralCounts.get(refLabel) || 0) + 1);
  }

  const totalCompleted = openSubmissions + publishedCount + declinedCount + delistedCount;
  const acceptedCount = publishedCount + delistedCount;
  const decidedCount = acceptedCount + declinedCount;
  const acceptanceRatePct =
    decidedCount > 0 ? Math.round((acceptedCount / decidedCount) * 1000) / 10 : null;

  const acceptancePie = [
    { label: "Accepted (Published)", value: publishedCount, key: "published" },
    { label: "Declined", value: declinedCount, key: "declined" },
    ...(delistedCount > 0 ? [{ label: "Accepted (Delisted)", value: delistedCount, key: "delisted" }] : []),
    { label: "Awaiting Review", value: openSubmissions, key: "open" },
  ].filter((slice) => slice.value > 0);

  const referralPie = Array.from(referralCounts.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  const paymentTypePie = [
    { label: "Paid ($3)", value: paidFeeCount, key: "paid" },
    { label: "Promo Code", value: promoCount, key: "promo" },
  ].filter((slice) => slice.value > 0);

  const overTime = buildTimeSeries(rows, fromDate, toDate);
  const { traffic, d1Usage } = await fetchCloudflareInsights(env, { fromDate, toDate });

  return jsonResponse({
    range: {
      from: fromDate || null,
      to: toDate || null,
    },
    kpis: {
      openSubmissions,
      openOlderThanWeek,
      totalCompleted,
      pendingPaymentCount,
      decidedCount,
      acceptedCount,
      acceptanceRatePct,
    },
    charts: {
      acceptancePie,
      referralPie,
      paymentTypePie,
      overTime,
    },
    traffic,
    d1Usage,
  });
}

export async function handleAdminPublish(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  const id = String(body.id || "").trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Submission not found." }, 404);
  if (existing.status === "pending_payment") {
    return jsonResponse(
      { error: 'Unfinished ("Not Submitted") drafts cannot be published until payment is completed.' },
      400
    );
  }

  const title = String(body.title ?? existing.title).trim();
  const slug = slugify(body.slug || existing.slug || title);
  const authorId = slugify(body.authorId || existing.author_id || existing.author_name);
  const authorName = String(body.authorName ?? existing.author_name).trim();
  const authorBio = String(body.authorBio ?? existing.author_bio ?? "").trim();
  const authorWebsite = String(body.authorWebsite ?? existing.author_website ?? "").trim();
  const genres = Array.isArray(body.genres)
    ? Array.from(new Set(body.genres.map((g) => String(g).trim()).filter(Boolean)))
    : JSON.parse(existing.genres_json || "[]");
  const rejectedBy = normalizePublicationList(
    Array.isArray(body.rejectedBy) ? body.rejectedBy : JSON.parse(existing.rejected_by_json || "[]")
  );
  const approveSuggested = normalizePublicationList(body.approveSuggestedPublications);
  const markdown = String(body.markdown ?? existing.markdown).trim();
  const wordCount = countWords(markdown);

  if (!title) return jsonResponse({ error: "Title is required." }, 400);
  if (!slug) return jsonResponse({ error: "A valid URL slug is required." }, 400);
  if (!authorName || !authorId) return jsonResponse({ error: "Author name and ID are required." }, 400);
  if (!markdown) return jsonResponse({ error: "Story text is required." }, 400);

  // Prevent accidentally colliding with another live or delisted story's URL
  const slugConflict = await env.DB.prepare(
    `SELECT id, title FROM submissions
     WHERE slug = ? AND id != ? AND status IN ('published', 'delisted')
     LIMIT 1`
  )
    .bind(slug, id)
    .first();

  if (slugConflict) {
    return jsonResponse(
      {
        error: `Slug "${slug}" is already used by "${slugConflict.title}". Please adjust the slug before publishing.`,
      },
      409
    );
  }

  // Pre-render safe HTML once on publish so story reads require zero Markdown parsing
  const renderedHtml = renderMarkdown(markdown);
  const bioHtml = renderMarkdown(authorBio);

  const url = new URL(request.url);
  const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, "");
  const liveStoryUrl = `${siteUrl}/story/${slug}/`;

  // Execute author upsert, optional publication approvals, and story publish atomically in D1
  const statements = [];

  if (existing.status === "published") {
    // Re-publishing an existing live story: allow intentional clearing of bio/website
    statements.push(
      env.DB.prepare(
        `INSERT INTO authors (id, name, bio_markdown, bio_html, website, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           bio_markdown = excluded.bio_markdown,
           bio_html = excluded.bio_html,
           website = excluded.website,
           updated_at = datetime('now')`
      ).bind(authorId, authorName, authorBio, bioHtml, authorWebsite)
    );
  } else {
    // First publish of a submission: preserve existing author bio/website if left blank here
    statements.push(
      env.DB.prepare(
        `INSERT INTO authors (id, name, bio_markdown, bio_html, website, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           bio_markdown = CASE WHEN excluded.bio_markdown != '' THEN excluded.bio_markdown ELSE authors.bio_markdown END,
           bio_html = CASE WHEN excluded.bio_html != '' THEN excluded.bio_html ELSE authors.bio_html END,
           website = CASE WHEN excluded.website != '' THEN excluded.website ELSE authors.website END,
           updated_at = datetime('now')`
      ).bind(authorId, authorName, authorBio, bioHtml, authorWebsite)
    );
  }

  for (const pubName of approveSuggested) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO publications (name, active, note, updated_at)
         VALUES (?, 1, '', datetime('now'))
         ON CONFLICT(name) DO UPDATE SET active = 1, updated_at = datetime('now')`
      ).bind(pubName)
    );
  }

  statements.push(
    env.DB.prepare(
      `UPDATE submissions
       SET status = 'published',
           status_reason = '',
           title = ?, slug = ?, author_id = ?, author_name = ?,
           author_bio = ?, author_website = ?,
           genres_json = ?, rejected_by_json = ?,
           word_count = ?, markdown = ?, rendered_html = ?,
           published_url = ?,
           published_at = COALESCE(published_at, datetime('now')),
           updated_at = datetime('now')
       WHERE id = ?`
    ).bind(
      title,
      slug,
      authorId,
      authorName,
      authorBio,
      authorWebsite,
      JSON.stringify(genres),
      JSON.stringify(rejectedBy),
      wordCount,
      markdown,
      renderedHtml,
      liveStoryUrl,
      id
    )
  );

  statements.push(...buildFacetSyncStatements(env, id, { genres, rejectedBy }));
  statements.push(bumpDataVersionStatement(env));
  await env.DB.batch(statements);

  // Purge any legacy unversioned edge caches; global invalidation is guaranteed immediately via data_version
  const purgeTask = purgeAllOrigins(request, env, ctx, {
    slugs: [existing.slug, slug],
    includePublications: approveSuggested.length > 0,
  });
  if (!ctx || typeof ctx.waitUntil !== "function") {
    await purgeTask;
  }

  // Email notification (skip automatically when saving edits to an already-published story)
  const wasAlreadyPublished = existing.status === "published";
  const shouldSendEmail =
    body.sendEmail !== undefined ? Boolean(body.sendEmail) : !wasAlreadyPublished;

  let emailResult = null;
  if (!shouldSendEmail) {
    emailResult = {
      skipped: true,
      reason: wasAlreadyPublished
        ? "Live story updated (publish email already sent)"
        : "Email skipped by editor",
    };
  } else {
    try {
      emailResult = await sendAuthorLiveEmail(env, {
        to: existing.email,
        authorName,
        title,
        storyUrl: liveStoryUrl,
        authorConstellationUrl: `${siteUrl}/constellation/author/${authorId}/`,
        rejectedBy,
        genres,
        siteUrl,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "publish_email_failed",
          submissionId: id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  console.log(
    JSON.stringify({
      event: "submission_published",
      submissionId: id,
      slug,
      storyUrl: liveStoryUrl,
      wasAlreadyPublished,
      approvedPublicationsCount: approveSuggested.length,
    })
  );

  return jsonResponse({
    published: true,
    updatedExisting: wasAlreadyPublished,
    storyUrl: liveStoryUrl,
    approvedPublicationsCount: approveSuggested.length,
    emailResult,
  });
}

export async function handleAdminDecline(request, env) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const reason = String(body.reason || "").trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);
  if (!reason) {
    return jsonResponse({ error: "Please provide a reason for declining this submission." }, 400);
  }

  const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Submission not found." }, 404);
  if (existing.status === "pending_payment") {
    return jsonResponse(
      { error: 'Unfinished ("Not Submitted") drafts cannot be declined. Use Delete instead.' },
      400
    );
  }

  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'declined', status_reason = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(reason, id)
    .run();

  const shouldSendEmail = body.sendEmail !== false;
  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");

  let emailResult = null;
  if (!shouldSendEmail) {
    emailResult = { skipped: true, reason: "Email skipped by editor" };
  } else {
    try {
      emailResult = await sendAuthorDeclinedEmail(env, {
        to: existing.email,
        authorName: existing.author_name,
        title: existing.title,
        reason,
        siteUrl,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "decline_email_failed",
          submissionId: id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  console.log(JSON.stringify({ event: "submission_declined", submissionId: id }));

  return jsonResponse({ declined: true, id, reason, emailResult });
}

export async function handleAdminDelist(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const reason = String(body.reason || "").trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);
  if (!reason) {
    return jsonResponse({ error: "Please provide a reason for delisting this story." }, 400);
  }

  const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Submission not found." }, 404);
  if (existing.status === "pending_payment") {
    return jsonResponse(
      { error: 'Unfinished ("Not Submitted") drafts cannot be delisted. Use Delete instead.' },
      400
    );
  }

  const slug = slugify(existing.slug || existing.title);

  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'delisted', status_reason = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(reason, id)
    .run();

  await bumpDataVersion(env);

  const url = new URL(request.url);
  const purgeTask = purgeAllOrigins(request, env, ctx, { slugs: [existing.slug, slug] });
  if (!ctx || typeof ctx.waitUntil !== "function") {
    await purgeTask;
  }

  const shouldSendEmail = body.sendEmail !== false;
  const siteUrl = (env.SITE_URL || url.origin).replace(/\/+$/, "");

  let emailResult = null;
  if (!shouldSendEmail) {
    emailResult = { skipped: true, reason: "Email skipped by editor" };
  } else {
    try {
      emailResult = await sendAuthorDelistedEmail(env, {
        to: existing.email,
        authorName: existing.author_name,
        title: existing.title,
        reason,
        siteUrl,
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "delist_email_failed",
          submissionId: id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      emailResult = { sent: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  console.log(JSON.stringify({ event: "submission_delisted", submissionId: id, slug }));

  return jsonResponse({ delisted: true, id, slug, reason, emailResult });
}

export async function handleAdminDelete(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Submission not found." }, 404);

  // If deleting an unfinished draft, verify/expire any open Stripe session first so it cannot be paid after deletion
  if (existing.status === "pending_payment") {
    const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
    const safety = await verifyDraftSafeToDelete(env, existing, { siteUrl });
    if (safety.action === "reconciled_paid") {
      return jsonResponse(
        {
          error:
            "Stripe reports this draft was actually paid! It has been moved to Ready to Review instead of deleted.",
        },
        409
      );
    }
    if (!safety.safeToDelete) {
      return jsonResponse(
        {
          error:
            "Could not confirm this draft's Stripe checkout session is closed. Please retry deletion in a moment.",
        },
        503
      );
    }
  }

  const wasOnSite = existing.status === "published" || existing.status === "delisted";
  const slug = slugify(existing.slug || existing.title);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM submissions WHERE id = ?").bind(id),
    ...buildFacetDeleteStatements(env, id),
  ]);

  if (wasOnSite) {
    await bumpDataVersion(env);
    const purgeTask = purgeAllOrigins(request, env, ctx, { slugs: [existing.slug, slug] });
    if (!ctx || typeof ctx.waitUntil !== "function") {
      await purgeTask;
    }
  }

  console.log(
    JSON.stringify({
      event: "submission_deleted",
      submissionId: id,
      wasOnSite,
      slug,
    })
  );

  return jsonResponse({ deleted: true, id, wasOnSite, slug });
}

// =========================================================================
// PUBLICATIONS MANAGEMENT (/api/admin/publications*)
// =========================================================================

function purgeAllOrigins(request, env, ctx, opts) {
  const url = new URL(request.url);
  const origins = new Set([url.origin]);
  const configuredOrigin = String((env && env.SITE_URL) || "https://class-m-lit.com").replace(/\/+$/, "");
  if (/^https?:\/\//i.test(configuredOrigin)) {
    try {
      origins.add(new URL(configuredOrigin).origin);
    } catch {
      // Ignore invalid SITE_URL
    }
  }

  const task = Promise.all(
    Array.from(origins).map((origin) => purgePublicCaches(origin, opts))
  );
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  }
  return task;
}

async function schedulePublicationCachePurge(request, env, ctx, slugs = []) {
  await bumpDataVersion(env);
  return purgeAllOrigins(request, env, ctx, {
    slugs,
    includePublications: true,
  });
}

export async function handleAdminPublications(request, env) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const data = await listPublicationsWithUsage(env);
  return jsonResponse(data);
}

export async function handleAdminAddPublication(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  try {
    const result = await addPublication(env, body.name);
    await schedulePublicationCachePurge(request, env, ctx);
    console.log(JSON.stringify({ event: "publication_added", ...result }));
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

export async function handleAdminRenamePublication(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  try {
    const result = await renamePublication(env, {
      oldName: body.oldName,
      newName: body.newName,
      scope: body.scope,
      note: body.note,
    });
    await schedulePublicationCachePurge(request, env, ctx, result.affectedLiveSlugs);
    console.log(
      JSON.stringify({
        event: "publication_renamed",
        oldName: result.oldName,
        newName: result.newName,
        scope: result.scope,
        updatedSubmissionsCount: result.updatedSubmissionsCount,
      })
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

export async function handleAdminRemovePublication(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  try {
    const result = await removePublication(env, {
      name: body.name,
      scope: body.scope,
      note: body.note,
    });
    await schedulePublicationCachePurge(request, env, ctx, result.affectedLiveSlugs);
    console.log(
      JSON.stringify({
        event: "publication_removed",
        name: result.name,
        scope: result.scope,
        updatedSubmissionsCount: result.updatedSubmissionsCount,
      })
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

export async function handleAdminConsolidatePublication(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  try {
    const result = await consolidatePublications(env, {
      sourceName: body.sourceName,
      targetName: body.targetName,
    });
    await schedulePublicationCachePurge(request, env, ctx, result.affectedLiveSlugs);
    console.log(
      JSON.stringify({
        event: "publication_consolidated",
        sourceName: result.sourceName,
        targetName: result.targetName,
        updatedSubmissionsCount: result.updatedSubmissionsCount,
      })
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

export async function handleAdminUpdatePublicationNote(request, env, ctx) {
  const auth = await authorizeAdminRequest(request, env);
  if (!auth.authorized) {
    return buildAdminUnauthorizedResponse(auth);
  }
  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  try {
    const result = await updatePublicationNote(env, {
      name: body.name,
      note: body.note,
      active: typeof body.active === "boolean" ? body.active : undefined,
    });
    await schedulePublicationCachePurge(request, env, ctx);
    console.log(JSON.stringify({ event: "publication_note_updated", ...result }));
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}
