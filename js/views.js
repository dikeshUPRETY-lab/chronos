/* Chronos — pages: Today, Workouts, Routine editor, Intervals, Progress, History, Settings. */
(function () {
  'use strict';
  const C = window.C, esc = C.esc;
  const S = () => C.store.data.settings;
  const V = (C.views = {});
  const KIND = {
    workout: { label: 'Workout', icon: 'dumbbell' }, emom: { label: 'EMOM', icon: 'bolt' }, interval: { label: 'Intervals', icon: 'interval' },
    focus: { label: 'Focus', icon: 'focus' }, break: { label: 'Break', icon: 'focus' }, stopwatch: { label: 'Stopwatch', icon: 'stopwatch' }, countdown: { label: 'Countdown', icon: 'timer' },
  };
  C.KIND = KIND;
  const kpi = C.kpi;

  /* ======================================================================
     Quick-start parser: "Read for 30 minutes", "Push-ups 12 reps", "EMOM 10 min 8 burpees", "Tabata"
     ====================================================================== */
  const CAT_HINTS = [
    [/\b(read|reading|book)\b/, 'Reading'], [/\b(study|learn|revise|course|homework|exam)\b/, 'Study'],
    [/\b(work|email|code|coding|write|writing|meeting|project|report)\b/, 'Work'],
    [/\b(run|walk|yoga|stretch|plank|push|squat|burpee|workout|gym|bike|cardio|abs|pull|lunge)\b/, 'Fitness'],
  ];
  function guessCat(t) {
    for (const [re, c] of CAT_HINTS) if (re.test(t) && S().categories.includes(c)) return c;
    return S().categories.includes('Personal') ? 'Personal' : S().categories[0] || '';
  }
  function cleanName(text) {
    return C.cap(text
      .replace(/\d+(?:[.:]\d+)?\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|reps?|repetitions?|rounds?|sets?|x)?\b/gi, ' ')
      .replace(/\b(for|timer|countdown|start|stopwatch|track|tracking|pomodoro|focus|on|off|rest|every|with|emom|e2mom|e3mom|death by|tabata|intervals?|of|and|then)\b/gi, ' ')
      .replace(/[^\p{L}\p{N}\s\-']/gu, ' ').replace(/\s+/g, ' ').trim());
  }
  C.parseQuick = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return null;
    const t = text.toLowerCase();
    const n = (re) => { const m = t.match(re); return m ? +m[1] : null; };
    const durs = [];
    t.replace(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g, (_, v, u) => durs.push(+v * (u[0] === 'h' ? 3600000 : u[0] === 'm' ? 60000 : 1000)));
    const mmss = t.match(/\b(\d{1,2}):(\d{2})\b/);
    if (mmss) durs.push((+mmss[1] * 60 + +mmss[2]) * 1000);
    const rounds = n(/(\d+)\s*(?:x|rounds?|sets?)\b/) || n(/\bx\s*(\d+)\b/);
    const reps = n(/(\d+)\s*(?:reps?|repetitions?)\b/);
    const name = cleanName(text);
    const restM = t.match(/rest\s*(\d+)\s*(s|sec|secs|seconds|m|min|mins|minutes)?/);
    const rest = restM ? +restM[1] * (restM[2] && restM[2][0] === 'm' ? 60 : 1) : null;
    // The rep count is usually a bare number next to the move: "emom 10 min 8 burpees"
    const bareReps = () => { const m = t.replace(/(\d+)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|x|rounds?|sets?)\b/g, '').match(/\b(\d+)\b/); return m ? +m[1] : null; };

    if (/\btabata\b/.test(t)) return { kind: 'emom', cfg: C.emomCfg({ type: 'custom', work: 20, rest: 10, rounds: rounds || 8, exercises: name ? [{ name, reps: 0 }] : [] }), desc: `Tabata · 20s work / 10s rest × ${rounds || 8}` };
    const iv = t.match(/(\d+)\s*(?:s|sec|secs)?\s*(?:on|work)\s*[\/,]?\s*(\d+)\s*(?:s|sec|secs)?\s*(?:off|rest)/) || (/(interval|hiit)/.test(t) && t.match(/(\d+)\s*\/\s*(\d+)/));
    if (iv) return { kind: 'emom', cfg: C.emomCfg({ type: 'custom', work: +iv[1], rest: +iv[2], rounds: rounds || 8, exercises: name ? [{ name, reps: 0 }] : [] }), desc: `Intervals · ${iv[1]}s work / ${iv[2]}s rest × ${rounds || 8}` };
    if (/\bdeath\s*by\b/.test(t)) return { kind: 'emom', cfg: C.emomCfg({ type: 'death', exercises: [{ name: name || 'Burpees' }], deathStart: 1, deathInc: 1, minutes: 30 }), desc: `Death by ${name || 'Burpees'} · +1 rep every minute` };
    const ek = t.match(/\be([23])mom\b/);
    if (ek) {
      const k = +ek[1], r = rounds || (durs[0] ? Math.max(1, Math.round(durs[0] / 60000 / k)) : 5), rp = reps || bareReps() || 10;
      return { kind: 'emom', cfg: C.emomCfg({ type: 'e' + k + 'mom', rounds: r, exercises: [{ name: name || 'Exercise', reps: rp }] }), desc: `E${k}MOM · ${name || 'Exercise'} ${rp} reps · ${r} rounds (${r * k} min)` };
    }
    if (/\bemom\b/.test(t)) {
      const mins = durs[0] ? Math.max(1, Math.round(durs[0] / 60000)) : rounds || 10, rp = reps || bareReps() || 10;
      return { kind: 'emom', cfg: C.emomCfg({ type: 'emom', minutes: mins, exercises: [{ name: name || 'Exercise', reps: rp }] }), desc: `EMOM · ${name || 'Exercise'} ${rp} reps every minute for ${mins} min` };
    }
    if (/\b(pomodoro|focus|deep work)\b/.test(t)) {
      const m = durs[0] ? Math.round(durs[0] / 60000) : null;
      return { kind: 'pomodoro', cfg: { label: name, focusMin: m, category: guessCat(t), autostart: true }, desc: `Pomodoro · ${m || S().pomo.focus} min focus${name ? ' · ' + name : ''}` };
    }
    if (/\bstopwatch\b/.test(t)) return { kind: 'stopwatch', cfg: { label: name, category: guessCat(t), autostart: true }, desc: `Stopwatch${name ? ' · ' + name : ''}` };
    if (reps != null) {
      const r = rounds || 1, ex = name || 'Exercise';
      const routine = { id: null, name: ex, category: 'Fitness', warmup: [], exercises: [C.store.newExercise(ex, reps)], rounds: r, restRound: rest != null ? rest : r > 1 ? 60 : 0, restEx: 0 };
      return { kind: 'workout', cfg: routine, desc: `Workout · ${ex} · ${reps} reps${r > 1 ? ` × ${r} rounds · ${routine.restRound}s rest` : ''}`, canSave: true };
    }
    if (durs.length) {
      const d = durs[0];
      return { kind: 'countdown', cfg: { dur: d, label: name, category: guessCat(t), autostart: true }, desc: `Countdown · ${C.fmtClock(d)}${name ? ' · ' + name : ''} · ${guessCat(t)}` };
    }
    return { kind: 'stopwatch', cfg: { label: name || C.cap(text), category: guessCat(t), autostart: true }, desc: `Stopwatch · ${name || text} · ${guessCat(t)}` };
  };

  function startQuick(q) {
    if (!q) return;
    C.run.start(q.kind, q.cfg);
  }

  /* Repeat a past session with the same configuration */
  C.repeatSession = (s) => {
    if (s.kind === 'workout') {
      const r = (s.routineId && C.store.routine(s.routineId)) || (s.data && s.data.routine);
      if (r) return C.run.start('workout', r);
    }
    if ((s.kind === 'emom' || s.kind === 'interval') && s.data && s.data.cfg) return C.run.start('emom', s.data.cfg);
    if (s.kind === 'focus' || s.kind === 'break') return C.run.start('pomodoro', { label: s.kind === 'focus' ? s.name : '', category: s.category, autostart: true });
    if (s.kind === 'countdown') return C.run.start('countdown', { dur: (s.data && s.data.planned) || s.duration, label: s.name === 'Countdown' ? '' : s.name, category: s.category, autostart: true });
    return C.run.start('stopwatch', { label: s.name === 'Stopwatch' ? '' : s.name, category: s.category, autostart: true });
  };

  const sessionRow = (s, actions) => {
    const k = KIND[s.kind] || KIND.stopwatch;
    let meta = k.label;
    if (C.stats.isTraining(s)) { const w = C.stats.workoutSummary(s); meta += ` · ${w.reps} reps`; }
    if (s.category && !C.stats.isTraining(s)) meta += ' · ' + s.category;
    return `<div class="srow" data-sid="${s.id}">
      <span class="srow-ic k-${s.kind}">${C.icon(k.icon)}</span>
      <div class="srow-main"><strong>${esc(s.name || k.label)}</strong><span>${esc(meta)} · ${esc(C.ago(s.start))}</span></div>
      <span class="srow-dur mono">${C.fmtClock(s.duration)}</span>
      ${actions || ''}
    </div>`;
  };

  /* ======================================================================
     TODAY (home)
     ====================================================================== */
  V.home = (root) => {
    const d = C.store.data, now = Date.now(), today = C.stats.today(), week = C.stats.week(), streak = C.stats.streak();
    const g = S().goals;
    const routines = d.routines.slice().sort((a, b) => C.stats.lastDone(b.id) - C.stats.lastDone(a.id) || b.updatedAt - a.updatedAt);
    const main = routines[0];
    const recent = d.sessions.filter((s) => s.kind !== 'break').slice(-6).reverse();
    const hour = new Date().getHours();
    const greet = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const tiles = [
      ['pomodoro', 'focus', 'Pomodoro', `${S().pomo.focus} min focus`, 'P'],
      ['workout', 'dumbbell', 'Workout', C.plural(d.routines.length, 'routine'), 'W'],
      ['emom', 'bolt', 'EMOM', 'Every minute', 'E'],
      ['interval', 'interval', 'Intervals', 'Work / rest', 'I'],
      ['stopwatch', 'stopwatch', 'Stopwatch', 'Count up', 'S'],
      ['countdown', 'timer', 'Countdown', C.fmtClock(S().countdownLast), 'C'],
    ];
    const focusPct = g.focusMin ? Math.min(1, today.focus / (g.focusMin * 60000)) : 0;
    const woPct = g.workoutsWeek ? Math.min(1, week.workouts / g.workoutsWeek) : 0;
    root.innerHTML = `<div class="page home">
      <section class="hero">
        <div>
          <div class="eyebrow">${esc(C.fmtDate(now))}</div>
          <h1>${greet}.</h1>
          <p class="muted">${today.count ? `${C.fmtHM(today.total)} tracked today across ${C.plural(today.count, 'session')}.` : 'Nothing tracked yet today. Start something small.'}</p>
        </div>
        <div class="hero-stat"><span class="mono">${C.fmtHM(today.total)}</span><small>today</small></div>
      </section>

      ${!d.welcomeDone ? `<section class="card welcome">
        <div class="card-head"><h3>Welcome to Chronos</h3><button class="btn ghost sm" data-a="welcomeDone">Got it</button></div>
        <ol class="welcome-steps">
          <li><b>Type what you’re doing</b> in the box below — “Read for 30 minutes”, “Squats 15 reps 3 rounds” — and press Enter.</li>
          <li><b>In a workout</b>, type your reps with the number keys and press <kbd>Space</kbd> when you finish. Timing, rounds and rest are recorded for you.</li>
          <li><b>Press <kbd>?</kbd></b> anytime to see every keyboard shortcut. Your data stays on this device.</li>
        </ol>
      </section>` : ''}
      ${d.sessions.length >= 3 && now - (d.lastBackup || 0) > 7 * 864e5 && now - (d.backupNudgeAt || 0) > 3 * 864e5 ? `<section class="nudge">
        ${C.icon('download')}<span><b>Back up your progress.</b> ${d.lastBackup ? 'Last backup ' + esc(C.ago(d.lastBackup).toLowerCase()) + '.' : 'You haven’t made a backup yet.'} Your data lives only in this browser.</span>
        <button class="btn sm primary" data-a="backupNow">Download backup</button><button class="btn sm ghost" data-a="backupLater">Later</button>
      </section>` : ''}

      <section class="quick">
        <label class="quick-box">${C.icon('bolt')}
          <input id="quick" autocomplete="off" spellcheck="false" placeholder="What are you doing?  e.g. “Read for 30 minutes” or “Push-ups 12 reps”" aria-label="Quick start">
          <kbd>/</kbd>
        </label>
        <div class="quick-sug" id="quickSug" hidden></div>
      </section>

      ${main ? `<section class="primary-cta">
        <div><div class="eyebrow">Your workout</div><strong>${esc(main.name)}</strong><span class="muted">${C.plural(main.exercises.length, 'exercise')} · ${C.plural(main.rounds, 'round')}${C.stats.lastDone(main.id) ? ' · last done: ' + esc(C.ago(C.stats.lastDone(main.id))) : ''}</span></div>
        <button class="btn primary lg" data-a="startRoutine" data-id="${main.id}">${C.icon('play')} Start</button>
      </section>` : ''}

      <section class="tiles">${tiles.map(([k, ic, n, sub, key]) => `<button class="tile" data-a="tile" data-k="${k}"><span class="tile-ic">${C.icon(ic)}</span><strong>${n}</strong><span class="muted">${esc(sub)}</span><kbd>${key}</kbd></button>`).join('')}</section>

      <section class="grid2">
        <div class="card">
          <h3>Today’s progress</h3>
          <div class="goal"><div class="goal-top"><span>Focus</span><span class="mono">${C.fmtHM(today.focus)} / ${C.fmtHM(g.focusMin * 60000)}</span></div><div class="meter"><i style="width:${(focusPct * 100).toFixed(1)}%"></i></div></div>
          <div class="goal"><div class="goal-top"><span>Workouts this week</span><span class="mono">${week.workouts} / ${g.workoutsWeek}</span></div><div class="meter alt"><i style="width:${(woPct * 100).toFixed(1)}%"></i></div></div>
          <div class="mini-stats">
            <div><b class="mono">${today.pomos}</b><span>pomodoros</span></div>
            <div><b class="mono">${today.reps}</b><span>reps today</span></div>
            <div><b class="mono">${streak}</b><span>day streak</span></div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Recent</h3>${recent.length ? '<a href="#/history" class="link">History</a>' : ''}</div>
          ${recent.length ? `<div class="slist">${recent.map((s) => sessionRow(s, `<button class="icon-btn sm" data-a="repeat" data-sid="${s.id}" title="Start again" aria-label="Start again">${C.icon('repeat')}</button>`)).join('')}</div>` : '<p class="muted empty">Your sessions will appear here automatically.</p>'}
        </div>
      </section>
    </div>`;

    const input = C.$('#quick', root), sug = C.$('#quickSug', root);
    let current = null;
    const show = () => {
      current = C.parseQuick(input.value);
      if (!current) { sug.hidden = true; return; }
      sug.hidden = false;
      sug.innerHTML = `<div class="sug-text">${C.icon((KIND[current.kind === 'pomodoro' ? 'focus' : current.kind] || KIND.emom).icon)}<span>${esc(current.desc)}</span></div>
        <div class="row">${current.canSave ? '<button class="btn sm" data-a="saveQuick">Save as routine</button>' : ''}<button class="btn primary sm" data-a="goQuick">Start <kbd>Enter</kbd></button></div>`;
    };
    input.addEventListener('input', show);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && current) { e.preventDefault(); startQuick(current); }
      if (e.key === 'Escape') { input.value = ''; show(); input.blur(); }
    });
    root.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'goQuick') startQuick(current);
      if (act === 'saveQuick' && current) {
        const r = Object.assign(C.store.newRoutine(), current.cfg, { id: C.uid(), createdAt: Date.now() });
        C.store.upsertRoutine(r);
        location.hash = '#/workout/' + r.id;
      }
      if (act === 'tile') V.openTile(a.dataset.k);
      if (act === 'startRoutine') { const r = C.store.routine(a.dataset.id); if (r) C.run.start('workout', r); }
      if (act === 'repeat') { const s = C.store.getSession(a.dataset.sid); if (s) C.repeatSession(s); }
      if (act === 'welcomeDone') { d.welcomeDone = true; C.store.save(); C.app.render(); }
      if (act === 'backupNow') { C.exporter.downloadBackup(); C.toast('Backup downloaded'); C.app.render(); }
      if (act === 'backupLater') { d.backupNudgeAt = Date.now(); C.store.save(); C.app.render(); }
    };
    C.app.viewKey = (k) => {
      if (k === '/') { input.focus(); return true; }
      const map = { p: 'pomodoro', w: 'workout', e: 'emom', i: 'interval', s: 'stopwatch', c: 'countdown' };
      if (map[k]) { V.openTile(map[k]); return true; }
      if (k === 'Enter' && main) { C.run.start('workout', main); return true; }
      return false;
    };
  };
  V.openTile = (k) => {
    if (k === 'pomodoro') C.run.start('pomodoro', {});
    else if (k === 'stopwatch') C.run.start('stopwatch', {});
    else if (k === 'countdown') C.run.start('countdown', {});
    else if (k === 'workout') location.hash = '#/workouts';
    else if (k === 'emom') location.hash = '#/emom';
    else if (k === 'interval') location.hash = '#/emom?type=custom';
  };

  /* ======================================================================
     WORKOUTS — routine list
     ====================================================================== */
  V.workouts = (root) => {
    const rs = C.store.data.routines;
    const est = (r) => Math.max(1, Math.round(((r.warmup || []).reduce((a, w) => a + (w.dur || 30), 0) + r.rounds * (r.exercises || []).reduce((a, e) => a + (e.dur || 40) + (r.restEx || 0), 0) + Math.max(0, r.rounds - 1) * (r.restRound || 0)) / 60));
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Workouts</h1><p class="muted">Your routines. Press a number key to start one.</p></div>
        <button class="btn primary" data-a="new">${C.icon('plus')} New routine</button></div>
      ${rs.length ? `<div class="routine-grid">${rs.map((r, i) => {
        const last = C.stats.lastDone(r.id);
        return `<article class="routine card">
          <div class="routine-top"><kbd>${i + 1 <= 9 ? i + 1 : ''}</kbd><span class="muted small">${last ? 'Last done: ' + esc(C.ago(last)) : 'Not done yet'}</span></div>
          <h3>${esc(r.name)}</h3>
          <p class="muted">${C.plural((r.exercises || []).length, 'exercise')} · ${C.plural(r.rounds, 'round')} · ${r.targetMin ? `target ${C.repsTarget(r.targetMin, r.targetMax)} min` : `~${est(r)} min`}</p>
          <div class="ex-tags">${(r.exercises || []).slice(0, 6).map((e) => `<span>${esc(e.name)}${e.reps ? ` <em>${C.repsTarget(e.reps, e.repsMax)}</em>` : ''}</span>`).join('')}</div>
          <div class="row">
            <button class="btn primary" data-a="start" data-id="${r.id}">${C.icon('play')} Start</button>
            <a class="btn ghost" href="#/workout/${r.id}">${C.icon('edit')} Edit</a>
            <button class="icon-btn" data-a="dup" data-id="${r.id}" title="Duplicate" aria-label="Duplicate">${C.icon('copy')}</button>
          </div>
        </article>`;
      }).join('')}</div>` : `<div class="empty-state card"><h3>No routines yet</h3><p class="muted">Create your own workout: any exercises, reps, rounds and rest.</p><button class="btn primary" data-a="new">Create a routine</button></div>`}
      <p class="muted small center">Tip: on the Today screen, type “Squats 15 reps 3 rounds” to start a quick workout.</p>
    </div>`;
    root.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      if (a.dataset.a === 'new') { const r = C.store.newRoutine(); C.store.upsertRoutine(r); location.hash = '#/workout/' + r.id + '?new=1'; }
      if (a.dataset.a === 'start') C.run.start('workout', C.store.routine(a.dataset.id));
      if (a.dataset.a === 'dup') {
        const src = C.store.routine(a.dataset.id), r = JSON.parse(JSON.stringify(src));
        r.id = C.uid(); r.name = src.name + ' (copy)'; r.createdAt = Date.now();
        C.store.upsertRoutine(r); C.toast('Duplicated'); C.app.render();
      }
    };
    C.app.viewKey = (k) => {
      if (/^[1-9]$/.test(k) && rs[+k - 1]) { C.run.start('workout', rs[+k - 1]); return true; }
      if (k === 'n') { root.querySelector('[data-a="new"]').click(); return true; }
      return false;
    };
  };

  /* ======================================================================
     ROUTINE EDITOR — autosaves every keystroke
     ====================================================================== */
  const repsField = (e) => C.repsTarget(e.reps, e.repsMax);
  const durField = (sec) => (sec ? (sec < 60 ? sec + 's' : C.fmtClock(sec * 1000)) : '');
  const parseReps = (v) => {
    const m = String(v || '').match(/(\d+)\s*(?:[-–—to]+\s*(\d+))?/);
    if (!m) return { reps: 0, repsMax: 0 };
    const a = +m[1], b = m[2] ? +m[2] : 0;
    return { reps: a, repsMax: b > a ? b : 0 };
  };
  V.editor = (root, params, q) => {
    const r = C.store.routine(params[0]);
    if (!r) { location.replace('#/workouts'); return; }
    r.warmup = r.warmup || []; r.exercises = r.exercises || [];
    const names = C.stats.exerciseNames();
    const flash = () => { const el = C.$('#saved', root); if (el) { el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 1200); } };
    const save = C.debounce(() => { C.store.upsertRoutine(r); flash(); }, 250);
    const row = (list, e, i, n) => `<div class="erow" data-list="${list}" data-i="${i}">
      <span class="erow-n mono">${i + 1}</span>
      <input class="field" data-f="name" value="${esc(e.name)}" placeholder="Exercise name" list="exNames" aria-label="Name">
      ${list === 'exercises' ? `<input class="field sm mono" data-f="reps" value="${esc(repsField(e))}" placeholder="reps" inputmode="numeric" aria-label="Target reps (e.g. 10-15)" title="Target reps, e.g. 12 or 10-15">` : ''}
      <input class="field sm mono" data-f="dur" value="${esc(durField(e.dur))}" placeholder="${list === 'warmup' ? 'time' : 'time?'}" aria-label="Duration (e.g. 30s or 1:00)" title="Optional duration, e.g. 30s or 1:00">
      <span class="erow-actions">
        <button class="icon-btn sm" data-a="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${C.icon('up')}</button>
        <button class="icon-btn sm" data-a="down" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">${C.icon('down')}</button>
        <button class="icon-btn sm danger-text" data-a="del" aria-label="Delete">${C.icon('trash')}</button>
      </span>
    </div>`;
    const stepper = (f, label, val, unit, step, min) => `<div class="stepper"><span class="stepper-l">${label}</span>
      <div class="stepper-c"><button class="round-btn sm" data-a="step" data-f="${f}" data-d="${-step}" data-min="${min}" aria-label="Decrease ${label}">${C.icon('minus')}</button>
      <input class="field sm mono center" data-f="${f}" value="${val}" inputmode="numeric" aria-label="${label}">
      <button class="round-btn sm" data-a="step" data-f="${f}" data-d="${step}" data-min="${min}" aria-label="Increase ${label}">${C.icon('plus')}</button></div><span class="muted small">${unit}</span></div>`;
    const draw = (focusSel) => {
      root.innerHTML = `<div class="page narrow">
        <div class="page-head"><a href="#/workouts" class="back">${C.icon('left')} Workouts</a><span class="saved" id="saved">${C.icon('check')} Saved</span></div>
        <input class="title-input" data-f="rname" value="${esc(r.name)}" placeholder="Routine name" aria-label="Routine name">
        <section class="card">
          <div class="card-head"><h3>Warm-up <span class="muted small">optional</span></h3></div>
          <div class="erows">${r.warmup.map((e, i) => row('warmup', e, i, r.warmup.length)).join('') || '<p class="muted small">No warm-up. Add moves with an optional time (e.g. 30s) — timed moves advance automatically.</p>'}</div>
          <input class="field add" data-add="warmup" placeholder="+ Add warm-up move and press Enter" list="exNames">
        </section>
        <section class="card">
          <div class="card-head"><h3>Exercises</h3><span class="muted small">reps: 12 or 10-15 · time optional</span></div>
          <div class="erows">${r.exercises.map((e, i) => row('exercises', e, i, r.exercises.length)).join('') || '<p class="muted small">Add your first exercise below.</p>'}</div>
          <input class="field add" data-add="exercises" placeholder="+ Add exercise (e.g. “Push-ups 12”) and press Enter" list="exNames">
        </section>
        <section class="card steppers">
          ${stepper('rounds', 'Rounds', r.rounds, '', 1, 1)}
          ${stepper('restRound', 'Rest between rounds', r.restRound, 'seconds', 15, 0)}
          ${stepper('restEx', 'Rest between exercises', r.restEx, 'seconds', 5, 0)}
        </section>
        <section class="card">
          <label class="switch-row"><span><strong>Target time</strong><small>Optional. Type minutes, e.g. 25 or 25-30. You hear a chime when you reach it.</small></span>
            <span class="num-c"><input class="field sm mono center" data-f="target" value="${esc(C.repsTarget(r.targetMin, r.targetMax))}" placeholder="—" inputmode="numeric" aria-label="Target time in minutes"><em>min</em></span></label>
          <label class="switch-row"><span><strong>Add rounds until the target</strong><small>Repeats your exercises (with rest) until the minimum time is reached. Finish any time with Esc.</small></span>
            <input type="checkbox" class="switch" data-f="fill" ${r.fill ? 'checked' : ''} ${r.targetMin ? '' : 'disabled'}></label>
        </section>
        <datalist id="exNames">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <div class="row between">
          <button class="btn ghost danger-text" data-a="delRoutine">${C.icon('trash')} Delete routine</button>
          <button class="btn primary lg" data-a="start" ${r.exercises.length ? '' : 'disabled'}>${C.icon('play')} Start workout</button>
        </div>
      </div>`;
      if (focusSel) { const el = root.querySelector(focusSel); if (el) el.focus(); }
    };
    draw(q.get('new') ? '[data-f="rname"]' : null);
    if (q.get('new')) { const t = root.querySelector('[data-f="rname"]'); if (t) t.select(); }

    root.oninput = (e) => {
      const el = e.target, f = el.dataset.f;
      if (f === 'rname') { r.name = el.value; return save(); }
      if (f === 'target') {
        const t = parseReps(el.value);
        r.targetMin = Math.min(t.reps, 600); r.targetMax = Math.min(t.repsMax, 600);
        const fill = root.querySelector('[data-f="fill"]');
        if (fill) fill.disabled = !r.targetMin;
        return save();
      }
      if (f === 'fill') { r.fill = el.checked; return save(); }
      if (['rounds', 'restRound', 'restEx'].includes(f)) { r[f] = Math.max(f === 'rounds' ? 1 : 0, parseInt(el.value, 10) || 0); return save(); }
      const rowEl = el.closest('.erow');
      if (!rowEl) return;
      const item = r[rowEl.dataset.list][+rowEl.dataset.i];
      if (f === 'name') item.name = el.value;
      if (f === 'reps') Object.assign(item, parseReps(el.value));
      if (f === 'dur') item.dur = Math.round(C.parseDuration(el.value, 's') / 1000);
      save();
    };
    root.onchange = (e) => {
      const f = e.target.dataset.f;
      if (f === 'target') { e.target.value = C.repsTarget(r.targetMin, r.targetMax); return; }
      if (f === 'reps' || f === 'dur' || ['rounds', 'restRound', 'restEx'].includes(f)) {
        const rowEl = e.target.closest('.erow');
        if (rowEl) { const item = r[rowEl.dataset.list][+rowEl.dataset.i]; e.target.value = f === 'reps' ? repsField(item) : durField(item.dur); }
        else e.target.value = r[f];
      }
    };
    root.onkeydown = (e) => {
      const list = e.target.dataset.add;
      if (e.key === 'Enter' && list) {
        e.preventDefault();
        const v = e.target.value.trim();
        if (!v) return;
        // "Push-ups 12" / "Push-ups 10-15" / "Plank 45s"
        const m = v.match(/^(.*?)\s+(\d+(?:\s*[-–]\s*\d+)?)\s*(reps?)?$/i);
        const dm = v.match(/^(.*?)\s+(\d+\s*(?:s|sec|m|min)|\d+:\d{2})$/i);
        const item = C.store.newExercise(v);
        if (dm) { item.name = dm[1]; item.dur = Math.round(C.parseDuration(dm[2], 's') / 1000); }
        else if (m && list === 'exercises') { item.name = m[1]; Object.assign(item, parseReps(m[2])); }
        else if (list === 'exercises') { const lr = C.store.data.lastReps[C.exKey(v)]; if (lr) item.reps = lr; }
        r[list].push(item);
        C.store.upsertRoutine(r); flash();
        draw(`[data-add="${list}"]`);
      }
      if (e.key === 'Enter' && e.target.dataset.f && !list) { e.preventDefault(); e.target.blur(); }
    };
    root.onclick = async (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a, rowEl = a.closest('.erow');
      if (rowEl) {
        const list = r[rowEl.dataset.list], i = +rowEl.dataset.i;
        if (act === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
        if (act === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
        if (act === 'del') {
          const [gone] = list.splice(i, 1);
          C.toast(`Removed ${gone.name || 'item'}`, { action: 'Undo', onAction: () => { list.splice(i, 0, gone); C.store.upsertRoutine(r); draw(); } });
        }
        C.store.upsertRoutine(r); flash(); draw();
        return;
      }
      if (act === 'step') {
        const f = a.dataset.f;
        r[f] = Math.max(+a.dataset.min, (r[f] || 0) + +a.dataset.d);
        C.store.upsertRoutine(r); flash();
        root.querySelector(`input[data-f="${f}"]`).value = r[f];
      }
      if (act === 'start') { C.store.upsertRoutine(r); C.run.start('workout', r); }
      if (act === 'delRoutine') {
        const res = C.store.deleteRoutine(r.id);
        location.hash = '#/workouts';
        C.toast('Routine deleted', { action: 'Undo', onAction: () => { C.store.data.routines.splice(res.i, 0, res.r); C.store.save(); C.app.render(); } });
      }
    };
  };

  /* ======================================================================
     INTERVALS — EMOM, Alternating, E2MOM, E3MOM, Death By, Custom
     ====================================================================== */
  const TYPES = [['emom', 'EMOM'], ['alt', 'Alternating'], ['e2mom', 'E2MOM'], ['e3mom', 'E3MOM'], ['death', 'Death By'], ['custom', 'Custom']];
  const TYPE_HELP = {
    emom: 'Same exercise at the start of every minute. Rest for whatever is left.',
    alt: 'A different exercise each minute, cycling through your list.',
    e2mom: 'Every 2 minutes, complete all exercises in the list. The remainder is rest.',
    e3mom: 'Every 3 minutes, complete all exercises in the list. The remainder is rest.',
    death: 'Minute 1: start reps. Each minute adds more. Ends when you can’t finish inside the minute.',
    custom: 'Fixed work and rest periods for a number of rounds (HIIT, Tabata).',
  };
  const TEMPLATES = [
    { label: 'EMOM 10 · 10 push-ups', d: { type: 'emom', minutes: 10, exercises: [{ name: 'Push-ups', reps: 10 }] } },
    { label: 'Alternating 12 · squats / push-ups / plank jacks', d: { type: 'alt', minutes: 12, exercises: [{ name: 'Squats', reps: 15 }, { name: 'Push-ups', reps: 10 }, { name: 'Plank Jacks', reps: 15 }] } },
    { label: 'E2MOM 5 · push-ups + squats', d: { type: 'e2mom', rounds: 5, exercises: [{ name: 'Push-ups', reps: 12 }, { name: 'Squats', reps: 15 }] } },
    { label: 'Death by burpees', d: { type: 'death', minutes: 30, exercises: [{ name: 'Burpees', reps: 1 }], deathStart: 1, deathInc: 1 } },
    { label: 'Tabata 20/10 × 8', d: { type: 'custom', work: 20, rest: 10, rounds: 8, exercises: [] } },
    { label: '40/20 × 10', d: { type: 'custom', work: 40, rest: 20, rounds: 10, exercises: [] } },
  ];
  const blankDraft = () => ({ type: 'emom', name: '', minutes: 10, rounds: 5, work: 40, rest: 20, deathStart: 1, deathInc: 1, exercises: [{ name: 'Push-ups', reps: 10 }] });
  V.emom = (root, params, q) => {
    const d = C.store.data;
    d.emomDraft = Object.assign(blankDraft(), d.emomDraft || {});
    const dr = d.emomDraft;
    if (q.get('type')) dr.type = q.get('type');
    const persist = C.debounce(() => C.store.save(), 300);
    const num = (f, label, unit, min, max) => `<label class="nfield"><span>${label}</span><input class="field mono center" data-n="${f}" value="${dr[f]}" inputmode="numeric" aria-label="${label}"><em>${unit}</em></label>`;
    const draw = (focusSel) => {
      const multi = dr.type === 'alt' || dr.type === 'e2mom' || dr.type === 'e3mom';
      const cfg = C.emomCfg(dr);
      const total = cfg.mode === 'interval' ? cfg.count * cfg.L - cfg.rest : cfg.count * cfg.L;
      const exs = multi ? dr.exercises : dr.exercises.slice(0, 1);
      if (!exs.length) exs.push({ name: '', reps: 10 });
      root.innerHTML = `<div class="page narrow">
        <div class="page-head"><div><h1>Intervals</h1><p class="muted">EMOM, E2MOM, Death By and custom work/rest timers.</p></div></div>
        <div class="seg wide" role="tablist">${TYPES.map(([k, l]) => `<button role="tab" aria-selected="${dr.type === k}" class="${dr.type === k ? 'on' : ''}" data-a="type" data-k="${k}">${l}</button>`).join('')}</div>
        <section class="card">
          <p class="muted">${TYPE_HELP[dr.type]}</p>
          ${dr.type === 'custom' ? `<div class="nfields">${num('work', 'Work', 'sec')}${num('rest', 'Rest', 'sec')}${num('rounds', 'Rounds', '')}</div>
            <input class="field" data-x="0" data-xf="name" value="${esc((dr.exercises[0] || {}).name || '')}" placeholder="Exercise (optional)" list="exNames2">` : `
          <div class="erows">${exs.map((e, i) => `<div class="erow" data-i="${i}">
            ${multi ? `<span class="erow-n mono">${dr.type === 'alt' ? 'Min ' + (i + 1) : i + 1}</span>` : ''}
            <input class="field" data-x="${i}" data-xf="name" value="${esc(e.name)}" placeholder="Exercise" list="exNames2" aria-label="Exercise">
            ${dr.type === 'death' ? '' : `<input class="field sm mono" data-x="${i}" data-xf="reps" value="${e.reps || ''}" placeholder="reps" inputmode="numeric" aria-label="Reps">`}
            ${multi && exs.length > 1 ? `<button class="icon-btn sm danger-text" data-a="delx" data-i="${i}" aria-label="Remove">${C.icon('trash')}</button>` : ''}
          </div>`).join('')}</div>
          ${multi ? `<button class="btn ghost sm" data-a="addx">${C.icon('plus')} Add exercise</button>` : ''}
          <div class="nfields">
            ${dr.type === 'emom' || dr.type === 'alt' ? num('minutes', 'Duration', 'min') : ''}
            ${dr.type === 'e2mom' || dr.type === 'e3mom' ? num('rounds', 'Rounds', '') : ''}
            ${dr.type === 'death' ? num('deathStart', 'Start reps', '') + num('deathInc', 'Add per minute', 'reps') + num('minutes', 'Max', 'min') : ''}
          </div>`}
          <div class="emom-sum"><span>${esc(cfg.name)}</span><b class="mono">${C.fmtClock(total)}${dr.type === 'death' ? ' max' : ''}</b></div>
          <div class="row between">
            <button class="btn ghost" data-a="savePreset">${C.icon('check')} Save preset</button>
            <button class="btn primary lg" data-a="start">${C.icon('play')} Start <kbd>Enter</kbd></button>
          </div>
        </section>
        ${d.emoms.length ? `<section class="card"><h3>Saved presets</h3><div class="slist">${d.emoms.map((p, i) => `<div class="srow"><span class="srow-ic k-emom">${C.icon(p.mode === 'interval' ? 'interval' : 'bolt')}</span><div class="srow-main"><strong>${esc(p.name)}</strong><span>${esc(TYPES.find((t) => t[0] === p.type)?.[1] || '')} · ${C.fmtClock(p.mode === 'interval' ? p.count * p.L - p.rest : p.count * p.L)}</span></div><button class="btn sm primary" data-a="startPreset" data-i="${i}">Start</button><button class="icon-btn sm danger-text" data-a="delPreset" data-i="${i}" aria-label="Delete preset">${C.icon('trash')}</button></div>`).join('')}</div></section>` : ''}
        <section class="card"><h3>Templates</h3><div class="chips left">${TEMPLATES.map((t, i) => `<button class="chip" data-a="tpl" data-i="${i}">${esc(t.label)}</button>`).join('')}</div></section>
        <datalist id="exNames2">${C.stats.exerciseNames().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      </div>`;
      if (focusSel) { const el = root.querySelector(focusSel); if (el) el.focus(); }
    };
    draw();
    const upd = C.debounce(() => { const sum = root.querySelector('.emom-sum'); if (!sum) return; const cfg = C.emomCfg(dr); const total = cfg.mode === 'interval' ? cfg.count * cfg.L - cfg.rest : cfg.count * cfg.L; sum.innerHTML = `<span>${esc(cfg.name)}</span><b class="mono">${C.fmtClock(total)}${dr.type === 'death' ? ' max' : ''}</b>`; }, 120);
    root.oninput = (e) => {
      const el = e.target;
      if (el.dataset.n) { dr[el.dataset.n] = Math.max(el.dataset.n === 'rest' ? 0 : 1, parseInt(el.value, 10) || 0); }
      if (el.dataset.x != null) {
        const i = +el.dataset.x;
        dr.exercises[i] = dr.exercises[i] || { name: '', reps: 0 };
        if (el.dataset.xf === 'name') dr.exercises[i].name = el.value;
        else dr.exercises[i].reps = parseInt(el.value, 10) || 0;
      }
      persist(); upd();
    };
    root.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); start(); } };
    const start = () => {
      const cfg = C.emomCfg(dr);
      if (cfg.mode !== 'interval' && !cfg.exercises.length) { C.toast('Add an exercise first'); return; }
      C.run.start('emom', cfg);
    };
    root.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'type') { dr.type = a.dataset.k; C.store.save(); draw(); }
      if (act === 'addx') { dr.exercises.push({ name: '', reps: 10 }); C.store.save(); draw(`[data-x="${dr.exercises.length - 1}"][data-xf="name"]`); }
      if (act === 'delx') { dr.exercises.splice(+a.dataset.i, 1); C.store.save(); draw(); }
      if (act === 'start') start();
      if (act === 'savePreset') { const cfg = C.emomCfg(dr); d.emoms.push(cfg); C.store.save(); C.toast('Preset saved'); draw(); }
      if (act === 'startPreset') C.run.start('emom', d.emoms[+a.dataset.i]);
      if (act === 'delPreset') { const i = +a.dataset.i, [p] = d.emoms.splice(i, 1); C.store.save(); draw(); C.toast('Preset removed', { action: 'Undo', onAction: () => { d.emoms.splice(i, 0, p); C.store.save(); draw(); } }); }
      if (act === 'tpl') { Object.assign(dr, blankDraft(), JSON.parse(JSON.stringify(TEMPLATES[+a.dataset.i].d))); C.store.save(); draw(); }
    };
    C.app.viewKey = (k) => { if (k === 'Enter') { start(); return true; } return false; };
  };

  /* ======================================================================
     PROGRESS (stats)
     ====================================================================== */
  let statsTab = 'overview', exSel = null, roundSel = null, calMonth = null, calDay = null, ovMonth = null;
  const monthName = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  /* One progress bar: this month's reps vs last month's (tick mark). */
  function monthBar(reps, prev, elapsed, attrs) {
    const top = Math.max(reps, prev, 1);
    const pct = prev ? Math.round(((reps - prev) / prev) * 100) : null;
    const pace = elapsed > 0.05 && elapsed < 1 && reps ? Math.round(reps / elapsed) : 0;
    const delta = pct == null ? (reps ? '<span class="mdelta new">new</span>' : '') : `<span class="mdelta ${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '+' : ''}${pct}%</span>`;
    return `<div class="mrow ${attrs ? 'clickable' : ''}" ${attrs || ''}>
      <span class="mbar" role="img" aria-label="${reps} reps this month, ${prev} last month"><i style="width:${((reps / top) * 100).toFixed(1)}%"></i>${prev ? `<b style="left:${((prev / top) * 100).toFixed(1)}%" title="Last month: ${prev} reps"></b>` : ''}</span>
      <span class="mval mono">${C.fmtNum(reps)} <small>reps</small></span>${delta}
      <span class="msub">${prev ? `last month ${C.fmtNum(prev)}` : 'nothing last month'}${pace && prev ? ` · on pace for ~${C.fmtNum(pace)}` : ''}</span>
    </div>`;
  }
  const TABS = [['overview', 'Overview'], ['exercises', 'Exercises'], ['rounds', 'Rounds'], ['calendar', 'Calendar'], ['focus', 'Focus']];
  const sec = (ms) => Math.round(ms / 1000);
  V.stats = (root, params, q) => {
    if (q.get('t')) statsTab = q.get('t');
    if (q.get('ex')) exSel = q.get('ex');
    const body = { overview: statsOverview, exercises: statsExercises, rounds: statsRounds, calendar: statsCalendar, focus: statsFocus }[statsTab] || statsOverview;
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Progress</h1><p class="muted">Everything here comes from what you actually recorded.</p></div></div>
      <div class="seg wide" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${statsTab === k}" class="${statsTab === k ? 'on' : ''}" data-a="tab" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="stats-body">${body()}</div>
    </div>`;
    root.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'tab') { statsTab = a.dataset.k; C.app.render(); }
      if (act === 'ex') { exSel = a.dataset.k; statsTab = 'exercises'; C.app.render(); }
      if (act === 'cal') { calMonth = +a.dataset.m; calDay = null; C.app.render(); }
      if (act === 'day') { calDay = a.dataset.k; C.app.render(); }
      if (act === 'ovm') { ovMonth = +a.dataset.m; C.app.render(); }
    };
    root.onchange = (e) => { if (e.target.dataset.a === 'roundSel') { roundSel = e.target.value; C.app.render(); } };
    C.app.viewKey = (k) => {
      const i = TABS.findIndex((t) => t[0] === statsTab);
      if (k === 'ArrowRight') { statsTab = TABS[(i + 1) % TABS.length][0]; C.app.render(); return true; }
      if (k === 'ArrowLeft') { statsTab = TABS[(i + TABS.length - 1) % TABS.length][0]; C.app.render(); return true; }
      return false;
    };
  };
  const empty = (msg) => `<div class="empty-state card"><h3>Nothing here yet</h3><p class="muted">${msg}</p></div>`;

  function weeksBack(n, valueFn) {
    const out = [], w0 = C.weekStart(Date.now());
    for (let i = n - 1; i >= 0; i--) {
      const a = C.addDays(w0, -7 * i), b = C.addDays(a, 7);
      out.push({ label: C.fmtDate(a, { month: 'short', day: 'numeric' }), value: valueFn(a, b), a });
    }
    return out;
  }
  function statsOverview() {
    const all = C.store.data.sessions, tr = all.filter(C.stats.isTraining);
    if (!all.length) return empty('Finish a workout, an EMOM or a focus session and your progress shows up here automatically.');
    const sums = tr.map((s) => C.stats.workoutSummary(s));
    const sets = C.stats.allSets();
    const exs = C.stats.exercises();
    const totalRounds = C.sum(sums, (w) => w.roundsDone);
    const focusAll = C.sum(all.filter(C.stats.isFocus), (s) => s.duration);
    const tw = weeksBack(12, (a, b) => C.stats.range(a, b).training / 60000);
    const fw = weeksBack(12, (a, b) => C.stats.range(a, b).focus / 60000);
    return `
      <div class="kpis wide">
        ${kpi('Workouts', tr.length)}${kpi('Exercise time', C.fmtHM(C.sum(sums, (w) => w.exMs)))}${kpi('Rest time', C.fmtHM(C.sum(sums, (w) => w.restMs)))}
        ${kpi('Total reps', C.fmtNum(C.sum(sets, (x) => x.reps)))}${kpi('Rounds', totalRounds)}${kpi('Avg workout', tr.length ? C.fmtClock(C.stats.avg(tr.map((s) => s.duration))) : '—')}
        ${kpi('Avg reps / set', sets.length ? C.fmtNum(C.stats.avg(sets.map((x) => x.reps)), 1) : '—')}${kpi('Focus time', C.fmtHM(focusAll))}
        ${kpi('Streak', C.plural(C.stats.streak(), 'day'))}${kpi('Best streak', C.plural(C.stats.bestStreak(), 'day'))}
      </div>
      ${monthCard()}
      <div class="grid2">
        <div class="card"><h3>Training per week <span class="muted small">minutes</span></h3>${C.chart.bars(tw, { fmt: (v) => C.fmtNum(v), label: 'Training minutes per week' })}</div>
        <div class="card"><h3>Focus per week <span class="muted small">minutes</span></h3>${C.chart.bars(fw.map((x) => Object.assign(x, { cls: 'alt' })), { fmt: (v) => C.fmtNum(v), label: 'Focus minutes per week' })}</div>
      </div>
      <div class="grid2">
        <div class="card"><h3>Exercise frequency <span class="muted small">sessions</span></h3>${C.chart.hbars(exs.slice(0, 10).map((e) => ({ label: e.name, value: e.sessions })))}</div>
        <div class="card"><h3>Personal records</h3>${exs.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>Exercise</th><th>Best set</th><th>Most in a session</th><th>Fastest set</th></tr></thead><tbody>
          ${exs.slice(0, 12).map((e) => { const dt = C.stats.exerciseDetail(e.key); return `<tr data-a="ex" data-k="${esc(e.key)}" class="clickable"><th>${esc(e.name)}</th><td class="mono">${dt.maxReps} reps</td><td class="mono">${dt.mostInSession} reps</td><td class="mono">${dt.best ? C.fmtSet(dt.best) : '—'}</td></tr>`; }).join('')}
        </tbody></table></div>` : '<p class="muted">Record a workout to set your first records.</p>'}</div>
      </div>`;
  }
  function monthCard() {
    if (ovMonth == null) ovMonth = C.monthStart(Date.now());
    const rows = C.stats.monthByExercise(ovMonth), el = C.stats.monthElapsed(ovMonth);
    const isNow = ovMonth === C.monthStart(Date.now());
    return `<div class="card month-card">
      <div class="card-head"><button class="icon-btn" data-a="ovm" data-m="${C.addMonths(ovMonth, -1)}" aria-label="Previous month">${C.icon('left')}</button>
        <h3>${isNow ? 'This month' : esc(monthName(ovMonth))} <span class="muted small">${isNow ? esc(monthName(ovMonth)) + ' · ' : ''}reps per exercise vs. the month before</span></h3>
        <button class="icon-btn flip" data-a="ovm" data-m="${C.addMonths(ovMonth, 1)}" ${isNow ? 'disabled' : ''} aria-label="Next month">${C.icon('left')}</button></div>
      ${isNow ? `<div class="month-elapsed"><span>Month progress</span><span class="meter thin"><i style="width:${(el * 100).toFixed(1)}%"></i></span><span class="mono muted">${Math.round(el * 100)}%</span></div>` : ''}
      ${rows.length ? `<div class="mrows">${rows.map((e) => `<div class="mname">${esc(e.name)}<small>${C.plural(e.sessions, 'session')} · ${C.plural(e.sets, 'set')}</small></div>${monthBar(e.reps, e.prevReps, el, `data-a="ex" data-k="${esc(e.key)}"`)}`).join('')}</div>
        <div class="legend"><span><i class="bar-key"></i>this month</span><span><i class="tick-key"></i>last month</span></div>` : '<p class="muted">No exercises recorded in this month or the one before.</p>'}
    </div>`;
  }
  function statsExercises() {
    const exs = C.stats.exercises();
    if (!exs.length) return empty('Each exercise you perform gets its own history: reps, times, best sets and progress.');
    if (!exSel || !exs.find((e) => e.key === exSel)) exSel = exs[0].key;
    const d = C.stats.exerciseDetail(exSel);
    const pts = d.hist.map((h) => ({ label: C.fmtDate(h.at, { month: 'short', day: 'numeric' }), value: h.avgReps, title: `${C.fmtDate(h.at, { month: 'short', day: 'numeric' })}: ${C.fmtNum(h.avgReps, 1)} reps/set` }));
    const tpts = d.hist.map((h) => ({ label: C.fmtDate(h.at, { month: 'short', day: 'numeric' }), value: h.avgMs / 1000, title: `${C.fmtDate(h.at, { month: 'short', day: 'numeric' })}: ${C.fmtSet(h.avgMs)} per set` }));
    return `<div class="ex-layout">
      <nav class="ex-list" aria-label="Exercises">${exs.map((e) => `<button class="${e.key === exSel ? 'on' : ''}" data-a="ex" data-k="${esc(e.key)}"><span>${esc(e.name)}</span><em>${e.reps}</em></button>`).join('')}</nav>
      <div class="ex-detail">
        <h2>${esc(d.name)}</h2>
        <div class="kpis">
          ${kpi('Total reps', C.fmtNum(d.totalReps))}${kpi('Total time', C.fmtClock(d.totalMs))}${kpi('Sessions', d.sessions)}${kpi('Sets / rounds', d.sets.length)}
          ${kpi('Avg time / set', C.fmtSet(d.avgMs))}${kpi('Best time', d.best ? C.fmtSet(d.best) : '—')}${kpi('Best set', d.maxReps + ' reps')}${kpi('Avg reps / set', C.fmtNum(d.avgReps, 1))}
        </div>
        <div class="grid2">
          <div class="card"><h3>Reps per set <span class="muted small">average per session</span></h3>${C.chart.line(pts, { fmt: (v) => C.fmtNum(v, 1), label: 'Average reps per set' })}</div>
          <div class="card"><h3>Time per set <span class="muted small">seconds, lower is faster</span></h3>${C.chart.line(tpts, { fmt: (v) => C.fmtNum(v, 0) + 's', cls: 'alt', label: 'Average seconds per set' })}</div>
        </div>
        ${(() => {
          const cur = d.last12[d.last12.length - 1], prev = d.last12[d.last12.length - 2];
          return `<div class="card"><h3>Month by month <span class="muted small">total reps</span></h3>
            <div class="month-now"><span class="mname">${esc(monthName(cur.month))}</span>${monthBar(cur.reps, prev.reps, C.stats.monthElapsed(cur.month))}</div>
            ${C.chart.bars(d.last12.map((m) => ({ label: new Date(m.month).toLocaleDateString(undefined, { month: 'short' }), value: m.reps, title: `${monthName(m.month)}: ${m.reps} reps in ${m.sets} sets` })), { label: 'Reps per month' })}
            <div class="table-wrap"><table class="tbl compact"><thead><tr><th>Month</th><th>Sessions</th><th>Sets</th><th>Total reps</th><th>Avg reps</th><th>Avg time</th><th>Best time</th><th>Best set</th></tr></thead><tbody>
            ${d.monthly.slice().reverse().map((m) => `<tr><th>${esc(monthName(m.month))}</th><td class="mono">${m.sessions}</td><td class="mono">${m.sets}</td><td class="mono">${m.reps}</td><td class="mono">${C.fmtNum(m.avgReps, 1)}</td><td class="mono">${C.fmtSet(m.avgMs)}</td><td class="mono">${m.best ? C.fmtSet(m.best) : '—'}</td><td class="mono">${m.maxReps}</td></tr>`).join('')}
            </tbody></table></div></div>`;
        })()}
        <div class="card"><h3>Week by week</h3><div class="table-wrap"><table class="tbl compact"><thead><tr><th>Week of</th><th>Sets</th><th>Total reps</th><th>Avg reps</th><th>Avg time</th><th>Best time</th></tr></thead><tbody>
          ${d.weekly.slice().reverse().map((w) => `<tr><th>${C.fmtDate(w.week, { month: 'short', day: 'numeric' })}</th><td class="mono">${w.sets}</td><td class="mono">${w.reps}</td><td class="mono">${C.fmtNum(w.avgReps, 1)}</td><td class="mono">${C.fmtSet(w.avgMs)}</td><td class="mono">${w.best ? C.fmtSet(w.best) : '—'}</td></tr>`).join('')}
        </tbody></table></div></div>
        <div class="card"><h3>Recent sets</h3><div class="set-list">${d.sets.slice(-24).reverse().map((x) => `<span><b class="mono">${x.reps}</b> reps · <span class="mono">${C.fmtSet(x.ms)}</span> <em>${C.fmtDate(x.at, { month: 'short', day: 'numeric' })} · R${x.round}</em></span>`).join('')}</div></div>
      </div>
    </div>`;
  }
  function statsRounds() {
    const ws = C.store.data.sessions.filter((s) => s.kind === 'workout').slice().reverse();
    if (!ws.length) return empty('Complete a workout with multiple rounds to compare Round 1 vs Round 2 vs Round 3.');
    if (!roundSel || !ws.find((s) => s.id === roundSel)) roundSel = ws[0].id;
    const s = C.store.getSession(roundSel), w = C.stats.workoutSummary(s);
    const order = [];
    s.data.sets.forEach((x) => { if (!order.find((o) => o.key === x.key)) order.push({ key: x.key, name: x.exercise, idx: x.idx }); });
    order.sort((a, b) => a.idx - b.idx);
    const same = C.store.data.sessions.filter((x) => x.kind === 'workout' && (s.routineId ? x.routineId === s.routineId : x.name === s.name));
    const agg = {};
    same.forEach((x) => C.stats.workoutSummary(x).rounds.forEach((r) => { (agg[r.round] = agg[r.round] || []).push(r); }));
    const aggRows = Object.keys(agg).map(Number).sort((a, b) => a - b).map((r) => ({ r, n: agg[r].length, ms: C.stats.avg(agg[r].map((x) => x.ms)), reps: C.stats.avg(agg[r].map((x) => x.reps)), ex: C.stats.avg(agg[r].map((x) => x.exMs / Math.max(1, x.sets))) }));
    const rests = (s.data.rests || []).filter((x) => x.kind === 'round');
    return `
      <div class="card row between wrap">
        <label class="select-l">Workout <select class="field" data-a="roundSel">${ws.slice(0, 60).map((x) => `<option value="${x.id}" ${x.id === roundSel ? 'selected' : ''}>${esc(C.fmtDate(x.start, { month: 'short', day: 'numeric' }))} · ${esc(x.name)} · ${C.fmtClock(x.duration)}</option>`).join('')}</select></label>
      </div>
      <div class="grid2">
        <div class="card"><h3>Round duration</h3>${C.chart.bars(w.rounds.map((r) => ({ label: 'R' + r.round, value: r.ms / 1000, title: `Round ${r.round}: ${C.fmtClock(r.ms)}` })), { fmt: (v) => C.fmtNum(v) + 's', label: 'Round duration' })}</div>
        <div class="card"><h3>Reps per round</h3>${C.chart.bars(w.rounds.map((r) => ({ label: 'R' + r.round, value: r.reps, cls: 'alt' })), { label: 'Reps per round' })}</div>
      </div>
      <div class="card"><h3>Round by round</h3><div class="table-wrap"><table class="tbl">
        <thead><tr><th>Exercise</th>${w.rounds.map((r) => `<th>Round ${r.round}</th>`).join('')}</tr></thead>
        <tbody>${order.map((o) => `<tr><th>${esc(o.name)}</th>${w.rounds.map((r) => { const x = s.data.sets.find((y) => y.key === o.key && y.round === r.round); return x ? `<td class="mono">${x.reps} · ${C.fmtSet(x.ms)}</td>` : '<td class="muted">—</td>'; }).join('')}</tr>`).join('')}</tbody>
        <tfoot><tr><th>Duration</th>${w.rounds.map((r) => `<td class="mono">${C.fmtClock(r.ms)}</td>`).join('')}</tr>
        <tr><th>Rest after</th>${w.rounds.map((r) => { const x = rests.find((y) => y.round === r.round); return `<td class="mono">${x ? C.fmtSet(x.ms) : '—'}</td>`; }).join('')}</tr></tfoot>
      </table></div></div>
      ${same.length > 1 ? `<div class="card"><h3>Average by round <span class="muted small">across ${same.length} sessions of this workout</span></h3><div class="table-wrap"><table class="tbl compact"><thead><tr><th>Round</th><th>Sessions</th><th>Avg duration</th><th>Avg reps</th><th>Avg time / exercise</th></tr></thead><tbody>
        ${aggRows.map((x) => `<tr><th>Round ${x.r}</th><td class="mono">${x.n}</td><td class="mono">${C.fmtClock(x.ms)}</td><td class="mono">${C.fmtNum(x.reps, 1)}</td><td class="mono">${C.fmtSet(x.ex)}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}`;
  }
  function statsCalendar() {
    const now = Date.now();
    if (calMonth == null) { const d = new Date(now); calMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
    const m0 = new Date(calMonth), year = m0.getFullYear(), mon = m0.getMonth();
    const prev = new Date(year, mon - 1, 1).getTime(), next = new Date(year, mon + 1, 1).getTime();
    const dm = C.stats.dayMap();
    const days = new Date(year, mon + 1, 0).getDate();
    const lead = (m0.getDay() + 6) % 7;
    let maxT = 1;
    for (let i = 1; i <= days; i++) { const k = C.dayKey(new Date(year, mon, i).getTime()); if (dm[k]) maxT = Math.max(maxT, dm[k].total); }
    const todayK = C.dayKey(now);
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="cal-cell blank"></div>';
    let mTotal = 0, mActive = 0, mWork = 0, mFocus = 0;
    for (let i = 1; i <= days; i++) {
      const ts = new Date(year, mon, i).getTime(), k = C.dayKey(ts), d = dm[k];
      if (d) { mTotal += d.total; mActive++; mWork += d.workouts; mFocus += d.focus; }
      const a = d ? 0.15 + 0.85 * Math.min(1, d.total / maxT) : 0;
      cells += `<button class="cal-cell ${d ? 'has' : ''} ${k === todayK ? 'today' : ''} ${k === calDay ? 'sel' : ''}" style="--a:${a.toFixed(2)}" data-a="day" data-k="${k}" aria-label="${C.fmtDate(ts)}${d ? ', ' + C.fmtHM(d.total) : ''}">
        <span class="cal-n">${i}</span>${d ? `<span class="cal-t">${C.fmtHM(d.total)}</span><span class="cal-dots">${d.workouts ? '<i class="w"></i>' : ''}${d.focusN ? '<i class="f"></i>' : ''}</span>` : ''}</button>`;
    }
    const cons = weeksBack(8, (a, b) => { let n = 0; for (let t = a; t < b; t = C.addDays(t, 1)) if (dm[C.dayKey(t)]) n++; return n; });
    const sel = calDay && dm[calDay];
    return `<div class="grid2 cal-grid">
      <div class="card">
        <div class="card-head"><button class="icon-btn" data-a="cal" data-m="${prev}" aria-label="Previous month">${C.icon('left')}</button><h3>${m0.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3><button class="icon-btn flip" data-a="cal" data-m="${next}" aria-label="Next month">${C.icon('left')}</button></div>
        <div class="cal-head">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="cal">${cells}</div>
        <div class="legend"><span><i class="w"></i>Workout</span><span><i class="f"></i>Focus</span><span class="muted">Darker = more time</span></div>
      </div>
      <div>
        <div class="kpis">${kpi('Active days', mActive)}${kpi('Tracked', C.fmtHM(mTotal))}${kpi('Workouts', mWork)}${kpi('Focus', C.fmtHM(mFocus))}</div>
        <div class="card"><h3>Weekly consistency <span class="muted small">active days</span></h3>${C.chart.bars(cons, { fmt: (v) => C.fmtNum(v), label: 'Active days per week' })}</div>
        ${calDay ? `<div class="card"><h3>${C.fmtDate(new Date(calDay + 'T12:00:00').getTime())}</h3>${sel ? `<div class="slist">${sel.sessions.map((s) => sessionRow(s)).join('')}</div>` : '<p class="muted">Nothing recorded this day.</p>'}</div>` : ''}
      </div>
    </div>`;
  }
  function statsFocus() {
    const all = C.store.data.sessions.filter(C.stats.isFocus);
    if (!all.length) return empty('Start a Pomodoro, stopwatch or countdown — focus time is tracked automatically.');
    const t = C.stats.today(), w = C.stats.week();
    const days = [];
    for (let i = 13; i >= 0; i--) { const a = C.addDays(C.dayStart(Date.now()), -i); days.push({ label: C.fmtDate(a, { weekday: 'short' }).slice(0, 2) + ' ' + new Date(a).getDate(), value: C.stats.range(a, C.addDays(a, 1)).focus / 60000 }); }
    const byCat = {};
    all.forEach((s) => (byCat[s.category || 'Other'] = (byCat[s.category || 'Other'] || 0) + s.duration));
    const pomos = all.filter((s) => s.kind === 'focus' && s.data && s.data.completed).length;
    const notes = all.filter((s) => s.note).slice(-8).reverse();
    return `<div class="kpis wide">${kpi('Today', C.fmtHM(t.focus))}${kpi('This week', C.fmtHM(w.focus))}${kpi('Pomodoros today', t.pomos)}${kpi('Pomodoros this week', w.pomos)}${kpi('All pomodoros', pomos)}${kpi('All focus', C.fmtHM(C.sum(all, (s) => s.duration)))}</div>
      <div class="grid2">
        <div class="card"><h3>Last 14 days <span class="muted small">minutes</span></h3>${C.chart.bars(days.map((x) => Object.assign(x, { cls: 'alt' })), { fmt: (v) => C.fmtNum(v), label: 'Focus minutes per day' })}</div>
        <div class="card"><h3>By category</h3>${C.chart.hbars(Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).map((k) => ({ label: k, value: byCat[k] })), (v) => C.fmtHM(v))}</div>
      </div>
      ${notes.length ? `<div class="card"><h3>Session notes</h3><div class="notes">${notes.map((s) => `<div><span class="muted small">${esc(C.ago(s.start))} · ${esc(s.name)}</span><p>${esc(s.note)}</p></div>`).join('')}</div></div>` : ''}`;
  }

  /* ======================================================================
     HISTORY — search, filter, edit, delete (with undo)
     ====================================================================== */
  let hq = '', hk = 'all', hOpen = null;
  V.history = (root) => {
    const filt = { all: () => true, training: C.stats.isTraining, focus: (s) => C.stats.isFocus(s), breaks: C.stats.isBreak };
    const draw = () => {
      const list = C.store.data.sessions.filter(filt[hk]).filter((s) => {
        if (!hq) return true;
        const hay = [s.name, s.category, s.note, (KIND[s.kind] || {}).label, C.fmtDate(s.start), ...C.stats.setsOf(s).map((x) => x.exercise)].join(' ').toLowerCase();
        return hay.includes(hq.toLowerCase());
      }).slice().reverse();
      const groups = [];
      list.forEach((s) => { const k = C.dayKey(s.start); let g = groups[groups.length - 1]; if (!g || g.k !== k) groups.push((g = { k, ts: s.start, items: [] })); g.items.push(s); });
      const body = groups.slice(0, 120).map((g) => `<div class="hday"><div class="hday-h"><span>${esc(C.fmtDate(g.ts, { weekday: 'long', month: 'long', day: 'numeric', year: new Date(g.ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }))}</span><span class="mono muted">${C.fmtHM(C.sum(g.items.filter((s) => s.kind !== 'break'), (s) => s.duration))}</span></div>
        <div class="slist">${g.items.map((s) => sessionRow(s, `<button class="icon-btn sm" data-a="open" data-sid="${s.id}" aria-label="Edit">${C.icon(hOpen === s.id ? 'up' : 'edit')}</button>`) + (hOpen === s.id ? editor(s) : '')).join('')}</div></div>`).join('');
      C.$('#hlist', root).innerHTML = list.length ? body : `<p class="muted empty">${hq ? 'No matches.' : 'No sessions yet.'}</p>`;
      C.$('#hcount', root).textContent = C.plural(list.length, 'session');
    };
    const editor = (s) => {
      const tr = C.stats.isTraining(s);
      const sets = s.kind === 'workout' ? s.data.sets || [] : [];
      const ivs = s.kind === 'emom' || s.kind === 'interval' ? s.data.intervals || [] : [];
      return `<div class="hedit" data-sid="${s.id}">
        <div class="hedit-grid">
          <label>Name<input class="field" data-e="name" value="${esc(s.name || '')}"></label>
          <label>Category<select class="field" data-e="category"><option value="">—</option>${[...new Set(S().categories.concat(s.category ? [s.category] : []))].map((c) => `<option ${c === s.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label>Started<input class="field" type="datetime-local" data-e="start" value="${C.toLocalInput(s.start)}"></label>
          <label>Duration<input class="field mono" data-e="duration" value="${C.fmtClock(s.duration)}" title="h:mm:ss or m:ss"></label>
        </div>
        ${sets.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>Round</th><th>Exercise</th><th>Reps</th><th>Seconds</th></tr></thead><tbody>
          ${sets.map((x, i) => `<tr><td class="mono">${x.round}</td><td>${esc(x.exercise)}</td><td><input class="cell-in mono" type="number" min="0" data-set="${i}" data-sf="reps" value="${x.reps}"></td><td><input class="cell-in mono" type="number" min="0" step="0.1" data-set="${i}" data-sf="ms" value="${Math.round(x.ms / 100) / 10}"></td></tr>`).join('')}
        </tbody></table></div>` : ''}
        ${ivs.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>#</th><th>Exercise</th><th>Reps</th><th>Work</th><th>Rest</th></tr></thead><tbody>
          ${ivs.map((iv, i) => iv.parts.map((p, j) => `<tr class="${iv.missed ? 'missed' : ''}"><td class="mono">${j ? '' : iv.i + 1}</td><td>${esc(p.exercise)}</td><td><input class="cell-in mono" type="number" min="0" data-iv="${i}" data-pj="${j}" value="${p.reps}"></td><td class="mono">${j ? '' : C.fmtSet(iv.workMs)}</td><td class="mono">${j ? '' : C.fmtSet(iv.restMs)}</td></tr>`).join('')).join('')}
        </tbody></table></div>` : ''}
        <textarea class="note" data-e="note" rows="2" placeholder="Note">${esc(s.note || '')}</textarea>
        <div class="row between"><button class="btn ghost danger-text sm" data-a="del" data-sid="${s.id}">${C.icon('trash')} Delete</button><div class="row">${tr ? `<a class="btn sm" href="#/stats?t=rounds" data-a="rounds" data-sid="${s.id}">${C.icon('chart')} Stats</a>` : ''}<button class="btn sm primary" data-a="repeat" data-sid="${s.id}">${C.icon('repeat')} Start again</button></div></div>
      </div>`;
    };
    root.innerHTML = `<div class="page narrow">
      <div class="page-head"><div><h1>History</h1><p class="muted" id="hcount"></p></div></div>
      <div class="hbar-row">
        <label class="search">${C.icon('list')}<input id="hsearch" class="field" placeholder="Search name, exercise, note, date…" value="${esc(hq)}" aria-label="Search history"></label>
        <div class="seg">${[['all', 'All'], ['training', 'Training'], ['focus', 'Focus'], ['breaks', 'Breaks']].map(([k, l]) => `<button class="${hk === k ? 'on' : ''}" data-a="kind" data-k="${k}">${l}</button>`).join('')}</div>
      </div>
      <div id="hlist"></div>
    </div>`;
    draw();
    C.$('#hsearch', root).addEventListener('input', C.debounce((e) => { hq = e.target.value.trim(); draw(); }, 150));
    root.onclick = (e) => {
      const a = e.target.closest('[data-a]');
      const row = e.target.closest('.srow');
      if (!a && row && row.dataset.sid) { hOpen = hOpen === row.dataset.sid ? null : row.dataset.sid; draw(); return; }
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'kind') { hk = a.dataset.k; C.app.render(); }
      if (act === 'open') { hOpen = hOpen === a.dataset.sid ? null : a.dataset.sid; draw(); }
      if (act === 'repeat') { const s = C.store.getSession(a.dataset.sid); if (s) C.repeatSession(s); }
      if (act === 'rounds') { roundSel = a.dataset.sid; statsTab = 'rounds'; }
      if (act === 'del') {
        const s = C.store.deleteSession(a.dataset.sid);
        hOpen = null; draw();
        C.toast('Session deleted', { action: 'Undo', onAction: () => { C.store.restoreSession(s); draw(); } });
      }
    };
    root.onchange = (e) => {
      const ed = e.target.closest('.hedit');
      if (!ed) return;
      const id = ed.dataset.sid, el = e.target, f = el.dataset.e;
      C.store.updateSession(id, (s) => {
        if (f === 'name' || f === 'category' || f === 'note') s[f] = el.value;
        if (f === 'start') { const t = new Date(el.value).getTime(); if (!isNaN(t)) { const dlt = t - s.start; s.start = t; s.end = (s.end || s.start) + dlt; (s.data && s.data.sets || []).forEach((x) => { if (x.start) x.start += dlt; if (x.end) x.end += dlt; }); } }
        if (f === 'duration') { const ms = C.parseDuration(el.value, 'm'); if (ms > 0) { s.duration = ms; s.end = s.start + ms; } }
        if (el.dataset.set != null) { const x = s.data.sets[+el.dataset.set]; if (el.dataset.sf === 'reps') x.reps = Math.max(0, parseInt(el.value, 10) || 0); else { x.ms = Math.max(0, Math.round(parseFloat(el.value) * 1000) || 0); if (x.start) x.end = x.start + x.ms; } }
        if (el.dataset.iv != null) { const p = s.data.intervals[+el.dataset.iv].parts[+el.dataset.pj]; p.reps = Math.max(0, parseInt(el.value, 10) || 0); }
      });
      C.toast('Saved');
      if (f === 'start' || f === 'duration') draw();
    };
  };

  /* ======================================================================
     SETTINGS
     ====================================================================== */
  V.settings = (root) => {
    const st = S();
    const tog = (path, label, sub) => { const v = path.split('.').reduce((o, k) => o[k], st); return `<label class="switch-row"><span><strong>${label}</strong>${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" class="switch" data-s="${path}" ${v ? 'checked' : ''}></label>`; };
    const numf = (path, label, unit, min, max) => { const v = path.split('.').reduce((o, k) => o[k], st); return `<label class="num-row"><span>${label}</span><span class="num-c"><input class="field sm mono center" type="number" min="${min}" max="${max}" data-s="${path}" data-num="1" value="${v}"><em>${unit}</em></span></label>`; };
    const draw = () => {
      root.innerHTML = `<div class="page narrow settings">
        <div class="page-head"><div><h1>Settings</h1><p class="muted">Changes save instantly.</p></div></div>
        <section class="card"><h3>Appearance</h3>
          <div class="seg">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button class="${st.theme === k ? 'on' : ''}" data-a="theme" data-k="${k}">${l}</button>`).join('')}</div>
        </section>
        <section class="card"><h3>Sound & feedback</h3>
          ${tog('sound.on', 'Sounds', 'Chimes at transitions and when timers finish')}
          ${tog('sound.countdownBeeps', '3-2-1 countdown beeps', 'Before rests, intervals and timed moves end')}
          ${tog('sound.vibrate', 'Vibration', 'On supported phones')}
          <label class="num-row"><span>Volume</span><input type="range" min="0" max="1" step="0.05" data-s="sound.volume" data-num="1" value="${st.sound.volume}" aria-label="Volume"></label>
          <div class="num-row"><span>Sound style</span><div class="seg">${C.sound.styles.map((k) => `<button class="${st.sound.style === k ? 'on' : ''}" data-a="style" data-k="${k}">${C.cap(k)}</button>`).join('')}</div></div>
          <div class="num-row"><span>Custom sound${st.sound.custom ? ` <small class="muted">${esc(st.sound.customName)}</small>` : ''}</span><span class="row">
            <label class="btn sm">${C.icon('upload')} Choose file<input type="file" accept="audio/*" data-a="customSound" hidden></label>
            ${st.sound.custom ? '<button class="btn sm ghost" data-a="clearSound">Remove</button>' : ''}
            <button class="btn sm" data-a="testSound">${C.icon('volume')} Test</button></span></div>
        </section>
        <section class="card"><h3>Pomodoro</h3>
          ${numf('pomo.focus', 'Focus', 'min', 1, 180)}${numf('pomo.short', 'Short break', 'min', 1, 60)}${numf('pomo.long', 'Long break', 'min', 1, 90)}${numf('pomo.every', 'Long break after', 'sessions', 1, 12)}
          ${tog('pomo.autoBreak', 'Start breaks automatically')}${tog('pomo.autoFocus', 'Start focus automatically after a break')}
          ${'Notification' in window ? tog('notify', 'Desktop notifications', 'Alert you when a timer ends while you are in another app') : ''}
        </section>
        <section class="card"><h3>Workouts & intervals</h3>
          ${tog('workout.autoStart', 'Start the exercise timer automatically', 'Off: press Space when you are in position')}
          ${tog('workout.autoAdvance', 'Move on automatically when rest ends', 'Off: rest counts overtime until you press Space')}
          ${numf('emom.leadIn', 'Get-ready countdown before EMOM', 'sec', 0, 30)}
        </section>
        <section class="card"><h3>Goals</h3>
          ${numf('goals.focusMin', 'Daily focus goal', 'min', 0, 960)}${numf('goals.workoutsWeek', 'Workouts per week', '', 0, 21)}
        </section>
        <section class="card"><h3>Categories</h3>
          <div class="chips left">${st.categories.map((c, i) => `<span class="chip on">${esc(c)}<button class="chip-x" data-a="delCat" data-i="${i}" aria-label="Remove ${esc(c)}">×</button></span>`).join('')}</div>
          <input class="field" data-a="addCat" placeholder="+ Add category and press Enter" maxlength="24">
        </section>
        <section class="card"><div class="card-head"><h3>Keyboard shortcuts</h3><button class="btn sm ghost" data-a="resetKeys">Reset</button></div>
          <p class="muted small">Click a key to change it. Digits 0–9 always enter reps. Shortcuts never fire while you type in a field.</p>
          <div class="keys">${Object.keys(C.store.KEY_LABELS).map((k) => `<div class="key-row"><span>${esc(C.store.KEY_LABELS[k])}</span><button class="kbd-btn" data-a="bind" data-k="${k}">${esc(C.keyName(st.keys[k]))}</button></div>`).join('')}</div>
        </section>
        <section class="card"><h3>Your data</h3>
          <p class="muted small">Everything is stored on this device and works offline. Export to Excel any time, and keep a backup.</p>
          <div class="row wrap">
            <button class="btn primary" data-a="xlsx">${C.icon('download')} Excel (.xlsx)</button>
            ${Object.keys(C.exporter.tables()).map((t) => `<button class="btn sm" data-a="csv" data-k="${esc(t)}">${C.icon('download')} ${esc(t)} CSV</button>`).join('')}
          </div>
          <div class="row wrap">
            <button class="btn" data-a="backup">${C.icon('download')} Backup (.json)</button>
            <label class="btn">${C.icon('upload')} Restore backup<input type="file" accept="application/json,.json" data-a="restore" hidden></label>
            <button class="btn ghost danger-text" data-a="wipe">${C.icon('trash')} Erase all data</button>
          </div>
          <p class="muted small">${C.plural(C.store.data.sessions.length, 'session')} · ${C.plural(C.store.data.routines.length, 'routine')} stored · last backup: ${C.store.data.lastBackup ? esc(C.ago(C.store.data.lastBackup)) : 'never'}.</p>
        </section>
      </div>`;
    };
    draw();
    const setPath = (path, v) => { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], st)[last] = v; C.store.save(); };
    root.onchange = (e) => {
      const el = e.target;
      if (el.dataset.s) {
        if (el.type === 'checkbox') {
          setPath(el.dataset.s, el.checked);
          if (el.dataset.s === 'notify' && el.checked && Notification.permission !== 'granted') {
            Notification.requestPermission().then((p) => {
              if (p !== 'granted') { setPath('notify', false); el.checked = false; C.toast('Notifications are blocked in your browser settings'); }
            });
          }
        }
        else if (el.dataset.num) { const v = parseFloat(el.value); if (!isNaN(v)) setPath(el.dataset.s, el.type === 'range' ? v : Math.max(+el.min || 0, Math.min(+el.max || 1e9, Math.round(v)))); }
        if (el.dataset.s === 'sound.volume') C.sound.play('tick');
        return;
      }
      if (el.dataset.a === 'customSound' && el.files[0]) {
        const f = el.files[0];
        if (f.size > 1.5e6) { C.toast('Please choose a sound under 1.5 MB'); return; }
        const fr = new FileReader();
        fr.onload = () => { st.sound.custom = fr.result; st.sound.customName = f.name; if (C.store.save()) { C.toast('Custom sound set'); C.sound.play('done'); } draw(); };
        fr.readAsDataURL(f);
      }
      if (el.dataset.a === 'restore' && el.files[0]) {
        const fr = new FileReader();
        fr.onload = async () => {
          try {
            const obj = JSON.parse(fr.result);
            const n = ((obj.data || obj).sessions || []).length;
            if (!(await C.confirm('Restore this backup?', { ok: 'Restore', danger: true, detail: `It contains ${n} sessions and will replace the data on this device.` }))) return;
            C.store.restore(obj); C.app.applyTheme(); C.toast('Backup restored'); draw();
          } catch (err) { C.toast(err.message || 'Could not read that file'); }
        };
        fr.readAsText(el.files[0]);
      }
    };
    root.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.dataset.a === 'addCat') {
        const v = e.target.value.trim();
        if (v && !st.categories.includes(v)) { st.categories.push(v); C.store.save(); draw(); C.$('[data-a="addCat"]', root).focus(); }
      }
    };
    root.onclick = async (e) => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      const act = a.dataset.a;
      if (act === 'theme') { st.theme = a.dataset.k; C.store.save(); C.app.applyTheme(); draw(); }
      if (act === 'style') { st.sound.style = a.dataset.k; C.store.save(); C.sound.play('done'); draw(); }
      if (act === 'testSound') C.sound.play('done');
      if (act === 'clearSound') { st.sound.custom = null; st.sound.customName = ''; C.store.save(); draw(); }
      if (act === 'delCat') { st.categories.splice(+a.dataset.i, 1); C.store.save(); draw(); }
      if (act === 'resetKeys') { st.keys = Object.assign({}, C.store.DEFAULT_KEYS); C.store.save(); draw(); C.toast('Shortcuts reset'); }
      if (act === 'bind') {
        const k = a.dataset.k;
        a.textContent = 'Press a key…';
        a.classList.add('capturing');
        C.app.capturing = true;
        const onKey = (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          document.removeEventListener('keydown', onKey, true);
          C.app.capturing = false;
          if (ev.key === 'Tab') { draw(); return; }
          const key = C.app.normKey(ev);
          if (/^[0-9]$/.test(key)) { C.toast('Digits are reserved for reps'); draw(); return; }
          const other = Object.keys(st.keys).find((x) => x !== k && st.keys[x] === key);
          if (other) { st.keys[other] = st.keys[k]; C.toast(`Swapped with “${C.store.KEY_LABELS[other]}”`); }
          st.keys[k] = key;
          C.store.save(); draw();
        };
        document.addEventListener('keydown', onKey, true);
      }
      if (act === 'xlsx') C.exporter.downloadXlsx();
      if (act === 'csv') C.exporter.downloadCsv(a.dataset.k);
      if (act === 'backup') { C.exporter.downloadBackup(); draw(); }
      if (act === 'wipe') {
        if (await C.confirm('Erase all data?', { ok: 'Erase everything', danger: true, detail: 'All sessions, routines and settings on this device will be deleted. Download a backup first if unsure. This cannot be undone.' })) {
          C.run.r = null; C.store.wipe(); C.app.applyTheme(); C.toast('All data erased'); draw();
        }
      }
    };
  };

  /* Run screen */
  V.run = (root) => {
    if (!C.run.r) { location.replace('#/'); return; }
    C.run.mount(root);
  };
})();
