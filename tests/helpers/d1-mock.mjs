import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

function createPreparedStatement(db, sql) {
  let boundParams = [];

  const stmtApi = {
    bind(...params) {
      boundParams = params;
      return stmtApi;
    },
    async first(colName) {
      const prepared = db.prepare(sql);
      const row = prepared.get(...boundParams);
      if (row === undefined) return null;
      if (colName !== undefined) return row[colName];
      return { ...row };
    },
    async all() {
      const prepared = db.prepare(sql);
      const rows = prepared.all(...boundParams).map((r) => ({ ...r }));
      return { results: rows, success: true };
    },
    async run() {
      const prepared = db.prepare(sql);
      const res = prepared.run(...boundParams);
      return {
        success: true,
        meta: {
          changes: Number(res.changes || 0),
          last_row_id: Number(res.lastInsertRowid || 0),
        },
      };
    },
  };

  return stmtApi;
}

export function createTestD1({ applySchema = true } = {}) {
  const db = new DatabaseSync(":memory:");

  if (applySchema) {
    const schemaSql = fs.readFileSync(path.join(REPO_ROOT, "schema.sql"), "utf8");
    db.exec(schemaSql);
  }

  return {
    raw: db,
    exec(sql) {
      db.exec(sql);
    },
    prepare(sql) {
      return createPreparedStatement(db, sql);
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) {
          results.push(await s.run());
        }
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

export function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}
