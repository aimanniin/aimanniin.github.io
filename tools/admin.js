/* Portfolio editor — talks to tools/admin.py.
   State lives in one object (the same shape as data/site.json); structural edits
   re-render, typing does not. Save posts the whole document and the server
   rebuilds index.html. */

(() => {
  'use strict';

  let state = null;
  const ui = { section: 'profile', project: null, warnings: [], pending: null, unused: [] };
  let dirty = false;

  const $ = (sel, root = document) => root.querySelector(sel);
  const pane = $('#pane');
  const side = $('#side');
  const toastEl = $('#toast');
  const filePicker = $('#file-picker');

  /* ── tiny helpers ─────────────────────────────────────────────── */
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const getp = (obj, path) => path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), obj);

  function setp(obj, path, value) {
    const keys = path.split('.');
    let node = obj;
    for (let i = 0; i < keys.length - 1; i += 1) {
      const k = keys[i];
      if (node[k] == null) node[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      node = node[k];
    }
    node[keys[keys.length - 1]] = value;
  }

  const slug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';

  function toast(message, kind = 'ok') {
    toastEl.textContent = message;
    toastEl.className = `toast ${kind}`;
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.hidden = true; }, kind === 'error' ? 6500 : 3200);
  }

  function setStatus(text, kind = '') {
    const el = $('#status');
    el.textContent = text;
    el.className = `status ${kind}`;
    $('#save').disabled = !dirty;
    document.title = `${dirty ? '● ' : ''}Portfolio editor`;
  }

  function markDirty() {
    dirty = true;
    setStatus('unsaved changes', 'dirty');
  }

  /* ── form fragments ───────────────────────────────────────────── */
  function field(label, path, value, opts = {}) {
    const { hint = '', type = 'text', placeholder = '', readOnly = false, mono = false, parse = '' } = opts;
    return `<div class="field">
      <label for="f-${esc(path)}">${esc(label)}</label>
      <input id="f-${esc(path)}" type="${esc(type)}" data-path="${esc(path)}"${
        parse ? ` data-type="${esc(parse)}"` : ''} value="${esc(value ?? '')}"
        placeholder="${esc(placeholder)}" ${readOnly ? 'readonly' : ''} ${mono ? 'class="mono"' : ''}>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>`;
  }

  function area(label, path, value, opts = {}) {
    const { hint = '', rows = 4, mono = false, type = '' } = opts;
    return `<div class="field">
      <label for="f-${esc(path)}">${esc(label)}</label>
      <textarea id="f-${esc(path)}" rows="${rows}" data-path="${esc(path)}" ${type ? `data-type="${type}"` : ''}
        class="${mono ? 'mono' : ''}">${esc(value ?? '')}</textarea>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>`;
  }

  function select(label, path, value, options, opts = {}) {
    const { hint = '' } = opts;
    const items = options.map(([val, text]) => (
      `<option value="${esc(val)}" ${String(value) === String(val) ? 'selected' : ''}>${esc(text)}</option>`
    )).join('');
    return `<div class="field">
      <label for="f-${esc(path)}">${esc(label)}</label>
      <select id="f-${esc(path)}" data-path="${esc(path)}">${items}</select>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>`;
  }

  function check(label, path, value) {
    return `<div class="field"><label class="check">
      <input type="checkbox" data-path="${esc(path)}" ${value ? 'checked' : ''}>
      <span>${esc(label)}</span>
    </label></div>`;
  }

  const btn = (label, act, i = '', cls = 'small', title = '') => (
    `<button type="button" class="btn ${cls}" data-act="${esc(act)}" ${i === '' ? '' : `data-i="${i}"`} ${title ? `title="${esc(title)}"` : ''}>${label}</button>`
  );

  const updown = (list, i) => (
    `<div class="row-actions" data-list="${esc(list)}">${
      btn('↑', 'row-up', i, 'icon', 'Move up')}${btn('↓', 'row-down', i, 'icon', 'Move down')
    }${btn('remove', 'row-del', i, 'small danger')}</div>`
  );

  /* ── sections ─────────────────────────────────────────────────── */
  const SECTIONS = [
    { group: 'Content', id: 'profile', label: 'Profile' },
    { group: 'Content', id: 'links', label: 'Links & profile' },
    { group: 'Content', id: 'stats', label: 'Hero stats' },
    { group: 'Content', id: 'headings', label: 'Section headings' },
    { group: 'Content', id: 'about', label: 'About' },
    { group: 'Content', id: 'stack', label: 'Stack' },
    { group: 'Content', id: 'github', label: 'GitHub repos' },
    { group: 'Work', id: 'projects', label: 'Projects' },
    { group: 'Data', id: 'data', label: 'Backup & JSON' },
  ];

  function renderSide() {
    let html = '';
    let group = '';
    for (const s of SECTIONS) {
      if (s.group !== group) {
        group = s.group;
        html += `<p class="side-label">${esc(group)}</p>`;
      }
      const count = s.id === 'projects' ? state.projects.length : '';
      html += `<button type="button" data-section="${s.id}" class="${ui.section === s.id ? 'active' : ''}">
        ${esc(s.label)}${count !== '' ? `<span class="n">${count}</span>` : ''}
      </button>`;
    }
    side.innerHTML = html;
    const current = SECTIONS.find((s) => s.id === ui.section);
    $('#crumb').textContent = current ? `${current.group} / ${current.label}` : '';
  }

  /* ── profile ──────────────────────────────────────────────────── */
  function renderProfile() {
    const p = state.profile;
    return `
      <h1 class="pane-title">Profile</h1>
      <p class="pane-sub">Who the page is about. The title, description and Open Graph text are what search engines and link previews show.</p>
      <div class="group">
        <h2>Identity</h2>
        <div class="row3">
          ${field('Name', 'profile.name', p.name)}
          ${field('Monogram', 'profile.initial', p.initial, { hint: 'One letter for the logo.' })}
          ${field('Role', 'profile.role', p.role)}
        </div>
        ${field('Page title', 'profile.title', p.title)}
        ${area('Meta description', 'profile.description', p.description, { rows: 3, hint: '150–160 characters reads best.' })}
        ${area('Social preview text', 'profile.ogDescription', p.ogDescription, { rows: 2 })}
      </div>

      <div class="group">
        <h2>Hero</h2>
        <div class="row3">
          ${field('Eyebrow', 'profile.eyebrow', p.eyebrow)}
          ${field('Headline', 'profile.heading', p.heading, { hint: 'First line, plain.' })}
          ${field('Headline accent', 'profile.headingAccent', p.headingAccent, { hint: 'Second line, italic + warm.' })}
        </div>
        ${area('Intro paragraph', 'profile.lede', p.lede, { rows: 4 })}
        <div class="row3">
          ${field('Primary button', 'profile.primaryAction.label', p.primaryAction?.label)}
          ${field('Primary target', 'profile.primaryAction.href', p.primaryAction?.href)}
          ${field('Secondary button', 'profile.secondaryAction.label', p.secondaryAction?.label)}
        </div>
        ${field('Secondary target', 'profile.secondaryAction.href', p.secondaryAction?.href)}
      </div>

      <div class="group">
        <h2>Footer & structured data</h2>
        ${field('Contact email', 'profile.email', p.email, { type: 'email' })}
        ${field('Footer note', 'profile.footerNote', p.footerNote)}
        ${area('Knows about (JSON-LD)', 'profile.knowsAbout', (p.knowsAbout || []).join('\n'), {
          rows: 3, type: 'lines', hint: 'One topic per line; goes into the schema.org Person block.',
        })}
      </div>`;
  }

  /* ── links ────────────────────────────────────────────────────── */
  function renderLinks() {
    const links = state.links || [];
    const rows = links.map((l, i) => `
      <div class="rowitem" style="grid-template-columns: 1fr 1fr 1fr 100px">
        ${field('Label', `links.${i}.label`, l.label)}
        ${field('Shown as', `links.${i}.value`, l.value, { hint: 'Text visitors see.' })}
        ${field('URL', `links.${i}.href`, l.href, { type: 'text' })}
        ${select('Icon', `links.${i}.icon`, l.icon || 'link', [['github', 'GitHub'], ['mail', 'Mail'], ['link', 'Arrow']])}
        <div class="inline-fields" style="grid-column:1/-1; justify-content:space-between">
          <div class="inline-fields">
            ${check('In About/contact', `links.${i}.showInContact`, l.showInContact)}
            ${check('In top nav', `links.${i}.showInNav`, l.showInNav || false)}
          </div>
          ${updown('links', i)}
        </div>
      </div>`).join('');

    return `
      <h1 class="pane-title">Links &amp; online profile</h1>
      <p class="pane-sub">Email, GitHub, LinkedIn, ORCID, Google Scholar — anything you want visitors to reach. The one marked “In top nav” becomes the button in the header; those marked “In About/contact” are listed beside your bio. All http links also feed the page's structured data.</p>
      <div class="group">
        <h2>Links</h2>
        <div class="rows" style="display:grid;gap:8px">${rows || '<p class="empty">No links yet.</p>'}</div>
        <div class="add-row">${btn('+ Add link', 'add-link')}</div>
      </div>`;
  }

  /* ── hero stats ───────────────────────────────────────────────── */
  function renderStats() {
    const stats = state.heroStats || [];
    const rows = stats.map((s, i) => `
      <div class="rowitem" style="grid-template-columns: 140px 1fr auto">
        ${field('Value', `heroStats.${i}.value`, s.value)}
        ${field('Label', `heroStats.${i}.label`, s.label)}
        ${updown('heroStats', i)}
      </div>`).join('');
    return `
      <h1 class="pane-title">Hero stats</h1>
      <p class="pane-sub">The four numbers under the headline. Keep them factual — they sit directly under your name.</p>
      <div class="group">
        <h2>Numbers</h2>
        <div class="rows">${rows || '<p class="empty">No stats yet.</p>'}</div>
        <div class="add-row">${btn('+ Add stat', 'add-stat')}</div>
      </div>`;
  }

  /* ── section headings ─────────────────────────────────────────── */
  function renderHeadings() {
    const s = state.sections;
    const block = (key, label, fields) => `
      <div class="group">
        <h2>${esc(label)}</h2>
        <div class="row2">
          ${field('Eyebrow', `sections.${key}.eyebrow`, s[key]?.eyebrow)}
          ${field('Heading', `sections.${key}.heading`, s[key]?.heading)}
        </div>
        ${s[key] && 'lede' in s[key] ? area('Intro line', `sections.${key}.lede`, s[key].lede, { rows: 2 }) : ''}
        ${key === 'github' ? field('Button label', 'sections.github.buttonLabel', s.github?.buttonLabel) : ''}
        ${key === 'github' ? field('Footnote', 'sections.github.note', s.github?.note) : ''}
      </div>`;

    return `
      <h1 class="pane-title">Section headings</h1>
      <p class="pane-sub">The numbered titles between sections. Renumber them if you add or remove a block.</p>
      ${block('work', '01 — Selected work', true)}
      ${block('more', '02 — More projects', true)}
      ${block('stack', '03 — Stack', true)}
      ${block('github', '04 — GitHub', true)}
      ${block('about', '05 — About', false)}`;
  }

  /* ── about ────────────────────────────────────────────────────── */
  function renderAbout() {
    const a = state.about;
    const rows = (a.currently || []).map((c, i) => `
      <div class="rowitem" style="grid-template-columns: 160px 1fr auto">
        ${field('Label', `about.currently.${i}.label`, c.label)}
        ${field('Text', `about.currently.${i}.text`, c.text)}
        ${updown('about.currently', i)}
      </div>`).join('');

    return `
      <h1 class="pane-title">About</h1>
      <p class="pane-sub">Write in plain text. <code>**bold**</code>, <code>*italic*</code> and <code>\`code\`</code> work. Leave a blank line for a new paragraph.</p>
      <div class="group">
        <h2>Bio</h2>
        ${area('Paragraphs', 'about.paragraphs', (a.paragraphs || []).join('\n\n'), {
          rows: 12, type: 'paras', hint: 'One paragraph per blank line.',
        })}
      </div>
      <div class="group">
        <h2>Currently</h2>
        ${field('Panel heading', 'about.currentlyLabel', a.currentlyLabel)}
        <div class="rows">${rows || '<p class="empty">Nothing listed.</p>'}</div>
        <div class="add-row">${btn('+ Add entry', 'add-current')}</div>
      </div>`;
  }

  /* ── stack ────────────────────────────────────────────────────── */
  function renderStack() {
    const caps = state.capabilities || [];
    const rows = caps.map((c, i) => `
      <div class="rowitem">
        ${field('Group label', `capabilities.${i}.label`, c.label)}
        ${area('Items', `capabilities.${i}.items`, (c.items || []).join('\n'), { rows: 4, type: 'lines', hint: 'One per line.' })}
        ${updown('capabilities', i)}
      </div>`).join('');
    return `
      <h1 class="pane-title">Stack</h1>
      <p class="pane-sub">Four columns read best. Add a fifth only if you must.</p>
      <div class="group">
        <h2>Capabilities</h2>
        <div class="rows">${rows || '<p class="empty">No groups yet.</p>'}</div>
        <div class="add-row">${btn('+ Add group', 'add-cap')}</div>
      </div>`;
  }

  /* ── github ───────────────────────────────────────────────────── */
  function renderGithub() {
    const g = state.github || {};
    const rows = (g.repos || []).map((r, i) => `
      <div class="rowitem">
        <div class="row2">
          ${field('Repository', `github.repos.${i}.name`, r.name)}
          ${field('Fallback meta', `github.repos.${i}.meta`, r.meta, { hint: 'Shown until the live API answers.' })}
        </div>
        ${field('Fallback description', `github.repos.${i}.description`, r.description)}
        ${updown('github.repos', i)}
      </div>`).join('');

    return `
      <h1 class="pane-title">GitHub repositories</h1>
      <p class="pane-sub">The public rows under “On the public record”. Dates and descriptions refresh from the GitHub API in the browser; the values here are the fallback when the API is rate-limited.</p>
      <div class="group">
        <h2>Account</h2>
        ${field('GitHub username', 'github.user', g.user, { hint: 'Used for the live lookup and the section button.' })}
      </div>
      <div class="group">
        <h2>Pinned repositories</h2>
        <div class="rows">${rows || '<p class="empty">No repositories listed.</p>'}</div>
        <div class="add-row">${btn('+ Add repository', 'add-repo')}</div>
      </div>`;
  }

  /* ── projects ─────────────────────────────────────────────────── */
  function projectIndex() {
    return state.projects.findIndex((p) => p.id === ui.project);
  }

  function renderProjects() {
    const items = state.projects.map((p, i) => {
      const shot = p.images?.[0]?.src;
      return `<div class="project-item ${p.id === ui.project ? 'active' : ''}" data-act="select-project" data-i="${i}">
        <span class="idx">${String(i + 1).padStart(2, '0')}</span>
        <span class="thumb-sm">${shot ? `<img src="/${esc(shot)}" alt="">` : ''}</span>
        <span class="meta">
          <b>${esc(p.name || 'Untitled')}</b>
          <span>${esc(p.layout === 'case' ? 'case study' : 'card')} · ${esc((p.images || []).length)} shot${(p.images || []).length === 1 ? '' : 's'}</span>
        </span>
        <span class="acts">
          ${btn('↑', 'up-project', i, 'icon', 'Move up')}
          ${btn('↓', 'down-project', i, 'icon', 'Move down')}
          ${btn('copy', 'dup-project', i, 'small', 'Duplicate')}
        </span>
      </div>`;
    }).join('');

    const idx = projectIndex();
    return `
      <h1 class="pane-title">Projects</h1>
      <p class="pane-sub">A <strong>case study</strong> gets a full-width row with a big screenshot in “Selected work”. A <strong>card</strong> goes in the smaller grid further down. Order here is the order on the page.</p>
      <div class="add-row">
        ${btn('+ Case study', 'add-case')}
        ${btn('+ Project card', 'add-card')}
      </div>
      <div class="projects">${items || '<p class="empty">No projects yet.</p>'}</div>
      ${idx >= 0 ? projectEditor(state.projects[idx], idx) : '<p class="empty">Select a project to edit it.</p>'}`;
  }

  function projectEditor(p, i) {
    const stats = (p.stats || []).map((s, k) => `
      <div class="rowitem" style="grid-template-columns: 130px 1fr auto">
        ${field('Value', `projects.${i}.stats.${k}.value`, s.value)}
        ${field('Label', `projects.${i}.stats.${k}.label`, s.label)}
        ${updown(`projects.${i}.stats`, k)}
      </div>`).join('');

    const plinks = (p.links || []).map((l, k) => `
      <div class="rowitem" style="grid-template-columns: 180px 1fr auto">
        ${field('Label', `projects.${i}.links.${k}.label`, l.label)}
        ${field('URL', `projects.${i}.links.${k}.url`, l.url, { hint: 'First link renders as the solid button.' })}
        ${updown(`projects.${i}.links`, k)}
      </div>`).join('');

    const images = (p.images || []).map((img, k) => `
      <div class="image-row">
        <div class="preview"><img src="/${esc(img.src)}" alt=""></div>
        <div class="fields">
          <div class="file">${esc(img.src)} · ${esc(img.width || 1512)}×${esc(img.height || 950)}</div>
          ${field('Alt text', `projects.${i}.images.${k}.alt`, img.alt, { hint: 'Describe the screen for screen readers.' })}
          <div class="row2">
            ${field('Caption', `projects.${i}.images.${k}.caption`, img.caption)}
            ${field('Marquee label', `projects.${i}.images.${k}.thumbLabel`, img.thumbLabel)}
          </div>
          <div class="inline-fields" style="justify-content:flex-end">
            ${btn('↑', 'up-image', k, 'icon')}${btn('↓', 'down-image', k, 'icon')}
            ${btn('replace', 'replace-image', k, 'small')}
            ${btn('remove', 'del-image', k, 'small danger')}
          </div>
        </div>
      </div>`).join('');

    const isCase = p.layout === 'case';
    return `
      <div class="group" style="margin-top:26px">
        <div class="inline-fields" style="justify-content:space-between;margin-bottom:12px">
          <h2 style="margin:0">Project · ${esc(p.name || 'untitled')}</h2>
          ${btn('Delete project', 'del-project', i, 'small danger')}
        </div>
        <div class="row2">
          ${field('Name', `projects.${i}.name`, p.name)}
          ${field('Id (anchor)', `projects.${i}.id`, p.id, { hint: 'Used in the URL: #' + esc(p.id) })}
        </div>
        <div class="row3">
          ${select('Layout', `projects.${i}.layout`, p.layout, [['case', 'Case study'], ['card', 'Card']])}
          ${select('Status dot', `projects.${i}.dot`, p.dot, [['wine', 'Wine'], ['gold', 'Gold'], ['cyan', 'Cyan'], ['violet', 'Violet']])}
          ${field('Index tagline', `projects.${i}.tagline`, p.tagline, { hint: 'Shown in the hero index.' })}
        </div>
        ${field('Kicker', `projects.${i}.kicker`, p.kicker, { hint: 'Small caps line above the title.' })}
        ${isCase ? area('Sub-heading', `projects.${i}.sub`, p.sub, { rows: 2 }) : ''}
        ${area('Description', `projects.${i}.description`, p.description, { rows: 5 })}
        ${area('Bullets', `projects.${i}.bullets`, (p.bullets || []).join('\n'), {
          rows: 4, type: 'lines', hint: isCase ? 'One per line — the dashed list in a case study.' : 'One per line (case studies only).',
        })}
        ${field('Chips / stack', `projects.${i}.chips`, (p.chips || []).join(', '), {
          hint: 'Comma separated.', parse: 'csv',
        })}
        ${field('Private note', `projects.${i}.note`, p.note, { hint: 'Optional line under the chips, e.g. “Code is private”.' })}
      </div>

      <div class="group">
        <h2>Stats ${isCase ? '' : '(case studies only)'}</h2>
        <div class="rows">${stats || '<p class="empty">No stats.</p>'}</div>
        <div class="add-row">${btn('+ Add stat', 'add-pstat')}</div>
      </div>

      <div class="group">
        <h2>Links</h2>
        <p class="pane-sub" style="margin-top:-8px">Live site, repository, demo video — anywhere the work can be seen.</p>
        <div class="rows">${plinks || '<p class="empty">No links.</p>'}</div>
        <div class="add-row">${btn('+ Add link', 'add-plink')}</div>
      </div>

      <div class="group">
        <h2>Screenshots</h2>
        <p class="pane-sub" style="margin-top:-8px">The first image is the big one; the rest become thumbnails. Images are converted to PNG + WebP automatically.</p>
        <div class="images">${images || ''}</div>
        <div class="drop" data-drop="project">Drop a screenshot here, or click to choose a file</div>
      </div>`;
  }

  /* ── backup ───────────────────────────────────────────────────── */
  function renderData() {
    return `
      <h1 class="pane-title">Backup &amp; JSON</h1>
      <p class="pane-sub">Everything on the site is one JSON document. Download it before big changes, or paste one in to restore.</p>
      <div class="group">
        <h2>Files</h2>
        <p class="pane-sub" style="margin-top:-6px">Content: <code>data/site.json</code> · Generated page: <code>index.html</code> · Screenshots: <code>assets/shots/</code> · Automatic backups: <code>data/.backups/</code></p>
        <div class="add-row">
          ${btn('Download site.json', 'download')}
          ${btn('Import JSON…', 'import')}
        </div>
        <p class="pane-sub" style="margin:0">Publishing: commit and push the repository (the generated <code>index.html</code> is included), or copy the folder to any static host.</p>
      </div>
      <div class="group">
        <h2>Unused screenshots</h2>
        <p class="pane-sub" style="margin-top:-8px">Files in <code>assets/shots/</code> that no project points at. Safe to remove.</p>
        ${(ui.unused || []).length
          ? `<div class="rows">${ui.unused.map((f) => `<div class="rowitem" style="grid-template-columns:1fr auto">
               <span class="file" style="align-self:center">${esc(f)}</span>
               ${btn('delete file', 'del-file', '0', 'small danger')}<input type="hidden" value="${esc(f)}">
             </div>`).join('')}</div>`
          : '<p class="empty">Nothing unused.</p>'}
      </div>`;
  }

  function renderWarnings() {
    const box = $('#warnings');
    if (!box) return;
    if (!ui.warnings.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = `<div class="warnlist"><strong>Build warnings</strong><ul>
      ${ui.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}
    </ul></div>`;
  }

  /* ── render ───────────────────────────────────────────────────── */
  function render() {
    if (!state) return;
    renderSide();
    const renderers = {
      profile: renderProfile, links: renderLinks, stats: renderStats, headings: renderHeadings,
      about: renderAbout, stack: renderStack, github: renderGithub, projects: renderProjects, data: renderData,
    };
    pane.innerHTML = (renderers[ui.section] || renderProfile)();
    renderWarnings();
    setStatus(dirty ? 'unsaved changes' : 'saved', dirty ? 'dirty' : 'saved');
  }

  /* ── actions ──────────────────────────────────────────────────── */
  function newProject(layout) {
    const name = layout === 'case' ? 'New case study' : 'New project';
    return {
      id: slug(name), layout, name,
      tagline: '', kicker: layout === 'case' ? 'Built · tested' : 'Local tool', dot: 'wine',
      sub: '', description: '', bullets: [], stats: [], chips: [], note: '',
      links: [], images: [],
    };
  }

  function move(arr, i, delta) {
    const j = i + delta;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }

  const actions = {
    'add-link': () => state.links.push({ label: 'LinkedIn', value: '', href: '', icon: 'link', showInContact: true }),
    'add-stat': () => state.heroStats.push({ value: '', label: '' }),
    'add-current': () => state.about.currently.push({ label: '', text: '' }),
    'add-cap': () => state.capabilities.push({ label: 'New group', items: [] }),
    'add-repo': () => state.github.repos.push({ name: '', description: '', meta: '' }),
    'add-pstat': () => state.projects[projectIndex()].stats.push({ value: '', label: '' }),
    'add-plink': () => state.projects[projectIndex()].links.push({ label: 'Live site', url: '' }),
    'add-case': () => { const p = newProject('case'); state.projects.push(p); ui.project = p.id; },
    'add-card': () => { const p = newProject('card'); state.projects.push(p); ui.project = p.id; },
    'dup-project': (i) => {
      const copy = JSON.parse(JSON.stringify(state.projects[i]));
      copy.name += ' copy';
      copy.id = slug(copy.name);
      state.projects.splice(i + 1, 0, copy);
      ui.project = copy.id;
    },
    'del-project': (i) => {
      if (!window.confirm(`Delete “${state.projects[i].name}”? Its screenshots stay in assets/shots.`)) return 'soft';
      state.projects.splice(i, 1);
      ui.project = state.projects[Math.min(i, state.projects.length - 1)]?.id ?? null;
    },
    'up-project': (i) => move(state.projects, i, -1),
    'down-project': (i) => move(state.projects, i, 1),
    'select-project': (i) => { ui.project = state.projects[i]?.id ?? null; return 'soft'; },
    'up-image': (i) => move(state.projects[projectIndex()].images, i, -1),
    'down-image': (i) => move(state.projects[projectIndex()].images, i, 1),
    'del-image': (i) => state.projects[projectIndex()].images.splice(i, 1),
    'replace-image': (i) => { ui.pending = { kind: 'replace', index: i }; filePicker.click(); },
    'del-file': (i, button) => {
      const name = button.closest('.rowitem')?.querySelector('input[type=hidden]')?.value;
      if (!name) return 'soft';
      fetch(`/api/image?name=${encodeURIComponent(name)}`, { method: 'DELETE' })
        .then((r) => r.json())
        .then((out) => {
          if (!out.ok) { toast(out.error, 'error'); return; }
          ui.unused = ui.unused.filter((f) => f !== name && f !== name.replace(/\.(png|webp)$/, '.png') && f !== name.replace(/\.(png|webp)$/, '.webp'));
          toast('Deleted ' + (out.removed || []).join(', '));
          render();
        })
        .catch((err) => toast('Delete failed: ' + err.message, 'error'));
      return 'soft';
    },
    download: () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'site.json';
      a.click();
      URL.revokeObjectURL(a.href);
      return 'soft';
    },
    import: () => {
      ui.pending = { kind: 'import' };
      filePicker.accept = '.json,application/json';
      filePicker.click();
      return 'soft';
    },
  };

  pane.addEventListener('click', (e) => {
    const drop = e.target.closest('.drop');
    if (drop && !e.target.closest('[data-act]')) {
      ui.pending = { kind: 'add' };
      filePicker.accept = 'image/png,image/jpeg,image/webp,image/gif';
      filePicker.click();
      return;
    }

    const button = e.target.closest('[data-act]');
    if (!button) return;
    e.preventDefault();
    e.stopPropagation();

    const { act } = button.dataset;
    const i = Number(button.dataset.i ?? -1);

    if (act === 'row-del' || act === 'row-up' || act === 'row-down') {
      const list = button.closest('[data-list]')?.dataset.list;
      const arr = list ? getp(state, list) : null;
      if (!Array.isArray(arr)) return;
      if (act === 'row-del') arr.splice(i, 1);
      else move(arr, i, act === 'row-up' ? -1 : 1);
    } else if (actions[act]) {
      const result = actions[act](i, button);
      if (result === 'soft') { render(); return; }
    } else {
      return;
    }

    markDirty();
    render();
  });

  /* typing */
  const PARSERS = {
    lines: (v) => v.split('\n').map((s) => s.trim()).filter(Boolean),
    csv: (v) => v.split(',').map((s) => s.trim()).filter(Boolean),
    paras: (v) => v.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean),
  };

  function handleInput(e) {
    const el = e.target.closest('[data-path]');
    if (!el) return;
    const path = el.dataset.path;

    // only follow the name while the id is still the slug of the old name
    let autoProject = null;
    let projectNumber = '';
    const nameMatch = path.match(/^projects\.(\d+)\.name$/);
    if (nameMatch) {
      projectNumber = nameMatch[1];
      const project = state.projects[Number(projectNumber)];
      if (project && (!project.id || project.id === slug(project.name))) autoProject = project;
    }

    let value;
    if (el.type === 'checkbox') value = el.checked;
    else if (el.dataset.type && PARSERS[el.dataset.type]) value = PARSERS[el.dataset.type](el.value);
    else value = el.value;

    setp(state, path, value);

    if (autoProject) {
      const previous = autoProject.id;
      autoProject.id = slug(autoProject.name);
      const idInput = pane.querySelector(`[data-path="projects.${projectNumber}.id"]`);
      if (idInput) idInput.value = autoProject.id;
      if (ui.project === previous) ui.project = autoProject.id;
    }

    markDirty();
  }

  pane.addEventListener('input', handleInput);
  pane.addEventListener('change', (e) => {
    if (e.target.matches('select')) { handleInput(e); }
  });

  /* ── image uploads ────────────────────────────────────────────── */
  function uploadOne(file) {
    return fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      body: file,
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    }).then((r) => r.json());
  }

  async function handleFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) return;

    if (ui.pending?.kind === 'import') {
      const file = list[0];
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed.profile || !parsed.projects) throw new Error('not a site.json');
        state = parsed;
        ui.project = state.projects[0]?.id ?? null;
        markDirty();
        render();
        toast('Imported — review, then save.');
      } catch (err) {
        toast(`Import failed: ${err.message}`, 'error');
      }
      filePicker.accept = 'image/png,image/jpeg,image/webp,image/gif';
      ui.pending = null;
      return;
    }

    const project = state.projects[projectIndex()];
    if (!project) { toast('Select a project first.', 'error'); return; }

    for (const file of list) {
      toast(`Uploading ${file.name}…`);
      try {
        const res = await uploadOne(file);
        if (!res.ok) throw new Error(res.error || 'upload failed');
        const image = {
          ...res.image,
          alt: `${project.name} screenshot`,
          caption: '',
          thumbLabel: project.name.toLowerCase(),
        };
        if (ui.pending?.kind === 'replace') project.images[ui.pending.index] = image;
        else project.images.push(image);
        markDirty();
      } catch (err) {
        toast(`Upload failed: ${err.message}`, 'error');
        return;
      }
    }
    ui.pending = null;
    render();
    toast('Screenshot added.');
  }

  filePicker.addEventListener('change', () => {
    handleFiles(filePicker.files).finally(() => { filePicker.value = ''; });
  });

  // drag & drop onto the screenshots panel
  document.addEventListener('dragover', (e) => {
    const drop = e.target.closest?.('.drop');
    if (drop) { e.preventDefault(); drop.classList.add('over'); }
  });
  document.addEventListener('dragleave', (e) => {
    const drop = e.target.closest?.('.drop');
    if (drop) drop.classList.remove('over');
  });
  document.addEventListener('drop', (e) => {
    const drop = e.target.closest?.('.drop');
    if (!drop) return;
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });

  /* ── save / load ──────────────────────────────────────────────── */
  async function save() {
    if (!state) return;
    setStatus('saving…');
    try {
      const res = await fetch('/api/site', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error || 'save failed');
      dirty = false;
      ui.warnings = out.warnings || [];
      await load(true);
      toast(ui.warnings.length ? `Saved with ${ui.warnings.length} warning(s).` : 'Saved and rebuilt index.html.');
    } catch (err) {
      setStatus('error', 'error');
      toast(`Save failed: ${err.message}`, 'error');
    }
  }

  async function load(silent = false) {
    const keepProject = ui.project;
    const res = await fetch('/api/site', { cache: 'no-store' });
    const out = await res.json();
    if (!out.ok) {
      pane.innerHTML = `<div class="warnlist"><strong>Could not load content</strong><pre>${esc(out.error)}</pre></div>`;
      setStatus('error', 'error');
      return;
    }
    state = out.site;
    ui.warnings = out.warnings || [];
    ui.unused = out.unused || [];
    ui.project = state.projects.some((p) => p.id === keepProject) ? keepProject : (state.projects[0]?.id ?? null);
    if (!silent) dirty = false;
    render();
  }

  $('#save').addEventListener('click', save);
  side.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-section]');
    if (!btn) return;
    ui.section = btn.dataset.section;
    render();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save();
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  load().catch((err) => {
    pane.innerHTML = `<div class="warnlist"><strong>Editor could not start</strong>${esc(err.message)}</div>`;
  });
})();
