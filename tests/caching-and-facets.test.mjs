import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import { purgePublicCaches } from "../worker/lib/cache.js";
import { lookupConstellationStats } from "../worker/lib/facets.js";
import {
  handleConstellationPage,
  handleGetStories,
  handleGetStoriesBatch,
  handleGetStoryBySlug,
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
    store,
    restore() {
      globalThis.caches = originalCaches;
    },
  };
}

function wrapDbWithQueryCounter(db) {
  let queryCount = 0;
  const wrapped = {
    ...db,
    getQueryCount: () => queryCount,
    resetQueryCount: () => {
      queryCount = 0;
    },
    prepare(sql) {
      const inner = db.prepare(sql);
      const wrapStmt = (stmt) => ({
        bind(...args) {
          return wrapStmt(stmt.bind(...args));
        },
        first(...args) {
          queryCount += 1;
          return stmt.first(...args);
        },
        all(...args) {
          queryCount += 1;
          return stmt.all(...args);
        },
        run(...args) {
          queryCount += 1;
          return stmt.run(...args);
        },
      });
      return wrapStmt(inner);
    },
  };
  return wrapped;
}

describe("Normalized Facets & Zero-D1 Edge Caching", () => {
  let mockCache = null;

  afterEach(() => {
    if (mockCache) {
      mockCache.restore();
      mockCache = null;
    }
  });

  it("applies migration 0006 cleanly and answers constellation lookups via indexed join tables", async () => {
    const db = createTestD1();
    db.exec(readRepoFile("migrations/0006_normalized_facets.sql"));

    await db
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          's1', 'published', 'Red Dwarf', 'red-dwarf', 'clara-vance', 'Clara Vance', 'c@example.com',
          '["Sci-Fi","Literary"]', '["New Yorker, The","Granta","AGNI"]', 250, 'Body', '<p>Body</p>', datetime('now')
        )`
      )
      .run();

    const genreStats = await lookupConstellationStats({ DB: db }, "genre", "sci-fi");
    assert.equal(genreStats.count, 1);
    assert.equal(genreStats.displayName, "Sci-Fi");

    const venueStats = await lookupConstellationStats({ DB: db }, "rejected-by", "new-yorker-the");
    assert.equal(venueStats.count, 1);
    assert.equal(venueStats.displayName, "New Yorker, The");

    const missStats = await lookupConstellationStats({ DB: db }, "genre", "nonexistent");
    assert.equal(missStats.count, 0);
  });

  it("serves compact /api/stories?v=2, /api/stories/:slug, /api/stories/batch, and 404s with ZERO D1 reads on edge cache hits", async () => {
    mockCache = installMockEdgeCache();
    const rawDb = createTestD1();
    await rawDb
      .prepare(
        `INSERT INTO submissions (
          id, status, title, slug, author_id, author_name, email,
          genres_json, rejected_by_json, word_count, markdown, rendered_html, published_at
        ) VALUES (
          's1', 'published', 'Red Dwarf', 'red-dwarf', 'clara-vance', 'Clara Vance', 'c@example.com',
          '["Sci-Fi","Literary"]', '["Granta","Tin House","AGNI"]', 250, 'Body', '<p>Body</p>', '2026-12-01 12:00:00'
        )`
      )
      .run();

    const db = wrapDbWithQueryCounter(rawDb);
    const env = {
      DB: db,
      ASSETS: {
        fetch: async () =>
          new Response(
            '<!DOCTYPE html><html><head><title>CLASS-M</title><meta name="description" content=""><meta property="og:type" content=""><meta property="og:title" content=""><meta property="og:description" content=""><meta property="og:url" content=""><meta name="twitter:title" content=""><meta name="twitter:description" content=""></head><body><div id="starfield-app"></div></body></html>',
            { status: 200, headers: { "Content-Type": "text/html" } }
          ),
      },
    };

    // 1. Compact /api/stories?v=2: cold miss hits D1, warm hit uses 0 D1 queries!
    const reqStories = new Request("https://class-m-lit.com/api/stories?v=2");
    const res1 = await handleGetStories(reqStories, env, {});
    assert.equal(res1.status, 200);
    assert.match(res1.headers.get("Cache-Control") || "", /s-maxage=60/);
    const compact = await res1.json();
    assert.equal(compact.v, 2);
    assert.equal(compact.total, 1);
    assert.deepEqual(compact.stories[0][0], "red-dwarf");
    assert.ok(db.getQueryCount() > 0);

    db.resetQueryCount();
    const res2 = await handleGetStories(reqStories, env, {});
    assert.equal(res2.status, 200);
    assert.equal(db.getQueryCount(), 0, "Warm edge cache hit on /api/stories?v=2 must execute 0 D1 queries");

    // 2. /api/stories/batch?slugs=red-dwarf: now edge-cached (0 D1 queries on 2nd hit!)
    const reqBatch = new Request("https://class-m-lit.com/api/stories/batch?slugs=red-dwarf");
    const b1 = await handleGetStoriesBatch(reqBatch, env, {});
    assert.equal(b1.status, 200);
    assert.ok((await b1.json()).stories["red-dwarf"]);

    db.resetQueryCount();
    const b2 = await handleGetStoriesBatch(reqBatch, env, {});
    assert.equal(b2.status, 200);
    assert.equal(db.getQueryCount(), 0, "Warm edge cache hit on /api/stories/batch must execute 0 D1 queries");

    // 3. /api/stories/red-dwarf: 0 D1 queries on 2nd hit, and purgePublicCaches invalidates it!
    const reqSingle = new Request("https://class-m-lit.com/api/stories/red-dwarf");
    await handleGetStoryBySlug(reqSingle, env, {}, "red-dwarf");
    db.resetQueryCount();
    await handleGetStoryBySlug(reqSingle, env, {}, "red-dwarf");
    assert.equal(db.getQueryCount(), 0);

    await purgePublicCaches("https://class-m-lit.com", { slugs: ["red-dwarf"] });
    db.resetQueryCount();
    await handleGetStoryBySlug(reqSingle, env, {}, "red-dwarf");
    assert.ok(db.getQueryCount() > 0, "purgePublicCaches must invalidate the actual cached key");

    // 4. 404 Constellation miss is cached for 60s -> repeat crawler misses execute 0 D1 queries!
    const req404 = new Request("https://class-m-lit.com/constellation/genre/does-not-exist/");
    const c1 = await handleConstellationPage(req404, env, {}, "genre", "does-not-exist");
    assert.equal(c1.status, 404);
    assert.match(c1.headers.get("Cache-Control") || "", /s-maxage=60/);

    db.resetQueryCount();
    const c2 = await handleConstellationPage(req404, env, {}, "genre", "does-not-exist");
    assert.equal(c2.status, 404);
    assert.equal(db.getQueryCount(), 0, "Cached 404 constellation miss must execute 0 D1 queries");
  });
});
