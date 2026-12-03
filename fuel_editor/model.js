'use strict';
/* ===== Schema: MSFS 2024 SDK, Modular Fuel System ([FUEL_SYSTEM] in flight_model.cfg) ===== */
const VERSIONS = ['1', '2', '3', '4', '5', '6', '7', '8', 'Latest'];
const FUEL_TYPES = ['0', '1', '2', '3', '4', '5', '6'];
const FUEL_LABELS = { 0: 'None', 1: 'Octane 100', 2: 'Jet A', 3: 'Octane 80', 4: 'Auto gas', 5: 'Jet B', 6: 'Liquid propane' };
const PUMP_TYPES = ['Electric', 'EngineDriven', 'APUDriven', 'Manual', 'Anemometer'];
const CONDITIONS = ['TankQuantityBelow', 'TankQuantityAbove', 'TankImbalanceAbove', 'TankImbalanceBelow', 'TankAbsImbalanceAbove', 'TankAbsImbalanceBelow',
  'CGAboveLimit', 'CGBelowLimit', 'JunctionOptionChanged', 'Autostart_Enabled', 'Autoshutdown_Enabled', 'Manual'];
/* What each condition needs: t = Target kind ('tank', 'tank2', 'junction'), th = Threshold, ix = Index */
const COND = { tankquantitybelow: { t: 'tank', th: 'gal' }, tankquantityabove: { t: 'tank', th: 'gal' }, tankimbalanceabove: { t: 'tank2', th: 'gal' }, tankimbalancebelow: { t: 'tank2', th: 'gal' },
  tankabsimbalanceabove: { t: 'tank2', th: 'gal' }, tankabsimbalancebelow: { t: 'tank2', th: 'gal' }, cgabovelimit: { th: '%' }, cgbelowlimit: { th: '%' },
  junctionoptionchanged: { t: 'junction', ix: 1 }, autostart_enabled: {}, autoshutdown_enabled: {}, manual: {} };
const EFFECTS = { OpenValve: 'valve', CloseValve: 'valve', StartPump: 'pump', StopPump: 'pump', SetJunction: 'junction', StartTrigger: 'trigger', StopTrigger: 'trigger' };
const BOOLS = ['True', 'False'];
const F = (k, t, d, o) => Object.assign({ k, t, d }, o || {});
const G = (title, f, o) => Object.assign({ title, f }, o || {});
const NAME = F('Name', 'name', 'The reference lines, triggers, SimVars and the FLT file use. Letters, digits and underscores only.', { req: 1 });
const TITLE = F('Title', 'str', 'Text shown in the UI. A localised string looks like "@package-name,TT:MENU.FUEL.LEFT_TANK".');
const WEAR = F('WearAndTearCollision', 'str', 'Damage profile names from [COLLISION_DAMAGE], comma separated.');
const IOL = [F('InputOnlyLines', 'reflist', 'Lines that only bring fuel in. Up to 10.', { to: ['line'] }), F('OutputOnlyLines', 'reflist', 'Lines that only take fuel out. Up to 10.', { to: ['line'] })];
const pt = v => e => low(get(e, 'Type')) === low(v);
const condOf = e => COND[low(get(e, 'Condition'))] || null;
const TYPES = {
  burner: { label: 'Burner', key: 'Burner', node: 1, ins: 1, groups: [G('', [NAME, F('Index', 'num', 'The Burner.N in [BURNER_SYSTEM] this consumes for. Needs fuel_type = 6.', { req: 1 })])] },
  apu: { label: 'APU', key: 'APU', node: 1, ins: 1, groups: [G('', [NAME, TITLE, F('FuelBurnRate', 'num', 'Only APU.1 is simulated.', { u: 'gal/h', req: 1 }), WEAR])] },
  engine: { label: 'Engine', key: 'Engine', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, TITLE, F('Index', 'num', 'Engine number, from 1. Engines need line pressure to run.', { req: 1 }), WEAR])] },
  tank: { label: 'Tank', key: 'Tank', node: 1, src: 1, ins: 1, outs: 1, groups: [G('', [NAME, TITLE,
    F('Capacity', 'num', '', { u: 'gal', req: 1 }), F('UnusableCapacity', 'num', 'Part of Capacity that cannot be used.', { u: 'gal', req: 1 }),
    F('Position', 'vec3', 'From the datum reference point: Z (longitudinal), X (lateral), Y (vertical).', { u: 'ft', req: 1 }),
    F('Priority', 'num', 'Lower values empty first and fill last when the UI or EFB sets the load.'),
    F('PressureCurve', 'curve', 'Curve.N of fill fraction (0–1) : psi. Lets the tank itself pressurise its lines.'),
    F('BlocksPressure', 'enum', 'False lets a pump pull through this tank from the tanks feeding it (a reservoir or collector).', { opts: BOOLS, def: 'True' }),
    F('DropTimer', 'num', 'Seconds to confirm a jettison. Only Tank.1 and Tank.2 can be dropped.', { u: 's' })]),
    G('One-way lines', IOL), G('', [WEAR])] },
  line: { label: 'Line', key: 'Line', groups: [G('', [NAME, TITLE, F('Source', 'end', 'Component the line leaves.', { req: 1, dir: 'src' }), F('Destination', 'end', 'Component the line enters.', { req: 1, dir: 'dst' }),
    F('FuelFlowAt1PSI', 'num', 'Flow per psi of pressure difference.', { u: 'lb/s', def: '0.1' }), F('Volume', 'num', 'Fuel the line holds.', { u: 'gal', def: '0.24' }),
    F('GravityBasedFuelFlow', 'num', 'Makes fuel run Source → Destination without pressure. Only moves fuel between tanks; engines still need pressure.', { u: 'gal/h' }), WEAR])] },
  junction: { label: 'Junction', key: 'Junction', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, TITLE]),
    G('Selector options', [F('Option', 'options', 'Each option opens the lines it lists and closes the rest. FUELSYSTEM_JUNCTION_SET picks one, from 1. No options: every line is open.')]),
    G('One-way lines', IOL), G('', [WEAR])] },
  valve: { label: 'Valve', key: 'Valve', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, TITLE,
    F('DestinationLine', 'myline', 'Fuel may only leave through this line. Empty lets fuel pass both ways.'),
    F('OpeningTime', 'num', '', { u: 's', def: '0.5' }),
    F('Circuit', 'str', 'A CIRCUIT_FUEL_VALVE circuit name (or its index among fuel-valve circuits). One circuit per valve.'), WEAR])] },
  pump: { label: 'Pump', key: 'Pump', node: 1, ins: 1, outs: 1, groups: [G('', [NAME, TITLE,
    F('Type', 'enum', 'What drives the pump.', { opts: PUMP_TYPES, req: 1 }),
    F('Pressure', 'num', 'Pressure at full output.', { u: 'psi', req: 1 }),
    F('DestinationLine', 'myline', 'The line the pump pushes into.', { req: 1 }),
    F('Index', 'str', 'Electric: a CIRCUIT_FUEL_PUMP circuit name (or index). EngineDriven: engine index. Anemometer: anemometer index.', { when: e => !/^(apudriven|manual)$/.test(low(get(e, 'Type'))) }),
    F('PressureCurve', 'curve', 'Curve.N of engine RPM fraction : pressure fraction.', { when: pt('EngineDriven') }),
    F('TankFuelRequired', 'ref', 'The pump stops when this tank is empty.', { to: ['tank'] }),
    F('AutoCondition', 'autocond', 'Enables AUTO: the pump starts when this engine\'s fuel pressure drops below the threshold.'),
    F('PctPressurePerPump', 'num', 'Fraction of full pressure per full stroke of the handle.', { def: '1', when: pt('Manual') }),
    F('PressureDecreaseRate', 'num', 'Fraction of pressure lost per second once the handle stops.', { u: '/s', def: '0.5', when: pt('Manual') }), WEAR])] },
  trigger: { label: 'Trigger', key: 'Trigger', lib: 1, groups: [G('', [F('Name', 'name', 'Optional for triggers, but the only stable way to address one.'), TITLE,
    F('Condition', 'enum', 'What the trigger watches.', { opts: CONDITIONS, req: 1 }),
    F('Target', 'target', 'The tank, two tanks, or junction the condition watches.', { when: e => !!(condOf(e) && condOf(e).t) }),
    F('Threshold', 'num', 'Gallons for tank conditions, percent for CG.', { when: e => !!(condOf(e) && condOf(e).th) }),
    F('Index', 'num', 'Junction option, from 1.', { when: e => !!(condOf(e) && condOf(e).ix) }),
    F('DelayTrue', 'num', 'Time the condition must hold before EffectTrue fires.', { u: 's', def: '0' }), F('DelayFalse', 'num', '', { u: 's', def: '0' })]),
    G('Effects', [F('EffectTrue', 'effects', 'Run when the condition becomes true.'), F('EffectFalse', 'effects', 'Run when the condition becomes false.')])] },
  curve: { label: 'Curve', key: 'Curve', lib: 1, groups: [G('', [F('Points', 'points', 'x:y pairs, comma separated. Tank: fill fraction : psi. Pump: RPM fraction : pressure fraction.', { req: 1 })])] }
};
const SETTINGS = [
  F('Version', 'enum', '6 is the MSFS 2024 release (30 fps fuel step, junction and gravity fixes). 7 fixes a freeze, 8 smooths pump changeovers. Latest may change under a published aircraft.', { opts: VERSIONS, req: 1 }),
  F('fuel_type', 'enum', 'Read here from Version 6. Burners need 6.', { opts: FUEL_TYPES, labels: FUEL_LABELS, req: 1 })];
const ORDER = Object.keys(TYPES);
const LIBS = ['trigger', 'curve'];
const NODET = ORDER.filter(t => TYPES[t].node);
const PALETTE = ['tank', 'pump', 'valve', 'selector', 'junction', 'engine', 'apu', 'burner'];
const CONSUMER = new Set(['engine', 'apu', 'burner']);
const fieldsOf = t => TYPES[t].groups.flatMap(g => g.f);
const low = s => (s == null ? '' : String(s)).trim().toLowerCase();
const isNode = e => !!e && !!TYPES[e.type].node;
const optsRaw = e => e.type === 'junction' ? e.segs.filter(s => s.raw == null && low(s.key) === 'option').map(s => listv(s.value)) : []; // as written, empty ones too
const optsOf = e => optsRaw(e).filter(o => o.length); // what the sim uses: an empty "Option:" (as in the SDK samples) is taken as absent
const isSel = e => !!e && e.type === 'junction' && optsRaw(e).length > 0;
const symOf = e => isSel(e) ? 'selector' : e.type;
const hasIn = e => !!TYPES[e.type].ins;
const hasOut = e => !!TYPES[e.type].outs;
const label = e => isSel(e) ? 'Selector' : TYPES[e.type].label;
const MULTI = new Set(['option']); // keys that may repeat in one entry

/* ===== Document: every source line is kept; untouched lines are written back verbatim ===== */
let S = null, C = null;
const touch = () => { C = null; };
function blank() { return { lines: [], eol: '\r\n', enc: 'utf-8', bom: false, name: 'flight_model.cfg', pos: {}, next: 1, orig: [] }; }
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
      if (sec) inE = low(sec[1]) === 'fuel_system';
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
const unq = v => v.replace(/^"(.*)"$/, '$1');
const get = (e, key) => {
  if (e.type === 'curve') return low(key) === 'points' ? e.segs[0].raw.trim() : undefined;
  if (MULTI.has(low(key))) { const o = optsOf(e).filter(x => x.length); return o.length ? o.map(x => x.join(', ')).join(' | ') : undefined; }
  const s = seg(e, key); return s ? (s.flag ? 'true' : s.value.trim()) : undefined;
};
const nm = e => e.type === 'curve' ? 'Curve.' + e.index : unq(get(e, 'Name') || '') || (TYPES[e.type].key + '.' + e.index);
const numv = v => { if (v == null || v === '') return undefined; return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?f?$/i.test(v.trim()) ? parseFloat(v) : NaN; };
const num = (e, k, d) => { const n = numv(get(e, k)); return n === undefined || Number.isNaN(n) ? d : n; };
const boolv = (v, d) => v == null || v === '' ? d : /^(1|true|yes)$/i.test(v.trim());
function cache() {
  if (C) return C;
  C = { all: [], type: {}, id: new Map(), name: new Map(), ends: new Map(), adj: new Map() };
  for (const t of ORDER) C.type[t] = [];
  for (const l of S.lines) if (l.k === 'e') {
    C.all.push(l); C.type[l.type].push(l); C.id.set(l.id, l);
    const n = l.type === 'curve' ? '' : low(unq(get(l, 'Name') || '')); if (n) { if (!C.name.has(n)) C.name.set(n, []); C.name.get(n).push(l); }
  }
  for (const l of C.type.line) {
    const end = k => { const ref = get(l, k) || ''; return { ref, n: resolveEnd(ref) }; };
    const x = { src: end('Source'), dst: end('Destination') };
    C.ends.set(l.id, x);
    for (const n of new Set([x.src.n, x.dst.n].filter(Boolean))) { if (!C.adj.has(n.id)) C.adj.set(n.id, []); C.adj.get(n.id).push(l); }
  }
  return C;
}
const entries = t => t ? cache().type[t] : cache().all;
const byId = id => cache().id.get(id);
const nodeList = () => NODET.flatMap(t => entries(t));
const libList = t => entries(t);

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
/* Junction options: one "#Option:a, b" segment per option, in order. Rewrites them all in place. */
function setOpts(e, opts) {
  opts = opts.map(o => o.map(x => String(x).replace(/[#;,\r\n]/g, '').trim()).filter(Boolean));
  const cur = optsRaw(e); if (JSON.stringify(cur) === JSON.stringify(opts)) return;
  const old = e.segs.filter(s => s.raw == null && low(s.key) === 'option'), at = old.length ? e.segs.indexOf(old[0]) : -1, key = old.length ? old[0].key : 'Option';
  e.segs = e.segs.filter(s => !old.includes(s)); e.dirty = true; touch();
  if (!e.segs.length) e.segs.push({ raw: ' ' });
  const made = opts.map(o => ({ lead: '', key, sep: ':', value: o.join(', '), trail: ' ' }));
  if (!made.length) { const l = e.segs[e.segs.length - 1]; if (l.raw == null && !e.comment) l.trail = ''; return; }
  if (at >= 0 && at < e.segs.length) e.segs.splice(at, 0, ...made);
  else {
    const last = e.segs[e.segs.length - 1];
    if (last.raw != null && !last.raw.trim()) e.segs.pop(); else if (last.raw == null) last.trail = ' ';
    if (!e.segs.length) made[0].lead = ' ';
    e.segs.push(...made); if (!e.comment) made[made.length - 1].trail = '';
  }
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
  ['[FUEL_SYSTEM]', 'Version = 8', 'fuel_type = 2'].forEach(t => insertAt(S.lines.length, rawLine(t)));
}
function addEntry(type, props) {
  ensureSection();
  const body = type === 'curve' ? props.Points : Object.entries(props).filter(p => p[1] !== '' && p[1] != null && p[1] !== false)
    .flatMap(p => p[0] === 'Option' ? p[1].map(o => 'Option:' + o.join(', ')) : [p[1] === true ? p[0] : p[0] + ':' + p[1]]).join(' #');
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
const verNum = () => { const v = low(version()); return v === 'latest' ? 99 : numv(v) || 0; };

/* ----- references ----- */
function resolve(ref, types) {
  ref = unq((ref || '').trim()); if (!ref) return null;
  const ok = e => !types || types.includes(e.type), hits = (cache().name.get(low(ref)) || []).filter(ok);
  if (hits.length) return hits.find(e => nm(e) === ref) || hits[0];
  const m = /^([a-z]+)\.(\d+)$/i.exec(ref), pick = f => cache().all.find(e => ok(e) && f(e)) || null;
  if (m) return pick(e => e.type === m[1].toLowerCase() && e.index === +m[2]);
  return null;
}
const resolveEnd = ref => resolve(ref, NODET);
const curveAt = v => { const i = numv(v); return i > 0 ? entries('curve').find(c => c.index === i) || null : null; };
const noCurve = v => !v || numv(v) === 0; // the SDK samples write PressureCurve:0 for "none"
/* What a component may be at each end of a line. Returns '' when fine, else the reason. */
function endProblem(n, dir) {
  if (dir === 'src' && !hasOut(n)) return label(n).toLowerCase() + ' only consumes fuel, so it cannot be a Source';
  if (dir === 'dst' && !hasIn(n)) return label(n).toLowerCase() + ' cannot be a Destination';
  return '';
}
const endOptions = dir => nodeList().filter(n => !endProblem(n, dir)).map(nm);
const listv = v => (v || '').split(',').map(s => s.trim()).filter(Boolean);
const curvePts = e => listv(get(e, 'Points')).map(p => p.split(':').map(x => x.trim()));
/* Trigger effects: "Event.Target" or "SetJunction.Target.Option" */
const effv = v => listv(v).map(s => { const p = s.split('.'), eff = p[0], k = Object.keys(EFFECTS).find(y => low(y) === low(eff)); const opt = k === 'SetJunction' && p.length > 2 ? p.pop() : ''; return { raw: s, eff, k, ref: p.slice(1).join('.'), opt }; });
const effText = x => x.eff + '.' + x.ref + (x.opt ? '.' + x.opt : '');
const effTarget = x => x.k ? resolve(x.ref, [EFFECTS[x.k]]) : null;
/* Pump AutoCondition: "EngineName.psi" */
const autov = v => { v = (v || '').trim(); const i = v.indexOf('.'); return i > 0 ? { eng: v.slice(0, i), psi: v.slice(i + 1) } : { eng: v, psi: '' }; };
const targetKinds = e => { const c = condOf(e); return !c || !c.t ? [] : c.t === 'junction' ? ['junction'] : ['tank']; };
/* Every by-name reference a field holds: [{ref, to}] */
function refsOf(e, f, v) {
  if (f.t === 'end') return [{ ref: v, to: NODET }];
  if (f.t === 'ref') return [{ ref: v, to: f.to }];
  if (f.t === 'myline') return [{ ref: v, to: ['line'] }];
  if (f.t === 'reflist') return listv(v).map(r => ({ ref: r, to: f.to }));
  if (f.t === 'options') return optsOf(e).flat().map(r => ({ ref: r, to: ['line'] }));
  if (f.t === 'target') return listv(v).map(r => ({ ref: r, to: targetKinds(e).length ? targetKinds(e) : ['tank', 'junction'] }));
  if (f.t === 'autocond') return autov(v).eng && v !== '0' ? [{ ref: autov(v).eng, to: ['engine'] }] : [];
  if (f.t === 'effects') return effv(v).filter(x => x.k).map(x => ({ ref: x.ref, to: [EFFECTS[x.k]] }));
  return [];
}
/* Rewrite every by-name reference to target. fn(ref) returns the new name, or null to drop it. */
function mapRefs(target, fn, only) {
  const plan = [], hit = (r, to) => resolve(r, to) === target;
  for (const e of only || entries()) for (const f of fieldsOf(e.type)) {
    const v = get(e, f.k); if (v == null) continue;
    if (!refsOf(e, f, v).some(r => hit(r.ref, r.to))) continue;
    if (f.t === 'end' || f.t === 'ref' || f.t === 'myline') plan.push(() => set(e, f.k, fn(v) || ''));
    else if (f.t === 'reflist' || f.t === 'target') plan.push(() => set(e, f.k, listv(v).map(x => hit(x, f.to || ['tank', 'junction']) ? fn(x) : x).filter(Boolean).join(', ')));
    else if (f.t === 'options') plan.push(() => setOpts(e, optsRaw(e).map(o => o.map(x => hit(x, ['line']) ? fn(x) : x).filter(Boolean))));
    else if (f.t === 'autocond') { const a = autov(v), n = fn(a.eng); plan.push(() => set(e, f.k, n ? n + (a.psi ? '.' + a.psi : '') : '')); }
    else if (f.t === 'effects') plan.push(() => set(e, f.k, effv(v).map(x => x.k && hit(x.ref, [EFFECTS[x.k]]) ? (fn(x.ref) ? effText(Object.assign({}, x, { ref: fn(x.ref) })) : null) : x.raw).filter(Boolean).join(', ')));
  }
  plan.forEach(p => p()); return plan.length;
}
/* Curves are referenced by index. to = new index, or null to drop. */
function mapIdx(target, to) {
  const plan = [];
  if (target.type === 'curve') for (const e of [...entries('tank'), ...entries('pump')]) if (curveAt(get(e, 'PressureCurve')) === target) plan.push(() => set(e, 'PressureCurve', to == null ? '' : to));
  plan.forEach(p => p()); return plan.length;
}
function users(target) {
  const out = [];
  for (const e of entries()) for (const f of fieldsOf(e.type)) {
    const v = get(e, f.k); if (v == null) continue;
    if (f.t === 'curve' && target.type === 'curve' && curveAt(v) === target) out.push(e);
    if (refsOf(e, f, v).some(r => resolve(r.ref, r.to) === target)) out.push(e);
  }
  return [...new Set(out)];
}
function rename(e, to) {
  to = to.trim().replace(/\W/g, '_'); if (!to) return e.type === 'trigger' ? (set(e, 'Name', ''), '') : 'A name is required.'; if (to === nm(e) && get(e, 'Name')) return '';
  if (entries().some(x => x !== e && low(nm(x)) === low(to))) return '"' + to + '" is already in use.';
  mapRefs(e, () => to); set(e, 'Name', to); return '';
}
function uniqueName(base) {
  base = base.replace(/\W/g, '_'); const u = cache().name; if (!u.has(low(base))) return base;
  const b = base.replace(/_?\d+$/, ''); let i = 1; while (u.has(low(b + '_' + i))) i++; return b + '_' + i;
}
const lineEnds = l => { cache(); return C.ends.get(l.id); };
const linesOf = node => { cache(); return C.adj.get(node.id) || []; };
/* A tank or junction can restrict a line to one direction: 'in' (only into it), 'out' (only out of it), '' (both). */
function iomode(j, l) {
  if (!j || (j.type !== 'junction' && j.type !== 'tank')) return '';
  const n = low(nm(l)); if (listv(get(j, 'InputOnlyLines')).some(x => low(x) === n)) return 'in';
  return listv(get(j, 'OutputOnlyLines')).some(x => low(x) === n) ? 'out' : '';
}
function setIomode(j, l, mode) {
  const n = nm(l), drop = k => listv(get(j, k)).filter(x => low(x) !== low(n));
  set(j, 'InputOnlyLines', [...drop('InputOnlyLines'), ...(mode === 'in' ? [n] : [])].join(', '));
  set(j, 'OutputOnlyLines', [...drop('OutputOnlyLines'), ...(mode === 'out' ? [n] : [])].join(', '));
}
const destLine = n => (n.type === 'pump' || n.type === 'valve') ? resolve(get(n, 'DestinationLine'), ['line']) : null;
function removeEntry(e) {
  if (!S.lines.includes(e)) return;
  const L = isNode(e) ? linesOf(e).slice() : [];
  mapRefs(e, () => null); if (e.type === 'curve') mapIdx(e, null);
  for (const l of L) if (l !== e) removeEntry(l);
  dropLine(e);
}
function dropLine(e) { const i = S.lines.indexOf(e); if (i < 0) return; if (i === S.lines.length - 1 && !e.eol && i > 0) S.lines[i - 1].eol = ''; S.lines.splice(i, 1); delete S.pos[e.id]; touch(); }

/* ===== Line kinds, for the colours ===== */
function lineKind(l) {
  const x = lineEnds(l); if (!x.src.n || !x.dst.n) return 'feed';
  if (CONSUMER.has(x.src.n.type)) return 'ret';
  if (num(l, 'GravityBasedFuelFlow', 0) > 0) return 'grav';
  if (x.dst.n.type === 'tank') return 'xfer';
  return 'feed';
}

/* ===== Trace: where fuel and pump pressure reach with the switches as set ===== */
let simSw = new Map(); // "type:name" → tank has fuel, pump/engine/APU running, valve open, junction option (number)
const key = e => e.type + ':' + low(nm(e));
const swDefault = e => e.type === 'pump' ? low(get(e, 'Type')) !== 'manual' : e.type === 'junction' ? 1 : true;
const isOn = e => simSw.has(key(e)) ? simSw.get(key(e)) : swDefault(e);
const optOf = j => { const n = optsOf(j).length; if (!n) return 0; const v = +isOn(j) || 1; return Math.min(Math.max(1, v), n); };
/* free = ignore switches and selector options (used by the static checks) */
function trace(free) {
  const fuel = new Set(), press = new Set(), lf = new Map(), lp = new Map(), sw = e => free ? (e.type === 'junction' ? 0 : true) : isOn(e);
  const L = entries('line').map(l => Object.assign({ l }, lineEnds(l))).filter(x => x.src.n && x.dst.n);
  const optOpen = (j, l) => { if (j.type !== 'junction' || !optsOf(j).length) return true; if (free) return true; const o = optsOf(j)[optOf(j) - 1] || []; return o.some(r => low(r) === low(nm(l))); };
  const run = new Map();
  for (const p of entries('pump')) {
    const t = low(get(p, 'Type')); let on = !!sw(p);
    if (t === 'enginedriven') { const eng = entries('engine').find(e => String(num(e, 'Index', -1)) === String(numv(get(p, 'Index')))); on = on && (!eng || !!sw(eng)); }
    if (t === 'apudriven') { const a = entries('apu')[0]; on = on && (!a || !!sw(a)); }
    const tr = resolve(get(p, 'TankFuelRequired'), ['tank']); if (tr && !free && !sw(tr)) on = false;
    run.set(p.id, on);
  }
  const exitOK = (a, x, pressure) => {
    const l = x.l, dl = destLine(a);
    if (num(l, 'GravityBasedFuelFlow', 0) > 0 && x.src.n !== a && !pressure) return false;
    if (a.type === 'tank' || a.type === 'junction') return iomode(a, l) !== 'in' && optOpen(a, l);
    if (a.type === 'pump') return !dl || dl === l;
    if (a.type === 'valve') return !!sw(a) && (!dl || dl === l);
    if (CONSUMER.has(a.type)) return x.src.n === a && !pressure; // return line
    return true;
  };
  const enterOK = (b, x) => {
    const l = x.l, dl = destLine(b);
    if (b.type === 'tank' || b.type === 'junction') return iomode(b, l) !== 'out' && optOpen(b, l);
    if (b.type === 'pump' || b.type === 'valve') return !dl || dl !== l || linesOf(b).length < 2;
    return true;
  };
  const spread = (seen, marks, pressure) => {
    for (let it = 0, ch = true; ch && it < 400; it++) {
      ch = false;
      for (const x of L) for (const [a, b] of [[x.src.n, x.dst.n], [x.dst.n, x.src.n]]) {
        if (!seen.has(a.id) || seen.has(b.id) && marks.has(x.l.id)) continue;
        if (pressure && a.type === 'tank' && !pressSrc.has(a.id)) continue; // pump pressure ends in a tank
        if (pressure && !fuel.has(b.id)) continue;
        if (!exitOK(a, x, pressure) || !enterOK(b, x)) continue;
        if (!marks.has(x.l.id)) { marks.set(x.l.id, x.src.n === a ? 1 : -1); ch = true; }
        if (!seen.has(b.id)) { seen.add(b.id); ch = true; }
      }
    }
  };
  for (const t of entries('tank')) if (sw(t)) fuel.add(t.id);
  spread(fuel, lf, false);
  const pressSrc = new Set();
  for (const p of entries('pump')) if (run.get(p.id) && fuel.has(p.id)) pressSrc.add(p.id);
  for (const t of entries('tank')) if (fuel.has(t.id) && sw(t) && !noCurve(get(t, 'PressureCurve'))) pressSrc.add(t.id);
  pressSrc.forEach(i => press.add(i));
  spread(press, lp, true);
  return { fuel, press, lf, lp, run, opt: optOf };
}
function nodeState(T, n) {
  if (n.type === 'tank') return isOn(n) ? 'live' : T.fuel.has(n.id) ? 'low' : 'dead';
  return T.press.has(n.id) ? 'live' : T.fuel.has(n.id) ? 'low' : 'dead';
}

/* ===== Checks ===== */
const CIRC = { pump: 'CIRCUIT_FUEL_PUMP', valve: 'CIRCUIT_FUEL_VALVE' };
function check() {
  const out = [], add = (sev, e, rule, msg) => out.push({ sev, id: e ? e.id : 0, rule, msg: (e ? nm(e) + ': ' : '') + msg });
  if (!S || !hasSection()) return out;
  const ver = version(), vn = verNum(), es = entries(), idx = {}, by = t => entries(t), ft = setting('fuel_type');
  if (ver === undefined) add('error', null, 'Version', 'Version is missing. Use Version = 8 (or the newest the SDK lists).');
  else if (!VERSIONS.some(v => low(v) === low(ver))) add('warn', null, 'Version', 'Version = ' + ver + '. The SDK documents 1 to 8 and Latest.');
  else if (low(ver) === 'latest') add('info', null, 'Version', 'Version = Latest follows future fuel system changes; risky for a Marketplace release.');
  else if (vn < 6) add('info', null, 'Version', 'Version ' + ver + ' is an MSFS 2020 fuel model. 6 and later carry the 2024 fixes; fuel_type is only read here from 6.');
  if (ft === undefined) add('error', null, 'fuel_type', 'fuel_type is missing. The SDK lists it as required.');
  else if (!FUEL_TYPES.includes(ft.trim())) add('error', null, 'fuel_type', 'fuel_type = ' + ft + ' is not 0 to 6.');
  for (const l of S.lines) if (l.el && l.k === 'r') { const m = /^\s*([A-Za-z_][\w.]*)\s*=/.exec(cutComment(l.raw)[0]); if (m && !SETTINGS.some(f => low(f.k) === low(m[1]))) add('info', null, 'Unknown setting', '"' + l.raw.trim().slice(0, 50) + '" is not a documented setting or component'); }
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
      if (p.some(q => q.length !== 2 || q.some(v => Number.isNaN(numv(v)) || v === ''))) add('error', e, 'Curve', 'every point must be x:y, both numbers');
      if (!users(e).length) add('info', e, 'Unused', 'no tank or pump uses this curve');
      continue;
    }
    const n = unq(get(e, 'Name') || ''), seen = new Set(); if (n && /\W/.test(n)) add('error', e, 'Invalid name', 'names cannot contain spaces or special characters');
    if (e.type === 'trigger' && !n) add('info', e, 'Unnamed trigger', 'no Name; StartTrigger/StopTrigger and SimVars cannot address it reliably');
    for (const s of e.segs) {
      if (s.raw != null) { if (s.raw.trim()) add('warn', e, 'Unparsed text', '"' + s.raw.trim().slice(0, 40) + '" is not a Key:Value pair'); continue; }
      const f = known.get(low(s.key)), v = s.flag ? 'true' : s.value.trim();
      if (seen.has(low(s.key)) && !MULTI.has(low(s.key))) add('warn', e, 'Repeated key', s.key + ' appears twice'); seen.add(low(s.key));
      if (!f) { add('info', e, 'Undocumented key', s.key + ' is not documented for ' + TYPES[e.type].key); continue; }
      if (f.k !== s.key) add('info', e, 'Key spelling', s.key + ' is documented as ' + f.k);
      if (s.flag) { add('error', e, 'Empty value', s.key + ' has no value'); continue; }
      if (v === '' || v === '""') { if (f.req) add('error', e, 'Empty value', s.key + ' has no value'); continue; }
      if (f.t === 'num' && Number.isNaN(numv(v))) add('error', e, 'Not a number', s.key + ' = "' + v + '"');
      if (f.t === 'vec3') { const a = listv(v); if (a.length !== 3 || a.some(x => Number.isNaN(numv(x)))) add('error', e, 'Position', s.key + ' must be three numbers: Z, X, Y'); }
      if (f.t === 'enum' && !f.opts.includes(v)) { const m = f.opts.find(o => low(o) === low(v)); add(m ? 'info' : 'error', e, m ? 'Value spelling' : 'Unknown value', m ? v + ' is documented as ' + m : s.key + ' = "' + v + '" is not a documented value'); }
      if (f.t === 'ref' || f.t === 'myline') { const t = resolve(v, f.t === 'myline' ? ['line'] : f.to); if (!t) add('error', e, 'Broken reference', f.k + ' points at "' + v + '", which is not a ' + (f.t === 'myline' ? 'line' : f.to.join('/'))); else if (f.t === 'myline' && !linesOf(e).includes(t)) add('error', e, 'Destination line', f.k + ' ' + v + ' does not touch this ' + e.type); }
      if (f.t === 'reflist') { const a = listv(v); if (a.length > 10) add('warn', e, 'Too many lines', f.k + ' lists ' + a.length + '; the SDK allows 10'); for (const r of a) { const t = resolve(r, f.to); if (!t) { const w = resolve(r); add('error', e, 'Broken reference', f.k + ' lists "' + r + '", ' + (w ? 'which is a ' + TYPES[w.type].label.toLowerCase() : 'which does not exist')); } else if (!linesOf(e).includes(t)) add('error', e, 'One-way lines', f.k + ' lists ' + r + ', which does not touch this ' + e.type); } }
      if (f.t === 'options') for (const r of listv(v)) { const t = resolve(r, ['line']); if (!t) add('error', e, 'Broken reference', 'an Option lists "' + r + '", which is not a line'); else if (!linesOf(e).includes(t)) add('error', e, 'Selector', 'an Option lists ' + r + ', which does not touch this junction'); }
      if (f.t === 'end') { const t = resolveEnd(v); if (!t) add('error', e, 'Broken line', f.k + ' "' + v + '" matches no component'); else { const why = endProblem(t, f.dir); if (why) add('error', e, 'Wrong end', f.k + ': ' + why); } }
      if (f.t === 'curve' && !noCurve(v) && !curveAt(v)) add('error', e, 'Broken reference', 'PressureCurve ' + v + ' is not a defined Curve.N');
      if (f.t === 'autocond' && v !== '0') { const a = autov(v); if (!resolve(a.eng, ['engine'])) add('error', e, 'AutoCondition', '"' + a.eng + '" is not an engine name'); if (a.psi === '' || Number.isNaN(numv(a.psi))) add('error', e, 'AutoCondition', 'needs EngineName.psi, e.g. ' + (by('engine')[0] ? nm(by('engine')[0]) : 'Engine1') + '.5'); }
      if (f.t === 'target') { const a = listv(v), c = condOf(e), kinds = targetKinds(e); if (c && c.t === 'tank2' && a.length !== 2) add('error', e, 'Trigger', 'imbalance conditions take two tanks in Target'); if (c && c.t && c.t !== 'tank2' && a.length > 1) add('error', e, 'Trigger', 'Target takes one ' + c.t); for (const r of a) if (!resolve(r, kinds.length ? kinds : ['tank', 'junction'])) add('error', e, 'Broken reference', 'Target "' + r + '" is not a ' + (kinds[0] || 'tank or junction')); }
      if (f.t === 'effects') for (const x of effv(v)) { if (!x.k) add('error', e, 'Trigger', '"' + x.eff + '" is not an effect. Use ' + Object.keys(EFFECTS).join(', ')); else if (!effTarget(x)) add('error', e, 'Broken reference', x.k + ' needs a ' + EFFECTS[x.k] + '; "' + x.ref + '" is not one'); else if (x.k === 'SetJunction') { const no = optsOf(effTarget(x)).length, o = numv(x.opt); if (!x.opt) add('error', e, 'Trigger', 'SetJunction needs an option: SetJunction.' + x.ref + '.1'); else if (!(o >= 1 && o <= no)) add('warn', e, 'Trigger', x.raw + ': ' + x.ref + ' has ' + no + ' option(s)'); } else if (/Trigger$/.test(x.k) && low(get(effTarget(x), 'Condition')) !== 'manual') add('info', e, 'Trigger', x.raw + ': StartTrigger/StopTrigger only act on Manual triggers'); }
    }
    if (isNode(e)) {
      const L = linesOf(e), src = L.filter(l => lineEnds(l).src.n === e), dst = L.filter(l => lineEnds(l).dst.n === e);
      if (!L.length) add('warn', e, 'Not connected', 'no line reaches it');
      if (e.type !== 'tank' && e.type !== 'junction') {
        if (L.length > 2) add('error', e, 'Too many lines', L.length + ' lines. Only tanks and junctions take more than two; add a junction.');
        else if (e.type === 'valve' && !get(e, 'DestinationLine') && (src.length > 1 || dst.length > 1)) add('info', e, 'Two-way valve', 'both lines point ' + (src.length > 1 ? 'out of' : 'into') + ' it. Fine for a crossfeed valve (the SDK\'s 737 sample does this); pressure decides the flow.');
        else if (src.length > 1) add('warn', e, 'Too many lines', 'Source of ' + src.length + ' lines. Only tanks and junctions take several outgoing lines.');
        else if (dst.length > 1) add('warn', e, 'Too many lines', 'Destination of ' + dst.length + ' lines. Only tanks and junctions take several incoming lines.');
      }
      if ((e.type === 'pump' || e.type === 'valve') && L.length === 1) add('warn', e, 'Dead end', 'only one line; fuel has nowhere to go');
      const dl = destLine(e); if (dl && linesOf(e).includes(dl) && lineEnds(dl).src.n !== e) add('info', e, 'Destination line', nm(dl) + ' has this ' + e.type + ' as its Destination, so it points back against the line');
    }
    if (e.type === 'line') {
      const x = lineEnds(e);
      if (x.src.n && x.src.n === x.dst.n) add('warn', e, 'Broken line', 'starts and ends on the same component');
      if (num(e, 'GravityBasedFuelFlow', 0) > 0 && x.dst.n && CONSUMER.has(x.dst.n.type)) add('info', e, 'Gravity', 'gravity flow only moves fuel between tanks; ' + nm(x.dst.n) + ' still needs pump or tank pressure');
      for (const [end, m0] of [[x.src.n, 'in'], [x.dst.n, 'out']]) if (end && iomode(end, e) === m0 && x.src.n !== x.dst.n) add('info', e, 'One-way', nm(end) + ' lists this line as ' + (m0 === 'in' ? 'input' : 'output') + '-only, against Source → Destination');
    }
    if (e.type === 'tank') {
      if (num(e, 'UnusableCapacity', 0) > num(e, 'Capacity', Infinity)) add('error', e, 'Tank', 'UnusableCapacity is larger than Capacity');
      if (num(e, 'DropTimer', 0) > 0 && e.index > 2) add('warn', e, 'Drop tank', 'only Tank.1 and Tank.2 can be jettisoned');
      if (!e.segs.some(s => s.raw == null && /inputonlylines|outputonlylines/i.test(s.key)) && linesOf(e).length > 1) add('info', e, 'One-way lines', 'no InputOnlyLines / OutputOnlyLines; pressure alone decides which way fuel moves through its ' + linesOf(e).length + ' lines');
    }
    if (e.type === 'junction') {
      const o = optsOf(e); if (optsRaw(e).some(x => !x.length)) add('info', e, 'Selector', 'an empty Option is most likely ignored by the sim, as if it were not there');
      if (o.length) for (const l of linesOf(e)) if (!o.some(x => x.some(r => resolve(r, ['line']) === l))) add('info', e, 'Selector', nm(l) + ' is in no option, so it is always closed');
    }
    if (e.type === 'pump') {
      const t = low(get(e, 'Type'));
      if (t === 'electric' && !get(e, 'Index')) add('warn', e, 'Pump', 'an electric pump needs Index: the CIRCUIT_FUEL_PUMP circuit name');
      if (t === 'enginedriven' && !by('engine').some(x => String(num(x, 'Index', -1)) === String(numv(get(e, 'Index'))))) add('warn', e, 'Pump', 'Index ' + (get(e, 'Index') || '(none)') + ' matches no Engine Index');
      if (t === 'apudriven' && !by('apu').length) add('warn', e, 'Pump', 'APU driven, but there is no APU');
      if (get(e, 'PressureCurve') && !noCurve(get(e, 'PressureCurve')) && t !== 'enginedriven') add('info', e, 'Pump', 'PressureCurve is only used by EngineDriven pumps');
      if (num(e, 'Pressure', 1) < 0) add('error', e, 'Pump', 'Pressure cannot be negative');
    }
    if (e.type === 'valve' && !get(e, 'Circuit')) add('info', e, 'No circuit', 'no Circuit; only key events and triggers can move it');
    if (e.type === 'trigger') {
      const c = condOf(e); if (c && c.th && !get(e, 'Threshold')) add('error', e, 'Trigger', get(e, 'Condition') + ' needs a Threshold');
      if (c && c.t && !get(e, 'Target')) add('error', e, 'Trigger', get(e, 'Condition') + ' needs a Target');
      if (c && c.ix) { const j = resolve(get(e, 'Target'), ['junction']), i = num(e, 'Index', 0); if (!get(e, 'Index')) add('error', e, 'Trigger', 'JunctionOptionChanged needs an Index'); else if (j && !(i >= 1 && i <= optsOf(j).length)) add('warn', e, 'Trigger', 'Index ' + i + ' but ' + nm(j) + ' has ' + optsOf(j).length + ' option(s)'); }
      if (!effv(get(e, 'EffectTrue')).length && !effv(get(e, 'EffectFalse')).length) add('warn', e, 'Trigger', 'no EffectTrue or EffectFalse');
    }
  }
  if (by('apu').length > 1) by('apu').forEach(x => { if (x.index !== 1) add('warn', x, 'APU', 'only the first APU is simulated'); });
  if (by('engine').length > 16) add('warn', null, 'Engines', by('engine').length + ' engines; the SDK allows 16');
  if (by('burner').length && ft && ft.trim() !== '6') add('error', by('burner')[0], 'Burner', 'burners need fuel_type = 6 (liquid propane)');
  const ei = new Map(); for (const x of by('engine')) { const i = get(x, 'Index'); if (!i) continue; if (ei.has(i)) add('warn', x, 'Engine index', 'Index ' + i + ' is also used by ' + nm(ei.get(i))); else ei.set(i, x); }
  const circ = new Map(); for (const e of [...by('pump').filter(p => low(get(p, 'Type')) === 'electric'), ...by('valve')]) { const c = get(e, e.type === 'pump' ? 'Index' : 'Circuit'); if (!c) continue; const k = e.type + ':' + low(c); if (!circ.has(k)) circ.set(k, []); circ.get(k).push(e); }
  for (const [k, list] of circ) if (list.length > 1) list.forEach(e => add('error', e, 'Circuit', 'circuit ' + k.split(':')[1] + ' drives ' + list.length + ' ' + e.type + 's. Each needs its own ' + CIRC[e.type] + '.'));
  if (by('tank').length) { // can every consumer get fuel and pressure with everything switched on?
    const T0 = trace(true);
    for (const c of [...by('engine'), ...by('apu'), ...by('burner')]) {
      if (!T0.fuel.has(c.id)) add('warn', c, 'No fuel path', 'no route from any tank, even with every valve open and every pump running');
      else if (!T0.press.has(c.id) && c.type !== 'burner') add('warn', c, 'No pressure', 'fuel reaches it, but no pump (or pressurised tank) upstream. Engines need line pressure to run.');
    }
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
