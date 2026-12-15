# CLASS-M

A retro 3D literary starfield for the red dwarfs — stories rejected everywhere else.

Built with **Eleventy 3** + vanilla JS/CSS + **Cloudflare Workers & Static Assets**, **Cloudflare D1**, **Stripe Checkout**, **GitHub API**, and **Resend** (optional).

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:8080` to explore the 3D starfield, constellations, story overlays, `/about/`, `/submit/`, and `/admin/`.

### Testing Submissions & `/admin/` Locally (Cloudflare Workers Dev)

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your Stripe test keys, GitHub token, and optional Resend API key.
2. Initialize a local D1 database and start the Worker + Static Assets dev server:
   ```bash
   npx wrangler d1 execute class-m-submissions --local --file=./schema.sql
   npm run cf:dev
   ```
3. Open `http://localhost:8787` (and check `http://localhost:8787/api/health`).

## Deployment (Cloudflare Workers + Static Assets)

1. Create the D1 database and apply `schema.sql`:
   ```bash
   npx wrangler d1 create class-m-submissions
   # Paste the returned database_id into wrangler.jsonc
   npx wrangler d1 execute class-m-submissions --remote --file=./schema.sql
   ```
2. Build and deploy to your `*.workers.dev` dev domain (or connect GitHub via **Workers Builds** with build command `npm run build` and deploy command `npx wrangler deploy`):
   ```bash
   npm run deploy
   ```
3. Set secrets via `npx wrangler secret put <NAME>` (or in the Cloudflare Dashboard → Worker → **Settings → Variables and Secrets**):
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET` (point Stripe webhook to `https://<your-worker-url>/api/stripe-webhook` for `checkout.session.completed`)
   - `GITHUB_TOKEN` (fine-grained PAT with **Contents: Read & Write** on `benjaminjamesrowley/class-m`)
   - `PROMO_CODES` (optional comma-separated list of free submission / testing codes, e.g. `FOUNDING,TESTFREE`)
   - `RESEND_API_KEY` & `EMAIL_FROM` (optional — add once you have a custom domain verified in Resend)
4. Lock down `/admin` and `/api/admin/*` in **Cloudflare Zero Trust → Access → Applications** with your email address.

## Customization Notes

- **CSS theme & colors**: Edit the CSS custom properties at the top of `src/css/styles.css`.
- **Word cap / rules**: Adjust `src/_data/site.json` and `wrangler.jsonc` (`MAX_WORD_COUNT`, `MIN_REJECTIONS`).
- **Publications directory**: Edit `src/_data/publications.json` directly, or approve custom submitter entries from `/admin/`.
