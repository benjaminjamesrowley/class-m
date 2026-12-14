# CLASS-M

A retro 3D literary starfield for the red dwarfs — stories rejected everywhere else.

Built with **Eleventy 3** + vanilla JS/CSS + **Cloudflare Pages Functions**, **Cloudflare D1**, **Stripe Checkout**, **GitHub API**, and **Resend**.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:8080` to explore the 3D starfield, constellations, story overlays, `/about/`, `/submit/`, and `/admin/`.

### Testing Submissions & `/admin/` Locally (Cloudflare Pages Dev)

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your Stripe test keys, GitHub token, and Resend API key.
2. Build the Eleventy site and initialize a local D1 database:
   ```bash
   npm run build
   npx wrangler d1 execute class-m-submissions --local --file=./schema.sql
   npm run cf:dev
   ```

## Production Deployment (Cloudflare Pages)

1. Push this repo to GitHub and connect it to **Cloudflare Pages**:
   - **Build command**: `npm run build`
   - **Build output directory**: `_site`
2. Create the D1 database and apply `schema.sql`:
   ```bash
   npx wrangler d1 create class-m-submissions
   # Paste the returned database_id into wrangler.jsonc
   npx wrangler d1 execute class-m-submissions --remote --file=./schema.sql
   ```
3. Add environment secrets in Cloudflare Pages (**Settings → Variables and Secrets**):
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET` (point Stripe webhook to `https://<your-domain>/api/stripe-webhook` for `checkout.session.completed`)
   - `GITHUB_TOKEN` (fine-grained PAT with **Contents: Read & Write** on this repo)
   - `GITHUB_REPO` (e.g. `username/class-m`)
   - `RESEND_API_KEY`
   - `EMAIL_FROM` (e.g. `Class-M <hello@yourdomain.com>`)
   - `SITE_URL` (e.g. `https://yourdomain.com`)
   - `PROMO_CODES` (optional comma-separated list of free submission / testing codes, e.g. `FOUNDING,TESTFREE`)
4. Lock down `/admin` and `/api/admin/*` in **Cloudflare Zero Trust → Access → Applications** with your email address.

## Customization Notes

- **CSS theme & colors**: Edit the CSS custom properties at the top of `src/css/styles.css`.
- **Word cap / rules**: Adjust `src/_data/site.json` and `wrangler.jsonc` (`MAX_WORD_COUNT`, `MIN_REJECTIONS`).
- **Publications directory**: Edit `src/_data/publications.json` directly, or approve custom submitter entries from `/admin/`.
