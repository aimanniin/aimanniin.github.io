# Portfolio — Aiman Ramli

A single-page portfolio of the software I've built, plus a small local editor so
the content can change without touching HTML.

```
portfolio/
├── docs/                 ← the only thing GitHub Pages publishes
│   ├── index.html        generated page — don't edit by hand
│   └── assets/
│       ├── style.css     design tokens + layout + responsive rules
│       ├── main.js       scroll reveals, lightbox, live GitHub data
│       └── shots/        screenshots (PNG + WebP, 1600px max)
├── data/
│   ├── site.json         all content: profile, links, projects, screenshots
│   └── .backups/         a copy of site.json before every save
├── tools/
│   ├── build.py          renders docs/index.html from data/site.json
│   ├── admin.py          local server: site, editor and JSON API
│   ├── admin.html/.css/.js   the editor UI
│   ├── open-editor.sh    start the editor and open it in a browser
│   ├── stop-editor.sh    stop the editor server
│   ├── install-launchers.sh  put two icons in the app grid + Desktop
│   └── icons/            launcher icons
├── serve.sh              edit + preview locally
└── publish.sh            rebuild, commit, push
```

`docs/` is the published site. `tools/` and `data/` sit outside it, so they are
never served at a public URL — only visible if someone browses the repository.

## The everyday loop

```bash
cd ~/portfolio
./serve.sh                 # site on :4500, editor on :4500/admin (opens itself)
#   … edit, drop in screenshots, Ctrl/⌘S to save …
./publish.sh "Add project X"   # rebuild, commit, push — live in ~30s
```

That is the whole workflow: edit in the browser, save, publish. Nothing else to
remember. `publish.sh` refuses to make an empty commit and tells you if nothing
changed.

## Desktop launcher

```bash
./tools/install-launchers.sh
```

Installs two entries — **Portfolio Editor** (starts the server if needed, then opens
`/admin` in your browser) and **Portfolio Editor (Stop)** — into the application grid
and onto the Desktop, marked trusted so a double-click works. Re-run the installer if
the folder ever moves, since the launcher holds an absolute path.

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
  PNG plus WebP, resized to 1600px wide, in `docs/assets/shots/`. The first image is
  the big one, the rest become thumbnails.
- Write `**bold**`, `*italic*` and `` `code` `` in descriptions and bio text.
- `Ctrl/⌘ + S` saves. Saving writes `data/site.json`, rebuilds `docs/index.html` and
  keeps a backup in `data/.backups/` (last 25).
- Deleting a project leaves its screenshots on disk; they show up under
  **Backup & JSON → Unused screenshots**, where you can delete them.

## Command line

```bash
python3 tools/build.py            # rebuild after editing site.json by hand
python3 tools/build.py --check    # render without writing, show warnings
python3 tools/admin.py --port 4501 --no-browser
./publish.sh "message"            # rebuild + commit + push
```

## Publishing

GitHub Pages serves the `docs/` folder of `main` (Settings → Pages → branch `main`,
folder `/docs`). Nothing is built on the host — the page in git is the page served.

To publish by hand instead of `./publish.sh`:

```bash
python3 tools/build.py
git add -A && git commit -m "Update" && git push
```

To host it somewhere else, upload `docs/` (and only `docs/`) to any static host.

## Notes

- The GitHub section calls `api.github.com` from the browser (60 requests/hour per
  IP, cached 10 minutes in sessionStorage) and falls back to the values in
  `data/site.json` when the API refuses.
- Images are lazy-loaded, the marquee pauses on hover, and everything respects
  `prefers-reduced-motion`.
- The editor binds to `127.0.0.1`, validates uploads (image type, 12 MB cap) and only
  writes `data/site.json`, `docs/index.html` and `docs/assets/shots/`.
- Opening `docs/index.html` straight from disk works; only the live GitHub lookup
  needs a server.
