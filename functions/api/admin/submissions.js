import { isAdminAuthorized, jsonResponse } from "../../_lib/utils.js";

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!isAdminAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized. Protect /admin with Cloudflare Access." }, 401);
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
