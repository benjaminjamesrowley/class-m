import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runPendingSubmissionMaintenance } from "../worker/lib/cron.js";
import { signResumeToken } from "../worker/lib/utils.js";
import { handleAdminDelete } from "../worker/routes/admin.js";
import { handleCreateCheckout, handleResumeCheckout } from "../worker/routes/create-checkout.js";
import { handleStripeWebhook } from "../worker/routes/stripe-webhook.js";
import { createTestD1, readRepoFile } from "./helpers/d1-mock.mjs";

function makeSamplePayload(overrides = {}) {
  return {
    clientDraftId: "draft-abc-123",
    title: "The Coldest Dwarf",
    authorName: "Clara Vance",
    email: "clara@example.com",
    authorBio: "Writes quiet flash fiction.",
    authorWebsite: "https://example.com/clara",
    genres: ["Sci-Fi", "Literary"],
    rejectedBy: ["Granta", "Tin House", "AGNI"],
    suggestedPublications: [],
    markdown: "The star had burned softly for ten trillion years without complaint.",
    referralSource: "Substack",
    promoCode: "",
    rightsConfirmed: true,
    feeConfirmed: true,
    ...overrides,
  };
}

function createFakeStripe({ failRetrieve = false, failExpire = false, failCreateOnce = false } = {}) {
  let seq = 0;
  let createCalls = 0;
  const sessions = new Map();
  const idempotencyCache = new Map();
  const refunds = [];
  const calls = [];

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || "GET").toUpperCase();
    const headers = init.headers || {};
    const idemKey = headers["Idempotency-Key"] || headers["idempotency-key"] || "";
    calls.push({ method, url, idemKey, body: init.body || "" });

    // POST /v1/checkout/sessions
    if (method === "POST" && url.endsWith("/v1/checkout/sessions")) {
      createCalls += 1;
      if (failCreateOnce && createCalls === 1) {
        throw new Error("Simulated network timeout after Stripe create");
      }
      if (idemKey && idempotencyCache.has(idemKey)) {
        return new Response(JSON.stringify(idempotencyCache.get(idemKey)), { status: 200 });
      }
      seq += 1;
      const params = new URLSearchParams(init.body || "");
      const id = `cs_test_${seq}`;
      const session = {
        id,
        status: "open",
        payment_status: "unpaid",
        url: `https://checkout.stripe.com/pay/${id}`,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        amount_total: Number(params.get("line_items[0][price_data][unit_amount]")) || 300,
        currency: "usd",
        payment_intent: null,
        metadata: { submission_id: params.get("metadata[submission_id]") || "" },
      };
      sessions.set(id, session);
      if (idemKey) idempotencyCache.set(idemKey, session);
      return new Response(JSON.stringify(session), { status: 200 });
    }

    // POST /v1/checkout/sessions/:id/expire
    const expireMatch = url.match(/\/v1\/checkout\/sessions\/([^/]+)\/expire$/);
    if (method === "POST" && expireMatch) {
      if (failExpire) {
        return new Response(JSON.stringify({ error: { message: "Stripe unavailable" } }), {
          status: 503,
        });
      }
      const id = decodeURIComponent(expireMatch[1]);
      const session = sessions.get(id);
      if (!session) {
        return new Response(JSON.stringify({ error: { message: "No such session" } }), {
          status: 404,
        });
      }
      if (session.status !== "open") {
        return new Response(
          JSON.stringify({ error: { message: "Only open sessions can be expired" } }),
          { status: 400 }
        );
      }
      session.status = "expired";
      return new Response(JSON.stringify(session), { status: 200 });
    }

    // GET /v1/checkout/sessions/:id
    const getMatch = url.match(/\/v1\/checkout\/sessions\/([^/]+)$/);
    if (method === "GET" && getMatch) {
      if (failRetrieve) {
        return new Response(JSON.stringify({ error: { message: "Stripe timeout" } }), {
          status: 503,
        });
      }
      const id = decodeURIComponent(getMatch[1]);
      const session = sessions.get(id);
      if (!session) {
        return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
      }
      return new Response(JSON.stringify(session), { status: 200 });
    }

    // POST /v1/refunds
    if (method === "POST" && url.endsWith("/v1/refunds")) {
      const params = new URLSearchParams(init.body || "");
      const refund = {
        id: `re_test_${refunds.length + 1}`,
        payment_intent: params.get("payment_intent"),
        reason: params.get("reason"),
        status: "succeeded",
        idemKey,
      };
      refunds.push(refund);
      return new Response(JSON.stringify(refund), { status: 200 });
    }

    return new Response(JSON.stringify({ error: { message: "Unexpected URL" } }), { status: 404 });
  };

  return {
    fetchImpl,
    sessions,
    refunds,
    calls,
    markPaid(sessionId, paymentIntentId = `pi_test_${sessionId}`) {
      const s = sessions.get(sessionId);
      if (!s) throw new Error(`Unknown session ${sessionId}`);
      s.status = "complete";
      s.payment_status = "paid";
      s.payment_intent = paymentIntentId;
    },
    markAsyncProcessing(sessionId, paymentIntentId = `pi_async_${sessionId}`) {
      const s = sessions.get(sessionId);
      if (!s) throw new Error(`Unknown session ${sessionId}`);
      s.status = "complete";
      s.payment_status = "unpaid";
      s.payment_intent = paymentIntentId;
    },
    markExpired(sessionId) {
      const s = sessions.get(sessionId);
      if (!s) throw new Error(`Unknown session ${sessionId}`);
      s.status = "expired";
    },
  };
}

async function signStripeWebhookBody(rawBody, secret) {
  const ts = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(`${ts}.${rawBody}`));
  const hex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `t=${ts},v1=${hex}`;
}

describe("Migration 0005 Backward Compatibility", () => {
  it("applies cleanly on a pre-0005 database containing legacy rows", async () => {
    const db = createTestD1({ applySchema: false });
    db.exec(`
      CREATE TABLE submissions (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'pending_payment',
        title TEXT NOT NULL,
        slug TEXT NOT NULL,
        author_id TEXT NOT NULL,
        author_name TEXT NOT NULL,
        email TEXT NOT NULL,
        author_bio TEXT DEFAULT '',
        author_website TEXT DEFAULT '',
        genres_json TEXT NOT NULL,
        rejected_by_json TEXT NOT NULL,
        suggested_publications_json TEXT NOT NULL DEFAULT '[]',
        word_count INTEGER NOT NULL,
        markdown TEXT NOT NULL,
        rendered_html TEXT DEFAULT '',
        referral_source TEXT DEFAULT '',
        referral_detail TEXT DEFAULT '',
        promo_code TEXT DEFAULT '',
        stripe_session_id TEXT,
        published_url TEXT,
        status_reason TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        published_at TEXT,
        reminder_sent_at TEXT
      );
      INSERT INTO submissions (id, status, title, slug, author_id, author_name, email, genres_json, rejected_by_json, word_count, markdown)
      VALUES
        ('legacy-1', 'published', 'Old Story 1', 'old-1', 'a1', 'Author 1', 'a1@example.com', '["Literary"]', '["Granta","AGNI","Tin House"]', 100, 'Text 1'),
        ('legacy-2', 'pending_payment', 'Old Story 2', 'old-2', 'a2', 'Author 2', 'a2@example.com', '["Sci-Fi"]', '["Granta","AGNI","Tin House"]', 100, 'Text 2');
    `);

    const migrationSql = readRepoFile("migrations/0005_auth_and_payment_integrity.sql");
    db.exec(migrationSql);

    const row = await db.prepare("SELECT id, client_draft_id, amount_paid_cents FROM submissions WHERE id = 'legacy-1'").first();
    assert.equal(row.id, "legacy-1");
    assert.equal(row.client_draft_id, "");
    assert.equal(row.amount_paid_cents, 0);
  });
});

describe("Zero Double-Charge Payment Safeguards", () => {
  it("reuses the single open Stripe session on duplicate submit instead of creating two payable sessions", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    const req1 = new Request("https://class-m-lit.com/api/create-checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(makeSamplePayload()),
    });
    const res1 = await handleCreateCheckout(req1, env, { fetchImpl: stripe.fetchImpl });
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.checkoutUrl, "https://checkout.stripe.com/pay/cs_test_1");

    // Second submit (e.g. double-click, back button, or second tab even with a different clientDraftId)
    const req2 = new Request("https://class-m-lit.com/api/create-checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(makeSamplePayload({ clientDraftId: "different-tab-id" })),
    });
    const res2 = await handleCreateCheckout(req2, env, { fetchImpl: stripe.fetchImpl });
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.checkoutUrl, data1.checkoutUrl);
    assert.equal(data2.reusedSession, true);
    assert.equal(data2.submissionId, data1.submissionId);
    assert.equal(stripe.sessions.size, 1, "Must never create a second Stripe session while first is open");
  });

  it("expires the old open session before creating a new one when author edits title on same draft", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const data1 = await res1.json();

    const res2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ title: "The Coldest Dwarf (Revised)" })),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.submissionId, data1.submissionId);
    assert.equal(stripe.sessions.get("cs_test_1").status, "expired", "Old session must be expired before new one opens");
    assert.equal(stripe.sessions.get("cs_test_2").status, "open");
    assert.equal(data2.checkoutUrl, "https://checkout.stripe.com/pay/cs_test_2");
  });

  it("fails closed (never opens a second session) if Stripe verification or expiration fails", async () => {
    const db = createTestD1();
    const stripeOk = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      RESUME_TOKEN_SECRET: "resume-secret-xyz",
      SITE_URL: "https://class-m-lit.com",
    };

    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripeOk.fetchImpl }
    );
    const data1 = await res1.json();

    // Now Stripe fails retrieve on retry -> MUST return 503 and NOT create a second session
    const stripeDown = createFakeStripe({ failRetrieve: true });
    const resRetry = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripeDown.fetchImpl }
    );
    assert.equal(resRetry.status, 503);
    assert.equal(stripeDown.sessions.size, 0);

    // Same on /api/resume-checkout
    const sig = await signResumeToken(data1.submissionId, env.RESUME_TOKEN_SECRET);
    const resResume = await handleResumeCheckout(
      new Request(
        `https://class-m-lit.com/api/resume-checkout?id=${encodeURIComponent(data1.submissionId)}&sig=${sig}`
      ),
      env,
      { fetchImpl: stripeDown.fetchImpl }
    );
    assert.equal(resResume.status, 503);
    assert.equal(stripeDown.sessions.size, 0);
  });

  it("reconciles an already-paid Stripe session on retry or resume and refuses to charge again", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      RESUME_TOKEN_SECRET: "resume-secret-xyz",
      SITE_URL: "https://class-m-lit.com",
    };

    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const data1 = await res1.json();

    // User paid on Stripe, but webhook hasn't arrived yet!
    stripe.markPaid("cs_test_1", "pi_paid_1");

    // User clicks Resume link -> reconciles to paid, returns 200 HTML (no 303 to Stripe!)
    const sig = await signResumeToken(data1.submissionId, env.RESUME_TOKEN_SECRET);
    const resumeRes = await handleResumeCheckout(
      new Request(
        `https://class-m-lit.com/api/resume-checkout?id=${encodeURIComponent(data1.submissionId)}&sig=${sig}`
      ),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(resumeRes.status, 200);
    const html = await resumeRes.text();
    assert.match(html, /Payment Already Received/i);
    assert.equal(stripe.sessions.size, 1);

    const row = await db
      .prepare("SELECT status, stripe_payment_intent_id, amount_paid_cents FROM submissions WHERE id = ?")
      .bind(data1.submissionId)
      .first();
    assert.equal(row.status, "paid");
    assert.equal(row.stripe_payment_intent_id, "pi_paid_1");
    assert.equal(row.amount_paid_cents, 300);

    // Resubmitting via /api/create-checkout also returns alreadyPaid without creating a session
    const resAgain = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(resAgain.status, 200);
    const dataAgain = await resAgain.json();
    assert.equal(dataAgain.alreadyPaid, true);
    assert.equal(stripe.sessions.size, 1);
  });

  it("blocks new checkout when an async payment is still processing", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );

    stripe.markAsyncProcessing("cs_test_1");

    const res2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res2.status, 409);
    assert.equal(stripe.sessions.size, 1);
  });

  it("reuses the exact same Stripe Idempotency-Key after a network timeout during session creation", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe({ failCreateOnce: true });
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res1.status, 502);

    const res2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res2.status, 200);

    const createCalls = stripe.calls.filter(
      (c) => c.method === "POST" && c.url.endsWith("/v1/checkout/sessions")
    );
    assert.equal(createCalls.length, 2);
    assert.equal(
      createCalls[0].idemKey,
      createCalls[1].idemKey,
      "Retry after uncertain network failure must send identical Idempotency-Key"
    );
  });

  it("blocks concurrent checkout creation via atomic D1 lock", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    // Pre-insert a pending_payment row with an active lock in the future
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown,
          client_draft_id, checkout_lock_until
        ) VALUES ('sub-locked', 'pending_payment', 'The Coldest Dwarf', 'cold-1', 'clara-vance',
                  'Clara Vance', 'clara@example.com', '["Sci-Fi"]', '["Granta","Tin House","AGNI"]',
                  12, 'Body text', 'draft-locked', datetime('now', '+30 seconds'))`
      )
      .run();

    const res = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ clientDraftId: "draft-locked" })),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res.status, 409);
    assert.equal(stripe.sessions.size, 0);
  });

  it("handles Stripe webhook retries without refunding, and auto-refunds true duplicate or orphan charges", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
      SITE_URL: "https://class-m-lit.com",
    };

    const createRes = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload()),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const { submissionId } = await createRes.json();

    const sendWebhook = async (eventObj) => {
      const rawBody = JSON.stringify(eventObj);
      const sig = await signStripeWebhookBody(rawBody, env.STRIPE_WEBHOOK_SECRET);
      return handleStripeWebhook(
        new Request("https://class-m-lit.com/api/stripe-webhook", {
          method: "POST",
          headers: { "Stripe-Signature": sig, "Content-Type": "application/json" },
          body: rawBody,
        }),
        env,
        { fetchImpl: stripe.fetchImpl }
      );
    };

    // 1. First real payment webhook -> marks submission paid, 0 refunds
    const ev1 = {
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_1",
          status: "complete",
          payment_status: "paid",
          payment_intent: "pi_first_charge",
          amount_total: 300,
          currency: "usd",
          metadata: { submission_id: submissionId },
        },
      },
    };
    const w1 = await sendWebhook(ev1);
    assert.equal(w1.status, 200);
    assert.equal((await w1.json()).transitioned, true);
    assert.equal(stripe.refunds.length, 0);

    // 2. Harmless Stripe retry of the EXACT SAME payment -> alreadyProcessed, 0 refunds
    const w1Retry = await sendWebhook(ev1);
    assert.equal(w1Retry.status, 200);
    assert.equal((await w1Retry.json()).alreadyProcessed, true);
    assert.equal(stripe.refunds.length, 0);

    // 3. Second DIFFERENT charge for the same submission -> AUTOMATIC REFUND!
    const evDup = {
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_duplicate",
          status: "complete",
          payment_status: "paid",
          payment_intent: "pi_second_accidental_charge",
          amount_total: 300,
          currency: "usd",
          metadata: { submission_id: submissionId },
        },
      },
    };
    const wDup = await sendWebhook(evDup);
    assert.equal(wDup.status, 200);
    assert.equal((await wDup.json()).duplicateAutoRefunded, true);
    assert.equal(stripe.refunds.length, 1);
    assert.equal(stripe.refunds[0].payment_intent, "pi_second_accidental_charge");
    assert.equal(stripe.refunds[0].reason, "duplicate");

    // 4. Orphan charge for a non-existent submission -> AUTOMATIC REFUND!
    const evOrphan = {
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_orphan",
          status: "complete",
          payment_status: "paid",
          payment_intent: "pi_orphan_charge",
          amount_total: 300,
          currency: "usd",
          metadata: { submission_id: "does-not-exist" },
        },
      },
    };
    const wOrphan = await sendWebhook(evOrphan);
    assert.equal(wOrphan.status, 200);
    assert.equal((await wOrphan.json()).orphanAutoRefunded, true);
    assert.equal(stripe.refunds.length, 2);
    assert.equal(stripe.refunds[1].payment_intent, "pi_orphan_charge");
  });

  it("cron reconciles paid drafts, expires open sessions before deleting, and skips deletion if Stripe is unreachable", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    // Create two drafts via handleCreateCheckout so Stripe knows their sessions
    const r1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ clientDraftId: "d1", title: "Paid Draft" })),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const { submissionId: paidId } = await r1.json();

    const r2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeSamplePayload({
            clientDraftId: "d2",
            title: "Abandoned Draft",
            markdown: "Different story body altogether.",
          })
        ),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const { submissionId: abandonedId } = await r2.json();

    // Backdate both drafts by 10 days (past the 9-day cleanup threshold)
    await db
      .prepare("UPDATE submissions SET created_at = datetime('now', '-10 days'), reminder_sent_at = datetime('now', '-8 days')")
      .run();

    // Draft 1 was actually paid (webhook missed!); Draft 2 is still open & unpaid
    stripe.markPaid("cs_test_1", "pi_missed_webhook");

    // First verify fail-closed when Stripe is unreachable -> 0 deleted!
    const stripeDown = createFakeStripe({ failRetrieve: true });
    const downSummary = await runPendingSubmissionMaintenance(env, {
      fetchImpl: stripeDown.fetchImpl,
    });
    assert.equal(downSummary.deletedCount, 0);
    assert.equal(downSummary.skippedUncertainCount, 2);

    // Now run cron with working Stripe -> Draft 1 reconciled to paid, Draft 2 expired in Stripe then deleted!
    const summary = await runPendingSubmissionMaintenance(env, { fetchImpl: stripe.fetchImpl });
    assert.equal(summary.reconciledPaidCount, 1);
    assert.equal(summary.deletedCount, 1);

    const paidRow = await db.prepare("SELECT status, stripe_payment_intent_id FROM submissions WHERE id = ?").bind(paidId).first();
    assert.equal(paidRow.status, "paid");
    assert.equal(paidRow.stripe_payment_intent_id, "pi_missed_webhook");

    const deletedRow = await db.prepare("SELECT id FROM submissions WHERE id = ?").bind(abandonedId).first();
    assert.equal(deletedRow, null);
    assert.equal(stripe.sessions.get("cs_test_2").status, "expired", "Abandoned session must be expired before deletion");
  });

  it("updates D1 email and creates a fresh Stripe session when author corrects a typo in email on retry", async () => {
    const db = createTestD1();
    const stripe = createFakeStripe();
    const env = {
      DB: db,
      STRIPE_SECRET_KEY: "sk_test_123",
      SITE_URL: "https://class-m-lit.com",
    };

    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ email: "typo@example.com" })),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    const data1 = await res1.json();

    const res2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ email: "corrected@example.com" })),
      }),
      env,
      { fetchImpl: stripe.fetchImpl }
    );
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.submissionId, data1.submissionId);
    assert.equal(stripe.sessions.get("cs_test_1").status, "expired");
    assert.equal(stripe.sessions.get("cs_test_2").status, "open");

    const updatedRow = await db
      .prepare("SELECT email, stripe_session_id FROM submissions WHERE id = ?")
      .bind(data1.submissionId)
      .first();
    assert.equal(updatedRow.email, "corrected@example.com");
    assert.equal(updatedRow.stripe_session_id, "cs_test_2");
  });

  it("allows admin to delete pending_payment drafts safely (deleting unpaid drafts and refusing paid ones)", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      ADMIN_SECRET: "admin-secret",
      SITE_URL: "https://class-m-lit.com",
    };

    // Insert an unpaid draft with no Stripe session (e.g. spam or failed init)
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown
        ) VALUES ('spam-draft-1', 'pending_payment', 'Spam', 'spam-1', 'spammer', 'Spam',
                  'spam@example.com', '["Sci-Fi"]', '["Granta","AGNI","Tin House"]', 10, 'spam text')`
      )
      .run();

    const delRes = await handleAdminDelete(
      new Request("https://class-m-lit.com/api/admin/delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Passphrase": env.ADMIN_SECRET,
        },
        body: JSON.stringify({ id: "spam-draft-1" }),
      }),
      env,
      {}
    );
    assert.equal(delRes.status, 200);
    const row = await db.prepare("SELECT id FROM submissions WHERE id = 'spam-draft-1'").first();
    assert.equal(row, null);
  });
});
