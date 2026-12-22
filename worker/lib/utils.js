import { renderMarkdown } from "./markdown.js";

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

export function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function countWords(text) {
  const cleaned = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_>`~\-\[\]()]/g, " ")
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function normalizeDbIso(ts) {
  if (!ts) return "";
  const raw = String(ts).trim();
  if (!raw) return "";
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export function formatDisplayDate(ts) {
  const iso = normalizeDbIso(ts);
  if (!iso) return "";
  const d = new Date(iso);
  const day = d.getUTCDate();
  const suffix =
    day % 10 === 1 && day !== 11
      ? "st"
      : day % 10 === 2 && day !== 12
        ? "nd"
        : day % 10 === 3 && day !== 13
          ? "rd"
          : "th";
  const month = d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return `${day}${suffix} ${month}, ${d.getUTCFullYear()}`;
}

export function storyRowToSummary(row) {
  const genres = parseJsonArray(row.genres_json);
  const rejectedBy = parseJsonArray(row.rejected_by_json);
  const wordCount = Number(row.word_count) || 0;
  const readMinutes = Math.max(1, Math.ceil(wordCount / 200));
  const rawDate = row.display_date || row.published_at || row.created_at || "";

  return {
    slug: row.slug,
    url: `/story/${row.slug}/`,
    title: row.title,
    authorId: row.author_id || "",
    authorName: row.author_name || "",
    dateIso: normalizeDbIso(rawDate),
    dateFormatted: formatDisplayDate(rawDate),
    wordCount,
    readMinutes,
    genres,
    genreSlugs: genres.map(slugify).filter(Boolean),
    rejectedBy,
    rejectedBySlugs: rejectedBy.map(slugify).filter(Boolean),
  };
}

export function storyRowToDetail(row) {
  const summary = storyRowToSummary(row);
  const html = row.rendered_html ? String(row.rendered_html) : renderMarkdown(row.markdown);
  const authorBioHtml = row.author_bio_html
    ? String(row.author_bio_html)
    : renderMarkdown(row.author_bio_markdown || row.author_bio || "");

  return {
    ...summary,
    authorWebsite: row.author_website || "",
    authorBioHtml,
    html,
  };
}

async function timingSafeSecretEqual(provided, expected) {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [aHash, bHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(provided))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(expected))),
  ]);
  return crypto.subtle.timingSafeEqual(aHash, bHash);
}

export async function isAdminAuthorized(request, env) {
  // 1. Cloudflare Access (production custom domain or Zero Trust)
  const cfEmail = request.headers.get("Cf-Access-Authenticated-User-Email");
  if (cfEmail) return true;

  // 2. Built-in passphrase via X-Admin-Passphrase (avoids colliding with Basic Auth on staging) or Authorization: Bearer
  if (env.ADMIN_SECRET) {
    const headerPassphrase = (request.headers.get("X-Admin-Passphrase") || "").trim();
    if (headerPassphrase && (await timingSafeSecretEqual(headerPassphrase, env.ADMIN_SECRET))) {
      return true;
    }
    const authHeader = request.headers.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && (await timingSafeSecretEqual(match[1].trim(), env.ADMIN_SECRET))) {
      return true;
    }
  }

  // 3. Local dev opt-in only
  if (env.ADMIN_BYPASS_LOCAL === "true") {
    const url = new URL(request.url);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      return true;
    }
  }
  return false;
}

// Web Crypto Stripe Webhook HMAC-SHA256 verification (with 5-minute replay tolerance)
export async function verifyStripeSignature(rawBody, sigHeader, secret, toleranceSeconds = 300) {
  if (!sigHeader || !secret) return false;
  let timestamp = null;
  const signatures = [];

  for (const part of sigHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") timestamp = val;
    if (key === "v1" && val) signatures.push(val);
  }

  if (!timestamp || signatures.length === 0) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - tsNum);
  if (ageSeconds > toleranceSeconds) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedPayload = `${timestamp}.${rawBody}`;
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(signedPayload));
  const expectedHex = Array.from(new Uint8Array(signatureBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Constant-time comparison against any v1 signature in the header
  for (const sig of signatures) {
    if (expectedHex.length !== sig.length) continue;
    let mismatch = 0;
    for (let i = 0; i < expectedHex.length; i++) {
      mismatch |= expectedHex.charCodeAt(i) ^ sig.charCodeAt(i);
    }
    if (mismatch === 0) return true;
  }
  return false;
}

export function getResumeSigningSecret(env) {
  return String(
    (env && (env.RESUME_TOKEN_SECRET || env.STRIPE_SECRET_KEY || env.ADMIN_SECRET)) || ""
  ).trim();
}

export async function signResumeToken(submissionId, secret) {
  if (!submissionId || !secret) return "";
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`resume:${String(submissionId)}`)
  );
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyResumeToken(submissionId, providedSig, secret) {
  if (!submissionId || !providedSig || !secret) return false;
  const expected = await signResumeToken(submissionId, secret);
  const provided = String(providedSig).trim().toLowerCase();
  if (!expected || expected.length !== provided.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return mismatch === 0;
}
