/* Chronos — timer engines. Every runner keeps a pure-JSON state built on timestamp clocks,
   is persisted on every change (refresh-safe), and renders its own distraction-free screen. */
(function () {
  'use strict';
  const C = window.C, ck = C.ck, esc = C.esc;
  const S = () => C.store.data.settings;
  const CIRC = 2 * Math.PI * 46;

  const ring = (cls) => `<svg class="ring ${cls || ''}" viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-bg" cx="50" cy="50" r="46"/><circle class="ring-fg" data-b="ring" cx="50" cy="50" r="46" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="${CIRC.toFixed(2)}"/></svg>`;
  const kbd = (k) => `<kbd>${esc(keyName(k))}</kbd>`;
  const keyName = (k) => ({ Space: 'Space', Enter: 'Enter', Escape: 'Esc', Backspace: '⌫', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓' }[k] || String(k).toUpperCase());
  const K = (a) => kbd(S().keys[a]);
  C.keyName = keyName;

  /* ======================================================================
     Runner manager
     ====================================================================== */
  const run = (C.run = {
    r: null,
    types: {},
    root: null,
    async start(kind, cfg) {
      if (this.r && !this.r.isIdle()) {
        const ok = await C.confirm(`Stop “${this.r.title()}”?`, { ok: 'Stop & start new', detail: 'What you have recorded so far will be saved.' });
        if (!ok) return;
        this.r.stopAndSave(Date.now());
      }
      this.r = this.types[kind].create(cfg || {});
      if (cfg && cfg.autostart) this.r.key('primary');
      this.persist();
      if (location.hash === '#/run') C.app.render();
      else location.hash = '#/run';
    },
    persist() { C.store.saveActive(this.r ? { kind: this.r.s.kind, state: this.r.s } : null); },
    restore() {
      const a = C.store.loadActive();
      if (!a || !this.types[a.kind]) return;
      try {
        this.r = new this.types[a.kind](a.state);
        this.r.restored();
      } catch (e) {
        console.error('Could not restore timer', e);
        this.r = null;
        C.store.saveActive(null);
      }
    },
    close() {
      this.r = null;
      this.persist();
      C.wake.off();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      location.hash = '#/';
    },
    minimize() { location.hash = '#/'; },
    mount(root) { this.root = root; if (this.r) this.r.render(root); },
    unmount() { this.root = null; },
    rerender() { if (this.root && this.r) this.r.render(this.root); },
    tick() {
      if (!this.r) return;
      const now = Date.now();
      try {
        this.r.tick(now);
        if (!this.r) return;
        if (this.root) this.r.paint(now);
        C.app.pill(now);
      } catch (e) { console.error(e); }
    },
    key(action, ev) {
      if (!this.r) return false;
      if (action === 'fullscreen') { C.fullscreen(); return true; }
      if (action === 'mute') {
        S().sound.on = !S().sound.on;
        C.store.save();
        C.toast(S().sound.on ? 'Sound on' : 'Sound off');
        return true;
      }
      return this.r.key(action, ev);
    },
  });
  /* Heartbeat. Timers inside a dedicated worker are not throttled when the tab is in the
     background, so sounds and transitions stay on time even while you use other apps. */
  (function startTicker() {
    const tick = () => run.tick();
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},100);'], { type: 'text/javascript' }));
      const w = new Worker(url);
      let alive = false;
      w.onmessage = () => { alive = true; tick(); };
      w.onerror = () => { w.terminate(); setInterval(tick, 100); };
      setTimeout(() => { if (!alive) { w.terminate(); setInterval(tick, 100); } }, 1500);
      return;
    } catch (e) { /* workers unavailable (e.g. some file:// setups) */ }
    setInterval(tick, 100);
  })();
  document.addEventListener('visibilitychange', () => {
    run.tick();
    if (!document.hidden && run.r && run.r.wantsWake()) C.wake.on();
  });

  /* ======================================================================
     Base class
     ====================================================================== */
  class Runner {
    constructor(s) { this.s = s; }
    changed() { run.persist(); run.rerender(); }
    restored() { if (this.wantsWake()) C.wake.on(); }
    isIdle() { return true; }
    wantsWake() { return false; }
    stopAndSave() {}
    title() { return this.s.name || this.s.label || ''; }
    pill() { return ''; }
    tick() {}
    bind(root) {
      this.b = {};
      root.oninput = root.onchange = root.onkeydown = null;
      root.querySelectorAll('[data-b]').forEach((el) => (this.b[el.dataset.b] = el));
      root.onclick = (e) => {
        const a = e.target.closest('[data-act]');
        if (!a) return;
        if (e.detail) a.blur();
        run.key(a.dataset.act, e);
      };
    }
    set(name, text) {
      const el = this.b && this.b[name];
      if (!el) return;
      if (el.tagName === 'INPUT') { if (document.activeElement !== el && el.value !== text) el.value = text; }
      else if (el.textContent !== text) el.textContent = text;
    }
    /* Rep counts can also be typed directly into the number field. */
    bindReps(root) {
      root.oninput = (e) => {
        const el = e.target;
        if (!el.classList || !el.classList.contains('reps-input')) return;
        const v = el.value.replace(/\D/g, '').slice(0, 3);
        if (el.value !== v) el.value = v;
        this.manualReps(v === '' ? '' : String(parseInt(v, 10)), el.dataset.b);
        el.classList.toggle('typed', v !== '');
      };
      root.onkeydown = (e) => {
        if (e.target.classList && e.target.classList.contains('reps-input') && (e.key === 'Enter' || e.key === 'Escape')) {
          e.preventDefault(); e.stopPropagation(); e.target.blur();
        }
      };
      root.querySelectorAll('.reps-input').forEach((el) => {
        el.onfocus = () => setTimeout(() => el.select(), 0);
        el.onblur = () => { if (this.paintReps) this.paintReps(); };
      });
    }
    manualReps(v) { this.s.buf = v; this.s.bufAt = 0; run.persist(); }
    setRing(frac) {
      const el = this.b && this.b.ring;
      if (el) el.setAttribute('stroke-dashoffset', (CIRC * (1 - C.clamp(frac, 0, 1))).toFixed(2));
    }
    setProg(frac) { const el = this.b && this.b.prog; if (el) el.style.transform = `scaleX(${C.clamp(frac, 0, 1)})`; }
    beep3(rem, tag) {
      if (!S().sound.countdownBeeps) return;
      const sec = Math.ceil(rem / 1000);
      const f = (this.s.flags = this.s.flags || {});
      if (sec >= 1 && sec <= 3 && !f[tag + sec] && rem > 0) { f[tag + sec] = true; C.sound.play('tick'); }
    }
    frame(o) {
      return `<div class="run run-${this.s.kind} ${o.cls || ''}">
        <header class="run-top">
          <button class="icon-btn" data-act="exit" title="${o.exitTitle || 'Close'}" aria-label="${o.exitTitle || 'Close'}">${C.icon(o.exitIcon || 'close')}</button>
          <div class="run-title"><strong>${esc(o.title)}</strong>${o.sub ? `<span>${o.sub}</span>` : ''}</div>
          <div class="run-total">${o.right || ''}</div>
          ${o.pause ? `<button class="icon-btn" data-act="pause" title="Pause (${keyName(S().keys.pause)})" aria-label="Pause">${C.icon('pause')}</button>` : ''}
          <button class="icon-btn hide-sm" data-act="fullscreen" title="Full screen (${keyName(S().keys.fullscreen)})" aria-label="Full screen">${C.icon('expand')}</button>
        </header>
        <div class="run-progress"><i data-b="prog"></i></div>
        <main class="run-body">${o.body}</main>
        ${o.hints ? `<footer class="run-hints">${o.hints}</footer>` : ''}
        ${o.overlay || ''}
      </div>`;
    }
    pauseMenu(extra) {
      return `<div class="pause-overlay"><div class="pause-card" role="dialog" aria-label="Paused">
        <div class="eyebrow">Paused</div>
        <div class="pause-time" data-b="ptotal"></div>
        <button class="btn primary lg" data-act="pause">Resume ${K('pause')}</button>
        ${extra || ''}
      </div></div>`;
    }
  }
  C.Runner = Runner;

  /* Digit-entry helper shared by workout & EMOM: typing after a pause starts a new number. */
  function typeDigit(s, d, now) {
    const fresh = !s.buf || now - (s.bufAt || 0) > 2500;
    let b = fresh ? String(d) : (s.buf + d).slice(-3);
    b = String(parseInt(b, 10));
    s.buf = b;
    s.bufAt = now;
  }

  /* ======================================================================
     WORKOUT — two independent timers, rounds, rests, keyboard rep entry
     ====================================================================== */
  run.types.workout = class Workout extends Runner {
    static create(routine) {
      const r = JSON.parse(JSON.stringify(routine));
      const phases = [];
      (r.warmup || []).filter((w) => (w.name || '').trim()).forEach((w, i, all) => phases.push({ t: 'warm', name: w.name.trim(), dur: (w.dur || 0) * 1000, i, n: all.length }));
      const ex = (r.exercises || []).filter((e) => (e.name || '').trim());
      const rounds = Math.max(1, r.rounds || 1);
      for (let round = 1; round <= rounds; round++) {
        ex.forEach((e, idx) => {
          phases.push({ t: 'ex', round, idx, name: e.name.trim(), key: C.exKey(e.name), reps: e.reps || 0, repsMax: e.repsMax || 0, dur: (e.dur || 0) * 1000 });
          const last = idx === ex.length - 1;
          if (!last && r.restEx > 0) phases.push({ t: 'rest', dur: r.restEx * 1000, round, kind: 'ex' });
          if (last && round < rounds && r.restRound > 0) phases.push({ t: 'rest', dur: r.restRound * 1000, round, kind: 'round' });
        });
      }
      return new this({
        kind: 'workout', id: C.uid(), routineId: r.id || null, routine: r, name: r.name || 'Workout', category: r.category || 'Fitness',
        rounds, nEx: ex.length, phases, pi: -1, status: 'ready', total: ck.new(), pc: ck.new(), exOn: false, extra: 0,
        buf: '', bufAt: 0, reps: 0, flags: {}, log: [], startedAt: null, endedAt: null, pausedMs: 0, sessionId: null,
        target: { min: r.targetMin || 0, max: r.targetMax || 0, fill: !!r.fill && (r.targetMin || 0) > 0 }, tflags: {},
        tpl: { ex: ex.map((e, idx) => ({ t: 'ex', idx, name: e.name.trim(), key: C.exKey(e.name), reps: e.reps || 0, repsMax: e.repsMax || 0, dur: (e.dur || 0) * 1000 })), restEx: r.restEx || 0, restRound: r.restRound || 0 },
      });
    }
    p() { return this.s.phases[this.s.pi]; }
    isIdle() { return this.s.status === 'ready' || this.s.status === 'done'; }
    wantsWake() { return this.s.status === 'run'; }
    stopAndSave(now) { if (!this.isIdle()) this.finishEarly(now || Date.now()); }
    defaultReps(p) { const lr = C.store.data.lastReps[p.key]; return lr != null ? lr : p.reps || 0; }
    repValue() { return this.s.buf !== '' ? parseInt(this.s.buf, 10) || 0 : this.s.reps || 0; }
    lastSet() { const l = this.s.log; for (let i = l.length - 1; i >= 0; i--) { if (l[i].t === 'set') return l[i]; if (l[i].t !== 'rest') return null; } return null; }
    showsReps(p) { return p && p.t === 'ex' && !(p.dur && !p.reps && C.store.data.lastReps[p.key] == null); }

    pill(now) {
      const s = this.s, p = this.p();
      if (s.status === 'done') return 'Workout complete';
      if (!p) return s.name;
      const t = p.t === 'rest' ? 'Rest ' + C.fmtCountdown(p.dur + s.extra - ck.ms(s.pc, now)) : `${p.name} ${C.fmtClock(ck.ms(s.pc, now))}`;
      return `${s.status === 'paused' ? 'Paused · ' : ''}${t} · ${C.fmtClock(ck.ms(s.total, now))}`;
    }

    /* ---- flow ---- */
    begin(now) {
      const s = this.s;
      if (!s.phases.length) { C.toast('Add at least one exercise first'); return; }
      s.status = 'run';
      s.startedAt = now;
      ck.start(s.total, now);
      C.wake.on();
      this.enter(0, now);
    }
    enter(pi, at) {
      const s = this.s;
      s.pi = pi; s.pc = ck.new(); s.extra = 0; s.buf = ''; s.bufAt = 0; s.flags = {}; s.restOrig = null;
      if (pi >= s.phases.length && !this.addRound(at)) { this.finish(at); return; }
      const p = s.phases[pi];
      if (p.t === 'ex') {
        s.reps = this.defaultReps(p);
        s.exOn = !!S().workout.autoStart;
        if (s.exOn) ck.start(s.pc, at);
        const prev = s.phases[pi - 1];
        if (prev && prev.t === 'rest') C.alert('go', 'Rest is over', `Next: ${p.name}`);
        else C.sound.play('go');
      } else {
        ck.start(s.pc, at);
        C.sound.play(p.t === 'rest' ? 'rest' : 'go');
      }
      this.changed();
    }
    primary(now) {
      const s = this.s, p = this.p();
      if (s.status === 'ready') { this.begin(now); return true; }
      if (s.status === 'paused') return this.togglePause(now);
      if (s.status === 'done') return false;
      if (!p) return false;
      if (p.t === 'ex') {
        if (!s.exOn) { s.exOn = true; ck.start(s.pc, now); C.sound.play('go'); this.changed(); }
        else this.finishEx(now);
      } else if (p.t === 'rest') this.endRest(now, ck.ms(s.pc, now));
      else this.endWarm(now, ck.ms(s.pc, now));
      return true;
    }
    finishEx(at, msOverride) {
      const s = this.s, p = this.p();
      const ms = Math.round(msOverride != null ? msOverride : ck.ms(s.pc, at));
      const reps = this.repValue();
      s.log.push({ t: 'set', pi: s.pi, exercise: p.name, key: p.key, round: p.round, idx: p.idx, reps, target: p.reps, targetMax: p.repsMax, ms, start: at - ms, end: at });
      if (this.showsReps(p)) { C.store.data.lastReps[p.key] = reps; C.store.save(); }
      this.enter(s.pi + 1, at);
    }
    endRest(at, ms) {
      const s = this.s, p = this.p();
      s.log.push({ t: 'rest', pi: s.pi, round: p.round, kind: p.kind, planned: p.dur, ms: Math.round(ms) });
      this.enter(s.pi + 1, at);
    }
    endWarm(at, ms) {
      const s = this.s, p = this.p();
      s.log.push({ t: 'warm', pi: s.pi, name: p.name, ms: Math.round(ms) });
      this.enter(s.pi + 1, at);
    }
    skip(now) {
      const s = this.s, p = this.p();
      if (s.status === 'ready') return this.primary(now);
      if (s.status !== 'run' || !p) return false;
      if (p.t === 'ex') {
        s.log.push({ t: 'skip', pi: s.pi, exercise: p.name, round: p.round, ms: Math.round(ck.ms(s.pc, now)) });
        C.toast(`Skipped ${p.name}`);
        this.enter(s.pi + 1, now);
      } else this.primary(now);
      return true;
    }
    undo(now) {
      const s = this.s, p = this.p();
      if (s.status !== 'run' || !p) return false;
      if (s.buf) {
        s.buf = s.buf.slice(0, -1);
        if (p.t === 'rest') this.applyRestEdit();
        this.paintReps(); run.persist();
        return true;
      }
      let k = s.log.length - 1;
      while (k >= 0 && s.log[k].t === 'rest') k--;
      if (k < 0) { C.toast('Nothing to undo'); return true; }
      const e = s.log[k];
      s.log.splice(k);
      s.pi = e.pi;
      const q = this.p();
      s.extra = 0; s.buf = ''; s.bufAt = 0; s.flags = {}; s.restOrig = null;
      s.pc = { acc: q.t === 'warm' && q.dur ? 0 : e.ms || 0, t: null };
      ck.start(s.pc, now);
      if (q.t === 'ex') {
        s.exOn = true;
        s.reps = e.t === 'set' ? e.reps : this.defaultReps(q);
        if (q.dur && s.pc.acc >= q.dur) s.flags.target = true;
      }
      C.toast(e.t === 'set' ? `Reopened ${e.exercise} — timer continues` : 'Undone');
      this.changed();
      return true;
    }
    manualReps(v, which) {
      const s = this.s;
      s.buf = v; s.bufAt = 0;
      if (which === 'lastreps') this.applyRestEdit();
      run.persist();
    }
    applyRestEdit() {
      const s = this.s, ls = this.lastSet();
      if (!ls) return;
      if (s.restOrig == null) s.restOrig = ls.reps;
      ls.reps = s.buf === '' ? s.restOrig : parseInt(s.buf, 10) || 0;
      C.store.data.lastReps[ls.key] = ls.reps;
    }
    digit(d, now) {
      const s = this.s, p = this.p();
      if (s.status !== 'run' || !p) return false;
      if (p.t === 'warm') return true;
      if (p.t === 'rest' && !this.lastSet()) return true;
      typeDigit(s, d, now);
      if (p.t === 'rest') this.applyRestEdit();
      this.paintReps(); run.persist();
      return true;
    }
    adj(d) {
      const s = this.s, p = this.p();
      if (s.status !== 'run' || !p) return false;
      if (p.t === 'ex') { s.buf = String(Math.max(0, this.repValue() + d)); s.bufAt = 0; }
      else if (p.t === 'rest') {
        const ls = this.lastSet();
        if (!ls) return true;
        if (s.restOrig == null) s.restOrig = ls.reps;
        ls.reps = Math.max(0, ls.reps + d);
        s.buf = String(ls.reps); s.bufAt = 0;
        C.store.data.lastReps[ls.key] = ls.reps;
      }
      this.paintReps(); run.persist();
      return true;
    }
    togglePause(now) {
      const s = this.s;
      if (s.status === 'run') {
        s.pcRun = ck.running(s.pc);
        ck.pause(s.total, now); ck.pause(s.pc, now);
        s.status = 'paused'; s.pausedAt = now;
        C.wake.off(); this.changed();
        return true;
      }
      if (s.status === 'paused') {
        ck.start(s.total, now);
        if (s.pcRun) ck.start(s.pc, now);
        s.status = 'run';
        s.pausedMs = (s.pausedMs || 0) + (now - (s.pausedAt || now));
        C.wake.on(); this.changed();
        return true;
      }
      run.close();
      return true;
    }
    /* Target time: keep repeating rounds until the minimum target is reached. */
    targetText() { const t = this.s.target; return t && t.min ? `${C.repsTarget(t.min, t.max)} min` : ''; }
    addRound(at) {
      const s = this.s, t = s.target, tpl = s.tpl;
      if (!t || !t.fill || !t.min || !tpl || !tpl.ex.length) return false;
      if (ck.ms(s.total, at) >= t.min * 60000) return false;
      const round = s.rounds + 1;
      if (tpl.restRound > 0) s.phases.push({ t: 'rest', dur: tpl.restRound * 1000, round: s.rounds, kind: 'round' });
      tpl.ex.forEach((e, idx) => {
        s.phases.push(Object.assign({}, e, { round }));
        if (idx < tpl.ex.length - 1 && tpl.restEx > 0) s.phases.push({ t: 'rest', dur: tpl.restEx * 1000, round, kind: 'ex' });
      });
      s.rounds = round;
      C.toast(`Extra round ${round} — target ${this.targetText()}`);
      return true;
    }
    checkTarget(now) {
      const s = this.s, t = s.target;
      if (!t || !t.min) return;
      const ms = ck.ms(s.total, now);
      s.tflags = s.tflags || {};
      if (!s.tflags.min && ms >= t.min * 60000) {
        s.tflags.min = true; C.sound.play('done');
        C.toast(t.max > t.min ? `${t.min} min reached — finish whenever you like (goal up to ${t.max} min)` : `Target of ${t.min} min reached`, { ms: 5000 });
        run.persist();
      }
      if (t.max > t.min && !s.tflags.max && ms >= t.max * 60000) {
        s.tflags.max = true; C.sound.play('done');
        C.toast(`${t.max} min reached — great time to finish (Esc → Finish & save)`, { ms: 6000 });
        run.persist();
      }
    }
    tick(now) {
      const s = this.s;
      if (s.status !== 'run') return;
      this.checkTarget(now);
      const p = this.p();
      if (!p) return;
      const el = ck.ms(s.pc, now);
      if (p.t === 'rest' || (p.t === 'warm' && p.dur)) {
        const target = p.dur + s.extra, rem = target - el;
        this.beep3(rem, 'b');
        if (rem <= 0) {
          if (p.t === 'rest' && !S().workout.autoAdvance) {
            if (!s.flags.over) { s.flags.over = true; C.sound.play('done'); run.persist(); }
            return;
          }
          if (p.t === 'rest') this.endRest(now + rem, target);
          else this.endWarm(now + rem, target);
        }
      } else if (p.t === 'ex' && p.dur && s.exOn && !s.flags.target) {
        const rem = p.dur - el;
        this.beep3(rem, 'b');
        if (rem <= 0) {
          s.flags.target = true;
          C.sound.play('done');
          if (!p.reps) this.finishEx(now + rem, p.dur);
          else run.persist();
        }
      }
    }
    finishEarly(now) {
      const s = this.s, p = this.p();
      if (p && p.t === 'rest' && ck.ms(s.pc, now) > 1000) s.log.push({ t: 'rest', pi: s.pi, round: p.round, kind: p.kind, planned: p.dur, ms: Math.round(ck.ms(s.pc, now)) });
      this.finish(now);
    }
    finish(at) {
      const s = this.s;
      if (s.status === 'done') return;
      ck.pause(s.total, at); ck.pause(s.pc, at);
      s.status = 'done'; s.endedAt = at; s.pi = s.phases.length;
      C.wake.off();
      const sets = s.log.filter((e) => e.t === 'set'), warm = s.log.filter((e) => e.t === 'warm');
      if (!sets.length && !warm.length) { C.toast('Nothing recorded — workout not saved'); run.close(); return; }
      const sess = C.store.addSession({
        kind: 'workout', name: s.name, routineId: s.routineId, category: s.category, start: s.startedAt, end: at, duration: ck.ms(s.total, at), note: '',
        data: {
          plannedRounds: s.rounds,
          sets: sets.map((e) => ({ exercise: e.exercise, key: e.key, round: e.round, idx: e.idx, reps: e.reps, target: e.target, targetMax: e.targetMax, ms: e.ms, start: e.start, end: e.end })),
          rests: s.log.filter((e) => e.t === 'rest').map((e) => ({ round: e.round, kind: e.kind, planned: e.planned, ms: e.ms })),
          warmups: warm.map((e) => ({ name: e.name, ms: e.ms })),
          skipped: s.log.filter((e) => e.t === 'skip').length,
          pausedMs: s.pausedMs || 0,
          routine: s.routine,
          target: s.target && s.target.min ? { min: s.target.min, max: s.target.max } : null,
        },
      });
      s.sessionId = sess.id;
      C.sound.play('done');
      this.changed();
    }

    key(a, ev) {
      const s = this.s, now = Date.now();
      if (/^\d$/.test(a)) return this.digit(+a, now);
      switch (a) {
        case 'primary': return this.primary(now);
        case 'confirm':
          if (s.status === 'done') { run.close(); return true; }
          return this.primary(now);
        case 'next': return this.skip(now);
        case 'prev': case 'undo': return this.undo(now);
        case 'repUp': return this.adj(1);
        case 'repDown': return this.adj(-1);
        case 'extend': {
          const p = this.p();
          if (s.status === 'run' && p && p.t === 'rest') { s.extra += 15000; s.flags = {}; C.toast('+15 s rest'); this.changed(); return true; }
          return false;
        }
        case 'pause': return this.togglePause(now);
        case 'exit':
          if (this.isIdle()) run.close();
          else if (s.status === 'run') this.togglePause(now);
          return true;
        case 'finish': this.finishEarly(now); return true;
        case 'restart':
          C.confirm('Restart this workout?', { ok: 'Restart', detail: 'The current attempt will not be saved.' }).then((ok) => {
            if (ok && run.r === this) { run.r = Workout.create(s.routine); run.persist(); run.rerender(); }
          });
          return true;
        case 'discard':
          C.confirm('Discard this workout?', { ok: 'Discard', danger: true, detail: 'Nothing from this attempt will be saved.' }).then((ok) => { if (ok && run.r === this) run.close(); });
          return true;
        case 'again': run.r = Workout.create(s.routine); run.persist(); run.rerender(); return true;
        case 'close': run.close(); return true;
        case 'edit':
          if (s.routineId && C.store.routine(s.routineId)) { const id = s.routineId; run.close(); location.hash = '#/workout/' + id; }
          return true;
      }
      return false;
    }

    /* ---- view ---- */
    render(root) {
      const s = this.s, p = this.p();
      let body = '', hints = '', cls = '';
      if (s.status === 'ready') body = this.vReady();
      else if (s.status === 'done') body = this.vDone();
      else if (p.t === 'ex') { body = this.vEx(p); cls = 'phase-ex'; hints = `${K('primary')} ${s.exOn ? 'done' : 'start'} <span>0–9 reps</span> ${K('repUp')}${K('repDown')} adjust ${K('undo')} undo ${K('next')} skip ${K('pause')} pause`; }
      else if (p.t === 'rest') { body = this.vRest(p); cls = 'phase-rest'; hints = `${K('primary')} skip rest ${K('extend')} +15s <span>0–9 fix last reps</span> ${K('undo')} undo ${K('pause')} pause`; }
      else { body = this.vWarm(p); cls = 'phase-warm'; hints = `${K('primary')} next ${K('next')} skip ${K('undo')} undo ${K('pause')} pause`; }
      if (s.status === 'ready') hints = `${K('primary')} start ${K('pause')} back`;
      const cur = p && p.round ? `Round ${p.round} of ${s.rounds}` : p && p.t === 'warm' ? 'Warm-up' : '';
      root.innerHTML = this.frame({
        title: s.name, sub: s.status === 'run' || s.status === 'paused' ? cur : '', cls,
        right: s.status === 'ready' ? '' : `<span class="lbl">Total${this.targetText() ? ' · goal ' + this.targetText() : ''}</span><span class="mono" data-b="total"></span>`,
        pause: s.status === 'run', body, hints,
        overlay: s.status === 'paused' ? this.pauseMenu(`<button class="btn lg" data-act="finish">Finish & save</button><button class="btn ghost" data-act="restart">Restart</button><button class="btn ghost danger-text" data-act="discard">Discard</button>`) : '',
      });
      this.bind(root);
      if (s.status === 'done') this.bindDone(root);
      else this.bindReps(root);
      this.paint(Date.now());
      this.paintReps();
    }
    vReady() {
      const s = this.s, r = s.routine;
      const warm = s.phases.filter((p) => p.t === 'warm');
      const ex = (r.exercises || []).filter((e) => (e.name || '').trim());
      const est = C.sum(s.phases, (p) => (p.t === 'ex' ? p.dur || 40000 : p.dur || 30000));
      return `<div class="stage ready">
        <div class="eyebrow">Workout</div>
        <h1 class="hero-name">${esc(s.name)}</h1>
        <p class="muted">${C.plural(ex.length, 'exercise')} · ${C.plural(s.rounds, 'round')}${r.restRound ? ' · ' + C.fmtDur(r.restRound * 1000) + ' rest' : ''} · about ${Math.max(1, Math.round(est / 60000))} min</p>
        ${this.targetText() ? `<div class="target-pill">${C.icon('flag')} Target ${this.targetText()}${s.target.fill ? ' · extra rounds are added until you reach it' : ''}</div>` : ''}
        <div class="plan">
          ${warm.length ? `<div class="plan-group"><span class="plan-h">Warm-up</span>${warm.map((w) => `<span class="plan-i">${esc(w.name)}${w.dur ? ` <em>${C.fmtDur(w.dur)}</em>` : ''}</span>`).join('')}</div>` : ''}
          <div class="plan-group"><span class="plan-h">× ${s.rounds}</span>${ex.map((e) => `<span class="plan-i">${esc(e.name)} <em>${e.reps ? C.repsTarget(e.reps, e.repsMax) + ' reps' : ''}${e.dur ? ' ' + C.fmtDur(e.dur * 1000) : ''}</em></span>`).join('')}</div>
        </div>
        ${s.phases.length ? `<button class="btn primary xl" data-act="primary">Start workout ${K('primary')}</button>` : `<p class="muted">This routine has no exercises yet.</p>`}
        ${s.routineId ? `<button class="btn ghost" data-act="edit">${C.icon('edit')} Edit routine</button>` : ''}
      </div>`;
    }
    roundStrip(round) {
      const s = this.s;
      const items = s.phases.filter((p) => p.t === 'ex' && p.round === round);
      return `<div class="strip">${items.map((p) => {
        const done = s.log.find((e) => e.t === 'set' && e.round === round && e.idx === p.idx);
        const skipped = !done && s.log.find((e) => e.t === 'skip' && e.round === round && e.exercise === p.name);
        const cur = this.p() === p;
        return `<div class="chip-step ${done ? 'done' : ''} ${cur ? 'cur' : ''} ${skipped ? 'skipped' : ''}"><span>${esc(p.name)}</span><em>${done ? `${done.reps} · ${C.fmtSet(done.ms)}` : skipped ? 'skipped' : cur ? 'now' : C.repsTarget(p.reps, p.repsMax) || (p.dur ? C.fmtDur(p.dur) : '')}</em></div>`;
      }).join('')}</div>`;
    }
    vEx(p) {
      const s = this.s, reps = this.showsReps(p);
      const tgt = [p.reps ? `Target ${C.repsTarget(p.reps, p.repsMax)} reps` : '', p.dur ? `${p.reps ? '' : 'Hold '}${C.fmtClock(p.dur)}` : ''].filter(Boolean).join(' · ');
      return `<div class="stage">
        <div class="eyebrow">Exercise ${p.idx + 1} of ${s.nEx} · Round ${p.round} of ${s.rounds}</div>
        <h1 class="hero-name">${esc(p.name)}</h1>
        ${tgt ? `<div class="target">${tgt}</div>` : ''}
        <div class="big-timer mono ${s.exOn ? '' : 'dim'}" data-b="ex" aria-label="Exercise timer"></div>
        ${s.exOn ? '' : `<div class="callout">Get in position — press ${K('primary')} to start</div>`}
        ${reps ? `<div class="reps" aria-label="Repetitions">
          <button class="round-btn" data-act="repDown" aria-label="One rep less">${C.icon('minus')}</button>
          <div class="reps-val"><input class="reps-input mono" data-b="reps" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" title="Click and type the number of reps" aria-label="Repetitions (click to type)"><small>reps · click to type</small></div>
          <button class="round-btn" data-act="repUp" aria-label="One rep more">${C.icon('plus')}</button>
        </div>` : ''}
        <button class="btn primary xl" data-act="primary">${s.exOn ? 'Done' : 'Start'} ${K('primary')}</button>
      </div>
      ${this.roundStrip(p.round)}`;
    }
    vRest(p) {
      const s = this.s, next = s.phases[s.pi + 1], ls = this.lastSet();
      return `<div class="stage rest">
        <div class="eyebrow">${p.kind === 'round' ? `Round ${p.round} complete · Rest` : 'Rest'}</div>
        <div class="ring-wrap">${ring('rest')}<div class="ring-center"><div class="ring-time mono" data-b="rest"></div><div class="muted" data-b="restsub">remaining</div></div></div>
        ${next ? `<div class="next-up">Up next <strong>${esc(next.name || 'Rest')}</strong>${next.round ? ` · Round ${next.round}` : ''}${next.reps ? ` · ${C.repsTarget(next.reps, next.repsMax)} reps` : ''}</div>` : ''}
        <div class="row center">
          <button class="btn" data-act="extend">+15s ${K('extend')}</button>
          <button class="btn primary" data-act="primary">Skip rest ${K('primary')}</button>
        </div>
        ${ls ? `<div class="last-set">Last · ${esc(ls.exercise)} <input class="reps-input sm mono" data-b="lastreps" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" title="Click to correct" aria-label="Correct the reps of the last exercise"> reps in ${C.fmtSet(ls.ms)} <span class="muted">— click or type to correct</span></div>` : ''}
      </div>
      ${p.kind === 'ex' ? this.roundStrip(p.round) : ''}`;
    }
    vWarm(p) {
      return `<div class="stage warm">
        <div class="eyebrow">Warm-up ${p.i + 1} of ${p.n}</div>
        <h1 class="hero-name">${esc(p.name)}</h1>
        ${p.dur ? `<div class="ring-wrap sm">${ring('warm')}<div class="ring-center"><div class="ring-time mono" data-b="warm"></div></div></div>` : `<div class="big-timer mono" data-b="warm"></div>`}
        <button class="btn primary xl" data-act="primary">Next ${K('primary')}</button>
      </div>`;
    }
    vDone() {
      const s = this.s, sess = C.store.getSession(s.sessionId);
      if (!sess) return `<div class="stage"><h1 class="hero-name">Saved</h1><button class="btn primary" data-act="close">Close</button></div>`;
      const w = C.stats.workoutSummary(sess);
      const prs = C.stats.prsFor(sess);
      const order = [];
      (sess.data.sets || []).forEach((x) => { if (!order.find((o) => o.key === x.key)) order.push({ key: x.key, name: x.exercise, idx: x.idx }); });
      order.sort((a, b) => a.idx - b.idx);
      const rounds = w.rounds.map((r) => r.round);
      const cell = (key, round) => {
        const i = sess.data.sets.findIndex((x) => x.key === key && x.round === round);
        if (i < 0) return '<td class="muted">—</td>';
        const x = sess.data.sets[i];
        return `<td><input class="cell-in mono" type="number" min="0" inputmode="numeric" data-set="${i}" value="${x.reps}" aria-label="${esc(x.exercise)} round ${round} reps"><span class="muted"> · ${C.fmtSet(x.ms)}</span></td>`;
      };
      return `<div class="stage done">
        <div class="eyebrow">Workout complete</div>
        <h1 class="hero-name">${esc(s.name)}</h1>
        ${prs.length ? `<div class="pr-banner">${C.icon('flag')} New personal record${prs.length > 1 ? 's' : ''}: ${prs.map(esc).join(' · ')}</div>` : ''}
        <div class="kpis">
          ${kpi('Total time', C.fmtClock(w.total))}${kpi('Exercise time', C.fmtClock(w.exMs))}${kpi('Rest time', C.fmtClock(w.restMs))}
          ${kpi('Total reps', w.reps)}${kpi('Rounds', w.roundsDone)}${kpi('Avg / exercise', C.fmtSet(w.avgEx))}${kpi('Avg / round', C.fmtClock(w.avgRound))}
          ${w.warmMs ? kpi('Warm-up', C.fmtClock(w.warmMs)) : ''}
          ${sess.data.target ? kpi('Target ' + C.repsTarget(sess.data.target.min, sess.data.target.max) + ' min', w.total >= sess.data.target.min * 60000 ? '✓ reached' : Math.round((w.total / (sess.data.target.min * 60000)) * 100) + '%') : ''}
        </div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>Exercise</th>${rounds.map((r) => `<th>Round ${r}</th>`).join('')}</tr></thead>
          <tbody>${order.map((o) => `<tr><th>${esc(o.name)}</th>${rounds.map((r) => cell(o.key, r)).join('')}</tr>`).join('')}</tbody>
          <tfoot><tr><th>Round time</th>${w.rounds.map((r) => `<td class="mono">${C.fmtClock(r.ms)}</td>`).join('')}</tr>
          <tr><th>Reps</th>${w.rounds.map((r) => `<td class="mono">${r.reps}</td>`).join('')}</tr></tfoot>
        </table></div>
        <textarea class="note" data-note rows="2" placeholder="How did it feel? (optional)">${esc(sess.note || '')}</textarea>
        <div class="row center">
          <button class="btn primary lg" data-act="close">Done ${K('confirm')}</button>
          <button class="btn" data-act="again">${C.icon('repeat')} Again</button>
        </div>
        <p class="muted small">Saved automatically. Edit any rep count above — changes are kept.</p>
      </div>`;
    }
    bindDone(root) {
      const id = this.s.sessionId;
      root.onchange = (e) => {
        const i = e.target.dataset.set;
        if (i == null) return;
        const v = Math.max(0, parseInt(e.target.value, 10) || 0);
        C.store.updateSession(id, (s) => { s.data.sets[+i].reps = v; });
        C.toast('Saved');
      };
      root.oninput = C.debounce((e) => {
        if (e.target.dataset.note == null) return;
        C.store.updateSession(id, (s) => { s.note = e.target.value; });
      }, 400);
    }
    paint(now) {
      const s = this.s, p = this.p();
      this.set('total', C.fmtClock(ck.ms(s.total, now)));
      this.set('ptotal', C.fmtClock(ck.ms(s.total, now)));
      const len = s.phases.length || 1;
      const tg = s.target && s.target.min ? (s.target.max || s.target.min) * 60000 : 0;
      this.setProg(s.status === 'done' ? 1 : s.status === 'ready' ? 0 : tg ? Math.max(s.pi / len, ck.ms(s.total, now) / tg) : s.pi / len);
      if (!p || (s.status !== 'run' && s.status !== 'paused')) return;
      const el = ck.ms(s.pc, now);
      if (p.t === 'ex') this.set('ex', C.fmtClock(el, true));
      else if (p.t === 'rest') {
        const target = p.dur + s.extra, rem = target - el;
        this.set('rest', rem > 0 ? C.fmtCountdown(rem) : '+' + C.fmtClock(-rem));
        this.set('restsub', rem > 0 ? 'remaining' : 'rest is over');
        this.setRing(rem / target);
      } else if (p.dur) { this.set('warm', C.fmtCountdown(p.dur - el)); this.setRing((p.dur - el) / p.dur); }
      else this.set('warm', C.fmtClock(el));
    }
    paintReps() {
      const s = this.s, p = this.p();
      if (!p || !this.b) return;
      if (p.t === 'ex' && this.b.reps) {
        this.set('reps', String(this.repValue()));
        this.b.reps.classList.toggle('typed', s.buf !== '');
      } else if (p.t === 'rest' && this.b.lastreps) {
        const ls = this.lastSet();
        if (ls) this.set('lastreps', String(ls.reps));
        this.b.lastreps.classList.toggle('typed', s.buf !== '');
      }
    }
  };
  const kpi = (l, v) => `<div class="kpi"><span>${esc(l)}</span><b class="mono">${esc(v)}</b></div>`;
  C.kpi = kpi;

  /* ======================================================================
     EMOM · Alternating · E2MOM/E3MOM · Death By · Custom intervals
     ====================================================================== */
  // Normalise an editor draft into a runner configuration.
  C.emomCfg = (d) => {
    const exs = (d.exercises || []).filter((e) => (e.name || '').trim()).map((e) => ({ name: e.name.trim(), reps: Math.max(0, parseInt(e.reps, 10) || 0) }));
    const one = exs.slice(0, 1);
    const first = (one[0] && one[0].name) || '';
    switch (d.type) {
      case 'alt': return { type: 'alt', mode: 'cycle', L: 60000, count: d.minutes || 10, exercises: exs, name: d.name || `Alternating EMOM · ${exs.length} moves` };
      case 'e2mom': case 'e3mom': {
        const every = d.type === 'e2mom' ? 2 : 3;
        return { type: d.type, mode: 'circuit', L: every * 60000, count: d.rounds || 5, exercises: exs, name: d.name || `E${every}MOM · ${exs.map((e) => e.name).join(', ')}` };
      }
      case 'death': return { type: 'death', mode: 'death', L: 60000, count: d.minutes || 30, exercises: one, deathStart: d.deathStart || 1, deathInc: d.deathInc || 1, name: d.name || `Death by ${first || 'EMOM'}` };
      case 'custom': {
        const work = (d.work || 40) * 1000, rest = (d.rest || 0) * 1000;
        return { type: 'custom', mode: 'interval', L: work + rest, work, rest, count: d.rounds || 8, exercises: one, name: d.name || `Intervals ${d.work || 40}/${d.rest || 0} × ${d.rounds || 8}` };
      }
      default: return { type: 'emom', mode: 'cycle', L: 60000, count: d.minutes || 10, exercises: one, name: d.name || `EMOM · ${first || 'Every minute'}` };
    }
  };
  const MODE_LABEL = { emom: 'EMOM', alt: 'Alternating EMOM', e2mom: 'E2MOM', e3mom: 'E3MOM', death: 'Death By', custom: 'Intervals' };

  run.types.emom = class Emom extends Runner {
    static create(cfg) {
      return new this({ kind: 'emom', id: C.uid(), cfg, name: cfg.name, status: 'ready', lead: ck.new(), clock: ck.new(), records: [], cur: null, buf: '', bufAt: 0, flags: {}, startedAt: null, endedAt: null, sessionId: null });
    }
    get c() { return this.s.cfg; }
    totalMs() { const c = this.c; return c.mode === 'interval' ? c.count * c.L - c.rest : c.count * c.L; }
    list(i) {
      const c = this.c, ex = c.exercises.length ? c.exercises : [{ name: '', reps: 0 }];
      if (c.mode === 'cycle') return [ex[i % ex.length]];
      if (c.mode === 'circuit') return ex;
      if (c.mode === 'death') return [{ name: ex[0].name, reps: c.deathStart + c.deathInc * i }];
      return [ex[0]];
    }
    isIdle() { return this.s.status === 'ready' || this.s.status === 'done'; }
    wantsWake() { return this.s.status === 'run' || this.s.status === 'lead'; }
    stopAndSave(now) { if (!this.isIdle()) this.finishEarly(now || Date.now()); }
    inT(now) { return ck.ms(this.s.clock, now) - this.s.cur.i * this.c.L; }
    curEx() { const cur = this.s.cur; if (!cur) return null; const l = this.list(cur.i); return l[Math.min(cur.parts.length, l.length - 1)]; }
    repValue() { const e = this.curEx(); return this.s.buf !== '' ? parseInt(this.s.buf, 10) || 0 : (e && e.reps) || 0; }
    pill(now) {
      const s = this.s;
      if (s.status === 'done') return 'Intervals complete';
      if (!s.cur) return s.name;
      return `${s.status === 'paused' ? 'Paused · ' : ''}${this.c.mode === 'interval' ? 'Round' : 'Interval'} ${s.cur.i + 1}/${this.c.count} · ${C.fmtCountdown(this.c.L - this.inT(now))}`;
    }

    beginRun(at) {
      const s = this.s;
      s.status = 'run'; s.startedAt = at; s.clock = ck.new(); ck.start(s.clock, at);
      this.open(0);
      C.sound.play('go'); C.wake.on();
      this.changed();
    }
    open(i) { this.s.cur = { i, parts: [], done: false, doneMs: null }; this.s.buf = ''; this.s.flags = {}; }
    closeCur() {
      const s = this.s, cur = s.cur, c = this.c;
      if (!cur || cur.closed) return true;
      cur.closed = true;
      if (c.mode === 'interval') {
        const ex = this.list(cur.i)[0];
        const reps = s.buf !== '' ? parseInt(s.buf, 10) || 0 : ex.reps || 0;
        s.records.push({ i: cur.i, parts: ex.name ? [{ exercise: ex.name, key: C.exKey(ex.name), reps, target: ex.reps || 0, ms: c.work }] : [], workMs: c.work, restMs: cur.i === c.count - 1 ? 0 : c.rest, missed: false });
        s.buf = '';
        return true;
      }
      const ok = cur.done;
      s.records.push({ i: cur.i, parts: cur.parts, workMs: ok ? cur.doneMs : c.L, restMs: ok ? c.L - cur.doneMs : 0, missed: !ok });
      return ok;
    }
    completePart(now) {
      const s = this.s, cur = s.cur;
      if (cur.done) { C.toast('Resting — the next interval starts automatically'); return; }
      const t = this.inT(now), list = this.list(cur.i), ex = list[cur.parts.length];
      const prev = C.sum(cur.parts, (p) => p.ms);
      const reps = this.repValue();
      cur.parts.push({ exercise: ex.name || 'Work', key: C.exKey(ex.name || 'Work'), reps, target: ex.reps || 0, ms: Math.max(0, Math.round(t - prev)) });
      s.buf = '';
      if (cur.parts.length >= list.length) { cur.done = true; cur.doneMs = Math.round(t); C.sound.play('rest'); }
      this.changed();
    }
    primary(now) {
      const s = this.s;
      if (s.status === 'ready') {
        const lead = (S().emom.leadIn || 0) * 1000;
        if (lead > 0) { s.status = 'lead'; s.lead = ck.new(); ck.start(s.lead, now); s.flags = {}; C.wake.on(); this.changed(); }
        else this.beginRun(now);
        return true;
      }
      if (s.status === 'lead') { this.beginRun(now); return true; }
      if (s.status === 'paused') return this.togglePause(now);
      if (s.status !== 'run') return false;
      if (this.c.mode === 'interval') return this.togglePause(now);
      this.completePart(now);
      return true;
    }
    togglePause(now) {
      const s = this.s;
      if (s.status === 'run') { ck.pause(s.clock, now); s.status = 'paused'; C.wake.off(); this.changed(); return true; }
      if (s.status === 'paused') { ck.start(s.clock, now); s.status = 'run'; C.wake.on(); this.changed(); return true; }
      if (s.status === 'lead') { s.status = 'ready'; s.lead = ck.new(); C.wake.off(); this.changed(); return true; }
      run.close();
      return true;
    }
    skip(now) {
      const s = this.s;
      if (s.status === 'ready' || s.status === 'lead') return this.primary(now);
      if (s.status !== 'run') return false;
      const c = this.c, t = this.inT(now);
      const target = c.mode === 'interval' && t < c.work ? c.work : c.L;
      s.clock.acc += Math.max(0, target - t);
      this.tick(Date.now());
      return true;
    }
    undo() {
      const s = this.s;
      if (s.status !== 'run' || !s.cur) return false;
      if (s.buf) { s.buf = s.buf.slice(0, -1); this.paintReps(); run.persist(); return true; }
      if (s.cur.parts.length) { const p = s.cur.parts.pop(); s.cur.done = false; s.cur.doneMs = null; s.buf = String(p.reps); C.toast(`Reopened ${p.exercise}`); this.changed(); return true; }
      C.toast('Nothing to undo in this interval');
      return true;
    }
    tick(now) {
      const s = this.s, c = this.c;
      if (s.status === 'lead') {
        const rem = (S().emom.leadIn || 0) * 1000 - ck.ms(s.lead, now);
        this.beep3(rem, 'l');
        if (rem <= 0) this.beginRun(now + rem);
        return;
      }
      if (s.status !== 'run') return;
      const ms = ck.ms(s.clock, now);
      const end = this.totalMs();
      let i = Math.floor(Math.min(ms, end - 1) / c.L);
      let changed = false;
      while (s.cur.i < i) {
        const ok = this.closeCur();
        if (!ok && c.mode === 'death') { this.finish(now); return; }
        this.open(s.cur.i + 1);
        changed = true;
      }
      if (ms >= end) {
        const ok = this.closeCur();
        if (!ok && c.mode === 'death') { this.finish(now); return; }
        this.finish(now - (ms - end));
        return;
      }
      if (changed) { C.sound.play('go'); this.changed(); return; }
      const t = ms - i * c.L;
      if (c.mode === 'interval') {
        if (t < c.work) this.beep3(c.work - t, 'w');
        else {
          if (!s.flags.rest) { s.flags.rest = true; C.sound.play('rest'); this.changed(); return; }
          this.beep3(c.L - t, 'r');
        }
      } else this.beep3(c.L - t, 'i');
    }
    finishEarly(now) {
      const s = this.s;
      if (s.status === 'run' || s.status === 'paused') {
        if (s.cur && !s.cur.closed && (s.cur.parts.length || this.c.mode === 'interval')) {
          if (this.c.mode === 'interval') { const t = this.inT(now); if (t > 2000) this.closeCur(); }
          else this.closeCur();
        }
      }
      this.finish(now);
    }
    finish(at) {
      const s = this.s, c = this.c;
      if (s.status === 'done') return;
      ck.pause(s.clock, at); ck.pause(s.lead, at);
      s.status = 'done'; s.endedAt = at;
      C.wake.off();
      if (!s.records.length) { C.toast('Nothing recorded'); run.close(); return; }
      s.records.forEach((r) => r.parts.forEach((p) => { if (p.reps > 0 && p.exercise) C.store.data.lastReps[p.key] = p.reps; }));
      const sess = C.store.addSession({
        kind: c.mode === 'interval' ? 'interval' : 'emom', name: s.name, category: 'Fitness',
        start: s.startedAt, end: at, duration: ck.ms(s.clock, at), note: '', data: { mode: c.type, cfg: c, intervals: s.records },
      });
      s.sessionId = sess.id;
      C.sound.play('done');
      this.changed();
    }
    key(a) {
      const s = this.s, now = Date.now();
      if (/^\d$/.test(a)) {
        if (s.status !== 'run' || !s.cur || (s.cur.done && this.c.mode !== 'interval')) return s.status === 'run';
        typeDigit(s, +a, now); this.paintReps(); run.persist();
        return true;
      }
      switch (a) {
        case 'primary': return this.primary(now);
        case 'confirm': if (s.status === 'done') { run.close(); return true; } return this.primary(now);
        case 'next': return this.skip(now);
        case 'prev': case 'undo': return this.undo(now);
        case 'repUp': case 'repDown':
          if (s.status !== 'run' || !s.cur) return false;
          s.buf = String(Math.max(0, this.repValue() + (a === 'repUp' ? 1 : -1))); s.bufAt = 0;
          this.paintReps(); run.persist();
          return true;
        case 'pause': return this.togglePause(now);
        case 'exit':
          if (this.isIdle()) run.close();
          else if (s.status === 'run') this.togglePause(now);
          else if (s.status === 'lead') this.togglePause(now);
          return true;
        case 'finish': this.finishEarly(now); return true;
        case 'discard':
          C.confirm('Discard this session?', { ok: 'Discard', danger: true }).then((ok) => { if (ok && run.r === this) run.close(); });
          return true;
        case 'again': run.r = Emom.create(this.c); run.persist(); run.rerender(); return true;
        case 'close': run.close(); return true;
      }
      return false;
    }

    render(root) {
      const s = this.s, c = this.c;
      let body, hints = '', cls = '';
      const label = MODE_LABEL[c.type] || 'EMOM';
      if (s.status === 'ready') {
        const ex = c.exercises;
        const desc = c.mode === 'interval' ? `${c.count} rounds · ${C.fmtDur(c.work)} work / ${C.fmtDur(c.rest)} rest` :
          c.mode === 'death' ? `Start at ${c.deathStart} rep${c.deathStart > 1 ? 's' : ''}, +${c.deathInc} every minute, until you can't finish inside the minute` :
          `${c.count} × ${C.fmtDur(c.L)} · ${c.mode === 'circuit' ? 'all moves each interval' : ex.length > 1 ? 'one move per interval, alternating' : 'same move every interval'}`;
        body = `<div class="stage ready">
          <div class="eyebrow">${label}</div>
          <h1 class="hero-name">${esc(s.name)}</h1>
          <p class="muted">${esc(desc)} · ${C.fmtClock(this.totalMs())} max</p>
          ${ex.length ? `<div class="plan"><div class="plan-group">${ex.map((e, i) => `<span class="plan-i">${c.mode === 'cycle' && ex.length > 1 ? `<em>Min ${i + 1}</em> ` : ''}${esc(e.name)}${e.reps && c.mode !== 'death' ? ` <em>${e.reps} reps</em>` : ''}</span>`).join('')}</div></div>` : ''}
          <button class="btn primary xl" data-act="primary">Start ${K('primary')}</button>
          <p class="muted small">${S().emom.leadIn ? `A ${S().emom.leadIn}-second countdown runs first.` : ''}</p>
        </div>`;
        hints = `${K('primary')} start ${K('pause')} back`;
      } else if (s.status === 'lead') {
        body = `<div class="stage"><div class="eyebrow">Get ready</div><div class="lead-num mono" data-b="lead"></div><h2 class="next-name">${esc((this.list(0)[0] || {}).name || s.name)}</h2><button class="btn" data-act="primary">Start now ${K('primary')}</button></div>`;
        hints = `${K('primary')} skip countdown ${K('pause')} cancel`;
      } else if (s.status === 'done') {
        body = this.vDone();
      } else {
        const cur = s.cur, list = this.list(cur.i), ex = this.curEx();
        const isRestSeg = c.mode === 'interval' && s.flags.rest;
        cls = isRestSeg || cur.done ? 'phase-rest' : 'phase-ex';
        const next = this.list(cur.i + 1)[0];
        const work = c.mode === 'interval'
          ? `<div class="eyebrow">Round ${cur.i + 1} of ${c.count} · ${isRestSeg ? 'Rest' : 'Work'}</div>`
          : `<div class="eyebrow">${label} · Interval ${cur.i + 1} of ${c.mode === 'death' ? '∞' : c.count}</div>`;
        const partsInfo = list.length > 1 ? `<div class="strip">${list.map((e, k) => { const p = cur.parts[k]; return `<div class="chip-step ${p ? 'done' : ''} ${!p && k === cur.parts.length ? 'cur' : ''}"><span>${esc(e.name)}</span><em>${p ? `${p.reps} · ${C.fmtSet(p.ms)}` : (e.reps || '') + (e.reps ? ' reps' : '')}</em></div>`; }).join('')}</div>` : '';
        body = `<div class="stage">
          ${work}
          <div class="ring-wrap">${ring(cls === 'phase-rest' ? 'rest' : '')}<div class="ring-center"><div class="ring-time mono" data-b="rem"></div><div class="muted" data-b="sub"></div></div></div>
          ${c.mode === 'interval'
            ? `<h1 class="hero-name sm">${esc(isRestSeg ? 'Rest' : ex.name || 'Work')}</h1>${isRestSeg && cur.i + 1 < c.count ? `<div class="next-up">Up next <strong>Round ${cur.i + 2}</strong></div>` : ''}`
            : cur.done
              ? `<h1 class="hero-name sm">Rest</h1><div class="earned">Done in <b class="mono">${C.fmtSet(cur.doneMs)}</b> · rest earned <b class="mono" data-b="earned"></b></div>${cur.i + 1 < c.count || c.mode === 'death' ? `<div class="next-up">Next <strong>${esc(next.name)}</strong>${next.reps ? ` · ${next.reps} reps` : ''}</div>` : ''}`
              : `<h1 class="hero-name sm">${esc(ex.name || 'Work')}</h1>${ex.reps ? `<div class="target">Target ${ex.reps} reps</div>` : ''}`}
          ${(!cur.done && c.mode !== 'interval') || (c.mode === 'interval' && !isRestSeg && ex.name) ? `<div class="reps"><button class="round-btn" data-act="repDown" aria-label="One rep less">${C.icon('minus')}</button><div class="reps-val"><input class="reps-input mono" data-b="reps" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" title="Click and type the number of reps" aria-label="Repetitions (click to type)"><small>reps · click to type</small></div><button class="round-btn" data-act="repUp" aria-label="One rep more">${C.icon('plus')}</button></div>` : ''}
          ${c.mode === 'interval' ? '' : cur.done ? '' : `<button class="btn primary xl" data-act="primary">Done ${K('primary')}</button>`}
          ${partsInfo}
        </div>
        ${this.recordStrip()}`;
        hints = c.mode === 'interval' ? `${K('primary')} pause <span>0–9 reps</span> ${K('next')} skip segment ${K('pause')} menu` : `${K('primary')} done <span>0–9 reps</span> ${K('undo')} undo ${K('next')} skip interval ${K('pause')} pause`;
      }
      root.innerHTML = this.frame({
        title: s.name, sub: s.status === 'run' || s.status === 'paused' ? label : '', cls,
        right: s.status === 'run' || s.status === 'paused' ? `<span class="lbl">Total</span><span class="mono" data-b="total"></span>` : '',
        pause: s.status === 'run', body, hints,
        overlay: s.status === 'paused' ? this.pauseMenu(`<button class="btn lg" data-act="finish">Finish & save</button><button class="btn ghost danger-text" data-act="discard">Discard</button>`) : '',
      });
      this.bind(root);
      if (s.status !== 'done') this.bindReps(root);
      if (s.status === 'done') {
        const id = s.sessionId;
        root.oninput = C.debounce((e) => { if (e.target.dataset.note != null) C.store.updateSession(id, (x) => { x.note = e.target.value; }); }, 400);
      }
      this.paint(Date.now());
      this.paintReps();
    }
    recordStrip() {
      const r = this.s.records.slice(-14);
      if (!r.length) return '';
      return `<div class="records">${r.map((x) => `<div class="rec ${x.missed ? 'missed' : ''}" title="Interval ${x.i + 1}"><span>${x.i + 1}</span><b class="mono">${x.missed ? '—' : this.c.mode === 'interval' ? (x.parts[0] ? x.parts[0].reps || '✓' : '✓') : C.fmtSet(x.workMs)}</b></div>`).join('')}</div>`;
    }
    vDone() {
      const s = this.s, c = this.c, sess = C.store.getSession(s.sessionId);
      const recs = s.records, ok = recs.filter((r) => !r.missed);
      const reps = C.sum(recs, (r) => C.sum(r.parts, (p) => p.reps));
      const deathScore = c.mode === 'death' ? ok.length : 0;
      return `<div class="stage done">
        <div class="eyebrow">${MODE_LABEL[c.type]} complete</div>
        <h1 class="hero-name">${esc(s.name)}</h1>
        <div class="kpis">
          ${kpi('Total time', C.fmtClock(sess ? sess.duration : 0))}
          ${c.mode === 'death' ? kpi('Rounds survived', deathScore) : kpi(c.mode === 'interval' ? 'Rounds' : 'Intervals', `${ok.length}/${recs.length}`)}
          ${kpi('Total reps', reps)}
          ${c.mode !== 'interval' ? kpi('Avg work', C.fmtSet(C.stats.avg(ok.map((r) => r.workMs)))) + kpi('Avg rest earned', C.fmtSet(C.stats.avg(ok.map((r) => r.restMs)))) : kpi('Work', C.fmtClock(C.sum(recs, (r) => r.workMs)))}
        </div>
        <div class="table-wrap"><table class="tbl">
          <thead><tr><th>#</th><th>Exercise</th><th>Reps</th><th>Work</th><th>Rest</th></tr></thead>
          <tbody>${recs.map((r) => `<tr class="${r.missed ? 'missed' : ''}"><td class="mono">${r.i + 1}</td><td>${esc(r.parts.map((p) => p.exercise).join(', ') || '—')}</td><td class="mono">${r.parts.map((p) => p.reps).join(' / ') || '—'}</td><td class="mono">${r.missed ? 'missed' : C.fmtSet(r.workMs)}</td><td class="mono">${C.fmtSet(r.restMs)}</td></tr>`).join('')}</tbody>
        </table></div>
        <textarea class="note" data-note rows="2" placeholder="Notes (optional)">${esc((sess && sess.note) || '')}</textarea>
        <div class="row center"><button class="btn primary lg" data-act="close">Done ${K('confirm')}</button><button class="btn" data-act="again">${C.icon('repeat')} Again</button></div>
        <p class="muted small">Saved automatically. You can edit reps later in History.</p>
      </div>`;
    }
    paint(now) {
      const s = this.s, c = this.c;
      if (s.status === 'lead') { this.set('lead', String(Math.max(1, Math.ceil(((S().emom.leadIn || 0) * 1000 - ck.ms(s.lead, now)) / 1000)))); return; }
      if (!s.cur || s.status === 'done' || s.status === 'ready') { this.setProg(s.status === 'done' ? 1 : 0); return; }
      const ms = ck.ms(s.clock, now), t = Math.max(0, ms - s.cur.i * c.L);
      this.set('total', C.fmtClock(ms));
      this.set('ptotal', C.fmtClock(ms));
      this.setProg(ms / this.totalMs());
      if (c.mode === 'interval') {
        const inRest = t >= c.work;
        const rem = inRest ? c.L - t : c.work - t;
        this.set('rem', C.fmtCountdown(rem));
        this.set('sub', inRest ? 'rest' : 'work');
        this.setRing(inRest ? rem / c.rest : rem / c.work);
      } else {
        this.set('rem', C.fmtCountdown(c.L - t));
        this.set('sub', s.cur.done ? 'until next interval' : C.fmtClock(t) + ' elapsed');
        this.set('earned', C.fmtCountdown(c.L - t));
        this.setRing((c.L - t) / c.L);
      }
    }
    paintReps() {
      if (!this.b || !this.b.reps) return;
      this.set('reps', String(this.repValue()));
      this.b.reps.classList.toggle('typed', this.s.buf !== '');
    }
  };

  /* ======================================================================
     POMODORO
     ====================================================================== */
  run.types.pomodoro = class Pomo extends Runner {
    static create(o) {
      const r = new this({ kind: 'pomodoro', id: C.uid(), phase: 'focus', status: 'idle', clock: ck.new(), dur: 0, cycle: 0, label: o.label || '', category: o.category || 'Work', note: '', flags: {}, startedAt: null, custom: o.focusMin || null });
      r.s.dur = r.phaseDur('focus');
      return r;
    }
    phaseDur(ph) { const p = S().pomo; return (ph === 'focus' ? this.s.custom || p.focus : ph === 'short' ? p.short : p.long) * 60000; }
    title() { return this.s.label || 'Pomodoro'; }
    isIdle() { return this.s.status === 'idle' && ck.ms(this.s.clock) === 0; }
    pill(now) { const s = this.s; return `${s.status === 'paused' ? 'Paused · ' : s.status === 'idle' ? 'Ready · ' : ''}${s.phase === 'focus' ? 'Focus' : 'Break'} ${C.fmtCountdown(s.dur - ck.ms(s.clock, now))}`; }
    stopAndSave(now) { const s = this.s; if (ck.ms(s.clock, now) > 0) this.record(now, false); }
    record(at, completed) {
      const s = this.s, ms = completed ? s.dur : ck.ms(s.clock, at);
      if (ms < (s.phase === 'focus' ? 60000 : 10000)) return null;
      return C.store.addSession({
        kind: s.phase === 'focus' ? 'focus' : 'break',
        name: s.phase === 'focus' ? s.label.trim() || 'Focus' : s.phase === 'long' ? 'Long break' : 'Short break',
        category: s.phase === 'focus' ? s.category : '', start: s.startedAt || at - ms, end: at, duration: ms,
        note: s.phase === 'focus' ? s.note : '', data: { planned: s.dur, completed, phase: s.phase },
      });
    }
    complete(at, completed) {
      const s = this.s, p = S().pomo;
      const saved = this.record(at, completed);
      if (completed) C.alert('done', s.phase === 'focus' ? 'Focus session complete' : 'Break is over', s.phase === 'focus' ? 'Time for a break.' : 'Ready to focus again?');
      else if (saved) C.toast(`Saved ${C.fmtDur(saved.duration)} of ${s.phase === 'focus' ? 'focus' : 'break'}`);
      let next;
      if (s.phase === 'focus') { if (completed) s.cycle++; next = completed && s.cycle % p.every === 0 ? 'long' : 'short'; s.note = ''; }
      else next = 'focus';
      s.phase = next; s.clock = ck.new(); s.dur = this.phaseDur(next); s.flags = {}; s.startedAt = null;
      const auto = next === 'focus' ? p.autoFocus : p.autoBreak;
      if (auto && completed) { ck.start(s.clock, at); s.startedAt = at; s.status = 'run'; }
      else s.status = 'idle';
      this.changed();
    }
    tick(now) {
      const s = this.s;
      if (s.status !== 'run') return;
      const el = ck.ms(s.clock, now);
      if (el >= s.dur) this.complete(now - (el - s.dur), true);
    }
    key(a) {
      const s = this.s, now = Date.now();
      if (a.startsWith('phase:')) {
        if (s.status === 'run') return true;
        if (ck.ms(s.clock, now) > 0) this.record(now, false);
        s.phase = a.slice(6); s.clock = ck.new(); s.dur = this.phaseDur(s.phase); s.status = 'idle'; s.startedAt = null;
        this.changed();
        return true;
      }
      if (a.startsWith('cat:')) { s.category = a.slice(4); this.changed(); return true; }
      switch (a) {
        case 'primary': case 'confirm':
          if (s.status === 'idle') { if (!ck.ms(s.clock, now)) s.startedAt = now; ck.start(s.clock, now); s.status = 'run'; }
          else if (s.status === 'run') { ck.pause(s.clock, now); s.status = 'paused'; }
          else { ck.start(s.clock, now); s.status = 'run'; }
          this.changed();
          return true;
        case 'pause':
          if (s.status === 'run') { ck.pause(s.clock, now); s.status = 'paused'; this.changed(); }
          else if (s.status === 'paused') { ck.start(s.clock, now); s.status = 'run'; this.changed(); }
          else run.minimize();
          return true;
        case 'next': this.complete(now, false); return true;
        case 'reset':
          if (s.status === 'run') return false;
          s.clock = ck.new(); s.status = 'idle'; s.startedAt = null; this.changed();
          return true;
        case 'stop':
          this.stopAndSave(now); run.close();
          return true;
        case 'exit':
          if (this.isIdle()) run.close(); else run.minimize();
          return true;
        case 'minus': case 'plus':
          if (s.status === 'run') return true;
          s.dur = Math.max(60000, s.dur + (a === 'plus' ? 5 : -5) * 60000);
          if (s.phase === 'focus') s.custom = s.dur / 60000;
          this.changed();
          return true;
      }
      return false;
    }
    render(root) {
      const s = this.s, p = S().pomo, today = C.stats.today();
      const filled = s.phase === 'long' && s.cycle > 0 && s.cycle % p.every === 0 ? p.every : s.cycle % p.every;
      const dots = Array.from({ length: p.every }, (_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`).join('');
      const cats = S().categories;
      const isFocus = s.phase === 'focus';
      const body = `<div class="stage pomo">
        <div class="seg" role="tablist">${[['focus', 'Focus'], ['short', 'Short break'], ['long', 'Long break']].map(([k, l]) => `<button role="tab" aria-selected="${s.phase === k}" class="${s.phase === k ? 'on' : ''}" data-act="phase:${k}">${l}</button>`).join('')}</div>
        <div class="ring-wrap lg">${ring(isFocus ? '' : 'rest')}<div class="ring-center">
          <div class="ring-time mono" data-b="rem"></div>
          <div class="muted">${s.status === 'run' ? (isFocus ? 'Stay with it' : 'Breathe') : s.status === 'paused' ? 'Paused' : isFocus ? `${Math.round(s.dur / 60000)} min focus` : `${Math.round(s.dur / 60000)} min break`}</div>
        </div></div>
        <div class="dots" title="Pomodoros in this set">${dots}</div>
        <div class="row center">
          ${s.status !== 'run' ? `<button class="round-btn" data-act="minus" title="−5 min" aria-label="Five minutes less">${C.icon('minus')}</button>` : ''}
          <button class="btn primary xl" data-act="primary">${s.status === 'run' ? 'Pause' : s.status === 'paused' ? 'Resume' : 'Start'} ${K('primary')}</button>
          ${s.status !== 'run' ? `<button class="round-btn" data-act="plus" title="+5 min" aria-label="Five minutes more">${C.icon('plus')}</button>` : ''}
        </div>
        <div class="row center small-actions">
          <button class="btn ghost sm" data-act="next">${C.icon('skip')} Skip ${K('next')}</button>
          ${s.status !== 'run' && ck.ms(s.clock) > 0 ? `<button class="btn ghost sm" data-act="reset">Reset ${K('reset')}</button>` : ''}
          ${ck.ms(s.clock) > 0 ? `<button class="btn ghost sm" data-act="stop">${C.icon('check')} Stop & save</button>` : ''}
        </div>
        ${isFocus ? `<div class="focus-meta">
          <input class="field center" data-f="label" maxlength="80" placeholder="What are you focusing on?" value="${esc(s.label)}" aria-label="Focus label">
          <div class="chips">${cats.map((c) => `<button class="chip ${s.category === c ? 'on' : ''}" data-act="cat:${esc(c)}">${esc(c)}</button>`).join('')}</div>
          <textarea class="note" data-f="note" rows="2" placeholder="Session note (optional)">${esc(s.note)}</textarea>
        </div>` : ''}
        <div class="muted small">Today · ${C.plural(today.pomos, 'pomodoro')} · ${C.fmtHM(today.focus)} focused</div>
      </div>`;
      root.innerHTML = this.frame({
        title: 'Pomodoro', sub: s.label ? esc(s.label) : '', cls: isFocus ? 'phase-ex' : 'phase-rest', exitIcon: s.status === 'idle' && !ck.ms(s.clock) ? 'close' : 'down', exitTitle: 'Minimise (keeps running)',
        right: `<span class="lbl">Today</span><span class="mono">${C.fmtHM(today.focus)}</span>`,
        body, hints: `${K('primary')} start/pause ${K('next')} skip ${K('reset')} reset ${K('pause')} minimise`,
      });
      this.bind(root);
      root.oninput = (e) => {
        const f = e.target.dataset.f;
        if (f === 'label' || f === 'note') { s[f] = e.target.value; run.persist(); }
      };
      root.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.f === 'label') { e.preventDefault(); e.target.blur(); } };
      this.paint(Date.now());
    }
    paint(now) {
      const s = this.s, el = ck.ms(s.clock, now);
      this.set('rem', C.fmtCountdown(s.dur - el));
      this.setRing((s.dur - el) / s.dur);
      this.setProg(el / s.dur);
    }
  };

  /* ======================================================================
     STOPWATCH
     ====================================================================== */
  run.types.stopwatch = class Stopwatch extends Runner {
    static create(o) { return new this({ kind: 'stopwatch', id: C.uid(), status: 'idle', clock: ck.new(), laps: [], label: o.label || '', category: o.category || 'Personal', startedAt: null, sessionId: null }); }
    title() { return this.s.label || 'Stopwatch'; }
    isIdle() { return this.s.status === 'done' || ck.ms(this.s.clock) === 0; }
    pill(now) { return `${this.s.status === 'paused' ? 'Paused · ' : ''}${this.title()} ${C.fmtClock(ck.ms(this.s.clock, now))}`; }
    stopAndSave(now) { if (this.s.status !== 'done' && ck.ms(this.s.clock, now) >= 1000) this.save(now); }
    save(now) {
      const s = this.s;
      ck.pause(s.clock, now);
      const ms = ck.ms(s.clock, now);
      if (ms < 1000) { C.toast('Too short to save'); return; }
      const sess = C.store.addSession({ kind: 'stopwatch', name: s.label.trim() || 'Stopwatch', category: s.category, start: s.startedAt || now - ms, end: now, duration: ms, note: '', data: { laps: s.laps } });
      s.sessionId = sess.id; s.status = 'done';
      C.sound.play('done');
      this.changed();
    }
    key(a) {
      const s = this.s, now = Date.now();
      if (a.startsWith('cat:')) { s.category = a.slice(4); this.changed(); return true; }
      switch (a) {
        case 'primary':
          if (s.status === 'done') return true;
          if (s.status === 'run') { ck.pause(s.clock, now); s.status = 'paused'; }
          else { if (!s.startedAt) s.startedAt = now; ck.start(s.clock, now); s.status = 'run'; }
          this.changed();
          return true;
        case 'confirm': if (s.status === 'done') { run.close(); return true; } if (ck.ms(s.clock, now) > 0) this.save(now); return true;
        case 'lap': if (s.status === 'run') { s.laps.push(Math.round(ck.ms(s.clock, now))); this.changed(); } return true;
        case 'reset':
          if (s.status === 'run' || !ck.ms(s.clock, now) || s.status === 'done') return true;
          C.confirm('Reset the stopwatch?', { ok: 'Reset', danger: true, detail: 'This time will not be saved.' }).then((ok) => { if (ok && run.r === this) { s.clock = ck.new(); s.laps = []; s.startedAt = null; s.status = 'idle'; this.changed(); } });
          return true;
        case 'pause': if (s.status === 'run') return this.key('primary'); run.minimize(); return true;
        case 'new': run.r = Stopwatch.create({ label: s.label, category: s.category }); run.persist(); run.rerender(); return true;
        case 'exit': if (this.isIdle()) run.close(); else run.minimize(); return true;
        case 'close': run.close(); return true;
      }
      return false;
    }
    render(root) {
      const s = this.s, cats = S().categories;
      let body;
      if (s.status === 'done') {
        const sess = C.store.getSession(s.sessionId);
        body = `<div class="stage done"><div class="eyebrow">Saved</div><h1 class="hero-name">${esc(this.title())}</h1><div class="big-timer mono">${C.fmtClock(sess ? sess.duration : 0, true)}</div>
          ${s.laps.length ? `<p class="muted">${C.plural(s.laps.length, 'lap')}</p>` : ''}
          <div class="row center"><button class="btn primary lg" data-act="close">Done ${K('confirm')}</button><button class="btn" data-act="new">New stopwatch</button></div></div>`;
      } else {
        const laps = s.laps.map((l, i) => ({ i: i + 1, at: l, split: l - (s.laps[i - 1] || 0) })).reverse();
        body = `<div class="stage">
          <div class="eyebrow">Stopwatch</div>
          <input class="field center title-field" data-f="label" maxlength="80" placeholder="What are you timing?" value="${esc(s.label)}" aria-label="Label">
          <div class="big-timer xl mono" data-b="t"></div>
          <div class="row center">
            <button class="btn lg" data-act="lap" ${s.status !== 'run' ? 'disabled' : ''}>Lap ${K('lap')}</button>
            <button class="btn primary xl" data-act="primary">${s.status === 'run' ? 'Pause' : s.status === 'paused' ? 'Resume' : 'Start'} ${K('primary')}</button>
            <button class="btn lg" data-act="confirm" ${ck.ms(s.clock) ? '' : 'disabled'}>Finish ${K('confirm')}</button>
          </div>
          <div class="chips">${cats.map((c) => `<button class="chip ${s.category === c ? 'on' : ''}" data-act="cat:${esc(c)}">${esc(c)}</button>`).join('')}</div>
          ${laps.length ? `<div class="laps">${laps.map((l) => `<div><span>Lap ${l.i}</span><b class="mono">${C.fmtClock(l.split, true)}</b><em class="mono">${C.fmtClock(l.at, true)}</em></div>`).join('')}</div>` : ''}
        </div>`;
      }
      root.innerHTML = this.frame({ title: this.title(), cls: 'phase-ex', exitIcon: this.isIdle() ? 'close' : 'down', exitTitle: 'Minimise (keeps running)', body,
        hints: s.status === 'done' ? '' : `${K('primary')} start/pause ${K('lap')} lap ${K('confirm')} finish & save ${K('reset')} reset` });
      this.bind(root);
      root.oninput = (e) => { if (e.target.dataset.f === 'label') { s.label = e.target.value; run.persist(); } };
      root.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.f === 'label') { e.preventDefault(); e.target.blur(); } };
      this.paint(Date.now());
    }
    paint(now) { this.set('t', C.fmtClock(ck.ms(this.s.clock, now), true)); }
  };

  /* ======================================================================
     COUNTDOWN — type digits like a microwave: 130 = 1:30, 2500 = 25:00
     ====================================================================== */
  const fromDigits = (b) => { const p = b.padStart(6, '0'); return ((+p.slice(0, 2)) * 3600 + (+p.slice(2, 4)) * 60 + +p.slice(4, 6)) * 1000; };
  run.types.countdown = class Countdown extends Runner {
    static create(o) { return new this({ kind: 'countdown', id: C.uid(), status: 'idle', clock: ck.new(), dur: o.dur || S().countdownLast || 300000, label: o.label || '', category: o.category || 'Personal', buf: '', flags: {}, startedAt: null, sessionId: null }); }
    title() { return this.s.label || 'Countdown'; }
    isIdle() { return this.s.status === 'done' || (this.s.status === 'idle' && !ck.ms(this.s.clock)); }
    pill(now) { const s = this.s; return s.status === 'done' ? `${this.title()} done` : `${s.status === 'paused' ? 'Paused · ' : ''}${this.title()} ${C.fmtCountdown(s.dur - ck.ms(s.clock, now))}`; }
    stopAndSave(now) { if (this.s.status === 'run' || this.s.status === 'paused') this.complete(now, false); }
    complete(at, full) {
      const s = this.s;
      ck.pause(s.clock, at);
      const ms = full ? s.dur : ck.ms(s.clock, at);
      if (ms >= 1000) {
        const sess = C.store.addSession({ kind: 'countdown', name: s.label.trim() || 'Countdown', category: s.category, start: s.startedAt || at - ms, end: at, duration: ms, note: '', data: { planned: s.dur, completed: !!full } });
        s.sessionId = sess.id;
      }
      s.status = 'done';
      if (full) C.alert('done', 'Time’s up', this.title());
      else C.sound.play('done');
      this.changed();
    }
    tick(now) {
      const s = this.s;
      if (s.status !== 'run') return;
      const rem = s.dur - ck.ms(s.clock, now);
      this.beep3(rem, 'c');
      if (rem <= 0) this.complete(now + rem, true);
    }
    start(now) {
      const s = this.s;
      if (s.dur < 1000) { C.toast('Set a duration first'); return; }
      s.buf = ''; S().countdownLast = s.dur; C.store.save();
      if (!s.startedAt) s.startedAt = now;
      ck.start(s.clock, now); s.status = 'run'; s.flags = {};
      this.changed();
    }
    key(a) {
      const s = this.s, now = Date.now();
      if (a.startsWith('cat:')) { s.category = a.slice(4); this.changed(); return true; }
      if (a.startsWith('set:')) { if (s.status === 'idle') { s.dur = +a.slice(4); s.buf = ''; s.clock = ck.new(); this.changed(); } return true; }
      if (/^\d$/.test(a)) {
        if (s.status !== 'idle' || ck.ms(s.clock)) return true;
        s.buf = (s.buf + a).replace(/^0+/, '').slice(0, 6);
        s.dur = fromDigits(s.buf || '0');
        this.paint(now); run.persist();
        return true;
      }
      switch (a) {
        case 'primary':
          if (s.status === 'idle') this.start(now);
          else if (s.status === 'run') { ck.pause(s.clock, now); s.status = 'paused'; this.changed(); }
          else if (s.status === 'paused') { ck.start(s.clock, now); s.status = 'run'; this.changed(); }
          else if (s.status === 'done') this.key('restart');
          return true;
        case 'confirm':
          if (s.status === 'idle') this.start(now);
          else if (s.status === 'done') run.close();
          else this.complete(now, false);
          return true;
        case 'undo': case 'prev':
          if (s.status === 'idle' && s.buf) { s.buf = s.buf.slice(0, -1); s.dur = fromDigits(s.buf || '0'); this.paint(now); run.persist(); }
          return true;
        case 'reset': case 'restart':
          if (s.status === 'run') return true;
          s.clock = ck.new(); s.status = 'idle'; s.startedAt = null; s.sessionId = null; s.flags = {};
          if (a === 'restart') this.start(now); else this.changed();
          return true;
        case 'plus1': s.dur = 60000; s.clock = ck.new(); s.startedAt = null; s.sessionId = null; this.start(now); return true;
        case 'pause': if (s.status === 'run') return this.key('primary'); run.minimize(); return true;
        case 'exit': if (this.isIdle()) run.close(); else run.minimize(); return true;
        case 'close': run.close(); return true;
      }
      return false;
    }
    render(root) {
      const s = this.s, cats = S().categories;
      const presets = [1, 3, 5, 10, 15, 20, 25, 30, 45, 60];
      let body;
      if (s.status === 'done') {
        const sess = s.sessionId && C.store.getSession(s.sessionId);
        body = `<div class="stage done"><div class="eyebrow">Time’s up</div><h1 class="hero-name">${esc(this.title())}</h1>
          <div class="big-timer mono">${C.fmtClock(sess ? sess.duration : 0)}</div><p class="muted">${sess ? 'Saved to your history.' : ''}</p>
          <div class="row center"><button class="btn primary lg" data-act="close">Done ${K('confirm')}</button><button class="btn" data-act="restart">${C.icon('repeat')} Again ${K('primary')}</button><button class="btn" data-act="plus1">+1 min</button></div></div>`;
      } else {
        const idle = s.status === 'idle' && !ck.ms(s.clock);
        body = `<div class="stage">
          <div class="eyebrow">Countdown</div>
          <input class="field center title-field" data-f="label" maxlength="80" placeholder="What is this for?" value="${esc(s.label)}" aria-label="Label">
          <div class="ring-wrap lg">${ring('')}<div class="ring-center"><div class="ring-time mono ${idle ? 'editable' : ''}" data-b="rem"></div><div class="muted">${idle ? 'type digits · 130 = 1:30' : s.status === 'paused' ? 'Paused' : 'remaining'}</div></div></div>
          ${idle ? `<div class="chips">${presets.map((m) => `<button class="chip ${s.dur === m * 60000 ? 'on' : ''}" data-act="set:${m * 60000}">${m}m</button>`).join('')}</div>` : ''}
          <div class="row center">
            <button class="btn primary xl" data-act="primary">${s.status === 'run' ? 'Pause' : s.status === 'paused' ? 'Resume' : 'Start'} ${K('primary')}</button>
            ${!idle ? `<button class="btn lg" data-act="confirm">Finish ${K('confirm')}</button>` : ''}
            ${s.status === 'paused' ? `<button class="btn ghost" data-act="reset">Reset ${K('reset')}</button>` : ''}
          </div>
          <div class="chips">${cats.map((c) => `<button class="chip ${s.category === c ? 'on' : ''}" data-act="cat:${esc(c)}">${esc(c)}</button>`).join('')}</div>
        </div>`;
      }
      root.innerHTML = this.frame({ title: this.title(), cls: 'phase-ex', exitIcon: this.isIdle() ? 'close' : 'down', exitTitle: 'Minimise (keeps running)', body,
        hints: s.status === 'done' ? '' : `<span>0–9 set time</span> ${K('primary')} start/pause ${K('confirm')} finish early ${K('reset')} reset` });
      this.bind(root);
      root.oninput = (e) => { if (e.target.dataset.f === 'label') { s.label = e.target.value; run.persist(); } };
      root.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.f === 'label') { e.preventDefault(); e.target.blur(); } };
      this.paint(Date.now());
    }
    paint(now) {
      const s = this.s, el = ck.ms(s.clock, now);
      this.set('rem', C.fmtCountdown(s.dur - el));
      this.setRing(s.status === 'idle' && !el ? 1 : (s.dur - el) / s.dur);
      this.setProg(s.dur ? el / s.dur : 0);
    }
  };
})();
