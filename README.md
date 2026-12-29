# CLASS-M

A home for the stories no one else wanted.

Built with **Eleventy 3** (static UI shell) + vanilla JS/CSS + **Cloudflare Workers & Static Assets** + **Cloudflare D1** (stories, authors, publications, and submissions) + **Stripe Checkout**.

## Architecture Overview

- **Eleventy (`npm run build`)** builds only the lightweight static shell (`/`, `/submit/`, `/admin/`, CSS, and JS). It never needs to rebuild when stories are published, edited, delisted, or deleted.
- **Cloudflare D1 (`DB`)** is the source of truth for submissions, published stories (with pre-rendered safe HTML), author profiles, and dynamically approved rejection venues.
- **Cloudflare Worker (`worker/index.js`)** serves:
  - `GET /api/stories` — lightweight metadata-only star catalog (edge-cached, purged on publish/delist/delete)
  - `GET /api/stories/:slug` — full story HTML + author bio, lazy-loaded when a star is opened
  - `GET /api/publications` and `GET /publications.json` — seed publications merged with D1-approved venues
  - `GET /story/:slug/` and `GET /constellation/(genre|rejected-by|author)/:slug/` — server-rendered via `HTMLRewriter` for SEO, OpenGraph cards, and instant first paint (plus `410 Gone` neutral pages for delisted stories)
  - `/api/create-checkout`, `/api/stripe-webhook`, and `/api/admin/*` — submission intake and editorial console

## Local Development

1. Install dependencies and copy `.dev.vars.example` to `.dev.vars`:
   ```bash
   npm install
   cp .dev.vars.example .dev.vars
   ```
2. Initialize the local D1 database and load the 6 starter stories:
   ```bash
   npm run db:init:local
   npm run db:seed:local
   ```
3. Build the static shell and start the local Worker + Static Assets server:
   ```bash
   npm run cf:dev
   ```
4. Open `http://localhost:8787` (check `http://localhost:8787/api/health`, `/submit/`, and `/admin/`).

## Deployment (Cloudflare Workers + D1)

1. Apply the schema (fresh database) or migration (existing database) to remote D1:
   ```bash
   # Existing database upgrading to D1 publishing & admin enhancements:
   npx wrangler d1 execute class-m-submissions --remote --file=./migrations/0002_d1_publishing.sql
   npx wrangler d1 execute class-m-submissions --remote --file=./migrations/0003_admin_enhancements.sql

   # Or fresh database:
   npx wrangler d1 execute class-m-submissions --remote --file=./schema.sql

   # Optional: load the 6 starter stories into remote D1:
   npx wrangler d1 execute class-m-submissions --remote --file=./seed.sql
   ```
2. Build and deploy:
   ```bash
   npm run deploy
   ```
3. Set secrets via `npx wrangler secret put <NAME>` (or in the Cloudflare Dashboard → Worker → **Settings → Variables and Secrets**):
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET` (point Stripe webhook to `https://<your-worker-url>/api/stripe-webhook` for `checkout.session.completed`)
   - `ADMIN_SECRET` (passphrase for `/admin/`)
   - `PROMO_CODES` (optional comma-separated list of free submission / testing codes, e.g. `FOUNDING,TESTFREE`)
   - `CF_ANALYTICS_TOKEN` & `CF_ZONE_ID` (optional read-only Cloudflare API token with `Zone → Analytics: Read` and `Account → Account Analytics: Read`, plus your `class-m-lit.com` Zone ID, to power Website Traffic & D1 Usage inside `/admin/` Insights)
4. Onboard your domain for **Cloudflare Email Sending** (required for automated author emails):
   ```bash
   npx wrangler email sending enable class-m-lit.com
   npx wrangler email sending dns get class-m-lit.com
   ```
   - Configure `EMAIL_FROM` / `EMAIL_FROM_NAME` in `wrangler.jsonc` (and optional `EMAIL_REPLY_TO` once your editorial inbox is ready).
   - Note: Sending to external author addresses requires the **Cloudflare Workers Paid** plan; on the Free plan, Cloudflare only delivers to verified destination addresses in your account.
5. Lock down `/admin` and `/api/admin/*` in **Cloudflare Zero Trust → Access → Applications** with your email address (optional complement to `ADMIN_SECRET`).

## Customization Notes

- **CSS theme & colors**: Edit the CSS custom properties at the top of `src/css/styles.css`.
- **Word & character caps / rules**: Adjust `src/_data/site.json` and `wrangler.jsonc` (`MAX_WORD_COUNT`, `MAX_CHAR_COUNT`, `MIN_REJECTIONS`).
- **Starfield notice**: Edit `starfield-notice.md` in the repository root. Leave it empty (or with only comments/whitespace) to hide the notice.
- **Publications directory**: Managed directly in `/admin/` → **Publications** (seeded once from `src/_data/publications.json` into D1; supports Add, Rename, Remove, Consolidate, and public explainer notes for retired names).
