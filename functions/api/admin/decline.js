import { isAdminAuthorized, jsonResponse } from "../../_lib/utils.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!isAdminAuthorized(request, env)) {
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

  return jsonResponse({ declined: true, id });
}
