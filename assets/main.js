/* Aiman Ramli — portfolio interactions.
   No dependencies. Everything degrades to a readable static page. */

(() => {
  'use strict';

  /* ── reveal on scroll ─────────────────────────────────────────────── */
  const reveals = Array.from(document.querySelectorAll('.reveal'));

  if (!('IntersectionObserver' in window)) {
    reveals.forEach((el) => el.classList.add('in'));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

    reveals.forEach((el, i) => {
      // small stagger for grouped items (e.g. the four stack columns)
      const siblings = el.parentElement ? Array.from(el.parentElement.children) : [];
      const rank = siblings.filter((n) => n.classList.contains('reveal')).indexOf(el);
      el.style.transitionDelay = `${Math.min(Math.max(rank, 0), 5) * 55}ms`;
      io.observe(el);
    });
  }

  /* ── lightbox ─────────────────────────────────────────────────────── */
  const box = document.getElementById('lightbox');
  const boxImg = document.getElementById('lightbox-img');
  const closeBtn = document.getElementById('lightbox-close');
  let lastFocus = null;

  const open = (src, trigger) => {
    if (!box || !boxImg || !src) return;
    lastFocus = trigger || document.activeElement;
    boxImg.src = src;
    boxImg.alt = trigger ? (trigger.querySelector('img')?.alt || 'Project screenshot') : 'Project screenshot';
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn?.focus();
  };

  const close = () => {
    if (!box || box.hidden) return;
    box.hidden = true;
    boxImg.removeAttribute('src');
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  };

  document.querySelectorAll('[data-full]').forEach((el) => {
    const src = el.getAttribute('data-full');
    el.addEventListener('click', () => open(src, el));
    if (el.tagName !== 'BUTTON' && el.tagName !== 'A') {
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(src, el);
        }
      });
    }
  });

  closeBtn?.addEventListener('click', close);
  box?.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  /* ── keep the marquee copy out of the tab order ───────────────────── */
  document.querySelectorAll('.marquee .shot[aria-hidden="true"]').forEach((el) => {
    el.setAttribute('tabindex', '-1');
  });

  /* ── live GitHub data (progressive enhancement) ───────────────────── */
  const list = document.getElementById('repo-list');
  const note = document.getElementById('github-note');
  const user = list?.dataset.user;
  const repoRows = Array.from(document.querySelectorAll('#repo-list .repo')).map((el) => {
    const name = el.querySelector('.repo-name')?.textContent.trim().split(/\s+/).pop() || '';
    return { el, name };
  });

  const monthYear = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  };

  if (user && list && note) {
    const CACHE_KEY = `gh-repos:${user}`;
    const CACHE_TTL = 10 * 60 * 1000; // GitHub allows 60 anonymous calls/hour per IP

    const render = (repos) => {
      repoRows.forEach((row) => {
        const repo = repos.find((r) => r.name === row.name);
        if (!repo) {
          row.el.hidden = true;
          return;
        }
        const meta = row.el.querySelector('.repo-meta');
        const desc = row.el.querySelector('.repo-desc');
        const bits = [`updated ${monthYear(repo.pushed_at)}`];
        if (repo.language) bits.unshift(repo.language);
        if (repo.stargazers_count > 0) bits.push(`★ ${repo.stargazers_count}`);
        if (meta) meta.textContent = bits.join(' · ');
        if (desc && repo.description) desc.textContent = repo.description;
      });

      const visible = repoRows.filter((r) => !r.el.hidden).length;
      const latest = repos.reduce(
        (a, r) => (new Date(r.pushed_at) > new Date(a) ? r.pushed_at : a),
        repos[0]?.pushed_at || ''
      );
      note.textContent = `Live from the GitHub API — ${visible} public repositor${
        visible === 1 ? 'y' : 'ies'
      }, most recent push ${monthYear(latest)}.`;
    };

    const cached = (() => {
      try {
        const raw = sessionStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const { at, repos } = JSON.parse(raw);
        return Date.now() - at < CACHE_TTL && Array.isArray(repos) ? repos : null;
      } catch {
        return null;
      }
    })();

    if (cached) {
      render(cached);
    } else {
      fetch(`https://api.github.com/users/${user}/repos?per_page=100&sort=pushed`, {
        headers: { Accept: 'application/vnd.github+json' },
      })
        .then((res) => {
          if (!res.ok) throw new Error(`GitHub API ${res.status}`);
          return res.json();
        })
        .then((repos) => {
          if (!Array.isArray(repos)) throw new Error('unexpected payload');
          render(repos);
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), repos }));
          } catch {
            /* storage full or blocked — not important */
          }
        })
        .catch(() => {
          note.textContent = 'Saved snapshot — the live GitHub lookup is unavailable right now.';
        });
    }
  }
})();
