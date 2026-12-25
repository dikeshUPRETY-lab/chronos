<p align="center"><img src="icons/icon-192.png" width="96" alt="Chronos icon"></p>

<h1 align="center">Chronos</h1>

<p align="center"><b>Turn time into measurable progress.</b><br>
A minimalist, keyboard-first timer, workout tracker and progress journal.<br>
No account. No install. No tracking. Works offline.</p>

---

## Why Chronos

Most workout and productivity apps want you to tap, type and scroll while you're out of breath or deep in focus.
Chronos does the bookkeeping for you: **type your reps, press Space, keep moving.** It times every exercise,
round and rest, then turns it into charts and records.

## Features

**Workout tracker**
- Build your own routines: warm-up, any exercises, rep targets (`12` or `10-15`), optional timed moves, rounds and rest.
- Two independent timers: a **session timer** that never stops and an **exercise timer** that resets for each move.
- Type reps with the number keys (or click the number); **Space** saves reps, time and round, then moves on.
- Automatic rest countdowns with 3-2-1 beeps, +15 s extension and skip.
- **Target time** (e.g. 25–30 min), with the option to keep adding rounds until you reach it.
- Undo anything with Backspace. Finish early, restart or discard from the pause menu.
- A summary with editable reps, round times and new personal records.

**Intervals**: EMOM, alternating EMOM, E2MOM / E3MOM, Death By and custom work/rest (Tabata, HIIT).
Each interval records your completion time and the rest you earned.

**Focus**: a Pomodoro with automatic breaks and long breaks, labels, categories and notes. Also a stopwatch with laps and a countdown (type `130` for 1:30).

**Quick start**: type plain phrases like *“Read for 30 minutes”*, *“Push-ups 12 reps 3 rounds”*,
*“EMOM 10 min 8 burpees”* or *“Tabata”*, then press Enter.

**Progress**
- Totals and personal records, plus monthly progress bars per exercise compared with last month (with a projection for the month).
- Per-exercise history: reps per set, time per set, week-by-week and month-by-month tables.
- Round 1 vs Round 2 vs Round 3, an activity calendar, weekly consistency and focus by category.

**Your data**
- Everything is saved automatically on your device, and an in-progress timer survives an accidental refresh.
- Export to **Excel (.xlsx)** with six organised sheets, or **CSV**. Back up and restore with one JSON file.

**Quality**
- Timers use timestamps, not tick counting, so they stay exact even in a background tab.
- Light and dark modes. Responsive from phone to desktop.
- Installable as an app (PWA) and works offline. Keyboard shortcuts are fully configurable.
- Zero dependencies: about 250 KB of plain HTML, CSS and JavaScript, with no build step.

## Get started

**Simplest:** download or clone this repository and open `index.html` in any modern browser
(Chrome, Edge, Firefox, Safari) on Linux, macOS or Windows.

**Recommended:** serve it locally to enable offline mode and "Install app":

```bash
git clone https://github.com/dikeshUPRETY-lab/chronos.git
cd chronos
python3 -m http.server 5178
```

Then open <http://localhost:5178>. You can also host the folder on any static host (GitHub Pages, Netlify) to use it on your phone.

## Keyboard shortcuts

| Key | During a workout |
|---|---|
| `Space` | Start · finish exercise · skip rest |
| `0`–`9` | Type reps (prefilled with your last count) |
| `↑` / `↓` | Reps +1 / −1 |
| `Backspace` | Delete a digit, or undo the last finished exercise |
| `→` / `←` | Skip / previous |
| `E` | +15 s rest |
| `Esc` | Pause menu |
| `F` / `M` | Full screen / mute |

From anywhere: `/` quick start, `P` Pomodoro, `W` workouts, `E` EMOM, `I` intervals, `S` stopwatch,
`C` countdown, `?` all shortcuts. Shortcuts never fire while you type in a field.

## Privacy & data

Chronos has no server, no analytics and no account. Your data stays in your browser's local storage on your device.

> ⚠️ Clearing your browser's **cookies and site data** (not just the cache) erases it. Chronos reminds you
> to download a backup every week. Keep it somewhere safe and restore it from **Settings → Your data**.

## Development

No build step and no dependencies.

```bash
node tests/run.js     # 15 tests: timer engines, statistics, quick start, export, backup
```

| Path | What it does |
|---|---|
| `js/util.js` | Formatting, timestamp clocks, sounds, dialogs |
| `js/store.js` | Persistent storage, defaults, backup / restore |
| `js/runners.js` | Timer engines: workout, EMOM/intervals, Pomodoro, stopwatch, countdown |
| `js/stats.js` | All statistics, computed from recorded sessions only |
| `js/charts.js` | Dependency-free SVG charts |
| `js/export.js` | CSV and native .xlsx writer |
| `js/views.js` | Pages: Today, Workouts, Intervals, Progress, History, Settings |
| `js/app.js` | Router, keyboard handling, theme |
| `sw.js` | Offline support |

Contributions are welcome: open an issue or a pull request, and run the tests first.

## License

[MIT](LICENSE)
