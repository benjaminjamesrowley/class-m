import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { D1_PAID_LIMITS, fetchCloudflareInsights } from "../worker/lib/analytics.js";
import { handleAdminPublish } from "../worker/routes/admin.js";
import { handleCreateCheckout } from "../worker/routes/create-checkout.js";
import {
  handleArchivePage,
  handleGetStoryBySlug,
  handleStoryPage,
} from "../worker/routes/public.js";
import { createTestD1, readRepoFile } from "./helpers/d1-mock.mjs";

function installMockEdgeCache() {
  const store = new Map();
  const originalCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      async match(req) {
        const key = typeof req === "string" ? req : req.url;
        const hit = store.get(key);
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        const key = typeof req === "string" ? req : req.url;
        store.set(key, res.clone());
      },
      async delete(req) {
        const key = typeof req === "string" ? req : req.url;
        return store.delete(key);
      },
    },
  };
  return {
    restore() {
      globalThis.caches = originalCaches;
    },
  };
}

function makeSamplePayload(overrides = {}) {
  return {
    clientDraftId: `draft-${Math.random().toString(36).slice(2)}`,
    title: "Orbit Decay",
    authorName: "Clara Vance",
    email: "clara@example.com",
    authorBio: "Writes quiet flash fiction.",
    authorWebsite: "https://example.com/clara",
    genres: ["Sci-Fi"],
    rejectedBy: ["Granta", "Tin House", "AGNI"],
    suggestedPublications: [],
    markdown: "A quiet red dwarf lingers in the corner of the chart.",
    referralSource: "Substack",
    promoCode: "FREEBETA",
    rightsConfirmed: true,
    feeConfirmed: true,
    ...overrides,
  };
}

describe("Latest Stories Side Drawer & Archive Updates", () => {
  it("replaces ARCHIVE link with LATEST STORIES drawer button and drawer panel in starfield-shell.njk", () => {
    const shell = readRepoFile("src/_includes/starfield-shell.njk");
    assert.match(shell, /id="latest-stories-toggle"/);
    assert.match(shell, /LATEST STORIES/);
    assert.match(shell, /id="latest-stories-drawer"/);
    assert.match(shell, /<h2>LATEST STORIES<\/h2>/);
    assert.doesNotMatch(shell, />ARCHIVE</);
  });

  it("renders 'Latest Stories' heading and omits '← STARFIELD' on SSR /archive/", async () => {
    const db = createTestD1();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          's-latest-1', 'published', 'Small Light', 'small-light', 'clara', 'Clara Vance', 'c@example.com',
          '["Literary"]', '["The New Yorker","Granta","AGNI","Tin House","Ploughshares"]', 220, 'Body', '<p>Body</p>', datetime('now')
        )`
      )
      .run();

    const res = await handleArchivePage(
      new Request("https://class-m-lit.com/archive/"),
      { DB: db, SITE_URL: "https://class-m-lit.com" },
      {}
    );
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<h1>Latest Stories<\/h1>/);
    assert.doesNotMatch(html, /Latest Stories in the Archive/);
    assert.doesNotMatch(html, /← STARFIELD/);
    assert.match(html, />LATEST STORIES<\/a>/);
  });

  it("ensures uniform card spacing and single-row publication cutoff in styles.css", () => {
    const css = readRepoFile("src/css/styles.css");
    assert.match(css, /\.subpage-card \.archive-card-title,\s*\.archive-card-title\s*\{[^}]*margin:\s*0;/s);
    assert.match(css, /\.archive-card-rejections\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow:\s*hidden;/s);
  });
});

describe("Cloudflare Workers Paid D1 Monthly Allowances", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("exposes Workers Paid monthly D1 allowances (25B rows read, 50M rows written) and updates admin UI", async () => {
    assert.equal(D1_PAID_LIMITS.rowsReadPerMonth, 25_000_000_000);
    assert.equal(D1_PAID_LIMITS.rowsWrittenPerMonth, 50_000_000);

    const noTokenRes = await fetchCloudflareInsights({});
    assert.equal(noTokenRes.d1Usage.limits.rowsReadPerMonth, 25_000_000_000);
    assert.equal(noTokenRes.d1Usage.limits.rowsWrittenPerMonth, 50_000_000);

    const todayStr = new Date().toISOString().slice(0, 10);
    const prevDate = new Date();
    prevDate.setUTCDate(prevDate.getUTCDate() - 10);
    const prevStr = prevDate.toISOString().slice(0, 10);

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body || "{}");
      if (String(body.query || "").includes("d1AnalyticsAdaptiveGroups")) {
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                accounts: [
                  {
                    d1AnalyticsAdaptiveGroups: [
                      {
                        dimensions: { date: prevStr },
                        sum: {
                          readQueries: 1000,
                          writeQueries: 50,
                          rowsRead: 250_000_000,
                          rowsWritten: 500_000,
                        },
                      },
                      {
                        dimensions: { date: todayStr },
                        sum: {
                          readQueries: 200,
                          writeQueries: 10,
                          rowsRead: 250_000_000,
                          rowsWritten: 500_000,
                        },
                      },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ data: { viewer: { accounts: [{ byHour: [], byCountry: [], byPath: [] }] } } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const insights = await fetchCloudflareInsights(
      {
        CF_ANALYTICS_TOKEN: "test-token",
        CF_ACCOUNT_ID: "acct-123",
        D1_DATABASE_ID: "db-123",
      },
      { fromDate: todayStr, toDate: todayStr }
    );

    assert.equal(insights.d1Usage.configured, true);
    assert.equal(insights.d1Usage.monthly.rowsRead, 500_000_000);
    assert.equal(insights.d1Usage.monthly.rowsReadPct, 2); // 500M / 25B = 2%
    assert.equal(insights.d1Usage.monthly.rowsWritten, 1_000_000);
    assert.equal(insights.d1Usage.monthly.rowsWrittenPct, 2); // 1M / 50M = 2%
    assert.equal(insights.d1Usage.today.rowsRead, 250_000_000);
    assert.equal(insights.d1Usage.period.rowsRead, 250_000_000);

    const adminNjk = readRepoFile("src/admin.njk");
    assert.match(adminNjk, /25,000,000,000/);
    assert.match(adminNjk, /50,000,000/);
    assert.doesNotMatch(adminNjk, /5,000,000 free daily limit/);
    assert.doesNotMatch(adminNjk, /Daily Free Limits/);
  });
});

describe("Clean Title-Only Story Slugs & Safe Admin Slug Renaming", () => {
  let mockCache = null;

  afterEach(() => {
    if (mockCache) {
      mockCache.restore();
      mockCache = null;
    }
  });

  it("uses clean title slug by default and only appends a code when the title slug is already taken", async () => {
    const db = createTestD1();
    const env = {
      DB: db,
      PROMO_CODES: "FREEBETA",
      SITE_URL: "https://class-m-lit.com",
    };

    // First story with title "Orbit Decay" -> clean slug "orbit-decay"
    const res1 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeSamplePayload({ title: "Orbit Decay", email: "a@example.com" })),
      }),
      env
    );
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    const row1 = await db
      .prepare("SELECT slug FROM submissions WHERE id = ?")
      .bind(data1.submissionId)
      .first();
    assert.equal(row1.slug, "orbit-decay");

    // Second story with same title -> appends 4-char code
    const res2 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeSamplePayload({
            title: "Orbit Decay",
            email: "b@example.com",
            markdown: "A completely different story sharing the same title.",
          })
        ),
      }),
      env
    );
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    const row2 = await db
      .prepare("SELECT slug FROM submissions WHERE id = ?")
      .bind(data2.submissionId)
      .first();
    assert.match(row2.slug, /^orbit-decay-[a-f0-9]{4}$/);

    // A declined submission should not prevent a new story from getting the clean title slug
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown
        ) VALUES (
          'declined-1', 'declined', 'Second Chance', 'second-chance', 'spammer', 'Spammer', 'spam@example.com',
          '["Literary"]', '["Granta","AGNI","Tin House"]', 10, 'spam'
        )`
      )
      .run();

    const res3 = await handleCreateCheckout(
      new Request("https://class-m-lit.com/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          makeSamplePayload({
            title: "Second Chance",
            email: "c@example.com",
            markdown: "A legitimate story taking the clean slug.",
          })
        ),
      }),
      env
    );
    assert.equal(res3.status, 200);
    const data3 = await res3.json();
    const row3 = await db
      .prepare("SELECT slug FROM submissions WHERE id = ?")
      .bind(data3.submissionId)
      .first();
    assert.equal(row3.slug, "second-chance");
  });

  it("cleanly updates story URL on admin slug rename and serves 404 at the old URL", async () => {
    mockCache = installMockEdgeCache();
    const db = createTestD1();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          'sub-rename', 'published', 'Mews', 'mews-4808', 'clara', 'Clara Vance', 'c@example.com',
          '["Literary"]', '["Granta","Tin House","AGNI"]', 120, 'Story body', '<p>Story body</p>', datetime('now')
        )`
      )
      .run();

    const env = {
      DB: db,
      ADMIN_SECRET: "secret",
      SITE_URL: "https://class-m-lit.com",
    };

    // Warm the edge cache on the old slug first
    const oldApiBefore = await handleGetStoryBySlug(
      new Request("https://class-m-lit.com/api/stories/mews-4808"),
      env,
      {},
      "mews-4808"
    );
    assert.equal(oldApiBefore.status, 200);

    // Rename slug from "mews-4808" -> "mews" via /api/admin/publish
    const updateRes = await handleAdminPublish(
      new Request("https://class-m-lit.com/api/admin/publish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Passphrase": env.ADMIN_SECRET,
        },
        body: JSON.stringify({
          id: "sub-rename",
          title: "Mews",
          slug: "mews",
          authorName: "Clara Vance",
          authorId: "clara",
          genres: ["Literary"],
          rejectedBy: ["Granta", "Tin House", "AGNI"],
          markdown: "Story body",
        }),
      }),
      env,
      {}
    );
    assert.equal(updateRes.status, 200);
    const updateData = await updateRes.json();
    assert.equal(updateData.storyUrl, "https://class-m-lit.com/story/mews/");

    // New slug works
    const newApi = await handleGetStoryBySlug(
      new Request("https://class-m-lit.com/api/stories/mews"),
      env,
      {},
      "mews"
    );
    assert.equal(newApi.status, 200);

    // Old slug API and HTML page now cleanly return 404
    const oldApiAfter = await handleGetStoryBySlug(
      new Request("https://class-m-lit.com/api/stories/mews-4808"),
      env,
      {},
      "mews-4808"
    );
    assert.equal(oldApiAfter.status, 404);

    const oldPageAfter = await handleStoryPage(
      new Request("https://class-m-lit.com/story/mews-4808/"),
      env,
      {},
      "mews-4808"
    );
    assert.equal(oldPageAfter.status, 404);
    const html404 = await oldPageAfter.text();
    assert.match(html404, /No Star at These Coordinates/);
  });
});
