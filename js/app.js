/* Chronos — app shell: router, theme, global keyboard, mini timer pill, offline. */
(function () {
  'use strict';
  const C = window.C;
  const S = () => C.store.data.settings;

  const NAV = [
    ['', 'Today', 'home'], ['workouts', 'Workouts', 'dumbbell'], ['emom', 'Intervals', 'bolt'],
    ['stats', 'Progress', 'chart'], ['history', 'History', 'list'], ['settings', 'Settings', 'sliders'],
  ];
  const routes = () => ({
    '': C.views.home, workouts: C.views.workouts, workout: C.views.editor, emom: C.views.emom,
    stats: C.views.stats, history: C.views.history, settings: C.views.settings, run: C.views.run,
  });

  const app = (C.app = {
    viewKey: null,
    capturing: false,
    route: '',
    normKey(e) {
      if (e.key === ' ' || e.code === 'Space') return 'Space';
      if (e.key && e.key.length === 1) return e.key.toLowerCase();
      return e.key;
    },
    applyTheme() {
      const t = S().theme;
      const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.content = dark ? '#0e0f12' : '#f7f7f5';
      const b = C.$('#themeBtn');
      if (b) b.innerHTML = C.icon(dark ? 'sun' : 'moon');
    },
    render() {
      const h = location.hash.replace(/^#\/?/, '');
      const [path, qs] = h.split('?');
      const [name, ...params] = path.split('/');
      const view = routes()[name] || C.views.home;
      const changed = name !== app.route;
      app.route = name in routes() ? name : '';
      app.viewKey = null;
      C.run.unmount();
      document.body.classList.toggle('is-running', app.route === 'run');
      const root = C.$('#view');
      root.onclick = root.oninput = root.onchange = root.onkeydown = null;
      root.className = 'view view-' + (app.route || 'home') + (changed ? ' enter' : '');
      root.innerHTML = '';
      try { view(root, params, new URLSearchParams(qs || '')); }
      catch (e) { console.error(e); root.innerHTML = `<div class="page"><h1>Something went wrong</h1><p class="muted">${C.esc(e.message)}</p><a class="btn" href="#/">Back to Today</a></div>`; }
      C.$$('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === app.route || (a.dataset.r === 'workouts' && app.route === 'workout')));
      if (changed) window.scrollTo(0, 0);
      app.pill(Date.now());
      if (app.route !== 'run') document.title = 'Chronos';
    },
    pill(now) {
      const el = C.$('#pill');
      if (!el) return;
      const r = C.run.r;
      const show = !!r && app.route !== 'run';
      el.hidden = !show;
      if (!show) return;
      const txt = r.pill(now || Date.now());
      if (el._t !== txt) { el._t = txt; el.querySelector('span').textContent = txt; }
      const running = ['run', 'lead'].includes(r.s.status);
      el.classList.toggle('live', running);
      document.title = running ? txt : 'Chronos';
    },
    help() {
      if (C.$('.help-wrap')) { C.$('.help-wrap').remove(); C.modal.open = Math.max(0, C.modal.open - 1); return; }
      const k = S().keys, n = C.keyName;
      const rows = [
        ['Anywhere', [['/', 'Quick start (Today)'], ['P', 'Pomodoro'], ['W', 'Workouts'], ['E', 'EMOM'], ['I', 'Intervals'], ['S', 'Stopwatch'], ['C', 'Countdown'], ['?', 'This help']]],
        ['During a timer', Object.keys(C.store.KEY_LABELS).map((a) => [n(k[a]), C.store.KEY_LABELS[a]]).concat([['0–9', 'Type repetitions']])],
      ];
      const w = document.createElement('div');
      w.className = 'modal-wrap help-wrap show';
      w.innerHTML = `<div class="modal wide" role="dialog" aria-label="Keyboard shortcuts"><div class="card-head"><h3>${C.icon('keyboard')} Keyboard shortcuts</h3><button class="icon-btn" data-x aria-label="Close">${C.icon('close')}</button></div>
        <div class="help-cols">${rows.map(([t, list]) => `<div><div class="eyebrow">${t}</div>${list.map(([a, b]) => `<div class="key-row"><span>${C.esc(b)}</span><kbd>${C.esc(a)}</kbd></div>`).join('')}</div>`).join('')}</div>
        <p class="muted small">Change shortcuts in Settings.</p></div>`;
      document.body.appendChild(w);
      C.modal.open++;
      const close = () => { w.remove(); C.modal.open = Math.max(0, C.modal.open - 1); document.removeEventListener('keydown', onK, true); };
      const onK = (e) => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); close(); } };
      document.addEventListener('keydown', onK, true);
      w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-x]')) close(); });
    },
  });

  /* ---------- Global keyboard ---------- */
  document.addEventListener('keydown', (e) => {
    if (C.modal.open || app.capturing || e.defaultPrevented) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (typing) {
      if (e.key === 'Escape') t.blur();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = app.normKey(e);
    if (k === '?') { e.preventDefault(); app.help(); return; }

    if (app.route === 'run' && C.run.r) {
      const keys = S().keys;
      let action = Object.keys(keys).find((a) => keys[a] === k);
      if (!action && /^[0-9]$/.test(k)) action = k;
      if (!action && (k === '+' || k === '=')) action = 'repUp';
      if (!action && k === '-') action = 'repDown';
      if (action && C.run.key(action, e)) e.preventDefault();
      else if (k === 'Space' || k === 'Backspace') e.preventDefault();
      return;
    }
    // Buttons/links keep their native Enter/Space behaviour when focused.
    if ((k === 'Enter' || k === 'Space') && t && t.closest && t.closest('button, a, [role="tab"], label')) return;
    if (app.viewKey && app.viewKey(k, e)) { e.preventDefault(); return; }
    if (C.run.r && k === 'Space') { e.preventDefault(); location.hash = '#/run'; return; }
    const map = { p: 'pomodoro', w: 'workout', e: 'emom', i: 'interval', s: 'stopwatch', c: 'countdown' };
    if (map[k]) { e.preventDefault(); C.views.openTile(map[k]); return; }
    if (k === '/') { e.preventDefault(); location.hash = '#/'; setTimeout(() => { const q = C.$('#quick'); if (q) q.focus(); }, 30); }
  });

  /* ---------- Boot ---------- */
  function boot() {
    C.$('#nav').innerHTML = NAV.map(([r, l, ic]) => `<a href="#/${r}" data-r="${r}">${C.icon(ic)}<span>${l}</span></a>`).join('');
    C.$('#pill').innerHTML = `<i></i><span></span>`;
    C.$('#pill').onclick = () => (location.hash = '#/run');
    C.$('#themeBtn').onclick = () => {
      const cur = document.documentElement.dataset.theme;
      S().theme = cur === 'dark' ? 'light' : 'dark';
      C.store.save();
      app.applyTheme();
    };
    C.$('#helpBtn').innerHTML = C.icon('keyboard');
    C.$('#helpBtn').onclick = () => app.help();
    app.applyTheme();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', app.applyTheme);
    C.run.restore();
    window.addEventListener('hashchange', app.render);
    // Recover an in-progress session after an accidental refresh.
    if (C.run.r && !C.run.r.isIdle() && location.hash !== '#/run') location.hash = '#/run';
    else app.render();
    // Keep other tabs in sync (data written elsewhere).
    window.addEventListener('storage', (e) => {
      if (e.key === 'chronos.data.v1' && app.route !== 'run') { C.store.load(); app.applyTheme(); app.render(); }
    });
    // Offline support
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
    // Ask the browser to keep our storage.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    window.addEventListener('beforeunload', () => C.run.persist());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
