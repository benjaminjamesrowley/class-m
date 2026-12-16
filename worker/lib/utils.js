export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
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

  // 2. Built-in passphrase via Authorization: Bearer <ADMIN_SECRET>
  if (env.ADMIN_SECRET) {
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

function yamlEscape(value) {
  const str = String(value ?? "");
  if (/[:#\[\]{},&*!|>'"%@`\n]/.test(str) || str.trim() !== str || str === "") {
    return JSON.stringify(str);
  }
  return str;
}

export function buildStoryMarkdown({
  title,
  authorId,
  authorName,
  dateIso,
  wordCount,
  genres,
  rejectedBy,
  markdown,
}) {
  const datePart = (dateIso || new Date().toISOString()).slice(0, 10);
  const genreLines = (genres || []).map((g) => `  - ${yamlEscape(g)}`).join("\n");
  const rejectedLines = (rejectedBy || []).map((r) => `  - ${yamlEscape(r)}`).join("\n");

  return [
    "---",
    `title: ${yamlEscape(title)}`,
    `authorId: ${yamlEscape(authorId)}`,
    `author: ${yamlEscape(authorName)}`,
    `date: ${datePart}`,
    `wordCount: ${Number(wordCount) || countWords(markdown)}`,
    "genres:",
    genreLines,
    "rejectedBy:",
    rejectedLines,
    "rightsConfirmed: true",
    "---",
    String(markdown || "").trim(),
    "",
  ].join("\n");
}

export function buildAuthorBioMarkdown({ authorId, authorName, authorWebsite, authorBio }) {
  const lines = [
    "---",
    `authorId: ${yamlEscape(authorId)}`,
    `authorName: ${yamlEscape(authorName)}`,
  ];
  if (authorWebsite) {
    lines.push(`website: ${yamlEscape(authorWebsite)}`);
  }
  lines.push("---");
  lines.push(String(authorBio || "").trim());
  lines.push("");
  return lines.join("\n");
}

export function buildDelistedStoryMarkdown({ dateIso }) {
  const datePart = (dateIso || new Date().toISOString()).slice(0, 10);
  return [
    "---",
    'title: "Story Delisted"',
    `date: ${datePart}`,
    "delisted: true",
    "---",
    "",
  ].join("\n");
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

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64Utf8(b64) {
  const binary = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export async function githubGetFile(env, path) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    {
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "class-m-publisher",
      },
    }
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`GitHub GET ${path} failed (${res.status})`);
  }
  const data = await res.json();
  return {
    sha: data.sha,
    content: fromBase64Utf8(data.content || ""),
  };
}

export async function githubPutFile(env, path, content, message, existingSha = null) {
  const branch = env.GITHUB_BRANCH || "main";
  const body = {
    message,
    content: toBase64Utf8(content),
    branch,
  };
  if (existingSha) body.sha = existingSha;

  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "class-m-publisher",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub PUT ${path} failed (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function githubDeleteFile(env, path, message, existingSha) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "class-m-publisher",
    },
    body: JSON.stringify({
      message,
      sha: existingSha,
      branch,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub DELETE ${path} failed (${res.status}): ${errText}`);
  }
  return res.json();
}

async function sendResendTextEmail(env, { to, subject, text }) {
  if (!env.RESEND_API_KEY) {
    return { skipped: true, reason: "RESEND_API_KEY not configured" };
  }

  const from = env.EMAIL_FROM || "Class-M <hello@class-m.org>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend email failed (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function sendAuthorLiveEmail(env, { to, authorName, title, storyUrl, rejectedBy }) {
  const rejectionList = (rejectedBy || []).join(", ");
  return sendResendTextEmail(env, {
    to,
    subject: `Your star is live on Class-M: "${title}"`,
    text: [
      `Hi ${authorName},`,
      "",
      `Good news — your story "${title}" is now shining in the Class-M starfield!`,
      "",
      "Direct link to your star:",
      storyUrl,
      "",
      rejectionList ? `Recorded rejections: ${rejectionList}` : "",
      "",
      "Feel free to share your direct star link on Substack, Instagram, or anywhere else — visitors land straight on your story.",
      "",
      "Thanks for sending a red dwarf our way,",
      "CLASS-M",
    ]
      .filter((line) => line !== undefined)
      .join("\n"),
  });
}

export async function sendAuthorDeclinedEmail(env, { to, authorName, title, reason }) {
  return sendResendTextEmail(env, {
    to,
    subject: `Update on your Class-M submission: "${title}"`,
    text: [
      `Hi ${authorName},`,
      "",
      `Thank you for submitting "${title}" to Class-M. After editorial review, we are unable to publish this piece.`,
      "",
      "Editorial note:",
      reason,
      "",
      "If you believe this was a mistake or have questions, simply reply to this email.",
      "",
      "Best regards,",
      "CLASS-M",
    ].join("\n"),
  });
}

export async function sendAuthorDelistedEmail(env, { to, authorName, title, reason }) {
  return sendResendTextEmail(env, {
    to,
    subject: `Your story has been delisted from Class-M: "${title}"`,
    text: [
      `Hi ${authorName},`,
      "",
      `This is a confirmation that your story "${title}" has been delisted from the Class-M archive. Anyone visiting the previous link will see a neutral notice that the story is no longer listed.`,
      "",
      "Note regarding this change:",
      reason,
      "",
      "If you have any questions, please reply to this email.",
      "",
      "Best regards,",
      "CLASS-M",
    ].join("\n"),
  });
}
