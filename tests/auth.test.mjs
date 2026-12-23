import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import worker from "../worker/index.js";
import {
  authorizeAdminRequest,
  checkAdminPageAccess,
  clearAccessJwksCache,
  pruneExpiredAuthRateLimits,
  verifyCloudflareAccessJwt,
} from "../worker/lib/auth.js";
import { createTestD1 } from "./helpers/d1-mock.mjs";

function base64UrlEncode(bytesOrString) {
  const buf =
    typeof bytesOrString === "string"
      ? Buffer.from(bytesOrString, "utf8")
      : Buffer.from(bytesOrString);
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function generateRsaKeyPair(kid = "test-kid-1") {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  return {
    privateKey: keyPair.privateKey,
    publicJwk: { ...publicJwk, kid, alg: "RS256", use: "sig" },
    kid,
  };
}

async function signJwt({ header, payload, privateKey }) {
  const h = base64UrlEncode(JSON.stringify(header));
  const p = base64UrlEncode(JSON.stringify(payload));
  const signingInput = new TextEncoder().encode(`${h}.${p}`);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, signingInput);
  return `${h}.${p}.${base64UrlEncode(new Uint8Array(sig))}`;
}

function mockJwksFetch(keys) {
  return async () =>
    new Response(JSON.stringify({ keys }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
}

describe("Admin & Staging Authentication Hardening", () => {
  beforeEach(() => {
    clearAccessJwksCache();
  });

  it("rejects spoofed Cf-Access-Authenticated-User-Email header completely", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ENVIRONMENT: "production",
      ADMIN_SECRET: "super-secret-passphrase",
    };

    const req = new Request("https://class-m.example.workers.dev/api/admin/submissions", {
      headers: {
        "Cf-Access-Authenticated-User-Email": "attacker@evil.com",
        "Cf-Access-Jwt-Assertion": "not.a.realjwt",
      },
    });

    const res = await worker.fetch(req, env, {});
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  });

  it("rejects spoofed Access headers on staging even when STAGING_TRUST_CF_ACCESS=true", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ENVIRONMENT: "staging",
      STAGING_TRUST_CF_ACCESS: "true",
      STAGING_PASSWORD: "staging-secret-password",
      CF_ACCESS_TEAM_DOMAIN: "myteam.cloudflareaccess.com",
      CF_ACCESS_AUD: "staging-aud-tag",
    };

    const req = new Request("https://class-m-staging.example.workers.dev/admin/", {
      headers: {
        "Cf-Access-Authenticated-User-Email": "attacker@evil.com",
        "Cf-Access-Jwt-Assertion": "eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.eyJlbWFpbCI6ImF0dGFja2VyQGV2aWwuY29tIn0.ZmFrZQ",
      },
    });

    const res = await worker.fetch(req, env, {});
    assert.equal(res.status, 401);
  });

  it("accepts a cryptographically valid Cloudflare Access JWT and rejects tampered/wrong-aud/wrong-email JWTs", async () => {
    const { privateKey, publicJwk, kid } = await generateRsaKeyPair("kid-2026");
    const fetchImpl = mockJwksFetch([publicJwk]);
    const nowSec = Math.floor(Date.now() / 1000);

    const env = {
      CF_ACCESS_TEAM_DOMAIN: "myteam.cloudflareaccess.com",
      CF_ACCESS_AUD: "aud-class-m-admin",
      ADMIN_ALLOWED_EMAILS: "owner@class-m-lit.com",
      ADMIN_REQUIRE_CF_ACCESS: "true",
      ADMIN_SECRET: "should-be-ignored-when-access-required",
    };

    // 1. Valid JWT -> accepted
    const validJwt = await signJwt({
      header: { alg: "RS256", kid, typ: "JWT" },
      payload: {
        iss: "https://myteam.cloudflareaccess.com",
        aud: ["aud-class-m-admin"],
        sub: "user-123",
        email: "owner@class-m-lit.com",
        exp: nowSec + 300,
      },
      privateKey,
    });

    const validReq = new Request("https://class-m-lit.com/api/admin/submissions", {
      headers: { "Cf-Access-Jwt-Assertion": validJwt },
    });
    const ok = await authorizeAdminRequest(validReq, env, { fetchImpl });
    assert.equal(ok.authorized, true);
    assert.equal(ok.method, "cf_access");
    assert.equal(ok.actor, "owner@class-m-lit.com");

    // 2. Valid JWT via CF_Authorization cookie -> accepted on /admin/ HTML page too
    const cookieReq = new Request("https://class-m-lit.com/admin/", {
      headers: { Cookie: `CF_Authorization=${validJwt}` },
    });
    const pageOk = await checkAdminPageAccess(cookieReq, env, { fetchImpl });
    assert.equal(pageOk.allowed, true);

    // 3. Valid signature but email NOT in ADMIN_ALLOWED_EMAILS -> rejected
    const wrongEmailJwt = await signJwt({
      header: { alg: "RS256", kid, typ: "JWT" },
      payload: {
        iss: "https://myteam.cloudflareaccess.com",
        aud: ["aud-class-m-admin"],
        email: "stranger@other.com",
        exp: nowSec + 300,
      },
      privateKey,
    });
    const wrongEmailRes = await verifyCloudflareAccessJwt(
      new Request("https://class-m-lit.com/admin/", {
        headers: { "Cf-Access-Jwt-Assertion": wrongEmailJwt },
      }),
      env,
      { fetchImpl }
    );
    assert.equal(wrongEmailRes.valid, false);
    assert.equal(wrongEmailRes.reason, "email_not_allowed");

    // 4. Wrong audience -> rejected
    const wrongAudJwt = await signJwt({
      header: { alg: "RS256", kid, typ: "JWT" },
      payload: {
        iss: "https://myteam.cloudflareaccess.com",
        aud: ["other-app-aud"],
        email: "owner@class-m-lit.com",
        exp: nowSec + 300,
      },
      privateKey,
    });
    const wrongAudRes = await verifyCloudflareAccessJwt(
      new Request("https://class-m-lit.com/admin/", {
        headers: { "Cf-Access-Jwt-Assertion": wrongAudJwt },
      }),
      env,
      { fetchImpl }
    );
    assert.equal(wrongAudRes.valid, false);
    assert.equal(wrongAudRes.reason, "audience_mismatch");

    // 5. Expired JWT -> rejected
    const expiredJwt = await signJwt({
      header: { alg: "RS256", kid, typ: "JWT" },
      payload: {
        iss: "https://myteam.cloudflareaccess.com",
        aud: ["aud-class-m-admin"],
        email: "owner@class-m-lit.com",
        exp: nowSec - 10,
      },
      privateKey,
    });
    const expiredRes = await verifyCloudflareAccessJwt(
      new Request("https://class-m-lit.com/admin/", {
        headers: { "Cf-Access-Jwt-Assertion": expiredJwt },
      }),
      env,
      { fetchImpl }
    );
    assert.equal(expiredRes.valid, false);
    assert.equal(expiredRes.reason, "jwt_expired");

    // 6. Tampered payload with original signature -> rejected
    const [h, , s] = validJwt.split(".");
    const tamperedPayload = base64UrlEncode(
      JSON.stringify({
        iss: "https://myteam.cloudflareaccess.com",
        aud: ["aud-class-m-admin"],
        email: "owner@class-m-lit.com",
        exp: nowSec + 999999,
      })
    );
    const tamperedRes = await verifyCloudflareAccessJwt(
      new Request("https://class-m-lit.com/admin/", {
        headers: { "Cf-Access-Jwt-Assertion": `${h}.${tamperedPayload}.${s}` },
      }),
      env,
      { fetchImpl }
    );
    assert.equal(tamperedRes.valid, false);
    assert.equal(tamperedRes.reason, "invalid_signature");

    // 7. ADMIN_REQUIRE_CF_ACCESS=true blocks passphrase fallback AND blocks unauthenticated /admin/ HTML
    const passphraseReq = new Request("https://class-m-lit.com/api/admin/submissions", {
      headers: { "X-Admin-Passphrase": env.ADMIN_SECRET },
    });
    const blockedPassphrase = await authorizeAdminRequest(passphraseReq, env, { fetchImpl });
    assert.equal(blockedPassphrase.authorized, false);
    assert.equal(blockedPassphrase.status, 403);

    const blockedPage = await checkAdminPageAccess(
      new Request("https://class-m-lit.com/admin/"),
      env,
      { fetchImpl }
    );
    assert.equal(blockedPage.allowed, false);
    assert.equal(blockedPage.response.status, 403);
  });

  it("fails closed on /admin/ and /api/admin/* when neither Access nor ADMIN_SECRET is configured, and ignores ADMIN_BYPASS_LOCAL in production", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ENVIRONMENT: "production",
      ADMIN_BYPASS_LOCAL: "true",
    };

    const apiRes = await worker.fetch(
      new Request("http://localhost:8787/api/admin/submissions"),
      env,
      {}
    );
    assert.equal(apiRes.status, 403);

    const pageRes = await worker.fetch(new Request("http://localhost:8787/admin/"), env, {});
    assert.equal(pageRes.status, 403);
  });

  it("locks out repeated failed passphrase attempts (429) and resets on valid login", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ENVIRONMENT: "production",
      ADMIN_SECRET: "correct-horse-battery-staple",
    };

    const makeReq = (passphrase, ip = "203.0.113.42") =>
      new Request("https://class-m-lit.com/api/admin/submissions", {
        headers: {
          "CF-Connecting-IP": ip,
          "X-Admin-Passphrase": passphrase,
        },
      });

    // 4 wrong attempts -> 401
    for (let i = 0; i < 4; i++) {
      const res = await worker.fetch(makeReq("wrong-guess"), env, {});
      assert.equal(res.status, 401);
    }

    // 5th wrong attempt -> 429 lockout
    const lockedRes = await worker.fetch(makeReq("wrong-guess"), env, {});
    assert.equal(lockedRes.status, 429);
    assert.ok(Number(lockedRes.headers.get("Retry-After")) > 0);

    // Even the correct passphrase is blocked while locked out
    const blockedValidRes = await worker.fetch(makeReq(env.ADMIN_SECRET), env, {});
    assert.equal(blockedValidRes.status, 429);

    // A different IP with the correct passphrase succeeds and includes strict CSP
    const okRes = await worker.fetch(makeReq(env.ADMIN_SECRET, "198.51.100.7"), env, {});
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers.get("Content-Security-Policy") || "", /script-src 'self'/);
  });

  it("trips global circuit breaker after 20 failures across rotating IPs and prunes stale rate-limit rows", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ENVIRONMENT: "production",
      ADMIN_SECRET: "ultra-secret-passphrase",
    };

    const makeReq = (passphrase, ip) =>
      new Request("https://class-m-lit.com/api/admin/submissions", {
        headers: {
          "CF-Connecting-IP": ip,
          "X-Admin-Passphrase": passphrase,
        },
      });

    // 19 wrong guesses from 19 distinct IPs (no single IP hits 5) -> 401
    for (let i = 1; i <= 19; i++) {
      const res = await worker.fetch(makeReq("wrong-guess", `198.51.100.${i}`), env, {});
      assert.equal(res.status, 401);
    }

    // 20th wrong guess from a 20th distinct IP trips the GLOBAL circuit breaker -> 429
    const trippedRes = await worker.fetch(makeReq("wrong-guess", "198.51.100.20"), env, {});
    assert.equal(trippedRes.status, 429);
    assert.ok(Number(trippedRes.headers.get("Retry-After")) > 0);

    // A 21st brand-new IP is blocked even with the CORRECT passphrase while global lockout holds
    const blockedFreshIp = await worker.fetch(makeReq(env.ADMIN_SECRET, "203.0.113.99"), env, {});
    assert.equal(blockedFreshIp.status, 429);

    // Backdate one unlocked IP row by 2 days and verify pruning removes only stale rows
    await db
      .prepare(
        "UPDATE admin_auth_rate_limits SET updated_at = datetime('now', '-2 days') WHERE ip_hash != '__global__' AND locked_until IS NULL"
      )
      .run();
    const pruned = await pruneExpiredAuthRateLimits(env);
    assert.equal(pruned, 20);

    const globalStillPresent = await db
      .prepare("SELECT ip_hash FROM admin_auth_rate_limits WHERE ip_hash = '__global__'")
      .first();
    assert.ok(globalStillPresent, "Active global lockout row must not be pruned");
  });
});
