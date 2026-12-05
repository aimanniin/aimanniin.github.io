#!/usr/bin/env python3
"""Render index.html from data/site.json.

The site is static: this script is the template. Edit content in data/site.json
(best through the admin UI: ./serve.sh then open /admin), then run this.

    python3 tools/build.py            # rebuild index.html
    python3 tools/build.py --check    # report what would change, write nothing
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import tempfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "site.json"
SITE = ROOT / "docs"          # the published folder: Pages serves this and nothing else
OUT = SITE / "index.html"

DOTS = {"wine", "gold", "cyan", "violet"}
LAYOUTS = {"case", "card"}

# ────────────────────────────── helpers ──────────────────────────────


def esc(value) -> str:
    """Escape for HTML text/attribute context."""
    return html.escape("" if value is None else str(value), quote=True)


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", str(value).lower()).strip("-")
    return slug or "project"


def inline(value) -> str:
    """Escape, then allow `code`, **bold** and *italic*."""
    text = esc(value)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![\w*])\*([^*\n]+)\*(?![\w*])", r"<em>\1</em>", text)
    return text


def para(value) -> str:
    """One paragraph per blank-line-separated block, inline markup allowed."""
    blocks = [b.strip() for b in str(value or "").split("\n\n") if b.strip()]
    return "\n".join(f"        <p>{inline(b)}</p>" for b in blocks)


KEYWORDS = {
    "python": ["def", "class", "return", "import", "from", "for", "in", "if", "else",
               "elif", "while", "with", "as", "None", "True", "False", "yield", "try",
               "except", "raise", "lambda", "async", "await"],
    "js": ["const", "let", "var", "function", "return", "if", "else", "for", "of", "in",
           "class", "new", "await", "async", "import", "export", "from", "null", "true",
           "false"],
}
COMMENT = {"python": "#", "js": "//", "bash": "#"}


def highlight(source: str, language: str = "python") -> str:
    """Tiny tokeniser: comments, strings, keywords, calls. Everything is escaped."""
    lang = (language or "python").lower()
    lang = "js" if lang in {"javascript", "ts", "typescript"} else lang
    keywords = KEYWORDS.get(lang, KEYWORDS["python"])
    comment = COMMENT.get(lang, "#")

    token_re = re.compile(
        rf"(?P<comment>{re.escape(comment)}[^\n]*)"
        r"|(?P<string>\"\"\"[\s\S]*?\"\"\"|\"([^\"\\\n]|\\.)*\"|'([^'\\\n]|\\.)*')"
        r"|(?P<call>\b[A-Za-z_][\w.]*\()"
        r"|(?P<word>\b[A-Za-z_]\w*\b)"
    )

    out = []
    pos = 0
    for match in token_re.finditer(source):
        out.append(esc(source[pos:match.start()]))
        kind = match.lastgroup
        text = match.group(0)
        if kind == "comment":
            out.append(f'<span class="c-com">{esc(text)}</span>')
        elif kind == "string":
            out.append(f'<span class="c-str">{esc(text)}</span>')
        elif kind == "call":
            name = text[:-1]
            out.append(f'<span class="c-fn">{esc(name)}</span>{esc("(")}')
        elif kind == "word" and text in keywords:
            out.append(f'<span class="c-key">{esc(text)}</span>')
        else:
            out.append(esc(text))
        pos = match.end()
    out.append(esc(source[pos:]))
    return "".join(out)


def image_block(img: dict, *, sizes: str = "", lazy: bool = True, root: Path | None = None,
                warnings: list | None = None, class_name: str = "", extra: str = "") -> str:
    """<picture> with webp source and png fallback."""
    src = str(img.get("src") or "").strip()
    webp = str(img.get("webp") or "").strip()
    alt = img.get("alt") or ""
    warnings = warnings if warnings is not None else []
    root = root or SITE

    if src and not (root / src).exists():
        warnings.append(f"image missing on disk: {src}")
    if webp and not (root / webp).exists():
        warnings.append(f"webp missing on disk: {webp} — falling back to PNG")
        webp = ""

    width = img.get("width") or 1512
    height = img.get("height") or 950
    source = f'<source srcset="{esc(webp)}" type="image/webp">' if webp else ""
    loading = ' loading="lazy"' if lazy and not sizes else ""
    cls = f' class="{class_name}"' if class_name else ""
    return (
        f"<picture>{source}"
        f'<img src="{esc(src)}" width="{esc(width)}" height="{esc(height)}" '
        f'alt="{esc(alt)}"{cls}{loading}{extra}>'
        f"</picture>"
    )


# ────────────────────────────── normalise ──────────────────────────────


def normalise(data: dict, warnings: list) -> dict:
    """Fill defaults, drop invalid projects, keep the build going."""
    profile = data.setdefault("profile", {})
    profile.setdefault("name", "Your Name")
    profile.setdefault("initial", (profile["name"][:1] or "A").upper())
    profile.setdefault("role", "Software developer")
    profile.setdefault("title", profile["name"])
    profile.setdefault("description", "")
    profile.setdefault("ogDescription", profile.get("description", ""))
    profile.setdefault("eyebrow", "")
    profile.setdefault("heading", "")
    profile.setdefault("headingAccent", "")
    profile.setdefault("lede", "")
    profile.setdefault("email", "")
    profile.setdefault("footerNote", "")
    profile.setdefault("knowsAbout", [])

    data.setdefault("links", [])
    data.setdefault("heroStats", [])
    data.setdefault("capabilities", [])
    data.setdefault("sections", {})
    data.setdefault("about", {"paragraphs": [], "currently": []})
    data.setdefault("github", {"user": "", "repos": []})

    projects = []
    seen_ids = set()
    for raw in data.get("projects", []):
        if not isinstance(raw, dict):
            continue
        name = str(raw.get("name") or "").strip()
        if not name:
            warnings.append("dropped a project with no name")
            continue
        pid = str(raw.get("id") or "").strip() or slugify(name)
        base, n = pid, 2
        while pid in seen_ids:
            pid = f"{base}-{n}"
            n += 1
        seen_ids.add(pid)

        layout = str(raw.get("layout") or "card").lower()
        if layout not in LAYOUTS:
            warnings.append(f"{name}: unknown layout '{layout}', using card")
            layout = "card"
        dot = str(raw.get("dot") or "wine").lower()
        if dot not in DOTS:
            dot = "wine"

        images = [i for i in raw.get("images", []) if isinstance(i, dict) and i.get("src")]
        projects.append({
            **raw,
            "id": pid,
            "name": name,
            "layout": layout,
            "dot": dot,
            "tagline": str(raw.get("tagline") or ""),
            "kicker": str(raw.get("kicker") or ""),
            "sub": str(raw.get("sub") or ""),
            "description": str(raw.get("description") or ""),
            "bullets": [str(b) for b in raw.get("bullets", []) if str(b).strip()],
            "stats": [s for s in raw.get("stats", []) if isinstance(s, dict) and (s.get("value") or s.get("label"))],
            "chips": [str(c) for c in raw.get("chips", []) if str(c).strip()],
            "note": str(raw.get("note") or ""),
            "links": [l for l in raw.get("links", []) if isinstance(l, dict) and l.get("url")],
            "images": images,
        })
    data["projects"] = projects
    return data


# ────────────────────────────── fragments ──────────────────────────────


def icon(name: str) -> str:
    if name == "github":
        return ('<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="currentColor">'
                '<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 '
                '0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 '
                '1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 '
                '0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 '
                '1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 '
                '3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 '
                '8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>')
    if name == "mail":
        return ('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" '
                'stroke="currentColor" stroke-width="1.4"><rect x="1.6" y="3.2" width="12.8" '
                'height="9.6" rx="1.6"/><path d="m2.4 4.6 5.6 4.2 5.6-4.2"/></svg>')
    return ('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" '
            'stroke="currentColor" stroke-width="1.6"><path d="M4 12 12 4M6 4h6v6"/></svg>')


def arrow() -> str:
    return ('<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" '
            'stroke="currentColor" stroke-width="1.6"><path d="M4 12 12 4M6 4h6v6"/></svg>')


def hero(data: dict) -> str:
    p = data["profile"]
    nav_link = next((l for l in data["links"] if l.get("showInNav") or l.get("icon") == "github"), None)

    index_items = []
    for i, project in enumerate(data["projects"], start=1):
        href = f'#{project["id"]}' if project["layout"] == "case" else "#more"
        tagline = project["tagline"] or project["kicker"]
        index_items.append(
            '            <li><a href="{href}"><span class="idx">{n:02d}</span>'
            '<span class="nm">{name}</span>{tg}</a></li>'.format(
                href=esc(href), n=i, name=esc(project["name"]),
                tg=f'<span class="tg">{esc(tagline)}</span>' if tagline else "",
            )
        )

    stats = "".join(
        f'\n        <div><dt>{esc(s.get("label"))}</dt><dd>{esc(s.get("value"))}</dd></div>'
        for s in data["heroStats"]
    )

    primary = p.get("primaryAction") or {}
    secondary = p.get("secondaryAction") or {}
    primary_html = (
        f'<a class="btn btn-primary" href="{esc(primary.get("href"))}">{esc(primary.get("label"))}'
        '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
        'stroke-width="1.6"><path d="M3 8h9M8 3.5 12.5 8 8 12.5"/></svg></a>' if primary.get("label") else ""
    )
    secondary_html = (
        f'<a class="btn btn-ghost" href="{esc(secondary.get("href"))}">{esc(secondary.get("label"))}</a>'
        if secondary.get("label") else ""
    )

    index_block = ""
    if index_items:
        index_block = (
            '        <nav class="hero-index reveal" aria-label="Project index">\n'
            '          <p class="index-label">Index</p>\n'
            "          <ol>\n" + "\n".join(index_items) + "\n          </ol>\n"
            "        </nav>\n"
        )

    return f'''  <section class="hero">
    <div class="wrap">
      <div class="hero-grid">
        <div class="hero-copy">
          <p class="eyebrow reveal">{esc(p.get("eyebrow"))}</p>
          <h1 class="reveal">{esc(p.get("heading"))}<br><em>{esc(p.get("headingAccent"))}</em></h1>
          <p class="lede reveal">
            {esc(p.get("lede"))}
          </p>
          <div class="hero-actions reveal">
            {primary_html.strip()}
            {secondary_html.strip()}
          </div>
        </div>

{index_block.rstrip()}
      </div>

      <dl class="readout reveal">{stats}
      </dl>
    </div>
'''


def marquee(data: dict, warnings: list) -> str:
    picks = []
    for project in data["projects"]:
        for img in project["images"][:1]:
            picks.append((project, img))
    picks = picks[:6]
    if not picks:
        return ""

    def figure(project, img, hidden=False):
        label = img.get("thumbLabel") or f'{project["name"]} — screenshot'
        attrs = ' aria-hidden="true"' if hidden else ""
        lazy = "" if hidden else ' loading="lazy"'
        return (
            f'        <figure class="shot"{attrs} data-full="{esc(img.get("src"))}">\n'
            f'          {image_block(img, root=SITE, warnings=warnings, lazy=False)}' 
            f'\n          <figcaption><span>{esc(label)}</span></figcaption>\n'
            f"        </figure>"
        )

    first = "\n".join(figure(p, i) for p, i in picks)
    second = "\n".join(figure(p, i, hidden=True) for p, i in picks)

    return f'''
    <div class="marquee" aria-label="Screenshots of the applications">
      <div class="marquee-track">
{first}
        <!-- duplicate set for a seamless loop -->
{second}
      </div>
    </div>
'''


def project_links(project: dict, css: str) -> str:
    links = [l for l in project["links"] if str(l.get("url", "")).strip()]
    if not links:
        return ""
    items = []
    for i, link in enumerate(links):
        cls = "btn btn-primary btn-sm" if i == 0 else "btn btn-ghost btn-sm"
        external = ' target="_blank" rel="noopener"' if str(link["url"]).startswith("http") else ""
        items.append(f'<a class="{cls}" href="{esc(link["url"])}"{external}>{esc(link.get("label") or "Open")}{arrow()}</a>')
    return f'\n          <div class="{css}">' + "".join(items) + "</div>"


def case_project(project: dict, flip: bool, warnings: list) -> str:
    images = project["images"]
    media_open = '<div class="case-media">'
    media = ""
    if images:
        main = images[0]
        media += (
            f'\n          <button class="frame" data-full="{esc(main.get("src"))}" '
            f'aria-label="Open {esc(project["name"])} screenshot full size">\n'
            f"            {image_block(main, warnings=warnings)}\n"
            "          </button>"
        )
        if main.get("caption"):
            media += f'\n          <p class="caption">{esc(main["caption"])}</p>'
        if len(images) > 1:
            thumbs = "".join(
                f'\n            <button class="thumb" data-full="{esc(i.get("src"))}" '
                f'aria-label="Open screenshot {n} of {esc(project["name"])}">'
                f'{image_block(i, warnings=warnings, lazy=True)}</button>'
                for n, i in enumerate(images[1:], start=2)
            )
            media += f'\n          <div class="thumbs">{thumbs}\n          </div>'

    bullets = ""
    if project["bullets"]:
        bullets = '\n          <ul class="ticks">\n' + "".join(
            f"            <li>{inline(b)}</li>\n" for b in project["bullets"]
        ) + "          </ul>"

    stats = ""
    if project["stats"]:
        stats = '\n          <ul class="stats">\n' + "".join(
            f'            <li><b>{esc(s.get("value"))}</b><span>{esc(s.get("label"))}</span></li>\n'
            for s in project["stats"]
        ) + "          </ul>"

    chips = ""
    if project["chips"]:
        chips = '\n          <ul class="chips">' + "".join(
            f"<li>{esc(c)}</li>" for c in project["chips"]
        ) + "</ul>"

    note = ""
    if project["note"]:
        note = (
            '\n          <p class="case-note">\n'
            '            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" '
            'stroke="currentColor" stroke-width="1.4"><rect x="3" y="7" width="10" height="7" rx="1.6"/>'
            '<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>\n'
            f"            {esc(project['note'])}\n"
            "          </p>"
        )

    body_desc = f'\n          <p>{inline(project["description"])}</p>' if project["description"] else ""
    sub = f'\n          <p class="case-sub">{inline(project["sub"])}</p>' if project["sub"] else ""

    return f'''
      <article class="case{(' flip' if flip else '')} reveal" id="{esc(project["id"])}">
        {media_open}{media}
        </div>
        <div class="case-body">
          <p class="case-kicker"><span class="dot {esc(project["dot"])}"></span>{esc(project["kicker"])}</p>
          <h3>{esc(project["name"])}</h3>{sub}{body_desc}{bullets}{stats}{chips}{project_links(project, "case-links")}{note}
        </div>
      </article>'''


def card_project(project: dict, warnings: list) -> str:
    head = ""
    if project["images"]:
        main = project["images"][0]
        head = (
            f'\n          <div class="card-shot" data-full="{esc(main.get("src"))}">\n'
            f"            {image_block(main, warnings=warnings)}\n"
            "          </div>"
        )
    elif project.get("code", {}).get("source"):
        code = project["code"]
        head = (
            '\n          <div class="card-abstract" aria-hidden="true">\n'
            f"            <pre><code>{highlight(code.get('source', ''), code.get('language', 'python'))}</code></pre>\n"
            "          </div>"
        )

    chips = ""
    if project["chips"]:
        chips = '\n            <ul class="chips">' + "".join(
            f"<li>{esc(c)}</li>" for c in project["chips"]
        ) + "</ul>"

    return f'''
        <article class="card project reveal" id="{esc(project["id"])}">{head}
          <div class="card-body">
            <p class="case-kicker"><span class="dot {esc(project["dot"])}"></span>{esc(project["kicker"])}</p>
            <h3>{esc(project["name"])}</h3>
            <p>{inline(project["description"])}</p>{project_links(project, "card-links")}{chips}
          </div>
        </article>'''


def section_head(key: str, data: dict, extra: str = "") -> str:
    s = data["sections"].get(key, {})
    lede = f'\n        <p class="section-lede">{inline(s.get("lede"))}</p>' if s.get("lede") else ""
    return f'''      <header class="section-head">
        <p class="eyebrow">{esc(s.get("eyebrow"))}</p>
        <h2>{esc(s.get("heading"))}</h2>{lede}
      </header>{extra}'''


def work_section(data: dict, warnings: list) -> str:
    cases = [p for p in data["projects"] if p["layout"] == "case"]
    if not cases:
        return ""
    body = "".join(
        case_project(p, flip=(i % 2 == 1), warnings=warnings) for i, p in enumerate(cases)
    )
    return f'''
  <section id="work" class="section">
    <div class="wrap">
{section_head("work", data)}
{body}
    </div>
  </section>
'''


def more_section(data: dict, warnings: list) -> str:
    cards = [p for p in data["projects"] if p["layout"] == "card"]
    if not cards:
        return ""
    body = "".join(card_project(p, warnings) for p in cards)
    return f'''
  <section id="more" class="section section-quiet">
    <div class="wrap">
{section_head("more", data)}

      <div class="more-grid">{body}
      </div>
    </div>
  </section>
'''


def stack_section(data: dict) -> str:
    cols = data["capabilities"]
    if not cols:
        return ""
    body = "".join(
        '        <div class="stack-col reveal">\n'
        f'          <p class="stack-label">{esc(c.get("label"))}</p>\n'
        "          <ul>\n" + "".join(f"            <li>{esc(i)}</li>" for i in c.get("items", [])) + "\n          </ul>\n"
        "        </div>\n"
        for c in cols
    )
    return f'''
  <section id="stack" class="section">
    <div class="wrap">
{section_head("stack", data)}
      <div class="stack-grid">
{body}      </div>
    </div>
  </section>
'''


def github_section(data: dict) -> str:
    gh = data["github"]
    repos = gh.get("repos", [])
    if not gh.get("user") or not repos:
        return ""
    s = data["sections"].get("github", {})
    lede = f'\n          <p class="section-lede">{inline(s.get("lede"))}</p>' if s.get("lede") else ""
    repo_icon = (
        '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor">'
        '<path d="M2 2.5A1.5 1.5 0 0 1 3.5 1h6.7c.4 0 .78.16 1.06.44l2.3 2.3c.28.28.44.66.44 1.06v8.7A1.5 1.5 0 0 1 '
        '12.5 15h-9A1.5 1.5 0 0 1 2 13.5v-11Z" opacity=".25"/>'
        '<path d="M4.5 4.5h4M4.5 7h6M4.5 9.5h6M4.5 12h3.5" stroke="currentColor" stroke-width="1.1" fill="none"/></svg>'
    )
    rows = "".join(
        f'\n        <li class="repo">\n'
        f'          <div class="repo-name">{repo_icon} {esc(r.get("name"))}</div>\n'
        f'          <p class="repo-desc">{esc(r.get("description"))}</p>\n'
        f'          <span class="repo-meta">{esc(r.get("meta"))}</span>\n'
        f'        </li>'
        for r in repos
    )
    return f'''
  <section id="github" class="section section-quiet">
    <div class="wrap">
      <div class="github-head">
        <div>
          <p class="eyebrow">{esc(s.get("eyebrow"))}</p>
          <h2>{esc(s.get("heading"))}</h2>{lede}
        </div>
        <a class="btn btn-ghost" href="https://github.com/{esc(gh["user"])}" target="_blank" rel="noopener">
          {esc(s.get("buttonLabel") or "@" + gh["user"])}
          {arrow()}
        </a>
      </div>

      <ul class="repo-list" id="repo-list" data-user="{esc(gh["user"])}">{rows}
      </ul>
      <p class="github-note" id="github-note">{esc(s.get("note"))}</p>
    </div>
  </section>
'''


def about_section(data: dict) -> str:
    s = data["sections"].get("about", {})
    about = data["about"]
    paragraphs = "".join(f"        <p>{inline(p)}</p>\n" for p in about.get("paragraphs", []) if str(p).strip())

    contact = [l for l in data["links"] if l.get("showInContact") or l.get("showInAbout")]
    contact_html = ""
    if contact:
        rows = "".join(
            '          <li>\n'
            f'            <span class="contact-label">{esc(l.get("label"))}</span>\n'
            f'            <a href="{esc(l.get("href"))}"'
            + (' target="_blank" rel="noopener"' if str(l.get("href", "")).startswith("http") else "")
            + f'>{esc(l.get("value") or l.get("href"))}</a>\n'
            "          </li>\n"
            for l in contact
        )
        contact_html = f'        <ul class="contact">\n{rows}        </ul>\n'

    current = "".join(
        f'          <li><span>{esc(c.get("label"))}</span> {inline(c.get("text"))}</li>\n'
        for c in about.get("currently", [])
    )
    aside = ""
    if current:
        aside = (
            '      <aside class="now reveal">\n'
            f'        <p class="stack-label">{esc(about.get("currentlyLabel") or "Currently")}</p>\n'
            '        <ul class="now-list">\n'
            f"{current}"
            "        </ul>\n"
            "      </aside>\n"
        )

    return f'''
  <section id="about" class="section">
    <div class="wrap about-grid">
      <div class="about-copy">
        <p class="eyebrow">{esc(s.get("eyebrow"))}</p>
        <h2>{esc(s.get("heading"))}</h2>
{paragraphs}{contact_html}      </div>
{aside}    </div>
  </section>
'''


# ────────────────────────────── document ──────────────────────────────


def render(data: dict, warnings: list) -> str:
    p = data["profile"]
    nav_link = next((l for l in data["links"] if l.get("showInNav") or l.get("icon") == "github"), None)
    same_as = [l["href"] for l in data["links"] if str(l.get("href", "")).startswith("http")]

    ld = {
        "@context": "https://schema.org",
        "@type": "Person",
        "name": p["name"],
        "jobTitle": p["role"],
        "email": f'mailto:{p["email"]}' if p["email"] else "",
        "sameAs": same_as,
        "knowsAbout": p.get("knowsAbout", []),
    }
    ld = {k: v for k, v in ld.items() if v not in ("", [], None)}

    nav_items = [
        ("work", "Work"), ("more", "Projects"), ("stack", "Stack"),
        ("github", "GitHub"), ("about", "About"),
    ]
    present = {"work": bool([x for x in data["projects"] if x["layout"] == "case"]),
               "more": bool([x for x in data["projects"] if x["layout"] == "card"]),
               "stack": bool(data["capabilities"]),
               "github": bool(data["github"].get("user") and data["github"].get("repos")),
               "about": True}
    nav = "\n".join(
        f'      <a href="#{key}">{label}</a>' for key, label in nav_items if present[key]
    )
    nav_button = (
        f'<a class="btn btn-ghost btn-sm" href="{esc(nav_link.get("href"))}" target="_blank" rel="noopener">\n'
        f'      {icon(nav_link.get("icon", "link"))}\n'
        f'      <span>{esc(str(nav_link.get("value") or nav_link.get("label")).split("/")[-1].lower())}</span>\n'
        "    </a>"
        if nav_link else ""
    )

    body = "".join([
        hero(data),
        marquee(data, warnings),
        "  </section>\n",
        work_section(data, warnings),
        more_section(data, warnings),
        stack_section(data),
        github_section(data),
        about_section(data),
    ])

    return f'''<!DOCTYPE html>
<html lang="en" class="no-js">
<head>
<meta charset="utf-8">
<script>document.documentElement.className='js';</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(p["title"])}</title>
<meta name="description" content="{esc(p["description"])}">
<meta name="theme-color" content="#0b0a09">
<meta property="og:title" content="{esc(p["title"])}">
<meta property="og:description" content="{esc(p["ogDescription"])}">
<meta property="og:type" content="website">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230b0a09'/%3E%3Ctext x='32' y='45' font-family='Georgia,serif' font-size='36' fill='%23f3ede3' text-anchor='middle'%3E{esc(p["initial"])}%3C/text%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/style.css">
<script type="application/ld+json">
{json.dumps(ld, indent=2, ensure_ascii=False)}
</script>
</head>
<body>
<a class="skip" href="#work">Skip to work</a>

<header class="nav" id="nav">
  <div class="nav-inner">
    <a class="brand" href="#top" aria-label="{esc(p["name"])}, home">
      <span class="brand-mark">{esc(p["initial"])}</span>
      <span class="brand-text">{esc(p["name"])}</span>
    </a>
    <nav class="nav-links" aria-label="Sections">
{nav}
    </nav>
    {nav_button}
  </div>
</header>

<main id="top">
{body}</main>

<footer class="footer">
  <div class="wrap footer-inner">
    <p>© {datetime.now().year} {esc(p["name"])}</p>
    <p class="footer-mid">{esc(p["footerNote"])}</p>
    <p><a href="#top">Back to top ↑</a></p>
  </div>
</footer>

<!-- lightbox -->
<div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot" hidden>
  <button class="lightbox-close" id="lightbox-close" aria-label="Close">✕</button>
  <img id="lightbox-img" alt="">
</div>

<script src="assets/main.js" defer></script>
</body>
</html>
'''


# ────────────────────────────── entry points ──────────────────────────────


def load() -> dict:
    with DATA.open(encoding="utf-8") as fh:
        return json.load(fh)


def build(write: bool = True) -> tuple[str, list[str]]:
    warnings: list[str] = []
    data = normalise(load(), warnings)
    out = render(data, warnings)
    if write:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=str(OUT.parent), prefix=".index-", suffix=".html")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(out)
        os.replace(tmp, OUT)
        os.chmod(OUT, 0o644)
    return out, warnings


def main() -> int:
    parser = argparse.ArgumentParser(description="Build index.html from data/site.json")
    parser.add_argument("--check", action="store_true", help="render without writing")
    args = parser.parse_args()

    try:
        out, warnings = build(write=not args.check)
    except json.JSONDecodeError as exc:
        print(f"data/site.json is not valid JSON: {exc}", file=sys.stderr)
        return 1

    for w in warnings:
        print(f"warning: {w}", file=sys.stderr)
    print(("rendered" if args.check else "wrote") + f" {OUT.relative_to(ROOT)} "
          f"({len(out):,} bytes, {out.count('<article')} projects)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
