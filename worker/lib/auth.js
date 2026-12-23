import { jsonResponse } from "./utils.js";

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 5;
const RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000;
const GLOBAL_RATE_LIMIT_KEY = "__global__";
const GLOBAL_RATE_LIMIT_MAX_FAILURES = 20;
const GLOBAL_RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000;

const jwksCache = new Map(); // teamDomain -> { keys, fetchedAt }

export function clearAccessJwksCache() {
  jwksCache.clear();
}

export function normalizeTeamDomain(raw) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  if (!cleaned || /[\s/@?#]/.test(cleaned) || !cleaned.includes(".")) {
    return "";
  }
  return cleaned;
}

export function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return part.slice(idx + 1).trim();
    }
  }
  return "";
}

function base64UrlToUint8Array(input) {
  const str = String(input || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const binary = atob(str + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson(segment) {
  const bytes = base64UrlToUint8Array(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

async function fetchJwksKeys(teamDomain, { fetchImpl = fetch, forceRefresh = false, nowMs = Date.now() } = {}) {
  const cached = jwksCache.get(teamDomain);
  if (!forceRefresh && cached && nowMs - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const certsUrl = `https://${teamDomain}/cdn-cgi/access/certs`;
  const res = await fetchImpl(certsUrl, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access certs (HTTP ${res.status})`);
  }
  const data = await res.json();
  const keys = Array.isArray(data && data.keys) ? data.keys : [];
  jwksCache.set(teamDomain, { keys, fetchedAt: nowMs });
  return keys;
}

function parseAllowedEmails(raw) {
  return new Set(
    String(raw || "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function timingSafeSecretEqual(provided, expected) {
  const a = String(provided ?? "");
  const b = String(expected ?? "");
  if (!a || !b) return false;
  const encoder = new TextEncoder();
  const [aHash, bHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(aHash, bHash);
  }
  const aBytes = new Uint8Array(aHash);
  const bBytes = new Uint8Array(bHash);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

/**
 * Cryptographically verifies a Cloudflare Zero Trust Access JWT (`Cf-Access-Jwt-Assertion`
 * header or `CF_Authorization` cookie) against the configured team domain's JWKS.
 * Never trusts `Cf-Access-Authenticated-User-Email` or unverified headers.
 */
export async function verifyCloudflareAccessJwt(
  request,
  env,
  { fetchImpl = fetch, nowMs = Date.now(), audienceOverride = "" } = {}
) {
  const teamDomain = normalizeTeamDomain(env && env.CF_ACCESS_TEAM_DOMAIN);
  const expectedAud = String(audienceOverride || (env && env.CF_ACCESS_AUD) || "").trim();

  if (!teamDomain || !expectedAud) {
    return { valid: false, configured: false, reason: "access_not_configured" };
  }

  const jwt =
    String(request.headers.get("Cf-Access-Jwt-Assertion") || "").trim() ||
    readCookie(request, "CF_Authorization");

  if (!jwt) {
    return { valid: false, configured: true, reason: "missing_jwt" };
  }

  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { valid: false, configured: true, reason: "malformed_jwt" };
  }

  let header;
  let payload;
  let signatureBytes;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
    signatureBytes = base64UrlToUint8Array(parts[2]);
  } catch {
    return { valid: false, configured: true, reason: "invalid_jwt_encoding" };
  }

  if (!header || header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return { valid: false, configured: true, reason: "unsupported_jwt_header" };
  }

  const expectedIssuer = `https://${teamDomain}`;
  const actualIssuer = String((payload && payload.iss) || "").replace(/\/+$/, "").toLowerCase();
  if (actualIssuer !== expectedIssuer) {
    return { valid: false, configured: true, reason: "issuer_mismatch" };
  }

  const aud = payload && payload.aud;
  const audMatches = Array.isArray(aud) ? aud.includes(expectedAud) : aud === expectedAud;
  if (!audMatches) {
    return { valid: false, configured: true, reason: "audience_mismatch" };
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || nowSec >= payload.exp) {
    return { valid: false, configured: true, reason: "jwt_expired" };
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf) || nowSec + 60 < payload.nbf)
  ) {
    return { valid: false, configured: true, reason: "jwt_not_yet_valid" };
  }

  const email = String((payload && payload.email) || "").trim().toLowerCase();
  const allowedEmails = parseAllowedEmails(env && env.ADMIN_ALLOWED_EMAILS);
  if (allowedEmails.size > 0 && (!email || !allowedEmails.has(email))) {
    return { valid: false, configured: true, reason: "email_not_allowed" };
  }

  let keys;
  try {
    keys = await fetchJwksKeys(teamDomain, { fetchImpl, forceRefresh: false, nowMs });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "cf_access_jwks_fetch_failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return { valid: false, configured: true, reason: "jwks_unavailable" };
  }

  let jwk = keys.find((k) => k && k.kid === header.kid && k.kty === "RSA");
  if (!jwk) {
    try {
      keys = await fetchJwksKeys(teamDomain, { fetchImpl, forceRefresh: true, nowMs });
      jwk = keys.find((k) => k && k.kid === header.kid && k.kty === "RSA");
    } catch {
      return { valid: false, configured: true, reason: "jwks_refresh_failed" };
    }
  }

  if (!jwk) {
    return { valid: false, configured: true, reason: "unknown_kid" };
  }

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      signatureBytes,
      signingInput
    );
    if (!verified) {
      return { valid: false, configured: true, reason: "invalid_signature" };
    }
  } catch {
    return { valid: false, configured: true, reason: "signature_verification_error" };
  }

  return {
    valid: true,
    configured: true,
    email,
    sub: String((payload && payload.sub) || ""),
  };
}

function getClientIp(request) {
  const cfIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
  if (cfIp) return cfIp;
  const xff = String(request.headers.get("X-Forwarded-For") || "").split(",")[0].trim();
  return xff || "unknown";
}

async function hashClientIp(ip) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`class-m-admin-ip:${ip}`)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function parseSqlUtcMs(ts) {
  if (!ts) return NaN;
  const str = String(ts).trim();
  if (!str) return NaN;
  const iso = str.includes("T") ? str : str.replace(" ", "T") + "Z";
  return Date.parse(iso);
}

function formatSqlUtc(ms) {
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19);
}

async function checkAuthRateLimit(env, ipHash, nowMs) {
  if (!env || !env.DB || !ipHash) return { limited: false, global: false, retryAfterSeconds: 0 };
  try {
    const { results } = await env.DB.prepare(
      "SELECT ip_hash, failed_attempts, first_failed_at, locked_until FROM admin_auth_rate_limits WHERE ip_hash IN (?, ?)"
    )
      .bind(ipHash, GLOBAL_RATE_LIMIT_KEY)
      .all();

    let maxRetrySeconds = 0;
    let isGlobal = false;

    for (const row of results || []) {
      if (!row || !row.locked_until) continue;
      const lockedUntilMs = parseSqlUtcMs(row.locked_until);
      if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
        const retrySecs = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
        if (retrySecs > maxRetrySeconds) {
          maxRetrySeconds = retrySecs;
        }
        if (row.ip_hash === GLOBAL_RATE_LIMIT_KEY) {
          isGlobal = true;
        }
      }
    }

    if (maxRetrySeconds > 0) {
      return {
        limited: true,
        global: isGlobal,
        retryAfterSeconds: maxRetrySeconds,
      };
    }
    return { limited: false, global: false, retryAfterSeconds: 0 };
  } catch {
    // Gracefully degrade if migration 0005 has not run in a local dev DB yet
    return { limited: false, global: false, retryAfterSeconds: 0 };
  }
}

async function incrementBucketFailure(env, key, maxFailures, lockoutMs, nowMs) {
  const row = await env.DB.prepare(
    "SELECT failed_attempts, first_failed_at FROM admin_auth_rate_limits WHERE ip_hash = ?"
  )
    .bind(key)
    .first();

  const nowSql = formatSqlUtc(nowMs);
  const firstFailedMs = row ? parseSqlUtcMs(row.first_failed_at) : NaN;
  const withinWindow = Number.isFinite(firstFailedMs) && nowMs - firstFailedMs <= RATE_LIMIT_WINDOW_MS;
  const nextFailures = withinWindow ? (Number(row.failed_attempts) || 0) + 1 : 1;
  const nextFirstFailedSql = withinWindow ? row.first_failed_at : nowSql;
  const shouldLock = nextFailures >= maxFailures;
  const lockedUntilSql = shouldLock ? formatSqlUtc(nowMs + lockoutMs) : null;

  await env.DB.prepare(
    `INSERT INTO admin_auth_rate_limits (ip_hash, failed_attempts, first_failed_at, locked_until, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(ip_hash) DO UPDATE SET
       failed_attempts = excluded.failed_attempts,
       first_failed_at = excluded.first_failed_at,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`
  )
    .bind(key, nextFailures, nextFirstFailedSql, lockedUntilSql, nowSql)
    .run();

  return {
    locked: shouldLock,
    failures: nextFailures,
    retryAfterSeconds: shouldLock ? Math.ceil(lockoutMs / 1000) : 0,
  };
}

async function recordAuthFailure(env, ipHash, nowMs) {
  if (!env || !env.DB || !ipHash) return { locked: false, globalLocked: false, retryAfterSeconds: 0 };
  try {
    const [ipResult, globalResult] = await Promise.all([
      incrementBucketFailure(env, ipHash, RATE_LIMIT_MAX_FAILURES, RATE_LIMIT_LOCKOUT_MS, nowMs),
      incrementBucketFailure(
        env,
        GLOBAL_RATE_LIMIT_KEY,
        GLOBAL_RATE_LIMIT_MAX_FAILURES,
        GLOBAL_RATE_LIMIT_LOCKOUT_MS,
        nowMs
      ),
    ]);

    if (globalResult.locked) {
      console.error(
        JSON.stringify({
          event: "admin_passphrase_global_circuit_breaker_tripped",
          failuresInWindow: globalResult.failures,
          lockoutSeconds: globalResult.retryAfterSeconds,
        })
      );
    }

    return {
      locked: ipResult.locked || globalResult.locked,
      globalLocked: globalResult.locked,
      retryAfterSeconds: Math.max(ipResult.retryAfterSeconds, globalResult.retryAfterSeconds),
    };
  } catch {
    return { locked: false, globalLocked: false, retryAfterSeconds: 0 };
  }
}

async function clearAuthFailures(env, ipHash) {
  if (!env || !env.DB || !ipHash) return;
  try {
    await env.DB.prepare("DELETE FROM admin_auth_rate_limits WHERE ip_hash IN (?, ?)")
      .bind(ipHash, GLOBAL_RATE_LIMIT_KEY)
      .run();
  } catch {
    // Ignore if table not yet created
  }
}

export async function pruneExpiredAuthRateLimits(env) {
  if (!env || !env.DB) return 0;
  try {
    const res = await env.DB.prepare(
      `DELETE FROM admin_auth_rate_limits
       WHERE updated_at <= datetime('now', '-1 day')
         AND (locked_until IS NULL OR locked_until <= datetime('now'))`
    ).run();
    return Number(res && res.meta && res.meta.changes) || 0;
  } catch {
    return 0;
  }
}

function isLocalDevBypassAllowed(request, env) {
  if (!env || env.ADMIN_BYPASS_LOCAL !== "true") return false;
  if (String(env.ENVIRONMENT || "").toLowerCase() === "production") return false;
  const url = new URL(request.url);
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

function isCfAccessConfigured(env) {
  return Boolean(
    normalizeTeamDomain(env && env.CF_ACCESS_TEAM_DOMAIN) &&
      String((env && env.CF_ACCESS_AUD) || "").trim()
  );
}

function isCfAccessRequired(env) {
  return String((env && env.ADMIN_REQUIRE_CF_ACCESS) || "").toLowerCase() === "true";
}

export async function authorizeAdminRequest(request, env, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  // 1. Cryptographically verified Cloudflare Access JWT (ONLY when team domain + AUD are configured)
  const accessConfigured = isCfAccessConfigured(env);
  if (accessConfigured) {
    const accessResult = await verifyCloudflareAccessJwt(request, env, { fetchImpl, nowMs });
    if (accessResult.valid) {
      return {
        authorized: true,
        method: "cf_access",
        actor: accessResult.email || accessResult.sub || "cf-access",
      };
    }
    if (isCfAccessRequired(env)) {
      console.warn(
        JSON.stringify({
          event: "admin_access_jwt_rejected",
          reason: accessResult.reason,
        })
      );
      return {
        authorized: false,
        status: 403,
        error: "Forbidden. Verified Cloudflare Access authentication is required.",
      };
    }
  } else if (isCfAccessRequired(env)) {
    // Fail closed if Access-only mode is enabled without team domain / AUD
    return {
      authorized: false,
      status: 403,
      error: "Admin Cloudflare Access is misconfigured. Set CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD.",
    };
  }

  // 2. Local dev opt-in only (never permitted in production)
  if (isLocalDevBypassAllowed(request, env)) {
    return {
      authorized: true,
      method: "local_bypass",
      actor: "localhost-dev",
    };
  }

  // 3. Built-in passphrase via X-Admin-Passphrase or Authorization: Bearer, with D1 lockout
  const expectedSecret = String((env && env.ADMIN_SECRET) || "").trim();
  if (!expectedSecret) {
    return {
      authorized: false,
      status: 403,
      error: "Admin access is not configured on this environment.",
    };
  }

  const headerPassphrase = String(request.headers.get("X-Admin-Passphrase") || "").trim();
  const authHeader = String(request.headers.get("Authorization") || "");
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const candidate = headerPassphrase || (bearerMatch ? bearerMatch[1].trim() : "");

  if (!candidate) {
    return {
      authorized: false,
      status: 401,
      error: "Unauthorized. Enter your admin passphrase or authenticate via Cloudflare Access.",
    };
  }

  const ipHash = await hashClientIp(getClientIp(request));
  const rateCheck = await checkAuthRateLimit(env, ipHash, nowMs);
  if (rateCheck.limited) {
    return {
      authorized: false,
      status: 429,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
      error: rateCheck.global
        ? `Admin passphrase login is temporarily paused due to too many failed attempts. Please wait ${Math.ceil(rateCheck.retryAfterSeconds / 60)} minute(s) and try again.`
        : `Too many failed admin login attempts. Please wait ${Math.ceil(rateCheck.retryAfterSeconds / 60)} minute(s) and try again.`,
    };
  }

  const matches = await timingSafeSecretEqual(candidate, expectedSecret);
  if (matches) {
    await clearAuthFailures(env, ipHash);
    return {
      authorized: true,
      method: "passphrase",
      actor: "admin-passphrase",
    };
  }

  const failureResult = await recordAuthFailure(env, ipHash, nowMs);
  console.warn(
    JSON.stringify({
      event: "admin_passphrase_failed",
      locked: failureResult.locked,
      globalLocked: failureResult.globalLocked,
    })
  );

  if (failureResult.locked) {
    return {
      authorized: false,
      status: 429,
      retryAfterSeconds: failureResult.retryAfterSeconds,
      error: failureResult.globalLocked
        ? "Admin passphrase login is temporarily paused for 15 minutes due to repeated failed attempts."
        : "Too many failed admin login attempts. Account locked for 15 minutes.",
    };
  }

  return {
    authorized: false,
    status: 401,
    error: "Invalid admin passphrase.",
  };
}

export function withAdminSecurityHeaders(response) {
  if (!response) return response;
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function buildAdminUnauthorizedResponse(authResult) {
  const status = (authResult && authResult.status) || 401;
  const extraHeaders = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  };
  if (status === 429 && authResult && authResult.retryAfterSeconds) {
    extraHeaders["Retry-After"] = String(authResult.retryAfterSeconds);
  }
  return jsonResponse(
    {
      error:
        (authResult && authResult.error) ||
        "Unauthorized. Enter your admin passphrase or authenticate via Cloudflare Access.",
    },
    status,
    extraHeaders
  );
}

/**
 * Protects the `/admin/` HTML shell itself before serving static assets.
 * - If Cloudflare Access is required (or Access is configured without ADMIN_SECRET), blocks unverified requests with 403.
 * - If neither Cloudflare Access nor ADMIN_SECRET is configured (and not local bypass), fails closed with 403.
 * - Otherwise permits serving the `/admin/` passphrase login gate with strict no-store/noindex security headers.
 */
export async function checkAdminPageAccess(request, env, { fetchImpl = fetch, nowMs = Date.now() } = {}) {
  if (isLocalDevBypassAllowed(request, env)) {
    return { allowed: true };
  }

  const accessConfigured = isCfAccessConfigured(env);
  const accessRequired = isCfAccessRequired(env);
  const hasPassphrase = Boolean(String((env && env.ADMIN_SECRET) || "").trim());

  if (accessConfigured) {
    const accessResult = await verifyCloudflareAccessJwt(request, env, { fetchImpl, nowMs });
    if (accessResult.valid) {
      return { allowed: true, actor: accessResult.email || accessResult.sub };
    }
    if (accessRequired || !hasPassphrase) {
      return {
        allowed: false,
        response: withAdminSecurityHeaders(
          new Response("Forbidden: verified Cloudflare Access authentication is required for /admin/.", {
            status: 403,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          })
        ),
      };
    }
  } else if (accessRequired || !hasPassphrase) {
    return {
      allowed: false,
      response: withAdminSecurityHeaders(
        new Response("Forbidden: /admin/ access is not configured on this environment.", {
          status: 403,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      ),
    };
  }

  return { allowed: true };
}
