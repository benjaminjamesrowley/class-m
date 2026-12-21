# D1 Migrations

Place future Wrangler-managed SQL migrations in this directory using sequential numeric prefixes (for example, `0004_add_feature.sql`).

- **Automatic CI execution**: Both `.github/workflows/deploy-staging.yml` and `.github/workflows/deploy-production.yml` run `npx wrangler d1 migrations apply ... --remote` before deploying the Worker whenever any `*.sql` files exist here.
- **Keep migrations additive & backward-compatible**:
  - Migrations run right before the new Worker cuts over, and Cloudflare Worker rollbacks do **not** roll back D1 schema changes.
  - Prefer `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN ... DEFAULT ...`, and `CREATE INDEX IF NOT EXISTS`.
  - If you ever need to rename or drop a column, split it across two releases: first deploy Worker code that stops using the old column, then drop it in a subsequent migration.
- **Historical pre-CI migrations** (`0002_d1_publishing.sql`, `0003_admin_enhancements.sql`) were applied manually prior to GitHub Actions and live in `../legacy-migrations/`.
