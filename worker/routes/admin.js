import {
  buildAuthorBioMarkdown,
  buildDelistedStoryMarkdown,
  buildStoryMarkdown,
  countWords,
  githubDeleteFile,
  githubGetFile,
  githubPutFile,
  isAdminAuthorized,
  jsonResponse,
  sendAuthorDeclinedEmail,
  sendAuthorDelistedEmail,
  sendAuthorLiveEmail,
  slugify,
} from "../lib/utils.js";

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

  // Determine range bounds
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

  // Choose bucket granularity so chart stays clean across any range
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
      const day = d.getUTCDay(); // 0=Sun..6=Sat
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

export async function handleAdminSubmissions(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse(
      { error: "Unauthorized. Enter your admin passphrase or authenticate via Cloudflare Access." },
      401
    );
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const url = new URL(request.url);
  const searchQuery = String(url.searchParams.get("q") || "").trim();
  const status = url.searchParams.get("status") || "paid";
  const allowed = new Set(["paid", "pending_payment", "published", "declined", "delisted", "all"]);
  const safeStatus = allowed.has(status) ? status : "paid";

  let stmt;
  if (searchQuery) {
    const like = `%${searchQuery.toLowerCase()}%`;
    stmt = env.DB.prepare(
      `SELECT * FROM submissions
       WHERE LOWER(title) LIKE ?
          OR LOWER(author_name) LIKE ?
          OR LOWER(email) LIKE ?
          OR LOWER(slug) LIKE ?
          OR LOWER(id) LIKE ?
          OR LOWER(COALESCE(promo_code, '')) LIKE ?
       ORDER BY created_at DESC
       LIMIT 250`
    ).bind(like, like, like, like, like, like);
  } else if (safeStatus === "all") {
    stmt = env.DB.prepare("SELECT * FROM submissions ORDER BY created_at DESC LIMIT 250");
  } else if (safeStatus === "paid") {
    // Ready to Review: oldest first (FIFO editorial queue)
    stmt = env.DB.prepare(
      "SELECT * FROM submissions WHERE status = 'paid' ORDER BY created_at ASC LIMIT 250"
    );
  } else {
    // All other tabs: newest first
    stmt = env.DB.prepare(
      "SELECT * FROM submissions WHERE status = ? ORDER BY created_at DESC LIMIT 250"
    ).bind(safeStatus);
  }

  const { results } = await stmt.all();

  const items = (results || []).map((row) => ({
    ...row,
    genres: JSON.parse(row.genres_json || "[]"),
    rejectedBy: JSON.parse(row.rejected_by_json || "[]"),
    suggestedPublications: JSON.parse(row.suggested_publications_json || "[]"),
  }));

  return jsonResponse({
    submissions: items,
    query: searchQuery,
    status: searchQuery ? "search" : safeStatus,
  });
}

export async function handleAdminInsights(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse(
      { error: "Unauthorized. Enter your admin passphrase or authenticate via Cloudflare Access." },
      401
    );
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
  });
}

export async function handleAdminPublish(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  if (!env.DB || !env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return jsonResponse({ error: "Missing DB, GITHUB_TOKEN, or GITHUB_REPO configuration." }, 503);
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

  const title = String(body.title ?? existing.title).trim();
  const slug = slugify(body.slug || existing.slug || title);
  const authorId = slugify(body.authorId || existing.author_id || existing.author_name);
  const authorName = String(body.authorName ?? existing.author_name).trim();
  const authorBio = String(body.authorBio ?? existing.author_bio ?? "").trim();
  const authorWebsite = String(body.authorWebsite ?? existing.author_website ?? "").trim();
  const genres = Array.isArray(body.genres) ? body.genres : JSON.parse(existing.genres_json || "[]");
  const rejectedBy = Array.isArray(body.rejectedBy)
    ? body.rejectedBy
    : JSON.parse(existing.rejected_by_json || "[]");
  const approveSuggested = Array.isArray(body.approveSuggestedPublications)
    ? body.approveSuggestedPublications.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const markdown = String(body.markdown ?? existing.markdown).trim();
  const wordCount = countWords(markdown);

  // 1. Commit src/stories/<slug>.md to GitHub
  const storyPath = `src/stories/${slug}.md`;
  const existingStoryFile = await githubGetFile(env, storyPath);
  const storyContent = buildStoryMarkdown({
    title,
    authorId,
    authorName,
    wordCount,
    genres,
    rejectedBy,
    markdown,
  });

  await githubPutFile(
    env,
    storyPath,
    storyContent,
    `Publish story: ${title} (${authorName})`,
    existingStoryFile ? existingStoryFile.sha : null
  );

  // 2. Create or update src/AuthorBios/<authorId>.md
  const bioPath = `src/AuthorBios/${authorId}.md`;
  const existingBioFile = await githubGetFile(env, bioPath);
  if (authorBio || authorWebsite || !existingBioFile) {
    const bioContent = buildAuthorBioMarkdown({
      authorId,
      authorName,
      authorWebsite,
      authorBio,
    });
    await githubPutFile(
      env,
      bioPath,
      bioContent,
      `Update author bio: ${authorName} (${authorId})`,
      existingBioFile ? existingBioFile.sha : null
    );
  }

  // 3. Optionally merge newly approved rejection venues into src/_data/publications.json
  if (approveSuggested.length > 0) {
    const pubPath = "src/_data/publications.json";
    const pubFile = await githubGetFile(env, pubPath);
    if (pubFile) {
      const currentList = JSON.parse(pubFile.content || "[]");
      const existingLower = new Set(currentList.map((p) => p.toLowerCase()));
      const additions = approveSuggested.filter((name) => !existingLower.has(name.toLowerCase()));
      if (additions.length > 0) {
        const merged = [...currentList, ...additions].sort((a, b) => a.localeCompare(b));
        await githubPutFile(
          env,
          pubPath,
          JSON.stringify(merged, null, 2) + "\n",
          `Add approved publications: ${additions.join(", ")}`,
          pubFile.sha
        );
      }
    }
  }

  const siteUrl = (env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
  const liveStoryUrl = `${siteUrl}/story/${slug}/`;

  // 4. Mark published in D1 (clearing any prior decline/delist reason)
  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'published',
         status_reason = '',
         title = ?, slug = ?, author_id = ?, author_name = ?,
         author_bio = ?, author_website = ?,
         genres_json = ?, rejected_by_json = ?,
         word_count = ?, markdown = ?,
         published_url = ?, published_at = COALESCE(published_at, datetime('now')), updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(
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
      liveStoryUrl,
      id
    )
    .run();

  // 5. Notify author via Resend (gracefully skipped if RESEND_API_KEY is not set)
  let emailResult = null;
  try {
    emailResult = await sendAuthorLiveEmail(env, {
      to: existing.email,
      authorName,
      title,
      storyUrl: liveStoryUrl,
      rejectedBy,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "publish_email_failed",
        submissionId: id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    emailResult = { error: err instanceof Error ? err.message : String(err) };
  }

  console.log(
    JSON.stringify({
      event: "submission_published",
      submissionId: id,
      slug,
      storyUrl: liveStoryUrl,
    })
  );

  return jsonResponse({
    published: true,
    storyUrl: liveStoryUrl,
    emailResult,
  });
}

export async function handleAdminDecline(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse({ error: "Unauthorized." }, 401);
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

  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'declined', status_reason = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(reason, id)
    .run();

  let emailResult = null;
  try {
    emailResult = await sendAuthorDeclinedEmail(env, {
      to: existing.email,
      authorName: existing.author_name,
      title: existing.title,
      reason,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "decline_email_failed",
        submissionId: id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    emailResult = { error: err instanceof Error ? err.message : String(err) };
  }

  console.log(JSON.stringify({ event: "submission_declined", submissionId: id }));

  return jsonResponse({ declined: true, id, reason, emailResult });
}

export async function handleAdminDelist(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse({ error: "Unauthorized." }, 401);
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

  const slug = slugify(existing.slug || existing.title);
  let githubResult = null;

  if (env.GITHUB_TOKEN && env.GITHUB_REPO && slug) {
    const storyPath = `src/stories/${slug}.md`;
    const existingFile = await githubGetFile(env, storyPath);
    const placeholder = buildDelistedStoryMarkdown({ dateIso: existing.published_at || existing.created_at });
    await githubPutFile(
      env,
      storyPath,
      placeholder,
      `Delist story: ${slug}`,
      existingFile ? existingFile.sha : null
    );
    githubResult = { updated: true, path: storyPath };
  } else {
    githubResult = { skipped: true, reason: "GITHUB_TOKEN or GITHUB_REPO not configured" };
  }

  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'delisted', status_reason = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(reason, id)
    .run();

  let emailResult = null;
  try {
    emailResult = await sendAuthorDelistedEmail(env, {
      to: existing.email,
      authorName: existing.author_name,
      title: existing.title,
      reason,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "delist_email_failed",
        submissionId: id,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    emailResult = { error: err instanceof Error ? err.message : String(err) };
  }

  console.log(JSON.stringify({ event: "submission_delisted", submissionId: id, slug }));

  return jsonResponse({ delisted: true, id, slug, reason, githubResult, emailResult });
}

export async function handleAdminDelete(request, env) {
  if (!(await isAdminAuthorized(request, env))) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  if (!env.DB) {
    return jsonResponse({ error: "D1 database binding (DB) is not configured." }, 503);
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);

  const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(id).first();
  if (!existing) return jsonResponse({ error: "Submission not found." }, 404);

  const wasOnSite = existing.status === "published" || existing.status === "delisted";
  const slug = slugify(existing.slug || existing.title);
  let githubResult = null;

  if (wasOnSite && slug) {
    if (env.GITHUB_TOKEN && env.GITHUB_REPO) {
      const storyPath = `src/stories/${slug}.md`;
      const existingFile = await githubGetFile(env, storyPath);
      if (existingFile && existingFile.sha) {
        await githubDeleteFile(env, storyPath, `Delete story: ${slug}`, existingFile.sha);
        githubResult = { deleted: true, path: storyPath };
      } else {
        githubResult = { deleted: false, reason: "Story file not found on GitHub" };
      }
    } else {
      githubResult = { skipped: true, reason: "GITHUB_TOKEN or GITHUB_REPO not configured" };
    }
  }

  await env.DB.prepare("DELETE FROM submissions WHERE id = ?").bind(id).run();

  console.log(
    JSON.stringify({
      event: "submission_deleted",
      submissionId: id,
      wasOnSite,
      slug,
    })
  );

  return jsonResponse({ deleted: true, id, wasOnSite, githubResult });
}
