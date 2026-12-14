# landing-pages

Landing pages for Krista Cavender Strategic Branding, served at offers.kcavenderdesign.com by a Cloudflare Worker (static assets).

## Layout

- `public/direct-mail/index.html`: direct mail and printing page (offers.kcavenderdesign.com/direct-mail/)
- `public/assets/site.css`: shared styles, built from the Krista Cavender Design System
- `public/assets/img/`: shared images and logos
- `public/_redirects`: sends the bare domain to `/direct-mail/` for now

Each new landing page gets its own folder in `public/` with an `index.html` and uses the shared `assets/`.

## Cloudflare settings

The Worker project builds from `main`. `wrangler.jsonc` tells it to serve everything in `public/`.

- Build command: none
- Deploy command: `npx wrangler deploy`
- Root directory: `/`

## Before launch

- The quote form on the direct mail page has no handler yet (`action="#"`). Connect it to a form service or a small Cloudflare Worker function.
- Fill in the turnaround answer in the FAQ.
