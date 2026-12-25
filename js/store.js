/* Chronos — persistent storage (localStorage), schema defaults, backup & restore. */
(function () {
  'use strict';
  const C = window.C;
  const DATA_KEY = 'chronos.data.v1';
  const ACTIVE_KEY = 'chronos.active.v1';

  const DEFAULT_KEYS = {
    primary: 'Space', confirm: 'Enter', next: 'ArrowRight', prev: 'ArrowLeft', undo: 'Backspace',
    pause: 'Escape', repUp: 'ArrowUp', repDown: 'ArrowDown', extend: 'e', lap: 'l', reset: 'r',
    fullscreen: 'f', mute: 'm',
  };
  const KEY_LABELS = {
    primary: 'Start · finish exercise · next phase',
    confirm: 'Confirm · finish & save',
    next: 'Skip / next',
    prev: 'Previous (undo last step)',
    undo: 'Undo · delete digit',
    pause: 'Pause / menu',
    repUp: 'Reps +1',
    repDown: 'Reps −1',
    extend: 'Extend rest +15s',
    lap: 'Lap (stopwatch)',
    reset: 'Reset timer',
    fullscreen: 'Full screen',
    mute: 'Mute sounds',
  };

  function defaults() {
    return {
      version: 1,
      seeded: false,
      settings: {
        theme: 'auto',
        sound: { on: true, volume: 0.7, style: 'soft', custom: null, customName: '', vibrate: true, countdownBeeps: true },
        pomo: { focus: 25, short: 5, long: 15, every: 4, autoBreak: true, autoFocus: false },
        workout: { autoStart: true, autoAdvance: true },
        emom: { leadIn: 5 },
        goals: { focusMin: 120, workoutsWeek: 4 },
        categories: ['Work', 'Study', 'Reading', 'Fitness', 'Personal'],
        keys: Object.assign({}, DEFAULT_KEYS),
        countdownLast: 5 * 60000,
        notify: false,
      },
      lastBackup: 0,
      backupNudgeAt: 0,
      welcomeDone: false,
      routines: [],
      emoms: [],
      emomDraft: null,
      sessions: [],
      lastReps: {},
    };
  }

  // Deep-merge stored data over defaults so new settings appear after upgrades.
  function merge(base, over) {
    if (Array.isArray(base)) return Array.isArray(over) ? over : base;
    if (base && typeof base === 'object') {
      const out = Object.assign({}, base);
      if (over && typeof over === 'object' && !Array.isArray(over))
        for (const k of Object.keys(over)) out[k] = k in base ? merge(base[k], over[k]) : over[k];
      return out;
    }
    return over === undefined ? base : over;
  }

  const ex = (name, reps, repsMax, dur) => ({ id: C.uid(), name, reps: reps || 0, repsMax: repsMax || 0, dur: dur || 0 });
  function sampleRoutine() {
    return {
      id: C.uid(),
      name: 'Daily Bodyweight Training',
      category: 'Fitness',
      warmup: [ex('Jumping Jacks', 0, 0, 30), ex('Arm Circles', 0, 0, 30), ex('High Knees', 0, 0, 30), ex('Dynamic Stretching', 0, 0, 60)],
      exercises: [ex('Push-ups', 10, 15), ex('Pike Push-ups', 8, 10), ex('Superman', 12), ex('Squats', 15)],
      rounds: 3,
      restRound: 60,
      restEx: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  const bySessionStart = (a, b) => a.start - b.start;

  const store = (C.store = {
    data: null,
    rev: 0,
    DEFAULT_KEYS,
    KEY_LABELS,
    newExercise: ex,
    load() {
      let raw = null;
      try {
        raw = JSON.parse(localStorage.getItem(DATA_KEY) || 'null');
      } catch (e) {
        console.error('Chronos: stored data unreadable, keeping a copy', e);
        try { localStorage.setItem(DATA_KEY + '.corrupt.' + Date.now(), localStorage.getItem(DATA_KEY)); } catch (_) { /* ignore */ }
      }
      this.data = merge(defaults(), raw || {});
      this.data.settings.keys = Object.assign({}, DEFAULT_KEYS, this.data.settings.keys);
      if (!this.data.seeded) {
        this.data.routines.push(sampleRoutine());
        this.data.seeded = true;
        this.save();
      }
      this.data.sessions.sort(bySessionStart);
    },
    save() {
      this.rev++;
      try {
        localStorage.setItem(DATA_KEY, JSON.stringify(this.data));
        return true;
      } catch (e) {
        console.error(e);
        if (C.toast) C.toast('Storage is full — export a backup in Settings.', { ms: 7000 });
        return false;
      }
    },
    get settings() { return this.data.settings; },

    /* Sessions */
    addSession(s) {
      s.id = s.id || C.uid();
      s.createdAt = Date.now();
      s.duration = Math.max(0, Math.round(s.duration || 0));
      this.data.sessions.push(s);
      this.data.sessions.sort(bySessionStart);
      this.save();
      return s;
    },
    getSession(id) { return this.data.sessions.find((s) => s.id === id) || null; },
    updateSession(id, fn) {
      const s = this.getSession(id);
      if (!s) return null;
      fn(s);
      s.updatedAt = Date.now();
      this.data.sessions.sort(bySessionStart);
      this.save();
      return s;
    },
    deleteSession(id) {
      const i = this.data.sessions.findIndex((s) => s.id === id);
      if (i < 0) return null;
      const [s] = this.data.sessions.splice(i, 1);
      this.save();
      return s;
    },
    restoreSession(s) {
      if (!this.getSession(s.id)) {
        this.data.sessions.push(s);
        this.data.sessions.sort(bySessionStart);
        this.save();
      }
    },

    /* Routines */
    routine(id) { return this.data.routines.find((r) => r.id === id) || null; },
    newRoutine() {
      return { id: C.uid(), name: 'New workout', category: 'Fitness', warmup: [], exercises: [], rounds: 3, restRound: 60, restEx: 0, createdAt: Date.now(), updatedAt: Date.now() };
    },
    upsertRoutine(r) {
      r.updatedAt = Date.now();
      const i = this.data.routines.findIndex((x) => x.id === r.id);
      if (i < 0) this.data.routines.push(r);
      else this.data.routines[i] = r;
      this.save();
      return r;
    },
    deleteRoutine(id) {
      const i = this.data.routines.findIndex((r) => r.id === id);
      if (i < 0) return null;
      const [r] = this.data.routines.splice(i, 1);
      this.save();
      return { r, i };
    },

    /* Active (in-progress) timer — saved on every state change for refresh recovery */
    saveActive(a) {
      try {
        if (a) localStorage.setItem(ACTIVE_KEY, JSON.stringify(a));
        else localStorage.removeItem(ACTIVE_KEY);
      } catch (e) { /* ignore */ }
    },
    loadActive() {
      try { return JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null'); } catch (e) { return null; }
    },

    /* Backup */
    backup() { return JSON.stringify({ app: 'chronos', exportedAt: new Date().toISOString(), data: this.data }); },
    restore(obj) {
      const d = obj && obj.app === 'chronos' ? obj.data : obj;
      if (!d || !Array.isArray(d.sessions) || !Array.isArray(d.routines)) throw new Error('This file is not a Chronos backup.');
      this.data = merge(defaults(), d);
      this.data.seeded = true;
      this.data.settings.keys = Object.assign({}, DEFAULT_KEYS, this.data.settings.keys);
      this.data.sessions.sort(bySessionStart);
      this.save();
    },
    wipe() {
      this.data = defaults();
      this.data.seeded = true;
      this.saveActive(null);
      this.save();
    },
  });

  store.load();
})();
