# Portfolio — Aiman Ramli

A single-page portfolio showing the software I've built: the JIEDT journal
platform, Resume Forge, the N+ Lab Trainer, StudyMate and qwen-webchat.

Plain HTML, CSS and one small JS file. No build step, no framework, no tracker.

```
portfolio/
├── index.html          all content (projects, copy, links)
├── assets/
│   ├── style.css       design tokens + layout + responsive rules
│   ├── main.js         scroll reveals, lightbox, live GitHub data
│   └── shots/          screenshots captured from the running apps
└── README.md
```

## Run it locally

```bash
cd ~/portfolio
python3 -m http.server 4500
# open http://127.0.0.1:4500
```

Opening `index.html` directly with `file://` also works, except the live GitHub
lookup (browsers block cross-origin fetch from `file://`); the page then keeps
the saved snapshot and says so.

## Edit

- **Copy and projects** live in `index.html`. Each project is one `<article>`.
- **Colours and type** are CSS custom properties at the top of `assets/style.css`.
- **Screenshots**: replace files in `assets/shots/` (PNG + WebP, 1512×950).
  The WebP is what visitors download; the PNG is the fallback and what the
  lightbox opens.

## Publish

Any static host works, because there is nothing to build.

GitHub Pages:

```bash
cd ~/portfolio
git init -b main
git add .
git commit -m "Portfolio: selected work"
git remote add origin git@github.com:aimanniin/aimanniin.github.io.git
git push -u origin main
```

Then in the repository: Settings → Pages → Source: `Deploy from a branch`,
branch `main`, folder `/ (root)`. The site appears at
`https://aimanniin.github.io`.

Cloudflare Pages / Netlify: point at the repo, build command empty, output
directory `/`.

## Notes

- The GitHub section reads `api.github.com` in the browser and updates stars,
  languages and push dates. Unauthenticated requests are rate-limited to 60 per
  hour per IP; on failure it falls back to the snapshot already in the HTML.
- Images are lazy-loaded, the marquee pauses on hover, and everything respects
  `prefers-reduced-motion`.
