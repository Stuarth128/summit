'use strict';
/* Summit: drawing helpers, illustrations, charts and the edit sheet. */

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cur = () => (P.profile().currency || 'L');
const money = n => cur() + Math.round(Number(n) || 0).toLocaleString('en-US');
const num = n => (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('en-US');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pctOf = (a, b) => b > 0 ? clamp(Math.round(a / b * 100), 0, 100) : 0;

const ICON = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  card: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10.5h18"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  bowl: '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M9 7c0-1.5 1.5-1.5 1.5-3M13.5 7c0-1.5 1.5-1.5 1.5-3"/>',
  pad: '<rect x="3" y="8" width="18" height="10" rx="5"/><path d="M8 11v4M6 13h4M15.5 12h.01M18 14h.01"/>',
  commit: '<circle cx="12" cy="12" r="3.5"/><path d="M3 12h5.5M15.5 12H21"/>',
  flame: '<path d="M12 3c1 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1.5 2 1.5 2 .5-3-.5-5 1.5-8z"/>',
  battery: '<rect x="3" y="8" width="16" height="9" rx="2"/><path d="M21.5 11v3M6.5 11v3"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.500 12h17M6 6l12 12M18 6L6 18"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  coins: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.700 3.100 3 7 3s7-1.300 7-3V7M5 12v5c0 1.700 3.100 3 7 3s7-1.300 7-3v-5"/>',
  overview: '<path d="M3 19l6-10 3.5 5.5L15 11l6 8z"/><path d="M9 9l1.6 2.6"/>',
  goals: '<path d="M6 21V4"/><path d="M6 5h11l-2.5 3.5L17 12H6"/>',
  planner: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  habits: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8"/><path d="M20 4v4h-4"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 16"/><path d="M4 20v-4h4"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  reflect: '<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  flag: '<path d="M6 21V4"/><path d="M6 5h11l-2.5 3.5L17 12H6"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sync: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8"/><path d="M20 4v4h-4"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 16"/><path d="M4 20v-4h4"/>',
  money: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.700 3.100 3 7 3s7-1.300 7-3V7M5 12v5c0 1.700 3.100 3 7 3s7-1.300 7-3v-5"/>',
  bolt: '<path d="M13 3L5 13.5h6L10 21l9-11h-6z"/>',
  camera: '<path d="M4 8h3.500l1.500-2.500h6L16.500 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.500" r="3.500"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>'
};
const icon = (name, cls) => '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICON[name] || '') + '</svg>';

/* ---------- illustrations ---------- */
const Art = {
  /* the year as a climb: base camp, four camps, and a marker where you are */
  route(progress, camp) {
    const pts = [[24, 150], [98, 121], [170, 96], [240, 66], [312, 26]];
    const seg = clamp(Math.floor(progress), 0, 3), f = clamp(progress - seg, 0, 1);
    const a = pts[seg], b = pts[seg + 1] || pts[4];
    const mx = progress >= 4 ? pts[4][0] : a[0] + (b[0] - a[0]) * f, my = progress >= 4 ? pts[4][1] : a[1] + (b[1] - a[1]) * f;
    const path = 'M24 150 C50 146 70 132 98 121 S150 104 170 96 S220 78 240 66 S292 44 312 26';
    let camps = '';
    pts.forEach((p, i) => {
      const reached = progress >= i;
      camps += '<g class="camp ' + (reached ? 'reached' : '') + '"><circle cx="' + p[0] + '" cy="' + p[1] + '" r="5.5"/>' +
        '<text x="' + p[0] + '" y="' + (p[1] + 19) + '" text-anchor="middle">' + (i === 0 ? 'Base' : i === 4 ? 'Summit' : 'Camp ' + i) + '</text></g>';
    });
    return '<svg class="route" viewBox="0 0 340 178" role="img" aria-label="Your route through the year: ' + esc(camp) + '">' +
      '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sky-a"/><stop offset="1" class="sky-b"/></linearGradient>' +
      '<linearGradient id="rock" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="rock-a"/><stop offset="1" class="rock-b"/></linearGradient></defs>' +
      '<rect width="340" height="178" rx="18" fill="url(#sky)"/>' +
      '<circle class="orb" cx="70" cy="42" r="15"/>' +
      '<path class="ridge-far" d="M0 128 L46 92 L78 110 L128 64 L170 98 L214 58 L262 92 L300 70 L340 96 V178 H0z"/>' +
      '<path class="ridge" fill="url(#rock)" d="M0 166 L40 148 L98 124 L140 110 L172 98 L206 84 L242 68 L276 50 L312 22 L340 46 V178 H0z"/>' +
      '<path class="snow" d="M312 22 L296 36 L304 38 L298 48 L312 40 L322 50 L326 38 L340 46z"/>' +
      '<g class="contours"><path d="M10 172 C80 150 150 150 210 120"/><path d="M60 176 C130 160 200 150 262 104"/><path d="M130 178 C200 166 260 150 318 92"/></g>' +
      '<path class="trail" d="' + path + '"/>' + camps +
      '<g class="summit-flag"><path d="M312 26 V6"/><path d="M312 7 h13 l-3.5 4 3.5 4 h-13z"/></g>' +
      '<g class="me" transform="translate(' + mx.toFixed(1) + ' ' + my.toFixed(1) + ')"><circle r="9" class="halo"/><circle r="4.5"/></g>' +
      '</svg>';
  },
  tent() {
    return '<svg class="tent" viewBox="0 0 200 130" aria-hidden="true"><path class="ridge-far" d="M0 100 L40 60 L70 82 L110 36 L150 78 L200 50 V130 H0z"/>' +
      '<path class="tent-a" d="M60 112 L100 56 L140 112z"/><path class="tent-b" d="M100 56 L112 112 H88z"/><path class="pole" d="M100 56 V40"/><path class="pennant" d="M100 41 h16 l-4 4.5 4 4.5 h-16z"/>' +
      '<path class="ground" d="M20 112 H180"/></svg>';
  },
  ring(pct, label, sub, size) {
    const r = 42, c = 2 * Math.PI * r, p = pct == null ? 0 : clamp(pct, 0, 100);
    return '<svg class="ring" viewBox="0 0 100 100" style="width:' + (size || 96) + 'px" role="img" aria-label="' + esc(label + ' ' + (sub || '')) + '">' +
      '<circle class="ring-bg" cx="50" cy="50" r="' + r + '"/>' +
      (p > 0 ? '<circle class="ring-fg" cx="50" cy="50" r="' + r + '" stroke-dasharray="' + (c * p / 100).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 50 50)"/>' : '') +
      '<text x="50" y="' + (sub ? 46 : 50) + '" class="ring-num">' + esc(label) + '</text><text x="50" y="70" class="ring-sub">' + esc(sub || '') + '</text></svg>';
  },
  /* Wheel of Life: a filled shape for now, a dashed outline for where the year started */
  wheel(areas) {
    const n = areas.length, cx = 150, cy = 140, R = 96;
    if (!n) return '';
    const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * v / 10, cy + Math.sin(a) * R * v / 10]; };
    let grid = '';
    [2, 4, 6, 8, 10].forEach(v => { grid += '<polygon class="wheel-grid" points="' + areas.map((_, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ') + '"/>'; });
    let spokes = '', labels = '', dots = '';
    areas.forEach((a, i) => {
      const e = pt(i, 10), l = pt(i, 12.6), p = pt(i, a.score || 0);
      spokes += '<line class="wheel-grid" x1="' + cx + '" y1="' + cy + '" x2="' + e[0].toFixed(1) + '" y2="' + e[1].toFixed(1) + '"/>';
      const anchor = Math.abs(l[0] - cx) < 12 ? 'middle' : l[0] > cx ? 'start' : 'end';
      labels += '<g class="wheel-label" data-act="editArea" data-id="' + esc(a.id) + '" role="button" tabindex="0"><text x="' + l[0].toFixed(1) + '" y="' + l[1].toFixed(1) + '" text-anchor="' + anchor + '">' + esc(a.name) + '</text>' +
        '<text class="wheel-score" x="' + l[0].toFixed(1) + '" y="' + (l[1] + 13).toFixed(1) + '" text-anchor="' + anchor + '">' + (a.score || 0) + '</text></g>';
      dots += '<circle class="wheel-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5"/>';
    });
    const poly = k => areas.map((a, i) => pt(i, a[k] || 0).map(x => x.toFixed(1)).join(',')).join(' ');
    return '<svg class="wheel" viewBox="0 0 300 284" role="img" aria-label="Wheel of Life">' + grid + spokes +
      '<polygon class="wheel-start" points="' + poly('start') + '"/><polygon class="wheel-now" points="' + poly('score') + '"/>' + dots + labels + '</svg>';
  },
  jar(pct) {
    const h = 86 * clamp(pct, 0, 100) / 100;
    return '<svg class="jar" viewBox="0 0 90 120" aria-hidden="true"><defs><clipPath id="jarclip"><path d="M18 26 H72 Q80 34 80 46 V100 Q80 112 68 112 H22 Q10 112 10 100 V46 Q10 34 18 26z"/></clipPath></defs>' +
      '<g clip-path="url(#jarclip)"><rect class="jar-bg" x="0" y="0" width="90" height="120"/><rect class="jar-fill" x="0" y="' + (112 - h).toFixed(1) + '" width="90" height="' + (h + 2).toFixed(1) + '"/>' +
      '<path class="jar-wave" d="M0 ' + (112 - h).toFixed(1) + ' q11 -5 22 0 t22 0 t22 0 t24 0 v6 H0z"/></g>' +
      '<path class="jar-line" d="M18 26 H72 Q80 34 80 46 V100 Q80 112 68 112 H22 Q10 112 10 100 V46 Q10 34 18 26z"/><rect class="jar-lid" x="20" y="12" width="50" height="12" rx="4"/></svg>';
  },
  gauge(value, max, target, unit) {
    const r = 54, len = Math.PI * r, p = clamp(value / max, 0, 1);
    const ta = Math.PI * (1 - target / max), tx = 70 + Math.cos(ta) * r, ty = 70 - Math.sin(ta) * r;
    const tx2 = 70 + Math.cos(ta) * (r + 9), ty2 = 70 - Math.sin(ta) * (r + 9);
    return '<svg class="gauge" viewBox="0 0 140 86" role="img" aria-label="' + value + ' of ' + max + ' ' + esc(unit) + '">' +
      '<path class="gauge-bg" d="M16 70 A54 54 0 0 1 124 70"/>' +
      '<path class="gauge-fg" d="M16 70 A54 54 0 0 1 124 70" stroke-dasharray="' + (len * p).toFixed(1) + ' ' + len.toFixed(1) + '"/>' +
      '<line class="gauge-target" x1="' + tx.toFixed(1) + '" y1="' + ty.toFixed(1) + '" x2="' + tx2.toFixed(1) + '" y2="' + ty2.toFixed(1) + '"/>' +
      '<text class="gauge-num" x="70" y="62" text-anchor="middle">' + value + '<tspan class="gauge-of"> / ' + max + '</tspan></text>' +
      '<text class="gauge-unit" x="70" y="80" text-anchor="middle">' + esc(unit) + '</text></svg>';
  },
  /* a trail of markers, one per unit of a course */
  trail(units, doneMap, courseId) {
    const per = 6, rows = Math.ceil(units.length / per), w = 300, h = rows * 54 + 14;
    let path = '', nodes = '';
    units.forEach((u, i) => {
      const row = Math.floor(i / per), col = i % per, x = 26 + (row % 2 ? per - 1 - col : col) * ((w - 52) / (per - 1)), y = 26 + row * 54;
      path += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y;
      const done = !!doneMap[i]; const short = String(u).split(' ')[0];
      nodes += '<g class="node ' + (done ? 'done' : '') + '" data-act="toggleUnit" data-course="' + esc(courseId) + '" data-i="' + i + '" role="button" tabindex="0" aria-label="' + esc(u) + (done ? ', done' : '') + '" data-tip="' + esc(u) + (done ? ' · done ' + esc(doneMap[i]) : '') + '">' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y + '" r="13"/>' + (done ? '<path class="tick" d="M' + (x - 5).toFixed(1) + ' ' + y + ' l3.5 3.5 l6.5 -7"/>' : '<text x="' + x.toFixed(1) + '" y="' + (y + 4) + '" text-anchor="middle">' + esc(/^\d+$/.test(short) ? short : i === units.length - 1 && /final/i.test(u) ? '★' : i + 1) + '</text>') + '</g>';
    });
    return '<svg class="trailmap" viewBox="0 0 ' + w + ' ' + h + '"><path class="trail" d="' + path + '"/>' + nodes + '</svg>';
  },
  peaks(phases, current) {
    let out = ''; const w = 300, step = w / phases.length;
    phases.forEach((p, i) => {
      const x = i * step, ph = 34 + i * 14, top = 96 - ph, cls = i < current ? 'passed' : i === current ? 'current' : '';
      out += '<g class="peak ' + cls + '"><path d="M' + (x + 6) + ' 96 L' + (x + step / 2) + ' ' + top + ' L' + (x + step - 6) + ' 96z"/>' +
        (i < current ? '<path class="pk-flag" d="M' + (x + step / 2) + ' ' + top + ' v-14 h10 l-3 3.5 3 3.5 h-10"/>' : '') +
        '<text x="' + (x + step / 2) + '" y="112" text-anchor="middle">Phase ' + (i + 1) + '</text></g>';
    });
    return '<svg class="peaks" viewBox="0 0 300 118" aria-hidden="true">' + out + '</svg>';
  }
};

/* ---------- small components ---------- */
function meter(pct, cls, label) {
  return '<div class="meter ' + (cls || '') + '" role="img" aria-label="' + esc(label || pct + '%') + '"><i data-p="' + clamp(pct, 0, 100) + '" style="--p:' + clamp(pct, 0, 100) + '"></i></div>';
}
function chip(text, cls) { return '<span class="chip ' + (cls || '') + '">' + esc(text) + '</span>'; }
function tableView(headers, rows) {
  return '<details class="tbl"><summary>Show as table</summary><div class="tbl-wrap"><table><thead><tr>' + headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></details>';
}
function legend(series) {
  if (series.length < 2) return '';
  return '<div class="legend">' + series.map(s => '<span><i class="sw ' + (s.dashed ? 'dashed ' : '') + s.cls + '"></i>' + esc(s.name) + '</span>').join('') + '</div>';
}

/* ---------- charts (one axis each; hover or tap any column for the values) ---------- */
const Chart = {
  scale(max) { if (max <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(max))); const f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; },
  frame(w, h, top, ticks, fmt) {
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = h - 22 - (h - 22 - 8) * i / 4;
      g += '<line class="grid" x1="34" x2="' + w + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/><text class="tick" x="30" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + esc(fmt(top * i / 4)) + '</text>';
    }
    return g;
  },
  /* grouped bars: series = [{name, cls, values}], optional target {value, label} */
  bars(o) {
    const w = 340, h = 170, x0 = 38, n = o.labels.length, top = Chart.scale(Math.max(o.target ? o.target.value : 0, ...o.series.map(s => Math.max(0, ...s.values.map(v => v || 0)))));
    const fmt = o.fmt || (v => num(v)), tickFmt = o.tickFmt || fmt, bw = (w - x0) / Math.max(n, 1), k = o.series.length, bar = Math.min(18, (bw - 6) / k - 2);
    const y = v => h - 22 - (h - 30) * (v / top);
    let marks = '', hits = '';
    o.labels.forEach((lab, i) => {
      const cxm = x0 + bw * i + bw / 2; let tip = lab;
      o.series.forEach((s, j) => {
        const v = s.values[i]; tip += ' · ' + s.name + ': ' + (v == null ? 'none' : fmt(v));
        if (v == null || v <= 0) return;
        const bx = cxm - (k * (bar + 2) - 2) / 2 + j * (bar + 2), by = y(v), bh = h - 22 - by, r = Math.min(4, bh);
        marks += '<path class="bar ' + s.cls + '" d="M' + bx.toFixed(1) + ' ' + (h - 22) + ' V' + (by + r).toFixed(1) + ' q0 -' + r + ' ' + r + ' -' + r + ' H' + (bx + bar - r).toFixed(1) + ' q' + r + ' 0 ' + r + ' ' + r + ' V' + (h - 22) + 'z"/>';
      });
      if (n <= 7 || (n - 1 - i) % Math.ceil(n / 6) === 0) marks += '<text class="tick" x="' + cxm.toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle">' + esc(o.short ? o.short[i] : lab) + '</text>';
      hits += '<rect class="hit" x="' + (x0 + bw * i).toFixed(1) + '" y="4" width="' + bw.toFixed(1) + '" height="' + (h - 26) + '" data-tip="' + esc(tip) + '"/>';
    });
    let tgt = '';
    if (o.target) tgt = '<line class="target" x1="' + x0 + '" x2="' + w + '" y1="' + y(o.target.value).toFixed(1) + '" y2="' + y(o.target.value).toFixed(1) + '"/><text class="target-label" x="' + w + '" y="' + (y(o.target.value) - 4).toFixed(1) + '" text-anchor="end">' + esc(o.target.label) + '</text>';
    return '<figure class="chart"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(o.title) + '">' + Chart.frame(w, h, top, 4, tickFmt) + '<line class="axis" x1="' + x0 + '" x2="' + w + '" y1="' + (h - 22) + '" y2="' + (h - 22) + '"/>' + marks + tgt + hits + '</svg>' +
      legend(o.series) + tableView([o.xName || 'Period'].concat(o.series.map(s => s.name)), o.labels.map((l, i) => [l].concat(o.series.map(s => s.values[i] == null ? '' : fmt(s.values[i]))))) + '</figure>';
  },
  /* lines: series = [{name, cls, values (null = no point), dashed}] */
  lines(o) {
    const w = 340, h = 180, x0 = 44, right = 8, n = o.labels.length, top = Chart.scale(Math.max(1, ...o.series.map(s => Math.max(0, ...s.values.map(v => v || 0)))));
    const fmt = o.fmt || (v => num(v)), tickFmt = o.tickFmt || fmt;
    const x = i => x0 + (w - x0 - right) * (n > 1 ? i / (n - 1) : 0.5), y = v => h - 22 - (h - 34) * (v / top);
    let marks = '', hits = '';
    o.series.forEach(s => {
      let d = '', pen = false, last = null;
      s.values.forEach((v, i) => { if (v == null) return; d += (pen ? ' L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; last = i; });
      if (d) marks += '<path class="line ' + s.cls + (s.dashed ? ' dashed' : '') + '" d="' + d + '"/>';
      if (!s.dashed) s.values.forEach((v, i) => { if (v != null && (n <= 14 || i === last)) marks += '<circle class="pt ' + s.cls + '" cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="4"/>'; });
    });
    const step = (w - x0 - right) / Math.max(n - 1, 1);
    o.labels.forEach((lab, i) => {
      let tip = lab; o.series.forEach(s => { if (s.values[i] != null) tip += ' · ' + s.name + ': ' + fmt(s.values[i]); });
      if (n <= 13 || i % Math.ceil(n / 12) === 0) marks += '<text class="tick" x="' + x(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle">' + esc(o.short ? o.short[i] : lab) + '</text>';
      hits += '<rect class="hit" x="' + (x(i) - step / 2).toFixed(1) + '" y="4" width="' + step.toFixed(1) + '" height="' + (h - 26) + '" data-tip="' + esc(tip) + '"/>';
    });
    return '<figure class="chart"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(o.title) + '">' + Chart.frame(w, h, top, 4, tickFmt).replace(/x1="34"/g, 'x1="' + x0 + '"').replace(/x="30"/g, 'x="' + (x0 - 4) + '"') + '<line class="axis" x1="' + x0 + '" x2="' + w + '" y1="' + (h - 22) + '" y2="' + (h - 22) + '"/>' + marks + hits + '</svg>' +
      legend(o.series) + tableView([o.xName || 'Period'].concat(o.series.map(s => s.name)), o.labels.map((l, i) => [l].concat(o.series.map(s => s.values[i] == null ? '' : fmt(s.values[i]))))) + '</figure>';
  }
};

/* ---------- tooltip for anything with data-tip ---------- */
const Tip = (() => {
  let el;
  function show(target, x, y) {
    if (!el) { el = document.createElement('div'); el.className = 'tip'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = target.getAttribute('data-tip'); el.hidden = false;
    const r = el.getBoundingClientRect();
    el.style.left = clamp(x - r.width / 2, 8, window.innerWidth - r.width - 8) + 'px';
    el.style.top = Math.max(8, y - r.height - 14) + 'px';
  }
  function hide() { if (el) el.hidden = true; }
  document.addEventListener('pointermove', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t) show(t, e.clientX, e.clientY); else hide(); });
  document.addEventListener('pointerdown', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t) show(t, e.clientX, e.clientY); else hide(); });
  window.addEventListener('scroll', hide, true);
  return { hide };
})();

/* ---------- bottom sheet and generic edit form ---------- */
const Sheet = (() => {
  /* base: a function that returns {title, body} for a sheet that stays underneath forms opened from it and refreshes when data changes */
  let base = null, onTop = false, opener = null, closing = null;
  const FOCUSABLE = 'button:not([disabled]),a[href],input:not([type=hidden]):not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';
  const root = () => document.getElementById('sheet');
  function draw(title, body, opts, still) {
    const s = root();
    clearTimeout(closing); s.classList.remove('closing');
    s.innerHTML = '<div class="sheet-back' + (still ? ' still' : '') + '" data-act="closeSheet"></div><section class="sheet-card ' + ((opts && opts.wide) ? 'wide' : '') + (still ? ' still' : '') + '" role="dialog" aria-modal="true" tabindex="-1" aria-label="' + esc(title) + '">' +
      '<header><h2>' + esc(title) + '</h2><button class="iconbtn" data-act="closeSheet" aria-label="Close">' + icon('x') + '</button></header><div class="sheet-body">' + body + '</div></section>';
    s.hidden = false; document.body.classList.add('sheet-open');
    return s;
  }
  function open(title, body, opts) {
    const hadSheet = !root().hidden;
    if (!hadSheet || root().classList.contains('closing')) opener = document.activeElement;
    if (opts && opts.base) { base = opts.base; onTop = false; } else onTop = !!base;
    const s = draw(title, body, opts, hadSheet);
    const f = s.querySelector('input:not([type=hidden]),textarea,select');
    /* focus moves into the dialog: to the first field where a keyboard is likely, otherwise to the sheet itself */
    if (f && !(opts && opts.noFocus) && window.matchMedia('(min-width: 720px)').matches) f.focus();
    else { const c = s.querySelector('.sheet-card'); if (c) c.focus({ preventScroll: true }); }
  }
  function close(all) {
    if (onTop && base && all !== true) { onTop = false; const b = base(); if (b) { draw(b.title, b.body, b, true); return; } }
    base = null; onTop = false;
    const s = root(), back = opener, done = () => { s.hidden = true; s.innerHTML = ''; s.classList.remove('closing'); };
    opener = null; document.body.classList.remove('sheet-open'); clearTimeout(closing);
    if (s.hidden) return;
    /* slide away, then give focus back to whatever opened it */
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) done(); else { s.classList.add('closing'); closing = setTimeout(done, 190); }
    if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
  }
  /* keep Tab inside the open sheet */
  function trap(e) {
    const s = root(); if (e.key !== 'Tab' || s.hidden || s.classList.contains('closing')) return;
    const els = Array.prototype.filter.call(s.querySelectorAll(FOCUSABLE), x => x.offsetParent !== null); if (!els.length) return;
    const first = els[0], last = els[els.length - 1], a = document.activeElement;
    if (!s.contains(a) || a === s.querySelector('.sheet-card')) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', trap);
  function refresh() {
    if (!base || onTop || root().hidden || root().classList.contains('closing')) return;
    const b = base(); if (!b) { close(true); return; }
    const el = root().querySelector('.sheet-body'), y = el ? el.scrollTop : 0, had = root().contains(document.activeElement);
    draw(b.title, b.body, b, true);
    const n = root().querySelector('.sheet-body'); if (n) n.scrollTop = y;
    if (had) { const c = root().querySelector('.sheet-card'); if (c) c.focus({ preventScroll: true }); }
  }
  /* fields: [{k, label, type, options, hint, min, max, step}] */
  function form(title, fields, values, onSave, onDelete) {
    values = values || {};
    let html = '<form id="editform" novalidate>';
    fields.forEach(f => {
      const v = values[f.k], id = 'f-' + f.k;
      const tag = f.type === 'days' ? 'div' : 'label';
      html += '<' + tag + ' class="field"' + (tag === 'label' ? ' for="' + id + '"' : '') + '><span>' + esc(f.label) + '</span>';
      if (f.type === 'textarea') html += '<textarea id="' + id + '" name="' + f.k + '" rows="3">' + esc(v) + '</textarea>';
      else if (f.type === 'select') html += '<select id="' + id + '" name="' + f.k + '">' + f.options.map(o => { const val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(lab) + '</option>'; }).join('') + '</select>';
      else if (f.type === 'checkbox') html += '<input id="' + id + '" name="' + f.k + '" type="checkbox"' + (v ? ' checked' : '') + '>';
      else if (f.type === 'days') html += '<div class="daypick" id="' + id + '">' + [1, 2, 3, 4, 5, 6, 0].map(dn => '<label><input type="checkbox" name="' + f.k + '_' + dn + '"' + ((v || []).indexOf(dn) >= 0 ? ' checked' : '') + '><span>' + ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][dn] + '</span></label>').join('') + '</div>';
      else if (f.type === 'range') html += '<div class="rangebox"><input id="' + id + '" name="' + f.k + '" type="range" min="' + (f.min || 0) + '" max="' + (f.max || 10) + '" step="' + (f.step || 1) + '" value="' + esc(v == null ? 5 : v) + '" oninput="this.nextElementSibling.textContent=this.value"><output>' + esc(v == null ? 5 : v) + '</output></div>';
      else html += '<input id="' + id + '" name="' + f.k + '" type="' + (f.type || 'text') + '" value="' + esc(v) + '"' + (f.type === 'number' ? ' inputmode="decimal" step="' + (f.step || 'any') + '"' : '') + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + ' autocomplete="off">';
      if (f.hint) html += '<small>' + esc(f.hint) + '</small>';
      html += '</' + tag + '>';
    });
    html += '<div class="formrow">' + (onDelete ? '<button type="button" class="btn danger" id="formdel">Delete</button>' : '<span></span>') + '<button type="submit" class="btn primary">Save</button></div></form>';
    open(title, html);
    const el = document.getElementById('editform');
    el.addEventListener('submit', e => {
      e.preventDefault();
      const out = {};
      fields.forEach(f => {
        if (f.type === 'days') { out[f.k] = [0, 1, 2, 3, 4, 5, 6].filter(dn => el.elements[f.k + '_' + dn] && el.elements[f.k + '_' + dn].checked); return; }
        const inp = el.elements[f.k]; if (!inp) return;
        if (f.type === 'checkbox') out[f.k] = inp.checked;
        else if (f.type === 'number' || f.type === 'range') out[f.k] = inp.value === '' ? null : Number(inp.value);
        else out[f.k] = inp.value.trim();
      });
      close(); onSave(out);
    });
    if (onDelete) {
      let armed = false;
      document.getElementById('formdel').addEventListener('click', e => {
        if (!armed) { armed = true; e.target.textContent = 'Tap again to delete'; return; }
        close(); onDelete();
      });
    }
  }
  return { open, close, form, refresh };
})();

function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show';
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = ''; }, 2600);
}
