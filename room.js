// จำลองลมในห้อง 3D: ผังห้อง (กรอกเอง/PDF เป็นพื้นหลัง) + ตัวคำนวณสนามความเร็วแบบ projection + แสดงผลด้วย three.js
(() => {
'use strict';
const AF = window.AF, $ = id => document.getElementById(id);
const CFM = 0.000471947;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f1 = (x, d = 1) => isFinite(x) ? (+x).toLocaleString('en-US', {maximumFractionDigits: d, minimumFractionDigits: d}) : '–';
const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const exRoom = () => ({W: 8, L: 6, H: 3, items: [
  {id: 's1', t: 'sup', x: 2, z: 1.6, w: 1.2, d: 0.6, cfm: 450, mode: 'down', term: ''},
  {id: 's2', t: 'sup', x: 6, z: 1.6, w: 1.2, d: 0.6, cfm: 450, mode: 'down', term: ''},
  {id: 's3', t: 'sup', x: 2, z: 4.4, w: 1.2, d: 0.6, cfm: 450, mode: 'down', term: ''},
  {id: 's4', t: 'sup', x: 6, z: 4.4, w: 0.6, d: 0.6, cfm: 300, mode: '4way', term: ''},
  {id: 'r1', t: 'ret', x: 0, z: 3, w: 1.2, d: 0.3, hg: 0.3, pos: 'low', cfm: 0},
  {id: 'r2', t: 'ret', x: 8, z: 1.5, w: 1.2, d: 0.3, hg: 0.3, pos: 'low', cfm: 0},
  {id: 'o1', t: 'obs', x: 4, z: 3, w: 1.6, d: 0.8, h: 0.9}
]});
const room = () => { const s = AF.S; if (!s.room || !Array.isArray(s.room.items)) s.room = exRoom(); return s.room; };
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

function nearestWall(it, r) {
  const c = [[Math.abs(it.x), 'x0'], [Math.abs(r.W - it.x), 'x1'], [Math.abs(it.z), 'z0'], [Math.abs(r.L - it.z), 'z1']];
  c.sort((a, b) => a[0] - b[0]); return c[0][1];
}
// สี่เหลี่ยมบนผังของแต่ละรายการ [x0,z0,x1,z1]
function rectOf(it, r) {
  if (it.t === 'ret' && it.pos === 'low') {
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
    if (it.t === 'sup' && it.mode === '4way') { ctx.beginPath(); ctx.moveTo(X, Z); ctx.lineTo(X + Wd, Z + Dp); ctx.moveTo(X + Wd, Z); ctx.lineTo(X, Z + Dp); ctx.stroke(); }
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
    const it = {id: nid('s'), t: 'sup', x: snap(p.x), z: snap(p.z), w: 0.6, d: 0.6, cfm: 300, mode: '4way', term: ''};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'ret') {
    const tmp = {x: p.x, z: p.z}, wl = nearestWall(tmp, r), dist = Math.min(Math.abs(p.x), Math.abs(r.W - p.x), Math.abs(p.z), Math.abs(r.L - p.z));
    const low = dist < 0.8, it = {id: nid('r'), t: 'ret', x: snap(p.x), z: snap(p.z), w: 0.6, d: low ? 0.3 : 0.6, hg: 0.3, pos: low ? 'low' : 'ceil', cfm: 0};
    if (low) { if (wl === 'x0') it.x = 0; if (wl === 'x1') it.x = r.W; if (wl === 'z0') it.z = 0; if (wl === 'z1') it.z = r.L; }
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  pend.push(p); draw();
  if (pend.length < 2) return;
  const [a, b] = pend;
  if (tool === 'obs') {
    const it = {id: nid('o'), t: 'obs', x: snap((a.x + b.x) / 2), z: snap((a.z + b.z) / 2), w: snap(Math.abs(b.x - a.x)) || 0.5, d: snap(Math.abs(b.z - a.z)) || 0.5, h: 1};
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
  if (it.t === 'ret' && it.pos === 'low') { const wl = nearestWall(it, r); if (wl === 'x0') it.x = 0; if (wl === 'x1') it.x = r.W; if (wl === 'z0') it.z = 0; if (wl === 'z1') it.z = r.L; }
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
function syncRoom() { const r = room(); $('rW').value = r.W; $('rL').value = r.L; $('rH').value = r.H; }
for (const k of ['W', 'L', 'H']) $('r' + k).addEventListener('input', e => { const v = +e.target.value; if (v > 0.5 && v < 200) { room()[k] = v; save(); draw(); } });
$('rFit').addEventListener('click', fit);
$('rZi').addEventListener('click', () => zoomAt(1.25, cv.clientWidth / 2, cv.clientHeight / 2));
$('rZo').addEventListener('click', () => zoomAt(0.8, cv.clientWidth / 2, cv.clientHeight / 2));
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

function props(onlyVals) {
  const el = $('rProps');
  if (!sel) { el.innerHTML = '<p class="note">ยังไม่ได้เลือกรายการ แตะหัวจ่าย ช่องลมกลับ หรือสิ่งกีดขวางบนผังเพื่อแก้ค่า</p>'; return; }
  if (onlyVals) { for (const k of ['x', 'z']) { const i = $('rp-' + k); if (i && document.activeElement !== i) i.value = sel[k]; } return; }
  const inp = (k, l, step = 'any') => `<div><label for="rp-${k}">${l}</label><input id="rp-${k}" data-k="${k}" type="number" inputmode="decimal" step="${step}" value="${esc(sel[k])}"></div>`;
  const selF = (k, l, opts) => `<div><label for="rp-${k}">${l}</label><select id="rp-${k}" data-k="${k}">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(sel[k]) === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
  let h = '';
  if (sel.t === 'sup') {
    h = `<h3>หัวจ่ายลม</h3><div class="g">${selF('mode', 'ชนิด', [['down', 'ลงตรง (HEPA / laminar)'], ['4way', 'กระจาย 4 ทาง (ceiling diffuser)']])}
      ${selF('term', 'CFM มาจาก', [['', 'กรอกเอง'], ...terms().map(t => [t.id, 'หัว ' + t.name + ' จากระบบท่อ'])])}
      ${sel.term ? `<div><label>CFM (จากระบบท่อ)</label><input disabled value="${f1(supCfm(sel), 0)}"></div>` : inp('cfm', 'CFM')}
      ${inp('w', 'กว้าง (แกน X) m')}${inp('d', 'ยาว (แกน Z) m')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>`;
  } else if (sel.t === 'ret') {
    h = `<h3>ช่องลมกลับ</h3><div class="g">${selF('pos', 'ตำแหน่ง', [['low', 'ผนัง ระดับต่ำ'], ['ceil', 'บนฝ้า']])}
      ${inp('cfm', 'CFM (0 = แบ่งตามพื้นที่)')}${inp('w', sel.pos === 'low' ? 'ยาวตามผนัง m' : 'กว้าง (X) m')}
      ${sel.pos === 'low' ? inp('hg', 'สูงช่อง m') : inp('d', 'ยาว (Z) m')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>`;
  } else {
    h = `<h3>สิ่งกีดขวาง</h3><div class="g">${inp('w', 'กว้าง (X) m')}${inp('d', 'ยาว (Z) m')}${inp('h', 'สูง m')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>`;
  }
  el.innerHTML = h + `<button class="del" id="rDel" style="margin-top:10px">ลบรายการนี้</button>`;
}
$('rProps').addEventListener('input', e => {
  const k = e.target.dataset.k; if (!k || !sel) return;
  sel[k] = e.target.tagName === 'SELECT' ? e.target.value : +e.target.value;
  if (e.target.tagName === 'SELECT') props();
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

// ---------- ตัวคำนวณ ----------
function solve() {
  const r = room(), W = +r.W, L = +r.L, H = +r.H, V = W * L * H;
  const target = 42000; let h = Math.max(0.07, Math.cbrt(V / target));
  const nx = Math.max(6, Math.round(W / h)), ny = Math.max(6, Math.round(H / h)), nz = Math.max(6, Math.round(L / h));
  const hx = W / nx, hy = H / ny, hz = L / nz, N = nx * ny * nz;
  const C = (i, j, k) => i + nx * (j + ny * k);
  const IU = (i, j, k) => i + (nx + 1) * (j + ny * k), IV = (i, j, k) => i + nx * (j + (ny + 1) * k), IW = (i, j, k) => i + nx * (j + ny * k);
  const U = new Float64Array((nx + 1) * ny * nz), Vv = new Float64Array(nx * (ny + 1) * nz), Wv = new Float64Array(nx * ny * (nz + 1));
  const fU = new Uint8Array(U.length), fV = new Uint8Array(Vv.length), fW = new Uint8Array(Wv.length), solid = new Uint8Array(N);
  const obs = r.items.filter(i => i.t === 'obs'), sups = r.items.filter(i => i.t === 'sup' && supCfm(i) > 0), rets = r.items.filter(i => i.t === 'ret');
  if (!sups.length) throw new Error('ยังไม่มีหัวจ่ายที่มีลม');
  if (!rets.length) throw new Error('ต้องมีช่องลมกลับอย่างน้อย 1 ช่อง ไม่อย่างนั้นลมไม่มีทางออก');
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz;
    for (const o of obs) if (y < o.h && Math.abs(x - o.x) <= o.w / 2 && Math.abs(z - o.z) <= o.d / 2) { solid[C(i, j, k)] = 1; break; }
  }
  // ผนังและผิวสิ่งกีดขวาง = หน้าตายตัว
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) if (i === 0 || i === nx || solid[C(i - 1, j, k)] || solid[C(i, j, k)]) fU[IU(i, j, k)] = 1;
  for (let k = 0; k < nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) if (j === 0 || j === ny || solid[C(i, j - 1, k)] || solid[C(i, j, k)]) fV[IV(i, j, k)] = 1;
  for (let k = 0; k <= nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (k === 0 || k === nz || solid[C(i, j, k - 1)] || solid[C(i, j, k)]) fW[IW(i, j, k)] = 1;

  // หัวจ่าย: ลมเข้าทางฝ้า
  const supInfo = [];
  let Qs = 0;
  for (const s of sups) {
    const Q = supCfm(s) * CFM; Qs += Q;
    let faces = [];
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = (i + .5) * hx, z = (k + .5) * hz; if (Math.abs(x - s.x) <= s.w / 2 && Math.abs(z - s.z) <= s.d / 2) faces.push([i, k]); }
    if (!faces.length) faces = [[Math.min(nx - 1, Math.max(0, Math.floor(s.x / hx))), Math.min(nz - 1, Math.max(0, Math.floor(s.z / hz)))]];
    const vin = Q / (faces.length * hx * hz);
    for (const [i, k] of faces) Vv[IV(i, ny, k)] = -vin;
    supInfo.push({s, Q, vin, A: Math.max(s.w * s.d, faces.length * hx * hz)});
  }
  // ช่องลมกลับ: ลมออก
  const retFaces = rets.map(rt => {
    const f = [];
    if (rt.pos === 'low') {
      const wl = nearestWall(rt, r), y0 = 0.1, y1 = 0.1 + Math.max(+rt.hg || 0.3, hy);
      for (let j = 0; j < ny; j++) { const y = (j + .5) * hy; if (y < y0 || y > y1) continue;
        if (wl === 'x0' || wl === 'x1') { const i = wl === 'x0' ? 0 : nx; for (let k = 0; k < nz; k++) { const z = (k + .5) * hz; if (Math.abs(z - rt.z) <= rt.w / 2) f.push(['U', IU(i, j, k), wl === 'x0' ? -1 : 1, hy * hz]); } }
        else { const k = wl === 'z0' ? 0 : nz; for (let i = 0; i < nx; i++) { const x = (i + .5) * hx; if (Math.abs(x - rt.x) <= rt.w / 2) f.push(['W', IW(i, j, k), wl === 'z0' ? -1 : 1, hx * hy]); } } }
      if (!f.length) { const j = Math.min(ny - 1, Math.floor(0.25 / hy));
        if (wl === 'x0' || wl === 'x1') f.push(['U', IU(wl === 'x0' ? 0 : nx, j, Math.min(nz - 1, Math.floor(rt.z / hz))), wl === 'x0' ? -1 : 1, hy * hz]);
        else f.push(['W', IW(Math.min(nx - 1, Math.floor(rt.x / hx)), j, wl === 'z0' ? 0 : nz), wl === 'z0' ? -1 : 1, hx * hy]); }
    } else {
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = (i + .5) * hx, z = (k + .5) * hz; if (Math.abs(x - rt.x) <= rt.w / 2 && Math.abs(z - rt.z) <= rt.d / 2) f.push(['V', IV(i, ny, k), 1, hx * hz]); }
      if (!f.length) f.push(['V', IV(Math.min(nx - 1, Math.floor(rt.x / hx)), ny, Math.min(nz - 1, Math.floor(rt.z / hz))), 1, hx * hz]);
    }
    return f;
  });
  const wts = rets.map((rt, n) => (+rt.cfm > 0 ? +rt.cfm : retFaces[n].reduce((a, f) => a + f[3], 0)));
  const wsum = wts.reduce((a, b) => a + b, 0);
  rets.forEach((rt, n) => { const Qr = Qs * wts[n] / wsum, A = retFaces[n].reduce((a, f) => a + f[3], 0), v = Qr / A;
    for (const [t, id, sg] of retFaces[n]) (t === 'U' ? U : t === 'V' ? Vv : Wv)[id] = sg * v; });

  // สนามเจ็ตเริ่มต้น
  function jet(x, y, z, out) {
    out[0] = out[1] = out[2] = 0;
    for (const {s, Q, vin, A} of supInfo) {
      const dy = H - y; if (dy <= 0) continue;
      if (s.mode === '4way') {
        const a4 = Math.max(0.01, (s.w + s.d) * 2 * 0.04), V0 = Math.min(6, Q / a4);
        const arms = [[1, 0, s.x + s.w / 2, s.d], [-1, 0, s.x - s.w / 2, s.d], [0, 1, s.z + s.d / 2, s.w], [0, -1, s.z - s.d / 2, s.w]];
        for (const [ax, az, e0, len] of arms) {
          const dist = ax ? (x - e0) * ax : (z - e0) * az; if (dist <= 0) continue;
          const lat = ax ? Math.abs(z - s.z) : Math.abs(x - s.x), lw = len / 2 + 0.3 * dist; if (lat > lw) continue;
          const t = 0.05 + 0.11 * dist; if (dy > t) continue;
          const m = V0 * Math.min(1, 3.2 * Math.sqrt(len * 0.04) / dist) * (1 - dy / t) * (1 - 0.5 * lat / lw);
          out[0] += ax * m; out[2] += az * m;
        }
        if (Math.abs(x - s.x) <= s.w / 2 && Math.abs(z - s.z) <= s.d / 2 && dy < 0.15) out[1] -= vin * (1 - dy / 0.15);
      } else {
        const b = 0.09 * dy, ddx = Math.max(0, Math.abs(x - s.x) - s.w / 2), ddz = Math.max(0, Math.abs(z - s.z) - s.d / 2);
        if (ddx > b || ddz > b) continue;
        const m = vin * Math.min(1, 5 * Math.sqrt(A) / dy) * (1 - 0.6 * Math.max(ddx, ddz) / (b || 1)) * Math.min(1, y / 0.4);
        out[1] -= m;
      }
    }
  }
  const o = [0, 0, 0];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) { const id = IU(i, j, k); if (!fU[id]) { jet(i * hx, (j + .5) * hy, (k + .5) * hz, o); U[id] = o[0]; } }
  for (let k = 0; k < nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) { const id = IV(i, j, k); if (!fV[id]) { jet((i + .5) * hx, j * hy, (k + .5) * hz, o); Vv[id] = o[1]; } }
  for (let k = 0; k <= nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IW(i, j, k); if (!fW[id]) { jet((i + .5) * hx, (j + .5) * hy, k * hz, o); Wv[id] = o[2]; } }

  // projection: แก้ -Lp = -div ด้วย PCG
  const ax = 1 / (hx * hx), ay = 1 / (hy * hy), az = 1 / (hz * hz);
  const nb = new Int32Array(N * 6).fill(-1), diag = new Float64Array(N), rhs = new Float64Array(N);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue; let d = 0;
    if (!fU[IU(i, j, k)]) { nb[c * 6] = C(i - 1, j, k); d += ax; }
    if (!fU[IU(i + 1, j, k)]) { nb[c * 6 + 1] = C(i + 1, j, k); d += ax; }
    if (!fV[IV(i, j, k)]) { nb[c * 6 + 2] = C(i, j - 1, k); d += ay; }
    if (!fV[IV(i, j + 1, k)]) { nb[c * 6 + 3] = C(i, j + 1, k); d += ay; }
    if (!fW[IW(i, j, k)]) { nb[c * 6 + 4] = C(i, j, k - 1); d += az; }
    if (!fW[IW(i, j, k + 1)]) { nb[c * 6 + 5] = C(i, j, k + 1); d += az; }
    diag[c] = d;
    rhs[c] = -((U[IU(i + 1, j, k)] - U[IU(i, j, k)]) / hx + (Vv[IV(i, j + 1, k)] - Vv[IV(i, j, k)]) / hy + (Wv[IW(i, j, k + 1)] - Wv[IW(i, j, k)]) / hz);
  }
  const wv = [ax, ax, ay, ay, az, az];
  let fluid = 0, mean = 0; for (let c = 0; c < N; c++) if (!solid[c]) { fluid++; mean += rhs[c]; }
  mean /= fluid; for (let c = 0; c < N; c++) if (!solid[c]) rhs[c] -= mean;
  const Aop = (p, out) => { for (let c = 0; c < N; c++) { if (solid[c] || !diag[c]) { out[c] = 0; continue; } let s = diag[c] * p[c]; for (let q = 0; q < 6; q++) { const n = nb[c * 6 + q]; if (n >= 0) s -= wv[q] * p[n]; } out[c] = s; } };
  const p = new Float64Array(N), res = Float64Array.from(rhs), z = new Float64Array(N), d = new Float64Array(N), Ad = new Float64Array(N);
  const prec = () => { for (let c = 0; c < N; c++) z[c] = diag[c] ? res[c] / diag[c] : 0; };
  const dot = (a, b) => { let s = 0; for (let c = 0; c < N; c++) s += a[c] * b[c]; return s; };
  prec(); d.set(z); let rz = dot(res, z); const r0 = Math.sqrt(dot(res, res)) || 1;
  for (let it = 0; it < 900; it++) {
    Aop(d, Ad); const al = rz / (dot(d, Ad) || 1e-30);
    for (let c = 0; c < N; c++) { p[c] += al * d[c]; res[c] -= al * Ad[c]; }
    if (Math.sqrt(dot(res, res)) / r0 < 1e-6) break;
    prec(); const rz2 = dot(res, z), be = rz2 / rz; rz = rz2;
    for (let c = 0; c < N; c++) d[c] = z[c] + be * d[c];
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { const id = IU(i, j, k); if (!fU[id]) U[id] -= (p[C(i, j, k)] - p[C(i - 1, j, k)]) / hx; }
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IV(i, j, k); if (!fV[id]) Vv[id] -= (p[C(i, j, k)] - p[C(i, j - 1, k)]) / hy; }
  for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IW(i, j, k); if (!fW[id]) Wv[id] -= (p[C(i, j, k)] - p[C(i, j, k - 1)]) / hz; }

  // การสุ่มค่าความเร็วที่จุดใดๆ
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  function tri(A, ni, nj, nk, fi, fj, fk) {
    fi = cl(fi, 0, ni - 1); fj = cl(fj, 0, nj - 1); fk = cl(fk, 0, nk - 1);
    const i0 = Math.min(ni - 2, Math.floor(fi)), j0 = Math.min(nj - 2, Math.floor(fj)), k0 = Math.min(nk - 2, Math.floor(fk));
    const a = fi - i0, b = fj - j0, g = fk - k0, I = (i, j, k) => A[i + ni * (j + nj * k)];
    return (1 - g) * ((1 - b) * ((1 - a) * I(i0, j0, k0) + a * I(i0 + 1, j0, k0)) + b * ((1 - a) * I(i0, j0 + 1, k0) + a * I(i0 + 1, j0 + 1, k0)))
      + g * ((1 - b) * ((1 - a) * I(i0, j0, k0 + 1) + a * I(i0 + 1, j0, k0 + 1)) + b * ((1 - a) * I(i0, j0 + 1, k0 + 1) + a * I(i0 + 1, j0 + 1, k0 + 1)));
  }
  const vel = (x, y, z, out) => {
    out[0] = tri(U, nx + 1, ny, nz, x / hx, y / hy - .5, z / hz - .5);
    out[1] = tri(Vv, nx, ny + 1, nz, x / hx - .5, y / hy, z / hz - .5);
    out[2] = tri(Wv, nx, ny, nz + 1, x / hx - .5, y / hy - .5, z / hz);
  };
  const inSolid = (x, y, z) => { const i = Math.floor(x / hx), j = Math.floor(y / hy), k = Math.floor(z / hz); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && solid[C(i, j, k)]; };

  // ค่าสรุปในโซนคนอยู่ 0.1–1.8 ม.
  let cnt = 0, sum = 0, still = 0, draft = 0, vmax = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue;
    const u = (U[IU(i, j, k)] + U[IU(i + 1, j, k)]) / 2, v = (Vv[IV(i, j, k)] + Vv[IV(i, j + 1, k)]) / 2, w = (Wv[IW(i, j, k)] + Wv[IW(i, j, k + 1)]) / 2, sp = Math.hypot(u, v, w);
    const y = (j + .5) * hy; if (y >= 0.1 && y <= 1.8) { cnt++; sum += sp; if (sp < 0.05) still++; if (sp > 0.25) draft++; }
    if (sp > vmax) vmax = sp;
  }
  return {r, W, L, H, hx, hy, hz, nx, ny, nz, vel, inSolid, supInfo, Qs, V,
    met: {ach: Qs * 3600 / V, mean: cnt ? sum / cnt : 0, still: cnt ? still / cnt : 0, draft: cnt ? draft / cnt : 0, vmax}};
}

function trace(F, all) {
  const lines = [], o = [0, 0, 0], m = [0, 0, 0], ds = 0.35 * Math.min(F.hx, F.hy, F.hz), maxLen = 3 * (F.W + F.L + F.H);
  const run = (x, y, z, dir) => {
    const pts = [];
    for (let n = 0, len = 0; n < 2500 && len < maxLen; n++) {
      F.vel(x, y, z, o); const sp = Math.hypot(o[0], o[1], o[2]);
      pts.push(x, y, z, sp);
      if (sp < 0.004) break;
      const k = dir * ds / sp;
      F.vel(x + o[0] * k / 2, y + o[1] * k / 2, z + o[2] * k / 2, m); const s2 = Math.hypot(m[0], m[1], m[2]) || sp;
      x += m[0] * dir * ds / s2; y += m[1] * dir * ds / s2; z += m[2] * dir * ds / s2; len += ds;
      if (x < 0 || y < 0 || z < 0 || x > F.W || y > F.H || z > F.L || F.inSolid(x, y, z)) break;
    }
    if (pts.length >= 12) lines.push(pts);
  };
  for (const {s} of F.supInfo) {
    const n = Math.max(3, Math.min(6, Math.round(Math.sqrt(s.w * s.d) * 7)));
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) run(s.x - s.w / 2 + s.w * (a + .5) / n, F.H - 0.03, s.z - s.d / 2 + s.d * (b + .5) / n, 1);
  }
  if (all) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 140; n++) { const x = rnd() * F.W, y = 0.1 + rnd() * (F.H - 0.2), z = rnd() * F.L; if (!F.inSolid(x, y, z)) run(x, y, z, 1); } }
  return lines;
}

// ---------- 3D ----------
let R3 = null;
const cmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.1, 0.25, 0.9]], [0.3, [0, 0.75, 0.9]], [0.5, [0.1, 0.8, 0.25]], [0.72, [0.98, 0.85, 0.1]], [1, [0.9, 0.1, 0.08]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };

function show3d(F, lines) {
  if (typeof THREE === 'undefined') { $('rMsg').textContent = 'โหลดตัวแสดงผล 3D ไม่ได้ ตรวจอินเทอร์เน็ต'; return; }
  const box = $('v3'), Wd = box.clientWidth, Ht = Math.round(Math.min(620, Math.max(320, Wd * 0.75)));
  if (!R3) {
    const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true}); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); box.appendChild(renderer.domElement);
    const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 500), ctl = new THREE.OrbitControls(cam, renderer.domElement); ctl.enableDamping = true;
    R3 = {renderer, cam, ctl, scene: null, parts: null, t: 0};
    const ro = new ResizeObserver(() => { const w = box.clientWidth, h = Math.round(Math.min(620, Math.max(320, w * 0.75))); renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }); ro.observe(box);
    const loop = () => { requestAnimationFrame(loop); if (!R3.scene) return; R3.ctl.update(); if (R3.parts && !reduce && !R3.paused) stepParts(); R3.renderer.render(R3.scene, R3.cam); };
    loop();
  }
  R3.renderer.setSize(Wd, Ht); R3.cam.aspect = Wd / Ht; R3.cam.updateProjectionMatrix();
  const sc = new THREE.Scene(), ink = new THREE.Color(0x2b3136), cx = F.W / 2, cz = F.L / 2;
  const P = (x, y, z) => new THREE.Vector3(x - cx, y, z - cz);
  const edge = (geo, col, x, y, z, op = 1) => { const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({color: col, transparent: op < 1, opacity: op})); e.position.copy(P(x, y, z)); sc.add(e); return e; };
  edge(new THREE.BoxGeometry(F.W, F.H, F.L), ink, cx, F.H / 2, cz, 0.7);
  const grid = new THREE.GridHelper(Math.max(F.W, F.L), Math.round(Math.max(F.W, F.L)), ink, ink); grid.material.transparent = true; grid.material.opacity = 0.08; sc.add(grid);
  const rect = (x0, y0, z0, x1, y1, z1, col) => {
    const g = new THREE.BufferGeometry().setFromPoints(y0 === y1 ? [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), P(x0, y0, z0)] : x0 === x1 ? [P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), P(x0, y0, z0)] : [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y0, z0)]);
    sc.add(new THREE.Line(g, new THREE.LineBasicMaterial({color: col})));
  };
  for (const it of F.r.items) {
    if (it.t === 'sup') rect(it.x - it.w / 2, F.H - 0.005, it.z - it.d / 2, it.x + it.w / 2, F.H - 0.005, it.z + it.d / 2, 0x1f5fbf);
    else if (it.t === 'ret') {
      if (it.pos === 'ceil') rect(it.x - it.w / 2, F.H - 0.005, it.z - it.d / 2, it.x + it.w / 2, F.H - 0.005, it.z + it.d / 2, 0xd81f14);
      else { const wl = nearestWall(it, F.r), y0 = 0.1, y1 = 0.1 + (+it.hg || 0.3);
        if (wl === 'x0' || wl === 'x1') { const x = wl === 'x0' ? 0.005 : F.W - 0.005; rect(x, y0, it.z - it.w / 2, x, y1, it.z + it.w / 2, 0xd81f14); }
        else { const z = wl === 'z0' ? 0.005 : F.L - 0.005; rect(it.x - it.w / 2, y0, z, it.x + it.w / 2, y1, z, 0xd81f14); } }
    } else {
      const g = new THREE.BoxGeometry(it.w, it.h, it.d), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({color: 0x8a949c, transparent: true, opacity: 0.25, depthWrite: false}));
      mesh.position.copy(P(it.x, it.h / 2, it.z)); sc.add(mesh); edge(g, 0x5a646d, it.x, it.h / 2, it.z);
    }
  }
  // ความเร็วอ้างอิงของสี
  const sp = []; lines.forEach(l => { for (let i = 3; i < l.length; i += 4) sp.push(l[i]); }); sp.sort((a, b) => a - b);
  const vref = Math.max(0.05, sp[Math.floor(sp.length * 0.97)] || 0.5);
  const pos = [], col = [];
  for (const l of lines) for (let i = 0; i + 4 < l.length; i += 4) {
    const a = cmap(l[i + 3] / vref), b = cmap(l[i + 7] / vref);
    pos.push(l[i] - cx, l[i + 1], l[i + 2] - cz, l[i + 4] - cx, l[i + 5], l[i + 6] - cz); col.push(...a, ...b);
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sc.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: 0.85})));
  // อนุภาควิ่งตามเส้น
  const per = 3, np = lines.length * per, pp = new Float32Array(np * 3), pc = new Float32Array(np * 3), st = [];
  lines.forEach((l, li) => { for (let q = 0; q < per; q++) st.push({l, i: Math.floor(Math.random() * (l.length / 4))}); });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
  const size = Math.max(F.W, F.L) * 0.012;
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({size, vertexColors: true}));
  sc.add(pts);
  R3.parts = {st, pp, pc, pg, cx, cz, vref, ds: 0.35 * Math.min(F.hx, F.hy, F.hz)};
  R3.scene = sc;
  const D = Math.max(F.W, F.L, F.H);
  const rad = Math.hypot(F.W, F.H, F.L) / 2, dist = rad / Math.sin(THREE.MathUtils.degToRad(R3.cam.fov / 2)) * (R3.cam.aspect < 1 ? 1.25 / R3.cam.aspect : 1.05), dv = new THREE.Vector3(1, 0.85, 1.15).normalize().multiplyScalar(dist); R3.cam.position.set(dv.x, F.H * 0.4 + dv.y, dv.z); R3.ctl.target.set(0, F.H * 0.4, 0); R3.ctl.update();
  stepParts(true);
  $('rLeg').innerHTML = `<span>0</span><i></i><span>${f1(vref, 2)} m/s</span>`;
}
let last = performance.now();
function stepParts(init) {
  const P = R3.parts, now = performance.now(), dt = init ? 0 : Math.min(0.05, (now - last) / 1000); last = now;
  P.st.forEach((s, n) => {
    const l = s.l, cnt = l.length / 4; let i = Math.floor(s.i);
    const v = l[i * 4 + 3]; s.i += Math.max(0.15, v * dt * 1.6 / P.ds * 4) * (init ? 0 : 1);
    if (s.i >= cnt - 1) s.i = 0; i = Math.floor(s.i);
    P.pp[n * 3] = l[i * 4] - P.cx; P.pp[n * 3 + 1] = l[i * 4 + 1]; P.pp[n * 3 + 2] = l[i * 4 + 2] - P.cz;
    const c = cmap(l[i * 4 + 3] / P.vref); P.pc[n * 3] = c[0]; P.pc[n * 3 + 1] = c[1]; P.pc[n * 3 + 2] = c[2];
  });
  P.pg.attributes.position.needsUpdate = true; P.pg.attributes.color.needsUpdate = true;
}

$('rRun').addEventListener('click', () => {
  $('rMsg').textContent = 'กำลังคำนวณ…'; $('rRun').disabled = true;
  setTimeout(() => {
    try {
      const t0 = performance.now(), F = solve(), lines = trace(F, $('rAll').checked);
      show3d(F, lines);
      const m = F.met;
      $('rMet').innerHTML = [
        [f1(F.Qs / CFM, 0) + ' CFM', 'ลมจ่ายรวม'], [f1(m.ach, 1), 'อัตราเปลี่ยนอากาศ ACH (ครั้ง/ชม.)'],
        [f1(m.mean, 2) + ' m/s', 'ความเร็วเฉลี่ยโซนคน 0.1–1.8 ม.'], [f1(m.still * 100, 0) + '%', 'โซนคนที่ลมนิ่ง < 0.05 m/s'],
        [f1(m.draft * 100, 0) + '%', 'โซนคนที่ลมแรง > 0.25 m/s (เสี่ยงรู้สึกลมโกรก)'], [`${F.nx}×${F.ny}×${F.nz}`, 'จำนวนช่องคำนวณ']
      ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
      $('rMsg').textContent = `คำนวณเสร็จใน ${f1((performance.now() - t0) / 1000, 1)} วินาที · ลากเพื่อหมุน บีบ/เลื่อนเพื่อซูม`;
    } catch (err) { $('rMsg').textContent = err.message || String(err); console.error(err); }
    $('rRun').disabled = false;
  }, 30);
});
$('rClear').addEventListener('click', () => { const r = room(); if ($('rClear').dataset.sure !== '1') { $('rClear').dataset.sure = '1'; $('rClear').textContent = 'กดอีกครั้งเพื่อล้าง'; return; } $('rClear').dataset.sure = ''; $('rClear').textContent = 'ล้างผังทั้งหมด'; r.items = []; sel = null; props(); save(); draw(); });
$('rPause').addEventListener('click', () => { if (R3) { R3.paused = !R3.paused; $('rPause').textContent = R3.paused ? 'เล่นอนุภาค' : 'หยุดอนุภาค'; } });
$('rReset').addEventListener('click', () => { AF.S.room = exRoom(); sel = null; pdfImg = null; syncRoom(); props(); save(); fit(); });

// เริ่มต้น
AF.onLoad = () => { sel = null; syncRoom(); props(); sizeCanvas(); fit(); };
const ro = new ResizeObserver(() => { sizeCanvas(); draw(); }); ro.observe(cv);
room(); syncRoom(); setTool('sel'); props(); sizeCanvas(); fit();
window.__room = {solve, trace};
})();
