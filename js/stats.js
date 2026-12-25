/* Chronos — statistics computed from real recorded sessions only. */
(function () {
  'use strict';
  const C = window.C;
  const TRAINING = new Set(['workout', 'emom', 'interval']);
  const sessions = () => C.store.data.sessions;
  const max = (a) => (a.length ? Math.max(...a) : 0);
  const min = (a) => (a.length ? Math.min(...a) : 0);
  const avg = (a) => (a.length ? C.sum(a) / a.length : 0);
  const memo = { rev: -1 };

  C.monthStart = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
  C.addMonths = (ts, n) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); };

  const st = (C.stats = {
    isTraining: (s) => TRAINING.has(s.kind),
    isBreak: (s) => s.kind === 'break',
    isFocus: (s) => !TRAINING.has(s.kind) && s.kind !== 'break',
    avg, max, min,

    /* Flatten every recorded set (workout sets + EMOM/interval parts) */
    setsOf(s) {
      if (!s || !s.data) return [];
      if (s.kind === 'workout') return (s.data.sets || []).map((x) => Object.assign({ sid: s.id, at: x.start || s.start, src: 'workout' }, x));
      if (s.kind === 'emom' || s.kind === 'interval') {
        const out = [];
        (s.data.intervals || []).forEach((iv) =>
          (iv.parts || []).forEach((p) => {
            if (!p.exercise) return;
            out.push({ sid: s.id, at: s.start + iv.i * ((s.data.cfg && s.data.cfg.L) || 60000), src: s.kind, exercise: p.exercise, key: p.key || C.exKey(p.exercise), reps: p.reps || 0, target: p.target || 0, ms: p.ms || 0, round: iv.i + 1 });
          })
        );
        return out;
      }
      return [];
    },
    allSets() {
      // Cached until the data changes (every save bumps the store revision).
      if (memo.rev === C.store.rev && memo.data === C.store.data && memo.n === sessions().length) return memo.sets;
      const out = [];
      sessions().forEach((s) => { if (TRAINING.has(s.kind)) out.push(...st.setsOf(s)); });
      Object.assign(memo, { rev: C.store.rev, data: C.store.data, n: sessions().length, sets: out });
      return out;
    },

    workoutSummary(s) {
      const d = s.data || {};
      if (s.kind !== 'workout') {
        const iv = d.intervals || [];
        const sets = st.setsOf(s);
        return {
          total: s.duration, exMs: C.sum(iv, (x) => x.workMs), restMs: C.sum(iv, (x) => x.restMs), warmMs: 0,
          reps: C.sum(sets, (x) => x.reps), sets: sets.length, roundsDone: iv.filter((x) => !x.missed).length,
          intervals: iv.length, missed: iv.filter((x) => x.missed).length, avgEx: avg(iv.filter((x) => !x.missed).map((x) => x.workMs)),
          rounds: [], avgRound: avg(iv.map((x) => x.workMs + x.restMs)),
        };
      }
      const sets = d.sets || [], rests = d.rests || [], warm = d.warmups || [];
      const groups = {};
      sets.forEach((x) => (groups[x.round] = groups[x.round] || []).push(x));
      const rounds = Object.keys(groups).map(Number).sort((a, b) => a - b).map((r) => {
        const g = groups[r];
        const exMs = C.sum(g, (x) => x.ms);
        const span = g.every((x) => x.start && x.end) ? max(g.map((x) => x.end)) - min(g.map((x) => x.start)) : 0;
        return { round: r, sets: g.length, reps: C.sum(g, (x) => x.reps), exMs, ms: Math.max(span, exMs), restAfter: C.sum(rests.filter((x) => x.round === r && x.kind === 'round'), (x) => x.ms) };
      });
      const exMs = C.sum(sets, (x) => x.ms);
      return {
        total: s.duration, exMs, restMs: C.sum(rests, (x) => x.ms), warmMs: C.sum(warm, (x) => x.ms),
        reps: C.sum(sets, (x) => x.reps), sets: sets.length, rounds, roundsDone: rounds.length,
        avgEx: sets.length ? exMs / sets.length : 0, avgRound: avg(rounds.map((r) => r.ms)),
      };
    },

    /* Totals between two timestamps */
    range(from, to) {
      const out = { total: 0, focus: 0, training: 0, breaks: 0, pomos: 0, workouts: 0, count: 0, reps: 0 };
      sessions().forEach((s) => {
        if (s.start < from || s.start >= to) return;
        if (s.kind === 'break') { out.breaks += s.duration; return; }
        out.total += s.duration;
        out.count++;
        if (TRAINING.has(s.kind)) {
          out.training += s.duration;
          out.workouts++;
          out.reps += C.sum(st.setsOf(s), (x) => x.reps);
        } else out.focus += s.duration;
        if (s.kind === 'focus' && s.data && s.data.completed) out.pomos++;
      });
      return out;
    },
    today() { const a = C.dayStart(Date.now()); return st.range(a, C.addDays(a, 1)); },
    week() { const a = C.weekStart(Date.now()); return st.range(a, C.addDays(a, 7)); },

    dayMap() {
      const m = {};
      sessions().forEach((s) => {
        if (s.kind === 'break') return;
        const k = C.dayKey(s.start);
        const d = (m[k] = m[k] || { total: 0, focus: 0, training: 0, workouts: 0, focusN: 0, sessions: [] });
        d.total += s.duration;
        d.sessions.push(s);
        if (TRAINING.has(s.kind)) { d.training += s.duration; d.workouts++; } else { d.focus += s.duration; d.focusN++; }
      });
      return m;
    },

    streak() {
      const m = st.dayMap();
      let day = C.dayStart(Date.now());
      if (!m[C.dayKey(day)]) day = C.addDays(day, -1);
      let n = 0;
      while (m[C.dayKey(day)]) { n++; day = C.addDays(day, -1); }
      return n;
    },
    bestStreak() {
      const keys = Object.keys(st.dayMap()).sort();
      let best = 0, cur = 0, prev = null;
      keys.forEach((k) => {
        const t = new Date(k + 'T12:00:00').getTime();
        cur = prev != null && Math.round((t - prev) / 86400000) === 1 ? cur + 1 : 1;
        best = Math.max(best, cur);
        prev = t;
      });
      return best;
    },

    /* Exercise index: per-exercise aggregates */
    exercises() {
      const map = {};
      st.allSets().forEach((x) => {
        const e = (map[x.key] = map[x.key] || { key: x.key, name: x.exercise, sets: 0, reps: 0, ms: 0, sids: new Set(), last: 0, maxReps: 0, best: Infinity });
        e.name = x.exercise;
        e.sets++;
        e.reps += x.reps || 0;
        e.ms += x.ms || 0;
        e.sids.add(x.sid);
        e.last = Math.max(e.last, x.at || 0);
        e.maxReps = Math.max(e.maxReps, x.reps || 0);
        if (x.ms > 0) e.best = Math.min(e.best, x.ms);
      });
      return Object.values(map).map((e) => Object.assign(e, { sessions: e.sids.size, avgMs: e.sets ? e.ms / e.sets : 0, avgReps: e.sets ? e.reps / e.sets : 0, best: isFinite(e.best) ? e.best : 0 })).sort((a, b) => b.sessions - a.sessions || b.sets - a.sets);
    },

    exerciseDetail(key) {
      const sets = st.allSets().filter((x) => x.key === key);
      const bySid = {};
      sets.forEach((x) => (bySid[x.sid] = bySid[x.sid] || []).push(x));
      const hist = Object.keys(bySid).map((sid) => {
        const g = bySid[sid];
        const sess = C.store.getSession(sid);
        return {
          sid, at: sess ? sess.start : g[0].at, name: sess ? sess.name : '', sets: g.length,
          reps: C.sum(g, (x) => x.reps), avgReps: avg(g.map((x) => x.reps)), avgMs: avg(g.map((x) => x.ms)),
          best: min(g.filter((x) => x.ms > 0).map((x) => x.ms)), maxReps: max(g.map((x) => x.reps)),
        };
      }).sort((a, b) => a.at - b.at);
      const weeks = {};
      sets.forEach((x) => (weeks[C.weekStart(x.at)] = weeks[C.weekStart(x.at)] || []).push(x));
      const weekly = Object.keys(weeks).map(Number).sort((a, b) => a - b).map((w) => {
        const g = weeks[w];
        return { week: w, sets: g.length, reps: C.sum(g, (x) => x.reps), avgReps: avg(g.map((x) => x.reps)), avgMs: avg(g.map((x) => x.ms)), best: min(g.filter((x) => x.ms > 0).map((x) => x.ms)) };
      });
      const months = {};
      sets.forEach((x) => (months[C.monthStart(x.at)] = months[C.monthStart(x.at)] || []).push(x));
      const monthRow = (m) => {
        const g = months[m] || [];
        return { month: m, sets: g.length, sessions: new Set(g.map((x) => x.sid)).size, reps: C.sum(g, (x) => x.reps), ms: C.sum(g, (x) => x.ms), avgReps: avg(g.map((x) => x.reps)), avgMs: avg(g.map((x) => x.ms)), best: min(g.filter((x) => x.ms > 0).map((x) => x.ms)), maxReps: max(g.map((x) => x.reps)) };
      };
      const monthly = Object.keys(months).map(Number).sort((a, b) => a - b).map(monthRow);
      const m0 = C.monthStart(Date.now());
      const last12 = [];
      for (let i = 11; i >= 0; i--) last12.push(monthRow(C.addMonths(m0, -i)));
      const paced = sets.filter((x) => x.reps > 0 && x.ms > 0);
      return {
        name: sets.length ? sets[sets.length - 1].exercise : key, sets, hist, weekly, monthly, last12,
        totalReps: C.sum(sets, (x) => x.reps), totalMs: C.sum(sets, (x) => x.ms), sessions: hist.length,
        avgMs: avg(sets.map((x) => x.ms)), best: min(sets.filter((x) => x.ms > 0).map((x) => x.ms)),
        maxReps: max(sets.map((x) => x.reps)), avgReps: avg(sets.map((x) => x.reps)),
        bestPace: paced.length ? min(paced.map((x) => x.ms / x.reps)) : 0,
        mostInSession: max(hist.map((h) => h.reps)),
      };
    },

    /* New personal records achieved in a session (vs. everything before it) */
    prsFor(sess) {
      const mine = st.setsOf(sess);
      const before = st.allSets().filter((x) => x.sid !== sess.id && x.at < sess.start);
      const out = [];
      const keys = [...new Set(mine.map((x) => x.key))];
      keys.forEach((k) => {
        const m = mine.filter((x) => x.key === k), b = before.filter((x) => x.key === k);
        if (!b.length) return;
        const mr = max(m.map((x) => x.reps)), br = max(b.map((x) => x.reps));
        if (mr > br) out.push(`${m[0].exercise}: ${mr} reps in one set (prev. ${br})`);
        const mt = C.sum(m, (x) => x.reps), bt = max(Object.values(b.reduce((a, x) => ((a[x.sid] = (a[x.sid] || 0) + x.reps), a), {})));
        if (mt > bt && mt > mr) out.push(`${m[0].exercise}: ${mt} total reps (prev. ${bt})`);
      });
      return out;
    },

    /* Per-exercise totals for one calendar month, compared with the month before. */
    monthByExercise(ref) {
      const m0 = C.monthStart(ref || Date.now()), m1 = C.addMonths(m0, 1), mp = C.addMonths(m0, -1);
      const map = {};
      st.allSets().forEach((x) => {
        if (x.at < mp || x.at >= m1) return;
        const e = (map[x.key] = map[x.key] || { key: x.key, name: x.exercise, reps: 0, sets: 0, ms: 0, prevReps: 0, prevSets: 0, sids: new Set() });
        if (x.at >= m0) { e.reps += x.reps || 0; e.sets++; e.ms += x.ms || 0; e.sids.add(x.sid); e.name = x.exercise; }
        else { e.prevReps += x.reps || 0; e.prevSets++; }
      });
      return Object.values(map).map((e) => Object.assign(e, { sessions: e.sids.size })).sort((a, b) => b.reps - a.reps || b.prevReps - a.prevReps);
    },
    /* How much of a month has passed (1 for past months, 0 for future ones). */
    monthElapsed(ref) {
      const m0 = C.monthStart(ref || Date.now()), m1 = C.addMonths(m0, 1), now = Date.now();
      return now >= m1 ? 1 : now <= m0 ? 0 : (now - m0) / (m1 - m0);
    },

    exerciseNames() {
      const names = new Map();
      C.store.data.routines.forEach((r) => (r.exercises || []).concat(r.warmup || []).forEach((e) => e.name && names.set(C.exKey(e.name), e.name)));
      st.allSets().forEach((x) => names.set(x.key, x.exercise));
      return [...names.values()].sort((a, b) => a.localeCompare(b));
    },

    lastDone(routineId) {
      const s = sessions();
      for (let i = s.length - 1; i >= 0; i--) if (s[i].routineId === routineId) return s[i].start;
      return 0;
    },
  });
})();
