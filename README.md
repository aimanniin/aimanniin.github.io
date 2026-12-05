# Portfolio — Aiman Ramli

A single-page portfolio of the software I've built, plus a small local editor so
the content can change without touching HTML.

```
portfolio/
├── index.html            generated page — don't edit by hand
├── data/site.json        all content: profile, links, projects, screenshots
├── data/.backups/        a copy of site.json before every save
├── assets/
│   ├── style.css         design tokens + layout + responsive rules
│   ├── main.js           scroll reveals, lightbox, live GitHub data
│   └── shots/            screenshots (PNG + WebP, 1600px max)
├── tools/
│   ├── build.py          renders index.html from data/site.json
│   ├── admin.py          local server: site, editor and JSON API
│   └── admin.html/.css/.js   the editor UI
└── serve.sh              one command to run both
```

## Use it

```bash
./serve.sh
```

- Site: <http://127.0.0.1:4500>
- Editor: <http://127.0.0.1:4500/admin>

The editor opens by itself. Both live on localhost only.

## Editing

Everything is editable in `/admin`:

| Pane | What it holds |
| --- | --- |
| Profile | Name, role, page title, meta description, hero headline and intro |
| Links & profile | Email, GitHub, LinkedIn, ORCID… with icon, contact-list and nav toggles |
| Hero stats | The four numbers under the headline |
| Section headings | The numbered headings between sections |
| About | Bio paragraphs (blank line = new paragraph) + the “Currently” panel |
| Stack | The four capability columns |
| GitHub repos | The public repository rows and the username for live data |
| Projects | Case studies and project cards, with screenshots |
| Backup & JSON | Download/import `site.json`, list and delete unused screenshots |

Tips:

- **Case study** = full-width row with a large screenshot in “Selected work”.
  **Card** = smaller entry in the grid below. The order in the list is the page order.
- Drag a PNG/JPG onto the screenshots panel (or click it). Each upload is stored as
  PNG plus WebP, resized to 1600px wide. The first image is the big one, the rest
  become thumbnails.
- Write `**bold**`, `*italic*` and `` `code` `` in descriptions and bio text.
- `Ctrl/⌘ + S` saves. Saving writes `data/site.json`, rebuilds `index.html` and keeps
  a backup in `data/.backups/` (last 25).
- Deleting a project leaves its screenshots on disk; they show up under
  **Backup & JSON → Unused screenshots**, where you can delete them.

## Command line

```bash
python3 tools/build.py            # rebuild after editing site.json by hand
python3 tools/build.py --check    # render without writing, show warnings
python3 tools/admin.py --port 4501 --no-browser
```

## Publish

The published artifact is static: `index.html` + `assets/`. Nothing to build on the
host. GitHub Pages:

```bash
git add -A && git commit -m "Content update"
git remote add origin git@github.com:aimanniin/aimanniin.github.io.git
git push -u origin main
```

Settings → Pages → deploy from branch `main`, folder `/ (root)` → site appears at
`https://aimanniin.github.io`. Any static host works the same way.

## Notes

- The GitHub section calls `api.github.com` from the browser (60 requests/hour per
  IP, cached 10 minutes in sessionStorage) and falls back to the values in
  `data/site.json` when the API refuses.
- Images are lazy-loaded, the marquee pauses on hover, and everything respects
  `prefers-reduced-motion`.
- The editor binds to `127.0.0.1`, validates uploads (image type, 12 MB cap) and only
  writes `data/site.json`, `index.html` and `assets/shots/`.
- Opening `index.html` straight from disk still works; only the live GitHub lookup
  needs a server.
