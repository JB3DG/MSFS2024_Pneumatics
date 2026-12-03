'use strict';
/* global S:writable, simSw:writable */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n === undefined || Number.isNaN(n) ? '?' : String(+(+n).toPrecision(4));
const avg = a => a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0;
let view = { x: 40, y: 40, k: 1 }, sel = new Set(), undo = [], redo = [], handle = null, diskTime = 0, simOn = false, tab = 'inspect', issues = [], T = null, libFilter = '', saved = '', dragLib = null, SC = new Map();
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('msfsPneu.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('msfsPneu.' + k, JSON.stringify(v)); } catch (_) { /* private mode */ } } };

/* ===== State changes ===== */
const snap = () => JSON.stringify({ lines: S.lines, pos: S.pos, next: S.next });
function restore(t) { Object.assign(S, JSON.parse(t)); touch(); sel = new Set([...sel].filter(byId)); }
function edit(fn) {
  const before = snap(); fn(); touch();
  if (snap() !== before) { undo.push(before); if (undo.length > 100) undo.shift(); redo.length = 0; saveLayout(); }
  refresh();
}
function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); saveLayout(); refresh(); }
function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); saveLayout(); refresh(); }
const dirty = () => S && docText() !== saved;

/* ===== Tabs: each open file keeps its own document, view, selection, undo and file handle ===== */
let docs = [], cur = -1;
const BLANK = '[PNEUMATIC_SYSTEM_EX1]\r\nVersion = 1\r\n';
function stash() { if (cur >= 0 && docs[cur]) Object.assign(docs[cur], { S, view, sel, undo, redo, handle, diskTime, simSw, saved, simOn, dirty: dirty() }); }
function fresh(h, time) { view = { x: 40, y: 40, k: 1 }; sel = new Set(); undo = []; redo = []; handle = h || null; diskTime = time || 0; simSw = new Map(); simOn = false; saved = docText(); }
function show(i) {
  if (i === cur || !docs[i]) return; stash(); cur = i; const d = docs[i];
  ({ S, view, sel, undo, redo, handle, diskTime, simSw, saved, simOn } = d); touch(); hideMenu(); refresh();
}
function blankTab() { stash(); S = parseDoc(BLANK); touch(); fresh(); docs.push({ label: '' }); cur = docs.length - 1; refresh(); }
const docDirty = i => i === cur ? dirty() : docs[i].dirty;
const docName = i => (i === cur ? S : docs[i].S).name;
async function closeTab(i) {
  if (!docs[i]) return;
  if (docDirty(i) && !await ask('Close without saving?', `<p>${esc(tabLabels()[i])} has changes that were not saved.</p>`, 'Close')) return;
  if (i === cur) { docs.splice(i, 1); cur = -1; if (!docs.length) blankTab(); else show(Math.min(i, docs.length - 1)); }
  else { docs.splice(i, 1); if (i < cur) cur--; drawTabs(); }
  rememberTabs();
}
function tabLabels() {
  const base = docs.map((d, i) => d.label || docName(i)), seen = {};
  return base.map(b => { const n = base.filter(x => x === b).length; seen[b] = (seen[b] || 0) + 1; return n > 1 ? b + ' (' + seen[b] + ')' : b; });
}
function drawTabs() {
  const L = tabLabels();
  $('#tabs').innerHTML = docs.map((d, i) => `<div class="tabi ${i === cur ? 'on' : ''}" role="tab" aria-selected="${i === cur}" tabindex="0" data-doc="${i}" title="${esc(docName(i) + (d.label ? ' · ' + d.label : '') + '\nDouble-click to rename the tab. Middle-click to close.')}"><span>${esc(L[i])}</span>${docDirty(i) ? '<b aria-label="unsaved">•</b>' : ''}<button data-close="${i}" aria-label="Close ${esc(L[i])}" title="Close">×</button></div>`).join('') + '<button id="tabNew" title="New tab" aria-label="New tab">+</button>';
}
async function renameTab(i) {
  if (!await ask('Rename tab', `<p>Only the tab label changes, not the file name.</p><input id="tabName" value="${esc(docs[i].label || '')}" placeholder="${esc(docName(i))}" style="width:100%" spellcheck="false">`, 'Rename')) return;
  docs[i].label = ($('#tabName') || {}).value.trim(); drawTabs(); rememberTabs();
}
function rememberTabs() { stash(); idb('put', docs.filter(d => d.handle).map(d => ({ h: d.handle, label: d.label || '' })), 'tabs'); }

/* ===== Layout memory (kept outside the cfg) ===== */
const layoutOf = () => Object.fromEntries(Object.entries(S.pos).filter(([i]) => byId(+i)).map(([i, p]) => [key(byId(+i)), [Math.round(p.x), Math.round(p.y)]]));
function saveLayout() {
  if (!S || !Object.keys(S.pos).length) return; const all = store.get('layouts', []), me = { file: S.name, keys: layoutOf(), t: Date.now() };
  const i = all.findIndex(l => l.file === S.name && overlap(l.keys, me.keys) > 0.5); if (i >= 0) all.splice(i, 1);
  all.unshift(me); store.set('layouts', all.slice(0, 20));
}
function overlap(a, b) { const A = Object.keys(a), n = A.filter(k => k in b).length, u = new Set([...A, ...Object.keys(b)]).size; return u ? n / u : 0; }
function applyLayout(keys) { let n = 0; for (const e of nodeList()) { const p = keys[key(e)]; if (p) { S.pos[e.id] = { x: p[0], y: p[1] }; n++; } } return n; }
function initLayout() {
  const want = Object.fromEntries(nodeList().map(e => [key(e), 1]));
  const best = store.get('layouts', []).filter(l => l.file === S.name).map(l => [overlap(l.keys, want), l]).sort((a, b) => b[0] - a[0])[0];
  S.pos = {}; autoLayout(); if (best && best[0] > 0.5) applyLayout(best[1].keys);
}

/* ===== Geometry ===== */
const W = 176;
function size(e) {
  if (e.type === 'junction') return { w: 14, h: 14 };
  if (e.type === 'area') return { w: W, h: 66 };
  return { w: W, h: 56 };
}
const centerOf = n => { const p = S.pos[n.id] || { x: 0, y: 0 }, z = size(n); return { x: p.x + z.w / 2, y: p.y + z.h / 2 }; };
let G2 = null; // per-render cache: the order of the lines along each side of a component
function geo() {
  if (G2) return G2; G2 = new Map();
  for (const l of entries('line')) {
    const x = lineEnds(l); if (!x.src.n || !x.dst.n) continue;
    for (const [n, o, s] of [[x.src.n, x.dst.n, 'R'], [x.dst.n, x.src.n, 'L']]) { if (!G2.has(n.id)) G2.set(n.id, { L: [], R: [] }); G2.get(n.id)[s].push({ l, y: centerOf(o).y, x: centerOf(o).x }); }
  }
  for (const [, s] of G2) for (const k of ['L', 'R']) s[k].sort((a, b) => a.y - b.y || a.x - b.x);
  return G2;
}
function anchor(n, l, role) {
  const p = S.pos[n.id], z = size(n);
  if (n.type === 'junction') { const x = lineEnds(l), o = role === 'src' ? x.dst.n : x.src.n; return { x: p.x + 7, y: p.y + 7, d: o && centerOf(o).x < p.x + 7 ? -1 : 1 }; }
  const s = role === 'src' ? 'R' : 'L', a = (geo().get(n.id) || { L: [], R: [] })[s], i = Math.max(0, a.findIndex(o => o.l === l)), m = 10;
  return { x: p.x + (s === 'R' ? z.w : 0), y: p.y + m + (i + 0.5) * ((z.h - 2 * m) / Math.max(1, a.length)), d: s === 'R' ? 1 : -1 };
}
function cub(A, B) { const r = Math.max(30, Math.min(140, Math.hypot(A.x - B.x, A.y - B.y) / 2)); return [A, { x: A.x + A.d * r, y: A.y }, { x: B.x + B.d * r, y: B.y }, B]; }
const pd = P => `M${P[0].x} ${P[0].y}C${P[1].x} ${P[1].y} ${P[2].x} ${P[2].y} ${P[3].x} ${P[3].y}`;
function halve(P) { const m = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), a1 = m(P[0], P[1]), a2 = m(P[1], P[2]), a3 = m(P[2], P[3]), b1 = m(a1, a2), b2 = m(a2, a3), c = m(b1, b2); return { c, dx: b2.x - b1.x }; }
function bez(P, t) { const u = 1 - t, x = u * u * u * P[0].x + 3 * u * u * t * P[1].x + 3 * u * t * t * P[2].x + t * t * t * P[3].x, y = u * u * u * P[0].y + 3 * u * u * t * P[1].y + 3 * u * t * t * P[2].y + t * t * t * P[3].y;
  const dx = 3 * u * u * (P[1].x - P[0].x) + 6 * u * t * (P[2].x - P[1].x) + 3 * t * t * (P[3].x - P[2].x), dy = 3 * u * u * (P[1].y - P[0].y) + 6 * u * t * (P[2].y - P[1].y) + 3 * t * t * (P[3].y - P[2].y); return { x, y, a: Math.atan2(dy, dx) * 180 / Math.PI }; }
function wireGeo(l) {
  const x = lineEnds(l); if (!x.src.n || !x.dst.n || !S.pos[x.src.n.id] || !S.pos[x.dst.n.id]) return null;
  const P = cub(anchor(x.src.n, l, 'src'), anchor(x.dst.n, l, 'dst')), h = halve(P), ch = chipsOf(l, x), cw = ch.reduce((t, c) => t + c.w + 4, -4);
  return { P, d: pd(P), mx: h.c.x, my: h.c.y, fwd: h.dx >= 0 ? 1 : -1, ch, cw, x };
}

/* ===== ASME Y32.10 / ISO 1219 pneumatic symbols, drawn about (0,0). Open triangles mean air. ===== */
const PM = (txt, out) => '<circle r="10"/><path d="' + (out ? 'M4-4.5 10 0 4 4.5z' : 'M-10-4.5-4 0-10 4.5z') + '"/><path d="M-1.5 10v6M1.5 10v6"/><rect x="-8" y="16" width="16" height="9" rx="1.5"/><text class="t" y="23.2">' + txt + '</text>';
const SYM = {
  engine: e => PM(e ? 'E' + (get(e, 'Index') || '') : 'E', 1),
  apu: () => PM('APU', 1),
  ramair: () => '<path d="M-16-13C-7-11 0-5 6-3.5H14M-16 13C-7 11 0 5 6 3.5H14"/><path d="M14-3.5v7"/><path d="M-14 0H0M-4-3 0 0-4 3"/>',
  externalunit: () => '<rect x="-17" y="-8" width="14" height="16" rx="1.5"/><text class="t" x="-10" y="2.8">EXT</text><path d="M-3 0h4M1-5 6 0 1 5M13-5 8 0 13 5M10 0h6"/>',
  compressor: () => '<circle r="11"/><path d="M4-4.5 11 0 4 4.5z"/><path d="M-1.5 11v6M1.5 11v6"/>',
  pack: () => '<path d="M0-14 14 0 0 14-14 0z"/><path d="M-14 0h28"/><path d="M0-4V-12M-2.6-9.6 0-12.6 2.6-9.6M0 4V12M-2.6 9.6 0 12.6 2.6 9.6"/>',
  mixerunit: () => '<rect x="-17" y="-10" width="34" height="20" rx="10"/><path d="M-10-3c4 0 4 6 8 6s4-6 8-6 4 6 8 6"/>',
  area: () => '<circle r="10"/><text class="t" y="3">TE</text><path d="M0 10v6"/>',
  outlet: e => {
    const t = low(e ? get(e, 'Type') : '');
    if (t === 'starter') return '<circle r="10"/><path d="M-10-4.5-4 0-10 4.5z"/><path d="M10-1.5h7M10 1.5h7"/>';
    if (t === 'wingdeice' || t === 'windshielddeice') return '<path d="M0-14 14 0 0 14-14 0z"/><path d="M-14 0h28"/><path d="M0-13V-4M-2.6-6.4 0-3.4 2.6-6.4M0 13V4M-2.6 6.4 0 3.4 2.6 6.4"/>';
    if (t === 'vacuumsystem') return '<path d="M-16-8H-6L0-3.5 6-8H16M-16 8H-6L0 3.5 6 8H16"/><path d="M0-3.5V-13"/>';
    if (t === 'brakes') return '<rect x="-16" y="-7" width="24" height="14"/><path d="M-6-7v14M-6 0h20"/>';
    return '<path d="M-14 0h6"/><path d="M-8-8v16L6 0z"/><path d="M6 0h6"/>';
  },
  outflow: () => '<path d="M-14 0h3M11 0h3"/><path d="M-11-6v12L0 0zM11-6v12L0 0z"/><path d="M0 0v-8"/><circle cy="-13" r="5"/><text class="t" y="-10.4">M</text><path d="M14-4.5v9L20 0z"/>',
  junction: () => '<path d="M-14 0h28M0-14v28"/><circle class="f" r="3.5"/>'
};
const VACT = { // valve actuators, above a bowtie centred at x=12
  motor: '<path d="M12 0v-8"/><circle cx="12" cy="-13" r="5"/><text class="t" x="12" y="-10.4">M</text>',
  dia: '<path d="M12 0v-7"/><path d="M5-7a7 7 0 0 1 14 0z"/>',
  hand: '<path d="M12 0v-8M7-8h10"/>'
};
const VSYM = { // features on a line, flow left to right: [width, top, bottom, svg]
  valve: (e, shut) => {
    const t = low(get(e, 'Type')), m = !!get(e, 'ManagedArea'), act = t === 'hotair' || m ? VACT.dia : get(e, 'Circuit') ? VACT.motor : VACT.hand, tag = t === 'crossbleed' ? 'XBV' : t === 'hotair' ? 'TAV' : m ? 'TCV' : '';
    return [24, -19, 9, '<path d="M0 0h1M23 0h1"/><path d="M1-6v12L12 0zM23-6v12L12 0z"/>' + (shut || t === 'crossbleed' ? '<path class="f" d="M1-6v12L12 0zM23-6v12L12 0z"/>' : '') + act + (tag ? `<text class="t" x="24" y="-12" style="text-anchor:start">${tag}</text>` : '')];
  },
  fan: () => [22, -19, 11, '<path d="M0 0h1M21 0h1"/><circle cx="11" r="10"/><path d="M11 0V-7M11 0l-6 3.5M11 0l6 3.5"/><path d="M11-10v-2"/><circle cx="11" cy="-16" r="4"/><text class="t" x="11" y="-13.6" style="font-size:6px">M</text>'],
  restrict: () => [16, -8, 8, '<path d="M0 0h2M14 0h2"/><path d="M2-6Q8-1 14-6M2 6Q8 1 14 6"/>']
};
const CHECK = '<path d="M9-6 3 0l6 6"/><circle cx="10" r="4.4"/>';
function chipsOf(l, x) {
  const o = x.valves.map(v => { const shut = simOn && !T.open.get(v.id), [w, t, b, svg] = VSYM.valve(v, shut); return { e: v, kind: 'valve', w, t, b, svg, st: simOn ? (shut ? 'shut' : 'open') : '' }; });
  if (x.fan) { const [w, t, b, svg] = VSYM.fan(); o.push({ e: x.fan, kind: 'fan', w, t, b, svg, st: simOn ? (T.run.get(x.fan.id) ? 'open' : 'shut') : '' }); }
  if (get(l, 'MaxFlow')) { const [w, t, b, svg] = VSYM.restrict(); o.push({ e: null, kind: 'restrict', w, t, b, svg, st: '' }); }
  return o;
}

/* ===== Automatic layout: columns follow the flow from the sources ===== */
function autoLayout() {
  const nodes = nodeList(), succ = new Map(nodes.map(n => [n.id, new Set()])), pred = new Map(nodes.map(n => [n.id, new Set()])), linked = new Set(); S.pos = {};
  for (const l of entries('line')) {
    const x = lineEnds(l), a = x.src.n, b = x.dst.n; if (!a || !b || a === b || !succ.has(a.id) || !succ.has(b.id)) continue; linked.add(a.id); linked.add(b.id);
    if (a.type === 'area' && /^(mixerunit|pack|compressor)$/.test(b.type)) continue; // recirculation runs backwards; leave it out of the columns
    succ.get(a.id).add(b); pred.get(b.id).add(a);
  }
  const back = new Set(), state = new Map(), roots = nodes.filter(n => TYPES[n.type].src || !pred.get(n.id).size);
  const dfs = n => { state.set(n.id, 1); for (const m of succ.get(n.id)) { const s = state.get(m.id); if (s === 1) back.add(n.id + '>' + m.id); else if (!s) dfs(m); } state.set(n.id, 2); };
  [...roots, ...nodes].forEach(n => { if (!state.get(n.id)) dfs(n); });
  const ok = (a, b) => !back.has(a.id + '>' + b.id), rank = new Map(), indeg = new Map(nodes.map(n => [n.id, [...pred.get(n.id)].filter(p => ok(p, n)).length])), q = nodes.filter(n => !indeg.get(n.id));
  q.forEach(n => rank.set(n.id, 0));
  while (q.length) { const n = q.shift(); for (const m of succ.get(n.id)) { if (!ok(n, m)) continue; rank.set(m.id, Math.max(rank.get(m.id) || 0, rank.get(n.id) + 1)); indeg.set(m.id, indeg.get(m.id) - 1); if (!indeg.get(m.id)) q.push(m); } }
  for (let it = 0; it < 3; it++) for (const n of nodes.slice().sort((a, b) => (rank.get(b.id) || 0) - (rank.get(a.id) || 0))) { const s = [...succ.get(n.id)].filter(m => ok(n, m)); if (!s.length) continue; const w = Math.min(...s.map(m => rank.get(m.id) || 0)) - 1; if (w > (rank.get(n.id) || 0)) rank.set(n.id, w); } // pull ram air and APU chains next to their users
  const lone = nodes.filter(n => !linked.has(n.id)), cols = [];
  for (const n of nodes) if (linked.has(n.id)) { const r = rank.get(n.id) || 0; (cols[r] = cols[r] || []).push(n); }
  const XS = [0]; for (let r = 0; r < cols.length; r++) XS[r + 1] = XS[r] + ((cols[r] || []).some(n => n.type !== 'junction') ? W + 80 : 110); // junction-only columns stay narrow
  const X = r => XS[r], cy = n => S.pos[n.id] ? S.pos[n.id].y + size(n).h / 2 : null, GAP = 26;
  const place = (r, keyOf) => {
    const c = cols[r]; if (!c) return; const k = c.map((n, i) => ({ n, k: keyOf(n), i })).sort((a, b) => (a.k ?? 1e9) - (b.k ?? 1e9) || a.i - b.i); let y = 0;
    for (const { n, k: want } of k) { const h = size(n).h, top = Math.max(y, want != null ? want - h / 2 : y); S.pos[n.id] = { x: X(r) + (n.type === 'junction' ? ((cols[r] || []).every(m => m.type === 'junction') ? 40 : 80) : 0), y: Math.round(top) }; y = top + h + GAP; }
    cols[r] = k.map(o => o.n);
  };
  const near = set => { const v = [...set].map(cy).filter(v => v != null); return v.length ? avg(v) : null; };
  for (let r = 0; r < cols.length; r++) place(r, () => null);
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r < cols.length; r++) place(r, n => near(pred.get(n.id)));
    for (let r = cols.length - 2; r >= 0; r--) place(r, n => near(succ.get(n.id)) ?? cy(n));
  }
  const y0 = Math.min(0, ...Object.values(S.pos).map(p => p.y)); for (const id in S.pos) S.pos[id].y -= y0;
  let y = Math.max(0, ...nodes.filter(n => S.pos[n.id]).map(n => S.pos[n.id].y + size(n).h)) + 60;
  lone.forEach((n, i) => { S.pos[n.id] = { x: (i % 6) * 200, y: y + Math.floor(i / 6) * 80 }; });
}

/* ===== Drawing ===== */
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const u = v => v || '?';
function subline(e) {
  const g = k => get(e, k);
  switch (symOf(e)) {
    case 'engine': return 'Engine ' + u(g('Index')) + ' · ' + u(g('OutputFlow')) + ' m³/s';
    case 'apu': return u(g('OutputFlow')) + ' m³/s';
    case 'ramair': return (g('Surface') || '0.05') + ' m²';
    case 'externalunit': return (g('OutputPressure') || '42') + ' psi · ' + (g('OutputTemperature') || '200') + ' °C';
    case 'compressor': return 'ratio ' + u(g('CompressionRatio'));
    case 'pack': return 'circuit ' + u(g('Circuit')) + ' · ' + u(g('TypicalFlow')) + ' m³/s';
    case 'mixerunit': return g('Volume') ? g('Volume') + ' m³' : '';
    case 'area': return u(g('Volume')) + ' m³' + (g('AmbientBleedStaticFlow') ? ' · leak ' + g('AmbientBleedStaticFlow') : '');
    case 'outlet': return (g('Type') || 'no type') + (low(g('Type')) === 'starter' ? ' ' + u(g('Index')) : '');
    case 'outflow': return g('Circuit') ? 'circuit ' + g('Circuit') : 'no circuit';
  }
  return '';
}
const stateOf = e => simOn ? nodeState(T, e) : '';
function drawNode(e, bad) {
  const p = S.pos[e.id], z = size(e), st = stateOf(e), k = symOf(e), cls = [k, st, sel.has(e.id) ? 'sel' : '', bad ? 'bad-' + bad : '', SC.get(e.id) ? 's-' + SC.get(e.id) : ''].join(' ');
  const title = `<title>${esc(TYPES[e.type].key + '.' + e.index + '  ' + nm(e))}</title>`;
  if (e.type === 'junction') return `<g class="jn ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<circle class="jring" data-port="any" cx="7" cy="7" r="11"/><circle class="jdot" cx="7" cy="7" r="5.5"/><text x="7" y="-7">${esc(clip(nm(e), 22))}</text></g>`;
  let s = `<g class="node ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<rect class="box" width="${z.w}" height="${z.h}" rx="${e.type === 'area' ? 2 : 6}"/>`;
  const sy = e.type === 'area' ? z.h / 2 - 3 : k === 'engine' || k === 'apu' ? z.h / 2 - 7 : k === 'outflow' ? z.h / 2 + 5 : z.h / 2;
  s += `<g class="sym" transform="translate(28 ${sy})">${SYM[k](e)}</g><text class="nm" x="56" y="${z.h / 2 - 6}">${esc(clip(nm(e), 17))}</text><text class="sub" x="56" y="${z.h / 2 + 10}">${esc(clip(simOn ? (st === 'live' ? 'air' : 'no air') : subline(e), 24))}</text>`;
  if (simOn && TYPES[e.type].src) { const on = T.run.get(e.id); s += `<g class="sw ${on ? 'on' : ''}" data-sw="${e.id}" transform="translate(${z.w - 34} ${z.h - 17})"><title>${on ? 'Running. Click to stop.' : 'Stopped. Click to run.'}</title><rect width="26" height="13" rx="6.5"/><circle cx="${on ? 19 : 7}" cy="6.5" r="4.5"/></g>`; }
  if (hasIn(e)) s += `<circle class="port" data-port="dst" cx="0" cy="${z.h / 2}" r="5"><title>Inlet: drag to a component that feeds it</title></circle>`;
  if (hasOut(e)) s += `<circle class="port" data-port="src" cx="${z.w}" cy="${z.h / 2}" r="5"><title>Outlet: drag to a component it feeds</title></circle>`;
  return s + '</g>';
}
function drawLine(l, bad) {
  const g = wireGeo(l); if (!g) return '';
  const x = g.x, cls = SC.get(x.src.n.id) || '', lv = simOn ? T.live.get(l.id) ? 'live' : 'dead' : '';
  const tip = 'Line.' + l.index + '  ' + nm(l) + '\n' + nm(x.src.n) + '  →  ' + nm(x.dst.n) + (get(l, 'MaxFlow') ? '\nMaxFlow ' + get(l, 'MaxFlow') + ' m³/s' : '');
  let s = `<g class="wire s-${cls} ${sel.has(l.id) ? 'sel' : ''} ${bad ? 'bad-' + bad : ''} ${simOn ? 'sim ' + lv : ''}" data-id="${l.id}"><title>${esc(tip)}</title><path class="hit" d="${g.d}"/><path class="ln" d="${g.d}"/>`;
  for (const [n, t, role] of [[x.src.n, 0.1, 'src'], [x.dst.n, 0.9, 'dst']]) { // one-way lines at a junction get a check valve at that end
    const m = jmode(n, l); if (!m) continue; const b = bez(g.P, t), fw = (role === 'dst') === (m === 'in');
    s += `<g class="chk" transform="translate(${b.x} ${b.y}) rotate(${b.a + (fw ? 0 : 180)}) translate(-9 0)"><title>${esc(nm(n) + ': ' + (m === 'in' ? 'input' : 'output') + '-only line')}</title><rect class="bg" x="0" y="-7" width="18" height="14" rx="3"/><g class="sym">${CHECK}</g></g>`;
  }
  if (g.ch.length) {
    let cx = g.mx - g.cw / 2;
    for (const c of g.fwd > 0 ? g.ch : g.ch.slice().reverse()) {
      const b = c.e && issues.find(i => i.id === c.e.id && i.sev !== 'info'), tt = c.e ? TYPES[c.e.type].label + ' ' + nm(c.e) + (c.kind === 'valve' ? ' · ' + (get(c.e, 'Type') || 'Generic') + (get(c.e, 'ManagedArea') ? ' · manages ' + get(c.e, 'ManagedArea') : '') : '') + (simOn ? '\nClick to ' + (c.st === 'open' ? (c.kind === 'valve' ? 'close' : 'stop') : (c.kind === 'valve' ? 'open' : 'start')) : '') : 'MaxFlow ' + get(l, 'MaxFlow') + ' m³/s';
      s += `<g class="chip ${c.kind} ${c.st} ${c.e && sel.has(c.e.id) ? 'sel' : ''} ${b ? 'bad-' + b.sev : ''}" ${c.e ? `data-chip="${c.e.id}"` : ''} transform="translate(${cx} ${g.my})${g.fwd < 0 ? ` translate(${c.w} 0) scale(-1 1)` : ''}"><title>${esc(tt)}</title><rect class="bg" x="-2" y="${c.t}" width="${c.w + 4}" height="${c.b - c.t}" rx="3"/><g class="sym">${c.svg}</g></g>`;
      cx += c.w + 4;
    }
  } else s += `<path class="arr" transform="translate(${g.mx} ${g.my})${g.fwd < 0 ? ' scale(-1 1)' : ''}" d="M-4-4.5 4 0-4 4.5z"/>`;
  return s + '</g>';
}
function drawBleeds() { // Area.Bleed: leaks between areas, drawn as thin dashed links
  let s = '';
  for (const a of entries('area')) for (const r of bleedv(get(a, 'Bleed'))) {
    const b = areaAt(r.a); if (!b || b === a || !S.pos[a.id] || !S.pos[b.id]) continue; const p = centerOf(a), q = centerOf(b), m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    s += `<g class="bleedlink"><path d="M${p.x} ${p.y}L${q.x} ${q.y}"/><text x="${m.x}" y="${m.y - 4}">${esc(r.f)} m³/s</text></g>`;
  }
  return s;
}
function draw() {
  G2 = null; if (!S) return;
  const bad = new Map(); for (const i of issues) if (i.id && i.sev !== 'info' && !(bad.get(i.id) === 'error')) bad.set(i.id, i.sev);
  let i = 0; for (const e of nodeList()) if (!S.pos[e.id]) S.pos[e.id] = { x: 40 + 20 * i, y: 40 + 20 * i++ };
  SC = streams();
  $('#world').innerHTML = drawBleeds() + entries('line').slice().sort((a, b) => sel.has(a.id) - sel.has(b.id)).map(l => drawLine(l, bad.get(l.id))).join('') + nodeList().map(e => drawNode(e, bad.get(e.id))).join('');
  setView();
}
function setView() {
  $('#world').setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  const g = $('#grid'); g.setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k < 0.4 ? view.k * 5 : view.k})`); $('#zoom').textContent = Math.round(view.k * 100) + '%';
}
function bounds(ids) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const e of nodeList()) { if (ids && !ids.has(e.id)) continue; const p = S.pos[e.id], z = size(e); if (!p) continue; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y - 14); x1 = Math.max(x1, p.x + z.w); y1 = Math.max(y1, p.y + z.h); } return x1 < x0 ? null : { x0, y0, x1, y1 }; }
function fit(ids, max) {
  const b = bounds(ids), r = $('#canvas').getBoundingClientRect(); if (!b || !r.width) return;
  view.k = Math.max(0.08, Math.min(max || 1.2, (r.width - 80) / (b.x1 - b.x0), (r.height - 80) / (b.y1 - b.y0))); view.x = (r.width - (b.x0 + b.x1) * view.k) / 2; view.y = (r.height - (b.y0 + b.y1) * view.k) / 2; setView();
}
function focusOn(id) {
  const e = byId(id); if (!e) return; sel = new Set([id]); let ids = [id];
  if (e.type === 'line') { const x = lineEnds(e); ids = [x.src.n, x.dst.n].filter(Boolean).map(n => n.id); }
  else if (e.type === 'valve' && !isOutflow(e) || e.type === 'fan') ids = featLines(e).flatMap(l => { const x = lineEnds(l); return [x.src.n, x.dst.n].filter(Boolean).map(n => n.id); });
  else if (e.type === 'curve') ids = users(e).map(n => n.id);
  else if (!isNode(e)) ids = [];
  if (ids.length && bounds(new Set(ids))) { const b = bounds(new Set(ids)), r = $('#canvas').getBoundingClientRect(); view.k = Math.max(view.k, 0.8); view.x = r.width / 2 - (b.x0 + b.x1) / 2 * view.k; view.y = r.height / 2 - (b.y0 + b.y1) / 2 * view.k; }
  refresh();
}

/* ===== Panels ===== */
function refresh() {
  if (!S) return; issues = check(); T = simOn ? trace() : null; draw(); drawLib(); drawPanel(); drawBar();
}
const KEY = (c, t) => `<span class="key s-${c}"><svg viewBox="0 -7 34 14"><path class="kl" d="M0 0h34"/></svg>${t}</span>`;
function drawBar() {
  const n = c => issues.filter(i => i.sev === c).length;
  drawTabs(); document.title = (dirty() ? '• ' : '') + (tabLabels()[cur] || S.name) + ' – Pneumatics editor';
  $('#badge').innerHTML = n('error') || n('warn') ? (n('error') ? `<b class="error">${n('error')}</b>` : '') + (n('warn') ? `<b class="warn">${n('warn')}</b>` : '') : '';
  const v = version(), vs = VERSIONS.find(x => low(x) === low(v)); $('#ver').value = vs || ''; $('#bUndo').disabled = !undo.length; $('#bRedo').disabled = !redo.length;
  $('#bSave').disabled = !dirty(); $('#bSim').setAttribute('aria-pressed', simOn);
  $('#legend').hidden = !entries().length;
  if (simOn) {
    const all = nodeList().filter(x => !TYPES[x.type].src), k = all.filter(x => T.air.has(x.id)).length;
    $('#legend').innerHTML = `<span class="live">${k} of ${all.length} components get air</span><button id="simReset" title="Every source running except ground air, every valve open">Reset switches</button><em>Click a source switch, valve or fan to change it. Air follows each line from Source to Destination, and both ways between two junctions, within the junctions' one-way lists. This is a reachability check, not the sim's flow model.</em>`;
  } else $('#legend').innerHTML = KEY('bleed', 'bleed air') + KEY('cond', 'conditioned') + KEY('ram', 'ram air') + KEY('ret', 'area return') + '<em>Symbols after ASME Y32.10 / ISO 1219. Open triangles mean air.</em>';
  $('#empty').hidden = entries().length > 0;
}
function libInfo(e) {
  if (e.type === 'valve') { const t = get(e, 'Type'); return (t || (get(e, 'ManagedArea') ? 'managed' : 'generic')) + (get(e, 'Circuit') ? ' · ' + get(e, 'Circuit') : ''); }
  if (e.type === 'fan') return get(e, 'Circuit') ? 'circuit ' + get(e, 'Circuit') : '';
  if (e.type === 'curve') { const p = curvePts(e), t = p.map(q => +q[1]).filter(Number.isFinite); return t.length ? fmt(Math.min(...t)) + '–' + fmt(Math.max(...t)) + ' °C' : p.length + ' pts'; }
  return '';
}
function drawLib() {
  const q = low(libFilter);
  $('#libs').innerHTML = LIBS.map(t => {
    const L = libList(t).filter(e => !q || low(nm(e)).includes(q));
    const where = e => t === 'curve' ? 'used by ' + users(e).length + ' source(s)' : 'on ' + featLines(e).length + ' line(s)';
    return `<section><h3>${TYPES[t].label}s<button data-new="${t}" aria-label="Add ${t}" title="Add ${t}">+</button></h3>${L.map(e => `<div class="lib ${sel.has(e.id) ? 'sel' : ''}" draggable="true" tabindex="0" data-lib="${e.id}" title="${esc(nm(e) + ' · ' + where(e) + (t === 'curve' ? '\nDrag onto an engine or APU.' : '\nDrag onto a line.'))}"><span>${esc(nm(e))}</span><i>${esc(clip(libInfo(e), 18))}</i></div>`).join('') || (q ? '' : '<p>None</p>')}</section>`;
  }).join('');
}
function parts(f, items, ok) {
  return `<div class="f col"><label title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}</label><div class="parts" data-list="${f.k}">${items.map((r, i) => `<span class="part ${ok[i] ? '' : 'broken'}"><button class="lnk" data-go="${ok[i] ? ok[i].id : ''}">${esc(r)}</button><button data-mv="${i}" title="Move earlier" aria-label="Move ${esc(r)} earlier" ${i ? '' : 'disabled'}>◂</button><button data-rm="${i}" title="Remove" aria-label="Remove ${esc(r)}">×</button></span>`).join('')}`;
}
function plot(e) {
  const p = curvePts(e).map(q => q.map(Number)).filter(q => q.every(Number.isFinite)).sort((a, b) => a[0] - b[0]); if (p.length < 2) return '';
  const x0 = p[0][0], x1 = p[p.length - 1][0], ys = p.map(q => q[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), X = x => 26 + (x - x0) / (x1 - x0 || 1) * 264, Y = y => 84 - (y - y0) / (y1 - y0 || 1) * 70;
  return `<svg class="plot" viewBox="0 0 300 104"><path class="ax" d="M26 6V84H292"/>${`<polyline points="${p.map(q => X(q[0]) + ',' + Y(q[1])).join(' ')}"/>`}${p.map(q => `<circle cx="${X(q[0])}" cy="${Y(q[1])}" r="2.5"/>`).join('')}<text x="22" y="12" text-anchor="end">${fmt(y1)}</text><text x="22" y="86" text-anchor="end">${fmt(y0)}</text><text x="26" y="98">${fmt(x0)}%</text><text x="292" y="98" text-anchor="end">${fmt(x1)}% RPM</text></svg>`;
}
function field(e, f) {
  const v = get(e, f.k) || '', id = 'f_' + f.k, lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}${f.u ? `<i>${f.u}</i>` : ''}</label>`;
  if (f.t === 'end') { const t = resolveEnd(v), o = endOptions(f.dir); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${v && (!t || endProblem(t, f.dir)) ? 'broken' : ''}"><option value="">—</option>${v && !o.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${o.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>${t ? `<button data-go="${t.id}" title="Go to ${esc(nm(t))}" aria-label="Go to ${esc(nm(t))}">→</button>` : ''}</span></div>`; }
  if (f.t === 'reflist') {
    const a = listv(v), ok = a.map(r => resolve(r, f.to)), pool = e.type === 'junction' ? linesOf(e) : f.to[0] === 'valve' ? libList('valve') : entries(f.to[0]);
    return parts(f, a, ok) + `<select data-addpart="${f.k}" aria-label="Add ${f.k}"><option value="">Add…</option>${pool.filter(x => !a.some(r => low(r) === low(nm(x)))).map(x => `<option>${esc(nm(x))}</option>`).join('')}</select></div></div>`;
  }
  if (f.t === 'ref') { const t = resolve(v, f.to), o = f.to.flatMap(x => entries(x)); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${v && !t ? 'broken' : ''}"><option value="">—</option>${v && !o.some(x => nm(x) === v) ? `<option selected>${esc(v)}</option>` : ''}${o.map(x => `<option ${nm(x) === v ? 'selected' : ''}>${esc(nm(x))}</option>`).join('')}</select>${t ? `<button data-go="${t.id}" title="Go to ${esc(nm(t))}" aria-label="Go to ${esc(nm(t))}">→</button>` : ''}</span></div>`; }
  if (f.t === 'curve') { const t = curveAt(v), o = entries('curve'); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${v && !t ? 'broken' : ''}"><option value="">—</option>${v && !t ? `<option selected value="${esc(v)}">${esc(v)} (missing)</option>` : ''}${o.map(x => `<option value="${x.index}" ${t === x ? 'selected' : ''}>${x.index}: ${esc(get(x, 'Points'))}</option>`).join('')}<option value="+">New curve…</option></select>${t ? `<button data-go="${t.id}" title="Go to curve" aria-label="Go to curve">→</button>` : ''}</span></div>`; }
  if (f.t === 'points') return `<div class="f col">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" spellcheck="false">${plot(e)}</div>`;
  if (f.t === 'bleed') {
    const rows = bleedv(v), A = entries('area').filter(a => a !== e);
    return `<div class="f col">${lab}<div class="brows">${rows.map((r, i) => `<div class="brow"><select data-brow="${i}" data-bk="a" class="${areaAt(r.a) ? '' : 'broken'}" aria-label="Area">${areaAt(r.a) ? '' : `<option selected value="${esc(r.a)}">Area.${esc(r.a)} (missing)</option>`}${A.map(a => `<option value="${a.index}" ${areaAt(r.a) === a ? 'selected' : ''}>${esc(nm(a))}</option>`).join('')}</select><input data-brow="${i}" data-bk="f" value="${esc(r.f)}" aria-label="Flow m³/s" placeholder="m³/s"><button data-brm="${i}" aria-label="Remove">×</button></div>`).join('')}${A.length ? '<button data-badd>Add area</button>' : '<span class="hint">Add a second area first.</span>'}</div></div>`;
  }
  if (f.t === 'enum') return `<div class="f">${lab}<select id="${id}" data-k="${f.k}"><option value="">${f.def ? f.def + ' (default)' : '—'}</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
  return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" placeholder="${esc(f.def || '')}" spellcheck="false"></div>`;
}
function settingField(f) {
  const v = setting(f.k) || '', id = 's_' + f.k, lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.u ? `<i>${f.u}</i>` : ''}</label>`;
  if (f.t === 'enum') return `<div class="f">${lab}<select id="${id}" data-set="${f.k}"><option value="">—</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
  return `<div class="f">${lab}<input id="${id}" data-set="${f.k}" value="${esc(v)}" placeholder="${esc(f.def || '')}" spellcheck="false"></div>`;
}
const go = (x, extra) => `<button class="lnk blk" data-go="${x.id}">${esc(nm(x))}${extra ? ` <i>${esc(extra)}</i>` : ''}</button>`;
function drawPanel() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const P = $('#panel');
  if (tab === 'issues') {
    const by = {}; for (const i of issues) (by[i.sev + '|' + i.rule] = by[i.sev + '|' + i.rule] || []).push(i);
    P.innerHTML = Object.entries(by).map(([k, a]) => { const [s, r] = k.split('|'); return `<details class="iss" ${s !== 'info' && a.length < 12 ? 'open' : ''}><summary><b class="${s}"></b>${esc(r)}<i>${a.length}</i></summary>${a.map(i => `<button data-go="${i.id || ''}">${esc(i.msg)}</button>`).join('')}</details>`; }).join('') || '<p class="hint">No problems found.</p>'; return;
  }
  if (tab === 'cfg') { const c = changes(); P.innerHTML = `<p class="hint">${c.length ? 'Lines that differ from the opened file.' : 'No changes yet.'}</p>${diffHtml(c)}<div class="row"><button data-act="copy">Copy [PNEUMATIC_SYSTEM_EX1] section</button></div>`; return; }
  const ids = [...sel], e = ids.length === 1 ? byId(ids[0]) : null;
  if (!e) {
    if (ids.length > 1) { P.innerHTML = `<p class="hint">${ids.length} selected</p><div class="row"><button data-act="del" class="danger">Delete</button><button data-act="dup">Duplicate</button></div>`; P.dataset.for = ''; return; }
    const cnt = t => entries(t).length;
    const keep = document.activeElement && P.contains(document.activeElement) ? document.activeElement.id : '';
    P.innerHTML = `<header><span class="tag">System</span></header><div class="group">${SETTINGS.map(settingField).join('')}</div>
      <div class="group"><h4>Contents</h4><table>${['engine', 'apu', 'ramair', 'externalunit', 'compressor', 'pack', 'mixerunit', 'area', 'outlet', 'junction', 'fan', 'curve', 'line'].filter(cnt).map(t => `<tr><td>${TYPES[t].label}</td><td>${cnt(t)}</td></tr>`).join('')}${entries('valve').length ? `<tr><td>Valve</td><td>${cnt('valve')}</td></tr>` : ''}</table></div>
      <ul class="hint"><li>Drag from a component's outlet (right) to another component to add a line. Drop on a line to tee in through a new junction.</li><li>Drag a valve or fan from the left onto a line, a curve onto an engine or APU.</li><li>Right-click a line for valves, fans, junctions and one-way settings.</li><li>Shift-drag to box select. Trace air (T) shows where air reaches.</li></ul>`;
    P.dataset.for = ''; if (keep) { const k = document.getElementById(keep); if (k) k.focus(); } return;
  }
  const mine = issues.filter(i => i.id === e.id);
  let h = `<header><span class="tag">${label(e)}</span><label>${e.typeRaw}.<input id="idx" type="number" min="1" value="${e.index}" aria-label="Index"></label></header>`;
  if (mine.length) h += `<div class="mine">${mine.map(i => `<p><b class="${i.sev}"></b><span>${esc(i.msg.replace(nm(e) + ': ', ''))}</span></p>`).join('')}</div>`;
  for (const g of TYPES[e.type].groups) h += `<div class="group">${g.title ? `<h4>${g.title}</h4>` : ''}${g.f.filter(f => !f.when || f.when(e) || (e.type !== 'curve' && seg(e, f.k))).map(f => field(e, f)).join('')}</div>`;
  if (e.type !== 'curve') { const known = new Set(fieldsOf(e.type).map(f => low(f.k))), extra = e.segs.filter(s => s.raw == null && !known.has(low(s.key))); if (extra.length) h += `<div class="group"><h4>Other keys</h4>${extra.map(s => field(e, { k: s.key, t: 'str', d: 'Not in the SDK page for this component' })).join('')}</div>`; }
  if (simOn && isNode(e)) h += `<div class="group"><h4>Trace</h4><p class="hint">${T.air.has(e.id) ? 'Air reaches it.' : 'No air reaches it with the switches as set.'}</p></div>`;
  if (isNode(e)) { const L = linesOf(e); if (L.length) h += `<div class="group"><h4>Lines</h4>${L.map(l => { const x = lineEnds(l), feeds = x.src.n === e, o = feeds ? x.dst.n : x.src.n, m = jmode(e, l); return `<button class="lnk blk" data-go="${l.id}">${feeds ? '→' : '←'} ${esc(o ? nm(o) : '?')} <i>${esc(nm(l))}${m ? ' · ' + m + '-only' : ''}</i></button>`; }).join('')}</div>`; }
  if ((e.type === 'valve' && !isOutflow(e)) || e.type === 'fan') { const L = featLines(e); if (L.length) h += `<div class="group"><h4>On lines</h4>${L.map(l => go(l)).join('')}</div>`; }
  if (e.type === 'curve' || e.type === 'area') { const us = users(e); if (us.length) h += `<div class="group"><h4>${e.type === 'curve' ? 'Used by' : 'Referenced by'}</h4>${us.map(x => go(x, label(x))).join('')}</div>`; }
  if (e.type === 'line') { const x = lineEnds(e), js = [x.src.n, x.dst.n].filter(n => n && n.type === 'junction'); if (js.length) h += `<div class="group"><h4>One-way at junction</h4>${js.map(j => `<div class="f"><label title="InputOnlyLines / OutputOnlyLines on ${esc(nm(j))}">${esc(clip(nm(j), 16))}</label><select data-jm="${j.id}"><option value="">Both ways</option><option value="in" ${jmode(j, e) === 'in' ? 'selected' : ''}>Only into ${esc(clip(nm(j), 14))}</option><option value="out" ${jmode(j, e) === 'out' ? 'selected' : ''}>Only out of ${esc(clip(nm(j), 14))}</option></select></div>`).join('')}</div>`; }
  h += `<div class="group"><div class="f"><label for="cmt">Comment</label><input id="cmt" value="${esc(e.comment.trim().replace(/^(;|\/\/)\s*/, ''))}"></div><pre>${esc(lineText(e))}</pre></div><div class="row">${e.type === 'line' ? '<button data-act="rev">Swap direction</button>' : '<button data-act="dup">Duplicate</button>'}<button data-act="del" class="danger">Delete</button></div>`;
  const keep = document.activeElement && P.contains(document.activeElement) ? document.activeElement.id : '', top = P.dataset.for === String(e.id) ? P.scrollTop : 0;
  P.innerHTML = h; P.dataset.for = e.id; P.scrollTop = top; if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}
const diffHtml = c => `<pre class="diff">${c.map(([s, t]) => `<span class="${s === '+' ? 'add' : 'del'}">${s} ${esc(t)}</span>`).join('')}</pre>`;
let toastT; function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = bad ? 'bad show' : 'show'; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad ? 6000 : 2600); }
function ask(title, html, ok) {
  return new Promise(res => { const d = $('#dlg'); d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><div class="body">${html}</div><div class="row end"><button value="">Cancel</button><button value="ok" class="pri">${esc(ok)}</button></div></form>`; d.firstChild.onsubmit = ev => { ev.preventDefault(); d.close(); res(!!ev.submitter && ev.submitter.value === 'ok'); }; d.oncancel = () => res(false); d.showModal(); });
}

/* ===== Editing actions ===== */
const DEF = { apu: { Name: 'APU', OutputFlow: 3 }, engine: { Name: 'Engine', OutputFlow: 3 }, ramair: { Name: 'RamAir', Surface: 0.05 }, externalunit: { Name: 'GroundAir', InteractivePointName: '' },
  compressor: { Name: 'Compressor', CompressionRatio: 2 }, pack: { Name: 'Pack', Circuit: '', TypicalFlow: 3 }, mixerunit: { Name: 'MixerUnit' }, area: { Name: 'Area', Volume: 10, AmbientBleedStaticFlow: 0.02 },
  outlet: { Name: 'Outlet', Type: 'WingDeice' }, outflow: { Name: 'OutflowValve', Type: 'Outflow' }, junction: { Name: 'Junction' }, valve: { Name: 'Valve' }, fan: { Name: 'Fan', Circuit: '' }, curve: { Points: '0:200, 100:250' } };
const props = t => Object.assign({}, DEF[t], DEF[t].Name ? { Name: uniqueName(DEF[t].Name) } : {});
const snapG = v => Math.round(v / 10) * 10;
function makeEntry(t) { // t is a TYPES key or 'outflow'
  const p = props(t);
  if (t === 'engine') p.Index = Math.max(0, ...entries('engine').map(e => num(e, 'Index', 0))) + 1;
  if (t === 'engine' || t === 'apu') p.BleedTemperaturesCurve = (entries('curve')[0] || addEntry('curve', props('curve'))).index;
  return addEntry(t === 'outflow' ? 'valve' : t, p);
}
function create(t, x, y) {
  edit(() => { const e = makeEntry(t); if (isNode(e)) { if (x == null) { const r = cv.getBoundingClientRect(), c = toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); x = c.x; y = c.y; } const z = size(e); S.pos[e.id] = { x: snapG(x - z.w / 2), y: snapG(y - z.h / 2) }; } sel = new Set([e.id]); tab = 'inspect'; });
}
function newLine(a, b, extra) { return addEntry('line', Object.assign({ Name: uniqueName(nm(a) + 'To' + nm(b)), Source: nm(a), Destination: nm(b) }, extra || {})); }
function connect(a, b) { // a feeds b
  if (a === b) return;
  const why = endProblem(a, 'src') || endProblem(b, 'dst'); if (why) return toast(why.charAt(0).toUpperCase() + why.slice(1) + '.', true);
  edit(() => { const l = newLine(a, b); sel = new Set([l.id]); tab = 'inspect'; });
}
function teeInto(l, w, n, role) { // a new junction on line l at w; n joins it
  const why = endProblem(n, role); if (why) return toast(why.replace(/^./, c => c.toUpperCase()) + '.', true);
  edit(() => { const j = splitAt(l, w); if (role === 'src') newLine(n, j); else newLine(j, n); sel = new Set([j.id]); });
}
function splitAt(l, w) {
  const j = addEntry('junction', { Name: uniqueName(nm(l) + '_J') }); S.pos[j.id] = { x: snapG(w.x - 7), y: snapG(w.y - 7) };
  const dst = get(l, 'Destination'); set(l, 'Destination', nm(j)); addEntry('line', { Name: uniqueName(nm(j) + 'To' + dst), Source: nm(j), Destination: dst }); return j;
}
function dropOn(lib, target) {
  if (!target) return; const t = lib.type;
  if (target.type === 'line') {
    if (t === 'valve') { const a = listv(get(target, 'Valves')); if (a.some(r => low(r) === low(nm(lib)))) return toast(nm(lib) + ' is already on this line.'); return edit(() => { set(target, 'Valves', [...a, nm(lib)].join(', ')); sel = new Set([target.id]); }); }
    if (t === 'fan') { const was = get(target, 'Fan'); if (was) toast('Replaced ' + was + '. A line takes one fan.'); return edit(() => { set(target, 'Fan', nm(lib)); sel = new Set([target.id]); }); }
  }
  if (t === 'curve' && (target.type === 'engine' || target.type === 'apu')) return edit(() => { set(target, 'BleedTemperaturesCurve', lib.index); sel = new Set([target.id]); });
  toast(t === 'curve' ? 'A curve goes on an engine or APU.' : 'A ' + t + ' goes on a line.', true);
}
const swapLine = e => edit(() => { const a = get(e, 'Source') || '', b = get(e, 'Destination') || ''; set(e, 'Source', b); set(e, 'Destination', a); });
function delSel() { if (!sel.size) return; const n = sel.size; edit(() => { [...sel].map(byId).filter(Boolean).forEach(removeEntry); sel.clear(); }); toast('Deleted ' + n + '. Ctrl+Z brings it back.'); }
function dupSel() {
  const src = [...sel].map(byId).filter(e => e && e.type !== 'line'); if (!src.length) return;
  edit(() => { sel = new Set(src.map(e => { if (e.type === 'curve') return addEntry('curve', { Points: get(e, 'Points') }).id; const p = {}; e.segs.forEach(s => { if (s.raw == null) p[s.key] = s.flag ? true : s.value; }); if (p.Name) p.Name = uniqueName(nm(e)); const n = addEntry(e.type, p); if (S.pos[e.id]) S.pos[n.id] = { x: S.pos[e.id].x + 30, y: S.pos[e.id].y + 70 }; return n.id; })); });
}

/* ===== File handling ===== */
async function load_(name, bytes, h, time, label) {
  if (h) for (let i = 0; i < docs.length; i++) {
    const o = i === cur ? handle : docs[i].handle; if (o && o.isSameEntry && await o.isSameEntry(h).catch(() => false)) { show(i); toast(tabLabels()[i] + ' is already open.'); return false; }
  }
  const d = decodeBytes(bytes), doc = parseDoc(d.text); doc.enc = d.enc; doc.bom = d.bom; doc.name = name;
  const reuse = cur >= 0 && !handle && !dirty() && !entries().length && !docs[cur].label;
  stash(); S = doc; touch();
  fresh(h, time); if (reuse) docs[cur] = { label: label || '' }; else { docs.push({ label: label || '' }); cur = docs.length - 1; }
  initLayout(); refresh(); fit();
  if (!hasSection()) toast(name + ' has no [PNEUMATIC_SYSTEM_EX1] section. One is added with the first component.');
  if (h) rememberTabs(); return true;
}
async function openFile() {
  try {
    if (window.showOpenFilePicker) { const hs = await showOpenFilePicker({ multiple: true, types: [{ description: 'systems.cfg', accept: { 'text/plain': ['.cfg'] } }] }); for (const h of hs) await openHandle(h); }
    else $('#pick').click();
  } catch (x) { if (x.name !== 'AbortError') toast(x.message, true); }
}
async function openHandle(h, label) { const f = await h.getFile(); return load_(f.name, new Uint8Array(await f.arrayBuffer()), h, f.lastModified, label); }
async function saveFile(as) {
  if (!S) return; const c = changes();
  if (!as && !c.length) return;
  const err = issues.filter(i => i.sev === 'error').length;
  if (!await ask(as ? 'Save as' : 'Save ' + S.name, (err ? `<p><b class="error"></b> ${err} error${err > 1 ? 's' : ''} still open on the Issues tab.</p>` : '') + `<p>${c.filter(x => x[0] === '+').length} lines added or changed, ${c.filter(x => x[0] === '-').length} replaced or removed. Everything else is written back unchanged.</p>` + diffHtml(c), handle && !as ? 'Write to disk' : 'Choose location')) return;
  const bytes = encodeText(docText());
  try {
    let h = handle;
    if (!window.showSaveFilePicker && (as || !h)) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = S.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    else {
      if (as || !h) h = await showSaveFilePicker({ suggestedName: S.name, types: [{ description: 'cfg', accept: { 'text/plain': ['.cfg'] } }] });
      else if ((await h.getFile()).lastModified !== diskTime && !await ask('The file changed on disk', '<p>Another program edited it since you opened it. Writing now replaces those edits.</p>', 'Replace')) return;
      const w = await h.createWritable(); await w.write(bytes); await w.close(); handle = h; const f = await h.getFile(); diskTime = f.lastModified; S.name = f.name;
    }
    saved = docText(); S.lines.forEach(l => { if (l.k === 'e') { l.raw = lineText(l); l.dirty = false; } }); S.orig = S.lines.map(l => ({ id: l.id, text: l.raw })); undo = []; redo = []; saveLayout(); refresh(); rememberTabs(); toast('Saved ' + S.name);
  } catch (x) { if (x.name !== 'AbortError') toast('Not saved: ' + x.message, true); }
}
function idb(op, v, k = 'last') { return new Promise(res => { try { const r = indexedDB.open('msfsPneu', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onerror = () => res(null); r.onsuccess = () => { try { const t = r.result.transaction('h', 'readwrite').objectStore('h'), q = op === 'put' ? t.put(v, k) : t.get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } }; } catch (_) { res(null); } }); }
function exportLayout() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ file: S.name, layout: layoutOf() }, null, 1)], { type: 'application/json' })); a.download = S.name.replace(/\.cfg$/i, '') + '.pneu-layout.json'; a.click(); }

/* ===== Canvas input ===== */
const cv = $('#canvas'), toWorld = ev => { const r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k }; };
const hitEl = ev => document.elementFromPoint(ev.clientX, ev.clientY);
const hitEntry = ev => { const el = hitEl(ev), g = el && el.closest('[data-id]'); return g ? byId(+g.dataset.id) : null; };
cv.addEventListener('wheel', ev => { ev.preventDefault(); const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, k = Math.max(0.08, Math.min(3, view.k * Math.exp(-ev.deltaY * 0.0015))); view.x = mx - (mx - view.x) * k / view.k; view.y = my - (my - view.y) * k / view.k; view.k = k; setView(); }, { passive: false });
let raf = 0; const redrawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
function portPoint(e, role) { const p = S.pos[e.id], z = size(e); if (e.type === 'junction') return { x: p.x + 7, y: p.y + 7, d: 1 }; return { x: p.x + (role === 'src' ? z.w : 0), y: p.y + z.h / 2, d: role === 'src' ? 1 : -1 }; }
const flip = id => { const e = byId(id), on = e.type === 'valve' ? T.open.get(e.id) : T.run.get(e.id); simSw.set(key(e), !on); refresh(); };
cv.addEventListener('pointerdown', ev => {
  hideMenu(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (!S || ev.button > 1) return; const sw = ev.target.closest('[data-sw]'), chip = ev.target.closest('[data-chip]'), port = ev.target.closest('[data-port]'), g = ev.target.closest('[data-id]'), w0 = toWorld(ev), p0 = { x: ev.clientX, y: ev.clientY };
  let e = g && byId(+g.dataset.id);
  if (sw) return flip(+sw.dataset.sw);
  if (chip && ev.button === 0 && simOn && !ev.shiftKey) return flip(+chip.dataset.chip);
  if (chip && ev.button === 0) e = byId(+chip.dataset.chip);
  let mode = 'pan', start, moved = false;
  if (ev.button === 0 && port && e && !chip) mode = 'wire';
  else if (ev.button === 0 && e && isNode(e)) {
    mode = 'move'; if (ev.shiftKey || ev.ctrlKey) { sel.has(e.id) ? sel.delete(e.id) : sel.add(e.id); } else if (!sel.has(e.id)) sel = new Set([e.id]);
    start = new Map([...sel].filter(i => S.pos[i]).map(i => [i, Object.assign({}, S.pos[i])])); if (tab !== 'inspect') tab = 'inspect'; refresh();
  } else if (ev.button === 0 && e) mode = 'line';
  else if (ev.button === 0 && ev.shiftKey) mode = 'box';
  const before = snap(), v0 = { x: view.x, y: view.y }, over = $('#over'); cv.setPointerCapture(ev.pointerId); cv.classList.add('drag-' + mode);
  const role = port ? (port.dataset.port === 'any' ? 'src' : port.dataset.port) : '';
  const move = m => {
    const w = toWorld(m); if (!moved && Math.hypot(m.clientX - p0.x, m.clientY - p0.y) < 4) return; moved = true;
    if (mode === 'pan' || mode === 'line') { view.x = v0.x + m.clientX - p0.x; view.y = v0.y + m.clientY - p0.y; setView(); }
    else if (mode === 'move') { for (const [i, p] of start) S.pos[i] = { x: snapG(p.x + w.x - w0.x), y: snapG(p.y + w.y - w0.y) }; redrawSoon(); }
    else if (mode === 'box') over.innerHTML = `<rect class="sbox" x="${Math.min(w.x, w0.x)}" y="${Math.min(w.y, w0.y)}" width="${Math.abs(w.x - w0.x)}" height="${Math.abs(w.y - w0.y)}"/>`;
    else if (mode === 'wire') { const a = portPoint(e, role), t = hitEntry(m), ok = t && t !== e && (isNode(t) ? !endProblem(t, role === 'src' ? 'dst' : 'src') : t.type === 'line'); over.innerHTML = `<path class="pend ${ok ? 'ok' : ''}" d="${pd(cub(a, { x: w.x, y: w.y, d: -a.d }))}"/>`; }
    over.setAttribute('transform', $('#world').getAttribute('transform'));
  };
  const up = m => {
    cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.classList.remove('drag-' + mode); over.innerHTML = '';
    try { cv.releasePointerCapture(ev.pointerId); } catch (_) { /* already released */ }
    if (mode === 'move' && moved) { undo.push(before); redo.length = 0; saveLayout(); refresh(); }
    else if (mode === 'line' && !moved) { if (m.shiftKey) sel.add(e.id); else sel = new Set([e.id]); tab = tab === 'cfg' ? tab : 'inspect'; refresh(); }
    else if (mode === 'pan' && !moved && ev.button === 0) { sel.clear(); refresh(); }
    else if (mode === 'box' && moved) { const w = toWorld(m), [x0, x1] = [w0.x, w.x].sort((a, b) => a - b), [y0, y1] = [w0.y, w.y].sort((a, b) => a - b); for (const n of nodeList()) { const p = S.pos[n.id], z = size(n); if (p.x < x1 && p.x + z.w > x0 && p.y < y1 && p.y + z.h > y0) sel.add(n.id); } refresh(); }
    else if (mode === 'wire' && moved) {
      const t = hitEntry(m); if (!t || t === e) return;
      if (t.type === 'line') return teeInto(t, toWorld(m), e, role);
      if (!isNode(t)) return;
      if (role === 'src') connect(e, t); else connect(t, e);
    }
    else if (mode === 'wire') { sel = new Set([e.id]); refresh(); }
  };
  cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
});
cv.addEventListener('contextmenu', ev => {
  ev.preventDefault(); if (!S) return; const chipEl = ev.target.closest('[data-chip]'), chip = chipEl && byId(+chipEl.dataset.chip), e = hitEntry(ev), w = toWorld(ev), items = [];
  if (chip && e && e.type === 'line') {
    sel = new Set([chip.id]); refresh();
    items.push(['Remove from ' + nm(e), () => edit(() => { if (chip.type === 'valve') set(e, 'Valves', listv(get(e, 'Valves')).filter(x => resolve(x, ['valve']) !== chip).join(', ')); else set(e, 'Fan', ''); })], ['Delete ' + nm(chip), delSel]);
  } else {
    if (e && !sel.has(e.id)) { sel = new Set([e.id]); refresh(); }
    if (e && e.type === 'line') {
      const x = lineEnds(e);
      items.push(['Swap direction', () => swapLine(e)]);
      for (const [lab, ty] of [['valve', ''], ['crossbleed valve', 'Crossbleed'], ['hot air valve', 'HotAir']]) items.push(['Add new ' + lab, () => edit(() => { const v = addEntry('valve', Object.assign(props('valve'), ty ? { Type: ty, Name: uniqueName(ty + 'Valve') } : {})); set(e, 'Valves', [...listv(get(e, 'Valves')), nm(v)].join(', ')); sel = new Set([v.id]); tab = 'inspect'; })]);
      if (!x.fan) items.push(['Add new fan', () => edit(() => { const f = addEntry('fan', props('fan')); set(e, 'Fan', nm(f)); sel = new Set([f.id]); tab = 'inspect'; })]);
      items.push(['Insert junction here', () => edit(() => { sel = new Set([splitAt(e, w).id]); })]);
      for (const j of [x.src.n, x.dst.n].filter(n => n && n.type === 'junction')) { const m = jmode(j, e); for (const [v, t] of [['in', 'Only into '], ['out', 'Only out of '], ['', 'Both ways at ']]) if (m !== v) items.push([t + nm(j), () => edit(() => setJmode(j, e, v))]); }
    } else if (e) items.push(['Duplicate', dupSel], ['Disconnect all lines', () => edit(() => linesOf(e).slice().forEach(removeEntry))]);
    if (e) items.push(['Delete', delSel]); else PALETTE.forEach(t => items.push(['Add ' + (t === 'outflow' ? 'outflow valve' : TYPES[t].label.toLowerCase()), () => create(t, w.x, w.y)]));
  }
  const m = $('#menu'); m.innerHTML = items.map((i, n) => `<button data-n="${n}">${esc(i[0])}</button>`).join(''); m.hidden = false;
  m.style.left = Math.min(ev.clientX, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(ev.clientY, innerHeight - m.offsetHeight - 8) + 'px';
  m.onclick = c => { const b = c.target.closest('[data-n]'); hideMenu(); if (b) items[+b.dataset.n][1](); };
});
const hideMenu = () => { $('#menu').hidden = true; };
addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) hideMenu(); });

/* ===== Library, palette, panel, toolbar ===== */
document.addEventListener('dragstart', ev => { const l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]'); dragLib = l ? { lib: +l.dataset.lib } : p ? { type: p.dataset.pal } : null; if (dragLib) ev.dataTransfer.setData('text/plain', 'x'); });
addEventListener('dragover', ev => { ev.preventDefault(); const e = dragLib && dragLib.lib && hitEntry(ev); document.querySelectorAll('.droph').forEach(x => x.classList.remove('droph')); if (e) { const g = document.querySelector(`#world [data-id="${e.id}"]`); if (g) g.classList.add('droph'); } });
addEventListener('dragend', () => { dragLib = null; });
addEventListener('drop', async ev => {
  ev.preventDefault();
  const its = [...(ev.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => [i.getAsFile(), i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null]);
  if (its.length) { for (const [f, hp] of its) { if (/\.json$/i.test(f.name)) { await importLayout(f); continue; } await load_(f.name, new Uint8Array(await f.arrayBuffer()), await hp, f.lastModified); } return; }
  const d = dragLib; dragLib = null; document.querySelectorAll('.droph').forEach(x => x.classList.remove('droph')); if (!d || !ev.target.closest('#canvas')) return; const w = toWorld(ev); d.type ? create(d.type, w.x, w.y) : dropOn(byId(d.lib), hitEntry(ev));
});
async function importLayout(f) { try { const j = JSON.parse(await f.text()); edit(() => { const n = applyLayout(j.layout); toast('Placed ' + n + ' components'); }); fit(); } catch (x) { toast('Not a layout file: ' + x.message, true); } }
$('#left').addEventListener('click', ev => {
  const n = ev.target.closest('[data-new]'), l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]');
  if (n) create(n.dataset.new); else if (l) { sel = new Set([+l.dataset.lib]); tab = 'inspect'; refresh(); }
  else if (p) create(p.dataset.pal);
});
$('#left').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset.lib) ev.target.click(); });
$('#find').addEventListener('input', ev => { libFilter = ev.target.value; drawLib(); drawFind(); });
$('#find').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const b = $('#found button'); if (b) b.click(); } if (ev.key === 'Escape') { ev.target.value = libFilter = ''; drawLib(); drawFind(); ev.target.blur(); } });
function drawFind() { const q = low(libFilter); $('#found').innerHTML = q ? entries().filter(e => (isNode(e) || e.type === 'line') && low(nm(e) + ' ' + (get(e, 'Type') || '')).includes(q)).slice(0, 14).map(e => go(e, TYPES[e.type].key + '.' + e.index)).join('') : ''; }
const copyText = (t, what) => navigator.clipboard.writeText(t).then(() => toast('Copied ' + what), x => toast(x.message, true));
document.addEventListener('click', ev => {
  const g = ev.target.closest('[data-go]'), a = ev.target.closest('[data-act]'), t = ev.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; drawPanel(); }
  else if (g && g.dataset.go) { if (tab === 'issues') { focusOn(+g.dataset.go); tab = 'issues'; drawPanel(); } else focusOn(+g.dataset.go); }
  else if (a) ({ del: delSel, dup: dupSel, rev: () => swapLine(byId([...sel][0])), copy: () => copyText(S.lines.filter(l => l.el).map(l => lineText(l) + l.eol).join(''), 'the section') })[a.dataset.act]();
  if (ev.target.id === 'simReset') { simSw.clear(); refresh(); }
});
const panelEntry = () => { const id = +$('#panel').dataset.for; return id && sel.has(id) ? byId(id) : null; };
function readBleed() { const rows = []; document.querySelectorAll('#panel [data-brow]').forEach(el => { const i = +el.dataset.brow; rows[i] = rows[i] || { a: '', f: '' }; rows[i][el.dataset.bk] = el.value.trim(); }); return rows.filter(Boolean); }
$('#panel').addEventListener('click', ev => {
  const e = panelEntry(); if (!e) return;
  const br = ev.target.closest('[data-brm]'), ba = ev.target.closest('[data-badd]');
  if (br || ba) { const rows = readBleed(); if (br) rows.splice(+br.dataset.brm, 1); else { const a = entries('area').find(x => x !== e && !rows.some(r => areaAt(r.a) === x)) || entries('area').find(x => x !== e); rows.push({ a: String(a.index), f: '0.1' }); } return edit(() => set(e, 'Bleed', bleedText(rows))); }
  const r = ev.target.closest('[data-rm]'), m = ev.target.closest('[data-mv]'); if (!r && !m) return;
  const k = ev.target.closest('[data-list]').dataset.list;
  edit(() => { const a = listv(get(e, k)); if (r) a.splice(+r.dataset.rm, 1); else { const i = +m.dataset.mv; [a[i - 1], a[i]] = [a[i], a[i - 1]]; } set(e, k, a.join(', ')); });
});
$('#panel').addEventListener('change', ev => {
  const el = ev.target;
  if (el.dataset.set) return edit(() => setSetting(el.dataset.set, el.value));
  const e = panelEntry(); if (!e) return; let msg = '';
  edit(() => {
    if (el.id === 'idx') { const n = parseInt(el.value, 10); if (!(n > 0)) msg = 'Indices start at 1.'; else if (entries(e.type).some(x => x !== e && x.index === n)) msg = TYPES[e.type].key + '.' + n + ' already exists.'; else { mapIdx(e, n); setIndex(e, n); } }
    else if (el.id === 'cmt') setComment(e, el.value);
    else if (el.dataset.brow != null) set(e, 'Bleed', bleedText(readBleed()));
    else if (el.dataset.jm) setJmode(byId(+el.dataset.jm), e, el.value);
    else if (el.dataset.addpart) { const k = el.dataset.addpart; if (el.value) set(e, k, [...listv(get(e, k)), el.value].join(', ')); }
    else if (el.dataset.k === 'Name') msg = rename(e, el.value);
    else if (el.dataset.k === 'BleedTemperaturesCurve' && el.value === '+') { const c = addEntry('curve', props('curve')); set(e, 'BleedTemperaturesCurve', c.index); }
    else if (el.dataset.k) set(e, el.dataset.k, el.value);
  });
  if (msg) toast(msg, true);
});
async function loadExample(k) { const t = EXAMPLES[k]; if (t) await load_('example-' + k + '.cfg', new TextEncoder().encode(t.replace(/\n/g, '\r\n') + '\r\n'), null, 0, 'SDK ' + k); }
const act = { bNew: blankTab, bOpen: openFile, bSave: () => saveFile(false), bSaveAs: () => saveFile(true), bUndo: doUndo, bRedo: doRedo, bFit: () => fit(), bLayout: () => { edit(autoLayout); fit(); }, bSim: () => { simOn = !simOn; refresh(); }, bLayOut: exportLayout, bLayIn: () => $('#pickLay').click(), bTheme: () => { const d = document.documentElement, n = d.dataset.theme === 'light' ? 'dark' : 'light'; d.dataset.theme = n; store.set('theme', n); } };
for (const k in act) $('#' + k).addEventListener('click', act[k]);
$('#ver').addEventListener('change', ev => { if (ev.target.value) edit(() => setVersion(ev.target.value)); });
$('#example').addEventListener('change', ev => { const v = ev.target.value; ev.target.value = ''; loadExample(v); });
$('#pick').addEventListener('change', async ev => { const fs = [...ev.target.files]; ev.target.value = ''; for (const f of fs) await load_(f.name, new Uint8Array(await f.arrayBuffer()), null, 0); });
$('#tabs').addEventListener('click', ev => { const x = ev.target.closest('[data-close]'), t = ev.target.closest('[data-doc]'); if (ev.target.id === 'tabNew') blankTab(); else if (x) closeTab(+x.dataset.close); else if (t) show(+t.dataset.doc); });
$('#tabs').addEventListener('auxclick', ev => { const t = ev.target.closest('[data-doc]'); if (ev.button === 1 && t) { ev.preventDefault(); closeTab(+t.dataset.doc); } });
$('#tabs').addEventListener('dblclick', ev => { const t = ev.target.closest('[data-doc]'); if (t && !ev.target.closest('[data-close]')) renameTab(+t.dataset.doc); });
$('#tabs').addEventListener('keydown', ev => { const t = ev.target.closest('[data-doc]'); if (!t || ev.target !== t) return; const i = +t.dataset.doc; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); show(i); } else if (ev.key === 'Delete') closeTab(i); else if (ev.key === 'F2') renameTab(i); else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { const n = (i + (ev.key === 'ArrowRight' ? 1 : -1) + docs.length) % docs.length; show(n); const el = $(`[data-doc="${n}"]`); if (el) el.focus(); } });
const nextTab = d => { if (docs.length > 1) show((cur + d + docs.length) % docs.length); };
$('#pickLay').addEventListener('change', ev => { if (ev.target.files[0]) importLayout(ev.target.files[0]); ev.target.value = ''; });
addEventListener('keydown', ev => {
  if ($('#dlg').open) return; const typing = /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName), c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  const run = f => { ev.preventDefault(); f(); };
  if (ev.altKey && !c && (ev.key === 'PageDown' || ev.key === 'PageUp')) return run(() => nextTab(ev.key === 'PageDown' ? 1 : -1));
  if (c && k === 's') { if (typing) ev.target.blur(); return run(() => saveFile(ev.shiftKey)); } if (c && k === 'o') return run(openFile); if (c && k === 'f') return run(() => $('#find').focus());
  if (typing) return;
  if (c && k === 'z') return run(ev.shiftKey ? doRedo : doUndo); if (c && k === 'y') return run(doRedo); if (c && k === 'd') return run(dupSel); if (c && k === 'a') return run(() => { sel = new Set(nodeList().map(e => e.id)); refresh(); });
  if (c) return; if (k === 'delete' || k === 'backspace') return run(delSel); if (k === 'f') return run(() => fit(sel.size && bounds(sel) ? sel : null)); if (k === 't') return run(act.bSim); if (k === 'escape') { hideMenu(); sel.clear(); refresh(); }
});
addEventListener('beforeunload', ev => { if (docs.some((d, i) => docDirty(i))) ev.preventDefault(); });

/* ===== SDK examples (from the systems.cfg page) ===== */
const EXAMPLES = {
  small: `[PNEUMATIC_SYSTEM_EX1]
Version = 1
Engine.1 = Name:LeftEngine #Index:1 #BleedTemperaturesCurve:1 #Outputflow:0.2
Engine.2 = Name:RightEngine #Index:2 #BleedTemperaturesCurve:1 #Outputflow:0.2
Curve.1 = 0:30, 100:60
RamAir.1 = Name:RamAir #Surface:0.1
Outlet.1 = Name:WindshieldDeice #Type:WindshieldDeice
Area.1 = Name:Cockpit #Volume:10 #AmbientBleedStaticFlow:0.02
Valve.1 = Name:LeftEngineHotAirValve #Circuit:1
Valve.2 = Name:RightEngineHotAirValve #Circuit:2
Valve.3 = Name:RamAirValve #Circuit:3
Line.1 = Name:LeftEngineToWindShieldDeice #Source:LeftEngine #Destination:WindshieldDeice #Valves:LeftEngineHotAirValve #WearAndTearCollision:GlobalDamage
Line.2 = Name:RightEngineToCockpit #Source:RightEngine #Destination:Cockpit #Valves:RightEngineHotAirValve
Line.3 = Name:RamAirToCockpit #Source:RamAir #Destination:Cockpit #Valves:RamAirValve`,
  airliner: `[PNEUMATIC_SYSTEM_EX1]
Version = 1
AreasMinTemperature = 18.0
AreasMaxTemperature = 30.0
MaxDifferencialPressure = 8.9
AreasMaxTemperatureInput = 70.0
APU.1 = Name:APU #BleedTemperaturesCurve:1 #OutputFlow:3.0
RamAir.1 = Name:RamAir #Surface:0.05
Engine.1 = Name:LeftEngine #Index:1 #BleedTemperaturesCurve:2 #OutputFlow:3.0
Engine.2 = Name:RightEngine #Index:2 #BleedTemperaturesCurve:2 #OutputFlow:3.0
Curve.1 = 0:200, 100:220
Curve.2 = 0:200, 100:250
Pack.1 = Name:LeftPack #Circuit:1 #DefaultTemperatureOutput:24 #PackFlowLow:0.8 #PackFlowHigh:1.2 #MinTemperatureOutput:8 #MaxTemperatureOutput:50 #TypicalFlow:3.0
Pack.2 = Name:RightPack #Circuit:2 #DefaultTemperatureOutput:18 #PackFlowLow:0.8 #PackFlowHigh:1.2 #MinTemperatureOutput:8 #MaxTemperatureOutput:50 #TypicalFlow:3.0
MixerUnit.1 = Name:MixerUnit
Area.1 = Name:Cockpit #Volume:13 #AmbientBleedStaticFlow:0.02
Area.2 = Name:FrontCabin #Volume:250 #Bleed:1, 0.2:3, 0.5 #AmbientBleedStaticFlow:0.02
Area.3 = Name:BackCabin #Volume:250 #AmbientBleedStaticFlow:0.02
Outlet.1 = Name:WingsDeice #Type:WingDeice
Valve.1 = Name:OutflowValve #Circuit:1 #Type:Outflow #OpeningTime:3.0
Valve.2 = Name:CrossbleedValve #Circuit:2 #Type:Crossbleed #OpeningTime:3.0
Valve.3 = Name:HotAirValve #Circuit:3 #Type:HotAir
Valve.4 = Name:CockpitHotAirValve #Circuit:4 #ManagedArea:Cockpit
Valve.5 = Name:FrontCabinHotAirValve #Circuit:5 #ManagedArea:FrontCabin
Valve.6 = Name:BackCabinHotAirValve #Circuit:6 #ManagedArea:BackCabin
Valve.7 = Name:RamAirValve
Junction.1 = Name:LeftJunction #InputOnlyLines:APUToLeftJunction #OutputOnlyLines:LeftJunctionToEnginesHotAirJunction, LeftJunctionToLeftPack
Junction.2 = Name:RightJunction #OutputOnlyLines:RightJunctionToEnginesHotAirJunction, RightJunctionToRightPack
Junction.3 = Name:EnginesHotAirJunction #InputOnlyLines:RightJunctionToEnginesHotAirJunction, LeftJunctionToEnginesHotAirJunction #OutputOnlyLines:EnginesHotAirJunctionToAreasHotAirJunction
Junction.4 = Name:AreasHotAirJunction #InputOnlyLines:EnginesHotAirJunctionToAreasHotAirJunction #OutputOnlyLines:AreasHotAirJunctionToCockpitJunction, AreasHotAirJunctionToFrontCabinJunction, AreasHotAirJunctionToBackCabinJunction
Junction.5 = Name:CockpitJunction #InputOnlyLines:MixerUnitToCockpitJunction, AreasHotAirJunctionToCockpitJunction #OutputOnlyLines:CockpitJunctionToCockpit
Junction.6 = Name:FrontCabinJunction #InputOnlyLines:MixerUnitToFrontCabinJunction, AreasHotAirJunctionToFrontCabinJunction #OutputOnlyLines:FrontCabinJunctionToFrontCabin
Junction.7 = Name:BackCabinJunction #InputOnlyLines:MixerUnitToBackCabinJunction, AreasHotAirJunctionToBackCabinJunction #OutputOnlyLines:BackCabinJunctionToBackCabin
Junction.8 = Name:OutflowJunction #InputOnlyLines:CockpitAreaToOutflowJunction, FrontCabinAreaToOutflowJunction, BackCabinToOutflowJunction #OutputOnlyLines:OutflowJunctionToOutflowValve
Line.1 = Name:APUToLeftJunction #Source:APU #Destination:LeftJunction
Line.2 = Name:LeftEngineToLeftJunction #Source:LeftEngine #Destination:LeftJunction
Line.3 = Name:RightEngineToRightJunction #Source:RightEngine #Destination:RightJunction
Line.4 = Name:LeftJunctionToRightJunction #Source:LeftJunction #Destination:RightJunction #Valves:CrossbleedValve
Line.5 = Name:LeftJunctionToEnginesHotAirJunction #Source:LeftJunction #Destination:EnginesHotAirJunction
Line.6 = Name:LeftJunctionToLeftPack #Source:LeftJunction #Destination:LeftPack
Line.7 = Name:RightJunctionToEnginesHotAirJunction #Source:RightJunction #Destination:EnginesHotAirJunction
Line.8 = Name:RightJunctionToRightPack #Source:RightJunction #Destination:RightPack
Line.9 = Name:EnginesHotAirJunctionToAreasHotAirJunction #Source:EnginesHotAirJunction #Destination:AreasHotAirJunction #Valves:HotAirValve
Line.10 = Name:LeftPackToMixerUnit #Source:LeftPack #Destination:MixerUnit
Line.11 = Name:RightPackToMixerUnit #Source:RightPack #Destination:MixerUnit
Line.12 = Name:MixerUnitToCockpitJunction #Source:MixerUnit #Destination:CockpitJunction
Line.13 = Name:MixerUnitToFrontCabinJunction #Source:MixerUnit #Destination:FrontCabinJunction
Line.14 = Name:MixerUnitToBackCabinJunction #Source:MixerUnit #Destination:BackCabinJunction
Line.15 = Name:AreasHotAirJunctionToCockpitJunction #Source:AreasHotAirJunction #Destination:CockpitJunction #Valves:CockpitHotAirValve
Line.16 = Name:AreasHotAirJunctionToFrontCabinJunction #Source:AreasHotAirJunction #Destination:FrontCabinJunction #Valves:FrontCabinHotAirValve
Line.17 = Name:AreasHotAirJunctionToBackCabinJunction #Source:AreasHotAirJunction #Destination:BackCabinJunction #Valves:BackCabinHotAirValve
Line.18 = Name:CockpitJunctionToCockpit #Source:CockpitJunction #Destination:Cockpit
Line.19 = Name:FrontCabinJunctionToFrontCabin #Source:FrontCabinJunction #Destination:FrontCabin
Line.20 = Name:BackCabinJunctionToBackCabin #Source:BackCabinJunction #Destination:BackCabin
Line.21 = Name:CockpitToMixerUnit #Source:Cockpit #Destination:MixerUnit
Line.22 = Name:FrontCabinToMixerUnit #Source:FrontCabin #Destination:MixerUnit
Line.23 = Name:BackCabinToMixerUnit #Source:BackCabin #Destination:MixerUnit
Line.24 = Name:LeftJunctionToWingsDeice #Source:LeftJunction #Destination:WingsDeice
Line.25 = Name:CockpitAreaToOutflowJunction #Source:Cockpit #Destination:OutflowJunction
Line.26 = Name:FrontCabinAreaToOutflowJunction #Source:FrontCabin #Destination:OutflowJunction
Line.27 = Name:BackCabinToOutflowJunction #Source:BackCabin #Destination:OutflowJunction
Line.28 = Name:OutflowJunctionToOutflowValve #Source:OutflowJunction #Destination:OutflowValve
Line.29 = Name:RamAirToCockpit #Source:RamAir #Destination:Cockpit #Valves:RamAirValve`,
  nopacks: `[PNEUMATIC_SYSTEM_EX1]
Version = Latest
Curve.1 = 0:150, 100:200
RamAir.1 = Name:RamAir #Surface:0.05
Engine.1 = Name:Engine #BleedTemperaturesCurve:1 #OutputFlow:1.0
Valve.1 = Name:HeatingValve #Circuit:1 #ManagedArea:Cabin ; Automatic Valve managing Heating
Valve.2 = Name:ColdAirValve #Circuit:2          ; Manual valve to add cold air
Valve.3 = Name:OutflowValve #Circuit:3 #Type:Outflow
Junction.1 = Name:CabinJunction
Area.1 = Name:Cabin #Volume:15
Line.1 = Name:EngineToJunction #Source:Engine #Destination:CabinJunction #Valves:HeatingValve
Line.2 = Name:RamAirToJunction #Source:RamAir #Destination:CabinJunction #Valves:ColdAirValve
Line.3 = Name:JunctionToCabin #Source:CabinJunction #Destination:Cabin
Line.4 = Name:CabinToOutflow #Source:Cabin #Destination:OutflowValve`
};

/* ===== Start ===== */
document.documentElement.dataset.theme = store.get('theme', 'dark');
$('#palette').innerHTML = PALETTE.map(t => { const l = t === 'outflow' ? 'Outflow valve' : TYPES[t].label; return `<button draggable="true" data-pal="${t}" class="${t}" title="${esc(l)}"><svg viewBox="-22 -22 44 44"><g class="sym">${SYM[t](null)}</g></svg>${l}</button>`; }).join('');
blankTab();
(async () => {
  let list = await idb('get', null, 'tabs'); list = Array.isArray(list) ? list.filter(x => x && x.h && x.h.getFile) : []; if (!list.length) return;
  const b = $('#bLast'), label = () => { b.textContent = list.length === 1 ? 'Reopen ' + list[0].h.name : 'Reopen ' + list.length + ' files'; b.title = list.map(x => x.label || x.h.name).join('\n'); };
  b.hidden = false; label();
  b.onclick = async () => {
    while (list.length) {
      const { h, label: l } = list[0]; let p;
      try { p = await h.queryPermission({ mode: 'readwrite' }); if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' }); } catch (x) { break; }
      list.shift(); if (p === 'granted') { try { await openHandle(h, l); } catch (x) { toast(h.name + ': ' + x.message, true); } }
    }
    if (list.length) { label(); b.hidden = false; toast('Click again to reopen the rest.'); } else b.hidden = true;
  };
})();
