import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import worker from "../worker/index.js";
import {
  ensureTrailingTheNormalized,
  normalizeTrailingThePublication,
} from "../worker/lib/publications.js";
import { handleAdminPublish } from "../worker/routes/admin.js";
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

describe("Publications Normalization & Comma-Safe Admin Publishing", () => {
  it("has zero trailing ', The' entries remaining in src/_data/publications.json", () => {
    const pubs = JSON.parse(readRepoFile("src/_data/publications.json"));
    const trailing = pubs.filter((p) => /,\s*the$/i.test(p));
    assert.deepEqual(trailing, []);
    assert.ok(pubs.includes("The New Yorker"));
    assert.ok(pubs.includes("The Paris Review"));
    assert.ok(pubs.includes("The Stinging Fly"));
  });

  it("normalizes trailing ', The' across D1 publications, submissions, and submission_publications", async () => {
    assert.equal(normalizeTrailingThePublication("New Yorker, The"), "The New Yorker");
    assert.equal(normalizeTrailingThePublication("One, Two Review"), "One, Two Review");

    const db = createTestD1();
    await db
      .prepare("INSERT INTO publications (name, active, note) VALUES ('New Yorker, The', 1, 'Legacy note')")
      .run();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, suggested_publications_json, word_count, markdown
        ) VALUES (
          'sub-the-1', 'published', 'Story', 'story-1', 'a1', 'Author', 'a@example.com',
          '["Literary"]', '["New Yorker, The","Paris Review, The","Granta"]', '["Walrus, The"]', 100, 'Body'
        )`
      )
      .run();

    const env = { DB: db };
    await ensureTrailingTheNormalized(env);

    const oldPub = await db.prepare("SELECT name FROM publications WHERE name = 'New Yorker, The'").first();
    const newPub = await db.prepare("SELECT name, note FROM publications WHERE name = 'The New Yorker'").first();
    assert.equal(oldPub, null);
    assert.equal(newPub.name, "The New Yorker");
    assert.equal(newPub.note, "Legacy note");

    const sub = await db
      .prepare("SELECT rejected_by_json, suggested_publications_json FROM submissions WHERE id = 'sub-the-1'")
      .first();
    assert.deepEqual(JSON.parse(sub.rejected_by_json), ["The New Yorker", "The Paris Review", "Granta"]);
    assert.deepEqual(JSON.parse(sub.suggested_publications_json), ["The Walrus"]);

    const facetRow = await db
      .prepare("SELECT pub_name, pub_slug FROM submission_publications WHERE submission_id = 'sub-the-1' AND pub_slug = 'the-new-yorker'")
      .first();
    assert.equal(facetRow.pub_name, "The New Yorker");
  });

  it("preserves publication names containing internal commas during admin publish", async () => {
    const db = createTestD1();
    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown
        ) VALUES (
          'sub-comma', 'paid', 'Comma Test', 'comma-test', 'clara', 'Clara', 'c@example.com',
          '["Literary"]', '["One, Two Review","Granta","AGNI"]', 50, 'Story text'
        )`
      )
      .run();

    const env = { DB: db, ADMIN_SECRET: "secret", SITE_URL: "https://class-m-lit.com" };
    const res = await handleAdminPublish(
      new Request("https://class-m-lit.com/api/admin/publish", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Passphrase": env.ADMIN_SECRET,
        },
        body: JSON.stringify({
          id: "sub-comma",
          title: "Comma Test",
          slug: "comma-test",
          authorName: "Clara",
          authorId: "clara",
          genres: ["Literary"],
          rejectedBy: ["One, Two Review", "New Yorker, The", "Granta"],
          markdown: "Story text",
          sendEmail: false,
        }),
      }),
      env,
      {}
    );
    assert.equal(res.status, 200);

    const saved = await db
      .prepare("SELECT rejected_by_json FROM submissions WHERE id = 'sub-comma'")
      .first();
    assert.deepEqual(JSON.parse(saved.rejected_by_json), [
      "One, Two Review",
      "The New Yorker",
      "Granta",
    ]);
  });
});

describe("Admin Pagination & Lazy Detail Loading", () => {
  it("paginates submissions with lightweight list rows and fetches full markdown via /api/admin/submissions/:id", async () => {
    const db = createTestD1();
    for (let i = 1; i <= 60; i++) {
      await db
        .prepare(
          `INSERT INTO submissions (
            id, status, title, slug, author_id, author_name, email,
            genres_json, rejected_by_json, word_count, markdown, rendered_html, created_at, published_at
          ) VALUES (?, 'published', ?, ?, 'author-1', 'Author One', 'a@example.com',
                    '["Sci-Fi"]', '["Granta","AGNI","Tin House"]', 200, ?, '<p>HTML</p>',
                    datetime('now', ?), datetime('now', ?))`
        )
        .bind(
          `pub-${i}`,
          `Published Story ${i}`,
          `published-story-${i}`,
          `Full markdown body for story ${i}`,
          `-${61 - i} minutes`,
          `-${61 - i} minutes`
        )
        .run();
    }
    for (let i = 1; i <= 3; i++) {
      await db
        .prepare(
          `INSERT INTO submissions (
            id, status, title, slug, author_id, author_name, email,
            genres_json, rejected_by_json, word_count, markdown
          ) VALUES (?, 'paid', ?, ?, 'author-2', 'Author Two', 'b@example.com',
                    '["Literary"]', '["Granta","AGNI","Tin House"]', 150, 'Ready body')`
        )
        .bind(`paid-${i}`, `Queued Story ${i}`, `queued-story-${i}`)
        .run();
    }

    const env = { DB: db, ADMIN_SECRET: "secret", ENVIRONMENT: "production" };
    const authHeaders = { "X-Admin-Passphrase": env.ADMIN_SECRET };

    // Page 1 of Published (limit 25)
    const p1Res = await worker.fetch(
      new Request("https://class-m-lit.com/api/admin/submissions?status=published&page=1&limit=25", {
        headers: authHeaders,
      }),
      env,
      {}
    );
    assert.equal(p1Res.status, 200);
    const p1 = await p1Res.json();
    assert.equal(p1.submissions.length, 25);
    assert.equal(p1.total, 60);
    assert.equal(p1.totalPages, 3);
    assert.equal(p1.page, 1);
    assert.equal(p1.statusCounts.published, 60);
    assert.equal(p1.statusCounts.paid, 3);
    assert.equal(p1.submissions[0].markdown, undefined, "List payload must omit full markdown");
    assert.equal(p1.submissions[0].rendered_html, undefined, "List payload must omit rendered_html");

    // Page 3 of Published -> final 10 items
    const p3Res = await worker.fetch(
      new Request("https://class-m-lit.com/api/admin/submissions?status=published&page=3&limit=25", {
        headers: authHeaders,
      }),
      env,
      {}
    );
    const p3 = await p3Res.json();
    assert.equal(p3.submissions.length, 10);
    assert.equal(p3.page, 3);

    // Detail endpoint loads full markdown for the clicked item
    const detailRes = await worker.fetch(
      new Request("https://class-m-lit.com/api/admin/submissions/pub-1", {
        headers: authHeaders,
      }),
      env,
      {}
    );
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.submission.markdown, "Full markdown body for story 1");

    // Detail endpoint still rejects unauthenticated requests
    const unauthRes = await worker.fetch(
      new Request("https://class-m-lit.com/api/admin/submissions/pub-1"),
      env,
      {}
    );
    assert.equal(unauthRes.status, 401);
  });
});

describe("SEO: /robots.txt, /sitemap.xml, and Crawlable /archive/", () => {
  let mockCache = null;

  afterEach(() => {
    if (mockCache) {
      mockCache.restore();
      mockCache = null;
    }
  });

  it("serves /robots.txt, dynamic /sitemap.xml, and paginated SSR /archive/ with crawlable links", async () => {
    mockCache = installMockEdgeCache();
    const db = createTestD1();

    for (let i = 1; i <= 55; i++) {
      await db
        .prepare(
          `INSERT INTO submissions (
            id, status, title, slug, author_id, author_name, email,
            genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
          ) VALUES (?, 'published', ?, ?, 'clara-vance', 'Clara Vance', 'c@example.com',
                    '["Sci-Fi"]', '["The New Yorker","Granta","AGNI"]', 220, 'Body', '<p>Body</p>',
                    datetime('now', ?))`
        )
        .bind(`s-${i}`, `Star Story ${i}`, `star-story-${i}`, `-${56 - i} minutes`)
        .run();
    }

    const env = { DB: db, ENVIRONMENT: "production", SITE_URL: "https://class-m-lit.com" };

    // 1. /robots.txt
    const robotsRes = await worker.fetch(new Request("https://class-m-lit.com/robots.txt"), env, {});
    assert.equal(robotsRes.status, 200);
    const robotsText = await robotsRes.text();
    assert.match(robotsText, /Disallow: \/admin\//);
    assert.match(robotsText, /Sitemap: https:\/\/class-m-lit\.com\/sitemap\.xml/);

    // 2. /sitemap.xml
    const sitemapRes = await worker.fetch(
      new Request("https://class-m-lit.com/sitemap.xml"),
      env,
      {}
    );
    assert.equal(sitemapRes.status, 200);
    assert.match(sitemapRes.headers.get("Content-Type") || "", /application\/xml/);
    const xml = await sitemapRes.text();
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/archive\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/story\/star-story-55\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/constellation\/genre\/sci-fi\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/constellation\/rejected-by\/the-new-yorker\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/class-m-lit\.com\/constellation\/author\/clara-vance\/<\/loc>/);

    // 3. /archive redirects 301 -> /archive/
    const redirRes = await worker.fetch(new Request("https://class-m-lit.com/archive"), env, {});
    assert.equal(redirRes.status, 301);

    // 4. /archive/ page 1 (50 stories) + canonical + rel=next + real <a href> links
    const archive1Res = await worker.fetch(
      new Request("https://class-m-lit.com/archive/"),
      env,
      {}
    );
    assert.equal(archive1Res.status, 200);
    const html1 = await archive1Res.text();
    assert.match(html1, /<link rel="canonical" href="https:\/\/class-m-lit\.com\/archive\/">/);
    assert.match(html1, /<link rel="next" href="https:\/\/class-m-lit\.com\/archive\/\?page=2">/);
    assert.match(html1, /href="\/story\/star-story-55\/"/);
    assert.match(html1, /href="\/constellation\/rejected-by\/the-new-yorker\/"/);
    assert.match(html1, /PAGE 1 OF 2/);

    // 5. /archive/?page=2 (remaining 5 stories) + rel=prev
    const archive2Res = await worker.fetch(
      new Request("https://class-m-lit.com/archive/?page=2"),
      env,
      {}
    );
    assert.equal(archive2Res.status, 200);
    const html2 = await archive2Res.text();
    assert.match(html2, /<link rel="canonical" href="https:\/\/class-m-lit\.com\/archive\/\?page=2">/);
    assert.match(html2, /<link rel="prev" href="https:\/\/class-m-lit\.com\/archive\/">/);
    assert.match(html2, /href="\/story\/star-story-1\/"/);
    assert.match(html2, /PAGE 2 OF 2/);
  });
});
