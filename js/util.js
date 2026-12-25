/* Chronos — core utilities: DOM, formatting, clocks, sound, toasts, dialogs. */
(function () {
  'use strict';
  const C = (window.C = window.C || {});

  /* ---------- DOM & strings ---------- */
  C.$ = (s, r) => (r || document).querySelector(s);
  C.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  C.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  C.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  C.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  C.pad = (n) => String(n).padStart(2, '0');
  C.cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  C.exKey = (n) => String(n || '').trim().toLowerCase().replace(/\s+/g, ' ');
  C.sum = (arr, f) => arr.reduce((a, x) => a + (+(f ? f(x) : x) || 0), 0);
  C.debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  /* ---------- Accurate clocks (timestamp based, JSON serialisable) ---------- */
  // A clock is { acc: ms accumulated while previously running, t: timestamp it was last started or null }.
  C.ck = {
    new: () => ({ acc: 0, t: null }),
    ms(c, now) {
      if (!c) return 0;
      return c.acc + (c.t != null ? Math.max(0, (now == null ? Date.now() : now) - c.t) : 0);
    },
    start(c, at) {
      if (c.t == null) c.t = at == null ? Date.now() : at;
      return c;
    },
    pause(c, at) {
      if (c.t != null) {
        c.acc += Math.max(0, (at == null ? Date.now() : at) - c.t);
        c.t = null;
      }
      return c;
    },
    running: (c) => !!c && c.t != null,
  };

  /* ---------- Formatting ---------- */
  C.fmtClock = (ms, tenths) => {
    ms = Math.max(0, ms || 0);
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    let out = h ? `${h}:${C.pad(m)}:${C.pad(s)}` : `${m}:${C.pad(s)}`;
    if (tenths) out += '.' + Math.floor((ms % 1000) / 100);
    return out;
  };
  C.fmtCountdown = (ms) => C.fmtClock(Math.ceil(Math.max(0, ms) / 1000) * 1000);
  C.fmtDur = (ms) => {
    const s = Math.round(Math.max(0, ms || 0) / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return r ? `${m}m ${r}s` : `${m}m`;
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h}h ${mm}m` : `${h}h`;
  };
  C.fmtHM = (ms) => {
    const m = Math.round(Math.max(0, ms || 0) / 60000);
    if (m < 60) return m + 'm';
    return Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
  };
  C.fmtSet = (ms) => (ms < 60000 ? Math.round(ms / 1000) + 's' : C.fmtClock(ms));
  C.fmtNum = (n, d = 0) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 }));
  C.plural = (n, w, p) => `${n} ${n === 1 ? w : p || w + 's'}`;
  C.repsTarget = (a, b) => (a ? (b && b > a ? `${a}–${b}` : String(a)) : '');

  /* ---------- Dates (local time) ---------- */
  C.dayKey = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}`;
  };
  C.dayStart = (ts) => {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  C.addDays = (ts, n) => {
    const d = new Date(ts);
    d.setDate(d.getDate() + n);
    return d.getTime();
  };
  C.weekStart = (ts) => {
    const d = new Date(C.dayStart(ts));
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  };
  C.fmtDate = (ts, o) => new Date(ts).toLocaleDateString(undefined, o || { weekday: 'long', month: 'long', day: 'numeric' });
  C.fmtTime = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  C.ago = (ts) => {
    const d = Math.round((C.dayStart(Date.now()) - C.dayStart(ts)) / 86400000);
    if (d <= 0) return 'Today ' + C.fmtTime(ts);
    if (d === 1) return 'Yesterday';
    if (d < 7) return d + ' days ago';
    return C.fmtDate(ts, { month: 'short', day: 'numeric' });
  };
  C.toLocalInput = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}T${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`;
  };

  /* "1:30" → 90s, "90s", "5m", "1h 20m"; bare numbers use defaultUnit ('s' or 'm'). Returns ms. */
  C.parseDuration = (str, unit) => {
    str = String(str || '').trim().toLowerCase();
    if (!str) return 0;
    const m = str.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (m) return (m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]) * 1000;
    let total = 0, found = false;
    str.replace(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g, (_, n, u) => {
      found = true;
      total += +n * (u[0] === 'h' ? 3600000 : u[0] === 'm' ? 60000 : 1000);
    });
    if (found) return Math.round(total);
    if (/^\d+(\.\d+)?$/.test(str)) return Math.round(+str * (unit === 'm' ? 60000 : 1000));
    return 0;
  };

  /* ---------- Icons ---------- */
  const IC = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
    dumbbell: '<path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/>',
    bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z"/>',
    chart: '<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
    stopwatch: '<circle cx="12" cy="14" r="7"/><path d="M12 10.5V14M10 3h4M12 3v4M18 7.5l1.5-1.5"/>',
    focus: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/>',
    repeat: '<path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 01-3 3H4"/>',
    interval: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7.5 14h9"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    skip: '<path d="M5 5l10 7-10 7zM19 5v14"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
    flame: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 01-10 0c0-2.5 1.5-4 2-6 1.5 1 2.5 3 2.5 3S13 7 12 3z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 9a4 4 0 010 6"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  };
  C.icon = (n, cls) =>
    `<svg class="ic ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ''}</svg>`;

  /* ---------- Sound (Web Audio, no assets needed) ---------- */
  C.sound = (() => {
    let ctx = null, audio = null;
    const S = () => (C.store && C.store.data ? C.store.data.settings.sound : { on: true, volume: 0.7, style: 'soft' });
    function ensure() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    function tone(freq, dur, o) {
      o = o || {};
      const c = ensure();
      if (!c) return;
      const t0 = c.currentTime + (o.when || 0);
      const osc = c.createOscillator(), g = c.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const v = Math.max(0.0002, (o.vol == null ? 1 : o.vol) * (S().volume == null ? 0.7 : S().volume) * 0.35);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(v, t0 + (o.attack || 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }
    const bell = (f, w = 0, v = 1) => {
      tone(f, 1.4, { when: w, vol: 0.8 * v });
      tone(f * 2.76, 0.6, { when: w, vol: 0.18 * v });
      tone(f * 5.4, 0.3, { when: w, vol: 0.06 * v });
    };
    const styles = {
      soft: {
        tick: () => tone(880, 0.12, { vol: 0.5 }),
        go: () => { tone(660, 0.16, { vol: 0.7 }); tone(990, 0.32, { when: 0.11, vol: 0.7 }); },
        rest: () => { tone(784, 0.22, { vol: 0.6 }); tone(523.25, 0.42, { when: 0.16, vol: 0.6 }); },
        done: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.7, { when: i * 0.12, vol: 0.7 })),
      },
      beep: {
        tick: () => tone(1000, 0.08, { type: 'square', vol: 0.22 }),
        go: () => tone(1400, 0.32, { type: 'square', vol: 0.22 }),
        rest: () => tone(700, 0.3, { type: 'square', vol: 0.22 }),
        done: () => [0, 0.2, 0.4].forEach((w) => tone(1200, 0.14, { type: 'square', vol: 0.22, when: w })),
      },
      bell: {
        tick: () => bell(1320, 0, 0.35),
        go: () => bell(880),
        rest: () => bell(660),
        done: () => { bell(880); bell(1108.7, 0.25); bell(1318.5, 0.5); },
      },
    };
    const vib = { tick: 30, go: 120, rest: [120, 80, 120], done: [220, 100, 220, 100, 220] };
    function play(name) {
      const s = S();
      if (s.vibrate && navigator.vibrate) {
        try { navigator.vibrate(vib[name] || 50); } catch (e) { /* ignore */ }
      }
      if (!s.on) return;
      try {
        if (s.custom && (name === 'done' || name === 'go' || name === 'rest')) {
          if (!audio || audio.dataset.src !== String(s.custom.length)) {
            audio = new Audio(s.custom);
            audio.dataset.src = String(s.custom.length);
          }
          audio.volume = C.clamp(s.volume == null ? 0.7 : s.volume, 0, 1);
          audio.currentTime = 0;
          audio.play().catch(() => (styles[s.style] || styles.soft)[name]());
          return;
        }
        (styles[s.style] || styles.soft)[name]();
      } catch (e) { /* audio unavailable */ }
    }
    // Browsers require a gesture before audio can play.
    const unlock = () => ensure();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return { play, unlock, styles: Object.keys(styles) };
  })();

  /* ---------- Alerts: sound + a system notification when the app is in the background ---------- */
  C.notifyAllowed = () => 'Notification' in window && Notification.permission === 'granted' && C.store && C.store.data.settings.notify;
  C.alert = (sound, title, body) => {
    C.sound.play(sound);
    if (!document.hidden || !C.notifyAllowed()) return;
    try {
      const n = new Notification(title, { body: body || '', icon: 'icon.svg', tag: 'chronos', renotify: true, silent: true });
      n.onclick = () => { window.focus(); n.close(); };
      setTimeout(() => n.close(), 15000);
    } catch (e) { /* some platforms only allow notifications from a service worker */ }
  };

  /* ---------- Screen wake lock (keeps the screen on during workouts) ---------- */
  C.wake = {
    lock: null,
    async on() {
      try {
        if ('wakeLock' in navigator && !this.lock && !document.hidden) {
          this.lock = await navigator.wakeLock.request('screen');
          this.lock.addEventListener('release', () => (this.lock = null));
        }
      } catch (e) { /* not supported or denied */ }
    },
    off() {
      if (this.lock) {
        this.lock.release().catch(() => {});
        this.lock = null;
      }
    },
  };

  /* ---------- Toasts & dialogs ---------- */
  C.toast = (msg, opt) => {
    opt = opt || {};
    const host = C.$('#toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.innerHTML = `<span>${C.esc(msg)}</span>` + (opt.action ? `<button type="button">${C.esc(opt.action)}</button>` : '');
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const close = () => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    };
    if (opt.action)
      el.querySelector('button').onclick = () => {
        if (opt.onAction) opt.onAction();
        close();
      };
    setTimeout(close, opt.ms || (opt.action ? 6000 : 2200));
  };

  C.modal = { open: 0 };
  C.confirm = (msg, o) =>
    new Promise((res) => {
      o = o || {};
      const wrap = document.createElement('div');
      wrap.className = 'modal-wrap';
      wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${C.esc(msg)}">
        <h3>${C.esc(msg)}</h3>${o.detail ? `<p>${C.esc(o.detail)}</p>` : ''}
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-r="0">${C.esc(o.cancel || 'Cancel')}</button>
          <button type="button" class="btn ${o.danger ? 'danger' : 'primary'}" data-r="1">${C.esc(o.ok || 'Confirm')}</button>
        </div></div>`;
      document.body.appendChild(wrap);
      C.modal.open++;
      requestAnimationFrame(() => wrap.classList.add('show'));
      const done = (v) => {
        C.modal.open = Math.max(0, C.modal.open - 1);
        document.removeEventListener('keydown', onKey, true);
        wrap.remove();
        res(v);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
        else if (e.key === 'Tab') { /* allow focus moving between the two buttons */ }
        else { e.stopPropagation(); }
      };
      document.addEventListener('keydown', onKey, true);
      wrap.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (b) done(b.dataset.r === '1');
        else if (e.target === wrap) done(false);
      });
      setTimeout(() => { const b = wrap.querySelector('[data-r="1"]'); if (b) b.focus(); }, 0);
    });

  C.download = (name, data, type) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  C.fullscreen = () => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch (e) { /* unsupported */ }
  };
})();
