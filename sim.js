// Web Worker: คำนวณการไหลของอากาศในห้องแบบ transient (semi-Lagrangian advection + pressure projection)
// แล้วเฉลี่ยตามเวลาช่วงท้ายเพื่อได้สนามความเร็วเฉลี่ย (คล้าย RANS แบบหยาบ) ไม่รวมความร้อน/แรงลอยตัว
'use strict';
const CFM = 0.000471947;
self.onmessage = e => {
  try {
    const out = run(e.data, p => self.postMessage({type: 'prog', p}));
    self.postMessage(Object.assign({type: 'done'}, out), [out.U.buffer, out.V.buffer, out.Wf.buffer, out.solid.buffer]);
  } catch (err) { self.postMessage({type: 'err', msg: err.message || String(err)}); }
};

function nearestWall(it, W, L) {
  const c = [[Math.abs(it.x), 'x0'], [Math.abs(W - it.x), 'x1'], [Math.abs(it.z), 'z0'], [Math.abs(L - it.z), 'z1']];
  c.sort((a, b) => a[0] - b[0]); return c[0][1];
}

function run(d, prog) {
  const W = +d.W, L = +d.L, H = +d.H, V = W * L * H;
  const target = d.quality === 'fine' ? 36000 : 16000;
  const h0 = Math.max(0.06, Math.cbrt(V / target));
  const nx = Math.max(8, Math.round(W / h0)), ny = Math.max(8, Math.round(H / h0)), nz = Math.max(8, Math.round(L / h0));
  const hx = W / nx, hy = H / ny, hz = L / nz, N = nx * ny * nz, hmin = Math.min(hx, hy, hz);
  const C = (i, j, k) => i + nx * (j + ny * k);
  const IU = (i, j, k) => i + (nx + 1) * (j + ny * k), IV = (i, j, k) => i + nx * (j + (ny + 1) * k), IW = (i, j, k) => i + nx * (j + ny * k);
  const nU = (nx + 1) * ny * nz, nV = nx * (ny + 1) * nz, nW = nx * ny * (nz + 1);
  let U = new Float64Array(nU), Vv = new Float64Array(nV), Wv = new Float64Array(nW);
  const fU = new Uint8Array(nU), fV = new Uint8Array(nV), fW = new Uint8Array(nW), solid = new Uint8Array(N);
  const obs = d.items.filter(i => i.t === 'obs'), sups = d.items.filter(i => i.t === 'sup' && i.cfm > 0), rets = d.items.filter(i => i.t === 'ret');
  if (!sups.length) throw new Error('ยังไม่มีหัวจ่ายที่มีลม');
  if (!rets.length) throw new Error('ต้องมีช่องลมกลับอย่างน้อย 1 ช่อง ไม่อย่างนั้นลมไม่มีทางออก');

  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + .5) * hx, y = (j + .5) * hy, z = (k + .5) * hz;
    for (const o of obs) if (y < o.h && Math.abs(x - o.x) <= o.w / 2 && Math.abs(z - o.z) <= o.d / 2) { solid[C(i, j, k)] = 1; break; }
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) if (i === 0 || i === nx || solid[C(i - 1, j, k)] || solid[C(i, j, k)]) fU[IU(i, j, k)] = 1;
  for (let k = 0; k < nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) if (j === 0 || j === ny || solid[C(i, j - 1, k)] || solid[C(i, j, k)]) fV[IV(i, j, k)] = 1;
  for (let k = 0; k <= nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (k === 0 || k === nz || solid[C(i, j, k - 1)] || solid[C(i, j, k)]) fW[IW(i, j, k)] = 1;

  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  const span = (c, w, h, n) => { let a = Math.round((c - w / 2) / h), b = Math.round((c + w / 2) / h); a = cl(a, 0, n - 1); b = cl(b, a + 1, n); return [a, b]; };

  // หัวจ่าย
  let Qs = 0, vref = 0.2;
  const supOut = [];
  for (const s of sups) {
    const Q = s.cfm * CFM; Qs += Q;
    const [i0, i1] = span(s.x, s.w, hx, nx), [k0, k1] = span(s.z, s.d, hz, nz);
    const A = (i1 - i0) * (k1 - k0) * hx * hz, vin = Q / A;
    for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) Vv[IV(i, ny, k)] = -vin;
    vref = Math.max(vref, vin);
    if (s.mode === '4way') {
      // ลมพ่นออกด้านข้างตามฝ้า (ชั้นบนสุด)
      const jt = ny - 1, faces = [];
      for (let k = k0; k < k1; k++) { if (i0 > 0) faces.push(['U', IU(i0, jt, k), -1, hy * hz]); if (i1 < nx) faces.push(['U', IU(i1, jt, k), 1, hy * hz]); }
      for (let i = i0; i < i1; i++) { if (k0 > 0) faces.push(['W', IW(i, jt, k0), -1, hx * hy]); if (k1 < nz) faces.push(['W', IW(i, jt, k1), 1, hx * hy]); }
      const A4 = faces.reduce((a, f) => a + f[3], 0) || 1, V0 = Q / A4;
      for (const [t, id, sg] of faces) { if (t === 'U') { U[id] = sg * V0; fU[id] = 1; } else { Wv[id] = sg * V0; fW[id] = 1; } }
      vref = Math.max(vref, V0);
    }
    supOut.push({x: s.x, z: s.z, w: s.w, d: s.d, mode: s.mode, x0: i0 * hx, x1: i1 * hx, z0: k0 * hz, z1: k1 * hz});
  }
  // ช่องลมกลับ
  const retFaces = rets.map(rt => {
    const f = [];
    if (rt.pos === 'low') {
      const wl = nearestWall(rt, W, L), [j0, j1] = span(0.1 + (+rt.hg || 0.3) / 2, +rt.hg || 0.3, hy, ny);
      for (let j = j0; j < j1; j++) {
        if (wl === 'x0' || wl === 'x1') { const [k0, k1] = span(rt.z, rt.w, hz, nz), i = wl === 'x0' ? 0 : nx; for (let k = k0; k < k1; k++) f.push(['U', IU(i, j, k), wl === 'x0' ? -1 : 1, hy * hz]); }
        else { const [i0, i1] = span(rt.x, rt.w, hx, nx), k = wl === 'z0' ? 0 : nz; for (let i = i0; i < i1; i++) f.push(['W', IW(i, j, k), wl === 'z0' ? -1 : 1, hx * hy]); }
      }
    } else {
      const [i0, i1] = span(rt.x, rt.w, hx, nx), [k0, k1] = span(rt.z, rt.d, hz, nz);
      for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) f.push(['V', IV(i, ny, k), 1, hx * hz]);
    }
    return f;
  });
  const wts = rets.map((rt, n) => (+rt.cfm > 0 ? +rt.cfm : retFaces[n].reduce((a, f) => a + f[3], 0)));
  const wsum = wts.reduce((a, b) => a + b, 0) || 1;
  rets.forEach((rt, n) => { const A = retFaces[n].reduce((a, f) => a + f[3], 0) || 1, v = Qs * wts[n] / wsum / A;
    for (const [t, id, sg] of retFaces[n]) (t === 'U' ? U : t === 'V' ? Vv : Wv)[id] = sg * v; vref = Math.max(vref, v); });

  // ---- ตัวแก้ความดัน (PCG) ----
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
    for (let q = 0; q < 6; q++) { const n = nb[b + q]; if (n >= 0) s -= wv[q] * x[n]; } out[c] = s; } };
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

  // ---- การสุ่มค่าแบบ trilinear ----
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

  // เริ่มจากสนามที่อนุรักษ์มวล
  project(400, 1e-6);

  // ---- วนเวลา ----
  const steps = d.quality === 'fine' ? 320 : 220, avgFrom = Math.floor(steps * 0.45);
  const dt = cl(2.0 * hmin / vref, 0.02, 2.0);
  const Ua = new Float64Array(nU), Va = new Float64Array(nV), Wa = new Float64Array(nW); let na = 0;
  const nu = 0.003 * dt, cxd = Math.min(0.12, nu * ax), cyd = Math.min(0.12, nu * ay), czd = Math.min(0.12, nu * az);
  for (let st = 0; st < steps; st++) {
    const U0 = U.slice(), V0 = Vv.slice(), W0 = Wv.slice();
    // advection (RK2 ย้อนกลับ)
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) {
      const id = IU(i, j, k); if (fU[id]) continue;
      const x = i * hx, y = (j + .5) * hy, z = (k + .5) * hz, u = U0[id], v = sv(V0, x, y, z), w = sw(W0, x, y, z);
      const xm = x - .5 * dt * u, ym = y - .5 * dt * v, zm = z - .5 * dt * w;
      U[id] = su(U0, cl(x - dt * su(U0, xm, ym, zm), 0, W), cl(y - dt * sv(V0, xm, ym, zm), 0, H), cl(z - dt * sw(W0, xm, ym, zm), 0, L));
    }
    for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = IV(i, j, k); if (fV[id]) continue;
      const x = (i + .5) * hx, y = j * hy, z = (k + .5) * hz, u = su(U0, x, y, z), v = V0[id], w = sw(W0, x, y, z);
      const xm = x - .5 * dt * u, ym = y - .5 * dt * v, zm = z - .5 * dt * w;
      Vv[id] = sv(V0, cl(x - dt * su(U0, xm, ym, zm), 0, W), cl(y - dt * sv(V0, xm, ym, zm), 0, H), cl(z - dt * sw(W0, xm, ym, zm), 0, L));
    }
    for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = IW(i, j, k); if (fW[id]) continue;
      const x = (i + .5) * hx, y = (j + .5) * hy, z = k * hz, u = su(U0, x, y, z), v = sv(V0, x, y, z), w = W0[id];
      const xm = x - .5 * dt * u, ym = y - .5 * dt * v, zm = z - .5 * dt * w;
      Wv[id] = sw(W0, cl(x - dt * su(U0, xm, ym, zm), 0, W), cl(y - dt * sv(V0, xm, ym, zm), 0, H), cl(z - dt * sw(W0, xm, ym, zm), 0, L));
    }
    // ความหนืดแบบปั่นป่วน (eddy viscosity คงที่) + ผนังไม่ลื่นแบบง่าย
    const diffuse = (A, fx, ni, nj, nk) => {
      const B = A.slice(), s1 = ni, s2 = ni * nj;
      for (let k = 1; k < nk - 1; k++) for (let j = 1; j < nj - 1; j++) for (let i = 1; i < ni - 1; i++) {
        const o = i + s1 * j + s2 * k; if (fx[o]) continue;
        A[o] = B[o] + cxd * (B[o - 1] + B[o + 1] - 2 * B[o]) + cyd * (B[o - s1] + B[o + s1] - 2 * B[o]) + czd * (B[o - s2] + B[o + s2] - 2 * B[o]);
      }
    };
    diffuse(U, fU, nx + 1, ny, nz); diffuse(Vv, fV, nx, ny + 1, nz); diffuse(Wv, fW, nx, ny, nz + 1);
    project(30, 1e-4);
    if (st >= avgFrom) { na++; for (let q = 0; q < nU; q++) Ua[q] += U[q]; for (let q = 0; q < nV; q++) Va[q] += Vv[q]; for (let q = 0; q < nW; q++) Wa[q] += Wv[q]; }
    if (st % 8 === 0) prog(st / steps);
  }
  for (let q = 0; q < nU; q++) U[q] = Ua[q] / na; for (let q = 0; q < nV; q++) Vv[q] = Va[q] / na; for (let q = 0; q < nW; q++) Wv[q] = Wa[q] / na;
  project(300, 1e-6);

  // ค่าสรุปโซนคนอยู่ 0.1–1.8 ม.
  let cnt = 0, sum = 0, still = 0, draft = 0, vmax = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = C(i, j, k); if (solid[c]) continue;
    const u = (U[IU(i, j, k)] + U[IU(i + 1, j, k)]) / 2, v = (Vv[IV(i, j, k)] + Vv[IV(i, j + 1, k)]) / 2, w = (Wv[IW(i, j, k)] + Wv[IW(i, j, k + 1)]) / 2, sp = Math.hypot(u, v, w);
    const y = (j + .5) * hy; if (y >= 0.1 && y <= 1.8) { cnt++; sum += sp; if (sp < 0.05) still++; if (sp > 0.25) draft++; }
    if (sp > vmax) vmax = sp;
  }
  return {RW: W, RL: L, RH: H, nx, ny, nz, hx, hy, hz, U: new Float32Array(U), V: new Float32Array(Vv), Wf: new Float32Array(Wv), solid, sups: supOut, Qs, Vol: V, time: steps * dt,
    met: {ach: Qs * 3600 / V, mean: cnt ? sum / cnt : 0, still: cnt ? still / cnt : 0, draft: cnt ? draft / cnt : 0, vmax}};
}
