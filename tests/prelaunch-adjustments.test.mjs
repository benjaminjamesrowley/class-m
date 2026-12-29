import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it } from "node:test";
import { handleCreateCheckout } from "../worker/routes/create-checkout.js";
import { handleArchivePage, handleStoryPage } from "../worker/routes/public.js";
import { createTestD1, readRepoFile } from "./helpers/d1-mock.mjs";

const require = createRequire(import.meta.url);
const starfieldNoticeLoader = require("../src/_data/starfieldNotice.js");

function makeSamplePayload(overrides = {}) {
  return {
    clientDraftId: "draft-char-limit-test",
    title: "Mews",
    authorName: "Clara Vance",
    email: "clara@example.com",
    authorBio: "Writes quiet flash fiction.",
    authorWebsite: "https://example.com/clara",
    genres: ["Literary"],
    rejectedBy: ["Granta", "Tin House", "AGNI"],
    suggestedPublications: [],
    markdown: "A short story that fits well under the character cap.",
    referralSource: "Substack",
    promoCode: "FREEBETA",
    rightsConfirmed: true,
    feeConfirmed: true,
    ...overrides,
  };
}

describe("Story Header Displays Title Instead of Slug", () => {
  const originalHTMLRewriter = globalThis.HTMLRewriter;
  const originalCaches = globalThis.caches;

  afterEach(() => {
    globalThis.HTMLRewriter = originalHTMLRewriter;
    globalThis.caches = originalCaches;
  });

  it("renders 'CLASS-M // MEWS' (not 'CLASS-M // MEWS-4808') in SSR handleStoryPage", async () => {
    const captured = new Map();

    globalThis.HTMLRewriter = class MockHTMLRewriter {
      constructor() {
        this.handlers = [];
      }
      on(selector, handler) {
        this.handlers.push({ selector, handler });
        return this;
      }
      transform(response) {
        for (const { selector, handler } of this.handlers) {
          if (handler && typeof handler.element === "function") {
            handler.element({
              setInnerContent(val) {
                captured.set(selector, val);
              },
              setAttribute() {},
              removeAttribute() {},
              append() {},
            });
          }
        }
        return response;
      }
    };

    globalThis.caches = {
      default: {
        async match() {
          return undefined;
        },
        async put() {},
      },
    };

    const db = createTestD1();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          'sub-mews', 'published', 'Mews', 'mews-4808', 'clara-vance', 'Clara Vance', 'c@example.com',
          '["Literary"]', '["Granta","Tin House","AGNI"]', 120, 'Story body', '<p>Story body</p>', datetime('now')
        )`
      )
      .run();

    const env = {
      DB: db,
      SITE_URL: "https://class-m-lit.com",
      ASSETS: {
        fetch: async () =>
          new Response("<!DOCTYPE html><html><body><span id='overlay-star-id'></span></body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          }),
      },
    };

    const res = await handleStoryPage(
      new Request("https://class-m-lit.com/story/mews-4808/"),
      env,
      {},
      "mews-4808"
    );
    assert.equal(res.status, 200);
    assert.equal(captured.get("#overlay-star-id"), "CLASS-M // MEWS");
    assert.notEqual(captured.get("#overlay-star-id"), "CLASS-M // MEWS-4808");
    assert.match(captured.get("#overlay-story-meta") || "", /120 words \(1-min read\)/);
  });

  it("uses story.title rather than story.slug and '(x-min read)' in assets/starfield.js", () => {
    const js = readRepoFile("assets/starfield.js");
    assert.match(js, /overlayStarId\.textContent\s*=\s*`CLASS-M \/\/ \$\{\(story\.title \|\| "SIGNAL"\)\.toUpperCase\(\)\}`/);
    assert.doesNotMatch(js, /story\.slug\.toUpperCase\(\)/);
    assert.match(js, /\(\$\{story\.readMinutes\}-min read\)/);
    assert.doesNotMatch(js, /\(\$\{story\.readMinutes\} min\)/);
  });

  it("renders '(x-min read)' on /archive/, omits char count from /submit/, and omits STARFIELD button from /admin/", async () => {
    const db = createTestD1();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          'sub-read', 'published', 'Mews', 'mews-4808', 'clara-vance', 'Clara Vance', 'c@example.com',
          '["Literary"]', '["Granta","Tin House","AGNI"]', 420, 'Story body', '<p>Story body</p>', datetime('now')
        )`
      )
      .run();

    const archiveRes = await handleArchivePage(
      new Request("https://class-m-lit.com/archive/"),
      { DB: db, SITE_URL: "https://class-m-lit.com" },
      {}
    );
    assert.equal(archiveRes.status, 200);
    const archiveHtml = await archiveRes.text();
    assert.match(archiveHtml, /420 words \(3-min read\)/);
    assert.doesNotMatch(archiveHtml, /420 words \(3 min\)/);

    const submitNjk = readRepoFile("src/submit.njk");
    assert.doesNotMatch(submitNjk, /chars/);
    const submitJs = readRepoFile("assets/submit.js");
    assert.doesNotMatch(submitJs, /MAX_CHARS/);

    const adminNjk = readRepoFile("src/admin.njk");
    assert.doesNotMatch(adminNjk, />STARFIELD</);
    assert.match(adminNjk, /<a href="\/" class="brand-logo">/);
  });
});

describe("Submission 10,000-Character Limit & Payload Size Guard", () => {
  it("accepts a story at exactly 10,000 characters (under 1,000 words)", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      PROMO_CODES: "FREEBETA",
      SITE_URL: "https://class-m-lit.com",
    };

    // 500 words of 19 chars + 499 spaces = 9,999 chars; add 1 char to reach exactly 10,000
    const words = Array.from({ length: 500 }, () => "a".repeat(19));
    words[0] = "a".repeat(20);
    const exact10k = words.join(" ");
    assert.equal(exact10k.length, 10000);

    const res = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ markdown: exact10k })),
      }),
      env
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.freeSubmission, true);
  });

  it("rejects a story over 10,000 characters even when word count is under 1,000", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      PROMO_CODES: "FREEBETA",
      SITE_URL: "https://class-m-lit.com",
    };

    const over10k = "a".repeat(10001); // 1 word, 10,001 chars
    const res = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ markdown: over10k })),
      }),
      env
    );
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.match(data.error, /10,000-character limit/);
  });

  it("rejects massive spam payloads with 413 Payload Too Large before DB access", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      PROMO_CODES: "FREEBETA",
      SITE_URL: "https://class-m-lit.com",
    };

    const hugeBody = JSON.stringify(makeSamplePayload({ markdown: "x".repeat(120000) }));
    const res = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: hugeBody,
      }),
      env
    );
    assert.equal(res.status, 413);
    const data = await res.json();
    assert.match(data.error, /too large/i);

    const row = await db.prepare("SELECT COUNT(*) AS cnt FROM submissions").first();
    assert.equal(row.cnt, 0);
  });

  it("rejects oversized metadata fields (title, authorBio)", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      PROMO_CODES: "FREEBETA",
      SITE_URL: "https://class-m-lit.com",
    };

    const longTitleRes = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ title: "T".repeat(141) })),
      }),
      env
    );
    assert.equal(longTitleRes.status, 400);

    const longBioRes = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ authorBio: "B".repeat(281) })),
      }),
      env
    );
    assert.equal(longBioRes.status, 400);
  });
});

describe("Configurable Starfield Notice", () => {
  it("loads the default beta notice from starfield-notice.md with mailto link", () => {
    const notice = starfieldNoticeLoader();
    assert.equal(notice.enabled, true);
    assert.ok(notice.hash && notice.hash.length === 12);
    assert.match(notice.html, /beta/i);
    assert.match(notice.html, /mailto:admin@class-m-lit\.com/);
  });

  it("disables notice when markdown is empty, whitespace, or HTML comments only", () => {
    const { parseStarfieldNoticeMarkdown } = starfieldNoticeLoader;
    assert.deepEqual(parseStarfieldNoticeMarkdown(""), { enabled: false, hash: "", html: "" });
    assert.deepEqual(parseStarfieldNoticeMarkdown("   \n\t\n  "), { enabled: false, hash: "", html: "" });
    assert.deepEqual(
      parseStarfieldNoticeMarkdown("<!-- Leave empty to hide -->\n   "),
      { enabled: false, hash: "", html: "" }
    );
  });

  it("produces distinct hashes for updated notices and escapes raw HTML tags", () => {
    const { parseStarfieldNoticeMarkdown } = starfieldNoticeLoader;
    const v1 = parseStarfieldNoticeMarkdown("Beta notice one");
    const v2 = parseStarfieldNoticeMarkdown("Beta notice two");
    assert.notEqual(v1.hash, v2.hash);

    const xss = parseStarfieldNoticeMarkdown("<script>alert(1)</script> Hello");
    assert.equal(xss.enabled, true);
    assert.doesNotMatch(xss.html, /<script>/i);
    assert.match(xss.html, /&lt;script&gt;/i);
  });
});
