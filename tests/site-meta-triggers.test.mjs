import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  consolidatePublications,
  removePublication,
  renamePublication,
  updatePublicationNote,
} from "../worker/lib/publications.js";
import { handleAdminDelist, handleAdminPublish } from "../worker/routes/admin.js";
import { createTestD1, readRepoFile } from "./helpers/d1-mock.mjs";

function makePublishRequest(secret, payload) {
  return new Request("https://class-m-lit.com/api/admin/publish", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Passphrase": secret,
    },
    body: JSON.stringify(payload),
  });
}

describe("Migration 0007: site_meta Triggers During UPSERTs", () => {
  it("upgrades legacy 0004 triggers so publishing repeat-author stories no longer fails with UNIQUE constraint failed: site_meta.key", async () => {
    const db = createTestD1();
    const env = { DB: db, ADMIN_SECRET: "secret", SITE_URL: "https://class-m-lit.com" };

    // Simulate a pre-0007 production DB still running the 0004 INSERT OR REPLACE triggers
    for (const trig of [
      "trg_submissions_cache_v_ins",
      "trg_submissions_cache_v_upd",
      "trg_submissions_cache_v_del",
      "trg_authors_cache_v_ins",
      "trg_authors_cache_v_upd",
      "trg_authors_cache_v_del",
      "trg_publications_cache_v_ins",
      "trg_publications_cache_v_upd",
      "trg_publications_cache_v_del",
    ]) {
      db.exec(`DROP TRIGGER IF EXISTS ${trig};`);
    }
    db.exec(readRepoFile("migrations/0004_d1_cache_version_triggers.sql"));

    // Insert two submissions by the same author
    for (const [id, title, slug] of [
      ["sub-1", "Delenda Est", "delenda-est"],
      ["sub-2", "No Thank You, Mr Oak", "no-thank-you-mr-oak"],
    ]) {
      await db
        .prepare(
          `INSERT INTO submissions (
            id, status, title, slug, author_id, author_name, email,
            genres_json, rejected_by_json, word_count, markdown
          ) VALUES (?, 'paid', ?, ?, 'alpha-author', 'Alpha Author', 'a@example.com',
                    '["Sci-Fi"]', '["Granta","AGNI","Tin House"]', 120, 'Story body')`
        )
        .bind(id, title, slug)
        .run();
    }

    // First publish inserts into `authors` (passes under 0004)
    const res1 = await handleAdminPublish(
      makePublishRequest("secret", {
        id: "sub-1",
        title: "Delenda Est",
        slug: "delenda-est",
        authorName: "Alpha Author",
        authorId: "alpha-author",
        genres: ["Sci-Fi"],
        rejectedBy: ["Granta", "AGNI", "Tin House"],
        markdown: "Story body",
        sendEmail: false,
      }),
      env,
      {}
    );
    assert.equal(res1.status, 200);

    // Second publish hits ON CONFLICT(id) DO UPDATE on `authors` -> reproduces the exact 0004 bug
    await assert.rejects(
      () =>
        handleAdminPublish(
          makePublishRequest("secret", {
            id: "sub-2",
            title: "No Thank You, Mr Oak",
            slug: "no-thank-you-mr-oak",
            authorName: "Alpha Author",
            authorId: "alpha-author",
            genres: ["Sci-Fi"],
            rejectedBy: ["Granta", "AGNI", "Tin House"],
            markdown: "Story body",
            sendEmail: false,
          }),
          env,
          {}
        ),
      /UNIQUE constraint failed: site_meta\.key/
    );

    // Apply migration 0007
    db.exec(readRepoFile("migrations/0007_fix_site_meta_triggers.sql"));

    const beforeVer = Number(
      (await db.prepare("SELECT value FROM site_meta WHERE key = 'data_version'").first()).value
    );

    // Now publishing the second story succeeds cleanly
    const res2 = await handleAdminPublish(
      makePublishRequest("secret", {
        id: "sub-2",
        title: "No Thank You, Mr Oak",
        slug: "no-thank-you-mr-oak",
        authorName: "Alpha Author",
        authorId: "alpha-author",
        genres: ["Sci-Fi"],
        rejectedBy: ["Granta", "AGNI", "Tin House"],
        markdown: "Story body",
        sendEmail: false,
      }),
      env,
      {}
    );
    assert.equal(res2.status, 200);

    const afterVer = Number(
      (await db.prepare("SELECT value FROM site_meta WHERE key = 'data_version'").first()).value
    );
    assert.ok(afterVer > beforeVer, "site_meta.data_version should continue incrementing");
  });

  it("supports repeat-author publish, re-publish after delist, existing suggested publications, and publication directory upserts", async () => {
    const db = createTestD1();
    const env = { DB: db, ADMIN_SECRET: "secret", SITE_URL: "https://class-m-lit.com" };

    await db
      .prepare("INSERT INTO publications (name, active, note) VALUES ('Existing Mag', 1, '')")
      .run();
    await db
      .prepare("INSERT INTO publications (name, active, note) VALUES ('Duplicate Mag', 1, '')")
      .run();

    for (const [id, title, slug] of [
      ["s1", "Delenda Est", "delenda-est"],
      ["s2", "No Thank You, Mr Oak", "no-thank-you-mr-oak"],
    ]) {
      await db
        .prepare(
          `INSERT INTO submissions (
            id, status, title, slug, author_id, author_name, email,
            genres_json, rejected_by_json, word_count, markdown
          ) VALUES (?, 'paid', ?, ?, 'same-author', 'Same Author', 'a@example.com',
                    '["Literary"]', '["Existing Mag","Granta","AGNI"]', 150, 'Body text')`
        )
        .bind(id, title, slug)
        .run();
    }

    // 1. Publish story 1 and story 2 by the same author, including approving an already-existing publication
    for (const [id, title, slug] of [
      ["s1", "Delenda Est", "delenda-est"],
      ["s2", "No Thank You, Mr Oak", "no-thank-you-mr-oak"],
    ]) {
      const res = await handleAdminPublish(
        makePublishRequest("secret", {
          id,
          title,
          slug,
          authorName: "Same Author",
          authorId: "same-author",
          authorBio: "Bio text",
          genres: ["Literary"],
          rejectedBy: ["Existing Mag", "Granta", "AGNI"],
          approveSuggestedPublications: ["Existing Mag"],
          markdown: "Body text",
          sendEmail: false,
        }),
        env,
        {}
      );
      assert.equal(res.status, 200);
    }

    // 2. Update an already-published story
    const updateRes = await handleAdminPublish(
      makePublishRequest("secret", {
        id: "s2",
        title: "No Thank You, Mr Oak (Revised)",
        slug: "no-thank-you-mr-oak",
        authorName: "Same Author",
        authorId: "same-author",
        authorBio: "Updated bio",
        genres: ["Literary"],
        rejectedBy: ["Existing Mag", "Granta", "AGNI"],
        markdown: "Updated story body",
        sendEmail: false,
      }),
      env,
      {}
    );
    assert.equal(updateRes.status, 200);

    // 3. Delist then re-publish
    const delistRes = await handleAdminDelist(
      new Request("https://class-m-lit.com/api/admin/delist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Passphrase": "secret",
        },
        body: JSON.stringify({ id: "s2", reason: "Testing delist", sendEmail: false }),
      }),
      env,
      {}
    );
    assert.equal(delistRes.status, 200);

    const republishRes = await handleAdminPublish(
      makePublishRequest("secret", {
        id: "s2",
        title: "No Thank You, Mr Oak",
        slug: "no-thank-you-mr-oak",
        authorName: "Same Author",
        authorId: "same-author",
        genres: ["Literary"],
        rejectedBy: ["Existing Mag", "Granta", "AGNI"],
        markdown: "Body text",
        sendEmail: false,
      }),
      env,
      {}
    );
    assert.equal(republishRes.status, 200);

    // 4. Publication directory upserts that hit ON CONFLICT(name) DO UPDATE
    await updatePublicationNote(env, { name: "Existing Mag", note: "Note updated", active: true });
    await renamePublication(env, {
      oldName: "Existing Mag",
      newName: "Existing Mag Renamed",
      scope: "future",
      note: "Formerly Existing Mag",
    });
    await removePublication(env, {
      name: "Existing Mag Renamed",
      scope: "future",
      note: "Closed to submissions",
    });
    await consolidatePublications(env, {
      sourceName: "Duplicate Mag",
      targetName: "Existing Mag Renamed",
    });

    const row = await db
      .prepare("SELECT status FROM submissions WHERE id = 's2'")
      .first();
    assert.equal(row.status, "published");
  });
});
