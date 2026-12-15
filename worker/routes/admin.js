import {
  buildAuthorBioMarkdown,
  buildStoryMarkdown,
  countWords,
  githubGetFile,
  githubPutFile,
  isAdminAuthorized,
  jsonResponse,
  sendAuthorLiveEmail,
  slugify,
} from "../lib/utils.js";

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
  const status = url.searchParams.get("status") || "paid";
  const allowed = new Set(["paid", "pending_payment", "published", "declined", "all"]);
  const safeStatus = allowed.has(status) ? status : "paid";

  const query =
    safeStatus === "all"
      ? env.DB.prepare("SELECT * FROM submissions ORDER BY created_at DESC LIMIT 100")
      : env.DB.prepare("SELECT * FROM submissions WHERE status = ? ORDER BY created_at DESC LIMIT 100").bind(safeStatus);

  const { results } = await query.all();

  const items = (results || []).map((row) => ({
    ...row,
    genres: JSON.parse(row.genres_json || "[]"),
    rejectedBy: JSON.parse(row.rejected_by_json || "[]"),
    suggestedPublications: JSON.parse(row.suggested_publications_json || "[]"),
  }));

  return jsonResponse({ submissions: items });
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

  // 4. Mark published in D1
  await env.DB.prepare(
    `UPDATE submissions
     SET status = 'published',
         title = ?, slug = ?, author_id = ?, author_name = ?,
         author_bio = ?, author_website = ?,
         genres_json = ?, rejected_by_json = ?,
         word_count = ?, markdown = ?,
         published_url = ?, published_at = datetime('now'), updated_at = datetime('now')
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
  if (!id) return jsonResponse({ error: "Submission id is required." }, 400);

  await env.DB.prepare(
    `UPDATE submissions SET status = 'declined', updated_at = datetime('now') WHERE id = ?`
  )
    .bind(id)
    .run();

  console.log(JSON.stringify({ event: "submission_declined", submissionId: id }));

  return jsonResponse({ declined: true, id });
}
