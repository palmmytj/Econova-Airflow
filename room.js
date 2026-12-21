// จำลองลมในห้อง 3D: ผังห้อง (กรอกเอง/PDF เป็นพื้นหลัง) + ตัวคำนวณสนามความเร็วแบบ projection + แสดงผลด้วย three.js
(() => {
'use strict';
const AF = window.AF, $ = id => document.getElementById(id);
const CFM = 0.000471947;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f1 = (x, d = 1) => isFinite(x) ? (+x).toLocaleString('en-US', {maximumFractionDigits: d, minimumFractionDigits: d}) : '–';
const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const TYPES = {
  sq: {n: 'หน้ากากสี่เหลี่ยมฝ้า (Square ceiling diffuser)', mount: 'ceil', free: 0.3, K: 2.5, blow: 1, sizes: ['225x225', '300x300', '375x375', '450x450', '525x525', '600x600']},
  round: {n: 'หน้ากากกลมฝ้า (Round ceiling diffuser)', mount: 'ceil', free: 0.3, K: 2.2, sizes: ['Ø200', 'Ø250', 'Ø300', 'Ø350', 'Ø400', 'Ø500']},
  swirl: {n: 'Swirl diffuser (ลมหมุนวน)', mount: 'ceil', free: 0.25, K: 1.0, vf: 0.45, sizes: ['400x400', '500x500', '600x600', 'Ø400', 'Ø600']},
  slot: {n: 'Linear slot diffuser (สล็อต)', mount: 'ceil', K: 1.5, slot: 1},
  hepa: {n: 'HEPA / Laminar flow (ลงตรง)', mount: 'ceil', free: 0.85, K: 2.0, down: 1, sizes: ['600x600', '600x1200', '1200x600', '1200x1200', '1200x1800']},
  perf: {n: 'Perforated (หน้ากากรูพรุน ลงตรง)', mount: 'ceil', free: 0.25, K: 1.2, down: 1, sizes: ['300x300', '450x450', '600x600']},
  grille: {n: 'Supply grille ติดผนัง (Double deflection)', mount: 'wall', free: 0.7, K: 2.6, sizes: ['200x100', '300x150', '400x200', '600x200', '800x300', '1000x300']},
  nozzle: {n: 'Jet nozzle ติดผนัง (พ่นไกล)', mount: 'wall', free: 1, K: 3.2, sizes: ['Ø100', 'Ø160', 'Ø200', 'Ø250', 'Ø315']}
};
const RSIZES = ['300x150', '300x300', '450x300', '600x300', '600x600', '900x300', '1200x300'];
const parseSize = s => { s = String(s || ''); if (s[0] === 'Ø') { const d = +s.slice(1) / 1000; return d > 0 ? {w: d, d, round: 1} : null; } const m = s.split('x').map(Number); return m.length === 2 && m[0] > 0 && m[1] > 0 ? {w: m[0] / 1000, d: m[1] / 1000} : null; };
const kindOf = it => TYPES[it.kind] ? it.kind : (it.mode === 'down' ? 'hepa' : 'sq');
const isWall = it => (it.t === 'ret' && (it.pos === 'low' || it.pos === 'high')) || (it.t === 'sup' && TYPES[kindOf(it)].mount === 'wall');
const exRoom = () => ({W: 8, L: 6, H: 3, th: {ts: 14, tset: 25, people: 6, light: 12, env: 4000}, items: [
  {id: 's1', t: 'sup', kind: 'hepa', size: '1200x600', x: 2, z: 1.6, w: 1.2, d: 0.6, cfm: 450, term: '', ts: ''},
  {id: 's2', t: 'sup', kind: 'hepa', size: '1200x600', x: 6, z: 1.6, w: 1.2, d: 0.6, cfm: 450, term: '', ts: ''},
  {id: 's3', t: 'sup', kind: 'sq', size: '600x600', x: 2, z: 4.4, w: 0.6, d: 0.6, cfm: 450, blow: 'xXzZ', term: '', ts: ''},
  {id: 's4', t: 'sup', kind: 'grille', size: '600x200', x: 8, z: 4.4, w: 0.6, hg: 0.2, my: 2.6, cfm: 300, term: '', ts: ''},
  {id: 'r1', t: 'ret', size: '1200x300', x: 0, z: 3, w: 1.2, d: 0.3, hg: 0.3, pos: 'low', cfm: 0},
  {id: 'r2', t: 'ret', size: '600x600', x: 5, z: 3, w: 0.6, d: 0.6, hg: 0.3, pos: 'ceil', cfm: 0},
  {id: 'o1', t: 'obs', x: 4, z: 3, w: 1.6, d: 0.8, h: 0.9, q: 2500}
]});
const room = () => { const s = AF.S; if (!s.room || !Array.isArray(s.room.items)) s.room = exRoom(); if (!s.room.th) s.room.th = {ts: 14, tset: 25, people: 0, light: 10, env: 0}; return s.room; };
const save = () => AF.changed();

// ---------- ผัง 2D ----------
const cv = $('plan'), ctx = cv.getContext('2d');
let view = {s: 50, ox: 12, oy: 12}, tool = 'sel', sel = null, pend = [], drag = null, pdfImg = null, scalePts = null;
const HINT = {
  sel: 'แตะรายการเพื่อแก้ค่า ลากเพื่อย้าย ลากที่ว่างเพื่อเลื่อนผัง',
  sup: 'แตะบนผังตรงตำแหน่งหัวจ่าย',
  ret: 'แตะตำแหน่งช่องลมกลับ ถ้าแตะใกล้ผนังจะเป็นช่องลมกลับระดับต่ำ (low return) ถ้าแตะกลางห้องจะเป็นช่องบนฝ้า',
  obs: 'แตะมุมแรก แล้วแตะมุมตรงข้ามของสิ่งกีดขวาง (โต๊ะ ตู้ เครื่องจักร)',
  room: 'แตะมุมห้องมุมแรก แล้วแตะมุมตรงข้าม (ห้องสี่เหลี่ยม)',
  scale: 'แตะจุดหัว-ท้ายของเส้นบอกระยะที่รู้ความยาวในแบบ แล้วใส่ระยะจริง'
};
const toWorld = e => { const b = cv.getBoundingClientRect(); return {x: (e.clientX - b.left - view.ox) / view.s, z: (e.clientY - b.top - view.oy) / view.s}; };
const sx = x => x * view.s + view.ox, sz = z => z * view.s + view.oy;
const snap = v => Math.round(v * 20) / 20;

function snapWall(it) { const r = room(), wl = nearestWall(it, r); if (wl === 'x0') it.x = 0; if (wl === 'x1') it.x = r.W; if (wl === 'z0') it.z = 0; if (wl === 'z1') it.z = r.L; }
function nearestWall(it, r) {
  const c = [[Math.abs(it.x), 'x0'], [Math.abs(r.W - it.x), 'x1'], [Math.abs(it.z), 'z0'], [Math.abs(r.L - it.z), 'z1']];
  c.sort((a, b) => a[0] - b[0]); return c[0][1];
}
// สี่เหลี่ยมบนผังของแต่ละรายการ [x0,z0,x1,z1]
function rectOf(it, r) {
  if (isWall(it)) {
    const wl = nearestWall(it, r), t = 0.18, hw = it.w / 2;
    if (wl === 'x0') return [0, it.z - hw, t, it.z + hw];
    if (wl === 'x1') return [r.W - t, it.z - hw, r.W, it.z + hw];
    if (wl === 'z0') return [it.x - hw, 0, it.x + hw, t];
    return [it.x - hw, r.L - t, it.x + hw, r.L];
  }
  return [it.x - it.w / 2, it.z - it.d / 2, it.x + it.w / 2, it.z + it.d / 2];
}

function fit() {
  const r = room(), w = cv.clientWidth, h = cv.clientHeight;
  let x0 = -0.3, z0 = -0.3, x1 = r.W + 0.3, z1 = r.L + 0.3;
  if (pdfImg && r.pdf) { const p = r.pdf; x0 = Math.min(x0, -p.ox / p.sc); z0 = Math.min(z0, -p.oy / p.sc); x1 = Math.max(x1, (pdfImg.width - p.ox) / p.sc); z1 = Math.max(z1, (pdfImg.height - p.oy) / p.sc); }
  const s = Math.min((w - 16) / (x1 - x0), (h - 16) / (z1 - z0));
  view = {s, ox: (w - (x1 - x0) * s) / 2 - x0 * s, oy: (h - (z1 - z0) * s) / 2 - z0 * s};
  draw();
}
function sizeCanvas() {
  const w = cv.clientWidth, h = Math.round(Math.min(560, Math.max(300, w * 0.72))), dpr = Math.min(2, devicePixelRatio || 1);
  cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const probe = document.createElement('i'); probe.hidden = true; document.body.appendChild(probe);
const css = n => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color || '#000'; };

function draw() {
  const r = room(), w = cv.clientWidth, h = cv.clientHeight, ink = css('--ink'), mut = css('--mut');
  ctx.clearRect(0, 0, w, h);
  if (pdfImg && r.pdf) { ctx.globalAlpha = 0.55; ctx.drawImage(pdfImg, sx(-r.pdf.ox / r.pdf.sc), sz(-r.pdf.oy / r.pdf.sc), pdfImg.width / r.pdf.sc * view.s, pdfImg.height / r.pdf.sc * view.s); ctx.globalAlpha = 1; }
  // ตาราง 1 ม.
  ctx.strokeStyle = mut; ctx.globalAlpha = 0.18; ctx.lineWidth = 1; ctx.beginPath();
  for (let x = 1; x < r.W; x++) { ctx.moveTo(sx(x), sz(0)); ctx.lineTo(sx(x), sz(r.L)); }
  for (let z = 1; z < r.L; z++) { ctx.moveTo(sx(0), sz(z)); ctx.lineTo(sx(r.W), sz(z)); }
  ctx.stroke(); ctx.globalAlpha = 1;
  ctx.strokeStyle = ink; ctx.lineWidth = 2.5; ctx.strokeRect(sx(0), sz(0), r.W * view.s, r.L * view.s);
  ctx.font = '12px Inter, sans-serif'; ctx.fillStyle = mut;
  ctx.fillText(`${f1(r.W)} × ${f1(r.L)} m · สูง ${f1(r.H)} m`, sx(0), sz(0) - 6);
  const order = [...r.items].sort((a, b) => (a.t === 'obs' ? 0 : 1) - (b.t === 'obs' ? 0 : 1));
  for (const it of order) {
    const [x0, z0, x1, z1] = rectOf(it, r), X = sx(x0), Z = sz(z0), Wd = (x1 - x0) * view.s, Dp = (z1 - z0) * view.s;
    const col = it.t === 'sup' ? '#1f5fbf' : it.t === 'ret' ? '#d81f14' : '#7a848c';
    ctx.fillStyle = col; ctx.globalAlpha = it.t === 'obs' ? 0.25 : 0.35; ctx.fillRect(X, Z, Wd, Dp); ctx.globalAlpha = 1;
    ctx.strokeStyle = col; ctx.lineWidth = it === sel ? 3 : 1.5; ctx.strokeRect(X, Z, Wd, Dp);
    if (it.t === 'sup' && !TYPES[kindOf(it)].down && TYPES[kindOf(it)].mount === 'ceil') { ctx.beginPath(); ctx.moveTo(X, Z); ctx.lineTo(X + Wd, Z + Dp); ctx.moveTo(X + Wd, Z); ctx.lineTo(X, Z + Dp); ctx.stroke(); }
    ctx.fillStyle = col; ctx.font = '600 11px Inter, sans-serif';
    const lab = it.t === 'sup' ? `${f1(supCfm(it), 0)}` : it.t === 'ret' ? 'RA' : `h ${f1(it.h)}`;
    ctx.fillText(lab, X + 2, Z + Dp + 12);
    if (it === sel) { ctx.setLineDash([4, 3]); ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.strokeRect(X - 4, Z - 4, Wd + 8, Dp + 8); ctx.setLineDash([]); }
  }
  for (const p of pend) { ctx.fillStyle = '#d81f14'; ctx.beginPath(); ctx.arc(sx(p.x), sz(p.z), 5, 0, 7); ctx.fill(); }
  if (scalePts) { ctx.strokeStyle = '#d81f14'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx(scalePts[0].x), sz(scalePts[0].z)); ctx.lineTo(sx(scalePts[1].x), sz(scalePts[1].z)); ctx.stroke(); }
}

function hit(p) {
  const r = room();
  const cand = r.items.filter(it => { const [x0, z0, x1, z1] = rectOf(it, r), m = 8 / view.s; return p.x >= x0 - m && p.x <= x1 + m && p.z >= z0 - m && p.z <= z1 + m; });
  return cand.find(i => i.t !== 'obs') || cand[0] || null;
}
function setTool(t) {
  tool = t; pend = []; scalePts = null; $('rHint').textContent = HINT[t];
  document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  draw(); if (t !== 'scale') $('rScale').hidden = true;
}

cv.addEventListener('pointerdown', e => {
  const p = toWorld(e), r = room();
  if (tool === 'sel') {
    const it = hit(p); sel = it; props();
    drag = it ? {it, dx: p.x - it.x, dz: p.z - it.z} : {pan: 1, cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy};
    cv.setPointerCapture(e.pointerId); draw(); return;
  }
  if (tool === 'sup') {
    const it = {id: nid('s'), t: 'sup', kind: 'sq', size: '600x600', x: snap(p.x), z: snap(p.z), w: 0.6, d: 0.6, cfm: 300, blow: 'xXzZ', term: '', ts: ''};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'ret') {
    const tmp = {x: p.x, z: p.z}, wl = nearestWall(tmp, r), dist = Math.min(Math.abs(p.x), Math.abs(r.W - p.x), Math.abs(p.z), Math.abs(r.L - p.z));
    const low = dist < 0.8, it = {id: nid('r'), t: 'ret', size: low ? '600x300' : '600x600', x: snap(p.x), z: snap(p.z), w: 0.6, d: low ? 0.3 : 0.6, hg: 0.3, pos: low ? 'low' : 'ceil', cfm: 0};
    if (low) { if (wl === 'x0') it.x = 0; if (wl === 'x1') it.x = r.W; if (wl === 'z0') it.z = 0; if (wl === 'z1') it.z = r.L; }
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  pend.push(p); draw();
  if (pend.length < 2) return;
  const [a, b] = pend;
  if (tool === 'obs') {
    const it = {id: nid('o'), t: 'obs', x: snap((a.x + b.x) / 2), z: snap((a.z + b.z) / 2), w: snap(Math.abs(b.x - a.x)) || 0.5, d: snap(Math.abs(b.z - a.z)) || 0.5, h: 1, q: 0};
    r.items.push(it); sel = it; setTool('sel'); props(); save();
  } else if (tool === 'room') {
    const ox = Math.min(a.x, b.x), oz = Math.min(a.z, b.z), W = Math.abs(b.x - a.x), L = Math.abs(b.z - a.z);
    if (W > 0.5 && L > 0.5) {
      r.items.forEach(it => { it.x = snap(it.x - ox); it.z = snap(it.z - oz); });
      if (r.pdf) { r.pdf.ox += ox * r.pdf.sc; r.pdf.oy += oz * r.pdf.sc; }
      r.W = snap(W); r.L = snap(L); syncRoom(); save();
    }
    setTool('sel'); fit();
  } else if (tool === 'scale') {
    scalePts = [a, b]; pend = []; $('rScale').hidden = false; $('rDist').focus(); draw();
  }
});
cv.addEventListener('pointermove', e => {
  if (!drag) return;
  if (drag.pan) { view.ox = drag.ox + e.clientX - drag.cx; view.oy = drag.oy + e.clientY - drag.cy; draw(); return; }
  const p = toWorld(e), r = room(), it = drag.it;
  it.x = snap(Math.min(r.W, Math.max(0, p.x - drag.dx))); it.z = snap(Math.min(r.L, Math.max(0, p.z - drag.dz)));
  if (isWall(it)) snapWall(it);
  draw(); props(true);
});
const endDrag = () => { if (drag && drag.it) save(); drag = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY); }, {passive: false});
function zoomAt(k, px, py) { view.ox = px - (px - view.ox) * k; view.oy = py - (py - view.oy) * k; view.s *= k; draw(); }

$('rApplyScale').addEventListener('click', () => {
  const r = room(), D = +$('rDist').value;
  if (!scalePts || !(D > 0) || !r.pdf) { $('rHint').textContent = 'ต้องอัปโหลด PDF และใส่ระยะจริงมากกว่า 0'; return; }
  const m = Math.hypot(scalePts[1].x - scalePts[0].x, scalePts[1].z - scalePts[0].z); if (!(m > 0)) return;
  const k = m / D;                       // m ตามสเกลเดิม ต่อ ระยะจริง
  const ox0 = r.pdf.ox, oy0 = r.pdf.oy;  // จุดอ้างอิงของห้องคงที่บนแบบ
  r.pdf.sc = r.pdf.sc * k; r.pdf.ox = ox0; r.pdf.oy = oy0; r.pdf.cal = 1;
  scalePts = null; $('rScale').hidden = true; save(); setTool('room'); fit();
  $('rHint').textContent = 'ตั้งสเกลแล้ว ต่อไปแตะมุมห้องสองมุมตามแบบ';
});

// ---------- ช่องกรอกค่า ----------
const terms = () => (AF.S.items || []).filter(x => x.kind === 'term');
function supCfm(it) { if (it.term) { const R = AF.R, t = terms().find(x => x.id === it.term); if (R && t) return R.q[t.id] || 0; } return +it.cfm || 0; }
const THK = {rTs: 'ts', rTset: 'tset', rPeople: 'people', rLight: 'light', rEnv: 'env'};
function syncRoom() { const r = room(); $('rW').value = r.W; $('rL').value = r.L; $('rH').value = r.H; for (const [id, k] of Object.entries(THK)) $(id).value = r.th[k] ?? ''; }
for (const [id, k] of Object.entries(THK)) $(id).addEventListener('input', e => { room().th[k] = e.target.value === '' ? 0 : +e.target.value; save(); if (sel && sel.t === 'sup') props(); });
for (const k of ['W', 'L', 'H']) $('r' + k).addEventListener('input', e => { const v = +e.target.value; if (v > 0.5 && v < 200) { room()[k] = v; save(); draw(); } });
$('rFit').addEventListener('click', fit);
$('rZi').addEventListener('click', () => zoomAt(1.25, cv.clientWidth / 2, cv.clientHeight / 2));
$('rZo').addEventListener('click', () => zoomAt(0.8, cv.clientWidth / 2, cv.clientHeight / 2));
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

const supTs = it => (it.ts !== '' && it.ts != null && isFinite(+it.ts) && +it.ts > 0) ? +it.ts : +(room().th.ts || 14);
function supInfo(it) {   // พื้นที่ลมผ่านจริง ความเร็วที่หน้ากาก ระยะพุ่งโดยประมาณ
  const k = kindOf(it), T = TYPES[k], Q = supCfm(it) * CFM;
  let ak;
  if (T.slot) ak = (+it.len || 1.2) * (+it.ns || 2) * 0.012;
  else { const a = +it.w, b = T.mount === 'wall' ? +it.hg : +it.d; ak = (it.round ? Math.PI / 4 * a * a : a * b) * T.free; }
  ak = Math.max(1e-4, ak || 1e-4);
  const nb = T.down || T.mount === 'wall' ? 1 : (T.blow || T.slot) ? Math.max(1, (it.blow || '').length) : 4;
  const v0 = Q / ak * (T.vf || 1), thr = vt => T.K * (Q / nb) / (vt * Math.sqrt(ak / nb));
  return {ak, v0, t50: thr(0.5), t25: thr(0.25), warn: v0 > (k === 'nozzle' ? 12 : T.mount === 'wall' ? 5 : 4)};
}
function derive(it, changed) {
  if (it.t === 'sup') {
    const T = TYPES[kindOf(it)]; it.kind = kindOf(it); delete it.mode;
    if (changed === 'kind') {
      if (T.sizes) it.size = T.sizes[Math.min(2, T.sizes.length - 1)];
      if (T.slot) { it.len = it.len || 1.2; it.ns = it.ns || 2; it.ax = it.ax || 'x'; it.blow = it.ax === 'z' ? 'xX' : 'zZ'; } else it.blow = 'xXzZ';
      if (T.mount === 'wall') { it.my = it.my || Math.max(0.5, room().H - 0.4); snapWall(it); }
    }
    if (T.slot) {
      const len = +it.len || 1.2, wd = (+it.ns || 2) * 0.025 + 0.03; it.round = 0;
      if (it.ax === 'z') { it.w = wd; it.d = len; if (!/[xX]/.test(it.blow || '') || /[zZ]/.test(it.blow)) it.blow = (it.blow || '').replace(/[zZ]/g, '') || 'xX'; }
      else { it.w = len; it.d = wd; if (!/[zZ]/.test(it.blow || '') || /[xX]/.test(it.blow)) it.blow = (it.blow || '').replace(/[xX]/g, '') || 'zZ'; }
    } else if (it.size && it.size !== 'custom') { const p = parseSize(it.size); if (p) { it.w = p.w; if (T.mount === 'wall') it.hg = p.d; else it.d = p.d; it.round = p.round ? 1 : 0; } }
    if (T.blow && !it.blow) it.blow = 'xXzZ';
  } else if (it.t === 'ret') {
    if (it.size && it.size !== 'custom') { const p = parseSize(it.size); if (p) { it.w = p.w; if (it.pos === 'ceil') it.d = p.d; else it.hg = p.d; } }
    if (it.pos !== 'ceil') snapWall(it);
  }
}
function props(onlyVals) {
  const el = $('rProps');
  if (!sel) { el.innerHTML = '<p class="note">ยังไม่ได้เลือกรายการ แตะหัวจ่าย ช่องลมกลับ หรือสิ่งกีดขวางบนผังเพื่อแก้ค่า</p>'; return; }
  if (onlyVals) { for (const k of ['x', 'z']) { const i = $('rp-' + k); if (i && document.activeElement !== i) i.value = sel[k]; } return; }
  const inp = (k, l, ph = '') => `<div><label for="rp-${k}">${l}</label><input id="rp-${k}" data-k="${k}" type="number" inputmode="decimal" step="any" placeholder="${esc(ph)}" value="${esc(sel[k] ?? '')}"></div>`;
  const selF = (k, l, opts, cur = sel[k]) => `<div><label for="rp-${k}">${l}</label><select id="rp-${k}" data-k="${k}">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
  let h = '';
  if (sel.t === 'sup') {
    const k = kindOf(sel), T = TYPES[k], inf = supInfo(sel);
    const sizeF = T.slot ? inp('len', 'ความยาว m') + selF('ns', 'จำนวนช่อง (slot)', [1, 2, 3, 4].map(n => [n, n + ' ช่อง'])) + selF('ax', 'แนวยาวตาม', [['x', 'แกน X'], ['z', 'แกน Z']])
      : selF('size', 'ขนาดหน้ากาก (มม.)', [...T.sizes.map(z => [z, z]), ['custom', 'กำหนดเอง']]);
    const custom = !T.slot && sel.size === 'custom' ? (T.mount === 'wall' ? inp('w', 'กว้าง m') + inp('hg', 'สูง m') : inp('w', 'กว้าง (X) m') + inp('d', 'ยาว (Z) m')) : '';
    const sides = T.blow ? [['x', 'ซ้าย −X'], ['X', 'ขวา +X'], ['z', 'บน −Z'], ['Z', 'ล่าง +Z']] : T.slot ? (sel.ax === 'z' ? [['x', 'ซ้าย −X'], ['X', 'ขวา +X']] : [['z', 'บน −Z'], ['Z', 'ล่าง +Z']]) : null;
    h = `<h3>หัวจ่ายลม</h3><div class="g">${selF('kind', 'ประเภทหน้ากาก', Object.entries(TYPES).map(([v, t]) => [v, t.n]), k)}${sizeF}${custom}
      ${T.mount === 'wall' ? inp('my', 'ความสูงติดตั้ง (กึ่งกลาง) m') : ''}
      ${selF('term', 'CFM มาจาก', [['', 'กรอกเอง'], ...terms().map(t => [t.id, 'หัว ' + t.name + ' จากระบบท่อ'])])}
      ${sel.term ? `<div><label>CFM (จากระบบท่อ)</label><input disabled value="${f1(supCfm(sel), 0)}"></div>` : inp('cfm', 'CFM')}
      ${inp('ts', 'อุณหภูมิลมจ่าย °C', 'ใช้ค่าห้อง ' + f1(room().th.ts, 1))}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      ${sides ? `<label style="margin-top:8px">ทิศทางพ่นลม</label><div class="row">${sides.map(([c, n]) => `<label style="display:flex;gap:6px;align-items:center;font-size:14px;color:var(--ink);min-height:40px"><input type="checkbox" data-blow="${c}" ${(sel.blow || '').includes(c) ? 'checked' : ''} style="width:20px;min-height:20px">${n}</label>`).join('')}</div>` : ''}
      <p class="note" style="font-size:14px">พื้นที่ลมผ่านจริง ${f1(inf.ak, 3)} m² · ความเร็วที่หน้ากาก <b class="${inf.warn ? 'lo' : ''}">${f1(inf.v0, 1)} m/s</b> · ระยะพุ่งถึง 0.5 m/s ≈ ${f1(inf.t50, 1)} m · ถึง 0.25 m/s ≈ ${f1(inf.t25, 1)} m${inf.warn ? ' · <b class="lo">ลมแรง อาจมีเสียงดัง ลองเพิ่มขนาด</b>' : ''}</p>`;
  } else if (sel.t === 'ret') {
    const wall = sel.pos !== 'ceil';
    h = `<h3>ช่องลมกลับ (Return grille)</h3><div class="g">${selF('pos', 'ตำแหน่ง', [['low', 'ผนัง ระดับต่ำ'], ['high', 'ผนัง ระดับสูง'], ['ceil', 'บนฝ้า']])}
      ${selF('size', 'ขนาดหน้ากาก (มม.)', [...RSIZES.map(z => [z, z]), ['custom', 'กำหนดเอง']])}
      ${sel.size === 'custom' ? inp('w', wall ? 'ยาวตามผนัง m' : 'กว้าง (X) m') + (wall ? inp('hg', 'สูง m') : inp('d', 'ยาว (Z) m')) : ''}
      ${inp('cfm', 'CFM (0 = แบ่งตามพื้นที่)')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>`;
  } else {
    h = `<h3>สิ่งกีดขวาง / เครื่องจักร</h3><div class="g">${inp('w', 'กว้าง (X) m')}${inp('d', 'ยาว (Z) m')}${inp('h', 'สูง m')}${inp('q', 'ความร้อนที่ปล่อย W')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>`;
  }
  el.innerHTML = h + `<button class="del" id="rDel" style="margin-top:10px">ลบรายการนี้</button>`;
}
$('rProps').addEventListener('input', e => {
  if (!sel) return;
  if (e.target.dataset.blow !== undefined) { sel.blow = [...$('rProps').querySelectorAll('[data-blow]')].filter(c => c.checked).map(c => c.dataset.blow).join(''); if (!sel.blow) { e.target.checked = true; sel.blow = e.target.dataset.blow; } save(); draw(); props(); return; }
  const k = e.target.dataset.k; if (!k) return;
  const isSel = e.target.tagName === 'SELECT';
  sel[k] = isSel ? (['ns'].includes(k) ? +e.target.value : e.target.value) : (k === 'ts' && e.target.value === '' ? '' : +e.target.value);
  if (isSel || ['len', 'w', 'd', 'hg', 'cfm'].includes(k)) derive(sel, k);
  if (isSel) props(); else if (sel.t === 'sup') { const n = $('rProps').querySelector('p.note'); if (n) { const keep = document.activeElement; props(); const f = keep && keep.id && $(keep.id); if (f) { f.focus(); try { const v = f.value; f.setSelectionRange(v.length, v.length); } catch (x) {} } } }
  save(); draw();
});
$('rProps').addEventListener('click', e => { if (e.target.id !== 'rDel' || !sel) return; const r = room(); r.items = r.items.filter(i => i !== sel); sel = null; props(); save(); draw(); });

// ---------- PDF ----------
let pdfDoc = null;
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
async function ensurePdf() {
  if (window.pdfjsLib) return;
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}
async function renderPage(n) {
  const page = await pdfDoc.getPage(n), v0 = page.getViewport({scale: 1}), sc = Math.min(4, 2400 / Math.max(v0.width, v0.height));
  const vp = page.getViewport({scale: sc}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await page.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
  pdfImg = c; const r = room();
  if (!r.pdf || r.pdf.w !== c.width || r.pdf.page !== n) {
    const keep = r.pdf && r.pdf.w === c.width ? r.pdf : null;
    r.pdf = keep || {sc: c.width / 30, ox: c.width * 0.1, oy: c.height * 0.1, w: c.width};
    r.pdf.page = n;
  }
  save(); fit();
  $('rHint').textContent = r.pdf.cal ? 'โหลดแบบแล้ว ใช้สเกลเดิมที่ตั้งไว้' : 'โหลดแบบแล้ว ขั้นต่อไป: กด "ตั้งสเกล" แตะหัว-ท้ายเส้นบอกระยะในแบบ แล้วใส่ระยะจริง';
}
$('rPdf').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  $('rHint').textContent = 'กำลังโหลด PDF…';
  try {
    await ensurePdf();
    pdfDoc = await pdfjsLib.getDocument({data: await f.arrayBuffer()}).promise;
    const sp = $('rPage'); sp.innerHTML = Array.from({length: pdfDoc.numPages}, (_, i) => `<option value="${i + 1}">หน้า ${i + 1}</option>`).join(''); sp.hidden = pdfDoc.numPages < 2;
    const r = room(); if (r.pdf && r.pdf.name !== f.name) r.pdf = null;
    await renderPage(1); room().pdf.name = f.name; save();
  } catch (err) { $('rHint').textContent = 'เปิด PDF ไม่ได้: ' + (err && err.message || err); }
});
$('rPage').addEventListener('change', e => renderPage(+e.target.value));

// ---------- ตัวคำนวณ (Web Worker) ----------
let worker = null;
function runSim(quality) {
  return new Promise((ok, no) => {
    const r = room();
    const items = r.items.map(it => {
      if (it.t !== 'sup') return Object.assign({}, it);
      const T = TYPES[kindOf(it)], inf = supInfo(it);
      return {t: 'sup', x: +it.x, z: +it.z, w: +it.w, d: +it.d || +it.w, hg: +it.hg || 0.2, my: +it.my || Math.max(0.5, r.H - 0.4), mount: T.mount, down: !!T.down,
        blow: T.down || T.mount === 'wall' ? '' : (T.blow || T.slot ? (it.blow || 'xXzZ') : 'xXzZ'), ak: inf.ak, vf: T.vf || 1, cfm: supCfm(it), ts: supTs(it)};
    });
    if (worker) worker.terminate();
    worker = new Worker('sim.js');
    worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'prog') $('rMsg').textContent = `กำลังคำนวณการไหล… ${Math.round(m.p * 100)}%`;
      else if (m.type === 'err') { no(new Error(m.msg)); worker.terminate(); worker = null; }
      else { ok(wrap(m, r)); worker.terminate(); worker = null; }
    };
    worker.onerror = e => { no(new Error('ตัวคำนวณทำงานไม่ได้: ' + (e.message || ''))); };
    worker.postMessage({W: +r.W, L: +r.L, H: +r.H, items, quality, th: r.th});
  });
}
function wrap(m, r) {
  const {nx, ny, nz, hx, hy, hz, U, V: Vv, Wf: Wv, T: Tt, solid} = m, W = m.RW, L = m.RL, H = m.RH;
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  function tri(A, ni, nj, nk, fi, fj, fk) {
    fi = cl(fi, 0, ni - 1); fj = cl(fj, 0, nj - 1); fk = cl(fk, 0, nk - 1);
    const i0 = Math.min(ni - 2, fi | 0), j0 = Math.min(nj - 2, fj | 0), k0 = Math.min(nk - 2, fk | 0);
    const a = fi - i0, b = fj - j0, g = fk - k0, s1 = ni, s2 = ni * nj, o = i0 + s1 * j0 + s2 * k0;
    return (1 - g) * ((1 - b) * ((1 - a) * A[o] + a * A[o + 1]) + b * ((1 - a) * A[o + s1] + a * A[o + s1 + 1]))
      + g * ((1 - b) * ((1 - a) * A[o + s2] + a * A[o + s2 + 1]) + b * ((1 - a) * A[o + s2 + s1] + a * A[o + s2 + s1 + 1]));
  }
  const vel = (x, y, z, out) => {
    out[0] = tri(U, nx + 1, ny, nz, x / hx, y / hy - .5, z / hz - .5);
    out[1] = tri(Vv, nx, ny + 1, nz, x / hx - .5, y / hy, z / hz - .5);
    out[2] = tri(Wv, nx, ny, nz + 1, x / hx - .5, y / hy - .5, z / hz);
  };
  const inSolid = (x, y, z) => { const i = Math.floor(x / hx), j = Math.floor(y / hy), k = Math.floor(z / hz); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && solid[i + nx * (j + ny * k)] === 1; };
  const temp = (x, y, z) => tri(Tt, nx, ny, nz, x / hx - .5, y / hy - .5, z / hz - .5);
  return {r, W, L, H, hx, hy, hz, nx, ny, nz, vel, temp, inSolid, sups: m.sups, Qs: m.Qs, met: m.met, time: m.time};
}

const STR = 5;   // x,y,z,speed,temp
function trace(F, all) {
  const lines = [], o = [0, 0, 0], m = [0, 0, 0], ds = 0.3 * Math.min(F.hx, F.hy, F.hz), maxLen = 3 * (F.W + F.L + F.H);
  const run = (x, y, z) => {
    const pts = [];
    for (let n = 0, len = 0; n < 3000 && len < maxLen; n++) {
      F.vel(x, y, z, o); const sp = Math.hypot(o[0], o[1], o[2]);
      pts.push(x, y, z, sp, F.temp(x, y, z));
      if (sp < 0.003) break;
      const k = ds / sp;
      F.vel(x + o[0] * k / 2, y + o[1] * k / 2, z + o[2] * k / 2, m); const s2 = Math.hypot(m[0], m[1], m[2]) || sp;
      x += m[0] * ds / s2; y += m[1] * ds / s2; z += m[2] * ds / s2; len += ds;
      if (x < 0 || y < 0 || z < 0 || x > F.W || y > F.H || z > F.L || F.inSolid(x, y, z)) break;
    }
    if (pts.length >= 4 * STR) lines.push(pts);
  };
  for (const s of F.sups) {
    if (s.mount === 'wall') {
      const n = 4, e = Math.min(F.hx, F.hz) * 0.6;
      for (let a = 0; a < n; a++) for (let b = 0; b < 3; b++) { const t = s.a0 + (s.a1 - s.a0) * (a + .5) / n, y = s.y0 + (s.y1 - s.y0) * (b + .5) / 3;
        if (s.wl === 'x0') run(e, y, t); else if (s.wl === 'x1') run(F.W - e, y, t); else if (s.wl === 'z0') run(t, y, e); else run(t, y, F.L - e); }
      continue;
    }
    const w = s.x1 - s.x0, d = s.z1 - s.z0;
    if (!s.down) {
      const n = 5, y = F.H - F.hy * 0.5, e = Math.min(F.hx, F.hz) * 0.6, b = s.blow || 'xXzZ';
      for (let a = 0; a < n; a++) { const fx = s.x0 + w * (a + .5) / n, fz = s.z0 + d * (a + .5) / n;
        if (b.includes('z')) run(fx, y, s.z0 - e); if (b.includes('Z')) run(fx, y, s.z1 + e); if (b.includes('x')) run(s.x0 - e, y, fz); if (b.includes('X')) run(s.x1 + e, y, fz); }
    } else {
      const n = Math.max(3, Math.min(6, Math.round(Math.sqrt(w * d) * 7)));
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) run(s.x0 + w * (a + .5) / n, F.H - 0.02, s.z0 + d * (b + .5) / n);
    }
  }
  if (all) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 160; n++) { const x = rnd() * F.W, y = 0.1 + rnd() * (F.H - 0.2), z = rnd() * F.L; if (!F.inSolid(x, y, z)) run(x, y, z); } }
  return lines;
}

// ---------- 3D ----------
let R3 = null, lastF = null;
const cmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.1, 0.25, 0.9]], [0.3, [0, 0.75, 0.9]], [0.5, [0.1, 0.8, 0.25]], [0.72, [0.98, 0.85, 0.1]], [1, [0.9, 0.1, 0.08]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };

function tubes(lines, cf, rad, cx, cz) {
  // ท่อเส้นลม 5 เหลี่ยม สีตามความเร็ว
  const seg = 5, pos = [], col = [], idx = [];
  const T = new THREE.Vector3(), N1 = new THREE.Vector3(), N2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(1, 0, 0);
  for (const l of lines) {
    const n = l.length / STR, stp = 2, pts = [];
    for (let i = 0; i < n; i += stp) pts.push(i); if (pts[pts.length - 1] !== n - 1) pts.push(n - 1);
    if (pts.length < 2) continue;
    const base = pos.length / 3;
    pts.forEach((i, q) => {
      const a = pts[Math.max(0, q - 1)], b = pts[Math.min(pts.length - 1, q + 1)];
      T.set(l[b * STR] - l[a * STR], l[b * STR + 1] - l[a * STR + 1], l[b * STR + 2] - l[a * STR + 2]).normalize();
      N1.crossVectors(T, Math.abs(T.y) > 0.9 ? ax : up).normalize(); N2.crossVectors(T, N1);
      const c = cf(l, i);
      for (let s = 0; s < seg; s++) { const th = s / seg * Math.PI * 2, cs = Math.cos(th) * rad, sn = Math.sin(th) * rad;
        pos.push(l[i * STR] - cx + N1.x * cs + N2.x * sn, l[i * STR + 1] + N1.y * cs + N2.y * sn, l[i * STR + 2] - cz + N1.z * cs + N2.z * sn); col.push(c[0], c[1], c[2]); }
      if (q > 0) for (let s = 0; s < seg; s++) { const a0 = base + (q - 1) * seg + s, a1 = base + (q - 1) * seg + (s + 1) % seg, b0 = a0 + seg, b1 = a1 + seg; idx.push(a0, b0, a1, a1, b0, b1); }
    });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true}));
}
function arrows(lines, cf, rad, cx, cz, every) {
  const marks = [];
  for (const l of lines) { const n = l.length / STR; let acc = 0;
    for (let i = 1; i < n; i++) { const o = i * STR, p = o - STR; acc += Math.hypot(l[o] - l[p], l[o + 1] - l[p + 1], l[o + 2] - l[p + 2]);
      if (acc >= every || i === n - 1) { acc = 0; const a = Math.max(0, i - 2) * STR; marks.push([l[o], l[o + 1], l[o + 2], l[o] - l[a], l[o + 1] - l[a + 1], l[o + 2] - l[a + 2], cf(l, i)]); } } }
  const cone = new THREE.ConeGeometry(rad * 2.6, rad * 7, 8); cone.translate(0, rad * 2, 0);
  const mesh = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial(), Math.max(1, marks.length)); mesh.count = marks.length;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), D = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), Cc = new THREE.Color();
  marks.forEach((k, i) => { D.set(k[3], k[4], k[5]).normalize(); Q.setFromUnitVectors(Y, D); P.set(k[0] - cx, k[1], k[2] - cz); M.compose(P, Q, S); mesh.setMatrixAt(i, M); mesh.setColorAt(i, Cc.setRGB(k[6][0], k[6][1], k[6][2])); });
  return mesh;
}
function sliceTex(F, y) {
  const nx = F.nx * 2, nz = F.nz * 2, c = document.createElement('canvas'); c.width = nx; c.height = nz;
  const g = c.getContext('2d'), img = g.createImageData(nx, nz), o = [0, 0, 0];
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const x = (i + .5) / nx * F.W, z = (k + .5) / nz * F.L, q = (i + k * nx) * 4;
    if (F.inSolid(x, y, z)) { img.data[q] = img.data[q + 1] = img.data[q + 2] = 150; img.data[q + 3] = 255; continue; }
    F.vel(x, y, z, o); const cc = R3.val(Math.hypot(o[0], o[1], o[2]), F.temp(x, y, z));
    img.data[q] = cc[0] * 255; img.data[q + 1] = cc[1] * 255; img.data[q + 2] = cc[2] * 255; img.data[q + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; return t;
}
function updateSlice() {
  if (!R3 || !R3.slice || !lastF) return;
  const on = $('rSlice').checked, y = +$('rSliceY').value; $('rSliceV').textContent = f1(y, 2) + ' ม.';
  R3.slice.visible = on; if (!on) return;
  if (R3.slice.material.map) R3.slice.material.map.dispose();
  R3.slice.material.map = sliceTex(lastF, y); R3.slice.material.needsUpdate = true; R3.slice.position.y = y;
}
function show3d(F, lines, keepCam) {
  if (typeof THREE === 'undefined') { $('rMsg').textContent = 'โหลดตัวแสดงผล 3D ไม่ได้ ตรวจอินเทอร์เน็ต'; return; }
  const box = $('v3'), Wd = box.clientWidth, Ht = Math.round(Math.min(620, Math.max(340, Wd * 0.8)));
  if (!R3) {
    const renderer = new THREE.WebGLRenderer({antialias: true}); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setClearColor(0xf7f8fa); box.appendChild(renderer.domElement);
    const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 500), ctl = new THREE.OrbitControls(cam, renderer.domElement); ctl.enableDamping = true;
    R3 = {renderer, cam, ctl, scene: null, parts: null};
    const ro = new ResizeObserver(() => { const w = box.clientWidth, h = Math.round(Math.min(620, Math.max(340, w * 0.8))); renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }); ro.observe(box);
    const loop = () => { requestAnimationFrame(loop); if (!R3.scene) return; R3.ctl.update(); if (R3.parts && !reduce && !R3.paused) stepParts(); R3.renderer.render(R3.scene, R3.cam); };
    loop();
  }
  R3.renderer.setSize(Wd, Ht); R3.cam.aspect = Wd / Ht; R3.cam.updateProjectionMatrix();
  if (R3.scene) R3.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  const sc = new THREE.Scene(), cx = F.W / 2, cz = F.L / 2, D = Math.max(F.W, F.L, F.H);
  const P = (x, y, z) => new THREE.Vector3(x - cx, y, z - cz);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x99a3ad, 0.85)); const dl = new THREE.DirectionalLight(0xffffff, 0.55); dl.position.set(D, D * 2, D * 1.5); sc.add(dl);
  // พื้นและผนังด้านหลังโปร่งแสง
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.L), new THREE.MeshLambertMaterial({color: 0xe4e8ec})); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; sc.add(floor);
  const grid = new THREE.GridHelper(Math.max(F.W, F.L), Math.round(Math.max(F.W, F.L)), 0xb9c1c8, 0xcfd5da); grid.position.y = 0.001; sc.add(grid);
  const wallM = new THREE.MeshLambertMaterial({color: 0xdfe4e8, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false});
  const w1 = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.H), wallM); w1.position.copy(P(cx, F.H / 2, 0)); sc.add(w1);
  const w2 = new THREE.Mesh(new THREE.PlaneGeometry(F.L, F.H), wallM); w2.rotation.y = Math.PI / 2; w2.position.copy(P(0, F.H / 2, cz)); sc.add(w2);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(F.W, F.H, F.L)), new THREE.LineBasicMaterial({color: 0x2b3136})); edges.position.copy(P(cx, F.H / 2, cz)); sc.add(edges);
  const panel = (x, y, z, a, b, col, orient) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(a, b), new THREE.MeshBasicMaterial({color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false}));
    if (orient === 'h') m.rotation.x = -Math.PI / 2; if (orient === 'x') m.rotation.y = Math.PI / 2; m.position.copy(P(x, y, z)); sc.add(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({color: col})); e.rotation.copy(m.rotation); e.position.copy(m.position); sc.add(e); return m; };
  for (const it of F.r.items) {
    if (it.t === 'sup' && TYPES[kindOf(it)].mount === 'wall') { const wl = nearestWall(it, F.r), hg = +it.hg || 0.2, y = +it.my || F.H - 0.4;
      if (wl === 'x0' || wl === 'x1') panel(wl === 'x0' ? 0.004 : F.W - 0.004, y, it.z, it.w, hg, 0x1f5fbf, 'x'); else panel(it.x, y, wl === 'z0' ? 0.004 : F.L - 0.004, it.w, hg, 0x1f5fbf, 'z'); }
    else if (it.t === 'sup') { panel(it.x, F.H - 0.004, it.z, it.w, it.d, 0x1f5fbf, 'h');
      if (!TYPES[kindOf(it)].down) { const g = new THREE.BufferGeometry().setFromPoints([P(it.x - it.w / 2, F.H - 0.006, it.z - it.d / 2), P(it.x + it.w / 2, F.H - 0.006, it.z + it.d / 2), P(it.x + it.w / 2, F.H - 0.006, it.z - it.d / 2), P(it.x - it.w / 2, F.H - 0.006, it.z + it.d / 2)]); sc.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0x0d3a80}))); } }
    else if (it.t === 'ret') {
      if (it.pos === 'ceil') panel(it.x, F.H - 0.004, it.z, it.w, it.d, 0xd81f14, 'h');
      else { const wl = nearestWall(it, F.r), hg = +it.hg || 0.3, y = it.pos === 'high' ? F.H - 0.25 - hg / 2 : 0.1 + hg / 2;
        if (wl === 'x0' || wl === 'x1') panel(wl === 'x0' ? 0.004 : F.W - 0.004, y, it.z, it.w, hg, 0xd81f14, 'x');
        else panel(it.x, y, wl === 'z0' ? 0.004 : F.L - 0.004, it.w, hg, 0xd81f14, 'z'); }
    } else {
      const g = new THREE.BoxGeometry(it.w, it.h, it.d), mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0xa7b0b8}));
      mesh.position.copy(P(it.x, it.h / 2, it.z)); sc.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({color: 0x5a646d})); e.position.copy(mesh.position); sc.add(e);
    }
  }
  const sp = []; lines.forEach(l => { for (let i = 3; i < l.length; i += STR) sp.push(l[i]); }); sp.sort((a, b) => a - b);
  const vref = Math.max(0.05, sp[Math.floor(sp.length * 0.97)] || 0.5), mt = F.met;
  const tlo = Math.min(mt.tsup, mt.tmin), thi = Math.max(tlo + 1, mt.tmax, mt.tret), tm = $('rColor').value === 't';
  R3.val = (v, t) => tm ? cmap((t - tlo) / (thi - tlo)) : cmap(v / vref);
  const cf = (l, i) => R3.val(l[i * STR + 3], l[i * STR + 4]);
  const rad = D * 0.0035;
  sc.add(tubes(lines, cf, rad, cx, cz));
  sc.add(arrows(lines, cf, rad, cx, cz, Math.max(1, D * 0.18)));
  // ระนาบความเร็ว
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.L), new THREE.MeshBasicMaterial({transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false}));
  sl.rotation.x = -Math.PI / 2; sl.position.y = 1.1; sl.visible = false; sc.add(sl); R3.slice = sl;
  // อนุภาค
  const per = 2, np = lines.length * per, pp = new Float32Array(np * 3), pc = new Float32Array(np * 3), st = [];
  lines.forEach(l => { for (let q = 0; q < per; q++) st.push({l, i: Math.random() * (l.length / STR)}); });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
  sc.add(new THREE.Points(pg, new THREE.PointsMaterial({size: rad * 5, vertexColors: true})));
  R3.parts = {st, pp, pc, pg, cx, cz, ds: 0.3 * Math.min(F.hx, F.hy, F.hz)};
  const mk = new THREE.Mesh(new THREE.SphereGeometry(rad * 4, 16, 12), new THREE.MeshBasicMaterial({color: 0x111111})); mk.visible = false; sc.add(mk); R3.mark = mk; R3.floor = floor; R3.F = F; R3.lines = lines;
  R3.scene = sc;
  const radS = Math.hypot(F.W, F.H, F.L) / 2, dist = radS / Math.sin(THREE.MathUtils.degToRad(R3.cam.fov / 2)) * (R3.cam.aspect < 1 ? 1.2 / R3.cam.aspect : 1.0), dv = new THREE.Vector3(1, 0.85, 1.15).normalize().multiplyScalar(dist);
  if (!keepCam) { R3.cam.position.set(dv.x, F.H * 0.4 + dv.y, dv.z); R3.ctl.target.set(0, F.H * 0.4, 0); R3.ctl.update(); }
  $('rSliceY').max = (F.H - 0.05).toFixed(2); stepParts(true); updateSlice();
  $('rLeg').innerHTML = tm ? `<span>${f1(tlo, 1)} °C</span><i></i><span>${f1(thi, 1)} °C</span>` : `<span>0</span><i></i><span>${f1(vref, 2)} m/s</span>`;
}
let last = performance.now();
function stepParts(init) {
  const P = R3.parts, now = performance.now(), dt = init ? 0 : Math.min(0.05, (now - last) / 1000); last = now;
  P.st.forEach((s, n) => {
    const l = s.l, cnt = l.length / STR; let i = Math.floor(s.i);
    s.i += Math.max(0.2, l[i * STR + 3] * dt * 2.5 / P.ds) * (init ? 0 : 1);
    if (s.i >= cnt - 1) s.i = 0; i = Math.floor(s.i);
    P.pp[n * 3] = l[i * STR] - P.cx; P.pp[n * 3 + 1] = l[i * STR + 1]; P.pp[n * 3 + 2] = l[i * STR + 2] - P.cz;
    P.pc[n * 3] = P.pc[n * 3 + 1] = P.pc[n * 3 + 2] = 1;
  });
  P.pg.attributes.position.needsUpdate = true; P.pg.attributes.color.needsUpdate = true;
}

$('rRun').addEventListener('click', async () => {
  $('rMsg').textContent = 'กำลังเตรียมการคำนวณ…'; $('rRun').disabled = true;
  const t0 = performance.now();
  try {
    const F = await runSim($('rQ').value); lastF = F;
    const lines = trace(F, $('rAll').checked);
    show3d(F, lines);
    const m = F.met;
    const ok = m.load <= m.cap;
    $('rTmp').innerHTML = [
      [f1(m.tocc, 1) + ' °C', 'อุณหภูมิเฉลี่ยโซนคน 0.1–1.8 ม.'], [`${f1(m.tmin, 1)}–${f1(m.tmax, 1)} °C`, 'ต่ำสุด–สูงสุดในโซนคน'],
      [f1(m.tret, 1) + ' °C', 'อุณหภูมิลมกลับ'], [f1(m.grad, 1) + ' °C', 'ความต่างระดับศีรษะ 1.1 ม. กับพื้น' + (m.grad > 3 ? ' (เกิน 3 °C)' : '')],
      [f1(m.load, 0) + ' W', 'ความร้อนรวมในห้อง'], [f1(m.cap, 0) + ' W', `ทำความเย็นได้ (sensible) ที่ห้อง ${f1(m.tset, 0)} °C`]
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('') +
      `<p style="grid-column:1/-1;margin:0;font-weight:600" class="${ok ? '' : 'lo'}">${ok ? `ลมพอสำหรับความร้อนนี้ ห้องเฉลี่ยราว ${f1(m.tmix, 1)} °C ตามสมดุลพลังงาน` : `ลมไม่พอ ห้องจะอุ่นกว่า ${f1(m.tset, 0)} °C (เฉลี่ยราว ${f1(m.tmix, 1)} °C) เพิ่ม CFM หรือลดอุณหภูมิลมจ่าย`}</p>`;
    $('rMet').innerHTML = [
      [f1(F.Qs / CFM, 0) + ' CFM', 'ลมจ่ายรวม'], [f1(m.ach, 1), 'อัตราเปลี่ยนอากาศ ACH (ครั้ง/ชม.)'],
      [f1(m.mean, 2) + ' m/s', 'ความเร็วเฉลี่ยโซนคน 0.1–1.8 ม.'], [f1(m.still * 100, 0) + '%', 'โซนคนที่ลมนิ่ง < 0.05 m/s'],
      [f1(m.draft * 100, 0) + '%', 'โซนคนที่ลมแรง > 0.25 m/s (เสี่ยงรู้สึกลมโกรก)'], [`${F.nx}×${F.ny}×${F.nz}`, 'จำนวนช่องคำนวณ']
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
    $('rMsg').textContent = `คำนวณเสร็จใน ${f1((performance.now() - t0) / 1000, 1)} วินาที (จำลองเวลาจริง ${f1(F.time, 0)} วินาที) · ลากเพื่อหมุน บีบเพื่อซูม`;
  } catch (err) { $('rMsg').textContent = err.message || String(err); console.error(err); }
  $('rRun').disabled = false;
});
$('rSlice').addEventListener('change', updateSlice);
$('rColor').addEventListener('change', () => { if (R3 && R3.F) { show3d(R3.F, R3.lines, true); } });
if (typeof THREE !== 'undefined') { let down = null; const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  $('v3').addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  $('v3').addEventListener('pointerup', e => {
    if (!down || !R3 || !R3.F || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const b = R3.renderer.domElement.getBoundingClientRect(); v2.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    ray.setFromCamera(v2, R3.cam);
    const tg = R3.slice.visible ? [R3.slice] : [R3.floor], hit = ray.intersectObjects(tg)[0]; if (!hit) return;
    const F = R3.F, x = hit.point.x + F.W / 2, z = hit.point.z + F.L / 2, y = R3.slice.visible ? R3.slice.position.y : 1.1, o = [0, 0, 0];
    if (F.inSolid(x, y, z)) { $('rProbe').textContent = 'จุดนี้อยู่ในสิ่งกีดขวาง'; return; }
    F.vel(x, y, z, o); R3.mark.position.set(hit.point.x, y, hit.point.z); R3.mark.visible = true;
    $('rProbe').innerHTML = `จุด X ${f1(x, 1)} · Z ${f1(z, 1)} · สูง ${f1(y, 2)} ม. → <b>${f1(F.temp(x, y, z), 1)} °C</b> · ลม <b>${f1(Math.hypot(o[0], o[1], o[2]), 2)} m/s</b>`;
  });
}
$('rSliceY').addEventListener('input', updateSlice);
$('rClear').addEventListener('click', () => { const r = room(); if ($('rClear').dataset.sure !== '1') { $('rClear').dataset.sure = '1'; $('rClear').textContent = 'กดอีกครั้งเพื่อล้าง'; return; } $('rClear').dataset.sure = ''; $('rClear').textContent = 'ล้างผังทั้งหมด'; r.items = []; sel = null; props(); save(); draw(); });
$('rPause').addEventListener('click', () => { if (R3) { R3.paused = !R3.paused; $('rPause').textContent = R3.paused ? 'เล่นอนุภาค' : 'หยุดอนุภาค'; } });
$('rReset').addEventListener('click', () => { AF.S.room = exRoom(); sel = null; pdfImg = null; syncRoom(); props(); save(); fit(); });

// เริ่มต้น
AF.onLoad = () => { sel = null; syncRoom(); props(); sizeCanvas(); fit(); };
const ro = new ResizeObserver(() => { sizeCanvas(); draw(); }); ro.observe(cv);
room(); syncRoom(); setTool('sel'); props(); sizeCanvas(); fit();
window.__room = {runSim, trace};
})();
