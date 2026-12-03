'use strict';
/* global S:writable, simSw:writable */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n === undefined || Number.isNaN(n) ? '?' : String(+(+n).toPrecision(4));
const avg = a => a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0;
let view = { x: 40, y: 40, k: 1 }, sel = new Set(), undo = [], redo = [], handle = null, diskTime = 0, simOn = false, tab = 'inspect', issues = [], T = null, libFilter = '', saved = '', dragLib = null;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('msfsFuel.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('msfsFuel.' + k, JSON.stringify(v)); } catch (_) { /* private mode */ } } };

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
const BLANK = '[FUEL_SYSTEM]\r\nVersion = 8\r\nfuel_type = 2\r\n';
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
const isDot = e => e.type === 'junction' && !isSel(e);
function size(e) {
  if (isDot(e)) return { w: 14, h: 14 };
  if (e.type === 'tank') return { w: W, h: 66 };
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
  if (isDot(n)) { const x = lineEnds(l), o = role === 'src' ? x.dst.n : x.src.n; return { x: p.x + 7, y: p.y + 7, d: o && centerOf(o).x < p.x + 7 ? -1 : 1 }; }
  const s = role === 'src' ? 'R' : 'L', a = (geo().get(n.id) || { L: [], R: [] })[s], i = Math.max(0, a.findIndex(o => o.l === l)), m = 10;
  return { x: p.x + (s === 'R' ? z.w : 0), y: p.y + m + (i + 0.5) * ((z.h - 2 * m) / Math.max(1, a.length)), d: s === 'R' ? 1 : -1 };
}
function cub(A, B) { const r = Math.max(30, Math.min(140, Math.hypot(A.x - B.x, A.y - B.y) / 2)); return [A, { x: A.x + A.d * r, y: A.y }, { x: B.x + B.d * r, y: B.y }, B]; }
const pd = P => `M${P[0].x} ${P[0].y}C${P[1].x} ${P[1].y} ${P[2].x} ${P[2].y} ${P[3].x} ${P[3].y}`;
function bez(P, t) { const u = 1 - t, x = u * u * u * P[0].x + 3 * u * u * t * P[1].x + 3 * u * t * t * P[2].x + t * t * t * P[3].x, y = u * u * u * P[0].y + 3 * u * u * t * P[1].y + 3 * u * t * t * P[2].y + t * t * t * P[3].y;
  const dx = 3 * u * u * (P[1].x - P[0].x) + 6 * u * t * (P[2].x - P[1].x) + 3 * t * t * (P[3].x - P[2].x), dy = 3 * u * u * (P[1].y - P[0].y) + 6 * u * t * (P[2].y - P[1].y) + 3 * t * t * (P[3].y - P[2].y); return { x, y, a: Math.atan2(dy, dx) * 180 / Math.PI }; }
function wireGeo(l) {
  const x = lineEnds(l); if (!x.src.n || !x.dst.n || !S.pos[x.src.n.id] || !S.pos[x.dst.n.id]) return null;
  const P = cub(anchor(x.src.n, l, 'src'), anchor(x.dst.n, l, 'dst'));
  return { P, d: pd(P), m: bez(P, 0.5), x };
}

/* ===== ASME Y32.10 / ISO 1219 fluid power symbols, drawn about (0,0). Solid triangles mean liquid. ===== */
const CONS = txt => '<circle r="10"/><path class="f" d="M-10-4.5-3 0-10 4.5z"/><path d="M-1.5 10v6M1.5 10v6"/><rect x="-10" y="16" width="20" height="9" rx="1.5"/><text class="t" y="23.2">' + txt + '</text>';
const SYM = {
  tank: e => { // vented reservoir; closed top when PressureCurve pressurises it; dashed fuel level
    const pr = e && !noCurve(get(e, 'PressureCurve')), drop = e && num(e, 'DropTimer', 0) > 0;
    return '<path d="M-16-10v21h32v-21"/>' + (pr ? '<path d="M-16-10h32"/>' : '') + '<path class="dash" d="M-16 2h32"/>' + (drop ? '<text class="t" y="-13">DROP</text>' : pr ? '<text class="t" y="-13">PRESS</text>' : '');
  },
  pump: e => { // fixed displacement pump, outlet triangle points out; drive below on a double-line shaft
    const t = e ? low(get(e, 'Type')) : 'electric'; const s = '<circle r="10"/><path class="f" d="M10 0 4-4v8z"/>';
    if (t === 'electric') return s + '<path d="M-1.5 10v4M1.5 10v4"/><circle cy="19.5" r="5.5"/><text class="t" y="22.3">M</text>';
    if (t === 'manual') return s + '<path d="M0 10v5l-9 4"/><circle class="f" cx="-9" cy="19" r="1.6"/>';
    if (t === 'anemometer') return s + '<path d="M-1.5 10v6M1.5 10v6"/><path d="M0 18-7 21M0 18l7 3M0 18v-2"/><circle class="f" cy="18" r="1.6"/>';
    return s + '<path d="M-1.5 10v8M1.5 10v8"/>' + (e ? `<text class="t" x="12" y="19">${esc(t === 'apudriven' ? 'APU' : t === 'enginedriven' ? 'E' + (get(e, 'Index') || '') : '')}</text>` : '');
  },
  valve: (e, shut) => { // two-way valve; motor operator when a circuit drives it, else manual; arrow when one-way
    const c = !e || get(e, 'Circuit'), one = e && get(e, 'DestinationLine');
    return '<path d="M-15 0h3M12 0h3"/><path d="M-12-7v14L0 0zM12-7v14L0 0z"/>' + (shut ? '<path class="f" d="M-12-7v14L0 0zM12-7v14L0 0z"/>' : '') +
      (c ? '<path d="M0 0v-8"/><circle cy="-13" r="5"/><text class="t" y="-10.4">M</text>' : '<path d="M0 0v-9M-5-9h10"/>') + (one ? '<path d="M-6 12h9"/><path class="f" d="M7 12l-4-2.6v5.2z"/>' : '');
  },
  selector: () => '<circle r="12"/><path d="M-12 0h-5M12 0h5M0 12v5M0-12v-5"/><path d="M-5 5 4-4"/><path class="f" d="M7-7l-5.6 1.4 4.2 4.2z"/>',
  junction: () => '<path d="M-14 0h28M0-14v28"/><circle class="f" r="3.5"/>',
  engine: e => CONS(e ? 'E' + (get(e, 'Index') || '') : 'ENG'),
  apu: () => CONS('APU'),
  burner: () => '<path d="M0-14C6-7 9-2 7 4 5 9 2 11 0 11-2 11-5 9-7 4-9-2-6-7 0-14z"/><path d="M0-3c2 3 3 6 1 8-2 1-3 0-3-2 0-2 1-4 2-6z"/><path d="M-11 15h22"/>'
};
const CHECK = '<path d="M9-6 3 0l6 6"/><circle cx="10" r="4.4"/>';

/* ===== Automatic layout: columns follow the flow from the tanks ===== */
function autoLayout() {
  const nodes = nodeList(), succ = new Map(nodes.map(n => [n.id, new Set()])), pred = new Map(nodes.map(n => [n.id, new Set()])), linked = new Set(); S.pos = {};
  for (const l of entries('line')) {
    const x = lineEnds(l), a = x.src.n, b = x.dst.n; if (!a || !b || a === b || !succ.has(a.id) || !succ.has(b.id)) continue; linked.add(a.id); linked.add(b.id);
    if (CONSUMER.has(a.type)) continue; // return lines run backwards; leave them out of the columns
    succ.get(a.id).add(b); pred.get(b.id).add(a);
  }
  const back = new Set(), state = new Map(), roots = nodes.filter(n => TYPES[n.type].src || !pred.get(n.id).size);
  const dfs = n => { state.set(n.id, 1); for (const m of succ.get(n.id)) { const s = state.get(m.id); if (s === 1) back.add(n.id + '>' + m.id); else if (!s) dfs(m); } state.set(n.id, 2); };
  [...roots, ...nodes].forEach(n => { if (!state.get(n.id)) dfs(n); });
  const ok = (a, b) => !back.has(a.id + '>' + b.id), rank = new Map(), indeg = new Map(nodes.map(n => [n.id, [...pred.get(n.id)].filter(p => ok(p, n)).length])), q = nodes.filter(n => !indeg.get(n.id));
  q.forEach(n => rank.set(n.id, 0));
  while (q.length) { const n = q.shift(); for (const m of succ.get(n.id)) { if (!ok(n, m)) continue; rank.set(m.id, Math.max(rank.get(m.id) || 0, rank.get(n.id) + 1)); indeg.set(m.id, indeg.get(m.id) - 1); if (!indeg.get(m.id)) q.push(m); } }
  for (let it = 0; it < 3; it++) for (const n of nodes.slice().sort((a, b) => (rank.get(b.id) || 0) - (rank.get(a.id) || 0))) { if (n.type === 'tank') continue; const s = [...succ.get(n.id)].filter(m => ok(n, m)); if (!s.length) continue; const w = Math.min(...s.map(m => rank.get(m.id) || 0)) - 1; if (w > (rank.get(n.id) || 0)) rank.set(n.id, w); }
  const lone = nodes.filter(n => !linked.has(n.id)), cols = [];
  for (const n of nodes) if (linked.has(n.id)) { const r = rank.get(n.id) || 0; (cols[r] = cols[r] || []).push(n); }
  const XS = [0]; for (let r = 0; r < cols.length; r++) XS[r + 1] = XS[r] + ((cols[r] || []).some(n => !isDot(n)) ? W + 80 : 110); // junction-only columns stay narrow
  const X = r => XS[r], cy = n => S.pos[n.id] ? S.pos[n.id].y + size(n).h / 2 : null, GAP = 26;
  const place = (r, keyOf) => {
    const c = cols[r]; if (!c) return; const k = c.map((n, i) => ({ n, k: keyOf(n), i })).sort((a, b) => (a.k ?? 1e9) - (b.k ?? 1e9) || a.i - b.i); let y = 0;
    for (const { n, k: want } of k) { const h = size(n).h, top = Math.max(y, want != null ? want - h / 2 : y); S.pos[n.id] = { x: X(r) + (isDot(n) ? ((cols[r] || []).every(isDot) ? 40 : 80) : 0), y: Math.round(top) }; y = top + h + GAP; }
    cols[r] = k.map(o => o.n);
  };
  const near = set => { const v = [...set].map(cy).filter(v => v != null); return v.length ? avg(v) : null; };
  for (let r = 0; r < cols.length; r++) place(r, () => null);
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r < cols.length; r++) place(r, n => near(pred.get(n.id)));
    for (let r = cols.length - 2; r >= 0; r--) place(r, n => near(succ.get(n.id)) ?? cy(n));
  }
  const y0 = Math.min(...Object.values(S.pos).map(p => p.y)); if (Number.isFinite(y0)) for (const id in S.pos) S.pos[id].y -= y0;
  let y = Math.max(0, ...nodes.filter(n => S.pos[n.id]).map(n => S.pos[n.id].y + size(n).h)) + 60;
  lone.forEach((n, i) => { S.pos[n.id] = { x: (i % 6) * 200, y: y + Math.floor(i / 6) * 80 }; });
}

/* ===== Drawing ===== */
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const u = v => v || '?';
function subline(e) {
  const g = k => get(e, k);
  switch (symOf(e)) {
    case 'tank': return u(g('Capacity')) + ' gal' + (num(e, 'UnusableCapacity', 0) ? ' · ' + g('UnusableCapacity') + ' unusable' : '');
    case 'pump': return (g('Type') || 'no type') + ' · ' + u(g('Pressure')) + ' psi' + (g('AutoCondition') && g('AutoCondition') !== '0' ? ' · auto' : '');
    case 'valve': return (g('Circuit') ? 'circuit ' + g('Circuit') : 'no circuit') + (g('DestinationLine') ? ' · one-way' : '');
    case 'selector': { const n = optsOf(e).length; return n ? n + ' option' + (n > 1 ? 's' : '') : 'no options yet'; }
    case 'engine': return 'Engine ' + u(g('Index'));
    case 'apu': return u(g('FuelBurnRate')) + ' gal/h';
    case 'burner': return 'Burner ' + u(g('Index'));
  }
  return '';
}
function simline(e, st) {
  if (e.type === 'tank') return isOn(e) ? 'fuel' : st === 'low' ? 'empty, receives fuel' : 'empty';
  if (e.type === 'pump') return (T.run.get(e.id) ? 'running' : 'off') + (st === 'dead' ? ', dry' : '');
  if (e.type === 'valve') return (isOn(e) ? 'open' : 'shut') + (st === 'live' ? ', pressure' : st === 'low' ? ', fuel' : '');
  if (isSel(e)) { const n = optsOf(e).length; return n ? 'option ' + optOf(e) + ' of ' + n : 'all lines open'; }
  if (CONSUMER.has(e.type)) return (st === 'live' ? 'fed' : st === 'low' ? 'fuel, no pressure' : 'no fuel') + (e.type !== 'burner' && !isOn(e) ? ' · stopped' : '');
  return st === 'live' ? 'pressure' : st === 'low' ? 'fuel' : 'dry';
}
const SWT = { tank: ['Has fuel. Click to empty.', 'Empty. Click to fill.'], pump: ['Switched on. Click to switch off.', 'Off. Click to switch on.'], valve: ['Open. Click to close.', 'Shut. Click to open.'], engine: ['Running. Click to stop (stops its engine-driven pump).', 'Stopped. Click to run.'], apu: ['Running. Click to stop.', 'Stopped. Click to run.'] };
const stateOf = e => simOn ? nodeState(T, e) : '';
function drawNode(e, bad) {
  const p = S.pos[e.id], z = size(e), st = stateOf(e), k = symOf(e), cls = [k, st, sel.has(e.id) ? 'sel' : '', bad ? 'bad-' + bad : ''].join(' ');
  const title = `<title>${esc(TYPES[e.type].key + '.' + e.index + '  ' + nm(e))}</title>`;
  if (isDot(e)) return `<g class="jn ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<circle class="jring" data-port="any" cx="7" cy="7" r="11"/><circle class="jdot" cx="7" cy="7" r="5.5"/><text x="7" y="-7">${esc(clip(nm(e), 22))}</text></g>`;
  let s = `<g class="node ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<rect class="box" width="${z.w}" height="${z.h}" rx="${e.type === 'tank' ? 2 : 6}"/>`;
  const sy = k === 'engine' || k === 'apu' || k === 'pump' ? z.h / 2 - 7 : k === 'valve' ? z.h / 2 + 3 : z.h / 2;
  s += `<g class="sym" transform="translate(28 ${sy})">${SYM[k](e, simOn && e.type === 'valve' && !isOn(e))}</g><text class="nm" x="56" y="${z.h / 2 - 6}">${esc(clip(nm(e), 17))}</text><text class="sub" x="56" y="${z.h / 2 + 10}">${esc(clip(simOn ? simline(e, st) : subline(e), 24))}</text>`;
  if (simOn && SWT[e.type]) { const on = !!isOn(e); s += `<g class="sw ${on ? 'on' : ''}" data-sw="${e.id}" transform="translate(${z.w - 34} ${z.h - 17})"><title>${SWT[e.type][on ? 0 : 1]}</title><rect width="26" height="13" rx="6.5"/><circle cx="${on ? 19 : 7}" cy="6.5" r="4.5"/></g>`; }
  if (simOn && isSel(e) && optsOf(e).length > 1) s += `<g class="sw on" data-opt="${e.id}" transform="translate(${z.w - 34} ${z.h - 17})"><title>Option ${optOf(e)}. Click for the next option.</title><rect width="26" height="13" rx="6.5"/><text x="13" y="10" class="ot">${optOf(e)}</text></g>`;
  if (hasIn(e)) s += `<circle class="port" data-port="dst" cx="0" cy="${z.h / 2}" r="5"><title>Inlet: drag to a component that feeds it</title></circle>`;
  if (hasOut(e)) s += `<circle class="port" data-port="src" cx="${z.w}" cy="${z.h / 2}" r="5"><title>Outlet: drag to a component it feeds</title></circle>`;
  return s + '</g>';
}
function lineShut(l, x) { // closed by the current selector position
  for (const j of [x.src.n, x.dst.n]) if (j && j.type === 'junction' && optsOf(j).length) { const o = optsOf(j)[optOf(j) - 1] || []; if (!o.some(r => low(r) === low(nm(l)))) return true; }
  return false;
}
function drawLine(l, bad) {
  const g = wireGeo(l); if (!g) return '';
  const x = g.x, kind = lineKind(l), lv = simOn ? T.lp.get(l.id) ? 'live' : T.lf.get(l.id) ? 'low' : lineShut(l, x) ? 'shut' : 'dead' : '';
  const dir = simOn ? (T.lp.get(l.id) || T.lf.get(l.id) || 1) : 1, gr = num(l, 'GravityBasedFuelFlow', 0);
  const tip = 'Line.' + l.index + '  ' + nm(l) + '\n' + nm(x.src.n) + '  →  ' + nm(x.dst.n) + (gr ? '\nGravity flow ' + gr + ' gal/h' : '') + (kind === 'ret' ? '\nReturn line' : '');
  let s = `<g class="wire k-${kind} ${sel.has(l.id) ? 'sel' : ''} ${bad ? 'bad-' + bad : ''} ${simOn ? 'sim ' + lv : ''}" data-id="${l.id}"><title>${esc(tip)}</title><path class="hit" d="${g.d}"/><path class="ln" d="${g.d}"/>`;
  for (const [n, t, role] of [[x.src.n, 0.1, 'src'], [x.dst.n, 0.9, 'dst']]) { // one-way lines at a tank or junction get a check valve at that end
    const m = iomode(n, l); if (!m) continue; const b = bez(g.P, t), fw = (role === 'dst') === (m === 'in');
    s += `<g class="chk" transform="translate(${b.x} ${b.y}) rotate(${b.a + (fw ? 0 : 180)}) translate(-9 0)"><title>${esc(nm(n) + ': ' + (m === 'in' ? 'input' : 'output') + '-only line')}</title><rect class="bg" x="0" y="-7" width="18" height="14" rx="3"/><g class="sym">${CHECK}</g></g>`;
  }
  s += `<path class="arr" transform="translate(${g.m.x} ${g.m.y}) rotate(${g.m.a + (dir < 0 ? 180 : 0)})" d="M-4-4.5 4 0-4 4.5z"/>`;
  if (gr) s += `<text class="gtag" x="${g.m.x}" y="${g.m.y - 8}">G</text>`;
  return s + '</g>';
}
function draw() {
  G2 = null; if (!S) return;
  const bad = new Map(); for (const i of issues) if (i.id && i.sev !== 'info' && !(bad.get(i.id) === 'error')) bad.set(i.id, i.sev);
  let i = 0; for (const e of nodeList()) if (!S.pos[e.id]) S.pos[e.id] = { x: 40 + 20 * i, y: 40 + 20 * i++ };
  $('#world').innerHTML = entries('line').slice().sort((a, b) => sel.has(a.id) - sel.has(b.id)).map(l => drawLine(l, bad.get(l.id))).join('') + nodeList().map(e => drawNode(e, bad.get(e.id))).join('');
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
  else if (!isNode(e)) ids = users(e).concat(e.type === 'trigger' ? refsTargets(e) : []).filter(isNode).map(n => n.id);
  if (ids.length && bounds(new Set(ids))) { const b = bounds(new Set(ids)), r = $('#canvas').getBoundingClientRect(); view.k = Math.max(view.k, 0.8); view.x = r.width / 2 - (b.x0 + b.x1) / 2 * view.k; view.y = r.height / 2 - (b.y0 + b.y1) / 2 * view.k; }
  refresh();
}
const refsTargets = e => fieldsOf(e.type).flatMap(f => { const v = get(e, f.k); return v == null ? [] : refsOf(e, f, v).map(r => resolve(r.ref, r.to)).filter(Boolean); });

/* ===== Panels ===== */
function refresh() {
  if (!S) return; issues = check(); T = simOn ? trace() : null; draw(); drawLib(); drawPanel(); drawBar();
}
const KEY = (c, t) => `<span class="key k-${c}"><svg viewBox="0 -7 34 14"><path class="kl" d="M0 0h34"/></svg>${t}</span>`;
function drawBar() {
  const n = c => issues.filter(i => i.sev === c).length;
  drawTabs(); document.title = (dirty() ? '• ' : '') + (tabLabels()[cur] || S.name) + ' – Fuel system editor';
  $('#badge').innerHTML = n('error') || n('warn') ? (n('error') ? `<b class="error">${n('error')}</b>` : '') + (n('warn') ? `<b class="warn">${n('warn')}</b>` : '') : '';
  const v = version(), vs = VERSIONS.find(x => low(x) === low(v)); $('#ver').value = vs || ''; $('#bUndo').disabled = !undo.length; $('#bRedo').disabled = !redo.length;
  const ft = (setting('fuel_type') || '').trim(); $('#ftype').value = FUEL_TYPES.includes(ft) ? ft : '';
  $('#bSave').disabled = !dirty(); $('#bSim').setAttribute('aria-pressed', simOn);
  $('#legend').hidden = !entries().length;
  if (simOn) {
    const all = nodeList().filter(x => CONSUMER.has(x.type)), k = all.filter(x => T.press.has(x.id)).length;
    $('#legend').innerHTML = `<span class="live">${k} of ${all.length} consumers fed</span><span class="key k-live"><svg viewBox="0 -7 34 14"><path class="kl" d="M0 0h34"/></svg>pressure</span><span class="key k-low"><svg viewBox="0 -7 34 14"><path class="kl" d="M0 0h34"/></svg>fuel only</span><button id="simReset" title="Every tank full, every pump and valve on, selectors on option 1">Reset switches</button><em>Click a switch to fill a tank, run a pump or engine, open a valve, or step a selector. Fuel follows the one-way lists, selector options, pump and valve DestinationLines and gravity directions; engines need pump or tank pressure. A reachability check, not the sim's flow model.</em>`;
  } else $('#legend').innerHTML = KEY('feed', 'feed') + KEY('xfer', 'into a tank') + KEY('grav', 'gravity') + KEY('ret', 'return') + '<em>Symbols after ASME Y32.10 / ISO 1219. Solid triangles mean liquid.</em>';
  $('#empty').hidden = entries().length > 0;
}
function libInfo(e) {
  if (e.type === 'trigger') return (get(e, 'Condition') || '?').replace(/_Enabled$/, '') + ' · ' + (effv(get(e, 'EffectTrue')).length + effv(get(e, 'EffectFalse')).length);
  if (e.type === 'curve') { const p = curvePts(e), t = p.map(q => +q[1]).filter(Number.isFinite); return t.length ? fmt(Math.min(...t)) + '–' + fmt(Math.max(...t)) : p.length + ' pts'; }
  return '';
}
function drawLib() {
  const q = low(libFilter);
  $('#libs').innerHTML = LIBS.map(t => {
    const L = libList(t).filter(e => !q || low(nm(e)).includes(q));
    const where = e => t === 'curve' ? 'used by ' + users(e).length + ' component(s)\nDrag onto a tank or an engine-driven pump.' : (get(e, 'Condition') || '');
    return `<section><h3>${TYPES[t].label}s<button data-new="${t}" aria-label="Add ${t}" title="Add ${t}">+</button></h3>${L.map(e => `<div class="lib ${sel.has(e.id) ? 'sel' : ''}" ${t === 'curve' ? 'draggable="true"' : ''} tabindex="0" data-lib="${e.id}" title="${esc(nm(e) + ' · ' + where(e))}"><span>${esc(nm(e))}</span><i>${esc(clip(libInfo(e), 20))}</i></div>`).join('') || (q ? '' : '<p>None</p>')}</section>`;
  }).join('');
}
function parts(f, items, ok, k) {
  return `<div class="f col"><label title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}</label><div class="parts" data-list="${k || f.k}">${items.map((r, i) => `<span class="part ${ok[i] ? '' : 'broken'}"><button class="lnk" data-go="${ok[i] ? ok[i].id : ''}">${esc(r)}</button><button data-mv="${i}" title="Move earlier" aria-label="Move ${esc(r)} earlier" ${i ? '' : 'disabled'}>◂</button><button data-rm="${i}" title="Remove" aria-label="Remove ${esc(r)}">×</button></span>`).join('')}`;
}
function plot(e) {
  const p = curvePts(e).map(q => q.map(Number)).filter(q => q.every(Number.isFinite)).sort((a, b) => a[0] - b[0]); if (p.length < 2) return '';
  const x0 = p[0][0], x1 = p[p.length - 1][0], ys = p.map(q => q[1]), y0 = Math.min(0, ...ys), y1 = Math.max(...ys), X = x => 26 + (x - x0) / (x1 - x0 || 1) * 264, Y = y => 84 - (y - y0) / (y1 - y0 || 1) * 70;
  return `<svg class="plot" viewBox="0 0 300 104"><path class="ax" d="M26 6V84H292"/><polyline points="${p.map(q => X(q[0]) + ',' + Y(q[1])).join(' ')}"/>${p.map(q => `<circle cx="${X(q[0])}" cy="${Y(q[1])}" r="2.5"/>`).join('')}<text x="22" y="12" text-anchor="end">${fmt(y1)}</text><text x="22" y="86" text-anchor="end">${fmt(y0)}</text><text x="26" y="98">${fmt(x0)}</text><text x="292" y="98" text-anchor="end">${fmt(x1)}</text></svg>`;
}
const sel_ = (attrs, opts, v, blank) => `<select ${attrs}><option value="">${blank || '—'}</option>${v && !opts.some(o => o[0] === v) ? `<option selected value="${esc(v)}">${esc(v)} (missing)</option>` : ''}${opts.map(([val, txt]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
const goBtn = t => t ? `<button data-go="${t.id}" title="Go to ${esc(nm(t))}" aria-label="Go to ${esc(nm(t))}">→</button>` : '';
function field(e, f) {
  const v = get(e, f.k) || '', id = 'f_' + f.k, lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}${f.u ? `<i>${f.u}</i>` : ''}</label>`;
  if (f.t === 'end') { const t = resolveEnd(v), o = endOptions(f.dir); return `<div class="f">${lab}<span class="ref">${sel_(`id="${id}" data-k="${f.k}" class="${v && (!t || endProblem(t, f.dir)) ? 'broken' : ''}"`, o.map(x => [x, x]), v)}${goBtn(t)}</span></div>`; }
  if (f.t === 'myline') { const t = resolve(v, ['line']), L = linesOf(e); return `<div class="f">${lab}<span class="ref">${sel_(`id="${id}" data-k="${f.k}" class="${v && (!t || !L.includes(t)) ? 'broken' : ''}"`, L.map(l => { const x = lineEnds(l), o = x.src.n === e ? x.dst.n : x.src.n; return [nm(l), (x.src.n === e ? '→ ' : '← ') + (o ? nm(o) : '?') + '  (' + nm(l) + ')']; }), v, f.req ? '—' : 'Both ways')}${goBtn(t)}</span></div>`; }
  if (f.t === 'reflist') {
    const a = listv(v), ok = a.map(r => resolve(r, f.to)), pool = linesOf(e);
    return parts(f, a, ok) + `<select data-addpart="${f.k}" aria-label="Add to ${f.k}"><option value="">Add…</option>${pool.filter(x => !a.some(r => low(r) === low(nm(x)))).map(x => `<option>${esc(nm(x))}</option>`).join('')}</select></div></div>`;
  }
  if (f.t === 'target') {
    const a = listv(v), kinds = targetKinds(e), ok = a.map(r => resolve(r, kinds)), pool = kinds.flatMap(t => entries(t)), c = condOf(e), max = c && c.t === 'tank2' ? 2 : 1;
    return parts(f, a, ok) + (a.length < max ? `<select data-addpart="${f.k}" aria-label="Add target"><option value="">Add ${c && c.t === 'junction' ? 'junction' : 'tank'}…</option>${pool.filter(x => !a.some(r => low(r) === low(nm(x)))).map(x => `<option>${esc(nm(x))}</option>`).join('')}</select>` : '') + '</div></div>';
  }
  if (f.t === 'effects') {
    const a = effv(v), ok = a.map(effTarget), opts = Object.keys(EFFECTS).flatMap(k => entries(EFFECTS[k]).flatMap(x => k === 'SetJunction' ? optsOf(x).map((_, i) => k + '.' + nm(x) + '.' + (i + 1)) : [k + '.' + nm(x)]));
    return parts(f, a.map(x => x.raw), ok) + `<select data-addpart="${f.k}" aria-label="Add effect"><option value="">Add effect…</option>${opts.filter(o => !a.some(x => low(x.raw) === low(o))).map(o => `<option>${esc(o)}</option>`).join('')}</select></div></div>`;
  }
  if (f.t === 'ref') { const t = resolve(v, f.to), o = f.to.flatMap(x => entries(x)); return `<div class="f">${lab}<span class="ref">${sel_(`id="${id}" data-k="${f.k}" class="${v && !t ? 'broken' : ''}"`, o.map(x => [nm(x), nm(x)]), v)}${goBtn(t)}</span></div>`; }
  if (f.t === 'autocond') {
    const a = v && v !== '0' ? autov(v) : { eng: '', psi: '' }, t = resolve(a.eng, ['engine']);
    return `<div class="f">${lab}<span class="ref">${sel_(`id="${id}" data-ac="eng" class="${a.eng && !t ? 'broken' : ''}" aria-label="Engine"`, entries('engine').map(x => [nm(x), nm(x)]), a.eng, 'No AUTO')}<input data-ac="psi" value="${esc(a.psi)}" placeholder="psi" aria-label="Threshold psi" style="width:60px" ${a.eng ? '' : 'disabled'}></span></div>`;
  }
  if (f.t === 'options') {
    const O = optsRaw(e), L = linesOf(e);
    return `<div class="f col"><div class="opts">${O.map((o, i) => `<div class="orow"><b title="Option ${i + 1}: FUELSYSTEM_JUNCTION_SET ${i + 1}">${i + 1}</b><div class="parts" data-opt-row="${i}">${o.map((r, j) => { const t = resolve(r, ['line']); return `<span class="part ${t && L.includes(t) ? '' : 'broken'}"><button class="lnk" data-go="${t ? t.id : ''}">${esc(r)}</button><button data-orm-line="${j}" aria-label="Remove ${esc(r)}">×</button></span>`; }).join('')}<select data-oadd="${i}" aria-label="Add a line to option ${i + 1}"><option value="">Add line…</option>${L.filter(l => !o.some(r => low(r) === low(nm(l)))).map(l => `<option>${esc(nm(l))}</option>`).join('')}</select></div><span class="row"><button data-omv="${i}" title="Move earlier" aria-label="Move option ${i + 1} earlier" ${i ? '' : 'disabled'}>▴</button><button data-orm="${i}" title="Remove option" aria-label="Remove option ${i + 1}">×</button></span></div>`).join('')}</div><div class="row"><button data-onew>Add option</button>${L.length ? '<button data-oall title="An option that opens every connected line">Add “all lines”</button>' : ''}</div>${O.length ? '' : '<p class="hint">No options: every connected line is open. Add options to make this a fuel selector.</p>'}</div>`;
  }
  if (f.t === 'curve') { const t = curveAt(v), o = entries('curve'); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${!noCurve(v) && !t ? 'broken' : ''}"><option value="">—</option>${!noCurve(v) && !t ? `<option selected value="${esc(v)}">${esc(v)} (missing)</option>` : ''}${o.map(x => `<option value="${x.index}" ${t === x ? 'selected' : ''}>${x.index}: ${esc(clip(get(x, 'Points'), 30))}</option>`).join('')}<option value="+">New curve…</option></select>${t ? `<button data-go="${t.id}" title="Go to curve" aria-label="Go to curve">→</button>` : ''}</span></div>`; }
  if (f.t === 'points') return `<div class="f col">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" spellcheck="false">${plot(e)}</div>`;
  if (f.t === 'vec3') { const a = listv(v); return `<div class="f">${lab}<span class="ref v3">${['Z', 'X', 'Y'].map((c, i) => `<input data-v3="${i}" value="${esc(a[i] || '')}" placeholder="${c}" aria-label="${c} ft" title="${c}">`).join('')}</span></div>`; }
  if (f.t === 'enum') return `<div class="f">${lab}<select id="${id}" data-k="${f.k}"><option value="">${f.def ? f.def + ' (default)' : '—'}</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option value="${o}" ${o === v ? 'selected' : ''}>${f.labels ? o + ' – ' + f.labels[o] : o}</option>`).join('')}</select></div>`;
  return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" placeholder="${esc(f.def || '')}" spellcheck="false"></div>`;
}
function settingField(f) {
  const v = setting(f.k) || '', id = 's_' + f.k, lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}</label>`;
  return `<div class="f">${lab}<select id="${id}" data-set="${f.k}"><option value="">—</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option value="${o}" ${o === v ? 'selected' : ''}>${f.labels ? o + ' – ' + f.labels[o] : o}</option>`).join('')}</select></div>`;
}
const go = (x, extra) => `<button class="lnk blk" data-go="${x.id}">${esc(nm(x))}${extra ? ` <i>${esc(extra)}</i>` : ''}</button>`;
function drawPanel() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const P = $('#panel');
  if (tab === 'issues') {
    const by = {}; for (const i of issues) (by[i.sev + '|' + i.rule] = by[i.sev + '|' + i.rule] || []).push(i);
    P.innerHTML = Object.entries(by).map(([k, a]) => { const [s, r] = k.split('|'); return `<details class="iss" ${s !== 'info' && a.length < 12 ? 'open' : ''}><summary><b class="${s}"></b>${esc(r)}<i>${a.length}</i></summary>${a.map(i => `<button data-go="${i.id || ''}">${esc(i.msg)}</button>`).join('')}</details>`; }).join('') || '<p class="hint">No problems found.</p>'; return;
  }
  if (tab === 'cfg') { const c = changes(); P.innerHTML = `<p class="hint">${c.length ? 'Lines that differ from the opened file.' : 'No changes yet.'}</p>${diffHtml(c)}<div class="row"><button data-act="copy">Copy [FUEL_SYSTEM] section</button></div>`; return; }
  const ids = [...sel], e = ids.length === 1 ? byId(ids[0]) : null;
  if (!e) {
    if (ids.length > 1) { P.innerHTML = `<p class="hint">${ids.length} selected</p><div class="row"><button data-act="del" class="danger">Delete</button><button data-act="dup">Duplicate</button></div>`; P.dataset.for = ''; return; }
    const cnt = t => entries(t).length, cap = entries('tank').reduce((t, x) => t + num(x, 'Capacity', 0), 0), un = entries('tank').reduce((t, x) => t + num(x, 'UnusableCapacity', 0), 0);
    const keep = document.activeElement && P.contains(document.activeElement) ? document.activeElement.id : '';
    P.innerHTML = `<header><span class="tag">System</span></header><div class="group">${SETTINGS.map(settingField).join('')}</div>
      <div class="group"><h4>Contents</h4><table>${ORDER.filter(cnt).map(t => `<tr><td>${TYPES[t].label}</td><td>${cnt(t)}</td></tr>`).join('')}${cnt('tank') ? `<tr><td>Total capacity</td><td>${fmt(cap)} gal</td></tr><tr><td>Usable</td><td>${fmt(cap - un)} gal</td></tr>` : ''}</table></div>
      <ul class="hint"><li>Drag from a component's outlet (right) to another component to add a line. Drop on a line to tee in through a new junction.</li><li>Right-click a line to insert a valve, pump or junction, set gravity flow or one-way ends.</li><li>A junction with Options is a fuel selector. Drag a curve from the left onto a tank or engine-driven pump.</li><li>Shift-drag to box select. Trace fuel (T) shows where fuel and pressure reach.</li></ul>`;
    P.dataset.for = ''; if (keep) { const k = document.getElementById(keep); if (k) k.focus(); } return;
  }
  const mine = issues.filter(i => i.id === e.id);
  let h = `<header><span class="tag">${label(e)}</span><label>${e.typeRaw}.<input id="idx" type="number" min="1" value="${e.index}" aria-label="Index"></label></header>`;
  if (mine.length) h += `<div class="mine">${mine.map(i => `<p><b class="${i.sev}"></b><span>${esc(i.msg.replace(nm(e) + ': ', ''))}</span></p>`).join('')}</div>`;
  for (const g of TYPES[e.type].groups) { const fs = g.f.filter(f => !f.when || f.when(e) || (e.type !== 'curve' && seg(e, f.k))); if (fs.length) h += `<div class="group">${g.title ? `<h4>${g.title}</h4>` : ''}${fs.map(f => field(e, f)).join('')}</div>`; }
  if (e.type !== 'curve') { const known = new Set(fieldsOf(e.type).map(f => low(f.k))), extra = e.segs.filter(s => s.raw == null && !known.has(low(s.key))); if (extra.length) h += `<div class="group"><h4>Other keys</h4>${extra.map(s => field(e, { k: s.key, t: 'str', d: 'Not in the SDK page for this component' })).join('')}</div>`; }
  if (simOn && isNode(e)) { const st = nodeState(T, e); h += `<div class="group"><h4>Trace</h4><p class="hint">${st === 'live' ? 'Fuel under pressure reaches it.' : st === 'low' ? 'Fuel reaches it, but no running pump or pressurised tank upstream.' : 'No fuel reaches it with the switches as set.'}</p></div>`; }
  if (isNode(e)) { const L = linesOf(e); if (L.length) h += `<div class="group"><h4>Lines</h4>${L.map(l => { const x = lineEnds(l), feeds = x.src.n === e, o = feeds ? x.dst.n : x.src.n, m = iomode(e, l), dl = destLine(e) === l; return `<button class="lnk blk" data-go="${l.id}">${feeds ? '→' : '←'} ${esc(o ? nm(o) : '?')} <i>${esc(nm(l))}${m ? ' · ' + m + '-only' : ''}${dl ? ' · destination' : ''}</i></button>`; }).join('')}</div>`; }
  if (e.type === 'curve' || e.type === 'tank' || e.type === 'pump' || e.type === 'valve' || e.type === 'junction' || e.type === 'engine') { const us = users(e).filter(x => x.type !== 'line'); if (us.length) h += `<div class="group"><h4>${e.type === 'curve' ? 'Used by' : 'Referenced by'}</h4>${us.map(x => go(x, label(x))).join('')}</div>`; }
  if (e.type === 'line') { const x = lineEnds(e), js = [x.src.n, x.dst.n].filter(n => n && (n.type === 'junction' || n.type === 'tank')); if (js.length) h += `<div class="group"><h4>One-way at tank / junction</h4>${js.map(j => `<div class="f"><label title="InputOnlyLines / OutputOnlyLines on ${esc(nm(j))}">${esc(clip(nm(j), 16))}</label><select data-jm="${j.id}"><option value="">Both ways</option><option value="in" ${iomode(j, e) === 'in' ? 'selected' : ''}>Only into ${esc(clip(nm(j), 14))}</option><option value="out" ${iomode(j, e) === 'out' ? 'selected' : ''}>Only out of ${esc(clip(nm(j), 14))}</option></select></div>`).join('')}</div>`; }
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
const DEF = { tank: { Name: 'Tank', Capacity: 100, UnusableCapacity: 1, Position: '0, 0, 0', Priority: 1 }, pump: { Name: 'BoostPump', Type: 'Electric', Pressure: 20, Index: '' },
  valve: { Name: 'Valve', OpeningTime: 1, Circuit: '' }, junction: { Name: 'Junction' }, selector: { Name: 'FuelSelector', Option: [[]] }, engine: { Name: 'Engine' }, apu: { Name: 'APU', FuelBurnRate: 30 },
  burner: { Name: 'Burner' }, line: {}, trigger: { Name: 'Trigger', Condition: 'Manual' }, curve: { Points: '0:0, 0.5:0.8, 1:1' } };
const props = t => Object.assign({}, DEF[t], DEF[t].Name ? { Name: uniqueName(DEF[t].Name) } : {}, DEF[t].Option ? { Option: [[]] } : {});
const snapG = v => Math.round(v / 10) * 10;
function makeEntry(t) { // t is a TYPES key or 'selector'
  const p = props(t);
  if (t === 'engine' || t === 'burner') p.Index = Math.max(0, ...entries(t).map(e => num(e, 'Index', 0))) + 1;
  if (t === 'engine') p.Name = uniqueName('Engine' + p.Index);
  if (t === 'tank') p.Priority = Math.max(0, ...entries('tank').map(e => num(e, 'Priority', 0))) || 1;
  return addEntry(t === 'selector' ? 'junction' : t, p);
}
function place(e, x, y) { if (x == null) { const r = cv.getBoundingClientRect(), c = toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); x = c.x; y = c.y; } const z = size(e); S.pos[e.id] = { x: snapG(x - z.w / 2), y: snapG(y - z.h / 2) }; }
function create(t, x, y) { edit(() => { const e = makeEntry(t); if (isNode(e)) place(e, x, y); sel = new Set([e.id]); tab = 'inspect'; }); }
function newLine(a, b, extra) {
  const l = addEntry('line', Object.assign({ Name: uniqueName(nm(a) + 'To' + nm(b)), Source: nm(a), Destination: nm(b) }, extra || {}));
  if (a.type === 'pump' && !get(a, 'DestinationLine')) set(a, 'DestinationLine', nm(l));
  return l;
}
function connect(a, b) { // a feeds b
  if (a === b) return;
  const why = endProblem(a, 'src') || endProblem(b, 'dst'); if (why) return toast(why.charAt(0).toUpperCase() + why.slice(1) + '.', true);
  edit(() => { const l = newLine(a, b); sel = new Set([l.id]); tab = 'inspect'; });
}
function teeInto(l, w, n, role) { // a new junction on line l at w; n joins it
  const why = endProblem(n, role); if (why) return toast(why.replace(/^./, c => c.toUpperCase()) + '.', true);
  edit(() => { const j = splitAt(l, w, 'junction'); if (role === 'src') newLine(n, j); else newLine(j, n); sel = new Set([j.id]); });
}
/* Put a new component on line l: A → l → B becomes A → l → N → l2 → B. B's references to l move to l2. */
function splitAt(l, w, t) {
  const x = lineEnds(l), A = x.src.n, B = x.dst.n, auto = A && B && nm(l) === nm(A) + 'To' + nm(B);
  const n = makeEntry(t); place(n, w.x, w.y);
  const l2 = addEntry('line', Object.assign({ Name: uniqueName(nm(n) + 'To' + (B ? nm(B) : get(l, 'Destination'))), Source: nm(n), Destination: get(l, 'Destination') }, get(l, 'GravityBasedFuelFlow') ? { GravityBasedFuelFlow: get(l, 'GravityBasedFuelFlow') } : {}));
  if (B) mapRefs(l, () => nm(l2), [B]);
  set(l, 'Destination', nm(n));
  if (auto) rename(l, uniqueName(nm(A) + 'To' + nm(n)));
  if (t === 'pump') set(n, 'DestinationLine', nm(l2));
  return n;
}
function dropOn(lib, target) {
  if (!target) return;
  if (lib.type === 'curve' && (target.type === 'tank' || target.type === 'pump')) return edit(() => { set(target, 'PressureCurve', lib.index); if (target.type === 'pump') set(target, 'Type', 'EngineDriven'); sel = new Set([target.id]); });
  toast('A curve goes on a tank or an engine-driven pump.', true);
}
const swapLine = e => edit(() => { const a = get(e, 'Source') || '', b = get(e, 'Destination') || ''; set(e, 'Source', b); set(e, 'Destination', a); });
function delSel() { if (!sel.size) return; const n = sel.size; edit(() => { [...sel].map(byId).filter(Boolean).forEach(removeEntry); sel.clear(); }); toast('Deleted ' + n + '. Ctrl+Z brings it back.'); }
function dupSel() {
  const src = [...sel].map(byId).filter(e => e && e.type !== 'line'); if (!src.length) return;
  edit(() => { sel = new Set(src.map(e => { if (e.type === 'curve') return addEntry('curve', { Points: get(e, 'Points') }).id; const p = {}; e.segs.forEach(s => { if (s.raw == null && !MULTI.has(low(s.key))) p[s.key] = s.flag ? true : s.value; }); if (e.type === 'junction') p.Option = optsRaw(e).map(() => []); if (p.Name) p.Name = uniqueName(nm(e)); delete p.DestinationLine; delete p.InputOnlyLines; delete p.OutputOnlyLines; const n = addEntry(e.type, p); if (S.pos[e.id]) S.pos[n.id] = { x: S.pos[e.id].x + 30, y: S.pos[e.id].y + 70 }; return n.id; })); });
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
  if (!hasSection()) toast(name + ' has no [FUEL_SYSTEM] section. One is added with the first component.');
  if (h) rememberTabs(); return true;
}
async function openFile() {
  try {
    if (window.showOpenFilePicker) { const hs = await showOpenFilePicker({ multiple: true, types: [{ description: 'flight_model.cfg', accept: { 'text/plain': ['.cfg'] } }] }); for (const h of hs) await openHandle(h); }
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
function idb(op, v, k = 'last') { return new Promise(res => { try { const r = indexedDB.open('msfsFuel', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onerror = () => res(null); r.onsuccess = () => { try { const t = r.result.transaction('h', 'readwrite').objectStore('h'), q = op === 'put' ? t.put(v, k) : t.get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } }; } catch (_) { res(null); } }); }
function exportLayout() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ file: S.name, layout: layoutOf() }, null, 1)], { type: 'application/json' })); a.download = S.name.replace(/\.cfg$/i, '') + '.fuel-layout.json'; a.click(); }

/* ===== Canvas input ===== */
const cv = $('#canvas'), toWorld = ev => { const r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k }; };
const hitEl = ev => document.elementFromPoint(ev.clientX, ev.clientY);
const hitEntry = ev => { const el = hitEl(ev), g = el && el.closest('[data-id]'); return g ? byId(+g.dataset.id) : null; };
cv.addEventListener('wheel', ev => { ev.preventDefault(); const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, k = Math.max(0.08, Math.min(3, view.k * Math.exp(-ev.deltaY * 0.0015))); view.x = mx - (mx - view.x) * k / view.k; view.y = my - (my - view.y) * k / view.k; view.k = k; setView(); }, { passive: false });
let raf = 0; const redrawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
function portPoint(e, role) { const p = S.pos[e.id], z = size(e); if (isDot(e)) return { x: p.x + 7, y: p.y + 7, d: 1 }; return { x: p.x + (role === 'src' ? z.w : 0), y: p.y + z.h / 2, d: role === 'src' ? 1 : -1 }; }
const flip = id => { const e = byId(id); simSw.set(key(e), !isOn(e)); refresh(); };
const stepOpt = id => { const j = byId(id), n = optsOf(j).length; if (n) simSw.set(key(j), optOf(j) % n + 1); refresh(); };
cv.addEventListener('pointerdown', ev => {
  hideMenu(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (!S || ev.button > 1) return; const sw = ev.target.closest('[data-sw]'), so = ev.target.closest('[data-opt]'), port = ev.target.closest('[data-port]'), g = ev.target.closest('[data-id]'), w0 = toWorld(ev), p0 = { x: ev.clientX, y: ev.clientY };
  const e = g && byId(+g.dataset.id);
  if (sw) return flip(+sw.dataset.sw);
  if (so) return stepOpt(+so.dataset.opt);
  let mode = 'pan', start, moved = false;
  if (ev.button === 0 && port && e) mode = 'wire';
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
  ev.preventDefault(); if (!S) return; const e = hitEntry(ev), w = toWorld(ev), items = [];
  if (e && !sel.has(e.id)) { sel = new Set([e.id]); refresh(); }
  if (e && e.type === 'line') {
    const x = lineEnds(e), gr = num(e, 'GravityBasedFuelFlow', 0);
    items.push(['Swap direction', () => swapLine(e)]);
    for (const [lab, t] of [['valve', 'valve'], ['boost pump', 'pump'], ['junction', 'junction'], ['fuel selector', 'selector']]) items.push(['Insert ' + lab + ' here', () => edit(() => { sel = new Set([splitAt(e, w, t).id]); tab = 'inspect'; })]);
    items.push([gr ? 'Remove gravity flow' : 'Make gravity line (300 gal/h)', () => edit(() => set(e, 'GravityBasedFuelFlow', gr ? '' : 300))]);
    for (const j of [x.src.n, x.dst.n].filter(n => n && (n.type === 'junction' || n.type === 'tank'))) { const m = iomode(j, e); for (const [v, t] of [['in', 'Only into '], ['out', 'Only out of '], ['', 'Both ways at ']]) if (m !== v) items.push([t + nm(j), () => edit(() => setIomode(j, e, v))]); }
  } else if (e) {
    items.push(['Duplicate', dupSel], ['Disconnect all lines', () => edit(() => linesOf(e).slice().forEach(removeEntry))]);
    if (e.type === 'junction' && linesOf(e).length) items.push([isSel(e) ? 'Add option with every line' : 'Make it a selector', () => edit(() => setOpts(e, [...optsRaw(e), linesOf(e).map(nm)]))]);
    if (e.type === 'junction' && isSel(e)) items.push(['Remove all options', () => edit(() => setOpts(e, []))]);
  }
  if (e) items.push(['Delete', delSel]); else PALETTE.forEach(t => items.push(['Add ' + (t === 'selector' ? 'fuel selector' : TYPES[t].label.toLowerCase()), () => create(t, w.x, w.y)]));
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
$('#panel').addEventListener('click', ev => {
  const e = panelEntry(); if (!e) return;
  const on = ev.target.closest('[data-onew]'), oa = ev.target.closest('[data-oall]'), orm = ev.target.closest('[data-orm]'), omv = ev.target.closest('[data-omv]'), orl = ev.target.closest('[data-orm-line]');
  if (on || oa || orm || omv || orl) return edit(() => {
    const O = optsRaw(e);
    if (on) O.push([]); else if (oa) O.push(linesOf(e).map(nm)); else if (orm) O.splice(+orm.dataset.orm, 1);
    else if (omv) { const i = +omv.dataset.omv; [O[i - 1], O[i]] = [O[i], O[i - 1]]; }
    else { const i = +orl.closest('[data-opt-row]').dataset.optRow; O[i].splice(+orl.dataset.ormLine, 1); }
    setOpts(e, O);
  });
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
    else if (el.dataset.jm) setIomode(byId(+el.dataset.jm), e, el.value);
    else if (el.dataset.oadd != null) { const O = optsRaw(e); if (el.value) { O[+el.dataset.oadd].push(el.value); setOpts(e, O); } }
    else if (el.dataset.ac) { const P = $('#panel'), eng = P.querySelector('[data-ac="eng"]').value, psi = P.querySelector('[data-ac="psi"]').value.trim(); set(e, 'AutoCondition', eng ? eng + '.' + (psi || '5') : ''); }
    else if (el.dataset.v3 != null) { const a = [...$('#panel').querySelectorAll('[data-v3]')].map(x => x.value.trim() || '0'); set(e, 'Position', a.join(', ')); }
    else if (el.dataset.addpart) { const k = el.dataset.addpart; if (el.value) set(e, k, [...listv(get(e, k)), el.value].join(', ')); }
    else if (el.dataset.k === 'Name') msg = rename(e, el.value);
    else if (el.dataset.k === 'PressureCurve' && el.value === '+') { const c = addEntry('curve', props('curve')); set(e, 'PressureCurve', c.index); }
    else if (el.dataset.k) set(e, el.dataset.k, el.value);
  });
  if (msg) toast(msg, true);
});
async function loadExample(k) { const t = EXAMPLES[k]; if (t) await load_('example-' + k + '.cfg', new TextEncoder().encode(t.replace(/\n/g, '\r\n') + '\r\n'), null, 0, EXNAME[k]); }
const act = { bNew: blankTab, bOpen: openFile, bSave: () => saveFile(false), bSaveAs: () => saveFile(true), bUndo: doUndo, bRedo: doRedo, bFit: () => fit(), bLayout: () => { edit(autoLayout); fit(); }, bSim: () => { simOn = !simOn; refresh(); }, bLayOut: exportLayout, bLayIn: () => $('#pickLay').click(), bTheme: () => { const d = document.documentElement, n = d.dataset.theme === 'light' ? 'dark' : 'light'; d.dataset.theme = n; store.set('theme', n); } };
for (const k in act) $('#' + k).addEventListener('click', act[k]);
$('#ver').addEventListener('change', ev => { if (ev.target.value) edit(() => setVersion(ev.target.value)); });
$('#ftype').addEventListener('change', ev => { if (ev.target.value) edit(() => setSetting('fuel_type', ev.target.value)); });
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

/* ===== Starter examples (written for this editor, following the SDK's documented keys) ===== */
const EXNAME = { piston: 'Single piston', twinjet: 'Twin jet', fighter: 'Fighter, drop tanks' };
const EXAMPLES = {
  piston: `[FUEL_SYSTEM]
Version = 8
fuel_type = 1
Engine.1 = Name:Engine #Index:1
Tank.1 = Name:LeftTank #Capacity:28 #UnusableCapacity:1.5 #Position:-3.5, -3, 3 #Priority:1 #OutputOnlyLines:LeftTankToSelector
Tank.2 = Name:RightTank #Capacity:28 #UnusableCapacity:1.5 #Position:-3.5, 3, 3 #Priority:1 #OutputOnlyLines:RightTankToSelector
Tank.3 = Name:Header #Capacity:1.5 #UnusableCapacity:0 #Position:0, 0, 0 #Priority:0 #BlocksPressure:False #InputOnlyLines:SelectorToHeader, EngineToHeader #OutputOnlyLines:HeaderToBoostPump
Line.1 = Name:LeftTankToSelector #Source:LeftTank #Destination:FuelSelector #GravityBasedFuelFlow:60
Line.2 = Name:RightTankToSelector #Source:RightTank #Destination:FuelSelector #GravityBasedFuelFlow:60
Line.3 = Name:SelectorToHeader #Source:FuelSelector #Destination:Header #GravityBasedFuelFlow:60
Line.4 = Name:HeaderToBoostPump #Source:Header #Destination:BoostPump
Line.5 = Name:BoostPumpToShutoffValve #Source:BoostPump #Destination:ShutoffValve
Line.6 = Name:ShutoffValveToEngineDrivenPump #Source:ShutoffValve #Destination:EngineDrivenPump
Line.7 = Name:EngineDrivenPumpToEngine #Source:EngineDrivenPump #Destination:Engine
Line.8 = Name:EngineToHeader #Source:Engine #Destination:Header ; return line
Junction.1 = Name:FuelSelector #Option:LeftTankToSelector, SelectorToHeader #Option:LeftTankToSelector, RightTankToSelector, SelectorToHeader #Option:RightTankToSelector, SelectorToHeader #InputOnlyLines:LeftTankToSelector, RightTankToSelector #OutputOnlyLines:SelectorToHeader
Valve.1 = Name:ShutoffValve #DestinationLine:ShutoffValveToEngineDrivenPump #OpeningTime:0.5 #Circuit:cFuelShutoff
Pump.1 = Name:BoostPump #Type:Electric #Pressure:25 #DestinationLine:BoostPumpToShutoffValve #Index:cBoostPump #TankFuelRequired:Header
Pump.2 = Name:EngineDrivenPump #Type:EngineDriven #Pressure:25 #PressureCurve:1 #DestinationLine:EngineDrivenPumpToEngine #Index:1
Trigger.1 = Name:AutoStart #Condition:Autostart_Enabled #EffectTrue:StartPump.BoostPump, OpenValve.ShutoffValve, SetJunction.FuelSelector.2
Trigger.2 = Name:AutoShutdown #Condition:Autoshutdown_Enabled #EffectTrue:StopPump.BoostPump, CloseValve.ShutoffValve
Curve.1 = 0:0, 0.2:0.5, 0.6:0.8, 1:1`,
  twinjet: `[FUEL_SYSTEM]
Version = 8
fuel_type = 2
APU.1 = Name:APU #FuelBurnRate:30
Engine.1 = Name:Engine1 #Index:1
Engine.2 = Name:Engine2 #Index:2
Tank.1 = Name:Center #Capacity:4300 #UnusableCapacity:10 #Position:-6, 0, 1 #Priority:1 #OutputOnlyLines:CenterToPumpCL, CenterToPumpCR
Tank.2 = Name:LeftMain #Capacity:1300 #UnusableCapacity:5 #Position:-8, -12, 2 #Priority:2 #OutputOnlyLines:LeftMainToPumpL1, LeftMainToPumpL2
Tank.3 = Name:RightMain #Capacity:1300 #UnusableCapacity:5 #Position:-8, 12, 2 #Priority:2 #OutputOnlyLines:RightMainToPumpR1, RightMainToPumpR2
Line.1 = Name:CenterToPumpCL #Source:Center #Destination:PumpCL
Line.2 = Name:CenterToPumpCR #Source:Center #Destination:PumpCR
Line.3 = Name:LeftMainToPumpL1 #Source:LeftMain #Destination:PumpL1
Line.4 = Name:LeftMainToPumpL2 #Source:LeftMain #Destination:PumpL2
Line.5 = Name:RightMainToPumpR1 #Source:RightMain #Destination:PumpR1
Line.6 = Name:RightMainToPumpR2 #Source:RightMain #Destination:PumpR2
Line.7 = Name:PumpCLToLeftManifold #Source:PumpCL #Destination:LeftManifold
Line.8 = Name:PumpL1ToLeftManifold #Source:PumpL1 #Destination:LeftManifold
Line.9 = Name:PumpL2ToLeftManifold #Source:PumpL2 #Destination:LeftManifold
Line.10 = Name:PumpCRToRightManifold #Source:PumpCR #Destination:RightManifold
Line.11 = Name:PumpR1ToRightManifold #Source:PumpR1 #Destination:RightManifold
Line.12 = Name:PumpR2ToRightManifold #Source:PumpR2 #Destination:RightManifold
Line.13 = Name:LeftManifoldToCrossfeedValve #Source:LeftManifold #Destination:CrossfeedValve
Line.14 = Name:CrossfeedValveToRightManifold #Source:CrossfeedValve #Destination:RightManifold
Line.15 = Name:LeftManifoldToSparValve1 #Source:LeftManifold #Destination:SparValve1
Line.16 = Name:SparValve1ToEDP1 #Source:SparValve1 #Destination:EDP1
Line.17 = Name:EDP1ToEngine1 #Source:EDP1 #Destination:Engine1
Line.18 = Name:RightManifoldToSparValve2 #Source:RightManifold #Destination:SparValve2
Line.19 = Name:SparValve2ToEDP2 #Source:SparValve2 #Destination:EDP2
Line.20 = Name:EDP2ToEngine2 #Source:EDP2 #Destination:Engine2
Line.21 = Name:LeftManifoldToAPUValve #Source:LeftManifold #Destination:APUValve
Line.22 = Name:APUValveToAPU #Source:APUValve #Destination:APU
Junction.1 = Name:LeftManifold #InputOnlyLines:PumpCLToLeftManifold, PumpL1ToLeftManifold, PumpL2ToLeftManifold #OutputOnlyLines:LeftManifoldToSparValve1, LeftManifoldToAPUValve
Junction.2 = Name:RightManifold #InputOnlyLines:PumpCRToRightManifold, PumpR1ToRightManifold, PumpR2ToRightManifold #OutputOnlyLines:RightManifoldToSparValve2
Valve.1 = Name:CrossfeedValve #OpeningTime:3 #Circuit:cCrossfeed
Valve.2 = Name:SparValve1 #DestinationLine:SparValve1ToEDP1 #OpeningTime:2 #Circuit:cSparValve1
Valve.3 = Name:SparValve2 #DestinationLine:SparValve2ToEDP2 #OpeningTime:2 #Circuit:cSparValve2
Valve.4 = Name:APUValve #DestinationLine:APUValveToAPU #OpeningTime:2 #Circuit:cAPUFuelValve
Pump.1 = Name:PumpCL #Type:Electric #Pressure:23 #DestinationLine:PumpCLToLeftManifold #Index:cPumpCL #TankFuelRequired:Center
Pump.2 = Name:PumpCR #Type:Electric #Pressure:23 #DestinationLine:PumpCRToRightManifold #Index:cPumpCR #TankFuelRequired:Center
Pump.3 = Name:PumpL1 #Type:Electric #Pressure:10 #DestinationLine:PumpL1ToLeftManifold #Index:cPumpL1 #TankFuelRequired:LeftMain
Pump.4 = Name:PumpL2 #Type:Electric #Pressure:10 #DestinationLine:PumpL2ToLeftManifold #Index:cPumpL2 #TankFuelRequired:LeftMain
Pump.5 = Name:PumpR1 #Type:Electric #Pressure:10 #DestinationLine:PumpR1ToRightManifold #Index:cPumpR1 #TankFuelRequired:RightMain
Pump.6 = Name:PumpR2 #Type:Electric #Pressure:10 #DestinationLine:PumpR2ToRightManifold #Index:cPumpR2 #TankFuelRequired:RightMain
Pump.7 = Name:EDP1 #Type:EngineDriven #Pressure:30 #PressureCurve:1 #DestinationLine:EDP1ToEngine1 #Index:1
Pump.8 = Name:EDP2 #Type:EngineDriven #Pressure:30 #PressureCurve:1 #DestinationLine:EDP2ToEngine2 #Index:2
Trigger.1 = Name:AutoStart #Condition:Autostart_Enabled #EffectTrue:OpenValve.SparValve1, OpenValve.SparValve2, StartPump.PumpL1, StartPump.PumpL2, StartPump.PumpR1, StartPump.PumpR2, StartPump.PumpCL, StartPump.PumpCR
Trigger.2 = Name:AutoShutdown #Condition:Autoshutdown_Enabled #EffectTrue:CloseValve.SparValve1, CloseValve.SparValve2, StopPump.PumpL1, StopPump.PumpL2, StopPump.PumpR1, StopPump.PumpR2, StopPump.PumpCL, StopPump.PumpCR
Trigger.3 = Name:CenterEmpty #Condition:TankQuantityBelow #Target:Center #Threshold:10 #DelayTrue:5 #EffectTrue:StopPump.PumpCL, StopPump.PumpCR
Curve.1 = 0:0, 0.2:0.6, 0.6:0.9, 1:1`,
  fighter: `[FUEL_SYSTEM]
Version = 8
fuel_type = 2
Engine.1 = Name:LeftEngine #Index:1
Engine.2 = Name:RightEngine #Index:2
Tank.1 = Name:LeftDropTank #Capacity:300 #UnusableCapacity:0 #Position:-2, -9, -2 #Priority:1 #DropTimer:2 #PressureCurve:1 #OutputOnlyLines:LeftDropToExtJunction
Tank.2 = Name:RightDropTank #Capacity:300 #UnusableCapacity:0 #Position:-2, 9, -2 #Priority:1 #DropTimer:2 #PressureCurve:1 #OutputOnlyLines:RightDropToExtJunction
Tank.3 = Name:LeftWing #Capacity:310 #UnusableCapacity:1 #Position:-6, -8, 0 #Priority:2 #OutputOnlyLines:LeftWingToWingJunction
Tank.4 = Name:RightWing #Capacity:310 #UnusableCapacity:1 #Position:-6, 8, 0 #Priority:2 #OutputOnlyLines:RightWingToWingJunction
Tank.5 = Name:FeedTank #Capacity:200 #UnusableCapacity:2 #Position:-4, 0, 0 #Priority:4 #BlocksPressure:False #InputOnlyLines:ExtTransferValveToFeedTank, WingTransferValveToFeedTank #OutputOnlyLines:FeedTankToBoostPumpL, FeedTankToBoostPumpR
Line.1 = Name:LeftDropToExtJunction #Source:LeftDropTank #Destination:ExtJunction
Line.2 = Name:RightDropToExtJunction #Source:RightDropTank #Destination:ExtJunction
Line.3 = Name:ExtJunctionToExtTransferValve #Source:ExtJunction #Destination:ExtTransferValve
Line.4 = Name:ExtTransferValveToFeedTank #Source:ExtTransferValve #Destination:FeedTank
Line.5 = Name:LeftWingToWingJunction #Source:LeftWing #Destination:WingJunction #GravityBasedFuelFlow:400
Line.6 = Name:RightWingToWingJunction #Source:RightWing #Destination:WingJunction #GravityBasedFuelFlow:400
Line.7 = Name:WingJunctionToWingTransferValve #Source:WingJunction #Destination:WingTransferValve #GravityBasedFuelFlow:800
Line.8 = Name:WingTransferValveToFeedTank #Source:WingTransferValve #Destination:FeedTank #GravityBasedFuelFlow:800
Line.9 = Name:FeedTankToBoostPumpL #Source:FeedTank #Destination:BoostPumpL
Line.10 = Name:FeedTankToBoostPumpR #Source:FeedTank #Destination:BoostPumpR
Line.11 = Name:BoostPumpLToFeedManifold #Source:BoostPumpL #Destination:FeedManifold
Line.12 = Name:BoostPumpRToFeedManifold #Source:BoostPumpR #Destination:FeedManifold
Line.13 = Name:FeedManifoldToLeftShutoff #Source:FeedManifold #Destination:LeftShutoff
Line.14 = Name:FeedManifoldToRightShutoff #Source:FeedManifold #Destination:RightShutoff
Line.15 = Name:LeftShutoffToLeftMainPump #Source:LeftShutoff #Destination:LeftMainPump
Line.16 = Name:RightShutoffToRightMainPump #Source:RightShutoff #Destination:RightMainPump
Line.17 = Name:LeftMainPumpToLeftEngine #Source:LeftMainPump #Destination:LeftEngine
Line.18 = Name:RightMainPumpToRightEngine #Source:RightMainPump #Destination:RightEngine
Junction.1 = Name:ExtJunction #InputOnlyLines:LeftDropToExtJunction, RightDropToExtJunction #OutputOnlyLines:ExtJunctionToExtTransferValve
Junction.2 = Name:WingJunction #InputOnlyLines:LeftWingToWingJunction, RightWingToWingJunction #OutputOnlyLines:WingJunctionToWingTransferValve
Junction.3 = Name:FeedManifold #InputOnlyLines:BoostPumpLToFeedManifold, BoostPumpRToFeedManifold #OutputOnlyLines:FeedManifoldToLeftShutoff, FeedManifoldToRightShutoff
Valve.1 = Name:ExtTransferValve #DestinationLine:ExtTransferValveToFeedTank #OpeningTime:1 #Circuit:cExtTransferValve
Valve.2 = Name:WingTransferValve #DestinationLine:WingTransferValveToFeedTank #OpeningTime:1 #Circuit:cWingTransferValve
Valve.3 = Name:LeftShutoff #DestinationLine:LeftShutoffToLeftMainPump #OpeningTime:0.5 #Circuit:cLeftShutoff
Valve.4 = Name:RightShutoff #DestinationLine:RightShutoffToRightMainPump #OpeningTime:0.5 #Circuit:cRightShutoff
Pump.1 = Name:BoostPumpL #Type:Electric #Pressure:15 #DestinationLine:BoostPumpLToFeedManifold #Index:cBoostPumpL #TankFuelRequired:FeedTank #AutoCondition:LeftEngine.8
Pump.2 = Name:BoostPumpR #Type:Electric #Pressure:15 #DestinationLine:BoostPumpRToFeedManifold #Index:cBoostPumpR #TankFuelRequired:FeedTank #AutoCondition:RightEngine.8
Pump.3 = Name:LeftMainPump #Type:EngineDriven #Pressure:60 #PressureCurve:2 #DestinationLine:LeftMainPumpToLeftEngine #Index:1
Pump.4 = Name:RightMainPump #Type:EngineDriven #Pressure:60 #PressureCurve:2 #DestinationLine:RightMainPumpToRightEngine #Index:2
Trigger.1 = Name:AutoStart #Condition:Autostart_Enabled #EffectTrue:OpenValve.LeftShutoff, OpenValve.RightShutoff, OpenValve.ExtTransferValve, StartPump.BoostPumpL, StartPump.BoostPumpR
Trigger.2 = Name:AutoShutdown #Condition:Autoshutdown_Enabled #EffectTrue:CloseValve.LeftShutoff, CloseValve.RightShutoff, StopPump.BoostPumpL, StopPump.BoostPumpR
Trigger.3 = Name:DropTanksEmpty #Condition:TankQuantityBelow #Target:LeftDropTank #Threshold:1 #DelayTrue:2 #EffectTrue:CloseValve.ExtTransferValve, OpenValve.WingTransferValve
Trigger.4 = Name:WingImbalance #Condition:TankAbsImbalanceAbove #Target:LeftWing, RightWing #Threshold:50 #EffectTrue:CloseValve.WingTransferValve #EffectFalse:OpenValve.WingTransferValve
Curve.1 = 0:5, 1:5
Curve.2 = 0:0, 0.3:0.7, 1:1`
};

/* ===== Start ===== */
document.documentElement.dataset.theme = store.get('theme', 'dark');
$('#palette').innerHTML = PALETTE.map(t => { const l = t === 'selector' ? 'Selector' : TYPES[t].label; return `<button draggable="true" data-pal="${t}" class="${t}" title="${esc(t === 'selector' ? 'Fuel selector: a junction with options' : l)}"><svg viewBox="-22 -22 44 44"><g class="sym">${SYM[t](null)}</g></svg>${l}</button>`; }).join('');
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
