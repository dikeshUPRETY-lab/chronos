/* Chronos — tiny dependency-free SVG charts. */
(function () {
  'use strict';
  const C = window.C;
  const W = 640;

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }
  function frame(h, top, fmt, pad) {
    let g = '';
    [0, 0.5, 1].forEach((f) => {
      const y = pad.t + (h - pad.t - pad.b) * (1 - f);
      g += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/>`;
      g += `<text class="axis" x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${C.esc(fmt(top * f))}</text>`;
    });
    return g;
  }
  function xLabels(labels, h, pad, xs) {
    const step = Math.max(1, Math.ceil(labels.length / 10));
    return labels.map((l, i) => (i % step === 0 || i === labels.length - 1 ? `<text class="axis" x="${xs(i)}" y="${h - 6}" text-anchor="middle">${C.esc(l)}</text>` : '')).join('');
  }

  C.chart = {
    /* items: [{label, value, title?}] */
    bars(items, o) {
      o = o || {};
      const h = o.h || 170, fmt = o.fmt || ((v) => C.fmtNum(v)), pad = { l: 44, r: 10, t: 12, b: 26 };
      if (!items.length) return '<div class="chart-empty">No data yet</div>';
      const top = niceMax(Math.max(...items.map((i) => i.value)));
      const bw = (W - pad.l - pad.r) / items.length;
      const xs = (i) => pad.l + bw * i + bw / 2;
      const ih = h - pad.t - pad.b;
      const bars = items.map((it, i) => {
        const bh = Math.max(it.value > 0 ? 2 : 0, (it.value / top) * ih);
        const w = Math.min(38, bw * 0.62);
        return `<rect class="bar ${it.cls || ''}" x="${xs(i) - w / 2}" y="${pad.t + ih - bh}" width="${w}" height="${bh}" rx="3"><title>${C.esc(it.title || it.label + ': ' + fmt(it.value))}</title></rect>`;
      }).join('');
      return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${C.esc(o.label || 'Bar chart')}">${frame(h, top, fmt, pad)}${bars}${xLabels(items.map((i) => i.label), h, pad, xs)}</svg>`;
    },

    /* points: [{label, value, title?}] */
    line(points, o) {
      o = o || {};
      const h = o.h || 170, fmt = o.fmt || ((v) => C.fmtNum(v)), pad = { l: 44, r: 14, t: 14, b: 26 };
      if (!points.length) return '<div class="chart-empty">No data yet</div>';
      const vals = points.map((p) => p.value);
      const top = niceMax(Math.max(...vals));
      const ih = h - pad.t - pad.b;
      const xs = (i) => (points.length === 1 ? (W + pad.l - pad.r) / 2 : pad.l + 8 + ((W - pad.l - pad.r - 16) * i) / (points.length - 1));
      const ys = (v) => pad.t + ih * (1 - v / top);
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p.value).toFixed(1)}`).join('');
      const area = points.length > 1 ? `<path class="area ${o.cls || ''}" d="${d}L${xs(points.length - 1)},${pad.t + ih}L${xs(0)},${pad.t + ih}Z"/>` : '';
      const dots = points.map((p, i) => `<circle class="dot ${o.cls || ''}" cx="${xs(i)}" cy="${ys(p.value)}" r="3.5"><title>${C.esc(p.title || p.label + ': ' + fmt(p.value))}</title></circle>`).join('');
      return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${C.esc(o.label || 'Line chart')}">${frame(h, top, fmt, pad)}${area}<path class="line ${o.cls || ''}" d="${d}"/>${dots}${xLabels(points.map((p) => p.label), h, pad, xs)}</svg>`;
    },

    /* Horizontal bars in HTML: [{label, value, sub}] */
    hbars(items, fmt) {
      if (!items.length) return '<div class="chart-empty">No data yet</div>';
      const top = Math.max(...items.map((i) => i.value)) || 1;
      return `<div class="hbars">${items.map((i) => `<div class="hbar"><span class="hbar-l">${C.esc(i.label)}</span><span class="hbar-track"><i style="width:${((i.value / top) * 100).toFixed(1)}%"></i></span><span class="hbar-v">${C.esc(fmt ? fmt(i.value) : i.value)}</span></div>`).join('')}</div>`;
    },
  };
})();
