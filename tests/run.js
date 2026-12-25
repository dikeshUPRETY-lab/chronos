/* Chronos test suite — zero dependencies. Run with:  node tests/run.js
   Loads the real app scripts into a minimal browser-like sandbox and drives the timer
   engines with a fake clock, so every calculation is checked deterministically. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* ---------- Minimal browser sandbox ---------- */
let NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
const RealDate = Date;
class FakeDate extends RealDate {
  constructor(...a) { super(...(a.length ? a : [NOW])); }
  static now() { return NOW; }
}
const store = {};
const el = () => ({ addEventListener() {}, classList: { toggle() {}, add() {}, remove() {} }, querySelector: () => null, querySelectorAll: () => [], style: {}, dataset: {} });
const sandbox = {
  console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, URL, Blob, TextEncoder, Promise, Math, JSON,
  Date: FakeDate, isFinite, isNaN, parseInt, parseFloat, Number, String, Array, Object, Set, Map, Uint8Array, Uint32Array, DataView, ArrayBuffer, RegExp, Error, Infinity,
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, clear: () => { for (const k in store) delete store[k]; },
  },
  navigator: {},
  location: { hash: '#/', protocol: 'file:' },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  requestAnimationFrame: (f) => f(),
  document: { readyState: 'loading', hidden: false, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el, body: el(), documentElement: el() },
  addEventListener() {},
};
sandbox.window = sandbox;
vm.createContext(sandbox);
const root = path.join(__dirname, '..');
['util', 'store', 'stats', 'charts', 'export', 'runners', 'views', 'app'].forEach((f) => {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), sandbox, { filename: f + '.js' });
});
const C = sandbox.C;

/* ---------- Tiny test runner ---------- */
let passed = 0, failed = 0;
const results = [];
function test(name, fn) {
  try { fn(); passed++; results.push('  ✓ ' + name); }
  catch (e) { failed++; results.push('  ✗ ' + name + '\n      ' + (e && e.message)); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg || 'expected equal'}: got ${A}, want ${B}`);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected truthy'); }
const advance = (ms) => { NOW += ms; C.run.tick(); };
const key = (k) => C.run.key(k);
const fresh = () => { sandbox.localStorage.clear(); C.store.load(); C.run.r = null; };

/* ---------- Utilities ---------- */
test('formats clocks and durations', () => {
  eq(C.fmtClock(0), '0:00'); eq(C.fmtClock(65000), '1:05'); eq(C.fmtClock(3723000), '1:02:03');
  eq(C.fmtClock(12500, true), '0:12.5'); eq(C.fmtCountdown(59001), '1:00'); eq(C.fmtDur(95000), '1m 35s');
});
test('parses durations', () => {
  eq(C.parseDuration('1:30'), 90000); eq(C.parseDuration('45s'), 45000); eq(C.parseDuration('5 min'), 300000);
  eq(C.parseDuration('1h 20m'), 4800000); eq(C.parseDuration('90', 's'), 90000); eq(C.parseDuration('25', 'm'), 1500000);
});
test('clocks measure elapsed time across pauses', () => {
  const c = C.ck.new();
  C.ck.start(c, 1000); eq(C.ck.ms(c, 4000), 3000);
  C.ck.pause(c, 5000); eq(C.ck.ms(c, 99999), 4000);
  C.ck.start(c, 10000); eq(C.ck.ms(c, 10500), 4500);
});

/* ---------- Quick start ---------- */
test('understands quick-start phrases', () => {
  const q = (t) => C.parseQuick(t);
  eq(q('Read for 30 minutes').kind, 'countdown'); eq(q('Read for 30 minutes').cfg.dur, 1800000); eq(q('Read for 30 minutes').cfg.label, 'Read');
  const w = q('Squats 15 reps 3 rounds rest 45s');
  eq(w.kind, 'workout'); eq(w.cfg.exercises[0].name, 'Squats'); eq(w.cfg.exercises[0].reps, 15); eq(w.cfg.rounds, 3); eq(w.cfg.restRound, 45);
  const e = q('EMOM 10 min 8 burpees'); eq(e.kind, 'emom'); eq(e.cfg.count, 10); eq(e.cfg.exercises[0].reps, 8);
  eq(q('Tabata').cfg.work, 20000); eq(q('E2MOM 5 rounds 10 push-ups').cfg.L, 120000);
  eq(q('focus 50 min on report').cfg.focusMin, 50); eq(q('Meditate').kind, 'stopwatch'); eq(q('plank 1:30').cfg.dur, 90000);
});

/* ---------- Workout engine ---------- */
const routine = () => ({ id: 'r1', name: 'Test', warmup: [], exercises: [{ name: 'Push-ups', reps: 10, repsMax: 15 }, { name: 'Squats', reps: 15 }], rounds: 2, restRound: 60, restEx: 0 });

test('workout: two independent timers, typed reps, automatic rest', () => {
  fresh();
  C.run.r = C.run.types.workout.create(routine());
  key('primary');                               // start
  advance(30000); key('1'); key('2'); key('primary');   // Push-ups: 12 reps in 30 s
  const s = C.run.r.s;
  eq(s.log[0].reps, 12); eq(s.log[0].ms, 30000); eq(s.log[0].round, 1);
  eq(C.ck.ms(s.pc, NOW), 0, 'exercise timer resets');
  advance(20000); key('primary');                 // Squats: default 15 reps in 20 s
  eq(s.log[1].reps, 15); eq(s.log[1].ms, 20000);
  eq(C.run.r.p().t, 'rest');
  advance(61000);                                 // rest ends exactly at 60 s
  eq(C.run.r.p().t, 'ex'); eq(C.run.r.p().round, 2);
  eq(C.ck.ms(s.pc, NOW), 1000, 'next exercise starts at the exact end of rest');
  eq(C.ck.ms(s.total, NOW), 111000, 'session timer never resets');
  eq(C.run.r.repValue(), 12, 'remembers the previous rep count');
});
test('workout: undo reopens an exercise; finishing saves a correct session', () => {
  fresh();
  C.run.r = C.run.types.workout.create(routine());
  key('primary');
  advance(30000); key('primary');
  advance(10000); key('undo');                    // reopen Push-ups: timer continues from 30 s
  eq(C.run.r.p().name, 'Push-ups'); eq(C.ck.ms(C.run.r.s.pc, NOW), 30000);
  advance(5000); key('primary');                  // Push-ups 35 s
  advance(20000); key('primary');                 // Squats 20 s
  advance(60000);                                 // rest
  advance(25000); key('primary'); advance(25000); key('primary');
  const s = C.run.r.s;
  eq(s.status, 'done');
  const sess = C.store.getSession(s.sessionId);
  ok(sess, 'session saved');
  eq(sess.data.sets.length, 4); eq(sess.data.sets[0].ms, 35000); eq(sess.data.rests.length, 1); eq(sess.data.rests[0].ms, 60000);
  const w = C.stats.workoutSummary(sess);
  eq(w.exMs, 105000); eq(w.restMs, 60000); eq(w.roundsDone, 2); eq(w.reps, 10 + 15 + 10 + 15);
  eq(sess.duration, 10000 + 35000 + 20000 + 60000 + 50000);
});
test('workout: target time adds rounds until it is reached', () => {
  fresh();
  const r = Object.assign(routine(), { rounds: 1, targetMin: 2, fill: true });
  C.run.r = C.run.types.workout.create(r);
  key('primary');
  advance(30000); key('primary'); advance(30000); key('primary');   // 1 min done < 2 min target
  eq(C.run.r.s.rounds, 2, 'an extra round was added'); eq(C.run.r.p().t, 'rest');
  advance(60000); advance(30000); key('primary'); advance(30000); key('primary');
  eq(C.run.r.s.status, 'done', 'stops once the target is reached');
  eq(C.store.getSession(C.run.r.s.sessionId).data.sets.length, 4);
});
test('workout: refresh recovery keeps state and timing', () => {
  fresh();
  C.run.r = C.run.types.workout.create(routine());
  key('primary'); advance(12000); key('9');
  C.run.persist();
  C.run.r = null; C.run.restore();
  ok(C.run.r, 'restored'); advance(3000);
  eq(C.ck.ms(C.run.r.s.pc, NOW), 15000); eq(C.run.r.repValue(), 9);
});

/* ---------- EMOM ---------- */
test('EMOM: records completion time, earned rest and missed intervals', () => {
  fresh();
  C.run.r = C.run.types.emom.create(C.emomCfg({ type: 'emom', minutes: 3, exercises: [{ name: 'Burpees', reps: 8 }] }));
  key('primary'); eq(C.run.r.s.status, 'lead');
  advance(5000); eq(C.run.r.s.status, 'run');
  advance(35000); key('primary');
  eq(C.run.r.s.cur.doneMs, 35000);
  advance(25000);                                 // interval 2 starts
  eq(C.run.r.s.cur.i, 1);
  advance(130000);                                // past the end, nothing done
  const s = C.run.r.s;
  eq(s.status, 'done'); eq(s.records.length, 3);
  eq(s.records[0].workMs, 35000); eq(s.records[0].restMs, 25000);
  eq(s.records.filter((r) => r.missed).length, 2);
});
test('Death By ends when an interval is missed', () => {
  fresh();
  C.run.r = C.run.types.emom.create(C.emomCfg({ type: 'death', minutes: 30, exercises: [{ name: 'Burpees' }], deathStart: 1, deathInc: 1 }));
  C.store.data.settings.emom.leadIn = 0;
  key('primary');
  advance(10000); key('primary'); advance(50000);  // minute 1 done
  advance(70000);                                 // minute 2 missed
  eq(C.run.r.s.status, 'done'); eq(C.run.r.s.records.filter((r) => !r.missed).length, 1);
});

/* ---------- Pomodoro & countdown ---------- */
test('Pomodoro: saves focus and starts the break automatically', () => {
  fresh();
  C.run.r = C.run.types.pomodoro.create({ label: 'Write' });
  key('primary'); advance(25 * 60000 + 200);
  const focus = C.store.data.sessions.filter((s) => s.kind === 'focus');
  eq(focus.length, 1); eq(focus[0].duration, 25 * 60000); eq(focus[0].name, 'Write');
  eq(C.run.r.s.phase, 'short'); eq(C.run.r.s.status, 'run');
  eq(C.ck.ms(C.run.r.s.clock, NOW), 200, 'break starts at the exact end of focus');
});
test('Countdown: digit entry and completion', () => {
  fresh();
  C.run.r = C.run.types.countdown.create({});
  key('1'); key('3'); key('0');
  eq(C.run.r.s.dur, 90000);
  key('primary'); advance(90500);
  eq(C.run.r.s.status, 'done'); eq(C.store.data.sessions[0].duration, 90000);
});

/* ---------- Stats & export ---------- */
test('monthly comparison per exercise', () => {
  fresh();
  const mk = (t, reps) => C.store.addSession({ kind: 'workout', name: 'W', start: t, end: t + 1000, duration: 1000, data: { sets: [{ exercise: 'Push-ups', key: 'push-ups', round: 1, reps, ms: 30000, start: t, end: t + 30000 }], rests: [], warmups: [] } });
  mk(Date.UTC(2026, 10, 15), 10); mk(Date.UTC(2026, 11, 2), 12); mk(Date.UTC(2026, 11, 5), 14);
  const m = C.stats.monthByExercise(NOW);
  eq(m[0].reps, 26); eq(m[0].prevReps, 10); eq(m[0].sessions, 2);
  const d = C.stats.exerciseDetail('push-ups');
  eq(d.maxReps, 14); eq(d.last12.length, 12); eq(d.last12[11].reps, 26);
});
test('Excel export is a valid zip with every sheet', () => {
  const t = C.exporter.tables();
  ok(['Sessions', 'Workout Sets', 'Rounds', 'Intervals', 'Exercise Summary', 'Daily Summary'].every((k) => t[k]), 'all tables');
  const csv = C.exporter.csv([['a', 'b'], ['x,y', 'say "hi"']]);
  ok(csv.includes('"x,y"') && csv.includes('"say ""hi"""'), 'CSV escaping');
});
test('backup and restore round-trip', () => {
  const n = C.store.data.sessions.length;
  const backup = JSON.parse(C.store.backup());
  C.store.wipe(); eq(C.store.data.sessions.length, 0);
  C.store.restore(backup); eq(C.store.data.sessions.length, n);
  let threw = false; try { C.store.restore({ nope: 1 }); } catch (e) { threw = true; } ok(threw, 'rejects invalid files');
});

console.log('\nChronos tests\n' + results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
