// อ่านไฟล์ DWG/DXF ด้วย libredwg (WebAssembly) แล้วแตกบล็อกทั้งหมดเป็นเส้นในพิกัดจริง (มม.)
// ส่งกลับเป็น typed array ให้หน้าหลักวาดและใช้อ่านแบบอัตโนมัติ (ท่อ, หน้ากาก, ตัวอักษร)
const LIB = 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.17';
// สี ACI มาตรฐาน 1–9 (สีอื่นประมาณจากวงล้อสีของ AutoCAD)
function aci(i) {
  const base = {1: [255, 0, 0], 2: [255, 255, 0], 3: [0, 255, 0], 4: [0, 255, 255], 5: [0, 0, 255], 6: [255, 0, 255], 7: [60, 60, 60], 8: [128, 128, 128], 9: [192, 192, 192]};
  if (base[i]) return base[i];
  if (i >= 250) { const g = Math.round(51 + (i - 250) * 40); return [g, g, g]; }
  if (i >= 10 && i < 250) { const h = Math.floor((i - 10) / 10) * 15, sub = (i - 10) % 10, l = [0.5, 0.75, 0.32, 0.6, 0.25, 0.45, 0.16, 0.3, 0.1, 0.2][sub];
    const f = n => { const k = (n + h / 30) % 12, a = 1 * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; }
  return [60, 60, 60];
}
const TERM = /diffuser|grille|register|louver|louvre|outlet|inlet|หน้ากาก|หัวจ่าย|\b(SAD|RAG|EAG|SAG)\b/i;
const UNIT = {1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100};

function parse(db, name) {
  const blocks = new Map(); for (const b of (db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || []) blocks.set(b.name, b);
  const layerTab = (db.tables.LAYER && db.tables.LAYER.entries) || [], layers = [], lid = new Map();
  const L = n => { if (lid.has(n)) return lid.get(n); const t = layerTab.find(o => o.name === n), id = layers.length;
    layers.push({name: n, c: aci(t ? Math.abs(t.colorIndex) || 7 : 7), off: !!(t && (t.off || t.frozen || t.colorIndex < 0)), n: 0, term: TERM.test(n)}); lid.set(n, id); return id; };
  const k = UNIT[db.header && db.header.INSUNITS] || 1;
  let S = new Float32Array(1 << 20), SL = new Uint16Array(1 << 18), ns = 0, C = [], T = [], prims = [], objs = [];
  const push = (x1, y1, x2, y2, l) => { if (ns * 4 + 4 > S.length) { const n2 = new Float32Array(S.length * 2); n2.set(S); S = n2; const m2 = new Uint16Array(SL.length * 2); m2.set(SL); SL = m2; }
    S[ns * 4] = x1 * k; S[ns * 4 + 1] = -y1 * k; S[ns * 4 + 2] = x2 * k; S[ns * 4 + 3] = -y2 * k; SL[ns] = l; layers[l].n++; ns++; };
  const mul = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const comp = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const scl = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  const arcPts = (m, cx, cy, r, a0, a1) => { let da = a1 - a0; while (da <= 0) da += Math.PI * 2; const n = Math.max(4, Math.min(48, Math.ceil(da / (Math.PI / 12)))), o = [];
    for (let i = 0; i <= n; i++) { const a = a0 + da * i / n; o.push(mul(m, cx + r * Math.cos(a), cy + r * Math.sin(a))); } return o; };
  const strip = s => String(s || '').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/\\P/g, ' ').replace(/[{}]/g, '').replace(/%%[cC]/g, 'Ø').trim();
  function walk(ents, M, lay0, depth, box) {
    for (const e of ents) { if (e.isVisible === false) continue; const ln = (e.layer === '0' && lay0) ? lay0 : e.layer, l = L(ln); if (layers[l].off) continue;
      const bx = box || (layers[l].term && e.type !== 'INSERT' ? {p: 1, x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18, l} : null);
      const add = (a, b) => { push(a[0], a[1], b[0], b[1], l); if (bx) { for (const q of [a, b]) { bx.x0 = Math.min(bx.x0, q[0]); bx.y0 = Math.min(bx.y0, q[1]); bx.x1 = Math.max(bx.x1, q[0]); bx.y1 = Math.max(bx.y1, q[1]); }
          // กรอบจากเส้นแนวตั้ง/แนวนอนเท่านั้น (ตัดลูกศรทิศลมเฉียงรอบนอก)
          const L2 = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L2 > 40 / k && (Math.abs(b[0] - a[0]) < L2 * 0.02 || Math.abs(b[1] - a[1]) < L2 * 0.02)) (bx.ax = bx.ax || []).push(a[0], a[1], b[0], b[1]); } };
      switch (e.type) {
        case 'INSERT': { const b = blocks.get(e.name); if (!b || depth > 10) break; const c = Math.cos(e.rotation || 0), s = Math.sin(e.rotation || 0), sx = e.xScale || 1, sy = e.yScale || 1, bp = b.basePoint || {x: 0, y: 0};
          const nc = Math.max(1, e.columnCount || 1), nr = Math.max(1, e.rowCount || 1);
          for (let ci = 0; ci < nc; ci++) for (let ri = 0; ri < nr; ri++) { const ox = ci * (e.columnSpacing || 0), oy = ri * (e.rowSpacing || 0);
            const Tm = [c * sx, s * sx, -s * sy, c * sy, e.insertionPoint.x + c * ox - s * oy, e.insertionPoint.y + s * ox + c * oy], Mm = comp(M, comp(Tm, [1, 0, 0, 1, -bp.x, -bp.y]));
            // บล็อกบนเลเยอร์หน้ากาก = หน้ากาก 1 ตัว
            const ob = !box && layers[l].term ? {p: 0, x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18, l} : box;
            walk(b.entities || [], Mm, ln, depth + 1, ob); if (ob && ob !== box && ob.x1 > ob.x0) objs.push(ob); }
          for (const a of e.attribs || []) { const t = a.text || {}, p = t.startPoint || t.insertionPoint; if (p && t.text) { const q = mul(M, p.x, p.y); T.push({s: strip(t.text), x: q[0] * k, y: -q[1] * k, h: (t.textHeight || 0) * scl(M) * k, l}); } }
          break; }
        case 'LINE': add(mul(M, e.startPoint.x, e.startPoint.y), mul(M, e.endPoint.x, e.endPoint.y)); break;
        case 'LWPOLYLINE': case 'POLYLINE2D': case 'POLYLINE': { const v = e.vertices || []; if (v.length < 2) break; const closed = (e.flag & 1) || e.closed;
          if (bx && (closed && v.length === 4 || v.length === 5 && Math.hypot(v[0].x - v[4].x, v[0].y - v[4].y) < 1e-6) && v.every(p => !p.bulge)) { const P = v.slice(0, 4).map(p => mul(M, p.x, p.y)), xs = P.map(p => p[0]), ys = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), e2 = Math.max(x1 - x0, y1 - y0) * 0.02;
            if (P.every(p => (Math.abs(p[0] - x0) < e2 || Math.abs(p[0] - x1) < e2) && (Math.abs(p[1] - y0) < e2 || Math.abs(p[1] - y1) < e2))) (bx.rects = bx.rects || []).push([x0, y0, x1, y1]); }
          for (let i = 0; i < v.length - (closed ? 0 : 1); i++) { const a = v[i], b = v[(i + 1) % v.length], bu = a.bulge || 0;
            if (Math.abs(bu) > 1e-6) { const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), th = 4 * Math.atan(bu), r = d / (2 * Math.sin(th / 2)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, h = r * Math.cos(th / 2), cx = mx - h * dy / d, cy = my + h * dx / d;
              let a0 = Math.atan2(a.y - cy, a.x - cx), a1 = Math.atan2(b.y - cy, b.x - cx); if (bu < 0) [a0, a1] = [a1, a0]; const P = arcPts(M, cx, cy, Math.abs(r), a0, a1); if (bu < 0) P.reverse(); for (let j = 1; j < P.length; j++) add(P[j - 1], P[j]); }
            else add(mul(M, a.x, a.y), mul(M, b.x, b.y)); } break; }
        case 'ARC': { const P = arcPts(M, e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle); for (let j = 1; j < P.length; j++) add(P[j - 1], P[j]); break; }
        case 'CIRCLE': { const q = mul(M, e.center.x, e.center.y), r = e.radius * scl(M); C.push(q[0] * k, -q[1] * k, r * k, l); layers[l].n++;
          if (bx) { bx.x0 = Math.min(bx.x0, q[0] - r); bx.y0 = Math.min(bx.y0, q[1] - r); bx.x1 = Math.max(bx.x1, q[0] + r); bx.y1 = Math.max(bx.y1, q[1] + r); } break; }
        case 'TEXT': case 'MTEXT': { const p = e.insertionPoint || e.startPoint; if (!p) break; const q = mul(M, p.x, p.y); T.push({s: strip(e.text), x: q[0] * k, y: -q[1] * k, h: (e.textHeight || 0) * scl(M) * k, l}); break; }
        case 'MULTILEADER': { const p = e.textAnchor || e.contentBasePosition; if (!p || !e.textContent) break; const q = mul(M, p.x, p.y); T.push({s: strip(e.textContent), x: q[0] * k, y: -q[1] * k, h: (e.textHeight || 0) * k, l}); break; }
      }
      if (bx && bx.p && bx.x1 > bx.x0) prims.push(bx);
    }
  }
  const ms = blocks.get('*Model_Space') || blocks.get('*MODEL_SPACE');
  walk(ms ? ms.entities : db.entities || [], [1, 0, 0, 1, 0, 0], null, 0, null);
  // เส้น/วงกลมบนเลเยอร์หน้ากากที่ไม่ได้อยู่ในบล็อก: รวมกลุ่มที่ทับ/แตะกัน เป็นหน้ากากแต่ละตัว
  { const g = new Map(), cell = 600 / k, par = prims.map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    prims.forEach((b, i) => { for (let cx = Math.floor(b.x0 / cell); cx <= Math.floor(b.x1 / cell); cx++) for (let cy = Math.floor(b.y0 / cell); cy <= Math.floor(b.y1 / cell); cy++) { const key = cx + ',' + cy; const arr = g.get(key); if (arr) arr.push(i); else g.set(key, [i]); } });
    const tol = 10 / k;
    for (const arr of g.values()) for (let a = 0; a < arr.length; a++) for (let b2 = a + 1; b2 < arr.length; b2++) { const A = prims[arr[a]], B = prims[arr[b2]];
      if (A.l === B.l && A.x0 <= B.x1 + tol && B.x0 <= A.x1 + tol && A.y0 <= B.y1 + tol && B.y0 <= A.y1 + tol) { const ra = f(arr[a]), rb = f(arr[b2]); if (ra !== rb) par[ra] = rb; } }
    const grp = new Map(); prims.forEach((b, i) => { const r = f(i), o = grp.get(r); if (!o) grp.set(r, {x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, l: b.l, rects: (b.rects || []).slice(), ax: (b.ax || []).slice()}); else { o.x0 = Math.min(o.x0, b.x0); o.y0 = Math.min(o.y0, b.y0); o.x1 = Math.max(o.x1, b.x1); o.y1 = Math.max(o.y1, b.y1); if (b.rects) o.rects.push(...b.rects); if (b.ax) for (const v of b.ax) o.ax.push(v); } });
    for (const o of grp.values()) objs.push(o); }
  // ขนาดหน้ากากจริง = สี่เหลี่ยมปิดที่ใหญ่สุดในสัญลักษณ์ (ไม่นับลูกศรทิศลมรอบนอกที่ทำให้กรอบใหญ่เกินจริง)
  const O = objs.map(o => { let b = [o.x0, o.y0, o.x1, o.y1]; const W0 = o.x1 - o.x0, D0 = o.y1 - o.y0, cx0 = (o.x0 + o.x1) / 2, cy0 = (o.y0 + o.y1) / 2;
      const rs = (o.rects || []).filter(r => r[2] - r[0] < W0 * 0.9 + 1e-9 && r[3] - r[1] < D0 * 0.9 + 1e-9 && Math.abs((r[0] + r[2]) / 2 - cx0) < W0 * 0.25 && Math.abs((r[1] + r[3]) / 2 - cy0) < D0 * 0.25).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]));
      if (rs.length && (rs[0][2] - rs[0][0]) * (rs[0][3] - rs[0][1]) > W0 * D0 * 0.08) b = rs[0];
      else if (o.ax && o.ax.length) { // เส้นแนวแกนที่ยาวพอ (ขอบหน้ากากจริง) ไม่นับขีดสั้น ๆ ของลูกศรทิศลม
        const A = o.ax; let mx = 0; for (let i = 0; i < A.length; i += 4) mx = Math.max(mx, Math.hypot(A[i + 2] - A[i], A[i + 3] - A[i + 1]));
        const q = [1e18, 1e18, -1e18, -1e18]; for (let i = 0; i < A.length; i += 4) if (Math.hypot(A[i + 2] - A[i], A[i + 3] - A[i + 1]) >= mx * 0.45) { q[0] = Math.min(q[0], A[i], A[i + 2]); q[1] = Math.min(q[1], A[i + 1], A[i + 3]); q[2] = Math.max(q[2], A[i], A[i + 2]); q[3] = Math.max(q[3], A[i + 1], A[i + 3]); }
        if (q[2] - q[0] > W0 * 0.15 && q[3] - q[1] > D0 * 0.15) b = q; }
      return {x: (b[0] + b[2]) / 2 * k, y: -(b[1] + b[3]) / 2 * k, w: (b[2] - b[0]) * k, d: (b[3] - b[1]) * k, l: o.l}; })
    .filter(o => o.w >= 120 && o.d >= 120 && o.w < 2500 && o.d < 2500 && Math.max(o.w, o.d) / Math.min(o.w, o.d) <= 4);
  // ขอบเขตหลักของแบบ (ตัดกรอบชื่อแบบ/วัตถุไกล ๆ ด้วยเปอร์เซ็นไทล์) และขอบเขตของงานระบบลม
  const xs = [], ys = [], hv = {x0: 1e18, y0: 1e18, x1: -1e18, y1: -1e18}, HV = /hvac|duct|diffuser|grille|fan|ahu|fcu|ท่อ/i;
  for (let i = 0; i < ns; i += Math.max(1, Math.floor(ns / 20000))) { xs.push((S[i * 4] + S[i * 4 + 2]) / 2); ys.push((S[i * 4 + 1] + S[i * 4 + 3]) / 2); }
  for (let i = 0; i < ns; i++) if (HV.test(layers[SL[i]].name)) { hv.x0 = Math.min(hv.x0, S[i * 4], S[i * 4 + 2]); hv.x1 = Math.max(hv.x1, S[i * 4], S[i * 4 + 2]); hv.y0 = Math.min(hv.y0, S[i * 4 + 1], S[i * 4 + 3]); hv.y1 = Math.max(hv.y1, S[i * 4 + 1], S[i * 4 + 3]); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b); const q = (a, f) => a.length ? a[Math.floor(f * (a.length - 1))] : 0;
  const main = {x0: q(xs, 0.02), y0: q(ys, 0.02), x1: q(xs, 0.98), y1: q(ys, 0.98)};
  // พื้นที่หลักของแบบระบบลม: กลุ่มหน้ากากที่หนาแน่นที่สุด (ไฟล์ DWG มักมีหลายแบบวางอยู่ใน model space เดียวกัน)
  let focus = null; if (O.length) { const G = 40000, cnt = new Map(); for (const o of O) { const kk = Math.floor(o.x / G) + ',' + Math.floor(o.y / G); cnt.set(kk, (cnt.get(kk) || 0) + 1); }
    const [bk] = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0], [gx, gy] = bk.split(',').map(Number), cx = (gx + 0.5) * G, cy = (gy + 0.5) * G, In = O.filter(o => Math.abs(o.x - cx) < 120000 && Math.abs(o.y - cy) < 120000);
    focus = {x0: Math.min(...In.map(o => o.x)) - 5000, y0: Math.min(...In.map(o => o.y)) - 5000, x1: Math.max(...In.map(o => o.x)) + 5000, y1: Math.max(...In.map(o => o.y)) + 5000}; }
  return {focus, name, segs: S.slice(0, ns * 4), sl: SL.slice(0, ns), circ: new Float32Array(C), texts: T, objs: O, layers, main, hvac: hv.x1 > hv.x0 ? hv : main, unit: k};
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = async ev => {
    try {
      const {buf, name} = ev.data; self.postMessage({prog: 'กำลังโหลดตัวอ่าน DWG (ครั้งแรกประมาณ 8 MB)…'});
      const {Dwg_File_Type, LibreDwg} = await import(LIB + '/dist/libredwg-web.js');
      const lib = await LibreDwg.create(LIB + '/wasm');
      self.postMessage({prog: 'กำลังอ่านไฟล์แบบ… (ไฟล์ใหญ่อาจใช้เวลา 20–60 วินาที)'});
      const dwg = lib.dwg_read_data(new Uint8Array(buf), /\.dxf$/i.test(name) ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
      if (!dwg) throw new Error('อ่านไฟล์ไม่ได้ (ไฟล์อาจเสียหรือเป็นเวอร์ชันที่ยังไม่รองรับ)');
      const db = lib.convert(dwg); try { lib.dwg_free(dwg); } catch (e) {}
      self.postMessage({prog: 'กำลังแตกบล็อกและจัดเลเยอร์…'});
      const out = parse(db, name);
      self.postMessage({ok: out}, [out.segs.buffer, out.sl.buffer, out.circ.buffer]);
    } catch (err) { self.postMessage({err: err && err.message ? err.message : String(err)}); }
  };
}
export {parse};
