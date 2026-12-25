/* Chronos — CSV and native .xlsx export (dependency-free ZIP + SpreadsheetML writer). */
(function () {
  'use strict';
  const C = window.C;
  const enc = new TextEncoder();

  /* ---------- ZIP (stored, no compression) ---------- */
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    const now = new Date();
    const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
    const dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true); c.setUint16(36, 0, true);
      c.setUint32(38, 0, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const xml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  function sheetXml(rows) {
    const widths = [];
    rows.forEach((r) => r.forEach((v, i) => (widths[i] = Math.min(48, Math.max(widths[i] || 8, String(v == null ? '' : v).length + 2)))));
    const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = col(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
      if (v == null || v === '') return '';
      if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData></worksheet>`;
  }

  function xlsx(sheets) {
    const names = Object.keys(sheets);
    const safe = names.map((n) => n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    const files = [
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safe.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>` },
    ];
    names.forEach((n, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sheets[n]) }));
    return zip(files);
  }

  function csv(rows) {
    const cell = (v) => {
      if (v == null) return '';
      const s = String(v);
      return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }

  /* ---------- Tables built from recorded data ---------- */
  const sec = (ms) => Math.round((ms || 0) / 100) / 10;
  const min = (ms) => Math.round((ms || 0) / 6000) / 10;
  const KIND = { workout: 'Workout', emom: 'EMOM', interval: 'Intervals', focus: 'Focus (Pomodoro)', break: 'Break', stopwatch: 'Stopwatch', countdown: 'Countdown' };

  function tables() {
    const S = C.store.data.sessions;
    const t = {};
    t['Sessions'] = [['Date', 'Start', 'End', 'Type', 'Name', 'Category', 'Duration (min)', 'Duration', 'Exercise time (s)', 'Rest time (s)', 'Total reps', 'Rounds', 'Completed', 'Note']];
    S.forEach((s) => {
      const tr = C.stats.isTraining(s), w = tr ? C.stats.workoutSummary(s) : null;
      t['Sessions'].push([C.dayKey(s.start), C.fmtTime(s.start), C.fmtTime(s.end || s.start + s.duration), KIND[s.kind] || s.kind, s.name || '', s.category || '', min(s.duration), C.fmtClock(s.duration),
        w ? sec(w.exMs) : '', w ? sec(w.restMs) : '', w ? w.reps : '', w ? w.roundsDone : '', s.data && s.data.completed === false ? 'No' : 'Yes', s.note || '']);
    });
    t['Workout Sets'] = [['Date', 'Time', 'Session', 'Type', 'Round', 'Exercise', 'Reps', 'Target', 'Duration (s)', 'Seconds per rep']];
    S.forEach((s) => C.stats.setsOf(s).forEach((x) => t['Workout Sets'].push([C.dayKey(s.start), C.fmtTime(x.at || s.start), s.name, KIND[s.kind], x.round, x.exercise, x.reps, C.repsTarget(x.target, x.targetMax), sec(x.ms), x.reps ? Math.round((x.ms / x.reps) / 100) / 10 : ''])));
    t['Rounds'] = [['Date', 'Workout', 'Round', 'Round duration (s)', 'Exercise time (s)', 'Reps', 'Exercises', 'Rest after (s)']];
    S.filter((s) => s.kind === 'workout').forEach((s) => C.stats.workoutSummary(s).rounds.forEach((r) => t['Rounds'].push([C.dayKey(s.start), s.name, r.round, sec(r.ms), sec(r.exMs), r.reps, r.sets, sec(r.restAfter)])));
    t['Intervals'] = [['Date', 'Session', 'Mode', 'Interval', 'Exercise', 'Target', 'Reps', 'Work (s)', 'Rest earned (s)', 'Missed']];
    S.filter((s) => s.kind === 'emom' || s.kind === 'interval').forEach((s) => (s.data.intervals || []).forEach((iv) => {
      const parts = iv.parts && iv.parts.length ? iv.parts : [{ exercise: '', reps: '', target: '' }];
      parts.forEach((p) => t['Intervals'].push([C.dayKey(s.start), s.name, s.data.mode, iv.i + 1, p.exercise, p.target || '', p.reps, sec(iv.workMs), sec(iv.restMs), iv.missed ? 'Yes' : 'No']));
    }));
    t['Exercise Summary'] = [['Exercise', 'Sessions', 'Sets', 'Total reps', 'Total time (s)', 'Avg reps / set', 'Avg time / set (s)', 'Best time (s)', 'Max reps in a set']];
    C.stats.exercises().forEach((e) => t['Exercise Summary'].push([e.name, e.sessions, e.sets, e.reps, sec(e.ms), Math.round(e.avgReps * 10) / 10, sec(e.avgMs), sec(e.best), e.maxReps]));
    t['Daily Summary'] = [['Date', 'Tracked (min)', 'Focus (min)', 'Training (min)', 'Workouts', 'Focus sessions']];
    const dm = C.stats.dayMap();
    Object.keys(dm).sort().forEach((k) => { const d = dm[k]; t['Daily Summary'].push([k, min(d.total), min(d.focus), min(d.training), d.workouts, d.focusN]); });
    return t;
  }

  const stamp = () => C.dayKey(Date.now());
  C.exporter = {
    tables,
    xlsx,
    csv,
    downloadXlsx() { C.download(`chronos-${stamp()}.xlsx`, xlsx(tables())); },
    downloadCsv(name) {
      const t = tables();
      C.download(`chronos-${name.toLowerCase().replace(/\s+/g, '-')}-${stamp()}.csv`, csv(t[name]), 'text/csv;charset=utf-8');
    },
    downloadBackup() {
      C.download(`chronos-backup-${stamp()}.json`, C.store.backup(), 'application/json');
      C.store.data.lastBackup = Date.now();
      C.store.save();
    },
  };
})();
