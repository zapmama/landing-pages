# landing-pages

Landing pages for Krista Cavender Strategic Branding, served at offers.kcavenderdesign.com through Cloudflare Pages.

## Layout

- `direct-mail/index.html`: direct mail and printing page (offers.kcavenderdesign.com/direct-mail/)
- `assets/site.css`: shared styles, built from the Krista Cavender Design System
- `assets/img/`: shared images and logos
- `_redirects`: sends the bare domain to `/direct-mail/` for now

Each new landing page gets its own folder with an `index.html` and uses the shared `assets/`.

## Cloudflare Pages settings

- Production branch: `main`
- Build command: none
- Build output directory: `/`

## Before launch

- The quote form on the direct mail page has no handler yet (`action="#"`). Connect it to a form service or a Cloudflare Pages Function.
- Fill in the turnaround answer in the FAQ.
