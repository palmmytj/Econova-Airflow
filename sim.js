// Web Worker: จำลองการไหลของอากาศ + อุณหภูมิในห้องแบบ transient
// semi-Lagrangian advection + eddy viscosity + Boussinesq buoyancy + pressure projection (MAC grid)
// เฉลี่ยตามเวลาช่วงท้ายเพื่อได้สนามเฉลี่ย (คล้าย RANS แบบหยาบ)
'use strict';
const CFM = 0.000471947, RHO = 1.2, CP = 1005, G = 9.81;
self.onmessage = e => {
  try {
    const out = run(e.data, p => self.postMessage({type: 'prog', p}));
    self.postMessage(Object.assign({type: 'done'}, out), [out.U.buffer, out.V.buffer, out.Wf.buffer, out.T.buffer, out.Age.buffer, out.solid.buffer]);
  } catch (err) { self.postMessage({type: 'err', msg: err.message || String(err)}); }
};
function nearestWall(it, W, L) {
  const c = [[Math.abs(it.x), 'x0'], [Math.abs(W - it.x), 'x1'], [Math.abs(it.z), 'z0'], [Math.abs(L - it.z), 'z1']];
  c.sort((a, b) => a[0] - b[0]); return c[0][1];
}

function run(d, prog) {
  const W = +d.W, L = +d.L, H = +d.H, V = W * L * H, th = d.th || {};
  const target = d.quality === 'fine' ? 36000 : 16000;
  const h0 = Math.max(0.06, Math.cbrt(V / target));
  const nx = Math.max(8, Math.round(W / h0)), ny = Math.max(8, Math.round(H / h0)), nz = Math.max(8, Math.round(L / h0));
  const hx = W / nx, hy = H / ny, hz = L / nz, N = nx * ny * nz, hmin = Math.min(hx, hy, hz), Vc = hx * hy * hz;
  const C = (i, j, k) => i + nx * (j + ny * k);
  const IU = (i, j, k) => i + (nx + 1) * (j + ny * k), IV = (i, j, k) => i + nx * (j + (ny + 1) * k), IW = (i, j, k) => i + nx * (j + ny * k);
  const nU = (nx + 1) * ny * nz, nV = nx * (ny + 1) * nz, nW = nx * ny * (nz + 1);
  const U = new Float64Array(nU), Vv = new Float64Array(nV), Wv = new Float64Array(nW), T = new Float64Array(N);
  const fU = new Uint8Array(nU), fV = new Uint8Array(nV), fW = new Uint8Array(nW), solid = new Uint8Array(N);
  const obs = d.items.filter(i => i.t === 'obs'), sups = d.items.filter(i => i.t === 'sup' && i.cfm > 0), rets = d.items.filter(i => i.t === 'ret'), exhs = d.items.filter(i => i.t === 'exh' && +i.cfm > 0);
  const walls = d.items.filter(i => i.t === 'wall'), doors = d.items.filter(i => i.t === 'door');
  if (!sups.length) throw new Error('ยังไม่มีหัวจ่ายที่มีลม');
  if (!rets.length && !exhs.length) throw new Error('ต้องมีช่องลมกลับหรือช่องลมดูดทิ้งอย่างน้อย 1 ช่อง ไม่อย่างนั้นลมไม่มีทางออก');
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  const span = (c, w, h, n) => { let a = Math.round((c - w / 2) / h), b = Math.round((c + w / 2) / h); a = cl(a, 0, n - 1); b = cl(b, a + 1, n); return [a, b]; };

  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz;
    for (const o of obs) if (y < o.h && Math.abs(x - o.x) <= o.w / 2 && Math.abs(z - o.z) <= o.d / 2) { solid[C(i, j, k)] = 1; break; }
  }
  // ผนังภายใน (หนาอย่างน้อย 1 ช่อง) และประตู
  const lineCells = (it, len) => {   // คืนค่า [แกน, ดัชนีแนวขวาง, a0, a1]
    const hor = it.ax ? it.ax === 'x' : Math.abs(it.x2 - it.x1) >= Math.abs(it.z2 - it.z1);
    if (hor) { const z = it.ax ? it.z : it.z1, a = it.ax ? it.x - len / 2 : Math.min(it.x1, it.x2), b = it.ax ? it.x + len / 2 : Math.max(it.x1, it.x2);
      return ['x', cl(Math.floor(z / hz), 0, nz - 1), cl(Math.round(a / hx), 0, nx), cl(Math.round(b / hx), 0, nx)]; }
    const x = it.ax ? it.x : it.x1, a = it.ax ? it.z - len / 2 : Math.min(it.z1, it.z2), b = it.ax ? it.z + len / 2 : Math.max(it.z1, it.z2);
    return ['z', cl(Math.floor(x / hx), 0, nx - 1), cl(Math.round(a / hz), 0, nz), cl(Math.round(b / hz), 0, nz)];
  };
  for (const w of walls) { const [ax, t, a0, a1] = lineCells(w, 0), top = +w.h > 0 ? Math.min(H, +w.h) : H;
    for (let j = 0; j < ny; j++) { if ((j + .5) * hy > top) continue; for (let q = a0; q < Math.max(a1, a0 + 1); q++) solid[ax === 'x' ? C(q, j, t) : C(t, j, q)] = 1; } }
  for (const dr0 of doors) {
    // ยึดประตูเข้ากับผนังที่ใกล้ที่สุด (กันกรณีผนังถูกเลื่อนแล้วประตูไม่ตาม)
    const dr = Object.assign({}, dr0); let best = 0.5;
    for (const w of walls) { const hor = Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1), lo = hor ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2), hi = hor ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2);
      const along = hor ? dr.x : dr.z, off = hor ? Math.abs(dr.z - w.z1) : Math.abs(dr.x - w.x1);
      if (along >= lo - 0.2 && along <= hi + 0.2 && off < best) { best = off; dr.ax = hor ? 'x' : 'z'; if (hor) dr.z = w.z1; else dr.x = w.x1; } }
    const [ax, t, a0, a1] = lineCells(dr, +dr.w || 0.9), top = +dr.h || 2.1;
    for (let j = 0; j < ny; j++) { if ((j + .5) * hy > top) continue; for (let q = a0; q < Math.max(a1, a0 + 1); q++) solid[ax === 'x' ? C(q, j, t) : C(t, j, q)] = 0; }
    for (const o of obs) for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz; if (y < o.h && Math.abs(x - o.x) <= o.w / 2 && Math.abs(z - o.z) <= o.d / 2) solid[C(i, j, k)] = 1; } }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) if (i === 0 || i === nx || solid[C(i - 1, j, k)] || solid[C(i, j, k)]) fU[IU(i, j, k)] = 1;
  for (let k = 0; k < nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) if (j === 0 || j === ny || solid[C(i, j - 1, k)] || solid[C(i, j, k)]) fV[IV(i, j, k)] = 1;
  for (let k = 0; k <= nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (k === 0 || k === nz || solid[C(i, j, k - 1)] || solid[C(i, j, k)]) fW[IW(i, j, k)] = 1;

  // ---- หัวจ่าย ----
  let Qs = 0, vref = 0.2, QT = 0;
  const forceU = [], forceV = [], forceW = [], tfix = [], supOut = [], usedF = new Set();
  const vg = (Qa, Va, Ag) => Math.max(Qa / Ag, Math.min(Va, Math.sqrt(Qa * Va / Ag)));   // ความเร็วบนกริดที่ให้โมเมนตัมใกล้ของจริง
  for (const s of sups) {
    const Q = s.cfm * CFM, Ts = +s.ts; Qs += Q; QT += Q * Ts;
    const Vr = Q / Math.max(1e-4, s.ak) * (s.vf || 1);
    if (s.mount === 'wall') {
      const wl = nearestWall(s, W, L), [j0, j1] = span(s.my, s.hg, hy, ny), out = {mount: 'wall', wl, y0: j0 * hy, y1: j1 * hy, Ts};
      const faces = [];
      if (wl === 'x0' || wl === 'x1') { const [k0, k1] = span(s.z, s.w, hz, nz); out.a0 = k0 * hz; out.a1 = k1 * hz;
        for (let j = j0; j < j1; j++) for (let k = k0; k < k1; k++) { const i = wl === 'x0' ? 0 : nx, ic = wl === 'x0' ? 0 : nx - 1; if (!solid[C(ic, j, k)]) faces.push(['U', IU(i, j, k), IU(wl === 'x0' ? 1 : nx - 1, j, k), C(ic, j, k)]); } }
      else { const [i0, i1] = span(s.x, s.w, hx, nx); out.a0 = i0 * hx; out.a1 = i1 * hx;
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const k = wl === 'z0' ? 0 : nz, kc = wl === 'z0' ? 0 : nz - 1; if (!solid[C(i, j, kc)]) faces.push(['W', IW(i, j, k), IW(i, j, wl === 'z0' ? 1 : nz - 1), C(i, j, kc)]); } }
      if (!faces.length) throw new Error(`หัวจ่ายติดผนังที่ X ${s.x.toFixed(1)} Z ${s.z.toFixed(1)} ถูกผนังหรือสิ่งกีดขวางบังทั้งหมด ย้ายตำแหน่งหน่อย`);
      const Ag = faces.length * (faces[0][0] === 'U' ? hy * hz : hx * hy), vin = Q / Ag, sg = wl === 'x0' || wl === 'z0' ? 1 : -1, g = vg(Q, Vr, Ag);
      for (const [t, id, id2, c] of faces) { usedF.add(t + id); if (t === 'U') { U[id] = sg * vin; forceU.push(id2, sg * g); } else { Wv[id] = sg * vin; forceW.push(id2, sg * g); } tfix.push(c, Ts); }
      vref = Math.max(vref, g); supOut.push(out); continue;
    }
    let [i0, i1] = span(s.x, s.w, hx, nx), [k0, k1] = span(s.z, s.d, hz, nz);
    // แอร์ 4 ทิศทาง: ลมออกรอบขอบ ช่องดูดกลับตรงกลาง (ถ้ากริดหยาบจนไม่เหลือขอบ ขยายขอบออกไป 1 ช่อง)
    let hl = null; if (+s.hole > 0) { const [a0, a1] = span(s.x, s.hole, hx, nx), [b0, b1] = span(s.z, s.hole, hz, nz); hl = [a0, a1, b0, b1];
      if (a0 <= i0 && a1 >= i1 && b0 <= k0 && b1 >= k1) { i0 = Math.max(0, i0 - 1); i1 = Math.min(nx, i1 + 1); k0 = Math.max(0, k0 - 1); k1 = Math.min(nz, k1 + 1); } }
    const inHole = (i, k) => hl && i >= hl[0] && i < hl[1] && k >= hl[2] && k < hl[3];
    let nf = 0; for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) if (!solid[C(i, ny - 1, k)] && !inHole(i, k)) nf++;
    if (!nf) throw new Error(`หัวจ่ายที่ X ${s.x.toFixed(1)} Z ${s.z.toFixed(1)} อยู่บนผนังพอดี ย้ายออกจากแนวผนังหน่อย`);
    const Ag = nf * hx * hz, vin = Q / Ag;
    for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) if (!solid[C(i, ny - 1, k)] && !inHole(i, k)) { Vv[IV(i, ny, k)] = -vin; usedF.add('V' + IV(i, ny, k)); tfix.push(C(i, ny - 1, k), Ts); }
    vref = Math.max(vref, vin);
    const out = {mount: 'ceil', down: !!s.down, blow: s.blow || '', x0: i0 * hx, x1: i1 * hx, z0: k0 * hz, z1: k1 * hz, Ts};
    if (s.down) {
      const g = vg(Q, Vr, Ag);
      for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) if (!solid[C(i, ny - 1, k)] && !solid[C(i, ny - 2, k)]) forceV.push(IV(i, ny - 1, k), -g);
      vref = Math.max(vref, g);
    } else {
      const jt = ny - 1, sides = s.blow || 'xXzZ', ns = sides.length || 1, Qa = Q / ns;
      const add = (arr, list, sg, area) => { const Aa = list.length * area, g = vg(Qa, Vr, Aa); for (const id of list) arr.push(id, sg * g); vref = Math.max(vref, g); };
      const L1 = [], L2 = [], L3 = [], L4 = [];
      for (let k = k0; k < k1; k++) { if (i0 > 0) L1.push(IU(i0, jt, k)); if (i1 < nx) L2.push(IU(i1, jt, k)); }
      for (let i = i0; i < i1; i++) { if (k0 > 0) L3.push(IW(i, jt, k0)); if (k1 < nz) L4.push(IW(i, jt, k1)); }
      if (sides.includes('x') && L1.length) add(forceU, L1, -1, hy * hz);
      if (sides.includes('X') && L2.length) add(forceU, L2, 1, hy * hz);
      if (sides.includes('z') && L3.length) add(forceW, L3, -1, hx * hy);
      if (sides.includes('Z') && L4.length) add(forceW, L4, 1, hx * hy);
    }
    supOut.push(out);
  }
  const Tsup = QT / Qs;
  // ---- ช่องลมกลับ ----
  const retCells = [], exhCells = [];
  const facesOf = (rt, cellsOut) => {
    const f = [];
    if (rt.pos === 'low' || rt.pos === 'high') {
      const wl = nearestWall(rt, W, L), hg = +rt.hg || 0.3, yc0 = rt.yc != null ? +rt.yc : rt.pos === 'low' ? 0.1 + hg / 2 : H - 0.25 - hg / 2;
      for (const dy of [0, hy, -hy, 2 * hy, -2 * hy]) { const yc = Math.min(H - hg / 2, Math.max(hg / 2, yc0 + dy)), [j0, j1] = span(yc, hg, hy, ny);
      for (let j = j0; j < j1; j++) {
        if (wl === 'x0' || wl === 'x1') { const [k0, k1] = span(rt.z, rt.w, hz, nz), i = wl === 'x0' ? 0 : nx; for (let k = k0; k < k1; k++) { const c = C(wl === 'x0' ? 0 : nx - 1, j, k); if (solid[c] || usedF.has('U' + IU(i, j, k))) continue; f.push(['U', IU(i, j, k), wl === 'x0' ? -1 : 1, hy * hz]); cellsOut.push(c); } }
        else { const [i0, i1] = span(rt.x, rt.w, hx, nx), k = wl === 'z0' ? 0 : nz; for (let i = i0; i < i1; i++) { const c = C(i, j, wl === 'z0' ? 0 : nz - 1); if (solid[c] || usedF.has('W' + IW(i, j, k))) continue; f.push(['W', IW(i, j, k), wl === 'z0' ? -1 : 1, hx * hy]); cellsOut.push(c); } }
      }
      if (f.length || rt.yc == null) break; }
    } else {
      const [i0, i1] = span(rt.x, rt.w, hx, nx), [k0, k1] = span(rt.z, rt.d, hz, nz);
      for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) { const c = C(i, ny - 1, k); if (solid[c] || usedF.has('V' + IV(i, ny, k))) continue; f.push(['V', IV(i, ny, k), 1, hx * hz]); cellsOut.push(c); }
    }
    if (!f.length) throw new Error(`ช่อง${rt.t === 'exh' ? 'ลมดูดทิ้ง' : 'ลมกลับ'}ที่ X ${rt.x.toFixed(1)} Z ${rt.z.toFixed(1)} ถูกผนังหรือสิ่งกีดขวางบังทั้งหมด ย้ายตำแหน่งหน่อย`);
    return f;
  };
  const retFaces = rets.map(rt => facesOf(rt, retCells)), exhFaces = exhs.map(e => facesOf(e, exhCells));
  const Qe = exhs.reduce((a, e) => a + e.cfm * CFM, 0);
  if (Qe > Qs * 1.001) throw new Error(`ลมดูดทิ้งรวม ${Math.round(Qe / CFM)} CFM มากกว่าลมจ่าย ${Math.round(Qs / CFM)} CFM ห้องจะเป็นแรงดันลบ ลด exhaust หรือเพิ่มลมจ่าย`);
  const fixed = rets.filter(rt => rt.fix != null), free = rets.filter(rt => rt.fix == null), Qfix = fixed.reduce((a, rt) => a + Math.max(0, +rt.fix) * CFM, 0);
  if (Qe + Qfix > Qs * 1.001) throw new Error(`ห้องเป็นแรงดันลบ ${Math.round((Qe + Qfix - Qs) / CFM)} CFM: แอร์แบบหมุนเวียนดูดลมกลับเท่าที่เป่าออก จึงไม่ได้เติมลมเข้าห้อง ต้องมีหัวจ่ายลมเติม หรือใส่ CFM เติมอากาศภายนอก (OA) ของแอร์ ให้พอกับลมดูดทิ้ง`);
  if (!free.length && Qs - Qe - Qfix > Qs * 0.001) throw new Error(`ลมเข้าห้องมากกว่าลมออก ${Math.round((Qs - Qe - Qfix) / CFM)} CFM (ห้องเป็นแรงดันบวก) ต้องมีช่องลมกลับ ช่องลมดูดทิ้ง หรือช่องระบายรับส่วนที่เกินนี้`);
  exhs.forEach((e, n) => { const A = exhFaces[n].reduce((a, f) => a + f[3], 0) || 1, v = e.cfm * CFM / A;
    for (const [t, id, sg] of exhFaces[n]) (t === 'U' ? U : t === 'V' ? Vv : Wv)[id] = sg * v; vref = Math.max(vref, v); });
  const Qr = Math.max(0, Qs - Qe - Qfix);
  fixed.forEach(rt => { const fs = retFaces[rets.indexOf(rt)], A = fs.reduce((a, f) => a + f[3], 0) || 1, v = Math.max(0, +rt.fix) * CFM / A; for (const [t, id, sg] of fs) (t === 'U' ? U : t === 'V' ? Vv : Wv)[id] = sg * v; vref = Math.max(vref, v); });
  const wts = free.map(rt => (+rt.cfm > 0 ? +rt.cfm : retFaces[rets.indexOf(rt)].reduce((a, f) => a + f[3], 0)));
  const wsum = wts.reduce((a, b) => a + b, 0) || 1;
  free.forEach((rt, m) => { const n = rets.indexOf(rt), A = retFaces[n].reduce((a, f) => a + f[3], 0) || 1, v = Qr * wts[m] / wsum / A;
    for (const [t, id, sg] of retFaces[n]) (t === 'U' ? U : t === 'V' ? Vv : Wv)[id] = sg * v; vref = Math.max(vref, v); });

  // ---- ตรวจห้องย่อยที่ปิดสนิท ----
  { const comp = new Int32Array(N).fill(-1), net = [], stack = [];
    const out = (i, j, k) => { let f = 0; // ลมออกสุทธิผ่านหน้าตายตัวของช่องนี้
      if (fU[IU(i, j, k)]) f -= U[IU(i, j, k)] * hy * hz; if (fU[IU(i + 1, j, k)]) f += U[IU(i + 1, j, k)] * hy * hz;
      if (fV[IV(i, j, k)]) f -= Vv[IV(i, j, k)] * hx * hz; if (fV[IV(i, j + 1, k)]) f += Vv[IV(i, j + 1, k)] * hx * hz;
      if (fW[IW(i, j, k)]) f -= Wv[IW(i, j, k)] * hx * hy; if (fW[IW(i, j, k + 1)]) f += Wv[IW(i, j, k + 1)] * hx * hy; return f; };
    for (let c0 = 0; c0 < N; c0++) { if (solid[c0] || comp[c0] >= 0) continue; const id = net.length; net.push(0); comp[c0] = id; stack.push(c0);
      while (stack.length) { const c = stack.pop(), i = c % nx, j = ((c / nx) | 0) % ny, k = (c / (nx * ny)) | 0; net[id] += out(i, j, k);
        const nbs = [[i > 0 && !fU[IU(i, j, k)], c - 1], [i < nx - 1 && !fU[IU(i + 1, j, k)], c + 1], [j > 0 && !fV[IV(i, j, k)], c - nx], [j < ny - 1 && !fV[IV(i, j + 1, k)], c + nx], [k > 0 && !fW[IW(i, j, k)], c - nx * ny], [k < nz - 1 && !fW[IW(i, j, k + 1)], c + nx * ny]];
        for (const [ok, n] of nbs) if (ok && !solid[n] && comp[n] < 0) { comp[n] = id; stack.push(n); } } }
    const bad = net.findIndex(v => Math.abs(v) > Qs * 0.02);
    if (bad >= 0) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let c = 0; c < N; c++) if (comp[c] === bad) { const i = c % nx, k = (c / (nx * ny)) | 0; x0 = Math.min(x0, i * hx); x1 = Math.max(x1, (i + 1) * hx); z0 = Math.min(z0, k * hz); z1 = Math.max(z1, (k + 1) * hz); }
      const v = Math.round(net[bad] / CFM);
      throw new Error(`ห้องย่อยช่วง X ${x0.toFixed(1)}–${x1.toFixed(1)} ม. Z ${z0.toFixed(1)}–${z1.toFixed(1)} ม. ถูกผนังปิดสนิท แต่ลม${v < 0 ? 'เข้า' : 'ออก'}มากกว่า ${Math.abs(v)} CFM ใส่ประตู/ช่องเปิดเชื่อมห้อง หรือเพิ่มช่องลมกลับในห้องนั้น`); } }

  // ---- แหล่งความร้อน (W ต่อช่อง) ----
  const q = new Float64Array(N);
  const spread = (cells, watt) => { if (!cells.length || !(watt > 0)) return 0; const w = watt / cells.length; for (const c of cells) q[c] += w; return watt; };
  const occ = [], top = [], wallC = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue; const y = (j + .5) * hy;
    if (y > 0.1 && y < 1.3) occ.push(c);
    if (j === ny - 1) top.push(c);
    if (i === 0 || i === nx - 1 || k === 0 || k === nz - 1 || j === ny - 1) wallC.push(c);
  }
  let load = 0;
  load += spread(occ, (+th.people || 0) * 75);
  load += spread(top, (+th.light || 0) * W * L);
  load += spread(occ, (+th.eq || 0) * W * L);
  load += spread(wallC, +th.env || 0);
  for (const o of obs) {
    if (!(+o.q > 0)) continue; const cells = [];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = C(i, j, k); if (solid[c]) continue;
      const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz;
      if (y < o.h + hy && Math.abs(x - o.x) <= o.w / 2 + hx && Math.abs(z - o.z) <= o.d / 2 + hz) cells.push(c);
    }
    load += spread(cells, +o.q);
  }
  const Tmix = Tsup + load / (RHO * CP * Qs);
  T.fill(Tmix);
  for (let n = 0; n < tfix.length; n += 2) T[tfix[n]] = tfix[n + 1];

  // ---- ตัวแก้ความดัน ----
  const ax = 1 / (hx * hx), ay = 1 / (hy * hy), az = 1 / (hz * hz), wv = [ax, ax, ay, ay, az, az];
  const nb = new Int32Array(N * 6).fill(-1), diag = new Float64Array(N);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue; let dg = 0;
    if (!fU[IU(i, j, k)]) { nb[c * 6] = C(i - 1, j, k); dg += ax; }
    if (!fU[IU(i + 1, j, k)]) { nb[c * 6 + 1] = C(i + 1, j, k); dg += ax; }
    if (!fV[IV(i, j, k)]) { nb[c * 6 + 2] = C(i, j - 1, k); dg += ay; }
    if (!fV[IV(i, j + 1, k)]) { nb[c * 6 + 3] = C(i, j + 1, k); dg += ay; }
    if (!fW[IW(i, j, k)]) { nb[c * 6 + 4] = C(i, j, k - 1); dg += az; }
    if (!fW[IW(i, j, k + 1)]) { nb[c * 6 + 5] = C(i, j, k + 1); dg += az; }
    diag[c] = dg;
  }
  const p = new Float64Array(N), rhs = new Float64Array(N), res = new Float64Array(N), zz = new Float64Array(N), dd = new Float64Array(N), Ad = new Float64Array(N);
  const Aop = (x, out) => { for (let c = 0; c < N; c++) { const dg = diag[c]; if (!dg) { out[c] = 0; continue; } let s = dg * x[c]; const b = c * 6;
    for (let r = 0; r < 6; r++) { const n = nb[b + r]; if (n >= 0) s -= wv[r] * x[n]; } out[c] = s; } };
  const dot = (a, b) => { let s = 0; for (let c = 0; c < N; c++) s += a[c] * b[c]; return s; };
  function project(iters, tol) {
    let mean = 0, cnt = 0;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = C(i, j, k); if (!diag[c]) { rhs[c] = 0; continue; }
      rhs[c] = -((U[IU(i + 1, j, k)] - U[IU(i, j, k)]) / hx + (Vv[IV(i, j + 1, k)] - Vv[IV(i, j, k)]) / hy + (Wv[IW(i, j, k + 1)] - Wv[IW(i, j, k)]) / hz);
      mean += rhs[c]; cnt++;
    }
    mean /= cnt || 1; for (let c = 0; c < N; c++) if (diag[c]) rhs[c] -= mean;
    Aop(p, Ad); for (let c = 0; c < N; c++) res[c] = diag[c] ? rhs[c] - Ad[c] : 0;
    for (let c = 0; c < N; c++) zz[c] = diag[c] ? res[c] / diag[c] : 0;
    dd.set(zz); let rz = dot(res, zz); const r0 = Math.sqrt(dot(rhs, rhs)) || 1;
    for (let it = 0; it < iters; it++) {
      Aop(dd, Ad); const al = rz / (dot(dd, Ad) || 1e-30);
      for (let c = 0; c < N; c++) { p[c] += al * dd[c]; res[c] -= al * Ad[c]; }
      if (Math.sqrt(dot(res, res)) / r0 < tol) break;
      for (let c = 0; c < N; c++) zz[c] = diag[c] ? res[c] / diag[c] : 0;
      const rz2 = dot(res, zz), be = rz2 / rz; rz = rz2;
      for (let c = 0; c < N; c++) dd[c] = zz[c] + be * dd[c];
    }
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { const id = IU(i, j, k); if (!fU[id]) U[id] -= (p[C(i, j, k)] - p[C(i - 1, j, k)]) / hx; }
    for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IV(i, j, k); if (!fV[id]) Vv[id] -= (p[C(i, j, k)] - p[C(i, j - 1, k)]) / hy; }
    for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IW(i, j, k); if (!fW[id]) Wv[id] -= (p[C(i, j, k)] - p[C(i, j, k - 1)]) / hz; }
  }
  const applyForce = () => {
    for (let n = 0; n < forceU.length; n += 2) if (!fU[forceU[n]]) U[forceU[n]] = forceU[n + 1];
    for (let n = 0; n < forceV.length; n += 2) if (!fV[forceV[n]]) Vv[forceV[n]] = forceV[n + 1];
    for (let n = 0; n < forceW.length; n += 2) if (!fW[forceW[n]]) Wv[forceW[n]] = forceW[n + 1];
  };

  function tri(A, ni, nj, nk, fi, fj, fk) {
    fi = cl(fi, 0, ni - 1); fj = cl(fj, 0, nj - 1); fk = cl(fk, 0, nk - 1);
    const i0 = Math.min(ni - 2, fi | 0), j0 = Math.min(nj - 2, fj | 0), k0 = Math.min(nk - 2, fk | 0);
    const a = fi - i0, b = fj - j0, g = fk - k0, s1 = ni, s2 = ni * nj, o = i0 + s1 * j0 + s2 * k0;
    return (1 - g) * ((1 - b) * ((1 - a) * A[o] + a * A[o + 1]) + b * ((1 - a) * A[o + s1] + a * A[o + s1 + 1]))
      + g * ((1 - b) * ((1 - a) * A[o + s2] + a * A[o + s2 + 1]) + b * ((1 - a) * A[o + s2 + s1] + a * A[o + s2 + s1 + 1]));
  }
  const su = (A, x, y, z) => tri(A, nx + 1, ny, nz, x / hx, y / hy - .5, z / hz - .5);
  const sv = (A, x, y, z) => tri(A, nx, ny + 1, nz, x / hx - .5, y / hy, z / hz - .5);
  const sw = (A, x, y, z) => tri(A, nx, ny, nz + 1, x / hx - .5, y / hy - .5, z / hz);
  const sc = (A, x, y, z) => tri(A, nx, ny, nz, x / hx - .5, y / hy - .5, z / hz - .5);

  applyForce(); project(400, 1e-6);

  // ---- วนเวลา ----
  const steps = d.quality === 'fine' ? 340 : 240, avgFrom = Math.floor(steps * 0.45);
  const dt = cl(2.0 * hmin / Math.min(vref, 2.5), 0.02, 2.0);   // semi-Lagrangian เสถียรแม้ก้าวเวลายาว
  const Ua = new Float64Array(nU), Va = new Float64Array(nV), Wa = new Float64Array(nW), Ta = new Float64Array(N); let na = 0;
  const nu = 0.003 * dt, cxd = Math.min(0.12, nu * ax), cyd = Math.min(0.12, nu * ay), czd = Math.min(0.12, nu * az);
  const qT = dt / (RHO * CP * Vc);
  const diffuse = (A, skip, ni, nj, nk) => {
    const B = A.slice(), s1 = ni, s2 = ni * nj;
    for (let k = 1; k < nk - 1; k++) for (let j = 1; j < nj - 1; j++) for (let i = 1; i < ni - 1; i++) {
      const o = i + s1 * j + s2 * k; if (skip[o]) continue;
      A[o] = B[o] + cxd * (B[o - 1] + B[o + 1] - 2 * B[o]) + cyd * (B[o - s1] + B[o + s1] - 2 * B[o]) + czd * (B[o - s2] + B[o + s2] - 2 * B[o]);
    }
  };
  for (let st = 0; st < steps; st++) {
    const U0 = U.slice(), V0 = Vv.slice(), W0 = Wv.slice(), T0 = T.slice();
    const back = (x, y, z, u, v, w, f) => { const xm = x - .5 * dt * u, ym = y - .5 * dt * v, zm = z - .5 * dt * w;
      return f(cl(x - dt * su(U0, xm, ym, zm), 0, W), cl(y - dt * sv(V0, xm, ym, zm), 0, H), cl(z - dt * sw(W0, xm, ym, zm), 0, L)); };
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) {
      const id = IU(i, j, k); if (fU[id]) continue; const x = i * hx, y = (j + .5) * hy, z = (k + .5) * hz;
      U[id] = back(x, y, z, U0[id], sv(V0, x, y, z), sw(W0, x, y, z), (a, b, c) => su(U0, a, b, c));
    }
    for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = IV(i, j, k); if (fV[id]) continue; const x = (i + .5) * hx, y = j * hy, z = (k + .5) * hz;
      Vv[id] = back(x, y, z, su(U0, x, y, z), V0[id], sw(W0, x, y, z), (a, b, c) => sv(V0, a, b, c));
    }
    for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = IW(i, j, k); if (fW[id]) continue; const x = (i + .5) * hx, y = (j + .5) * hy, z = k * hz;
      Wv[id] = back(x, y, z, su(U0, x, y, z), sv(V0, x, y, z), W0[id], (a, b, c) => sw(W0, a, b, c));
    }
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = C(i, j, k); if (solid[c]) continue; const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz;
      T[c] = back(x, y, z, su(U0, x, y, z), sv(V0, x, y, z), sw(W0, x, y, z), (a, b, cc) => sc(T0, a, b, cc)) + q[c] * qT;
    }
    diffuse(U, fU, nx + 1, ny, nz); diffuse(Vv, fV, nx, ny + 1, nz); diffuse(Wv, fW, nx, ny, nz + 1); diffuse(T, solid, nx, ny, nz);
    for (let n = 0; n < tfix.length; n += 2) T[tfix[n]] = tfix[n + 1];
    // แรงลอยตัว (Boussinesq)
    let tm = 0, tc = 0; for (let c = 0; c < N; c++) if (!solid[c]) { tm += T[c]; tc++; } tm /= tc;
    const bb = dt * G / (273.15 + tm);
    for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const id = IV(i, j, k); if (fV[id]) continue;
      Vv[id] += bb * ((T[C(i, j, k)] + T[C(i, j - 1, k)]) / 2 - tm); }
    applyForce();
    project(30, 1e-4);
    if (st >= avgFrom) { na++; for (let r = 0; r < nU; r++) Ua[r] += U[r]; for (let r = 0; r < nV; r++) Va[r] += Vv[r]; for (let r = 0; r < nW; r++) Wa[r] += Wv[r]; for (let r = 0; r < N; r++) Ta[r] += T[r]; }
    if (st % 8 === 0) prog(0.97 * st / steps);
  }
  for (let r = 0; r < nU; r++) U[r] = Ua[r] / na; for (let r = 0; r < nV; r++) Vv[r] = Va[r] / na; for (let r = 0; r < nW; r++) Wv[r] = Wa[r] / na; for (let r = 0; r < N; r++) T[r] = Ta[r] / na;
  project(300, 1e-6);

  // ---- อายุอากาศ (age of air): u·∇τ = 1 + D∇²τ แก้บนกริดหยาบ 2 เท่าด้วยสนามลมเฉลี่ย, ที่หัวจ่าย τ = 0 ----
  const tauN = V / Qs, Age = new Float64Array(N);
  { const mx = Math.max(4, nx >> 1), my = Math.max(4, ny >> 1), mz = Math.max(4, nz >> 1), gx = W / mx, gy = H / my, gz = L / mz, M = mx * my * mz;
    const G = (i, j, k) => i + mx * (j + my * k), cs = new Uint8Array(M), fixA = new Uint8Array(M), vx = new Float64Array(M), vy = new Float64Array(M), vz = new Float64Array(M);
    const cellOf = (x, y, z) => C(cl(Math.floor(x / hx), 0, nx - 1), cl(Math.floor(y / hy), 0, ny - 1), cl(Math.floor(z / hz), 0, nz - 1));
    const sp = [];
    for (let k = 0; k < mz; k++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) { const g = G(i, j, k), x = (i + .5) * gx, y = (j + .5) * gy, z = (k + .5) * gz;
      if (solid[cellOf(x, y, z)]) { cs[g] = 1; continue; } vx[g] = su(U, x, y, z); vy[g] = sv(Vv, x, y, z); vz[g] = sw(Wv, x, y, z); sp.push(Math.hypot(vx[g], vy[g], vz[g])); }
    for (let n = 0; n < tfix.length; n += 2) { const c = tfix[n], i = c % nx, j = ((c / nx) | 0) % ny, k = (c / (nx * ny)) | 0;
      fixA[G(cl(Math.floor((i + .5) * hx / gx), 0, mx - 1), cl(Math.floor((j + .5) * hy / gy), 0, my - 1), cl(Math.floor((k + .5) * hz / gz), 0, mz - 1))] = 1; }
    sp.sort((a, b) => a - b); const v95 = Math.max(0.1, sp[Math.floor(sp.length * 0.95)] || 0.3);
    const dtA = Math.max(0.2, 1.5 * Math.min(gx, gy, gz) / v95), nA = Math.min(1600, Math.ceil(5 * tauN / dtA));
    const cA = Math.min(0.15, 0.004 * dtA / Math.min(gx, gy, gz) ** 2);
    let A = new Float64Array(M).fill(tauN), A0 = new Float64Array(M);
    for (let st = 0; st < nA; st++) {
      A0.set(A);
      for (let k = 0; k < mz; k++) for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) { const g = G(i, j, k); if (cs[g]) continue; if (fixA[g]) { A[g] = 0; continue; }
        const x = cl((i + .5) * gx - dtA * vx[g], 0, W), y = cl((j + .5) * gy - dtA * vy[g], 0, H), z = cl((k + .5) * gz - dtA * vz[g], 0, L);
        A[g] = tri(A0, mx, my, mz, x / gx - .5, y / gy - .5, z / gz - .5) + dtA; }
      const B = A.slice(), s1 = mx, s2 = mx * my;
      for (let k = 1; k < mz - 1; k++) for (let j = 1; j < my - 1; j++) for (let i = 1; i < mx - 1; i++) { const o = i + s1 * j + s2 * k; if (cs[o] || fixA[o]) continue;
        A[o] = B[o] + cA * (B[o - 1] + B[o + 1] + B[o - s1] + B[o + s1] + B[o - s2] + B[o + s2] - 6 * B[o]); }
      if (st % 100 === 0) prog(0.97 + 0.03 * st / nA);
    }
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) Age[C(i, j, k)] = tri(A, mx, my, mz, (i + .5) * hx / gx - .5, (j + .5) * hy / gy - .5, (k + .5) * hz / gz - .5);
  }
  // ---- ความสบาย ISO 7730 ----
  const met = +th.met || 1.1, clo = +th.clo || 0.5, rh = +th.rh || 50, tsetC = +th.tset || 25;
  function pmvCalc(ta, tr, vel) {
    const pa = rh * 10 * Math.exp(16.6536 - 4030.183 / (ta + 235)), icl = 0.155 * clo, m = met * 58.15, mw = m;
    const fcl = icl <= 0.078 ? 1 + 1.29 * icl : 1.05 + 0.645 * icl, hcf = 12.1 * Math.sqrt(Math.max(vel, 0.05)), taa = ta + 273, tra = tr + 273;
    const tcla = taa + (35.5 - ta) / (3.5 * icl + 0.1), p1 = icl * fcl, p2 = p1 * 3.96, p3 = p1 * 100, p4 = p1 * taa, p5 = 308.7 - 0.028 * mw + p2 * Math.pow(tra / 100, 4);
    let xn = tcla / 100, xf = tcla / 50, hc = hcf, n = 0;
    while (Math.abs(xn - xf) > 0.00015 && n++ < 150) { xf = (xf + xn) / 2; const hcn = 2.38 * Math.pow(Math.abs(100 * xf - taa), 0.25); hc = Math.max(hcf, hcn); xn = (p5 + p4 * hc - p2 * Math.pow(xf, 4)) / (100 + p3 * hc); }
    const tcl = 100 * xn - 273, hl1 = 3.05e-3 * (5733 - 6.99 * mw - pa), hl2 = mw > 58.15 ? 0.42 * (mw - 58.15) : 0, hl3 = 1.7e-5 * m * (5867 - pa), hl4 = 0.0014 * m * (34 - ta);
    const hl5 = 3.96 * fcl * (Math.pow(xn, 4) - Math.pow(tra / 100, 4)), hl6 = fcl * hc * (tcl - ta), ts = 0.303 * Math.exp(-0.036 * m) + 0.028;
    return ts * (mw - hl1 - hl2 - hl3 - hl4 - hl5 - hl6);
  }
  let cc = 0, adpi = 0, pmvS = 0, pmvOk = 0, drS = 0, drBad = 0, ageS = 0, ageAll = 0, nAll = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue; ageAll += Age[c]; nAll++;
    const y = (j + .5) * hy; if (y < 0.1 || y > 1.8) continue;
    const u = (U[IU(i, j, k)] + U[IU(i + 1, j, k)]) / 2, v = (Vv[IV(i, j, k)] + Vv[IV(i, j + 1, k)]) / 2, w = (Wv[IW(i, j, k)] + Wv[IW(i, j, k + 1)]) / 2, sp = Math.hypot(u, v, w), t = T[c];
    cc++; const edt = (t - tsetC) - 8 * (sp - 0.15); if (edt > -1.7 && edt < 1.1 && sp < 0.35) adpi++;
    const pv = pmvCalc(t, t, sp); pmvS += pv; if (Math.abs(pv) <= 0.5) pmvOk++;
    const dr = sp > 0.05 && t < 34 ? (34 - t) * Math.pow(sp - 0.05, 0.62) * (0.37 * sp * 40 + 3.14) : 0; drS += dr; if (dr > 20) drBad++;
    ageS += Age[c];
  }
  const pmvAvg = cc ? pmvS / cc : 0, ageRoom = nAll ? ageAll / nAll : tauN;
  const comfort = {adpi: cc ? adpi / cc : 0, pmv: pmvAvg, ppd: 100 - 95 * Math.exp(-0.03353 * pmvAvg ** 4 - 0.2179 * pmvAvg ** 2), pmvOk: cc ? pmvOk / cc : 0,
    dr: cc ? drS / cc : 0, drBad: cc ? drBad / cc : 0, ageOcc: cc ? ageS / cc : 0, tauN, eff: tauN / (2 * ageRoom), met, clo, rh};

  // ---- ค่าสรุป ----
  let cnt = 0, sum = 0, still = 0, draft = 0, vmax = 0, tsum = 0, tmin = 1e9, tmax = -1e9, h1 = 0, n1 = 0, h0s = 0, n0 = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue;
    const u = (U[IU(i, j, k)] + U[IU(i + 1, j, k)]) / 2, v = (Vv[IV(i, j, k)] + Vv[IV(i, j + 1, k)]) / 2, w = (Wv[IW(i, j, k)] + Wv[IW(i, j, k + 1)]) / 2, sp = Math.hypot(u, v, w);
    const y = (j + .5) * hy;
    if (y >= 0.1 && y <= 1.8) { cnt++; sum += sp; if (sp < 0.05) still++; if (sp > 0.25) draft++; tsum += T[c]; tmin = Math.min(tmin, T[c]); tmax = Math.max(tmax, T[c]); }
    if (Math.abs(y - 1.1) <= hy / 2 + 1e-9) { h1 += T[c]; n1++; }
    if (j === 0) { h0s += T[c]; n0++; }
    if (sp > vmax) vmax = sp;
  }
  let tr = 0; const rc = retCells.length ? retCells : exhCells; for (const c of rc) tr += T[c]; tr /= rc.length || 1;
  const tset = +th.tset || 25;
  return {RW: W, RL: L, RH: H, nx, ny, nz, hx, hy, hz, U: new Float32Array(U), V: new Float32Array(Vv), Wf: new Float32Array(Wv), T: new Float32Array(T), Age: new Float32Array(Age), solid, comfort, sups: supOut, Qs, time: steps * dt,
    met: {ach: Qs * 3600 / V, mean: cnt ? sum / cnt : 0, still: cnt ? still / cnt : 0, draft: cnt ? draft / cnt : 0, vmax,
      tocc: cnt ? tsum / cnt : Tmix, qe: Qe / CFM, qr: (Qr + Qfix) / CFM, tmin, tmax, tret: tr, grad: (n1 ? h1 / n1 : 0) - (n0 ? h0s / n0 : 0), tsup: Tsup, tmix: Tmix, load, cap: RHO * CP * Qs * (tset - Tsup), tset}};
}
