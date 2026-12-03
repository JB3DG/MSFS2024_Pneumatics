'use strict';
/* ===== Schema: MSFS 2024 SDK, Modular Pneumatic System ([PNEUMATIC_SYSTEM_EX1]) ===== */
const OUTLET_TYPES = ['WingDeice', 'WindshieldDeice', 'VacuumSystem', 'Starter', 'Brakes'];
const VALVE_TYPES = ['Crossbleed', 'HotAir', 'Outflow'];
const VERSIONS = ['1', '2', '3', 'Latest'];
const F = (k, t, d, o) => Object.assign({ k, t, d }, o || {});
const G = (title, f, o) => Object.assign({ title, f }, o || {});
const NAME = F('Name', 'name', 'The reference lines, junctions, SimVars and the FLT file use. Letters, digits and underscores only.', { req: 1 });
const VOL = F('Volume', 'num', 'Larger volumes take longer to build pressure.', { u: 'm³', def: '1' });
const CURVE = F('BleedTemperaturesCurve', 'curve', 'Index of a Curve.N giving bleed temperature (°C) against RPM (%).', { req: 1 });
const WEAR = F('WearAndTearCollision', 'str', 'Damage profile names from [COLLISION_DAMAGE], comma separated.');
const vt = v => e => low(get(e, 'Type')) === low(v);
const TYPES = {
  apu: { label: 'APU', key: 'APU', node: 1, src: 1, outs: 1, groups: [G('', [NAME, CURVE, F('OutputFlow', 'num', 'Bleed flow at full RPM. Only APU.1 is simulated.', { u: 'm³/s', req: 1 }), VOL])] },
  engine: { label: 'Engine', key: 'Engine', node: 1, src: 1, outs: 1, groups: [G('', [NAME, F('Index', 'num', 'Engine number, from 1, left to right.', { req: 1 }), CURVE, F('OutputFlow', 'num', 'Bleed flow at full RPM.', { u: 'm³/s', req: 1 }), VOL])] },
  ramair: { label: 'Ram air', key: 'RamAir', node: 1, src: 1, outs: 1, groups: [G('', [NAME, F('Surface', 'num', 'Intake area. Flow follows airspeed and ambient pressure.', { u: 'm²', def: '0.05' }), VOL])] },
  externalunit: { label: 'Ground air', key: 'ExternalUnit', node: 1, src: 1, outs: 1, groups: [G('', [NAME, F('OutputPressure', 'num', 'Pressure the cart delivers.', { u: 'psi', def: '42' }), F('OutputFlow', 'num', '', { u: 'm³/s', def: '3.0' }),
    F('OutputTemperature', 'num', '', { u: '°C', def: '200' }), F('InteractivePointName', 'str', 'Interactive point of type Air Start Unit (5) where the cart plugs in.', { req: 1 })])] },
  curve: { label: 'Curve', key: 'Curve', lib: 1, groups: [G('', [F('Points', 'points', 'RPM %:temperature °C pairs, comma separated, e.g. 0:200, 100:250.', { req: 1 })])] },
  compressor: { label: 'Compressor', key: 'Compressor', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, F('CompressionRatio', 'num', 'Output pressure = ratio × input pressure. Below 1 expands. Must be above 0.', { req: 1 }),
    F('MaxFlow', 'num', '', { u: 'm³/s', def: '3' })])] },
  pack: { label: 'Pack', key: 'Pack', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, F('Circuit', 'str', 'A CIRCUIT_PNEUMATICS_PACK circuit in [ELECTRICAL]. One circuit per pack.', { req: 1 }),
    F('TypicalFlow', 'num', 'Nominal input flow, usually the bleed flow of its engine.', { u: 'm³/s', req: 1 }), VOL]),
    G('Temperature', [F('MinTemperatureOutput', 'num', '', { u: '°C', def: '8' }), F('MaxTemperatureOutput', 'num', '', { u: '°C', def: '50' }),
      F('DefaultTemperatureOutput', 'num', 'Set it on every pack or on none.', { u: '°C' })]),
    G('Flow selector', [F('PackFlowLow', 'num', '', { u: '×', def: '0.8' }), F('PackFlowNorm', 'num', '', { u: '×', def: '1.0' }), F('PackFlowHigh', 'num', '', { u: '×', def: '1.2' }),
      F('ManagedAreas', 'reflist', 'Areas this pack serves. Empty serves every area.', { to: ['area'] })])] },
  mixerunit: { label: 'Mixer unit', key: 'MixerUnit', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, VOL])] },
  area: { label: 'Area', key: 'Area', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, F('Volume', 'num', 'Approximate volume of the zone.', { u: 'm³', req: 1 }),
    F('AmbientBleedStaticFlow', 'num', 'Constant leak to outside, independent of airspeed.', { u: 'm³/s' }),
    F('Bleed', 'bleed', 'Air leaking to neighbouring areas, by Area index. Two-way: define each pair once.'),
    F('OpeningNames', 'str', 'Interactive point names (doors, windows), comma separated. Preferred over indices.'),
    F('OpeningIndices', 'str', 'Interactive point indices. Do not combine with OpeningNames.', { when: e => !get(e, 'OpeningNames') }),
    F('PID', 'str', 'P, I, D for the temperature control. Used only when the system has packs.', { def: '0.005, 0.05, 0.1' })])] },
  outlet: { label: 'Outlet', key: 'Outlet', node: 1, ins: 1, groups: [G('', [NAME, F('Type', 'enum', 'What the air feeds. The SDK marks Brakes as work in progress.', { opts: OUTLET_TYPES }),
    F('Index', 'num', 'Engine number the starter turns.', { when: vt('Starter'), req: 1 }),
    F('ConsumptionVolume', 'num', '', { u: 'm³', def: '1' }), F('ConsumptionPressure', 'num', '', { u: 'psi', def: '14.5' }), F('ConsumptionTemperature', 'num', '', { u: '°C', def: '15' }), VOL])] },
  valve: { label: 'Valve', key: 'Valve', lib: 1, groups: [G('', [NAME, F('Type', 'enum', 'Crossbleed, HotAir and Outflow may each appear once per aircraft. Outflow dumps cabin air overboard and is drawn as a component.', { opts: VALVE_TYPES, def: 'Generic' }),
    F('Circuit', 'str', 'A CIRCUIT_PNEUMATICS_VALVE circuit in [ELECTRICAL]. One circuit per valve.'),
    F('ManagedArea', 'ref', 'Area whose temperature this valve trims. Put it on the line into the junction that also gets mixer air.', { to: ['area'], when: e => !isOutflow(e) }),
    F('OpeningTime', 'num', '', { u: 's', def: '0.5' }),
    F('Rate', 'num', 'Cabin climb rate the outflow valve aims for. Version 2 and later.', { u: 'ft/s', def: '500', when: e => isOutflow(e) }),
    F('PID', 'str', 'P, I, D for the managed area.', { def: '0.10008, 0.008, 0.01', when: e => !!get(e, 'ManagedArea') })])] },
  fan: { label: 'Fan', key: 'Fan', lib: 1, groups: [G('', [NAME, F('Circuit', 'str', 'A CIRCUIT_PNEUMATICS_FAN circuit in [ELECTRICAL].', { req: 1 }),
    F('SpeedUpTime', 'num', '', { u: 's', def: '2' }), F('StaticPressure', 'num', 'Pressure rise at zero flow.', { u: 'kPa', def: '3' }),
    F('MaxFlow', 'num', 'Flow at which the fan stops adding pressure.', { u: 'm³/s', def: '3' })])] },
  junction: { label: 'Junction', key: 'Junction', node: 1, ins: 1, outs: 1, groups: [G('', [NAME,
    F('InputOnlyLines', 'reflist', 'Lines that only bring air into the junction.', { to: ['line'] }), F('OutputOnlyLines', 'reflist', 'Lines that only take air out of the junction.', { to: ['line'] }), VOL])] },
  line: { label: 'Line', key: 'Line', groups: [G('', [NAME, F('Source', 'end', 'Component the line leaves.', { req: 1, dir: 'src' }), F('Destination', 'end', 'Component the line enters.', { req: 1, dir: 'dst' }),
    F('Valves', 'reflist', 'Valves on this line, in flow order.', { to: ['valve'] }), F('Fan', 'ref', 'One fan on this line.', { to: ['fan'] }),
    F('MaxFlow', 'num', 'Empty is unlimited.', { u: 'm³/s' }), VOL, WEAR])] }
};
const SETTINGS = [
  F('Version', 'enum', '1 is stable. 2: the outflow valve follows Rate. 3: a more accurate pack model, retune the PIDs. Latest may change without notice.', { opts: VERSIONS, req: 1 }),
  F('AreasMinTemperature', 'num', 'Lowest temperature the area selectors reach.', { u: '°C' }),
  F('AreasMaxTemperature', 'num', 'Highest temperature the area selectors reach.', { u: '°C' }),
  F('MaxDifferencialPressure', 'num', 'Maximum cabin-to-ambient difference. The SDK spells it this way.', { u: 'psi', def: '8.6' }),
  F('AreasMaxTemperatureInput', 'num', 'Hottest air allowed into an area.', { u: '°C', def: '70' })];
const ORDER = Object.keys(TYPES);
const LIBS = ['valve', 'fan', 'curve'];
const NODET = ORDER.filter(t => TYPES[t].node);
const PALETTE = ['engine', 'apu', 'ramair', 'externalunit', 'compressor', 'pack', 'mixerunit', 'area', 'outlet', 'outflow', 'junction'];
const fieldsOf = t => TYPES[t].groups.flatMap(g => g.f);
const low = s => (s == null ? '' : String(s)).trim().toLowerCase();
const isOutflow = e => !!e && e.type === 'valve' && low(get(e, 'Type')) === 'outflow';
const isNode = e => !!e && (!!TYPES[e.type].node || isOutflow(e));
const symOf = e => isOutflow(e) ? 'outflow' : e.type;
const hasIn = e => isOutflow(e) || !!TYPES[e.type].ins;
const hasOut = e => !!TYPES[e.type].outs;
const label = e => isOutflow(e) ? 'Outflow valve' : TYPES[e.type].label;

/* ===== Document: every source line is kept; untouched lines are written back verbatim ===== */
let S = null, C = null;
const touch = () => { C = null; };
function blank() { return { lines: [], eol: '\r\n', enc: 'utf-8', bom: false, name: 'systems.cfg', pos: {}, next: 1, orig: [] }; }
function decodeBytes(u8) {
  const bom = u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF;
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? u8.subarray(3) : u8), enc: 'utf-8', bom }; }
  catch (_) { let s = ''; for (const c of u8) s += String.fromCharCode(c); return { text: s, enc: 'latin1', bom: false }; }
}
function encodeText(text) {
  if (S.enc === 'latin1') return Uint8Array.from(text.split(''), c => { const n = c.charCodeAt(0); return n < 256 ? n : 63; });
  const b = new TextEncoder().encode(text); if (!S.bom) return b;
  const o = new Uint8Array(b.length + 3); o.set([0xEF, 0xBB, 0xBF]); o.set(b, 3); return o;
}
function cutComment(s) {
  let i = s.length; for (const m of [';', '//', '/*']) { const j = s.indexOf(m); if (j >= 0 && j < i) i = j; }
  return [s.slice(0, i), s.slice(i)];
}
function parseSeg(raw) {
  let q = /^(\s*)([^:\s]+)(\s*:\s*)([\s\S]*?)(\s*)$/.exec(raw);
  if (q) return { lead: q[1], key: q[2], sep: q[3], value: q[4], trail: q[5] };
  q = /^(\s*)([A-Za-z_]\w*)(\s*)$/.exec(raw);
  return q ? { lead: q[1], key: q[2], sep: '', value: '', trail: q[3], flag: true } : { raw };
}
function parseEntry(text) {
  const m = /^(\s*)([A-Za-z]+)\.(\d+)(\s*=)([\s\S]*)$/.exec(text); if (!m) return null;
  const type = m[2].toLowerCase(); if (!ORDER.includes(type)) return null;
  const [body, comment] = cutComment(m[5]);
  const segs = type === 'curve' ? [{ raw: body }] : body.split('#').map(parseSeg); // a curve is a point list, not a hash map
  return { k: 'e', type, typeRaw: m[2], index: +m[3], head: m[1], eq: m[4], segs, comment, raw: text, dirty: false };
}
const segText = s => s.raw != null ? s.raw : s.lead + s.key + s.sep + s.value + s.trail;
function lineText(l) {
  if (l.k !== 'e' || !l.dirty) return l.raw;
  return l.head + l.typeRaw + '.' + l.index + l.eq + l.segs.map(segText).join('#') + l.comment;
}
function parseDoc(text) {
  const d = blank(), parts = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) || [];
  if (parts[parts.length - 1] === '') parts.pop();
  let inE = false, block = false, crlf = 0, lf = 0;
  for (const p of parts) {
    const eol = /(\r\n|\n|\r)$/.exec(p), t = eol ? p.slice(0, eol.index) : p;
    if (eol) eol[0] === '\r\n' ? crlf++ : lf++;
    let l = null;
    if (block) { if (t.includes('*/')) block = false; }
    else {
      const sec = /^\s*\[([^\]]+)\]/.exec(t);
      if (sec) inE = low(sec[1]) === 'pneumatic_system_ex1';
      else if (inE) l = parseEntry(t);
      const cm = cutComment(t)[1]; if (cm.startsWith('/*') && !cm.includes('*/')) block = true;
    }
    l = l || { k: 'r', raw: t }; l.id = d.next++; l.eol = eol ? eol[0] : ''; l.el = inE; d.lines.push(l);
  }
  d.eol = crlf || !lf ? '\r\n' : '\n';
  d.orig = d.lines.map(l => ({ id: l.id, text: l.raw }));
  return d;
}
const docText = () => S.lines.map(l => lineText(l) + l.eol).join('');
const seg = (e, key) => e.segs.find(s => s.raw == null && low(s.key) === low(key));
const get = (e, key) => {
  if (e.type === 'curve') return low(key) === 'points' ? e.segs[0].raw.trim() : undefined;
  const s = seg(e, key); return s ? (s.flag ? 'true' : s.value.trim()) : undefined;
};
const nm = e => e.type === 'curve' ? 'Curve.' + e.index : get(e, 'Name') || (TYPES[e.type].key + '.' + e.index);
const numv = v => { if (v == null || v === '') return undefined; return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?f?$/i.test(v.trim()) ? parseFloat(v) : NaN; };
const num = (e, k, d) => { const n = numv(get(e, k)); return n === undefined || Number.isNaN(n) ? d : n; };
const boolv = (v, d) => v == null || v === '' ? d : /^(1|true|yes)$/i.test(v.trim());
function cache() {
  if (C) return C;
  C = { all: [], type: {}, id: new Map(), name: new Map(), ends: new Map(), adj: new Map(), feat: new Map() };
  for (const t of ORDER) C.type[t] = [];
  for (const l of S.lines) if (l.k === 'e') {
    C.all.push(l); C.type[l.type].push(l); C.id.set(l.id, l);
    const n = l.type === 'curve' ? '' : low(get(l, 'Name')); if (n) { if (!C.name.has(n)) C.name.set(n, []); C.name.get(n).push(l); }
  }
  for (const l of C.type.line) {
    const end = k => { const ref = get(l, k) || ''; return { ref, n: resolveEnd(ref) }; };
    const x = { src: end('Source'), dst: end('Destination'), valves: listv(get(l, 'Valves')).map(r => resolve(r, ['valve'])).filter(Boolean), fan: resolve(get(l, 'Fan'), ['fan']) };
    C.ends.set(l.id, x);
    for (const n of new Set([x.src.n, x.dst.n].filter(Boolean))) { if (!C.adj.has(n.id)) C.adj.set(n.id, []); C.adj.get(n.id).push(l); }
    for (const f of [...x.valves, x.fan].filter(Boolean)) { if (!C.feat.has(f.id)) C.feat.set(f.id, []); if (!C.feat.get(f.id).includes(l)) C.feat.get(f.id).push(l); }
  }
  return C;
}
const entries = t => t ? cache().type[t] : cache().all;
const byId = id => cache().id.get(id);
const nodeList = () => [...NODET.flatMap(t => entries(t)), ...entries('valve').filter(isOutflow)];
const libList = t => t === 'valve' ? entries('valve').filter(v => !isOutflow(v)) : entries(t);

function set(e, key, val) {
  val = val == null ? '' : String(val).replace(/[#;\r\n]|\/\/|\/\*/g, '').trim(); // these would break the hash map
  if (e.type === 'curve') { // the whole body is the point list
    if (low(key) !== 'points' || val === get(e, 'Points')) return;
    e.segs = [{ raw: ' ' + val + (e.comment ? ' ' : '') }]; e.dirty = true; touch(); return;
  }
  const s = seg(e, key);
  if (s ? s.value === val && !s.flag : val === '') return;
  e.dirty = true; touch();
  const last = e.segs[e.segs.length - 1];
  if (s && val === '') {
    const i = e.segs.indexOf(s); e.segs.splice(i, 1);
    if (!e.segs.length) e.segs.push({ raw: ' ' });
    else if (i === 0 && e.segs[0].raw == null) e.segs[0].lead = s.lead;
    else if (i === e.segs.length) { const q = e.segs[i - 1]; if (q.raw == null) q.trail = s.trail; }
    return;
  }
  if (s) {
    if (s.flag) { s.flag = false; s.sep = ':'; }
    if (s.trail.length > 1 && !s.trail.includes('\t')) s.trail = ' '.repeat(Math.max(1, s.trail.length + s.value.length - val.length)); // keep columns lined up
    if (s === last && !e.comment) s.trail = '';
    s.value = val; return;
  }
  const n = { lead: '', key, sep: ':', value: val, trail: e.comment ? ' ' : '' };
  if (last.raw != null && !last.raw.trim()) { e.segs.pop(); if (!e.segs.length) n.lead = ' '; }
  else if (last.raw == null) { if (e.comment && last.trail) n.trail = last.trail; last.trail = ' '; }
  e.segs.push(n);
}
function setIndex(e, i) { if (i > 0 && i !== e.index) { e.index = i; e.dirty = true; touch(); } }
function setComment(e, t) {
  t = t.replace(/[\r\n]/g, ' ').trim(); const c = t ? (/^(;|\/\/|\/\*)/.test(t) ? t : '; ' + t) : '';
  if (c === e.comment.trim()) return; e.dirty = true;
  const s = e.segs[e.segs.length - 1]; if (c && s.raw != null && !/\s$/.test(s.raw)) s.raw += ' '; else if (c && s.raw == null && !s.trail) s.trail = ' '; e.comment = c; touch();
}
function freeIndex(t) { const u = new Set(entries(t).map(e => e.index)); let i = 1; while (u.has(i)) i++; return i; }
const hasSection = () => S.lines.some(l => l.el);
const rawLine = text => ({ k: 'r', raw: text, id: S.next++, eol: S.eol, el: true });
function insertAt(i, l) {
  if (i > 0 && !S.lines[i - 1].eol) { S.lines[i - 1].eol = S.eol; l.eol = ''; }
  S.lines.splice(i, 0, l); touch();
}
function ensureSection() {
  if (hasSection()) return;
  if (S.lines.length && S.lines[S.lines.length - 1].raw.trim()) { const l = rawLine(''); l.el = false; insertAt(S.lines.length, l); }
  ['[PNEUMATIC_SYSTEM_EX1]', 'Version = 1'].forEach(t => insertAt(S.lines.length, rawLine(t)));
}
function addEntry(type, props) {
  ensureSection();
  const body = type === 'curve' ? props.Points : Object.entries(props).filter(p => p[1] !== '' && p[1] != null && p[1] !== false).map(p => p[1] === true ? p[0] : p[0] + ':' + p[1]).join(' #');
  const l = parseEntry(TYPES[type].key + '.' + freeIndex(type) + ' = ' + body);
  l.id = S.next++; l.eol = S.eol; l.el = true;
  let at = -1;
  for (let o = ORDER.indexOf(type); o >= 0 && at < 0; o--) S.lines.forEach((x, i) => { if (x.k === 'e' && x.type === ORDER[o]) at = i; });
  if (at < 0) {
    const first = S.lines.findIndex(x => x.k === 'e');
    if (first >= 0) at = first - 1; else S.lines.forEach((x, i) => { if (x.el && x.raw.trim()) at = i; });
  }
  insertAt(at + 1, l); return l;
}
/* ----- section settings: plain "Key = value" lines ----- */
const settingRe = k => new RegExp('^\\s*' + k + '\\s*=\\s*(.*?)\\s*$', 'i');
const settingLine = k => S.lines.find(l => l.el && l.k === 'r' && settingRe(k).test(cutComment(l.raw)[0]));
function setting(k) { const l = settingLine(k); return l ? settingRe(k).exec(cutComment(l.raw)[0])[1] : undefined; }
function setSetting(k, v) {
  v = String(v == null ? '' : v).replace(/[#;\r\n=]|\/\//g, '').trim(); ensureSection();
  const l = settingLine(k);
  if (l) {
    if (!v) { const i = S.lines.indexOf(l); if (i === S.lines.length - 1 && !l.eol && i > 0) S.lines[i - 1].eol = ''; S.lines.splice(i, 1); touch(); return; }
    const [body, cm] = cutComment(l.raw); l.raw = body.replace(/(=\s*).*?(\s*)$/, '$1' + v + '$2') + cm; touch(); return;
  }
  if (!v) return;
  let at = S.lines.findIndex(x => x.el), first = S.lines.findIndex(x => x.k === 'e'); if (first < 0) first = S.lines.length;
  for (let i = at + 1; i < first; i++) { const x = S.lines[i]; if (x.el && x.k === 'r' && /^\s*\w+\s*=/.test(cutComment(x.raw)[0])) at = i; }
  insertAt(at + 1, rawLine(k + ' = ' + v));
}
const version = () => setting('Version');
const setVersion = v => setSetting('Version', v);

/* ----- references ----- */
function resolve(ref, types) {
  ref = (ref || '').trim(); if (!ref) return null;
  const ok = e => !types || types.includes(e.type), hits = (cache().name.get(low(ref)) || []).filter(ok);
  if (hits.length) return hits.find(e => get(e, 'Name') === ref) || hits[0];
  const m = /^([a-z]+)\.(\d+)$/i.exec(ref), pick = f => cache().all.find(e => ok(e) && f(e)) || null;
  if (m) return pick(e => e.type === m[1].toLowerCase() && e.index === +m[2]);
  return null;
}
const resolveEnd = ref => resolve(ref, [...NODET, 'valve']);
const curveAt = v => { const i = numv(v); return i > 0 ? entries('curve').find(c => c.index === i) || null : null; };
const areaAt = v => { const i = numv(v); return i > 0 ? entries('area').find(a => a.index === i) || null : null; };
/* What a component may be at each end of a line. Returns '' when fine, else the reason. */
function endProblem(n, dir) {
  if (n.type === 'valve' && !isOutflow(n)) return nm(n) + ' is a valve; list it under Valves instead';
  if (dir === 'src' && !hasOut(n)) return label(n).toLowerCase() + ' has no outlet, so it cannot be a Source';
  if (dir === 'dst' && !hasIn(n)) return label(n).toLowerCase() + ' has no inlet, so it cannot be a Destination';
  return '';
}
const endOptions = dir => nodeList().filter(n => !endProblem(n, dir)).map(nm);
const listv = v => (v || '').split(',').map(s => s.trim()).filter(Boolean);
/* Area.Bleed is "areaIndex, flow : areaIndex, flow" */
const bleedv = v => (v || '').split(':').map(r => listv(r)).filter(r => r.length).map(r => ({ a: r[0] || '', f: r[1] || '' }));
const bleedText = rows => rows.map(r => r.a + ', ' + r.f).join(':');
const curvePts = e => listv(get(e, 'Points')).map(p => p.split(':').map(x => x.trim()));
/* Rewrite every by-name reference to target. fn(ref) returns the new name, or null to drop it. */
function mapRefs(target, fn) {
  const plan = [];
  for (const e of entries()) for (const f of fieldsOf(e.type)) {
    const v = get(e, f.k); if (v == null) continue;
    if (f.t === 'end' && resolveEnd(v) === target) plan.push(() => set(e, f.k, fn(v) || ''));
    if (!f.to || !f.to.includes(target.type)) continue;
    if (f.t === 'ref' && resolve(v, f.to) === target) plan.push(() => set(e, f.k, fn(v) || ''));
    if (f.t === 'reflist') { const a = listv(v); if (a.some(x => resolve(x, f.to) === target)) { const out = a.map(x => resolve(x, f.to) === target ? fn(x) : x).filter(Boolean).join(', '); plan.push(() => set(e, f.k, out)); } }
  }
  plan.forEach(p => p()); return plan.length;
}
/* Curves and areas are also referenced by index (BleedTemperaturesCurve, Area.Bleed). to = new index, or null to drop. */
function mapIdx(target, to) {
  const plan = [];
  if (target.type === 'curve') for (const e of [...entries('engine'), ...entries('apu')]) if (curveAt(get(e, 'BleedTemperaturesCurve')) === target) plan.push(() => set(e, 'BleedTemperaturesCurve', to == null ? '' : to));
  if (target.type === 'area') for (const e of entries('area')) {
    const rows = bleedv(get(e, 'Bleed')); if (!rows.some(r => areaAt(r.a) === target)) continue;
    const out = rows.map(r => areaAt(r.a) === target ? (to == null ? null : { a: String(to), f: r.f }) : r).filter(Boolean); plan.push(() => set(e, 'Bleed', bleedText(out)));
  }
  plan.forEach(p => p()); return plan.length;
}
function users(target) {
  const out = [];
  for (const e of entries()) for (const f of fieldsOf(e.type)) {
    const v = get(e, f.k); if (v == null) continue;
    if (f.t === 'curve' && target.type === 'curve' && curveAt(v) === target) out.push(e);
    if (f.t === 'bleed' && target.type === 'area' && bleedv(v).some(r => areaAt(r.a) === target)) out.push(e);
    if (!f.to || !f.to.includes(target.type)) continue;
    if ((f.t === 'reflist' ? listv(v) : [v]).some(r => resolve(r, f.to) === target)) out.push(e);
  }
  return [...new Set(out)];
}
function rename(e, to) {
  to = to.trim().replace(/\W/g, '_'); if (!to) return 'A name is required.'; if (to === get(e, 'Name')) return '';
  if (entries().some(x => x !== e && low(get(x, 'Name')) === low(to))) return '"' + to + '" is already in use.';
  mapRefs(e, () => to); set(e, 'Name', to); return '';
}
function uniqueName(base) {
  base = base.replace(/\W/g, '_'); const u = cache().name; if (!u.has(low(base))) return base;
  const b = base.replace(/_?\d+$/, ''); let i = 1; while (u.has(low(b + '_' + i))) i++; return b + '_' + i;
}
const lineEnds = l => { cache(); return C.ends.get(l.id); };
const linesOf = node => { cache(); return C.adj.get(node.id) || []; };
const featLines = f => { cache(); return C.feat.get(f.id) || []; };
/* A junction can restrict a line to one direction: 'in' (only into the junction), 'out' (only out of it), '' (both). */
function jmode(j, l) {
  if (!j || j.type !== 'junction') return '';
  const n = low(nm(l)); if (listv(get(j, 'InputOnlyLines')).some(x => low(x) === n)) return 'in';
  return listv(get(j, 'OutputOnlyLines')).some(x => low(x) === n) ? 'out' : '';
}
function setJmode(j, l, mode) {
  const n = nm(l), drop = k => listv(get(j, k)).filter(x => low(x) !== low(n));
  set(j, 'InputOnlyLines', [...drop('InputOnlyLines'), ...(mode === 'in' ? [n] : [])].join(', '));
  set(j, 'OutputOnlyLines', [...drop('OutputOnlyLines'), ...(mode === 'out' ? [n] : [])].join(', '));
}
function removeEntry(e) {
  if (!S.lines.includes(e)) return;
  const L = isNode(e) ? linesOf(e).slice() : [];
  mapRefs(e, () => null); if (e.type === 'curve' || e.type === 'area') mapIdx(e, null);
  for (const l of L) if (l !== e) removeEntry(l);
  dropLine(e);
}
function dropLine(e) { const i = S.lines.indexOf(e); if (i < 0) return; if (i === S.lines.length - 1 && !e.eol && i > 0) S.lines[i - 1].eol = ''; S.lines.splice(i, 1); delete S.pos[e.id]; touch(); }

/* ===== Streams: what kind of air a line carries, for the colours ===== */
const PRI = { bleed: 4, cond: 3, ram: 2, ret: 1 }, BASE = { engine: 'bleed', apu: 'bleed', externalunit: 'bleed', ramair: 'ram', pack: 'cond', mixerunit: 'cond', area: 'ret' };
function streams() {
  const cls = new Map(); for (const n of nodeList()) if (BASE[n.type]) cls.set(n.id, BASE[n.type]);
  const L = entries('line').map(lineEnds);
  for (let it = 0, ch = true; ch && it < 20; it++) {
    ch = false;
    for (const x of L) { if (!x.src.n || !x.dst.n) continue; const k = cls.get(x.src.n.id); if (!k || BASE[x.dst.n.type]) continue; const c = cls.get(x.dst.n.id); if (!c || PRI[k] > PRI[c]) { cls.set(x.dst.n.id, k); ch = true; } }
  }
  return cls;
}

/* ===== Trace: where air can reach with the sources and valves as switched ===== */
let simSw = new Map(); // "type:name" → true/false, set by hand: source running, valve open, fan running
const key = e => e.type + ':' + low(nm(e));
const isOn = e => simSw.has(key(e)) ? simSw.get(key(e)) : e.type !== 'externalunit';
function trace() {
  const air = new Set(), live = new Map(), open = new Map(entries('valve').map(v => [v.id, isOn(v)])), run = new Map([...entries('fan'), ...nodeList().filter(n => TYPES[n.type].src)].map(f => [f.id, isOn(f)]));
  for (const n of nodeList()) if (TYPES[n.type].src && run.get(n.id)) air.add(n.id);
  const L = entries('line').map(l => Object.assign({ l }, lineEnds(l)));
  for (let it = 0, ch = true; ch && it < 200; it++) {
    ch = false;
    for (const x of L) {
      const a = x.src.n, b = x.dst.n; if (!a || !b || !x.valves.every(v => open.get(v.id))) continue;
      const ma = jmode(a, x.l), mb = jmode(b, x.l);
      const fwd = air.has(a.id) && hasOut(a) && ma !== 'in' && mb !== 'out' && !TYPES[b.type].src;
      const back = air.has(b.id) && a.type === 'junction' && b.type === 'junction' && ma !== 'out' && mb !== 'in';
      if (fwd || back) { if (!live.get(x.l.id)) { live.set(x.l.id, fwd ? 1 : -1); ch = true; } const t = fwd ? b : a; if (!air.has(t.id)) { air.add(t.id); ch = true; } }
    }
  }
  return { air, live, open, run };
}
function nodeState(T, n) { return T.air.has(n.id) ? 'live' : 'dead'; }

/* ===== Checks ===== */
const CIRC = { pack: 'CIRCUIT_PNEUMATICS_PACK', valve: 'CIRCUIT_PNEUMATICS_VALVE', fan: 'CIRCUIT_PNEUMATICS_FAN' };
function check() {
  const out = [], add = (sev, e, rule, msg) => out.push({ sev, id: e ? e.id : 0, rule, msg: (e ? nm(e) + ': ' : '') + msg });
  if (!S || !hasSection()) return out;
  const ver = version(), es = entries(), idx = {}, by = t => entries(t);
  if (ver === undefined) add('error', null, 'Version', 'Version is missing. Use Version = 1.');
  else if (!VERSIONS.some(v => low(v) === low(ver))) add('warn', null, 'Version', 'Version = ' + ver + '. The SDK documents 1, 2, 3 and Latest.');
  else if (low(ver) === 'latest') add('info', null, 'Version', 'Version = Latest follows future changes to the pneumatic model and may break the system.');
  if (by('area').length) for (const k of ['AreasMinTemperature', 'AreasMaxTemperature']) if (setting(k) === undefined) add('warn', null, 'Settings', k + ' is not set. The SDK lists it as required.');
  for (const f of SETTINGS) { const v = setting(f.k); if (v !== undefined && f.t === 'num' && Number.isNaN(numv(v))) add('error', null, 'Not a number', f.k + ' = "' + v + '"'); }
  for (const l of S.lines) if (l.el && l.k === 'r') { const m = /^\s*([A-Za-z_]\w*)\s*=/.exec(cutComment(l.raw)[0]); if (m && !SETTINGS.some(f => low(f.k) === low(m[1]))) add('info', null, 'Unknown setting', '"' + l.raw.trim().slice(0, 50) + '" is not a documented setting or component'); }
  for (const e of es) (idx[e.type + '.' + e.index] = idx[e.type + '.' + e.index] || []).push(e);
  for (const a of cache().name.values()) a.slice(1).forEach(e => add('error', e, 'Duplicate name', TYPES[e.type].key + '.' + e.index + ' shares its name with ' + a.filter(x => x !== e).map(x => TYPES[x.type].key + '.' + x.index).join(', ') + '. Names must be unique across the system.'));
  for (const [k, a] of Object.entries(idx)) a.slice(1).forEach(e => add('error', e, 'Duplicate index', TYPES[e.type].key + k.slice(k.indexOf('.')) + ' is defined ' + a.length + ' times'));
  for (const t of ORDER) {
    const n = new Set(entries(t).map(e => e.index)), max = Math.max(0, ...n), gap = []; for (let i = 1; i < max; i++) if (!n.has(i)) gap.push(i);
    if (gap.length) add('info', null, 'Index gap', TYPES[t].key + ' skips ' + gap.slice(0, 6).join(', ') + (gap.length > 6 ? '…' : '') + '. The SDK does not say whether gaps are safe.');
  }
  for (const e of es) {
    const fs = fieldsOf(e.type), known = new Map(); for (const f of fs) if (!known.has(low(f.k))) known.set(low(f.k), f);
    for (const f of fs) if (f.req && !get(e, f.k) && (!f.when || f.when(e))) add('error', e, 'Missing key', TYPES[e.type].key + '.' + e.index + ' needs ' + f.k);
    if (e.type === 'curve') {
      const p = curvePts(e); if (p.length < 2) add('warn', e, 'Curve', 'fewer than two points');
      if (p.some(q => q.length !== 2 || q.some(v => Number.isNaN(numv(v)) || v === ''))) add('error', e, 'Curve', 'every point must be rpm:temperature, both numbers');
      if (!users(e).length) add('info', e, 'Unused', 'no engine or APU uses this curve');
      continue;
    }
    const n = get(e, 'Name'), seen = new Set(); if (n && /\W/.test(n)) add('error', e, 'Invalid name', 'names cannot contain spaces or special characters');
    for (const s of e.segs) {
      if (s.raw != null) { if (s.raw.trim()) add('warn', e, 'Unparsed text', '"' + s.raw.trim().slice(0, 40) + '" is not a Key:Value pair'); continue; }
      const f = known.get(low(s.key)), v = s.flag ? 'true' : s.value.trim();
      if (seen.has(low(s.key))) add('warn', e, 'Repeated key', s.key + ' appears twice'); seen.add(low(s.key));
      if (!f) { add('info', e, 'Undocumented key', s.key + ' is not documented for ' + TYPES[e.type].key); continue; }
      if (f.k !== s.key) add('info', e, 'Key spelling', s.key + ' is documented as ' + f.k);
      if (s.flag) { add('error', e, 'Empty value', s.key + ' has no value'); continue; }
      if (v === '') { add('warn', e, 'Empty value', s.key + ' has no value'); continue; }
      if (f.t === 'num' && Number.isNaN(numv(v))) add('error', e, 'Not a number', s.key + ' = "' + v + '"');
      if (f.t === 'enum' && !f.opts.includes(v)) { const m = f.opts.find(o => low(o) === low(v)); add(m || (f.def && low(f.def) === low(v)) ? 'info' : 'error', e, m ? 'Value spelling' : 'Unknown value', m ? v + ' is documented as ' + m : f.def && low(f.def) === low(v) ? v + ' is the default; the key can be left out' : s.key + ' = "' + v + '" is not a documented value'); }
      if (f.t === 'ref' && !resolve(v, f.to)) add('error', e, 'Broken reference', f.k + ' points at "' + v + '", which is not a ' + f.to.join('/'));
      if (f.t === 'ref' && listv(v).length > 1) add('error', e, 'One fan', 'a line takes a single Fan');
      if (f.t === 'reflist') for (const r of listv(v)) { const t = resolve(r, f.to); if (!t) { const w = resolve(r); add('error', e, 'Broken reference', f.k + ' lists "' + r + '", ' + (w ? 'which is a ' + TYPES[w.type].label.toLowerCase() : 'which does not exist')); } else if (isOutflow(t)) add('error', e, 'Outflow valve', f.k + ' lists ' + r + ', an outflow valve. Make it the Destination of a line instead.'); }
      if (f.t === 'end') { const t = resolveEnd(v); if (!t) add('error', e, 'Broken line', f.k + ' "' + v + '" matches no component'); else { const why = endProblem(t, f.dir); if (why) add('error', e, 'Wrong end', f.k + ': ' + why); } }
      if (f.t === 'curve' && !curveAt(v)) add('error', e, 'Broken reference', 'BleedTemperaturesCurve ' + v + ' is not a defined Curve.N');
      if (f.t === 'bleed') for (const r of bleedv(v)) { const t = areaAt(r.a); if (!t) add('error', e, 'Bleed', 'Area.' + r.a + ' does not exist'); else if (t === e) add('error', e, 'Bleed', 'an area cannot bleed into itself'); if (Number.isNaN(numv(r.f)) || r.f === '') add('error', e, 'Bleed', 'every bleed row needs a flow number, as "index, flow"'); }
    }
    if (isNode(e) && !linesOf(e).length) add('warn', e, 'Not connected', 'no line reaches it');
    if (e.type === 'line') {
      const x = lineEnds(e);
      if (x.src.n && x.src.n === x.dst.n) add('warn', e, 'Broken line', 'starts and ends on the same component');
      for (const [end, k] of [[x.src, 'InputOnlyLines'], [x.dst, 'OutputOnlyLines']]) if (end.n && end.n.type === 'junction') { const m = jmode(end.n, e); if (m && m === (k === 'InputOnlyLines' ? 'in' : 'out') && x.src.n !== x.dst.n) add('info', e, 'Junction direction', nm(end.n) + ' lists this line as ' + (m === 'in' ? 'input' : 'output') + '-only, against the Source → Destination direction'); }
    }
    if (e.type === 'junction') for (const k of ['InputOnlyLines', 'OutputOnlyLines']) for (const r of listv(get(e, k))) { const l = resolve(r, ['line']); if (l && !linesOf(e).includes(l)) add('error', e, 'Junction lines', k + ' lists ' + r + ', which does not touch this junction'); }
    if ((e.type === 'valve' && !isOutflow(e)) || e.type === 'fan') {
      const L = featLines(e); if (!L.length) add('warn', e, 'Not on a line', 'drop it onto a line, or it does nothing');
      else if (L.length > 1) add('info', e, 'Shared', 'on ' + L.length + ' lines (' + L.map(nm).join(', ') + '). The SDK does not say whether one ' + e.type + ' can serve several lines.');
    }
    if (e.type === 'valve') {
      if (!get(e, 'Circuit')) add(isOutflow(e) ? 'warn' : 'info', e, 'No circuit', 'no Circuit; only key events and code can move it');
      if (isOutflow(e) && get(e, 'Rate') && ver === '1') add('info', e, 'Version', 'Rate is ignored with Version 1');
      if (isOutflow(e) && featLines(e).length) add('error', e, 'Outflow valve', 'an outflow valve is a line end, not a valve on a line');
      const ma = resolve(get(e, 'ManagedArea'), ['area']);
      if (ma && by('mixerunit').length) { const L = featLines(e).map(lineEnds); if (L.length && !L.some(x => x.dst.n && x.dst.n.type === 'junction' && linesOf(x.dst.n).some(o => { const y = lineEnds(o); return y.dst.n === x.dst.n && y.src.n && y.src.n.type === 'mixerunit'; }))) add('warn', e, 'Managed valve', 'a temperature valve should sit on the line into the junction that also gets mixer air'); }
    }
    if (e.type === 'outlet') {
      if (low(get(e, 'Type')) !== 'starter' && get(e, 'Index')) add('info', e, 'Outlet', 'Index is used only by Starter outlets');
      if (low(get(e, 'Type')) === 'brakes') add('info', e, 'Outlet', 'the SDK marks Brakes outlets as work in progress');
    }
    if (e.type === 'area' && get(e, 'OpeningNames') && get(e, 'OpeningIndices')) add('error', e, 'Openings', 'use OpeningNames or OpeningIndices, not both');
    if (e.type === 'compressor' && num(e, 'CompressionRatio', 1) <= 0) add('error', e, 'Compressor', 'CompressionRatio must be above 0');
  }
  for (const [t, k] of [['Crossbleed', 'crossbleed'], ['HotAir', 'hotair'], ['Outflow', 'outflow']]) { const v = by('valve').filter(x => low(get(x, 'Type')) === k); if (v.length > 1) v.forEach(x => add('error', x, 'One per aircraft', 'only one ' + t + ' valve is allowed')); }
  if (by('apu').length > 1) by('apu').forEach(x => { if (x.index !== 1) add('warn', x, 'APU', 'only APU.1 is simulated'); });
  const packs = by('pack'), engs = by('engine');
  if (packs.length && packs.length !== engs.length) add('warn', packs[0], 'Packs', packs.length + ' pack(s) for ' + engs.length + ' engine(s). The sim pairs packs with engines by index.');
  if (packs.length && !by('mixerunit').length) add('warn', packs[0], 'Packs', 'packs are defined but there is no mixer unit');
  const dto = packs.filter(p => get(p, 'DefaultTemperatureOutput')); if (dto.length && dto.length < packs.length) packs.filter(p => !get(p, 'DefaultTemperatureOutput')).forEach(p => add('error', p, 'Packs', 'DefaultTemperatureOutput is set on another pack, so it must be set here too'));
  const ei = new Map(); for (const x of engs) { const i = get(x, 'Index'); if (!i) continue; if (ei.has(i)) add('warn', x, 'Engine index', 'Index ' + i + ' is also used by ' + nm(ei.get(i))); else ei.set(i, x); }
  const areas = by('area'); if (areas.length > 1) for (const a of areas) if (!bleedv(get(a, 'Bleed')).length && !areas.some(b => bleedv(get(b, 'Bleed')).some(r => areaAt(r.a) === a))) add('warn', a, 'Bleed', 'no Bleed to or from a neighbouring area. The SDK lists Bleed as required.');
  const circ = new Map(); for (const e of [...packs, ...by('valve'), ...by('fan')]) { const c = get(e, 'Circuit'); if (!c) continue; const k = low(c); if (!circ.has(k)) circ.set(k, []); circ.get(k).push(e); }
  for (const [k, list] of circ) {
    const kinds = new Set(list.map(e => e.type));
    if (kinds.size > 1) list.forEach(e => add('error', e, 'Circuit', 'circuit ' + k + ' is shared with a ' + [...kinds].filter(t => t !== e.type).map(t => CIRC[t]).join(' / ') + ' consumer. Each needs its own circuit.'));
    else if (list.length > 1 && list[0].type !== 'fan') list.forEach(e => add('error', e, 'Circuit', 'circuit ' + k + ' drives ' + list.length + ' ' + e.type + 's. The SDK wants one circuit per ' + e.type + '.'));
  }
  const rank = { error: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}
function changes() { // ordered diff of the opened file against the current document
  const o = S.orig, cur = new Set(S.lines.map(l => l.id)), om = new Map(o.map(x => [x.id, x.text])), out = []; let i = 0;
  for (const l of S.lines) {
    const t = lineText(l); if (!om.has(l.id)) { out.push(['+', t]); continue; }
    while (i < o.length && o[i].id !== l.id) { if (!cur.has(o[i].id)) out.push(['-', o[i].text]); i++; }
    i++; if (t !== om.get(l.id)) out.push(['-', om.get(l.id)], ['+', t]);
  }
  for (; i < o.length; i++) if (!cur.has(o[i].id)) out.push(['-', o[i].text]);
  return out;
}
