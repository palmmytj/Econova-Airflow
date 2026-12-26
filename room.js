// จำลองลมในห้อง 3D: ผังห้อง (กรอกเอง/PDF เป็นพื้นหลัง) + ตัวคำนวณสนามความเร็วแบบ projection + แสดงผลด้วย three.js
(() => {
'use strict';
const AF = window.AF, $ = id => document.getElementById(id);
const VER = (() => { try { return new URL(document.currentScript.src).searchParams.get('v') || '1'; } catch (e) { return '1'; } })();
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
  ffu: {n: 'FFU (พัดลม + HEPA ในตัว ดูดลมหมุนเวียนจากฝ้า)', ffu: 1, mount: 'ceil', free: 0.85, K: 2.0, down: 1, sizes: ['600x600', '600x1200', '1200x600', '1200x1200', '1200x1800']},
  perf: {n: 'Perforated (หน้ากากรูพรุน ลงตรง)', mount: 'ceil', free: 0.25, K: 1.2, down: 1, sizes: ['300x300', '450x450', '600x600']},
  grille: {n: 'Supply grille ติดผนัง (Double deflection)', mount: 'wall', free: 0.7, K: 2.6, sizes: ['200x100', '300x150', '400x200', '600x200', '800x300', '1000x300']},
  nozzle: {n: 'Jet nozzle ติดผนัง (พ่นไกล)', mount: 'wall', free: 1, K: 3.2, sizes: ['Ø100', 'Ø160', 'Ø200', 'Ø250', 'Ø315']}
};
// แอร์ (เครื่องปรับอากาศแบบหมุนเวียนลมในห้อง) — CFM เป็นค่าประมาณที่พัดลมความเร็วสูงจากแคตตาล็อกทั่วไป แก้ได้ตาม datasheet/ค่าวัด
const ACT = {
  wall: {n: 'แอร์ติดผนัง (Wall type)', btu: {9000: 350, 12000: 420, 18000: 600, 24000: 720, 30000: 850}, mount: 'wall'},
  cas: {n: 'แอร์ 4 ทิศทาง (Cassette)', btu: {12000: 450, 18000: 600, 24000: 800, 30000: 950, 36000: 1150, 48000: 1450, 60000: 1700}, mount: 'ceil'},
  cf: {n: 'แอร์แขวนใต้ฝ้า (Ceiling suspended)', btu: {13000: 500, 18000: 650, 24000: 800, 30000: 950, 36000: 1200, 48000: 1500, 60000: 1800}, mount: 'wall'}
};
const acAutoCfm = it => { const T = ACT[it.ak] || ACT.wall, b = +it.btu || 12000, ks = Object.keys(T.btu).map(Number).sort((a, c) => a - c);
  if (T.btu[b]) return T.btu[b]; const lo = ks.filter(k => k <= b).pop() ?? ks[0], hi = ks.find(k => k >= b) ?? ks[ks.length - 1]; return hi === lo ? T.btu[lo] * b / lo : T.btu[lo] + (T.btu[hi] - T.btu[lo]) * (b - lo) / (hi - lo); };
const acTilt = it => it.tilt !== '' && it.tilt != null && isFinite(+it.tilt) ? +it.tilt : (it.ak === 'cf' ? 15 : 30);
const acCfm = it => +it.cfm > 0 ? +it.cfm : Math.round(acAutoCfm(it));
// อุณหภูมิลมออกจากคอยล์ที่โหลดเต็ม: ความเย็นส่วนที่เป็น sensible (SHR 0.75) ÷ (ρ·cp·Q)
const acAutoTs = it => { const q = (+it.btu || 12000) * 0.2931 * 0.75, Q = acCfm(it) * 0.000471947, dT = q / (1.2 * 1005 * Math.max(0.02, Q)); return Math.max(10, Math.round(((+room().th.tset || 25) - dT) * 2) / 2); };
const acTs = it => (it.ts !== '' && it.ts != null && isFinite(+it.ts) && +it.ts > 0) ? +it.ts : acAutoTs(it);
function acDims(it) { const T = it.ak || 'wall', b = +it.btu || 12000;
  if (T === 'cas') { const p = b <= 18000 ? 0.62 : 0.95; it.w = p; it.d = p; }
  else if (T === 'cf') { it.w = b <= 18000 ? 1.0 : b <= 36000 ? 1.3 : 1.6; it.d = 0.65; }
  else { it.w = b <= 12000 ? 0.8 : b <= 18000 ? 0.95 : 1.1; it.d = 0.25; } }
// ---------- ท่อลม (เส้นทางท่อบนผัง) ----------
// ความเร็วลมแนะนำในท่อหลักระบบแรงดันต่ำ (ASHRAE/SMACNA ทั่วไป): ลมจ่าย ~7.5 m/s (1,500 fpm), ลมกลับ ~6, อากาศภายนอก ~5, ดูดทิ้ง ~7.5
const DK = {
  sa: {n: 'ท่อลมจ่าย (SA)', s: 'SA', c: '#1f5fbf', c3: 0x2f6fd0, vmax: 7.5},
  ra: {n: 'ท่อลมกลับ (RA)', s: 'RA', c: '#d81f14', c3: 0xd8352a, vmax: 6},
  oa: {n: 'ท่อเติมอากาศภายนอก (OA/FA)', s: 'OA', c: '#0a8f3c', c3: 0x22a050, vmax: 5},
  ea: {n: 'ท่อลมดูดทิ้ง (EA)', s: 'EA', c: '#8a3ffc', c3: 0x8a52f0, vmax: 7.5},
  kea: {n: 'ท่อดูดควันครัว (KEA)', s: 'KEA', c: '#b35c00', c3: 0xc06a10, vmax: 10},
  oth: {n: 'ท่ออื่น ๆ', s: 'อื่นๆ', c: '#5b6670', c3: 0x77828c, vmax: 7.5}
};
const DUCT_D = [100, 125, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 700, 800, 900, 1000, 1200];
// พื้นที่หน้าตัด, เส้นผ่านศูนย์กลางเทียบเท่าสำหรับแรงเสียดทาน (ASHRAE: 1.30(ab)^0.625/(a+b)^0.25), ความเร็ว, แรงเสียดทาน Darcy–Colebrook (ท่อสังกะสี ε 0.09 มม.)
function ductCalc(it, cfm = +it.cfm || 0) {
  const round = it.shape === 'round', a = (+it.dw || 300) / 1000, b = (+it.dh || 250) / 1000, d = (+it.dd || 300) / 1000;
  const A = round ? Math.PI * d * d / 4 : a * b, De = round ? d : 1.30 * Math.pow(a * b, 0.625) / Math.pow(a + b, 0.25), Q = cfm * 0.000471947, V = Q / A;
  const Re = Math.max(1, V * De / 1.5e-5), f = 0.25 / Math.pow(Math.log10(0.00009 / (3.7 * De) + 5.74 / Math.pow(Re, 0.9)), 2), dpm = V > 0 ? f / De * 1.2 * V * V / 2 : 0;
  const pts = it.pts || []; let L = 0, bends = 0;
  for (let n = 1; n < pts.length; n++) L += Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]);
  for (let n = 1; n < pts.length - 1; n++) { const u = [pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]], v = [pts[n + 1][0] - pts[n][0], pts[n + 1][1] - pts[n][1]], cs = (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1); if (cs < 0.97) bends++; }
  const pv = 1.2 * V * V / 2, dp = dpm * L + bends * bendC(it) * pv;   // ข้องอตามชนิด (โค้งรัศมี/มีครีบ/มุมฉาก)
  return {A, De, V, dpm, L, bends, dp, pv, aspect: round ? 1 : Math.max(a, b) / Math.min(a, b)};
}
// เลือกขนาดท่อมาตรฐาน: ความเร็วไม่เกินเกณฑ์ของชนิดท่อ และแรงเสียดทานไม่เกิน ~0.8 Pa/m (วิธี equal friction), สี่เหลี่ยมสัดส่วนไม่เกิน 4:1
function ductSize(it) { const cfm = +it.cfm || 0; if (cfm <= 0) return null; const vmax = (DK[it.dk] || DK.oth).vmax, ok = o => o.V <= vmax && o.dpm <= 0.8;
  if (it.shape === 'round') { for (const d of DUCT_D) if (ok(ductCalc({shape: 'round', dd: d}, cfm))) return {dd: d}; return {dd: DUCT_D[DUCT_D.length - 1]}; }
  // ความสูงท่อไม่เกินค่าที่ตั้งไว้ (ช่องว่างเหนือฝ้า) ความกว้าง ≥ ความสูง เลือกขนาดที่เส้นรอบรูปน้อยสุด (ใช้แผ่นเหล็กน้อย ราคาต่ำ)
  const hmax = Math.max(150, +it.dh || 300); let best = null;
  for (let h = 150; h <= hmax; h += 50) for (let w = h; w <= Math.min(h * 4, 2400); w += 50) if (ok(ductCalc({dw: w, dh: h}, cfm))) { if (!best || w + h < best.dw + best.dh) best = {dw: w, dh: h}; break; }
  if (best) return best; for (let h = hmax; h <= 800; h += 50) for (let w = h; w <= Math.min(h * 4, 2400); w += 50) if (ok(ductCalc({dw: w, dh: h}, cfm))) return {dw: w, dh: h};
  return {dw: 2400, dh: 800}; }
const ductLabel = it => `${(DK[it.dk] || DK.oth).s}${it.dk === 'oth' && it.name ? ' ' + it.name : ''} ${it.shape === 'round' ? 'Ø' + (+it.dd || 300) : (+it.dw || 300) + '×' + (+it.dh || 250)}${+it.cfm > 0 ? ' · ' + Math.round(+it.cfm).toLocaleString('en-US') + ' CFM' : ''}`;
let lastDk = 'sa', ductPts = null;
// ---------- เครื่องส่งลม (AHU / FCU / พัดลม) ----------
// เส้นกราฟพัดลม: P(Q) = P0·(1 − (Q/Qmax)²) ผ่านจุดพิกัด (CFM, ESP) ของ datasheet; ความเร็วรอบตามกฎพัดลม Q∝N, P∝N²
const FANT = {
  ahu: {n: 'AHU (ส่งลม + ดูดกลับ)', side: 'sa', w: 2.0, d: 1.2},
  oau: {n: 'OAU (เครื่องเติมอากาศภายนอก)', side: 'sa', w: 1.8, d: 1.1},
  fcu: {n: 'FCU ซ่อนฝ้าแบบต่อท่อ', side: 'sa', w: 1.2, d: 0.6},
  sf: {n: 'พัดลมส่งลม / เติมอากาศ', side: 'sa', w: 0.6, d: 0.6},
  ef: {n: 'พัดลมดูดทิ้ง (Exhaust fan)', side: 'ea', w: 0.6, d: 0.6}
};
const FANP = {
  oau: [[1000, 250], [2000, 300], [3000, 300], [4000, 350], [6000, 400]],
  ahu: [[2000, 250], [3000, 300], [4000, 300], [6000, 350], [8000, 400], [10000, 400], [15000, 450]],
  fcu: [[400, 30], [600, 30], [800, 40], [1000, 50], [1200, 50], [1400, 60], [1000, 100], [1400, 120]],
  sf: [[300, 150], [600, 200], [1000, 250], [2000, 300]],
  ef: [[150, 100], [300, 150], [600, 200], [1000, 250], [2000, 300]]
};
const SPD = {hi: [1, 'สูง (High)'], med: [0.85, 'กลาง (Med)'], lo: [0.7, 'ต่ำ (Low)']};
// ไส้กรอง: แรงดันตก Pa (ใหม่ / ค่าออกแบบกลางอายุ / ตันต้องเปลี่ยน) ค่าทั่วไปจาก EN 779/ISO 16890 และ EN 1822
const FILT = {G3: {n: 'G3 (หยาบ)', i: 40, d: 90, f: 150}, G4: {n: 'G4 (Pre filter)', i: 50, d: 100, f: 150}, M5: {n: 'M5 / F5', i: 70, d: 150, f: 250}, F7: {n: 'F7 (Medium)', i: 100, d: 175, f: 250}, F8: {n: 'F8 (Medium)', i: 120, d: 210, f: 300}, F9: {n: 'F9', i: 140, d: 230, f: 300},
  H13: {n: 'HEPA H13 (99.95% MPPS)', i: 200, d: 250, f: 450}, H14: {n: 'HEPA H14 (99.995% MPPS)', i: 250, d: 300, f: 500}};
const FST = {new: ['i', 'ใหม่ (เพิ่งเปลี่ยน)'], mid: ['d', 'กลางอายุ (ค่าออกแบบ)'], dirty: ['f', 'ตัน (ถึงเวลาเปลี่ยน)']};
// แรงดันตกในเครื่องที่ต่างจากจุดออกแบบ (สเปค ESP คิดที่ไส้กรองกลางอายุแล้ว): ใหม่ = ลมมากขึ้น, ตัน = ลมน้อยลง
const filtExtra = f => { const F = f.filt || {}, k = (FST[F.st] || FST.mid)[0]; return ['pre', 'med'].reduce((a, s) => { const x = FILT[F[s]]; return a + (x ? x[k] - x.d : 0); }, 0); };
const hepaDp = (r, it) => { const H = (r && r.hepa) || {}, x = FILT[H.cls]; if (!x || !it || it.t !== 'sup' || !TYPES[kindOf(it)].down || TYPES[kindOf(it)].ffu) return 0; return x[(FST[H.st] || FST.mid)[0]]; };
const fanEff = f => { const e = +f.eff; return e > 0 ? Math.min(2, e / 100) : 1; };
function fanCurve(f) { const Qr = Math.max(50, +f.qr || 1000) * CFM, Pr = Math.max(5, +f.esp || 50), P0 = Math.max(Pr * 1.05, +f.p0 > 0 ? +f.p0 : Pr * 1.7), n = (SPD[f.spd] || SPD.hi)[0] * fanEff(f);
  const Qmax = Qr / Math.sqrt(1 - Pr / P0); return {P0: P0 * n * n, Qmax: Qmax * n, at: Q => Math.max(0, P0 * n * n * (1 - (Q / (Qmax * n)) ** 2))}; }
const effNote = f => { const e = fanEff(f), q = (+f.qr || 0) * e * (SPD[f.spd] || SPD.hi)[0]; return `ลมที่จุดพิกัดประมาณ <b>${Math.round(q).toLocaleString('en-US')} CFM</b> จากสเปค ${(+f.qr || 0).toLocaleString('en-US')} CFM${e < 1 ? ' (เครื่องเสื่อม/ไส้กรองตัน/สายพานหลวม)' : e > 1 ? ` (เร่งเกินพิกัด: รอบพัดลม +${Math.round((e - 1) * 100)}% ต้องเปลี่ยนพูลเลย์/ใช้ VSD และกำลังมอเตอร์เพิ่มราว ${f1(e ** 3, 1)} เท่า ต้องเช็คมอเตอร์)` : ''}`; };
// ปรับจูนเครื่องส่งลมให้จ่ายลมตามหัวจ่ายหลังแก้: % ของสเปค, แรงดัน, กำลังมอเตอร์ (กฎพัดลม)
function fanTune(r) { const fans = r.items.filter(i => i.t === 'fan' && +i.qr > 0); if (!fans.length) return [];
  const sup = r.items.filter(i => i.t === 'sup' && !TYPES[kindOf(i)].ffu), qAllSup = sup.reduce((a, i) => a + supCfm(i), 0), qAll = fans.reduce((a, i) => a + +i.qr, 0);
  return fans.map(f => { let per = []; try { const res = fanNet(f, r); if (res && res.term) per = [...res.term.keys()].filter(t => t.t === 'sup' && !TYPES[kindOf(t)].ffu); } catch (e) {}
    const qNeed = per.length >= 3 ? per.reduce((a, t) => a + supCfm(t), 0) : qAllSup * +f.qr / qAll, k = qNeed / +f.qr, act = fanActual(f, r);
    const mrow = ((f.spec || {}).rows || []).find(x => /มอเตอร์/.test(x[0])), mm = mrow ? String(mrow[1]).match(/([\d.]+)\s*\/\s*([\d.]+)/) : null, kwU = mm ? +mm[1] : null, kwR = mm ? +mm[2] : null;
    const kwNeed = kwU ? kwU * k ** 3 : null, espNeed = (+f.esp || 0) * k * k, old = Math.round(fanEff(f) * 100), pct = Math.round(Math.min(150, Math.max(10, k * 100)));
    f.eff = pct; return {f, qNeed, k, pct, old, act, kwU, kwR, kwNeed, espNeed, per: per.length >= 3}; }); }
function fanTuneHtml(T) { if (!T.length) return ''; const row = o => { const a = o.act, up = a ? o.qNeed / a.q : null, mot = o.kwNeed == null ? '–' : `${f1(o.kwNeed, 1)} kW${o.kwR ? (o.kwNeed > o.kwR ? ` <b class="lo">เกินมอเตอร์ ${o.kwR} kW ต้องเปลี่ยนมอเตอร์ใหญ่ขึ้น</b>` : ` (มอเตอร์ ${o.kwR} kW พอ)`) : ''}`;
    return `<tr><td><a href="#" data-sel="${esc(o.f.id)}">${esc(o.f.name || 'เครื่องส่งลม')}</a></td><td style="text-align:left">ต้องจ่าย <b>${Math.round(o.qNeed).toLocaleString('en-US')} CFM</b> = <b>${o.pct}%</b> ของสเปค ${(+o.f.qr).toLocaleString('en-US')} CFM${o.per ? '' : ' (แบ่งตามสัดส่วนสเปค เพราะท่อยังไม่ต่อถึงหัวจ่าย)'}<br>
      ${a ? `ตอนนี้ทำได้จริง ~${Math.round(a.pct * 100)}% (${Math.round(a.q).toLocaleString('en-US')} CFM) → ต้อง${up >= 1 ? 'เพิ่ม' : 'ลด'}ลม ${Math.round(Math.abs(o.qNeed - a.q)).toLocaleString('en-US')} CFM (${up >= 1 ? '+' : '−'}${Math.round(Math.abs(up - 1) * 100)}%) · รอบพัดลมต้อง${up >= 1 ? 'เพิ่ม' : 'ลด'}ราว ${Math.round(Math.abs(up - 1) * 100)}% (ลม ∝ รอบ)<br>` : ''}
      แรงดันภายนอกที่ต้องใช้ ~${Math.round(o.espNeed)} Pa (${f1(o.espNeed / 249.1, 1)} inWG) · กำลังพัดลม ~${mot}</td></tr>`; };
  const over = T.some(o => o.pct > 100), bad = T.some(o => o.act && o.act.pct < 0.8);
  return `<h4 style="margin:14px 0 6px">ปรับจูนเครื่องส่งลม <small class="note">(ตั้ง % ในการ์ดเครื่องให้แล้ว แตะชื่อเพื่อปรับต่อเอง)</small></h4><table class="stack" style="font-size:13px"><thead><tr><th>เครื่อง</th><th style="text-align:left">ต้องปรับเท่าไร</th></tr></thead><tbody>${T.map(row).join('')}</tbody></table>
    <ul style="font-size:13px">${bad ? '<li>ก่อนเร่งรอบ ให้แก้สาเหตุที่ลมหายก่อน: เปลี่ยนไส้กรอง G4/F8, ตั้งสายพาน, เปิด damper, อุดรอยรั่วท่อ แล้ววัดลมใหม่ ลมอาจกลับมาเองโดยไม่ต้องเร่งรอบ</li>' : ''}${over ? '<li>เครื่องต้องทำงานเกินสเปค: เพิ่มรอบได้ด้วยการเปลี่ยนพูลเลย์หรือติด VSD/อินเวอร์เตอร์ แต่ต้องเช็คมอเตอร์ ค่ากระแส และความเย็นของคอยล์ให้พอด้วย ถ้าไม่พอต้องเพิ่ม/เปลี่ยนเครื่อง</li>' : ''}<li>ค่าแรงดันและกำลังคิดจากกฎพัดลม (แรงดัน ∝ ลม², กำลัง ∝ ลม³) เทียบจุดออกแบบในสเปค ใช้เป็นค่าประมาณก่อนให้ผู้ผลิตยืนยัน</li></ul>`; }
// ประสิทธิภาพจริงของเครื่องจากค่าวัด: ลมที่วัดได้ที่หัวจ่าย ÷ ลมตามสเปค
function fanActual(f, r = room()) { const qr = +f.qr || 0; if (!qr) return null;
  let per = []; try { const res = fanNet(f, r); if (res && res.term) per = [...res.term.keys()].filter(t => t.t === 'sup' && +t.meas > 0); } catch (e) {}
  if (per.length >= 3) { const q = per.reduce((a, t) => a + +t.meas, 0); return {pct: q / qr, q, qr, n: per.length, mode: 'per'}; }
  const T = r.test || {}, sup = r.items.filter(i => i.t === 'sup' && +i.meas > 0 && !TYPES[kindOf(i)].ffu), qM = +T.supply_cfm || sup.reduce((a, i) => a + +i.meas, 0); if (!qM) return null;
  const fans = r.items.filter(i => i.t === 'fan' && +i.qr > 0), qAll = fans.reduce((a, i) => a + +i.qr, 0), q = qM * qr / qAll;
  return {pct: qM / qAll, q, qr, qAll, qM, n: sup.length, nf: fans.length, mode: 'total', src: T.by ? `${T.by} ${T.date || ''}` : 'ค่าวัดที่หัวจ่าย'}; }
function actualNote(f) { const a = fanActual(f); if (!a) return '<p class="note" style="margin:4px 0 0">ยังไม่มีค่าลมวัดจริงที่หัวจ่าย จึงวิเคราะห์ประสิทธิภาพจริงไม่ได้ (กรอก "ค่าวัดจริง CFM" ที่หัวจ่าย)</p>';
  const p = Math.round(a.pct * 100), set = Math.round(fanEff(f) * 100), col = p >= 90 ? '#1a7f37' : p >= 70 ? '#d97706' : '#b00020';
  const why = p >= 90 ? 'อยู่ในเกณฑ์ปกติ' : 'ต่ำกว่าสเปคมาก สาเหตุที่พบบ่อย: ไส้กรอง G4/F8 ตัน, สายพานหลวม/ลื่น, damper หรี่อยู่, ท่อรั่ว/ท่ออ่อนพับ, HEPA ตัน หรือพัดลมหมุนกลับทาง';
  return `<div style="margin-top:6px;padding:8px 10px;border:1px solid var(--ln);border-radius:8px"><b>วิเคราะห์จากค่าวัดจริง:</b> ทำงานจริงประมาณ <b style="color:${col};font-size:17px">${p}%</b> ของสเปค
    <p class="note" style="margin:4px 0">${a.mode === 'per' ? `ลมที่วัดได้รวม ${Math.round(a.q).toLocaleString('en-US')} CFM จากหัวจ่าย ${a.n} หัวที่ต่อกับเครื่องนี้ เทียบสเปค ${a.qr.toLocaleString('en-US')} CFM` : `ท่อยังไม่ต่อถึงหัวจ่าย จึงคิดรวมทั้งระบบ: วัดได้ที่หัวจ่ายรวม ${Math.round(a.qM).toLocaleString('en-US')} CFM (${esc(a.src)}) เทียบสเปครวม ${a.nf} เครื่อง ${a.qAll.toLocaleString('en-US')} CFM ส่วนของเครื่องนี้ประมาณ ${Math.round(a.q).toLocaleString('en-US')} CFM`} · ${why} · ค่านี้รวมลมที่รั่วระหว่างทางด้วย ถ้าจะแยกให้วัดลมที่ปากเครื่องอีกจุด</p>
    ${p !== set ? `<button id="rEffUse" type="button">ตั้งประสิทธิภาพเป็น ${p}% ตามค่าวิเคราะห์</button> <small class="note">ตอนนี้ตั้งไว้ ${set}%</small>` : '<small class="note">ตั้งไว้ตรงกับค่าวิเคราะห์แล้ว</small>'}</div>`; }
// ระยะตามแนวท่อและระยะห่างจากเส้นท่อ ของจุด q
function alongDuct(q, d) { let acc = 0, best = {s: 0, dd: 1e9};
  for (let n = 1; n < d.pts.length; n++) { const a = d.pts[n - 1], b = d.pts[n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9, t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (L * L)));
    const dd = Math.hypot(q[0] - a[0] - t * (b[0] - a[0]), q[1] - a[1] - t * (b[1] - a[1])); if (dd < best.dd) best = {s: acc + t * L, dd}; acc += L; } best.L = acc; return best; }
// ข้องอ: rad = โค้งรัศมี (C ตาม R/W, ASHRAE ท่อสี่เหลี่ยม H/W≈1), vane = มุมฉากมีครีบกั้นลม, sq = มุมฉากไม่มีครีบ
const BENDS = [['rad', 'โค้งรัศมี (Radius elbow)'], ['vane', 'มุมฉาก มีครีบกั้นลม (Turning vane)'], ['sq', 'มุมฉาก ไม่มีครีบ (Mitered)']];
function bendC(it) { const k = it.bend || 'rad'; if (k === 'sq') return 1.2; if (k === 'vane') return 0.35; const rw = +it.br || 1;
  return rw <= 0.5 ? 0.45 : rw <= 0.75 ? 0.45 - (rw - 0.5) / 0.25 * 0.12 : rw <= 1 ? 0.33 - (rw - 0.75) / 0.25 * 0.11 : rw <= 1.5 ? 0.22 - (rw - 1) / 0.5 * 0.05 : Math.max(0.13, 0.17 - (rw - 1.5) / 0.5 * 0.02); }
// รัศมีเส้นกลางท่อของข้องอที่มุม n (ม.) จำกัดไม่ให้เกินครึ่งความยาวช่วงข้างเคียง
function bendRad(it, n) { if ((it.bend || 'rad') !== 'rad') return 0; const W = (it.shape === 'round' ? +it.dd || 300 : +it.dw || 300) / 1000, p = it.pts, a = p[n - 1], b = p[n], c = p[n + 1];
  const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]); return Math.max(0, Math.min((+it.br || 1) * W + W / 2, l1 / 2, l2 / 2)); }
// เรียงทิศท่อจากเครื่องส่งลมออกไป (ท่อจ่าย) / จากปลายเข้าหาเครื่อง (ท่อกลับ) ตามการต่อจริง เพื่อให้ลูกศรและการคำนวณถูก
function orientFromFans(r) {
  const fans = r.items.filter(i => i.t === 'fan'); let flips = 0;
  for (const [kinds, rev] of [[['sa'], false], [['ra', 'oa'], true], [['ea'], true]]) {
    const D = r.items.filter(i => i.t === 'duct' && kinds.includes(i.dk) && i.pts.length >= 2), seen = new Set(), q = [];
    const near = (p, d) => alongDuct(p, {pts: d.pts}).dd < (+d.dw || 300) / 2000 + 0.35;
    // มุมมอง "จากเครื่องออกไป": สำหรับท่อกลับใช้ลำดับกลับด้าน
    const first = d => rev ? d.pts[d.pts.length - 1] : d.pts[0], last = d => rev ? d.pts[0] : d.pts[d.pts.length - 1];
    for (const f of fans) { const inBox = p => Math.abs(p[0] - f.x) <= f.w / 2 + 0.6 && Math.abs(p[1] - f.z) <= f.d / 2 + 0.6;
      for (const d of D) { if (seen.has(d)) continue; if (inBox(first(d))) { seen.add(d); q.push(d); } else if (inBox(last(d))) { d.pts.reverse(); flips++; seen.add(d); q.push(d); } } }
    while (q.length) { const v = q.shift();
      for (const d of D) { if (seen.has(d)) continue; if (near(first(d), v)) { seen.add(d); q.push(d); } else if (near(last(d), v)) { d.pts.reverse(); flips++; seen.add(d); q.push(d); } } } }
  return flips;
}
// จัดระเบียบท่อ: (1) ท่อที่ต่อกันเป็นกลุ่มเดียวกันใช้ระดับท้องท่อเดียวกัน (Bottom flat ตามแบบ) (2) ป้ายขนาดที่สูงผิดรูป (สูงกว่ากว้างมาก) ถือว่าอ่านผิด
// (3) ลบท่อลอย: ชิ้นสั้นที่ไม่ต่อกับอะไร และท่อที่อยู่นอกห้องทั้งเส้นโดยไม่ต่อกับเครื่อง
function ductTidy(r, opt = {}) {
  const D = r.items.filter(i => i.t === 'duct' && i.pts && i.pts.length >= 2), fans = r.items.filter(i => i.t === 'fan'), W = d => (d.shape === 'round' ? +d.dd || 300 : +d.dw || 300) / 1000;
  const len = d => { let L = 0; for (let n = 1; n < d.pts.length; n++) L += Math.hypot(d.pts[n][0] - d.pts[n - 1][0], d.pts[n][1] - d.pts[n - 1][1]); return L; };
  const onD = (p, d, m = 0.35) => alongDuct(p, {pts: d.pts}).dd < W(d) / 2 + m, ends = d => [d.pts[0], d.pts[d.pts.length - 1]];
  const touch = (a, b) => ends(a).some(p => onD(p, b)) || ends(b).some(p => onD(p, a)), atFan = d => fans.some(f => ends(d).some(p => Math.abs(p[0] - f.x) <= f.w / 2 + 0.6 && Math.abs(p[1] - f.z) <= f.d / 2 + 0.6));
  const terms = r.items.filter(i => ['sup', 'ret', 'exh'].includes(i.t)), atTerm = d => terms.some(t => ends(d).some(p => Math.hypot(p[0] - t.x, p[1] - t.z) < Math.max(t.w, t.d) / 2 + 0.3));
  let fixedH = 0, removed = 0;
  for (const d of D) if (d.shape !== 'round' && +d.dh > 700 && +d.dh > 1.5 * (+d.dw || 300)) { d.dh = Math.min(+d.dw || 300, 500); d.hEst = 1; fixedH++; }
  // กลุ่มท่อที่ต่อถึงกัน (ชนิดเดียวกัน)
  const comp = new Map(); let cid = 0;
  for (const d of D) { if (comp.has(d)) continue; const q = [d]; comp.set(d, ++cid); while (q.length) { const v = q.shift(); for (const o of D) if (!comp.has(o) && o.dk === v.dk && touch(v, o)) { comp.set(o, cid); q.push(o); } } }
  const groups = new Map(); for (const [d, c] of comp) (groups.get(c) || groups.set(c, []).get(c)).push(d);
  const inside = p => p[0] > -0.05 && p[1] > -0.05 && p[0] < r.W + 0.05 && p[1] < r.L + 0.05 && !r.items.some(v => v.t === 'void' && Math.abs(p[0] - v.x) < v.w / 2 - 0.05 && Math.abs(p[1] - v.z) < v.d / 2 - 0.05);
  for (const g of groups.values()) { const hasFan = g.some(atFan), hasTerm = g.some(atTerm), Ltot = g.reduce((a, d) => a + len(d), 0);
    const outside = g.every(d => d.pts.every(p => !inside(p)));
    if (opt.prune !== false && !hasFan && ((!hasTerm && Ltot < 1.5) || outside)) { g.forEach(d => { d.dead = true; removed++; }); continue; }
    // ระดับท้องท่อของกลุ่ม = ค่าที่พบมากที่สุด (ถ่วงตามความยาว) จากท่อที่มีป้ายในแบบ
    const vote = new Map(); for (const d of g) if (+d.elev > 0) { const k = (+d.elev).toFixed(2), w = len(d) * (d.hEst ? 0.3 : 1); vote.set(k, (vote.get(k) || 0) + w); }
    const best = [...vote.entries()].sort((a, b) => b[1] - a[1])[0]; if (best) for (const d of g) d.elev = +best[0]; }
  r.items = r.items.filter(i => !i.dead); return {fixedH, removed};
}
// ต่อหน้ากากที่ยังลอยอยู่เข้าท่อที่ใกล้ที่สุด ด้วยท่อแยก/ท่ออ่อนกลม (ตามแบบ: คอหน้ากากต่อท่อแยกจากท่อเมน)
function connectTerms(r, maxD = 3.5) { let n = 0;
  for (const [tt, kinds] of [['sup', ['sa']], ['ret', ['ra']], ['exh', ['ea']]]) {
    const D = r.items.filter(i => i.t === 'duct' && kinds.includes(i.dk) && i.pts.length >= 2);
    for (const t of r.items.filter(i => i.t === tt && !onWall(i) && !(i.t === 'sup' && TYPES[kindOf(i)].ffu))) { if (!D.length) break;
      if (D.some(d => alongDuct([t.x, t.z], {pts: d.pts}).dd < (+d.dw || 300) / 2000 + 0.7)) continue;
      let best = null; for (const d of D) { const a = alongDuct([t.x, t.z], {pts: d.pts}); if (a.dd <= maxD && (!best || a.dd < best.a.dd)) best = {d, a}; }
      if (!best) continue; const d = best.d, P = d.pts; let acc = 0, X = null;
      for (let k = 1; k < P.length && !X; k++) { const L = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); if (best.a.s <= acc + L + 1e-6) { const u = (best.a.s - acc) / (L || 1); X = [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * u, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * u]; } acc += L; }
      if (!X) continue; const dd = tt === 'sup' ? (supCfm(t) > 450 ? 300 : 250) : 300, pts = [[+X[0].toFixed(3), +X[1].toFixed(3)]];
      if (Math.abs(X[0] - t.x) > 0.02 && Math.abs(X[1] - t.z) > 0.02) pts.push([+t.x.toFixed(3), +X[1].toFixed(3)]); pts.push([t.x, t.z]); if (tt !== 'sup') pts.reverse();
      r.items.push({id: nid('du'), t: 'duct', dk: kinds[0], shape: 'round', dd, dw: dd, dh: dd, cfm: '', elev: +(+d.elev || r.H + 0.3).toFixed(2), name: 'ท่ออ่อน', bend: 'rad', pts}); n++; } }
  return n; }
// ต่อท่อที่ปลายยังไม่ชนกันอัตโนมัติ: ปลายชนข้างท่อ (สามทาง), ปลายชนปลายแนวเดียวกัน (ต่อตรง), ปลายตั้งฉากกัน (ข้องอ)
function ductJoin(r) {
  const D = r.items.filter(i => i.t === 'duct' && i.pts && i.pts.length >= 2), Wd = d => (d.shape === 'round' ? +d.dd || 300 : +d.dw || 300) / 1000, hy = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const st = {tee: 0, merge: 0, elbow: 0};
  for (let pass = 0; pass < 6; pass++) { let ch = 0;
    for (const d of D) { if (d.dead) continue;
      for (const end of [1, 0]) { const P = d.pts, i = end ? P.length - 1 : 0, q = P[i], nb = P[end ? i - 1 : 1], L = hy(nb, q); if (L < 1e-6) continue;
        const u = [(q[0] - nb[0]) / L, (q[1] - nb[1]) / L], reach = Math.max(1.5, 3 * Wd(d)); let best = null;
        for (const o of D) { if (o === d || o.dead || o.dk !== d.dk) continue;
          for (const oe of [0, 1]) { const Q = o.pts, j = oe ? Q.length - 1 : 0, r2 = Q[j], nb2 = Q[oe ? j - 1 : 1], L2 = hy(nb2, r2); if (L2 < 1e-6) continue; const v = [(r2[0] - nb2[0]) / L2, (r2[1] - nb2[1]) / L2], dot = u[0] * v[0] + u[1] * v[1];
            if (dot < -0.97) { const lat = Math.abs((r2[0] - q[0]) * u[1] - (r2[1] - q[1]) * u[0]), al = (r2[0] - q[0]) * u[0] + (r2[1] - q[1]) * u[1];
              if (lat < Math.max(Wd(d), Wd(o)) / 2 && al > -Wd(d) && al < reach && (!best || al < best.dist)) best = {type: 'merge', o, oe, dist: al}; }
            else if (Math.abs(dot) < 0.2) { const den = u[0] * v[1] - u[1] * v[0]; if (Math.abs(den) < 1e-6) continue; const t = ((r2[0] - q[0]) * v[1] - (r2[1] - q[1]) * v[0]) / den, s2 = ((r2[0] - q[0]) * u[1] - (r2[1] - q[1]) * u[0]) / den;
              // s2 คือระยะจาก r2 ย้อนตามทิศ v: ต้องอยู่ด้านหน้าของปลาย o ด้วย
              const so = -s2; if (t > -Wd(o) / 2 && t < reach && so > -Wd(d) / 2 && so < reach && (!best || t + so < best.dist)) best = {type: 'elbow', o, oe, X: [q[0] + u[0] * t, q[1] + u[1] * t], dist: t + so}; } }
          for (let n = 1; n < o.pts.length; n++) { const A = o.pts[n - 1], B = o.pts[n], LS = hy(A, B); if (LS < 1e-6) continue; const w = [(B[0] - A[0]) / LS, (B[1] - A[1]) / LS]; if (Math.abs(u[0] * w[0] + u[1] * w[1]) > 0.2) continue;
            const den = u[0] * w[1] - u[1] * w[0], t = ((A[0] - q[0]) * w[1] - (A[1] - q[1]) * w[0]) / den, X = [q[0] + u[0] * t, q[1] + u[1] * t], sAl = (X[0] - A[0]) * w[0] + (X[1] - A[1]) * w[1];
            if (sAl < -0.05 || sAl > LS + 0.05 || t < -Wd(o) / 2 - 0.05 || t > reach || Math.abs(t) < 0.005) continue; if (!best || Math.abs(t) < best.dist) best = {type: 'tee', X, dist: Math.abs(t)}; } }
        if (!best) continue;
        if (best.type === 'tee' && hy(q, best.X) < 0.01) continue;
        if (best.type === 'tee' && hy(nb, best.X) < 0.2) continue;   // ห้ามดึงปลายจนท่อเหลือสั้นกว่า 20 ซม.
        if (best.type !== 'tee') { const o = best.o, r2 = best.oe ? o.pts[o.pts.length - 1] : o.pts[0], same0 = Math.abs(Wd(d) - Wd(o)) <= 0.05 && Math.abs((+d.dh || 250) - (+o.dh || 250)) <= 50; if (!same0 && hy(q, r2) < 0.01) continue; }
        ch++; st[best.type]++;
        if (best.type === 'tee') { P[i] = [+best.X[0].toFixed(3), +best.X[1].toFixed(3)]; continue; }
        const o = best.o, A = end ? P.slice() : P.slice().reverse(), B = best.oe ? o.pts.slice().reverse() : o.pts.slice(), same = Math.abs(Wd(d) - Wd(o)) <= 0.05 && Math.abs((+d.dh || 250) - (+o.dh || 250)) <= 50;
        if (best.type === 'merge') { if (!same) { const m = [(A.at(-1)[0] + B[0][0]) / 2, (A.at(-1)[1] + B[0][1]) / 2]; P[i] = m; best.oe ? o.pts[o.pts.length - 1] = m.slice() : o.pts[0] = m.slice(); continue; }
          let C = A.concat(B); if (!end) C.reverse(); d.pts = C; o.dead = true; }
        else { const X = [+best.X[0].toFixed(3), +best.X[1].toFixed(3)];
          if (!same) { P[i] = X; if (best.oe) o.pts[o.pts.length - 1] = X.slice(); else o.pts[0] = X.slice(); continue; }
          A[A.length - 1] = X; B[0] = X.slice(); let C = A.concat(B.slice(1)); if (!end) C.reverse(); d.pts = C; o.dead = true; }
        if (!d.cfm && o.cfm) d.cfm = o.cfm; break; } }
    if (!ch) break; }
  // ล้างจุดซ้ำ และท่อที่หดจนสั้นเกินไป (ชิ้นที่จริง ๆ เป็นหน้าตัดของท่อตั้ง)
  for (const d of D) { if (d.dead) continue; d.pts = d.pts.filter((p, n, A) => !n || hy(A[n - 1], p) > 0.01); let L = 0; for (let n = 1; n < d.pts.length; n++) L += hy(d.pts[n - 1], d.pts[n]); if (d.pts.length < 2 || L < 0.2) d.dead = true; if (!d.bend) d.bend = 'rad'; }
  r.items = r.items.filter(i => !i.dead); const t1 = ductTidy(r); st.flex = connectTerms(r); ductTidy(r, {prune: false}); orientFromFans(r); st.removed = t1.removed; st.fixedH = t1.fixedH; return st;
}
// ---------- ต่อท่อเข้าหน้ากากอัตโนมัติ ----------
const AUTO_K = [['sup', ['sa', 'oa'], 'sa'], ['ret', ['ra'], 'ra'], ['exh', ['ea', 'kea'], 'ea']];
const termLink = (r, t) => { const kinds = AUTO_K.find(k => k[0] === t.t)[1]; return r.items.some(d => d.t === 'duct' && kinds.includes(d.dk) && d.pts.length > 1 && alongDuct([t.x, t.z], {pts: d.pts}).dd < (+d.dw || 300) / 2000 + 0.7); };
const ductable = i => ['sup', 'ret', 'exh'].includes(i.t) && !(i.t === 'sup' && TYPES[kindOf(i)].ffu) && !(i.t === 'exh' && i.rt === 'fan' && 0);
// ลมของหน้ากากสำหรับเลือกขนาดท่อ: ลมกลับที่ไม่ได้กำหนดค่าใช้ลมจ่ายรวมหารจำนวนช่อง
function termQ(r, t) { if (t.t === 'sup') return +t.cfm || supCfm(t) || 300; if (+t.cfm > 0) return +t.cfm; if (t.t === 'exh') return 200; const S = r.items.filter(i => i.t === 'sup' && ductable(i)).reduce((a, i) => a + (+i.cfm || 0), 0), n = r.items.filter(i => i.t === 'ret').length || 1; return S / n || 300; }
const rd3 = v => +(+v).toFixed(3);
// ท่อแยกจากท่อที่ใกล้ที่สุดไปหน้ากาก t (ออกตั้งฉากจากท่อหลัก)
function autoBranch(r, t, maxD, only) { const [, kinds] = AUTO_K.find(k => k[0] === t.t); let best = null;
  for (const d of r.items) { if (d.t !== 'duct' || !kinds.includes(d.dk) || d.pts.length < 2 || (d.auto && d.auto !== 'net') || (only && !only.includes(d))) continue; if (/ท่ออ่อน/.test(d.name || '')) continue; const a = alongDuct([t.x, t.z], {pts: d.pts}); if (a.dd <= maxD && (!best || a.dd < best.a.dd)) best = {d, a}; }
  if (!best) return 0; const d = best.d, P = d.pts; let acc = 0, X = P[0], sg = null;
  for (let k = 1; k < P.length; k++) { const L = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); if (best.a.s <= acc + L + 1e-6) { const u = (best.a.s - acc) / (L || 1); X = [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * u, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * u]; sg = [P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]]; break; } acc += L; }
  const pts = [[rd3(X[0]), rd3(X[1])]]; if (Math.abs(X[0] - t.x) > 0.02 && Math.abs(X[1] - t.z) > 0.02) pts.push(sg && Math.abs(sg[0]) >= Math.abs(sg[1]) ? [rd3(X[0]), rd3(t.z)] : [rd3(t.x), rd3(X[1])]);
  // เลยปลายท่อหลักไปด้านข้าง: ออกตรงจากปลายก่อนแล้วค่อยเลี้ยว
  if (pts.length === 2 && Math.hypot(pts[1][0] - X[0], pts[1][1] - X[1]) < 0.02) pts.pop();
  pts.push([rd3(t.x), rd3(t.z)]); const q = termQ(r, t), z = ductSize({dk: d.dk, shape: 'round', cfm: q}) || {dd: 250}, dd = Math.max(150, Math.min(z.dd, d.shape === 'round' ? +d.dd || 300 : Math.max(+d.dw || 300, +d.dh || 250))), L = best.a.dd; if (t.t !== 'sup') pts.reverse();
  r.items.push({id: nid('du'), t: 'duct', dk: d.dk, shape: 'round', dd, dw: dd, dh: dd, cfm: Math.round(q), elev: +(+d.elev || r.H + 0.3).toFixed(2), name: L < 1.8 && dd <= 400 ? 'ท่ออ่อน' : '', bend: 'rad', pts, auto: t.id}); return 1; }
// ห้องที่ยังไม่มีท่อหลัก: วางท่อเมนจากเครื่องผ่านแนวหน้ากาก ลดขนาดตามลมที่เหลือ
function autoNet(r, tt, dk, T) { const need = {sup: f => (FANT[f.fk] || FANT.fcu).side === 'sa', ret: f => ['ahu', 'fcu'].includes(f.fk || 'fcu'), exh: f => f.fk === 'ef'}[tt], fans = r.items.filter(i => i.t === 'fan' && need(i)); if (!fans.length || !T.length) return 0;
  const by = new Map(); for (const t of T) { const f = fans.slice().sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0]; (by.get(f) || by.set(f, []).get(f)).push(t); } let n = 0;
  for (const [f, L] of by) { const xs = L.map(t => t.x), zs = L.map(t => t.z), sX = Math.max(...xs) - Math.min(...xs), sZ = Math.max(...zs) - Math.min(...zs), ax = sX === sZ ? Math.abs(f.x - xs[0]) >= Math.abs(f.z - zs[0]) : sX > sZ;   // ax: ท่อเมนวิ่งตามแกน X
    const U = t => ax ? t.x : t.z, V = t => ax ? t.z : t.x, fu = U(f), fv = V(f), vs = L.map(V).sort((a, b) => a - b); let c = vs.length % 2 ? vs[(vs.length - 1) / 2] : (vs[vs.length / 2 - 1] + vs[vs.length / 2]) / 2;
    if (L.every(onWall) && vs[vs.length - 1] - vs[0] < 0.3) c += Math.sign(fv - c || 1) * 0.7; else if (Math.abs(fv - c) < (ax ? f.d : f.w) / 2 && fv > vs[0] - 0.1 && fv < vs[vs.length - 1] + 0.1) c = fv;
    if (tt !== 'sup') { const sa = r.items.filter(d => d.t === 'duct' && d.dk === 'sa'); for (let k = 0; k < 6; k++) { const hit = sa.some(d => d.pts.some((p, i) => i && Math.abs((ax ? p[1] : p[0]) - (ax ? d.pts[i - 1][1] : d.pts[i - 1][0])) < 0.05 && Math.abs((ax ? p[1] : p[0]) - c) < (+d.dw || 300) / 2000 + 0.45)); if (!hit) break; c += (c > fv ? -1 : 1) * 0.35; } }
    const pt = (u, v) => ax ? [rd3(u), rd3(v)] : [rd3(v), rd3(u)], qs = t => termQ(r, t), sH = dk === 'sa' ? 0.3 : 0.85, elev = +(r.H + sH).toFixed(2);
    const mk = (pts, q) => { const it = {id: nid('du'), t: 'duct', dk, shape: 'rect', dw: 300, dh: q > 6000 ? 500 : q > 2500 ? 400 : 300, cfm: Math.round(q), elev, name: '', bend: 'rad', pts: tt === 'sup' ? pts : pts.slice().reverse(), auto: 'net'}; Object.assign(it, ductSize(it) || {}); return it; };
    const hi = L.filter(t => U(t) >= fu).sort((a, b) => U(a) - U(b)), lo = L.filter(t => U(t) < fu).sort((a, b) => U(b) - U(a)), arms = [hi, lo].filter(a => a.length), start = [pt(fu, fv)]; let off = Math.abs(fv - c) > 0.35;
    // FCU: ท่อกลับเข้าคนละด้านกับท่อจ่าย (อ้อมหลังเครื่อง)
    if (tt !== 'sup' && f.fk === 'fcu') { const to = off ? pt(fu, c) : pt(U(arms[0][0]), fv), dx = to[0] - f.x, dz = to[1] - f.z, hz = Math.abs(dx) > Math.abs(dz), u = hz ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dz) || 1];
      const same = r.items.some(d => d.t === 'duct' && d.dk === 'sa' && [[0, 1], [d.pts.length - 1, d.pts.length - 2]].some(([i, j]) => Math.abs(d.pts[i][0] - f.x) < f.w / 2 + 0.3 && Math.abs(d.pts[i][1] - f.z) < f.d / 2 + 0.3 && (d.pts[j][0] - d.pts[i][0]) * u[0] + (d.pts[j][1] - d.pts[i][1]) * u[1] > 0.3));
      if (same) { const hD = (hz ? f.w : f.d) / 2, hW = (hz ? f.d : f.w) / 2, wd = u[0] > 0 ? f.x : u[0] < 0 ? r.W - f.x : u[1] > 0 ? f.z : r.L - f.z, inR = f.x > 0 && f.z > 0 && f.x < r.W && f.z < r.L, k = Math.min(hD + 1.7, inR ? Math.max(hD + 0.65, wd - 0.45) : 99), mid = L.reduce((a, t) => a + (hz ? t.z : t.x), 0) / L.length, sd = Math.sign(mid - (hz ? f.z : f.x)) || 1, m = (hW + 0.75) * sd, q = [f.x - u[0] * k, f.z - u[1] * k], w = [q[0] + (hz ? 0 : m), q[1] + (hz ? m : 0)]; start.push(q.map(rd3), w.map(rd3)); if (!off) { off = true; c = ax ? w[1] : w[0]; start.around = w.map(rd3); start.pop(); }
        else start.around = off && arms.length === 1 ? (hz ? [to[0], rd3(w[1])] : [rd3(w[0]), to[1]]) : null; } }
    if (off && arms.length === 2) { r.items.push(mk([pt(fu, fv), pt(fu, c)], L.reduce((a, t) => a + qs(t), 0))); n++; start[0] = pt(fu, c); } else if (off) start.push(start.around || pt(fu, c));
    for (const A of arms) { let q = A.reduce((a, t) => a + qs(t), 0), P = start.slice(), cur = null; const sg = A === hi ? 1 : -1; const vEnd = off ? c : fv;
      const flush = u => { P.push(pt(u, vEnd)); const pp = P.filter((p, i, B) => !i || Math.hypot(p[0] - B[i - 1][0], p[1] - B[i - 1][1]) > 0.02); if (pp.length > 1) { r.items.push(cur ? Object.assign(mk(pp, cur.q), {dw: cur.dw, dh: cur.dh}) : mk(pp, q)); n++; } P = [pt(u, vEnd)]; };
      cur = Object.assign({q}, mk([[0, 0], [1, 0]], q)); cur.q = q;
      A.forEach((t, i) => { const nx = A[i + 1]; q -= qs(t); if (!nx) { flush(U(t)); return; } const z = mk([[0, 0], [1, 0]], q); if (cur.dw - z.dw >= 100 && Math.abs(U(nx) - U(t)) > 1.2) { flush(U(t) + sg * 0.45); cur = {q, dw: z.dw, dh: z.dh}; } }); }
    for (const t of L) if (!termLink(r, t) || (!onWall(t) && Math.abs(V(t) - (off ? c : fv)) > 0.3 && !r.items.some(d => d.t === 'duct' && d.dk === dk && alongDuct([t.x, t.z], {pts: d.pts}).dd < (+d.dw || 300) / 2000))) n += autoBranch(r, t, 60); }
  return n; }
// ต่อท่อทั้งห้อง: หน้ากากที่ยังลอยอยู่ → ท่อหลักเดิม ถ้าไม่มีท่อหลักแต่มีเครื่องส่งลม → วางท่อหลักให้
function autoDuct(r, maxD = 8) { let n = 0; for (const [tt, kinds, dk] of AUTO_K) { const T = r.items.filter(i => i.t === tt && ductable(i) && !termLink(r, i)); if (!T.length) continue; if (r.items.some(d => d.t === 'duct' && kinds.includes(d.dk))) { for (const t of T) n += autoBranch(r, t, maxD); } else n += autoNet(r, tt, dk, T); } return n; }
let autoOn = true; try { autoOn = localStorage.getItem('af_autod') !== '0'; } catch (e) {}
let autoSig = null;
const autoState = r => { const m = new Map(); for (const i of r.items) { if (ductable(i)) m.set(i.id, 'T' + [i.t, i.kind, i.pos, i.x, i.z, i.w, i.d, i.my, i.cfm].join()); else if (i.t === 'fan') m.set(i.id, 'F' + [i.fk, i.x, i.z, i.w, i.d].join()); else if (i.t === 'duct') m.set(i.id, (i.auto ? 'A' : 'D') + JSON.stringify([i.pts, i.dk, i.dw, i.dh, i.dd, i.shape, i.elev])); } return m; };
// เรียกทุกครั้งที่บันทึก: ทำเฉพาะหน้ากาก/เครื่อง/ท่อที่เพิ่งเปลี่ยน ไม่แตะส่วนอื่นของผังเดิม
function autoEdit(r) { const was = autoSig; if (!autoOn || !was || was.r !== r || r.locked) { autoSig = {r, m: autoState(r)}; return 0; } const now = autoState(r), ch = [...now].filter(([k, v]) => was.m.get(k) !== v).map(([k]) => k), gone = [...was.m].filter(([k]) => !now.has(k)); if (!ch.length && !gone.length) return 0;
  const by = new Map(r.items.map(i => [i.id, i])), C = ch.map(k => by.get(k)); let n = 0;
  // ผู้ใช้แก้หรือลบท่อที่ระบบวางให้ = รับช่วงดูแลเอง
  const own = C.filter(i => i.t === 'duct' && i.auto && was.m.has(i.id)), lost = gone.some(([, v]) => v[0] === 'A'); if (own.some(i => i.auto === 'net') || lost) r.items.forEach(i => { if (i.t === 'duct' && i.auto) delete i.auto; }); own.forEach(i => { delete i.auto; });
  const goneT = new Set(gone.filter(([, v]) => v[0] === 'T').map(([k]) => k)), fan = C.some(i => i.t === 'fan') || gone.some(([, v]) => v[0] === 'F'), nd = C.filter(i => i.t === 'duct' && !i.auto && !own.includes(i));
  for (const [tt, kinds, dk] of AUTO_K) { const tch = new Set(C.filter(i => i.t === tt).map(i => i.id)), D = () => r.items.filter(i => i.t === 'duct' && kinds.includes(i.dk)), user = D().some(d => !d.auto);
    const mine = d => d.t === 'duct' && kinds.includes(d.dk) && d.auto, gT = [...goneT].some(k => was.m.get(k)[1] === undefined ? 0 : was.m.get(k).startsWith('T' + tt)), hasT = r.items.some(i => i.t === tt && ductable(i));
    if (!tch.size && !gT && !(fan && (D().some(d => d.auto === 'net') || !D().length)) && !nd.some(d => kinds.includes(d.dk))) continue;
    if (!user) { r.items = r.items.filter(i => !mine(i)); if (hasT) n += autoNet(r, tt, dk, r.items.filter(i => i.t === tt && ductable(i))); continue; }
    r.items = r.items.filter(i => !(mine(i) && i.auto !== 'net' && (tch.has(i.auto) || goneT.has(i.auto))));
    for (const t of r.items.filter(i => i.t === tt && ductable(i))) { if (termLink(r, t)) continue; if (tch.has(t.id)) n += autoBranch(r, t, 12); else { const near = nd.filter(d => kinds.includes(d.dk)); if (near.length) n += autoBranch(r, t, 3.5, near); } } }
  if (n) { orientFromFans(r); $('rHint').textContent = `ต่อท่อเข้าหน้ากากให้อัตโนมัติแล้ว ${n} ช่วง · กด ↶ เพื่อย้อนกลับ หรือปิด "ต่อท่ออัตโนมัติ" ในแท็บท่อลม`; }
  autoSig = {r, m: autoState(r)}; return n; }
// ความต้านทานท่อช่วง s1→s2: Δp = R·Q²  (แรงเสียดทาน Darcy + ข้องอ C 0.25)
function ductR(d, s1, s2, Q) { const c = ductCalc(d, Math.max(30, Q / CFM)), Lseg = Math.max(0, s2 - s1); let acc = 0, bends = 0;
  for (let n = 1; n < d.pts.length - 1; n++) { acc += Math.hypot(d.pts[n][0] - d.pts[n - 1][0], d.pts[n][1] - d.pts[n - 1][1]); const u = [d.pts[n][0] - d.pts[n - 1][0], d.pts[n][1] - d.pts[n - 1][1]], v = [d.pts[n + 1][0] - d.pts[n][0], d.pts[n + 1][1] - d.pts[n][1]];
    if ((u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1) < 0.97 && acc > s1 && acc <= s2) bends++; }
  return 1.2 / (2 * c.A * c.A) * (c.dpm > 0 ? c.dpm / (1.2 * c.V * c.V / 2) * Lseg : 0.02 * Lseg / c.De) + 1.2 / (2 * c.A * c.A) * bendC(d) * bends; }
// ความต้านทานหน้ากาก: Δp ≈ 1.5 × แรงดันความเร็วที่พื้นที่ลมผ่านจริง (ค่าทั่วไปของหน้ากากฝ้า/ช่องลมกลับ)
function termR(t) { const hd = hepaDp(room(), t), qd = Math.max(1e-4, (+t.cfm || 300) * CFM); let ak; if (t.t === 'sup') ak = supInfo(t).ak; else ak = Math.max(0.005, (+t.w || 0.6) * (t.pos === 'ceil' ? +t.d || 0.6 : +t.hg || 0.3) * 0.7); return 1.5 * 1.2 / (2 * ak * ak) + hd / (qd * qd); }
const parR = Rs => { const g = Rs.filter(R => R > 0).reduce((a, R) => a + 1 / Math.sqrt(R), 0); return g ? 1 / (g * g) : Infinity; };
// สร้างโครงข่ายท่อที่ต่อกับเครื่อง แล้วหาจุดทำงาน (CFM, แรงดัน) และลมที่ออกแต่ละหน้ากาก
function fanNet(f, r) {
  const ducts = r.items.filter(i => i.t === 'duct'), side = (FANT[f.fk] || FANT.fcu).side, inBox = q => Math.abs(q[0] - f.x) <= f.w / 2 + 0.6 && Math.abs(q[1] - f.z) <= f.d / 2 + 0.6;
  // มุมมองแต่ละท่อ "จากฝั่งเครื่องออกไป": ท่อจ่ายใช้ตามลำดับ, ท่อดูด (RA/EA/OA เข้าเครื่อง) กลับลำดับ
  const view = (d, rev) => ({d, pts: rev ? d.pts.slice().reverse() : d.pts});
  const build = (kinds, termT, rev) => { const V = ducts.filter(d => kinds.includes(d.dk)).map(d => view(d, rev)), used = new Set();
    const roots = V.filter(v => inBox(v.pts[0])); const terms = r.items.filter(i => termT.includes(i.t) && !(i.t === 'sup' && TYPES[kindOf(i)].ffu));
    const node = (v, depth) => { used.add(v); const L = alongDuct(v.pts[v.pts.length - 1], {pts: v.pts}).L, ev = [];
      for (const c of V) { if (used.has(c) || c === v) continue; const a = alongDuct(c.pts[0], {pts: v.pts}); if (a.dd < (+v.d.dw || 300) / 2000 + 0.35 && a.s > 0.05) ev.push({s: a.s, kid: c}); }
      for (const t of terms) { if (t._u) continue; const a = alongDuct([t.x, t.z], {pts: v.pts}); if (a.dd < (+v.d.dw || 300) / 2000 + 0.7) { ev.push({s: Math.min(a.s, L), term: t}); t._u = 1; } }
      ev.sort((p, q) => p.s - q.s); ev.forEach(e => { if (e.kid) e.kid = node(e.kid, depth + 1); }); return {v, L, ev, open: !ev.length && v.d.dk === 'oa'}; };
    const trees = roots.map(v => node(v, 0)); terms.forEach(t => delete t._u); return trees; };
  const supT = side === 'ea' ? [] : build(['sa'], ['sup'], false), suc = side === 'ea' ? build(['ea'], ['exh', 'ret'], true) : build(['ra', 'oa'], ['ret'], true);
  // ความต้านทานรวมของกิ่ง (คิดจากปลายย้อนกลับ) และกระจายลมตามแรงดัน
  let prevF = new Map();
  const Rof = (n, Q0) => { const Q = prevF.get(n.v.d) || Q0; let Rd = null, sPrev = n.L; const qs = n.ev.slice().reverse();
    if (n.open || !n.ev.length) Rd = n.open ? 1.2 / (2 * ductCalc(n.v.d).A ** 2) * 2.5 : null;
    for (const e of qs) { const seg = ductR(n.v.d, e.s, sPrev, Q), down = Rd == null ? null : Rd + seg, br = e.kid ? Rof(e.kid, Q / 2) : termR(e.term); e.Rb = br; e.Rdown = down; Rd = down == null ? br : parR([br, down]); sPrev = e.s; }
    n.R = Rd == null ? Infinity : Rd + ductR(n.v.d, 0, sPrev, Q); return n.R; };
  const flow = (n, Q, out) => { out.duct.set(n.v.d, (out.duct.get(n.v.d) || 0) + Q); let q = Q;
    for (const e of n.ev) { const dp = n.R === Infinity ? 0 : null; const Rpar = e.Rdown == null ? e.Rb : parR([e.Rb, e.Rdown]), p = Rpar * q * q, qb = e.Rdown == null ? q : Math.sqrt(p / e.Rb);
      if (e.kid) flow(e.kid, qb, out); else out.term.set(e.term, qb); q -= qb; if (q < 1e-6) break; } };
  let Q = (+f.qr || 1000) * CFM, res = null;
  const C = fanCurve(f), Rint = (Math.max(0, +f.dp || 0) + filtExtra(f)) / Math.max(1e-6, ((+f.qr || 1000) * CFM) ** 2);
  for (let it = 0; it < 5; it++) {   // วนปรับแรงเสียดทานตามลมจริงในแต่ละท่อ
    const Rs = supT.length ? parR(supT.map(n => Rof(n, Q))) : 0, Rr0 = suc.length ? parR(suc.map(n => Rof(n, Q))) : 0, Rr = isFinite(Rr0) ? Rr0 : 0, Rsys = Rs + Rr + Rint;   // ท่อกลับที่ไม่ถึงหน้ากาก = ดูดจากฝ้า/ห้องโดยตรง (ไม่คิดความต้านทาน)
    if (!(supT.length || suc.length)) { res = {err: 'ยังไม่มีท่อต่อกับเครื่อง: วาดท่อให้เริ่ม (หรือจบ) ที่ตัวเครื่อง โดยแตะบนเครื่องเป็นจุดแรกหรือจุดสุดท้าย'}; break; }
    if (!isFinite(Rsys) || Rsys <= 0) { res = {err: 'ท่อที่ต่อกับเครื่องยังไม่ถึงหน้ากาก: ปลายท่อต้องอยู่ที่หน้ากาก หรือท่อแยกต้องเริ่มบนท่อหลัก'}; break; }
    Q = Math.sqrt(C.P0 / (Rsys + C.P0 / C.Qmax ** 2));
    const out = {duct: new Map(), term: new Map()};
    for (const n of supT) flow(n, Math.sqrt(Rs * Q * Q / n.R), out); for (const n of suc) if (isFinite(n.R) && Rr > 0) flow(n, Math.sqrt(Rr * Q * Q / n.R), out);
    prevF = out.duct; res = {Q, P: (Rs + Rr) * Q * Q + Rint * Q * Q, pS: Rs * Q * Q, pR: Rr * Q * Q, C, duct: out.duct, term: out.term, nS: supT.length, nR: suc.length}; }
  if (res) res.trees = {sup: supT, suc};
  return res;
}
function ductNote(sel) { const D = DK[sel.dk] || DK.oth, c = ductCalc(sel), vOk = c.V <= D.vmax, fOk = c.dpm <= 1.0;
  return `ยาว ${f1(c.L, 1)} ม. · ข้องอ ${c.bends} จุด${+sel.cfm > 0 ? ` · ความเร็ว <b class="${vOk ? '' : 'lo'}">${f1(c.V, 1)} m/s</b> (ควร ≤ ${D.vmax}) · แรงเสียดทาน <b class="${fOk ? '' : 'lo'}">${f1(c.dpm, 2)} Pa/m</b> (ควร ≤ 1.0) · แรงดันตกในท่อช่วงนี้ประมาณ ${f1(c.dp, 0)} Pa${c.aspect > 4 ? ' · <b class="lo">สัดส่วนท่อเกิน 4:1</b> เสียงดังและสิ้นเปลือง' : ''}${(() => { const z = ductSize(sel); return z && (sel.shape === 'round' ? z.dd !== +sel.dd : z.dw !== +sel.dw || z.dh !== +sel.dh) ? ` · ขนาดแนะนำ <b>${sel.shape === 'round' ? 'Ø' + z.dd : z.dw + '×' + z.dh} มม.</b>` : ''; })()}` : ' · ใส่ CFM เพื่อดูความเร็วลมและแรงดันตก'}`; }
const RTYPES = {
  ret: [['egg', 'Egg crate (ช่องตาราง)', 0.9], ['louver', 'Louver / single deflection', 0.7], ['bar', 'Linear bar grille', 0.6], ['perf', 'Perforated (รูพรุน)', 0.5]],
  exh: [['grille', 'Exhaust grille', 0.7], ['egg', 'Egg crate (ช่องตาราง)', 0.9], ['fan', 'พัดลมดูดอากาศติดฝ้า', 0.5], ['perf', 'Perforated (รูพรุน)', 0.5]]
};
const rFree = it => ((RTYPES[it.t] || []).find(x => x[0] === it.rt) || (RTYPES[it.t] || [[0, 0, 0.8]])[0])[2];
const FURN = {
  desk: {n: 'โต๊ะทำงาน + เก้าอี้ + จอ', s: 'โต๊ะ', w: 1.4, d: 0.7, h: 0.75, q: 120},
  meet: {n: 'โต๊ะประชุม 6 ที่นั่ง', s: 'ประชุม', w: 2.4, d: 1.1, h: 0.75, q: 0},
  cab: {n: 'ตู้เอกสาร', s: 'ตู้', w: 0.9, d: 0.45, h: 1.8, q: 0},
  sofa: {n: 'โซฟา', s: 'โซฟา', w: 1.8, d: 0.8, h: 0.8, q: 0},
  plant: {n: 'ต้นไม้กระถาง', s: 'ต้นไม้', w: 0.5, d: 0.5, h: 1.2, q: 0},
  rack: {n: 'ตู้ Server / เครื่องจักร', s: 'Server', w: 0.6, d: 1.0, h: 2.0, q: 3000}
};
// ชนิดห้องสำเร็จรูป: m²/คน, ไฟ W/m², อุปกรณ์ W/m², อุณหภูมิ, ช่วงอุณหภูมิ, RH, met, clo, ACH ขั้นต่ำ, มาตรฐานอ้างอิง
const PRESETS = {
  office: {rp: 2.5, ra: 0.3, n: 'ออฟฟิศ', ap: 10, light: 10, eq: 12, tset: 25, tr: [23, 26], rh: 50, met: 1.1, clo: 0.5, ach: 4, adpi: 1, std: 'ASHRAE 55, 62.1'},
  meeting: {rp: 2.5, ra: 0.3, n: 'ห้องประชุม', ap: 2.5, light: 10, eq: 5, tset: 24, tr: [23, 26], rh: 50, met: 1.1, clo: 0.5, ach: 6, adpi: 1, std: 'ASHRAE 55, 62.1'},
  class: {rp: 5, ra: 0.6, n: 'ห้องเรียน / อบรม', ap: 2, light: 10, eq: 5, tset: 25, tr: [23, 26], rh: 50, met: 1.1, clo: 0.5, ach: 6, adpi: 1, std: 'ASHRAE 55, 62.1'},
  retail: {rp: 3.8, ra: 0.6, n: 'ร้านค้า / โชว์รูม', ap: 5, light: 15, eq: 5, tset: 25, tr: [23, 26], rh: 50, met: 1.4, clo: 0.5, ach: 4, adpi: 1, std: 'ASHRAE 55, 62.1'},
  rest: {rp: 3.8, ra: 0.9, n: 'ร้านอาหาร', ap: 1.5, light: 12, eq: 10, tset: 24, tr: [23, 26], rh: 55, met: 1.1, clo: 0.5, ach: 8, adpi: 1, std: 'ASHRAE 55, 62.1'},
  server: {n: 'ห้อง Server', ap: 50, light: 8, eq: 500, tset: 24, tr: [18, 27], rh: 50, met: 1.1, clo: 0.5, ach: 10, adpi: 0, std: 'ASHRAE TC 9.9'},
  iso8: {n: 'คลีนรูม ISO 8', ap: 10, light: 15, eq: 30, tset: 22, tr: [20, 24], rh: 45, met: 1.4, clo: 0.7, ach: 20, adpi: 0, std: 'ISO 14644'},
  iso9: {n: 'คลีนรูม ISO 9', ap: 10, light: 15, eq: 30, tset: 23, tr: [20, 25], rh: 50, met: 1.4, clo: 0.7, ach: 10, adpi: 0, std: 'ISO 14644'},
  iso7: {n: 'คลีนรูม ISO 7', ap: 10, light: 15, eq: 30, tset: 22, tr: [20, 24], rh: 45, met: 1.4, clo: 0.7, ach: 40, adpi: 0, down: 1, std: 'ISO 14644'},
  or: {oach: 4, n: 'ห้องผ่าตัด', ap: 5, light: 25, eq: 50, tset: 21, tr: [20, 24], rh: 50, rhr: [20, 60], met: 1.4, clo: 0.7, ach: 20, adpi: 0, down: 1, std: 'ASHRAE 170'},
  patient: {oach: 2, n: 'ห้องผู้ป่วย', ap: 10, light: 8, eq: 5, tset: 24, tr: [21, 24], rh: 50, rhr: [30, 60], met: 1.1, clo: 0.7, ach: 6, adpi: 1, std: 'ASHRAE 170'}
};
const RSIZES = ['300x150', '300x300', '450x300', '450x450', '600x300', '600x600', '900x300', '900x600', '1200x300', '1200x600'];
const parseSize = s => { s = String(s || ''); if (s[0] === 'Ø') { const d = +s.slice(1) / 1000; return d > 0 ? {w: d, d, round: 1} : null; } const m = s.split('x').map(Number); return m.length === 2 && m[0] > 0 && m[1] > 0 ? {w: m[0] / 1000, d: m[1] / 1000} : null; };
const kindOf = it => TYPES[it.kind] ? it.kind : (it.mode === 'down' ? 'hepa' : 'sq');
const onWall = it => (it.t === 'ac' && (ACT[it.ak] || ACT.wall).mount === 'wall') || ((it.t === 'ret' || it.t === 'exh') && (it.pos === 'low' || it.pos === 'high')) || (it.t === 'sup' && TYPES[kindOf(it)].mount === 'wall');
const exRoom = () => ({W: 8, L: 6, H: 3, th: {ts: 16, tset: 25, people: 6, light: 12, env: 4000, met: 1.1, clo: 0.5, rh: 50}, items: [
  {id: 's1', t: 'sup', kind: 'hepa', size: '1200x600', x: 2, z: 1.6, w: 1.2, d: 0.6, cfm: 450, term: '', ts: ''},
  {id: 's2', t: 'sup', kind: 'hepa', size: '1200x600', x: 6.8, z: 2.2, w: 1.2, d: 0.6, cfm: 450, term: '', ts: ''},
  {id: 's3', t: 'sup', kind: 'sq', size: '600x600', x: 2, z: 4.4, w: 0.6, d: 0.6, cfm: 450, blow: 'xXzZ', term: '', ts: ''},
  {id: 's4', t: 'sup', kind: 'grille', size: '600x200', x: 8, z: 4.4, w: 0.6, hg: 0.2, my: 2.6, cfm: 300, term: '', ts: ''},
  {id: 'r1', t: 'ret', size: '1200x300', x: 0, z: 3, w: 1.2, d: 0.3, hg: 0.3, pos: 'low', cfm: 0},
  {id: 'r2', t: 'ret', size: '600x600', x: 5, z: 3, w: 0.6, d: 0.6, hg: 0.3, pos: 'ceil', cfm: 0},
  {id: 'o1', t: 'obs', x: 4, z: 3, w: 1.6, d: 0.8, h: 0.9, q: 2500},
  {id: 'f1', t: 'furn', fk: 'desk', x: 1.4, z: 2.9, w: 1.4, d: 0.7, h: 0.75, q: 120},
  {id: 'f2', t: 'furn', fk: 'desk', x: 3.0, z: 4.9, w: 1.4, d: 0.7, h: 0.75, q: 120},
  {id: 'f3', t: 'furn', fk: 'meet', x: 6.75, z: 4.2, w: 1.1, d: 2.0, h: 0.75, q: 0},
  {id: 'f4', t: 'furn', fk: 'plant', x: 5.0, z: 5.5, w: 0.5, d: 0.5, h: 1.2, q: 0},
  {id: 'w1', t: 'wall', x1: 5.5, z1: 0, x2: 5.5, z2: 6, th: 0.12, h: 0},
  {id: 'd1', t: 'door', ax: 'z', x: 5.5, z: 4.6, w: 0.9, h: 2.1},
  {id: 'e1', t: 'exh', size: '300x300', x: 7.2, z: 0.6, w: 0.3, d: 0.3, hg: 0.3, pos: 'ceil', cfm: 200}
]});
const room = () => { const s = AF.S; if (!s.room || !Array.isArray(s.room.items)) s.room = exRoom(); if (!s.room.th) s.room.th = {ts: 14, tset: 25, people: 0, light: 10, env: 0}; for (const [k, v] of [['met', 1.1], ['clo', 0.5], ['rh', 50]]) if (s.room.th[k] == null || s.room.th[k] === 0) s.room.th[k] = v; return s.room; };
let hist = [], fut = [], lastSnap = null;
const snapNow = () => JSON.stringify(room());
let fixMark = new Set();
const undoUI = () => { const u = document.getElementById('rUndo'), r = document.getElementById('rRedo'); if (u) u.disabled = !hist.length; if (r) r.disabled = !fut.length; };
// สร้าง "ผังระบบท่อ" ด้านบนจากผังห้อง: เครื่องส่งลม → ท่อจ่าย (ตามลำดับที่ต่อกัน) → หน้ากากจ่าย
// ใช้เมื่อห้องมีเครื่องส่งลมที่ต่อท่อแล้ว และผู้ใช้ไม่ได้แก้ผังด้านบนเอง (S.treeSrc !== 'manual')
function syncTree(force) {
  const S = AF.S, r = S.room; if (!r || (!force && S.treeSrc === 'manual')) return false;
  const fans = r.items.filter(i => i.t === 'fan' && (FANT[i.fk] || FANT.fcu).side !== 'ea'); if (!fans.length) return false;
  orientFromFans(r);
  const items = [], used = new Set(); let nd = 0, nt = 0, P0 = 0, Qm = 0, Qs = 0;
  const add = (n, parent) => { const d = n.v.d; if (used.has(d)) return; used.add(d); const id = 'rd' + (++nd), rd = d.shape === 'round', c = ductCalc(d);
    items.push({id, kind: 'duct', name: `${(DK[d.dk] || DK.oth).s} ${rd ? 'Ø' + (+d.dd || 300) : (+d.dw || 300) + '×' + (+d.dh || 250)}`, parent, shape: rd ? 'round' : 'rect', w: +d.dw || 300, h: +d.dh || 250, d: +d.dd || 300, L: +Math.max(0.5, n.L).toFixed(1), K: +(c.bends * bendC(d)).toFixed(2)});
    for (const e of n.ev) { if (e.kid) add(e.kid, id); else if (e.term) { ++nt; items.push({id: 'rt' + nt, sid: e.term.id, kind: 'term', name: e.term.name || 'H' + nt, parent: id, q: Math.round(e.term.term ? supCfm(e.term) : +e.term.cfm || 0) || 300, dp: 25 + hepaDp(r, e.term), open: +e.term.dmp > 0 ? +e.term.dmp : 100, ...(+e.term.meas > 0 ? {meas: +e.term.meas} : {})}); } } };
  for (const f of fans) { const res = fanNet(f, r); if (!res || res.err || !res.trees) continue; for (const n of res.trees.sup) add(n, 'fan'); const C = fanCurve(f), Rint = (Math.max(0, +f.dp || 0) + filtExtra(f)) / Math.max(1e-6, ((+f.qr || 1000) * CFM) ** 2); P0 = Math.max(P0, C.P0); Qm += Math.sqrt(C.P0 / Math.max(C.P0 / C.Qmax ** 2 * 0.25, C.P0 / C.Qmax ** 2 + Rint)) / CFM;   /* แรงดันเพิ่ม (ไส้กรองตัน) ลดลมสูงสุด */ Qs += (+f.qr || 0) * fanEff(f) * (SPD[f.spd] || SPD.hi)[0]; }
  // ตัดท่อที่ไม่มีหน้ากากต่ออยู่ปลายทาง (ท่อตัน/ท่อสำรอง) ออกจากผังท่อ ไม่ให้ดูเหมือนต่อไม่ถึง
  for (let ch = true; ch;) { ch = false; for (let n = items.length - 1; n >= 0; n--) { const it = items[n]; if (it.kind === 'duct' && !items.some(o => o.parent === it.id)) { items.splice(n, 1); ch = true; } } }
  if (!items.some(i => i.kind === 'term')) return false;
  // ถ้าหน้ากากจ่ายในห้องยังต่อท่อไม่ครบ: ใช้ลมรวมคงที่ = ผลรวมลมตามแบบของหน้ากากที่ต่อแล้ว (ไม่ให้ลมทั้งเครื่องไปลงหน้ากากไม่กี่ตัว)
  const tq = items.filter(i => i.kind === 'term'), nSup = r.items.filter(i => i.t === 'sup' && !TYPES[kindOf(i)].ffu).length, full = tq.length >= nSup;
  S.items = items; // ลมรวมของเครื่องตามที่ตั้ง (ลมพิกัด × % ประสิทธิภาพ × ความเร็ว) ถ้าต่อท่อไม่ครบ ใช้เฉพาะส่วนของหน้ากากที่ต่อแล้ว (ตามสัดส่วนลมตามแบบ)
  const qTerm = tq.reduce((a, t) => a + t.q, 0), qAllDes = r.items.filter(i => i.t === 'sup' && !TYPES[kindOf(i)].ffu).reduce((a, i) => a + supCfm(i), 0) || qTerm;
  S.fan = full ? {mode: 'curve', p0: Math.round(P0), qmax: Math.round(Qm), qset: Math.round(Qs)} : {mode: 'fixed', p0: Math.round(P0), qmax: Math.round(Qm), qset: Math.round(Qs > 0 ? Qs * Math.min(1, qTerm / qAllDes) : qTerm)};
  S.treeNote = full ? '' : `ต่อท่อถึงหน้ากากแล้ว ${tq.length} จาก ${nSup} ตัว จึงใช้ลมรวมคงที่ = ลมของเครื่องตามที่ตั้ง (ลมพิกัด × % ประสิทธิภาพ) เฉพาะส่วนของหน้ากากที่ต่อแล้ว`; S.treeSrc = 'room';
  if (AF.refreshTree) AF.refreshTree(); return true;
}
const save = () => { let nAuto = 0; try { nAuto = autoEdit(room()); } catch (e) { console.warn(e); } try { syncTree(); } catch (e) {} const cur = snapNow(); if (lastSnap !== null && cur !== lastSnap) { hist.push(lastSnap); if (hist.length > 80) hist.shift(); fut = []; } lastSnap = cur; AF.changed(); undoUI(); if (nAuto) draw(); };
function restoreRoom(js) { fixMark.clear(); AF.S.room = JSON.parse(js); autoSig = {r: AF.S.room, m: autoState(AF.S.room)}; sel = null; try { if (AF.S.treeSrc !== 'manual') syncTree(); } catch (e) {} lastSnap = snapNow(); syncRoom(); props(); AF.changed(); draw(); undoUI(); }

// ---------- ผัง 2D ----------
const cv = $('plan'), ctx = cv.getContext('2d');
let lastCol = {w: 0.6, d: 0.6, round: 0}, lastVtx = null, lastFurn = 'desk', view = {s: 50, ox: 12, oy: 12}, tool = 'sel', sel = null, pend = [], drag = null, pdfImg = null, scalePts = null, ghost = null;
const HINT = { col: 'แตะบนผังเพื่อวางเสา (สูงจากพื้นถึงฝ้า ลมไหลอ้อม) แตะต่อเพื่อวางหลายต้น · เปลี่ยนขนาด/กลม-เหลี่ยมได้ที่คุณสมบัติ',
  sel: 'แตะเพื่อเลือก · ลากเพื่อย้าย · ลากจุดสี่เหลี่ยมเพื่อปรับขนาด · ลากขอบห้องเพื่อขยาย/หดห้อง · ลากที่ว่างเพื่อเลื่อนผัง',
  sup: 'แตะบนผังตรงตำแหน่งหัวจ่าย',
  ac: 'แตะบนผังตรงตำแหน่งแอร์ (แอร์ติดผนัง/แขวนใต้ฝ้าจะชิดผนังที่ใกล้ที่สุด)',
  ret: 'แตะตำแหน่งช่องลมกลับ ใกล้ผนังจะติดผนังระดับต่ำ กลางห้องจะติดฝ้า',
  exh: 'แตะตำแหน่งช่องลมดูดทิ้ง (exhaust) ใกล้ผนังจะติดผนังระดับสูง กลางห้องจะติดฝ้า',
  obs: 'แตะมุมแรก แล้วแตะมุมตรงข้ามของสิ่งกีดขวาง (โต๊ะ ตู้ เครื่องจักร)',
  furn: 'แตะบนผังเพื่อวางเฟอร์นิเจอร์ แล้วเลือกชนิดและหมุนได้ที่ช่องด้านล่าง',
  wall: 'ลากนิ้วบนผังเพื่อสร้างผนัง (ตั้งฉากแนว X/Z ให้เอง) สร้างต่อได้เรื่อยๆ กด "เลือก / ลาก" เมื่อเสร็จ',
  door: 'แตะบนผนังภายในเพื่อใส่ประตูหรือช่องเปิด',
  room: 'แตะมุมห้องมุมแรก แล้วแตะมุมตรงข้าม (ห้องสี่เหลี่ยม)',
  scale: 'แตะจุดหัว-ท้ายของเส้นบอกระยะที่รู้ความยาวในแบบ แล้วใส่ระยะจริง',
  teach: 'แตะที่สัญลักษณ์หัวจ่าย/หน้ากาก 1 ตัวในแบบ แล้วบอกว่าเป็นอะไร ระบบจะหาตัวที่เหมือนกันทั้งแบบ',
  void: 'แตะมุมแรก แล้วแตะมุมตรงข้ามของพื้นที่ที่ไม่ใช่ห้อง (ทำห้องรูปตัว L/U) ลมจะไม่ไหลผ่านส่วนนี้',
  zone: 'แตะมุมแรก แล้วแตะมุมตรงข้ามของโซนที่ต้องการจำลองละเอียด (ห้องใหญ่)',
  fan: 'แตะตำแหน่งวางเครื่องส่งลม (AHU/FCU/พัดลม) แล้ววาดท่อ: แตะบนตัวเครื่องเป็นจุดแรก (ท่อจ่าย) หรือจุดสุดท้าย (ท่อลมกลับ/ดูด)',
  duct: 'แตะทีละจุดตามแนวท่อ (ตามทิศลมไหล) จุดที่แตะใกล้หน้ากากจะต่อเข้ากับหน้ากาก แตะจุดสุดท้ายซ้ำหรือกด "จบเส้น" เพื่อจบ',
  pdf: 'ลากเพื่อเลื่อนแบบ PDF ให้ตรงกับกรอบห้อง ใช้ปุ่ม ย่อ/ขยาย ปรับขนาดแบบ'
};
const toWorld = e => { const b = cv.getBoundingClientRect(); return {x: (e.clientX - b.left - view.ox) / view.s, z: (e.clientY - b.top - view.oy) / view.s}; };
const sx = x => x * view.s + view.ox, sz = z => z * view.s + view.oy;
const snap = v => Math.round(v * 20) / 20;
const COL = {fan: '#334155', void: '#2b3036', ac: '#0b8f8a', sup: '#1f5fbf', ret: '#d81f14', exh: '#8a3ffc', obs: '#7a848c', door: '#d98a00', furn: '#9a6b3f'};

function snapWall(it) { const r = room(), wi = wallInfo(it, r); if (wi.key[0] === 'x') it.x = wi.pos; else it.z = wi.pos; if (wi.iw) it.iw = wi.iw; else delete it.iw; }
// ผนังที่อุปกรณ์ติดอยู่ (ผนังรอบห้อง หรือผนังภายใน) → key ทิศ (x0 = ผนังอยู่ด้าน −X ของอุปกรณ์), ระนาบผิวผนัง และข้อมูลผนังภายใน
function wallInfo(it, r) {
  const c = [[Math.abs(it.x), 'x0', 0], [Math.abs(r.W - it.x), 'x1', r.W], [Math.abs(it.z), 'z0', 0], [Math.abs(r.L - it.z), 'z1', r.L]];
  c.sort((a, b) => a[0] - b[0]); let best = {d: c[0][0], key: c[0][1], pos: c[0][2], iw: null};
  for (const w of r.items) { if (w.t !== 'wall' || (+w.h > 0 && +w.h < r.H - 0.05)) continue; const hor = wallHor(w), th = Math.max(+w.th || 0.12, 0.06) / 2;
    const lo = hor ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2), hi = hor ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2), al = hor ? it.x : it.z; if (al < lo - 0.05 || al > hi + 0.05) continue;
    const cc = hor ? w.z1 : w.x1, v = hor ? it.z : it.x, dd = Math.max(0, Math.abs(v - cc) - th) * 0.999;
    if (dd < best.d) { const side = v < cc ? -1 : 1; best = {d: dd, key: hor ? (side < 0 ? 'z1' : 'z0') : (side < 0 ? 'x1' : 'x0'), pos: cc + side * th, iw: {ax: hor ? 'x' : 'z', c: cc, side}}; } }
  return best;
}
function nearestWall(it, r) { return wallInfo(it, r).key; }
const wallHor = w => Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1);
function moveItem(it, dx, dz, withDoors) { if (it.t === 'duct') { it.pts = it.pts.map(([x, z]) => [x + dx, z + dz]); return; } if (it.t === 'wall') { if (withDoors) room().items.filter(d => d.t === 'door' && segDist(d, it).d < 0.15).forEach(d => { d.x += dx; d.z += dz; }); it.x1 += dx; it.x2 += dx; it.z1 += dz; it.z2 += dz; } else { it.x += dx; it.z += dz; } }
// สี่เหลี่ยมบนผังของแต่ละรายการ [x0,z0,x1,z1]
function rectOf(it, r) {
  if (it.t === 'duct') { const xs = it.pts.map(p => p[0]), zs = it.pts.map(p => p[1]), h = (it.shape === 'round' ? +it.dd || 300 : +it.dw || 300) / 2000; return [Math.min(...xs) - h, Math.min(...zs) - h, Math.max(...xs) + h, Math.max(...zs) + h]; }
  if (it.t === 'wall') { const t = Math.max(+it.th || 0.12, 0.06) / 2;
    return wallHor(it) ? [Math.min(it.x1, it.x2), it.z1 - t, Math.max(it.x1, it.x2), it.z1 + t] : [it.x1 - t, Math.min(it.z1, it.z2), it.x1 + t, Math.max(it.z1, it.z2)]; }
  if (it.t === 'door') return it.ax === 'z' ? [it.x - 0.12, it.z - it.w / 2, it.x + 0.12, it.z + it.w / 2] : [it.x - it.w / 2, it.z - 0.12, it.x + it.w / 2, it.z + 0.12];
  if (onWall(it)) {
    const wi = wallInfo(it, r), wl = wi.key, p = wi.pos, t = 0.18, hw = it.w / 2;
    if (wl === 'x0') return [p, it.z - hw, p + t, it.z + hw];
    if (wl === 'x1') return [p - t, it.z - hw, p, it.z + hw];
    if (wl === 'z0') return [it.x - hw, p, it.x + hw, p + t];
    return [it.x - hw, p - t, it.x + hw, p];
  }
  return [it.x - it.w / 2, it.z - it.d / 2, it.x + it.w / 2, it.z + it.d / 2];
}
// จุดจับสำหรับปรับขนาด
function handles(it) {
  const r = room();
  if (it.t === 'wall') return [{k: 'e1', x: it.x1, z: it.z1}, {k: 'e2', x: it.x2, z: it.z2}];
  if (it.t === 'ac') return [];
  if (it.t === 'duct') { const H = it.pts.map((p, n) => ({k: 'p' + n, x: p[0], z: p[1]}));
    for (let n = 1; n < it.pts.length; n++) { const a = it.pts[n - 1], b = it.pts[n]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) * view.s >= 40) H.push({k: 'm' + n, x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2}); }
    return H; }
  const [x0, z0, x1, z1] = rectOf(it, r);
  const alongZ = it.t === 'door' ? it.ax === 'z' : onWall(it) ? ['x0', 'x1'].includes(nearestWall(it, r)) : null;
  if (it.t === 'door' || onWall(it)) return alongZ ? [{k: 'a0', x: (x0 + x1) / 2, z: z0}, {k: 'a1', x: (x0 + x1) / 2, z: z1}] : [{k: 'a0', x: x0, z: (z0 + z1) / 2}, {k: 'a1', x: x1, z: (z0 + z1) / 2}];
  if (it.t === 'sup' && TYPES[kindOf(it)].slot) return it.ax === 'z' ? [{k: 'a0', x: it.x, z: z0}, {k: 'a1', x: it.x, z: z1}] : [{k: 'a0', x: x0, z: it.z}, {k: 'a1', x: x1, z: it.z}];
  return [{k: 'nw', x: x0, z: z0}, {k: 'ne', x: x1, z: z0}, {k: 'sw', x: x0, z: z1}, {k: 'se', x: x1, z: z1}];
}

function fit() {
  const r = room(), w = cv.clientWidth, h = cv.clientHeight;
  let x0 = -0.3, z0 = -0.3, x1 = r.W + 0.3, z1 = r.L + 0.3;
  if (cad && r.pdf && r.pdf.cad) { const p = r.pdf, F = p.roomSet ? null : (cad.focus || cad.main); if (F) { x0 = Math.min(x0, (F.x0 - p.ox) / p.sc); z0 = Math.min(z0, (F.y0 - p.oy) / p.sc); x1 = Math.max(x1, (F.x1 - p.ox) / p.sc); z1 = Math.max(z1, (F.y1 - p.oy) / p.sc); } else { x0 -= 3; z0 -= 3; x1 += 3; z1 += 3; } }
  else if (pdfImg && r.pdf) { const p = r.pdf; x0 = Math.min(x0, -p.ox / p.sc); z0 = Math.min(z0, -p.oy / p.sc); x1 = Math.max(x1, (pdfImg.width - p.ox) / p.sc); z1 = Math.max(z1, (pdfImg.height - p.oy) / p.sc); }
  if (w < 40 || h < 40) return;
  const s = Math.min((w - 24) / (x1 - x0), (h - 24) / (z1 - z0));
  view = {s, ox: (w - (x1 - x0) * s) / 2 - x0 * s, oy: (h - (z1 - z0) * s) / 2 - z0 * s};
  draw();
}
function sizeCanvas() {
  const fs = document.querySelector('.cad.cadfs'), w = cv.clientWidth;
  // เต็มจอ: ให้ผังสูงเต็มพื้นที่ที่เหลือ (หักแถบเครื่องมือและบรรทัดคำแนะนำ)
  const h = fs ? Math.max(300, Math.round(fs.clientHeight - (cv.getBoundingClientRect().top - fs.getBoundingClientRect().top) - 56)) : Math.round(Math.min(560, Math.max(300, w * 0.72))), dpr = Math.min(2, devicePixelRatio || 1);
  cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const probe = document.createElement('i'); probe.hidden = true; document.body.appendChild(probe);
const css = n => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color || '#000'; };

function draw() {
  const r = room(), w = cv.clientWidth, h = cv.clientHeight; if (!w || !h || !(view.s > 0)) return;
  const ink = css('--ink'), mut = css('--mut');
  ctx.clearRect(0, 0, w, h);
  if (pdfImg && r.pdf) { ctx.globalAlpha = 0.55; ctx.drawImage(pdfImg, sx(-r.pdf.ox / r.pdf.sc), sz(-r.pdf.oy / r.pdf.sc), pdfImg.width / r.pdf.sc * view.s, pdfImg.height / r.pdf.sc * view.s); ctx.globalAlpha = 1; }
  if (cad && r.pdf && r.pdf.cad) drawCad(r.pdf);
  ctx.fillStyle = css('--pn'); ctx.globalAlpha = pdfImg || isCad() ? 0.3 : 0.9; ctx.fillRect(sx(0), sz(0), r.W * view.s, r.L * view.s); ctx.globalAlpha = 1;
  ctx.strokeStyle = mut; ctx.globalAlpha = 0.18; ctx.lineWidth = 1; ctx.beginPath();
  const gs = view.s >= 8 ? 1 : view.s >= 1.5 ? 5 : 10;   // ซูมออก: เส้นตารางทุก 5/10 ม.
  for (let x = gs; x < r.W; x += gs) { ctx.moveTo(sx(x), sz(0)); ctx.lineTo(sx(x), sz(r.L)); }
  for (let z = gs; z < r.L; z += gs) { ctx.moveTo(sx(0), sz(z)); ctx.lineTo(sx(r.W), sz(z)); }
  ctx.stroke(); ctx.globalAlpha = 1;
  // ผนังรอบห้อง (ลากขอบได้)
  ctx.strokeStyle = ink; ctx.globalAlpha = 0.85; ctx.lineWidth = 6; ctx.strokeRect(sx(0) - 3, sz(0) - 3, r.W * view.s + 6, r.L * view.s + 6); ctx.globalAlpha = 1;
  ctx.font = '12px Inter, sans-serif'; ctx.fillStyle = mut;
  { const a = achInfo(r), v = a.sim ?? a.meas ?? a.spec; ctx.fillText(`${f1(r.W)} × ${f1(r.L)} m · สูง ${f1(r.H)} m${v != null ? ` · ${f1(v, 1)} ACH${a.sim != null ? ' (จำลอง)' : a.meas != null ? ' (วัดจริง)' : ' (สเปค)'}${a.tgt ? ` / ${reqOf(r).achBy ? 'อ้างอิง' : 'เป้า'} ${a.tgt}` : ''}` : ''}`, sx(0), sz(0) - 10); }
  const order = [...r.items].sort((a, b) => ({obs: 0, furn: 0, wall: 1, door: 2}[a.t] ?? 3) - ({obs: 0, furn: 0, wall: 1, door: 2}[b.t] ?? 3));
  for (const it of order) {
    if (it.t === 'duct') continue;
    const [x0, z0, x1, z1] = rectOf(it, r), X = sx(x0), Z = sz(z0), Wd = (x1 - x0) * view.s, Dp = (z1 - z0) * view.s;
    if (it.t === 'wall') {
      ctx.fillStyle = ink; ctx.globalAlpha = +it.h > 0 && +it.h < r.H ? 0.45 : 0.85; ctx.fillRect(X, Z, Math.max(Wd, 3), Math.max(Dp, 3)); ctx.globalAlpha = 1;
      if (it === sel) { ctx.strokeStyle = '#1f5fbf'; ctx.lineWidth = 2; ctx.strokeRect(X - 2, Z - 2, Wd + 4, Dp + 4); }
      const L = Math.hypot(it.x2 - it.x1, it.z2 - it.z1); ctx.fillStyle = mut; ctx.font = '11px Inter, sans-serif';
      if (view.s * L > 50) ctx.fillText(f1(L, 2) + ' m', wallHor(it) ? X + Wd / 2 - 14 : X + Wd + 4, wallHor(it) ? Z - 4 : Z + Dp / 2);
      continue;
    }
    if (it.t === 'door') {
      ctx.fillStyle = css('--pn'); ctx.fillRect(X, Z, Wd, Dp);
      ctx.strokeStyle = COL.door; ctx.lineWidth = it === sel ? 3 : 2; ctx.beginPath();
      const L = it.w * view.s;
      if (it.ax === 'z') { ctx.moveTo(sx(it.x), sz(it.z - it.w / 2)); ctx.lineTo(sx(it.x) + L, sz(it.z - it.w / 2)); ctx.arc(sx(it.x), sz(it.z - it.w / 2), L, 0, Math.PI / 2); }
      else { ctx.moveTo(sx(it.x - it.w / 2), sz(it.z)); ctx.lineTo(sx(it.x - it.w / 2), sz(it.z) + L); ctx.arc(sx(it.x - it.w / 2), sz(it.z), L, Math.PI / 2, 0, true); }
      ctx.stroke();
      if (it.closed) { ctx.lineWidth = 4; ctx.beginPath(); if (it.ax === 'z') { ctx.moveTo(sx(it.x), sz(it.z - it.w / 2)); ctx.lineTo(sx(it.x), sz(it.z + it.w / 2)); } else { ctx.moveTo(sx(it.x - it.w / 2), sz(it.z)); ctx.lineTo(sx(it.x + it.w / 2), sz(it.z)); } ctx.stroke(); }
      continue;
    }
    if (it.t === 'fan') { ctx.fillStyle = 'rgba(51,65,85,.18)'; ctx.fillRect(X, Z, Wd, Dp); ctx.strokeStyle = COL.fan; ctx.lineWidth = it === sel ? 3 : 2; ctx.strokeRect(X, Z, Wd, Dp);
      const rr = Math.min(Wd, Dp) * 0.32; ctx.beginPath(); ctx.arc(X + Wd / 2, Z + Dp / 2, rr, 0, 7); ctx.stroke(); for (let q = 0; q < 3; q++) { const a = q * 2.094; ctx.beginPath(); ctx.moveTo(X + Wd / 2, Z + Dp / 2); ctx.quadraticCurveTo(X + Wd / 2 + Math.cos(a + 0.6) * rr, Z + Dp / 2 + Math.sin(a + 0.6) * rr, X + Wd / 2 + Math.cos(a) * rr, Z + Dp / 2 + Math.sin(a) * rr); ctx.stroke(); }
      let lab = `${(FANT[it.fk] || FANT.fcu).n.split(' ')[0]}${it.name ? ' ' + it.name : ''}`; try { const res = fanNet(it, r); if (res && !res.err) lab += ` · ${Math.round(res.Q / CFM).toLocaleString('en-US')} CFM @ ${Math.round(res.P)} Pa`; } catch (e) {}
      ctx.fillStyle = COL.fan; ctx.font = '600 11px Inter, sans-serif'; ctx.fillText(lab, X, Z + Dp + 13); continue; }
    if (it.t === 'void') { ctx.fillStyle = 'rgba(43,48,54,.55)'; ctx.fillRect(X, Z, Wd, Dp); ctx.save(); ctx.beginPath(); ctx.rect(X, Z, Wd, Dp); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
      for (let q = -Dp; q < Wd; q += 10) { ctx.beginPath(); ctx.moveTo(X + q, Z + Dp); ctx.lineTo(X + q + Dp, Z); ctx.stroke(); } ctx.restore(); ctx.strokeStyle = COL.void; ctx.lineWidth = it === sel ? 3 : 1.5; ctx.strokeRect(X, Z, Wd, Dp);
      ctx.fillStyle = '#fff'; ctx.font = '600 11px Inter, sans-serif'; if (Wd > 50) ctx.fillText('นอกห้อง', X + 4, Z + 14); continue; }
    if (it.t === 'dust') { if (!dustOn || isoTgt(r) == null) continue; const di = dustInfo(it, r), rr = Math.max(9, Math.min(22, 9 + (di.k ? Math.log10(Math.max(1, di.k)) * 8 : 0))), cx = X + Wd / 2, cz = Z + Dp / 2;
      ctx.beginPath(); ctx.arc(cx, cz, rr, 0, 7); ctx.fillStyle = dustCol(di.k); ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1; ctx.lineWidth = it === sel ? 3 : 2; ctx.strokeStyle = it === sel ? '#f59e0b' : '#fff'; if (it.est) ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.font = '700 11px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(it.pos, cx, cz + 0.5);
      if (di.v != null && (view.s > 12 || it === sel)) { const t = `${fmtN(di.v)}${di.k ? ' · ' + (di.k >= 10 ? Math.round(di.k) : f1(di.k, 1)) + '×' : ''}`; ctx.font = '600 11px Inter, sans-serif'; const tw = ctx.measureText(t).width + 8;
        ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(cx - tw / 2, cz + rr + 2, tw, 15); ctx.fillStyle = '#5a0010'; ctx.fillText(t, cx, cz + rr + 10); }
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; continue; }
    if (it.t === 'col') { ctx.fillStyle = '#5b636e'; ctx.strokeStyle = it === sel ? '#f59e0b' : '#2b3036'; ctx.lineWidth = it === sel ? 3 : 1.5; ctx.beginPath(); if (it.round) ctx.ellipse(X + Wd / 2, Z + Dp / 2, Wd / 2, Dp / 2, 0, 0, 7); else ctx.rect(X, Z, Wd, Dp); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X, Z); ctx.lineTo(X + Wd, Z + Dp); ctx.moveTo(X + Wd, Z); ctx.lineTo(X, Z + Dp); ctx.stroke(); ctx.restore();
      if (it === sel || view.s * it.w > 20) { ctx.fillStyle = css('--mut'); ctx.font = '600 11px Inter, sans-serif'; ctx.fillText(`เสา ${it.round ? 'Ø' + Math.round(it.w * 1000) : Math.round(it.w * 1000) + '×' + Math.round(it.d * 1000)}`, X, Z + Dp + 12); } continue; }
    const col = COL[it.t];
    ctx.fillStyle = col; ctx.globalAlpha = it.t === 'obs' || it.t === 'furn' ? 0.25 : 0.35; ctx.fillRect(X, Z, Wd, Dp); ctx.globalAlpha = 1;
    ctx.strokeStyle = col; ctx.lineWidth = it === sel ? 3 : 1.5; ctx.strokeRect(X, Z, Wd, Dp);
    if (it.t === 'sup' && !TYPES[kindOf(it)].down && TYPES[kindOf(it)].mount === 'ceil') { ctx.beginPath(); ctx.moveTo(X, Z); ctx.lineTo(X + Wd, Z + Dp); ctx.moveTo(X + Wd, Z); ctx.lineTo(X, Z + Dp); ctx.stroke(); }
    ctx.fillStyle = col; ctx.font = '600 11px Inter, sans-serif';
    if (it.t === 'ac' && it.ak === 'cas') { const q = it.w * 0.45 * view.s; ctx.strokeRect(X + Wd / 2 - q / 2, Z + Dp / 2 - q / 2, q, q); }
    const lab = it.t === 'ac' ? `แอร์ ${f1((+it.btu || 0) / 1000, 0)}k · ${acCfm(it)}` : it.t === 'furn' ? (FURN[it.fk] || FURN.desk).s : it.t === 'sup' ? `${it.name ? it.name + ' · ' : ''}${f1(supCfm(it), 0)}${+it.meas > 0 && Math.abs(+it.meas - supCfm(it)) > 1 ? ' (วัด ' + it.meas + ')' : ''}` : it.t === 'ret' ? 'RA' : it.t === 'exh' ? `EA ${f1(+it.cfm || 0, 0)}` : `h ${f1(it.h)}${+it.q > 0 ? ' · ' + f1(+it.q, 0) + 'W' : ''}`;
    if (it === sel || view.s * Math.max(it.w, it.d) > 24) ctx.fillText(lab, X + 2, Z + Dp + 12);
  }
  drawDucts(r);
  if (fixMark.size) { ctx.save(); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]);
    for (const it of r.items) if (fixMark.has(it.id)) { const q = rectOf(it, r); if (!q) continue; ctx.strokeRect(sx(q[0]) - 4, sz(q[1]) - 4, (q[2] - q[0]) * view.s + 8, (q[3] - q[1]) * view.s + 8); }
    ctx.restore(); }
  if (ghost) { ctx.strokeStyle = '#1f5fbf'; ctx.lineWidth = Math.max(4, 0.12 * view.s); ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(sx(ghost.x1), sz(ghost.z1)); ctx.lineTo(sx(ghost.x2), sz(ghost.z2)); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#1f5fbf'; ctx.font = '600 12px Inter, sans-serif'; ctx.fillText(f1(Math.hypot(ghost.x2 - ghost.x1, ghost.z2 - ghost.z1), 2) + ' m', sx(ghost.x2) + 8, sz(ghost.z2) - 8); }
  if (r.zone) { ctx.setLineDash([8, 5]); ctx.strokeStyle = r.zone.on ? '#0a8f3c' : '#9aa3ab'; ctx.lineWidth = 2.5; ctx.strokeRect(sx(r.zone.x0), sz(r.zone.z0), (r.zone.x1 - r.zone.x0) * view.s, (r.zone.z1 - r.zone.z0) * view.s); ctx.setLineDash([]);
    ctx.fillStyle = r.zone.on ? '#0a8f3c' : '#9aa3ab'; ctx.font = '600 12px Inter, sans-serif'; ctx.fillText('โซนจำลอง', sx(r.zone.x0) + 6, sz(r.zone.z0) + 16); }
  if (teach) { ctx.strokeStyle = '#d98a00'; ctx.lineWidth = 3; ctx.strokeRect(sx(teach.x0) - 3, sz(teach.z0) - 3, teach.w * view.s + 6, teach.d * view.s + 6); }
  if (detected) { ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
    for (const o of detected.items) { ctx.strokeStyle = COL[o.type]; ctx.strokeRect(sx(o.x - o.w / 2), sz(o.z - o.d / 2), o.w * view.s, o.d * view.s); if (o.cfm) { ctx.fillStyle = COL[o.type]; ctx.font = '600 10px Inter, sans-serif'; ctx.fillText(o.cfm, sx(o.x + o.w / 2) + 2, sz(o.z)); } }
    for (const d of detected.ducts || []) { const D2 = DK[d.dk] || DK.oth; ctx.strokeStyle = D2.c; ctx.globalAlpha = 0.8; ctx.lineWidth = Math.max(3, d.dw / 1000 * view.s); ctx.beginPath(); d.pts.forEach(([x, z], k) => k ? ctx.lineTo(sx(x), sz(z)) : ctx.moveTo(sx(x), sz(z))); ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 2; }
    ctx.strokeStyle = '#d98a00'; for (const w of detected.walls) { ctx.beginPath(); ctx.moveTo(sx(w.x1), sz(w.z1)); ctx.lineTo(sx(w.x2), sz(w.z2)); ctx.stroke(); }
    ctx.setLineDash([]); }
  if (sel && tool === 'sel') for (const hd of handles(sel)) { ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1f5fbf'; ctx.lineWidth = 2; ctx.fillRect(sx(hd.x) - 6, sz(hd.z) - 6, 12, 12); ctx.strokeRect(sx(hd.x) - 6, sz(hd.z) - 6, 12, 12); }
  for (const p of pend) { ctx.fillStyle = '#d81f14'; ctx.beginPath(); ctx.arc(sx(p.x), sz(p.z), 5, 0, 7); ctx.fill(); }
  if (scalePts) { ctx.strokeStyle = '#d81f14'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx(scalePts[0].x), sz(scalePts[0].z)); ctx.lineTo(sx(scalePts[1].x), sz(scalePts[1].z)); ctx.stroke(); }
}

function segDist(p, w) { const ax = w.x1, az = w.z1, bx = w.x2, bz = w.z2, L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-9, t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / L2)); return {d: Math.hypot(p.x - ax - t * (bx - ax), p.z - az - t * (bz - az)), x: ax + t * (bx - ax), z: az + t * (bz - az)}; }
function hit(p) {
  const r = room(), m = 10 / view.s;
  const inR = it => { const [x0, z0, x1, z1] = rectOf(it, r); return p.x >= x0 - m && p.x <= x1 + m && p.z >= z0 - m && p.z <= z1 + m; };
  const pr = {door: 0, sup: 1, ret: 1, exh: 1, ac: 1, fan: 1.5, wall: 2, duct: 2.5, furn: 3, obs: 3, col: 2.8, void: 4, dust: -1};
  const onDuct = it => { const hw = Math.max(m, (it.shape === 'round' ? +it.dd || 300 : +it.dw || 300) / 2000); for (let n = 1; n < it.pts.length; n++) if (segDist(p, {x1: it.pts[n - 1][0], z1: it.pts[n - 1][1], x2: it.pts[n][0], z2: it.pts[n][1]}).d <= hw) return true; return false; };
  const cand = r.items.filter(it => it.t === 'dust' && (!dustOn || isoTgt(r) == null) ? false : it.t === 'wall' ? segDist(p, it).d <= Math.max(+it.th / 2 || 0.06, m) : it.t === 'duct' ? onDuct(it) : inR(it));
  cand.sort((a, b) => pr[a.t] - pr[b.t]); return cand[0] || null;
}
function hitEdge(p) {
  const r = room(), m = 12 / view.s, inZ = p.z > -m && p.z < r.L + m, inX = p.x > -m && p.x < r.W + m;
  if (inZ && Math.abs(p.x - r.W) < m) return 'R'; if (inX && Math.abs(p.z - r.L) < m) return 'B';
  if (inZ && Math.abs(p.x) < m) return 'L'; if (inX && Math.abs(p.z) < m) return 'T'; return null;
}
// ---------- ออกแบบขนาดท่อและหน้ากากจากเครื่องส่งลม ----------
const RSZ2 = RSIZES;
// ช่องลมกลับ/ดูดทิ้ง: ความเร็วผ่านพื้นที่ช่องลมจริงไม่เกิน 2.0 m/s (ลมกลับ) / 2.5 m/s (ดูดทิ้ง) เพื่อไม่ให้เสียงดัง
function retSize(t, cfm) { const vmax = t.t === 'exh' ? 2.5 : 2.0, fa = rFree(t) || 0.8; for (const z of RSZ2) { const [a, b] = z.split('x').map(v => +v / 1000); if (cfm * CFM / (a * b * fa) <= vmax) return z; } return RSZ2[RSZ2.length - 1]; }
// mode 'fromFan': แบ่ง CFM พิกัดของเครื่องเท่า ๆ กันให้หน้ากากที่ต่ออยู่ แล้วเลือกขนาดหน้ากากและท่อ
// mode 'fromTerms': ใช้ CFM หน้ากากที่มีอยู่ เลือกขนาดท่อ แล้วบอกว่าเครื่องต้องได้กี่ CFM ที่แรงดันเท่าไร
function fanDesign(f, mode) {
  const r = room(), res0 = fanNet(f, r), T = res0 && res0.trees; if (!T || !(T.sup.length || T.suc.length)) return {err: (res0 && res0.err) || 'ยังไม่มีท่อต่อกับเครื่อง'};
  const termsOf = n => { const o = []; const w = x => { for (const e of x.ev) { if (e.kid) w(e.kid); else o.push(e.term); } }; w(n); return o; };
  const supTs = T.sup.flatMap(termsOf), sucTs = T.suc.flatMap(termsOf), side = (FANT[f.fk] || FANT.fcu).side, Q = +f.qr || 1000, oaQ = T.suc.some(n => n.v.d.dk === 'oa') ? Math.max(0, +r.th.oa || 0) : 0;
  let nT = 0, nD = 0, linked = 0;
  if (mode === 'fromFan') {
    const sF = supTs.filter(t => !(t.t === 'sup' && t.term)); linked = supTs.length - sF.length; const lq = supTs.filter(t => t.t === 'sup' && t.term).reduce((a, t) => a + supCfm(t), 0);
    sF.forEach(t => { t.cfm = Math.max(20, Math.round((Q - lq) / Math.max(1, sF.length) / 5) * 5); });
    const qr = side === 'ea' ? Q : Math.max(0, Q - oaQ); sucTs.forEach(t => { t.cfm = Math.max(20, Math.round(qr / Math.max(1, sucTs.length) / 5) * 5); }); }
  for (const t of supTs) { if (t.t !== 'sup' || t.term) continue; const z = suggestSize(t); if (z && z !== t.size) { t.size = z; derive(t, 'size'); } nT++; }
  for (const t of sucTs) { const z = retSize(t, +t.cfm || 0); if (z !== t.size) { t.size = z; derive(t, 'size'); } nT++; }
  const dq = n => { let q = 0; for (const e of n.ev) q += e.kid ? dq(e.kid) : (e.term.t === 'sup' ? supCfm(e.term) : +e.term.cfm || 0); if (n.open) q += oaQ; n.dq = q; return q; };
  const sizeT = n => { const d = n.v.d; d.cfm = Math.round(n.dq / 5) * 5; const z = ductSize(d); if (z) { Object.assign(d, z); d.hEst = 0; } nD++; for (const e of n.ev) if (e.kid) sizeT(e.kid); };
  [...T.sup, ...T.suc].forEach(n => { dq(n); sizeT(n); });
  const qD = side === 'ea' ? sucTs.reduce((a, t) => a + (+t.cfm || 0), 0) : supTs.reduce((a, t) => a + (t.t === 'sup' ? supCfm(t) : 0), 0);
  const res = fanNet(f, r), Rt = res && !res.err ? res.P / (res.Q * res.Q) : 0, espReq = Rt * (qD * CFM) ** 2;
  return {nT, nD, linked, qD, espReq, res};
}
function fanUI() { const el = $('rFanRes'); if (!el || !sel || sel.t !== 'fan') return; const r = room(); let res; try { res = fanNet(sel, r); } catch (e) { res = {err: e.message}; }
  if (!res || res.err) { el.innerHTML = `<p class="note lo" style="font-size:14px">${esc(res ? res.err : 'คำนวณไม่ได้')}</p>`; return; }
  const q = res.Q / CFM, qr = +sel.qr || 1000, ok = q >= qr * 0.9, terms = [...res.term.entries()], over = [...res.duct.entries()].filter(([d, Q]) => ductCalc(d, Q / CFM).V > (DK[d.dk] || DK.oth).vmax);
  el.innerHTML = `<p style="font-size:16px;margin:8px 0 4px"><b>ส่งลมได้ ${Math.round(q).toLocaleString('en-US')} CFM</b> ที่แรงดันภายนอก ${Math.round(res.P)} Pa <span class="note">(${f1(q / qr * 100, 0)}% ของพิกัด)</span></p>
    <p class="note" style="font-size:13px;margin:0">แรงดันตก: ฝั่งจ่าย ${Math.round(res.pS)} Pa · ฝั่งดูดกลับ ${Math.round(res.pR)} Pa${+sel.dp ? ` · อุปกรณ์เพิ่ม ${Math.round(+sel.dp * (q / qr) ** 2)} Pa` : ''} · ต่อท่อจ่าย ${res.nS} เส้น / ท่อดูด ${res.nR} เส้น</p>
    <canvas id="rFanCv" width="600" height="300" style="width:100%;max-width:420px;height:auto;margin-top:6px;background:var(--soft);border-radius:8px"></canvas>
    ${!ok ? `<p class="note lo" style="font-size:14px">ลมได้น้อยกว่าพิกัดเกิน 10%: ท่อหรือหน้ากากต้านลมมากไป ลองขยายท่อ/หน้ากาก ลดข้องอ หรือเลือกเครื่องที่ ESP สูงขึ้น</p>` : ''}${q > qr * 1.15 ? '<p class="note" style="font-size:14px">ลมเกินพิกัดมาก: ระบบท่อต้านน้อย พัดลมจะวิ่งไปทางขวาของกราฟ อาจเสียงดัง/กินไฟ ลองลดความเร็วพัดลม</p>' : ''}
    ${over.length ? `<p class="note lo" style="font-size:14px">ท่อ ${over.length} เส้นลมเร็วเกินเกณฑ์ที่ลมจริงนี้ (เสียงดัง)</p>` : ''}
    ${terms.length ? `<details style="margin-top:6px"><summary>ลมที่ออกแต่ละหน้ากาก (${terms.length} จุด)</summary><ul style="font-size:14px;margin:4px 0">${terms.map(([t, Qt]) => `<li>${t.t === 'sup' ? 'หัวจ่าย' : t.t === 'ret' ? 'ลมกลับ' : 'ดูดทิ้ง'} ที่ X ${f1(t.x, 1)} Z ${f1(t.z, 1)}: <b>${Math.round(Qt / CFM)}</b> CFM <span class="note">(ตั้งไว้ ${Math.round(t.t === 'sup' ? supCfm(t) : +t.cfm || 0)})</span></li>`).join('')}</ul></details>` : ''}
    <div class="row" style="margin-top:6px"><button class="pri" id="rFanSize">ออกแบบขนาดท่อและหน้ากากจาก CFM เครื่อง</button><button id="rFanApply">ใช้ลมที่คำนวณได้กับหน้ากากและท่อ</button></div>`;
  const cv2 = $('rFanCv'), g = cv2.getContext('2d'), C = res.C, qm = Math.max(C.Qmax, res.Q * 1.3), pm = C.P0 * 1.1, X = v => 40 + v / qm * 545, Y = v => 270 - v / pm * 250, cs = getComputedStyle(document.body);
  g.clearRect(0, 0, 600, 300); g.font = '20px Inter, sans-serif'; g.fillStyle = cs.getPropertyValue('--mut') || '#666'; g.fillText('Pa', 4, 24); g.fillText('CFM', 540, 294);
  g.strokeStyle = '#1f5fbf'; g.lineWidth = 3; g.beginPath(); for (let k = 0; k <= 50; k++) { const Q = C.Qmax * k / 50; k ? g.lineTo(X(Q), Y(C.at(Q))) : g.moveTo(X(Q), Y(C.at(Q))); } g.stroke();
  const Rt = res.P / (res.Q * res.Q); g.strokeStyle = '#d81f14'; g.beginPath(); for (let k = 0; k <= 50; k++) { const Q = qm * k / 50, P = Rt * Q * Q; if (P > pm) break; k ? g.lineTo(X(Q), Y(P)) : g.moveTo(X(Q), Y(P)); } g.stroke();
  g.fillStyle = '#0a8f3c'; g.beginPath(); g.arc(X(res.Q), Y(res.P), 8, 0, 7); g.fill(); g.fillStyle = cs.getPropertyValue('--ink') || '#000'; g.fillText(`${Math.round(q)} CFM / ${Math.round(res.P)} Pa`, Math.min(X(res.Q) + 12, 400), Y(res.P) - 10);
  g.fillStyle = '#1f5fbf'; g.fillText('กราฟพัดลม', 60, 40); g.fillStyle = '#d81f14'; g.fillText('ความต้านทานระบบท่อ', 60, 64);
}
function drawDucts(r) {
  const list = r.items.filter(i => i.t === 'duct'); if (ductPts) list.push({t: 'duct', dk: lastDk, pts: ductPts, dw: 300, dh: 250, ghost: 1});
  for (const it of list) { const D = DK[it.dk] || DK.oth, pts = it.pts; if (pts.length < 1) continue;
    const far = view.s < 14 && it !== sel && !it.ghost, lw = Math.max(far ? 1.5 : 4, (it.shape === 'round' ? +it.dd || 300 : +it.dw || 300) / 1000 * view.s);
    ctx.save(); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.strokeStyle = D.c; ctx.globalAlpha = it.ghost ? 0.5 : 0.55; ctx.lineWidth = lw;
    if (it.dk === 'ra' || it.dk === 'ea') ctx.setLineDash([Math.max(8, lw), Math.max(4, lw / 2)]);
    const path = () => { ctx.beginPath(); pts.forEach(([x, z], n) => { if (!n) return ctx.moveTo(sx(x), sz(z)); if (n < pts.length - 1 && !it.ghost) { const rr = bendRad(it, n); if (rr > 0) return ctx.arcTo(sx(x), sz(z), sx(pts[n + 1][0]), sz(pts[n + 1][1]), rr * view.s); } ctx.lineTo(sx(x), sz(z)); }); };
    if (!it.ghost && (it.bend || 'rad') === 'rad') { ctx.lineJoin = 'round'; }
    path(); ctx.stroke(); ctx.setLineDash([]);
    ctx.globalAlpha = 1; ctx.lineWidth = it === sel ? 2.5 : far ? 0.6 : 1.2; path(); ctx.stroke();
    // จุดกึ่งกลางช่วงท่อ (เมื่อเลือกอยู่): ลากเพื่อเพิ่มจุดเลี้ยว/ข้องอ
    if (it === sel && tool === 'sel') for (let n = 1; n < pts.length; n++) { const mx = sx((pts[n - 1][0] + pts[n][0]) / 2), mz = sz((pts[n - 1][1] + pts[n][1]) / 2); if (Math.hypot(sx(pts[n][0]) - sx(pts[n - 1][0]), sz(pts[n][1]) - sz(pts[n - 1][1])) < 40) continue;
      ctx.beginPath(); ctx.arc(mx, mz, 7, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = D.c; ctx.lineWidth = 1.5; ctx.stroke(); ctx.beginPath(); ctx.moveTo(mx - 4, mz); ctx.lineTo(mx + 4, mz); ctx.moveTo(mx, mz - 4); ctx.lineTo(mx, mz + 4); ctx.stroke(); }
    // ลูกศรบอกทิศทางลม (ตามลำดับจุดที่วาด)
    ctx.fillStyle = D.c; if (!far) for (let n = 1; n < pts.length; n++) { const [ax, az] = pts[n - 1], [bx, bz] = pts[n], L = Math.hypot(bx - ax, bz - az) * view.s; if (L < 26) continue;
      const ux = (bx - ax) / (L / view.s), uz = (bz - az) / (L / view.s), cnt = Math.max(1, Math.floor(L / 90)), a = Math.max(6, Math.min(12, lw * 0.6));
      for (let q = 1; q <= cnt; q++) { const t = q / (cnt + 1), X = sx(ax + (bx - ax) * t), Z = sz(az + (bz - az) * t);
        ctx.beginPath(); ctx.moveTo(X + ux * a, Z + uz * a); ctx.lineTo(X - ux * a - uz * a * 0.8, Z - uz * a + ux * a * 0.8); ctx.lineTo(X - ux * a + uz * a * 0.8, Z - uz * a - ux * a * 0.8); ctx.closePath(); ctx.globalAlpha = 0.95; ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = D.c; ctx.lineWidth = 1.5; ctx.stroke(); } }
    // ซูมออกไกล: ไม่วาดจุดปลายท่อ (จะรกจนมองไม่เห็นแบบ) แสดงเฉพาะท่อที่เลือก
    if (!far) pts.forEach(([x, z], n) => { ctx.beginPath(); ctx.arc(sx(x), sz(z), n === 0 ? 5 : 3.5, 0, 7); ctx.fillStyle = n === 0 ? '#fff' : D.c; ctx.fill(); ctx.strokeStyle = D.c; ctx.lineWidth = 2; ctx.stroke(); });
    if (!it.ghost && pts.length > 1) { let bi = 1, bl = 0; for (let n = 1; n < pts.length; n++) { const l = Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]); if (l > bl) { bl = l; bi = n; } }
      if ((bl * view.s > 60 && !far) || it === sel) { const mx = sx((pts[bi][0] + pts[bi - 1][0]) / 2), mz = sz((pts[bi][1] + pts[bi - 1][1]) / 2), lab = ductLabel(it);
        ctx.font = '600 11px Inter, sans-serif'; const tw = ctx.measureText(lab).width, cw = cv.clientWidth, lx = Math.max(tw / 2 + 4, Math.min(cw - tw / 2 - 4, mx)); let ly = mz - lw / 2 - 6; if (ly - 12 < sz(0) + 6) ly = mz + lw / 2 + 15;
        ctx.globalAlpha = 0.92; ctx.fillStyle = css('--pn'); ctx.fillRect(lx - tw / 2 - 4, ly - 11, tw + 8, 15); ctx.globalAlpha = 1; ctx.fillStyle = D.c; ctx.fillText(lab, lx - tw / 2, ly); } }
    ctx.restore(); }
}
// จุดของท่อ: ดูดเข้าหาจุดกึ่งกลางหน้ากาก/แอร์ใกล้ ๆ และจัดให้ตรงแนวแกนถ้าเกือบตรง
function ductSnap(p, prev) { const r = room(); let q = {x: snap(p.x), z: snap(p.z)}, tm = null;
  for (const i of r.items) if (['sup', 'ret', 'exh', 'ac', 'fan'].includes(i.t) && (i.t === 'fan' ? Math.abs(i.x - p.x) < i.w / 2 + 0.1 && Math.abs(i.z - p.z) < i.d / 2 + 0.1 : Math.hypot(i.x - p.x, i.z - p.z) < Math.max(0.35, 18 / view.s))) { q = {x: i.x, z: i.z}; tm = i; break; }
  if (!tm) for (const d of r.items) { if (d.t !== 'duct') continue; const a = alongDuct([p.x, p.z], d); if (a.dd < (+d.dw || 300) / 2000 + Math.max(0.15, 10 / view.s)) {   // แตะบนท่อเดิม: เริ่ม/จบท่อแยกบนแนวท่อนั้นพอดี
      let acc = 0; for (let n = 1; n < d.pts.length; n++) { const A = d.pts[n - 1], B = d.pts[n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (a.s <= acc + L + 1e-6) { const t = (a.s - acc) / (L || 1); q = {x: +(A[0] + (B[0] - A[0]) * t).toFixed(3), z: +(A[1] + (B[1] - A[1]) * t).toFixed(3)}; break; } acc += L; }
      tm = null; q.onDuct = d; break; } }
  if (!tm && !q.onDuct && prev) { const dx = q.x - prev.x, dz = q.z - prev.z, ang = Math.abs(Math.atan2(dz, dx)) * 180 / Math.PI; if (ang < 12 || ang > 168) q.z = prev.z; else if (Math.abs(ang - 90) < 12) q.x = prev.x; }
  return Object.assign(q, {tm}); }
function ductTap(p) { const prev = ductPts && ductPts.length ? {x: ductPts.at(-1)[0], z: ductPts.at(-1)[1]} : null, q = ductSnap(p, prev);
  if (!ductPts) { ductPts = []; ductPts.term = []; ductPts.at0 = null; }
  if (prev && Math.hypot(q.x - prev.x, q.z - prev.z) < Math.max(0.15, 14 / view.s)) { ductDone(); return; }
  if (q.tm && prev && ductPts.length > 1) { const lp = ductPts.at(-1); if (Math.abs(q.x - lp[0]) < 0.3) lp[0] = q.x; else if (Math.abs(q.z - lp[1]) < 0.3) lp[1] = q.z; }   // ให้ท่อเลี้ยวเข้าหน้ากากเป็นมุมฉาก
  ductPts.push([q.x, q.z]); if (q.tm) ductPts.term.push(q.tm); if (ductPts.length === 1) ductPts.at0 = q.tm || null; ductPts.atN = q.tm || null; ductBar(); draw(); }
function ductBar() { const b = $('rDuctBar'); b.hidden = !ductPts; if (ductPts) $('rDuctN').textContent = `${ductPts.length} จุด`; }
function ductDone() { const r = room(), P = ductPts; ductPts = null; ductBar();
  if (P && P.length >= 2) { const tms = (P.term || []).filter(i => i.t !== 'fan'), fanE = [P.at0, P.atN].find(i => i && i.t === 'fan'), tt = tms[0] || tms.at(-1);
    let dk = tt ? ({sup: 'sa', ac: 'sa', ret: 'ra', exh: 'ea'}[tt.t] || lastDk) : fanE ? (FANT[fanE.fk] && FANT[fanE.fk].side === 'ea' ? 'ea' : P.at0 === fanE ? 'sa' : 'ra') : lastDk;
    const cfm = tms.reduce((a, i) => a + (i.t === 'sup' ? supCfm(i) : i.t === 'ac' ? 0 : +i.cfm || 0), 0);
    const it = {id: nid('du'), t: 'duct', dk, shape: 'rect', dw: 300, dh: 250, cfm: cfm || '', elev: +(r.H + 0.1).toFixed(2), name: '', pts: P.map(p => [p[0], p[1]])};
    // ลำดับจุด = ทิศลม: ลมจ่ายไหลจากเครื่อง/ท่อหลักไปหาหน้ากาก, ลมกลับ/ดูดทิ้งไหลจากหน้ากากไปหาเครื่อง
    const isT = i => i && i.t !== 'fan', supSide = dk === 'sa' || dk === 'oa' && !fanE;
    if (supSide ? (isT(P.at0) && !isT(P.atN)) || (P.atN && P.atN.t === 'fan') : (isT(P.atN) && !isT(P.at0)) || (P.at0 && P.at0.t === 'fan')) it.pts.reverse();
    if (dk === 'oa' && fanE && P.at0 === fanE) it.pts.reverse();
    const z = ductSize(it); if (z) Object.assign(it, z);
    lastDk = dk; r.items.push(it); sel = it; save(); props(); }
  setTool('sel'); draw(); }
function setTool(t) {
  if (t !== 'duct' && ductPts) { ductPts = null; ductBar(); }
  tool = t; pend = []; scalePts = null; ghost = null; $('rHint').textContent = HINT[t];
  document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  draw(); if (t !== 'scale') $('rScale').hidden = true;
}
const axisSnap = (a, p) => Math.abs(p.x - a.x) >= Math.abs(p.z - a.z) ? {x: snap(p.x), z: a.z} : {x: a.x, z: snap(p.z)};
function delSel() {
  if (!sel) return; const r = room();
  if (sel.t === 'wall') { const doors = r.items.filter(d => d.t === 'door' && segDist(d, sel).d < 0.15); r.items = r.items.filter(i => !doors.includes(i)); }
  r.items = r.items.filter(i => i !== sel); sel = null; props(); save(); draw();
}

const ptrs = new Map(); let penOn = false;
// ตาราง ISO 14644-1 (อนุภาคสูงสุด/ม³) และ FED STD 209E ที่เทียบเท่า
const ISO_SZ = ['0.1', '0.2', '0.3', '0.5', '1.0', '5.0'];
const ISO_T = {1: [10, 2.37, 1.02, 0.35, 0.083, 0.0029], 2: [100, 23.7, 10.2, 3.5, 0.83, 0.029], 3: [1000, 237, 102, 35, 8.3, 0.29], 4: [1e4, 2370, 1020, 352, 83, 2.9], 5: [1e5, 23700, 10200, 3520, 832, 29],
  6: [1e6, 237000, 102000, 35200, 8320, 293], 7: [1e7, 2.37e6, 1.02e6, 352000, 83200, 2930], 8: [1e8, 2.37e7, 1.02e7, 3.52e6, 832000, 29300], 9: [1e9, 2.37e8, 1.02e8, 3.52e7, 8.32e6, 293000]};
const ISO_FED = {3: 'Class 1', 4: 'Class 10', 5: 'Class 100', 6: 'Class 1,000', 7: 'Class 10,000', 8: 'Class 100,000', 9: 'Room air'};
const isoLim = (c, sz) => ISO_T[c][ISO_SZ.indexOf(sz)];
const isoOf = (sz, v) => { for (let c = 1; c <= 9; c++) if (v <= isoLim(c, sz)) return c; return 10; };
const isoTxt = c => c > 9 ? 'เกิน ISO 9' : `ISO ${c}${ISO_FED[c] ? ` (${ISO_FED[c]})` : ''}`;
// ---------- ข้อกำหนดห้องสะอาดของโปรเจกต์: r.isoCls = 'none' (ห้องทั่วไป) | 7 | 8 | 9 · ไม่ได้ตั้ง = โปรเจกต์เก่า อ่านจากชนิดห้อง/ผลวัด ----------
function isoTgt(r) { if (r.isoCls === 'none') return null; if (+r.isoCls >= 1 && +r.isoCls <= 9) return +r.isoCls; const m = String(r.preset || '').match(/^iso(\d)$/); if (m) return +m[1]; const T = r.test && r.test.particles ? r.test : r.baseline && r.baseline.particles ? r.baseline : null; if (!T) return null;
  const l = +((T.limits || {})['0.5']); for (let c = 1; l && c <= 9; c++) if (Math.abs(isoLim(c, '0.5') - l) / l < 0.02) return c; return 7; }
const pmvOn = r => isoTgt(r) != null;   // ห้องทั่วไป (ไม่กำหนด ISO) ไม่แสดง/ไม่ใช้ PMV-PPD
const isoSet = r => +r.isoCls >= 1;   // ผู้ใช้เลือก Class เอง
const dustLim = (r, k) => (isoSet(r) ? 0 : +((((r.test || {}).limits) || {})[k])) || isoLim(isoTgt(r) || 7, k);
// ข้อกำหนดลูกค้า: ค่า ACH ที่มาจากแนวทาง ISO 7 ใช้เฉพาะเมื่อโปรเจกต์กำหนด ISO 7
const reqOf = r => { const q = r.req || {}; if (!q.ach || !q.achBy || isoTgt(r) === 7) return q; const c = Object.assign({}, q); delete c.ach; delete c.achBy; return c; };
// ---------- จุดวัดฝุ่น (ผลทดสอบห้องสะอาด ISO 14644-1) ----------
const DUSTS = ['0.5', '1.0', '5.0'];
let dustOn = false, dustSz = '0.5'; try { dustOn = localStorage.getItem('af_dust') === '1'; dustSz = localStorage.getItem('af_dsz') || '0.5'; } catch (e) {}
// ข้อมูลฝุ่นที่ใช้แสดง: ผลวัดจริง หรือ (โปรเจกต์ปรับปรุง) ค่าประมาณจากผลวัดห้องเดิม × ลมเดิม/ลมใหม่ × (1 − แหล่งฝุ่นที่ลด)
function dustT(r = room()) { if (isoTgt(r) == null) return {}; if (r.test) return r.test; const B = r.baseline; if (!B || !B.particles) return {}; const cut = r.dustEst && r.dustEst.show != null ? +r.dustEst.show : 0, E = dustEstimate(r, cut); if (!E) return {};
  const P = {}; for (const k of DUSTS) P[k] = (B.particles[k] || []).map(v => Math.round(v * E.f)); return Object.assign({}, B, {particles: P, est: 1, cut, supply_cfm: Math.round(E.qN), by: 'ค่าประมาณจาก ' + (B.by || 'ผลวัดห้องเดิม'), report: (B.report || '') + ' (ประมาณ)'}); }
function dustInfo(it, r = room(), sz = dustSz) { const T = dustT(r), P = (T.particles || {})[sz] || [], v = +P[(+it.pos || 0) - 1], lim = dustLim(r, sz);
  return {v: isFinite(v) ? v : null, lim, k: isFinite(v) && lim ? v / lim : null}; }
const dustCol = k => k == null ? '#8a94a0' : k <= 1 ? '#1a7f37' : k < 5 ? '#d97706' : '#b00020';
const fmtN = v => v >= 1e6 ? f1(v / 1e6, 1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : Math.round(v).toLocaleString('en-US');
// วางจุดวัดอัตโนมัติ (ตารางสม่ำเสมอในพื้นที่ห้องที่ไม่ใช่นอกห้อง/เสา) เมื่อยังไม่มีผังจุดวัดจริง — ทำเครื่องหมาย est
function dustAuto(r) { const T = dustT(r), n = Math.max(0, ...DUSTS.map(k => ((T.particles || {})[k] || []).length)); if (!n) return 0;
  const blocked = (x, z) => r.items.some(v => (v.t === 'void' || v.t === 'col') && Math.abs(x - v.x) < v.w / 2 + 0.6 && Math.abs(z - v.z) < v.d / 2 + 0.6);
  let best = null; for (let g = Math.sqrt(r.W * r.L / n); g > 0.4 && !best; g *= 0.92) { const cand = [];
    for (let z = g / 2; z < r.L; z += g) for (let x = g / 2; x < r.W; x += g) if (!blocked(x, z)) cand.push([x, z]);
    if (cand.length >= n) best = cand; }
  if (!best) return 0; const step = best.length / n; r.items = r.items.filter(i => i.t !== 'dust');
  for (let i = 0; i < n; i++) { const [x, z] = best[Math.floor(i * step)]; r.items.push({id: nid('ds'), t: 'dust', pos: i + 1, x: +x.toFixed(2), z: +z.toFixed(2), w: 0.6, d: 0.6, est: 1}); }
  return n; }
// ---------- อัตราเปลี่ยนอากาศ (Air change rate) ----------
function achInfo(r = room(), F = R3 && R3.F) { const T = r.test || {}, B0 = r.baseline || {}, voids = r.items.filter(i => i.t === 'void').reduce((a, v) => a + v.w * v.d, 0), volT = +T.volume || +T.volume_m3, volB = +B0.volume || +B0.volume_m3, volP = Math.max(1, (r.W * r.L - voids) * r.H), volU = +r.vol, vol = volU || volT || volB || volP, volSrc = volU ? (r.volSrc || 'กำหนดในโปรเจกต์') : volT ? `ผลตรวจวัด${T.by ? ' ' + T.by : ''}` : volB ? `ผลตรวจวัดห้องเดิม${B0.by ? ' ' + B0.by : ''}` : voids ? 'ผังห้อง (หักช่องว่าง)' : 'ผังห้อง กว้าง×ยาว×สูง', k = 1.699 / vol;
  const sup = r.items.filter(i => i.t === 'sup'), qM = +T.supply_cfm || (sup.some(i => +i.meas > 0) ? sup.reduce((a, i) => a + (+i.meas || 0), 0) : 0), qF = r.items.filter(i => i.t === 'fan').reduce((a, i) => a + (+i.qr || 0) * fanEff(i), 0), effOn = r.items.some(i => i.t === 'fan' && fanEff(i) !== 1);
  const P = PRESETS[effPreset(r)], RQ = reqOf(r), tgt = RQ.ach || (P && P.ach) || 0;
  return {vol, volSrc, volP, volU, tgt, by: RQ.ach ? (RQ.achBy || RQ.by) : P ? P.n : '', sim: F && F.Qs ? F.Qs / CFM * k : null, simQ: F && F.Qs ? F.Qs / CFM : null, meas: volU && qM ? qM * k : +T.ach || (qM ? qM * k : null), measQ: qM, spec: qF ? qF * k : null, specQ: qF, effOn}; }
function volUI() { const r = room(), a = achInfo(r, null), i = $('rVol'), t = $('rVolSrc'); if (!i) return; if (document.activeElement !== i) i.value = +r.vol > 0 ? +r.vol : ''; i.placeholder = 'อัตโนมัติ ' + Math.round(a.vol).toLocaleString('en-US');
  if (t) t.textContent = `ขนาดห้อง · ปริมาตรคิด ACH ${Math.round(a.vol).toLocaleString('en-US')} m³ จาก${a.volSrc}`; }
function achUI() { volUI(); const el = $('rAch'); if (!el) return; const a = achInfo(), chip = (lab, v, q, note) => v == null ? '' : `<span class="achc${a.tgt ? (v >= a.tgt ? ' ok' : ' bad') : ''}"><small>${lab}</small><b>${f1(v, 1)}</b> ACH${q ? `<small>${Math.round(q).toLocaleString('en-US')} CFM${note || ''}</small>` : ''}</span>`;
  el.innerHTML = `<b style="margin-right:4px">Air change rate</b>${chip('ผลจำลอง', a.sim, a.simQ)}${chip('วัดจริง', a.meas, a.measQ, room().test && room().test.date ? ' · ' + esc(room().test.date) : '')}${chip(a.effOn ? 'เครื่อง × ประสิทธิภาพ' : 'สเปคเครื่อง', a.spec, a.specQ)}${a.tgt ? `<span class="achc tgt"><small>${reqOf(room()).achBy ? 'อ้างอิง' : 'เป้า'}${a.by ? ' ' + esc(a.by) : ''}</small><b>${a.tgt}</b> ACH</span>` : ''}<small class="note">ACH = CFM × 1.699 ÷ ปริมาตรห้อง ${Math.round(a.vol).toLocaleString('en-US')} ม³ (${esc(a.volSrc)})</small>`;
  el.hidden = a.sim == null && a.meas == null && a.spec == null; }
function dustUI() { achUI(); const b = $('rDust'); if (!b) return; const r = room(), DT = dustT(r), has = !!DT.particles, nd = r.items.filter(i => i.t === 'dust').length;
  b.setAttribute('aria-pressed', dustOn); b.textContent = dustOn ? 'จุดวัดฝุ่น: เปิด' : 'จุดวัดฝุ่น: ปิด'; $('rDustSz').value = dustSz; $('rDustSz').disabled = $('rDustAuto').disabled = !has;
  const T = DT, P = (T.particles || {})[dustSz] || [], cls = isoTgt(r), lim = dustLim(r, dustSz), nf = P.filter(v => v > lim).length;
  const cs = $('rDustCut'); if (cs) { cs.hidden = !DT.est; if (DT.est) cs.value = String(DT.cut || 0); }
  $('rDustRow').hidden = cls == null; $('rDustNote').innerHTML = cls == null ? '' : !has ? 'ยังไม่มีผลวัดฝุ่นในโปรเจกต์นี้' : `${DT.est ? `<b>ค่าประมาณหลังปรับปรุง</b> (ลม ${(+DT.supply_cfm).toLocaleString('en-US')} CFM, แหล่งฝุ่นลด ${Math.round((DT.cut || 0) * 100)}%) · ` : ''}${esc(T.by || '')} ${esc(T.date || '')} · ${dustSz} µm เกณฑ์ ISO ${cls} ≤ ${lim.toLocaleString('en-US')} อนุภาค/ม³ · เกิน ${nf}/${P.length} จุด${P.length ? ` · ค่าสูงสุดตรงกับ <b>${isoTxt(isoOf(dustSz, Math.max(...P)))}</b>` : ''}${r.items.some(i => i.t === 'dust' && i.est) ? ' · <b>บางจุดเป็นตำแหน่งสมมติ (ลากย้ายให้ตรงหน้างานได้)</b>' : ''}${!nd ? ' · กด "วางจุดอัตโนมัติ" เพื่อวางบนผัง' : ''}`;
  if (R3 && R3.sc3 && R3.F) buildDust3(R3.F, R3.sc3, R3.P3); }
// ---------- ล็อกผัง: ซูม เลื่อน แตะดูคุณสมบัติ และจำลองได้ แต่แก้ไขอะไรไม่ได้ (เก็บสถานะไว้ในโปรเจกต์) ----------
const isLocked = () => !!(AF.S.room && AF.S.room.locked);
const LOCK_OK = new Set(['agFixA', 'agNo', 'agSee', 'rAdj', 'adjX', 'rAgent', 'agQB', 'agAll', 'agX', 'agRe', 'rCmp', 'rCmpPdf', 'rCmpSel', 'rCmpX', 'rDust', 'rDustSz', 'rFull', 'rLock', 'rZo', 'rZi', 'rFit', 'rRunQ', 'rRun', 'rReport', 'rExp', 'rExp3', 'rDens', 'rQ', 'rAll']);
function lockUI() { const L = isLocked(), b = $('rLock'); if (b) { b.setAttribute('aria-pressed', L); b.querySelector('span').textContent = L ? 'ปลดล็อก' : 'ล็อก'; const sh = $('rLockSh'); if (sh) sh.setAttribute('d', L ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'); }
  const w = document.querySelector('.cad'); if (w) w.classList.toggle('locked-ui', L);
  if (L) { $('rProps').querySelectorAll('input,select,textarea,button').forEach(el => el.disabled = true); } }
function lockBlocked() { $('rHint').textContent = 'ผังล็อกอยู่: ซูม เลื่อน และดูได้อย่างเดียว กด "ปลดล็อก" ก่อนถ้าต้องการแก้ไข'; }
for (const ev of ['click', 'input', 'change']) document.addEventListener(ev, e => {
  if (!isLocked()) return; const t = e.target; if (!t || !t.closest) return; const box = t.closest('.qbar,.ribbon,.cadprop,#rCadLay'); if (!box) return;
  if (t.closest('[data-rtab]')) return; const btn = t.closest('button,input,select,label,textarea'); if (!btn) return;
  if (LOCK_OK.has(btn.id) || btn.dataset.tool === 'sel') return; e.preventDefault(); e.stopImmediatePropagation(); if (ev === 'click') lockBlocked(); }, true);
document.addEventListener('keydown', e => { if (!isLocked() || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (['Delete', 'Backspace'].includes(e.key) || ((e.ctrlKey || e.metaKey) && /^[zyd]$/i.test(e.key)) || (!e.ctrlKey && !e.metaKey && /^[wdsrf]$/i.test(e.key))) { e.preventDefault(); e.stopImmediatePropagation(); lockBlocked(); } }, true);
cv.addEventListener('pointerdown', e => {
  // ปากกา (Apple Pencil / ปากกา Surface): ให้ปากกามาก่อนเสมอ ฝ่ามือที่วางบนจอไม่นับเป็นนิ้วที่สอง
  if (e.pointerType === 'pen') { penOn = true; ptrs.clear(); if (drag && drag.mode === 'pinch') drag = null; }
  else if (e.pointerType === 'touch' && penOn) return;
  if (e.isPrimary) ptrs.clear();   // ล้างนิ้วค้าง (บางเครื่องไม่ส่ง pointerup) ไม่ให้แตะครั้งต่อไปกลายเป็นซูมสองนิ้ว
  ptrs.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag = {mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2}; ghost = null; pend = []; try { cv.setPointerCapture(e.pointerId); } catch (x) {} draw(); return; }
  if (ptrs.size > 2) return;
  const p = toWorld(e), r = room(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
  if (isLocked()) { if (tool !== 'sel') setTool('sel'); const it = hit(p); sel = it || null; props(); drag = {mode: 'pan', cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy}; draw(); return; }
  if (tool === 'sel') {
    if (sel) { const hd = handles(sel).find(hd => Math.hypot(sx(hd.x) - sx(p.x), sz(hd.z) - sz(p.z)) < 14); if (hd) { drag = {mode: 'handle', it: sel, k: hd.k}; return; } }
    const it = hit(p);
    if (it) { sel = it; if (it.t === 'dust') it.est = 0; props(); drag = {mode: 'move', it, lx: p.x, lz: p.z, tx: 0, tz: 0}; draw(); return; }
    const ed = hitEdge(p);
    if (ed) { sel = null; props(); drag = {mode: 'edge', e: ed}; return; }
    sel = null; props(); drag = {mode: 'pan', cx: e.clientX, cy: e.clientY, ox: view.ox, oy: view.oy}; draw(); return;
  }
  if (tool === 'pdf') { if (r.pdf) drag = {mode: 'pdf', lx: p.x, lz: p.z}; return; }
  if (tool === 'teach') { if (isCad()) { $('rHint').textContent = 'ไฟล์ DWG แยกหน้ากากตามเลเยอร์อยู่แล้ว ไม่ต้องสอนสัญลักษณ์'; return; } if (pdfDoc && r.pdf) teachAt(p).catch(err => { $('rHint').textContent = err.message || String(err); }); return; }
  if (tool === 'wall') { const a = {x: snap(p.x), z: snap(p.z)}; drag = {mode: 'wallnew', a}; ghost = {x1: a.x, z1: a.z, x2: a.x, z2: a.z}; draw(); return; }
  if (tool === 'door') {
    const ws = r.items.filter(i => i.t === 'wall').map(w => [w, segDist(p, w)]).sort((a, b) => a[1].d - b[1].d)[0];
    if (!ws || ws[1].d > 0.5) { $('rHint').textContent = 'แตะใกล้ผนังภายในมากกว่านี้ (ประตูใส่ได้เฉพาะผนังที่สร้างในห้อง)'; return; }
    const [w, q] = ws, hor = wallHor(w), it = {id: nid('dr'), t: 'door', ax: hor ? 'x' : 'z', x: hor ? snap(q.x) : w.x1, z: hor ? w.z1 : snap(q.z), w: 0.9, h: 2.1};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'duct') { ductTap(p); if (ductPts) drag = {mode: 'ductdraw', path: [[p.x, p.z]], cx: e.clientX, cy: e.clientY, moved: false}; return; }
  if (tool === 'col') { const c = lastCol, it = {id: nid('c'), t: 'col', x: snap(p.x), z: snap(p.z), w: c.w, d: c.d, round: c.round};
    r.items.push(it); sel = it; props(); save(); $('rHint').textContent = `วางเสาแล้ว แตะต่อเพื่อวางต้นต่อไป (ขนาดเดียวกัน) · กด "เลือก" เมื่อเสร็จ`; draw(); return; }
  if (tool === 'fan') { const T = FANT.fcu, it = {id: nid('fn'), t: 'fan', fk: 'fcu', qr: 1000, esp: 50, p0: '', spd: 'hi', dp: 0, x: snap(p.x), z: snap(p.z), w: T.w, d: T.d, elev: +(r.H + 0.1).toFixed(2), name: ''};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return; }
  if (tool === 'furn') {
    const fk = lastFurn, c = FURN[fk], it = {id: nid('f'), t: 'furn', fk, x: snap(p.x), z: snap(p.z), w: c.w, d: c.d, h: c.h, q: c.q};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'ac') {
    const it = {id: nid('a'), t: 'ac', ak: lastAc, btu: 12000, cfm: '', ts: '', oa: 0, x: snap(p.x), z: snap(p.z), tap: [snap(p.x), snap(p.z)], my: 2.3}; acDims(it); if (onWall(it)) { it.my = ACT[it.ak].mount === 'wall' && it.ak === 'cf' ? Math.max(1.5, r.H - 0.35) : Math.min(2.3, r.H - 0.35); snapWall(it); }
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'sup') {
    const it = {id: nid('s'), t: 'sup', kind: 'sq', size: '600x600', x: snap(p.x), z: snap(p.z), w: 0.6, d: 0.6, cfm: 300, blow: 'xXzZ', term: '', ts: ''};
    r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  if (tool === 'ret' || tool === 'exh') {
    const dist = wallInfo({x: p.x, z: p.z}, r).d, near = dist < 0.8, ex = tool === 'exh';
    const it = {id: nid(ex ? 'e' : 'r'), t: tool, size: near ? (ex ? '300x300' : '600x300') : (ex ? '300x300' : '600x600'), x: snap(p.x), z: snap(p.z), w: ex ? 0.3 : 0.6, d: ex ? 0.3 : near ? 0.3 : 0.6, hg: 0.3, pos: near ? (ex ? 'high' : 'low') : 'ceil', cfm: ex ? 200 : 0};
    derive(it, 'size'); r.items.push(it); sel = it; setTool('sel'); props(); save(); return;
  }
  pend.push(p); draw();
  if (pend.length < 2) return;
  const [a, b] = pend;
  if (tool === 'void') {
    const it = {id: nid('v'), t: 'void', x: snap((a.x + b.x) / 2), z: snap((a.z + b.z) / 2), w: snap(Math.abs(b.x - a.x)) || 1, d: snap(Math.abs(b.z - a.z)) || 1};
    r.items.push(it); sel = it; setTool('sel'); props(); save();
  } else if (tool === 'zone') {
    const x0 = Math.max(0, Math.min(a.x, b.x)), x1 = Math.min(r.W, Math.max(a.x, b.x)), z0 = Math.max(0, Math.min(a.z, b.z)), z1 = Math.min(r.L, Math.max(a.z, b.z));
    if (x1 - x0 > 1 && z1 - z0 > 1) { r.zone = {x0: snap(x0), z0: snap(z0), x1: snap(x1), z1: snap(z1), on: 1}; zoneUI(); save(); }
    setTool('sel'); draw();
  } else if (tool === 'obs') {
    const it = {id: nid('o'), t: 'obs', x: snap((a.x + b.x) / 2), z: snap((a.z + b.z) / 2), w: snap(Math.abs(b.x - a.x)) || 0.5, d: snap(Math.abs(b.z - a.z)) || 0.5, h: 1, q: 0};
    r.items.push(it); sel = it; setTool('sel'); props(); save();
  } else if (tool === 'room') {
    const ox = Math.min(a.x, b.x), oz = Math.min(a.z, b.z), W = Math.abs(b.x - a.x), L = Math.abs(b.z - a.z);
    if (W > 0.5 && L > 0.5) {
      r.items.forEach(it => moveItem(it, -ox, -oz));
      if (r.pdf) { r.pdf.ox += ox * r.pdf.sc; r.pdf.oy += oz * r.pdf.sc; r.pdf.roomSet = 1; }
      r.W = snap(W); r.L = snap(L); syncRoom(); save();
    }
    setTool('sel'); fit();
  } else if (tool === 'scale') {
    scalePts = [a, b]; pend = []; $('rScale').hidden = false; $('rDist').focus(); draw();
  }
});
cv.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch' && penOn) return;
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (!drag) return;
  if (drag.mode === 'pinch') { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, bb = cv.getBoundingClientRect();
    view.ox += mx - drag.mx; view.oy += my - drag.my; zoomAt(d / drag.d, mx - bb.left, my - bb.top); drag.d = d; drag.mx = mx; drag.my = my; return; }
  const p = toWorld(e), r = room();
  if (drag.mode === 'pan') { view.ox = drag.ox + e.clientX - drag.cx; view.oy = drag.oy + e.clientY - drag.cy; draw(); return; }
  if (drag.mode === 'pdf') { const pd = r.pdf; pd.ox -= (p.x - drag.lx) * pd.sc; pd.oy -= (p.z - drag.lz) * pd.sc; drag.lx = p.x; drag.lz = p.z; draw(); return; }
  if (drag.mode === 'ductdraw') { if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 10) return; drag.moved = true;
    const l = drag.path[drag.path.length - 1]; if (Math.hypot(p.x - l[0], p.z - l[1]) > 0.05) drag.path.push([p.x, p.z]); ghost = null; drawDuctSketch(drag.path); return; }
  if (drag.mode === 'wallnew') { const b = axisSnap(drag.a, p); ghost = {x1: drag.a.x, z1: drag.a.z, x2: b.x, z2: b.z}; draw(); return; }
  if (drag.mode === 'edge') {
    const e2 = drag.e;
    if (e2 === 'R') r.W = Math.max(1, snap(p.x)); else if (e2 === 'B') r.L = Math.max(1, snap(p.z));
    else if (e2 === 'L') { const dx = Math.min(r.W - 1, snap(p.x)); if (dx) { r.items.forEach(it => moveItem(it, -dx, 0)); if (r.pdf) r.pdf.ox += dx * r.pdf.sc; r.W -= dx; view.ox += dx * view.s; } }
    else { const dz = Math.min(r.L - 1, snap(p.z)); if (dz) { r.items.forEach(it => moveItem(it, 0, -dz)); if (r.pdf) r.pdf.oy += dz * r.pdf.sc; r.L -= dz; view.oy += dz * view.s; } }
    r.items.forEach(it => { if (onWall(it)) snapWall(it); });
    syncRoom(); draw(); return;
  }
  const it = drag.it;
  if (drag.mode === 'move') {
    drag.tx += p.x - drag.lx; drag.tz += p.z - drag.lz; drag.lx = p.x; drag.lz = p.z;
    const dx = snap(drag.tx), dz = snap(drag.tz); if (!dx && !dz) return; drag.tx -= dx; drag.tz -= dz;
    if (it.t === 'door') { const w = r.items.find(w2 => w2.t === 'wall' && segDist(it, w2).d < 0.15); if (it.ax === 'z') it.z += dz; else it.x += dx;
      if (w) { const q = segDist(it, w); it.x = snap(q.x); it.z = snap(q.z); if (it.ax === 'z') it.x = w.x1; else it.z = w.z1; } }
    else moveItem(it, dx, dz, true);
    if (onWall(it)) snapWall(it);
    draw(); props(true); return;
  }
  if (drag.mode === 'handle') {
    let k = drag.k; const q = {x: snap(p.x), z: snap(p.z)};
    if (it.t === 'duct') { if (k[0] === 'm') { const n = +k.slice(1); it.pts.splice(n, 0, [p.x, p.z]); drag.k = k = 'p' + n; }   // ลากจุดกลาง = แทรกจุดเลี้ยวใหม่
      const n = +k.slice(1), nb = it.pts[n - 1] || it.pts[n + 1], q2 = ductSnap(p, nb ? {x: nb[0], z: nb[1]} : null); it.pts[n] = [q2.x, q2.z]; lastVtx = {it, n}; draw(); props(true); return; }
    if (it.t === 'wall') { const hor = wallHor(it); if (k === 'e1') { if (hor) it.x1 = q.x; else it.z1 = q.z; } else { if (hor) it.x2 = q.x; else it.z2 = q.z; } }
    else if (['nw', 'ne', 'sw', 'se'].includes(k)) {
      const [x0, z0, x1, z1] = rectOf(it, r), fx = k[1] === 'w' ? x1 : x0, fz = k[0] === 'n' ? z1 : z0;
      const nx = k[1] === 'w' ? Math.min(q.x, fx - 0.1) : Math.max(q.x, fx + 0.1), nz = k[0] === 'n' ? Math.min(q.z, fz - 0.1) : Math.max(q.z, fz + 0.1);
      it.w = snap(Math.abs(nx - fx)); it.d = snap(Math.abs(nz - fz)); it.x = (nx + fx) / 2; it.z = (nz + fz) / 2;
      if (it.t !== 'obs' && it.t !== 'furn') { it.size = 'custom'; it.round = 0; }
    } else {
      const alongZ = it.t === 'door' ? it.ax === 'z' : onWall(it) ? ['x0', 'x1'].includes(nearestWall(it, r)) : it.ax === 'z';
      const c = alongZ ? it.z : it.x, half = (it.t === 'sup' && TYPES[kindOf(it)].slot ? +it.len : it.w) / 2;
      const lo = k === 'a0' ? (alongZ ? q.z : q.x) : c - half, hi = k === 'a1' ? (alongZ ? q.z : q.x) : c + half;
      const L = Math.max(0.1, snap(hi - lo)), mid = (lo + hi) / 2;
      if (alongZ) it.z = mid; else it.x = mid;
      if (it.t === 'sup' && TYPES[kindOf(it)].slot) { it.len = L; derive(it, 'len'); } else { it.w = L; if (it.t !== 'door') it.size = 'custom'; }
    }
    draw(); props(); return;
  }
});
// ลากปากกา/นิ้ววาดแนวท่อ: ลดรูปเส้น (Ramer–Douglas–Peucker) แล้วจัดเป็นมุมฉากตามแกน
function rdp(P, eps) { if (P.length < 3) return P; const [a, b] = [P[0], P[P.length - 1]]; let mi = 0, md = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = segDist({x: P[i][0], z: P[i][1]}, {x1: a[0], z1: a[1], x2: b[0], z2: b[1]}).d; if (d > md) { md = d; mi = i; } }
  return md > eps ? [...rdp(P.slice(0, mi + 1), eps).slice(0, -1), ...rdp(P.slice(mi), eps)] : [a, b]; }
function drawDuctSketch(path) { draw(); ctx.save(); ctx.strokeStyle = (DK[lastDk] || DK.sa).c; ctx.globalAlpha = 0.6; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); path.forEach(([x, z], i) => i ? ctx.lineTo(sx(x), sz(z)) : ctx.moveTo(sx(x), sz(z))); ctx.stroke(); ctx.restore(); }
function ductSketchEnd(path) { const s2 = rdp(path, Math.max(0.2, 12 / view.s)).slice(1); let prev = ductPts && ductPts.length ? ductPts[ductPts.length - 1].slice() : path[0].slice();
  for (const q of s2) { const dx = q[0] - prev[0], dz = q[1] - prev[1]; if (Math.hypot(dx, dz) < Math.max(0.15, 14 / view.s) + 0.02) continue; const o = Math.abs(dx) >= Math.abs(dz) ? [q[0], prev[1]] : [prev[0], q[1]];
    const before = ductPts ? ductPts.length : 0; ductTap({x: o[0], z: o[1]}); if (!ductPts || ductPts.length === before) break; prev = ductPts[ductPts.length - 1].slice(); } draw(); }
const endDrag = e => {
  if (drag && drag.mode === 'ductdraw') { const d0 = drag; drag = null; if (e && e.pointerId != null) ptrs.delete(e.pointerId); if (e && e.pointerType === 'pen') penOn = false; if (d0.moved && ductPts) ductSketchEnd(d0.path); return; }
  if (e && e.pointerType === 'touch' && penOn) { ptrs.delete(e.pointerId); return; }
  if (e && e.pointerType === 'pen') penOn = false;
  if (e && e.pointerId != null) ptrs.delete(e.pointerId);
  if (drag && drag.mode === 'pinch') { if (ptrs.size < 2) drag = null; return; }
  if (drag && drag.mode === 'wallnew' && ghost) {
    const L = Math.hypot(ghost.x2 - ghost.x1, ghost.z2 - ghost.z1);
    if (L >= 0.2) { const w = {id: nid('w'), t: 'wall', x1: ghost.x1, z1: ghost.z1, x2: ghost.x2, z2: ghost.z2, th: 0.12, h: 0}; room().items.push(w); save(); }
    ghost = null; draw();
  } else if (drag && drag.mode !== 'pan') { save(); if (drag.mode === 'edge') fit(); if (drag.mode === 'pdf') { room().pdf.cal = 1; save(); } }
  drag = null;
};
// iPad (Safari/Chrome ใช้ WebKit): Apple Pencil ส่ง touch event ด้วย ถ้าไม่กันไว้ ระบบจะเลื่อนหน้า/เลือกข้อความ/แว่นขยาย แล้วยกเลิกการวาดกลางทาง
for (const t of ['touchstart', 'touchmove', 'touchend']) cv.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); }, {passive: false});
cv.addEventListener('contextmenu', e => e.preventDefault());
// ปากกายกออกนอกผัง/ระบบยกเลิกการแตะ: ปลดสถานะปากกา ไม่ให้นิ้วใช้ไม่ได้ค้างไว้
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, e => { if (e.pointerType === 'pen') { penOn = false; ptrs.delete(e.pointerId); } });
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag); cv.addEventListener('lostpointercapture', e => { if (ptrs.has(e.pointerId)) endDrag(e); });
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.offsetX, e.offsetY); }, {passive: false});
function zoomAt(k, px, py) { view.ox = px - (px - view.ox) * k; view.oy = py - (py - view.oy) * k; view.s *= k; draw(); }
$('rDelBtn').addEventListener('click', () => { if (sel) delSel(); else clearDialog(); });
$('rFromNet').addEventListener('click', () => {
  const r = room(), used = new Set(r.items.filter(i => i.t === 'sup' && i.term).map(i => i.term)), list = terms().filter(t => !used.has(t.id));
  if (!list.length) { $('rHint').textContent = terms().length ? 'หัวจ่ายทุกหัวในระบบท่อถูกวางในห้องแล้ว' : 'ยังไม่มีหัวจ่ายในระบบท่อด้านบน'; return; }
  const n = list.length, cols = Math.max(1, Math.round(Math.sqrt(n * r.W / r.L))), rows = Math.ceil(n / cols);
  list.forEach((t, q) => { const it = {id: nid('s'), t: 'sup', kind: 'sq', size: '600x600', x: snap(r.W * ((q % cols) + .5) / cols), z: snap(r.L * (Math.floor(q / cols) + .5) / rows), w: 0.6, d: 0.6, cfm: +t.q || 300, blow: 'xXzZ', term: t.id, ts: ''};
    const sg = suggestSize(it); if (sg) { it.size = sg; derive(it, 'size'); } r.items.push(it); });
  save(); draw(); $('rHint').textContent = `วางหัวจ่าย ${n} หัวจากระบบท่อแล้ว (CFM ผูกกับผลระบบท่อ) ลากย้ายให้ตรงตำแหน่งจริงได้เลย`;
});
document.addEventListener('keydown', e => { if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { e.preventDefault(); delSel(); } });

$('rApplyScale').addEventListener('click', () => {
  const r = room(), D = +$('rDist').value;
  if (!scalePts || !(D > 0) || !r.pdf) { $('rHint').textContent = 'ต้องอัปโหลด PDF และใส่ระยะจริงมากกว่า 0'; return; }
  const m = Math.hypot(scalePts[1].x - scalePts[0].x, scalePts[1].z - scalePts[0].z); if (!(m > 0)) return;
  const k = m / D;
  const ox0 = r.pdf.ox, oy0 = r.pdf.oy;
  r.pdf.sc = r.pdf.sc * k; r.pdf.ox = ox0; r.pdf.oy = oy0; r.pdf.cal = 1;
  scalePts = null; $('rScale').hidden = true; save(); setTool('room'); fit(); pdfUI();
  $('rHint').textContent = 'ตั้งสเกลแล้ว ต่อไปแตะมุมห้องสองมุมตามแบบ';
});

// ---------- ช่องกรอกค่า ----------
const terms = () => (AF.S.items || []).filter(x => x.kind === 'term');
let agNoNet = false;
const netOn = () => { if (agNoNet) return false; const r = room(); return r.useNet !== false && AF.S.treeSrc === 'room' && AF.S.fan && AF.S.fan.mode === 'curve' && !!AF.R; };
function supCfm(it) { if (!it.term && it.t === 'sup' && netOn()) { const t = terms().find(x => x.sid === it.id); if (t) return AF.R.q[t.id] || 0; }
  if (it.term) { const R = AF.R, t = terms().find(x => x.id === it.term); if (R && t) return R.q[t.id] || 0; } return +it.cfm || 0; }
const THK = {rTout: 'tout', rRhout: 'rhout', rOdoor: 'odoor', rOa: 'oa', rTs: 'ts', rTset: 'tset', rPeople: 'people', rLight: 'light', rEq: 'eq', rEnv: 'env', rMet: 'met', rClo: 'clo', rRh: 'rh'};
const r2 = v => Math.round(+v * 100) / 100;
function syncRoom() { const r = room(); $('rUseNet').checked = r.useNet !== false; $('rPreset').value = r.preset || ''; isoUI(); $('rLeak').value = r.th.leak || ''; $('rLeakA').value = +r.th.leakA > 0 ? +r.th.leakA : ''; $('rLeakAW').hidden = r.th.leak !== 'custom'; zoneUI(); r.W = r2(r.W); r.L = r2(r.L); $('rW').value = r.W; $('rL').value = r.L; $('rH').value = r.H; volUI(); for (const [id, k] of Object.entries(THK)) $(id).value = r.th[k] ?? ''; }
function isoUI() { const r = room(), c = isoTgt(r), e = $('rIso'); if (!e) return; e.value = c == null ? 'none' : String(c); if (e.selectedIndex < 0) { e.add(new Option('ISO ' + c, String(c))); e.value = String(c); } const P = PRESETS['iso' + c];
  $('rIsoN').textContent = c == null ? 'ห้องทั่วไป: ไม่ตรวจคลาสฝุ่นและไม่แสดง PMV/PPD ทั้งในระบบและรายงาน ตรวจเฉพาะอุณหภูมิและลม ส่วนลมโกรกแจ้งเพื่อทราบเท่านั้น' : `ตรวจฝุ่นที่ ISO ${c}: ≥0.5 µm ไม่เกิน ${isoLim(c, '0.5').toLocaleString('en-US')} อนุภาค/ม³${P && !(reqOf(r).ach) ? ` · ACH แนะนำในโปรแกรม ${P.ach}` : ''}`; }
$('rIso').addEventListener('change', e => { const r = room(), v = e.target.value, isoP = /^iso\d$/.test(r.preset || ''); r.isoCls = v === 'none' ? 'none' : +v; if (v === 'none') { if (isoP) r.preset = ''; } else if (r.preset !== 'or' && r.preset !== 'patient') r.preset = PRESETS['iso' + v] ? 'iso' + v : '';
  if (isoTgt(r) == null && sel && sel.t === 'dust') { sel = null; props(); } save(); syncRoom(); dustUI(); draw(); agLast = null; $('rAgentBox').hidden = true; if (lastF && lastF.r) { lastF.r.isoCls = r.isoCls; lastF.r.preset = r.preset; stdUI(lastF); cmfUI(lastF); if (r.simSum) { r.simSum.checks = stdChecks(lastF).rows.map(o => ({k: o.k, label: o.label, ok: o.ok, val: String(o.val)})); save(); } }
  $('rHint').textContent = v === 'none' ? 'ตั้งเป็นห้องทั่วไปแล้ว (ไม่กำหนด ISO)' : `กำหนด ISO ${v} แล้ว · ค่าคน ความร้อน และอุณหภูมิยังเหมือนเดิม ถ้าต้องการตั้งค่าเริ่มต้นใหม่ ให้เลือกชนิดห้องอีกครั้ง`; });
$('rPreset').addEventListener('change', e => { const r = room(), k = e.target.value; r.preset = k; const P = PRESETS[k], im = k.match(/^iso(\d)$/); if (im) r.isoCls = +im[1]; else if (k) r.isoCls = 'none';
  if (P) { const o = presetApply(r, P); $('rHint').textContent = `ตั้งค่าตาม "${P.n}" แล้ว: ${r.th.people} คน · ไฟ ${P.light} W/m² · อุปกรณ์ ${P.eq} W/m² · ห้อง ${r.th.tset} °C · ลมจ่าย ${r.th.ts} °C · OA ${r.th.oa} CFM (${o.oaWhy}) · ความชื้น ${r.th.rh}% · ACH ขั้นต่ำ ${o.ach} (${P.std})`; }
  syncRoom(); save(); });
for (const [id, k] of Object.entries(THK)) $(id).addEventListener('input', e => { room().th[k] = e.target.value === '' ? 0 : +e.target.value; save(); if (sel && sel.t === 'sup') props(); });
for (const k of ['W', 'L', 'H']) $('r' + k).addEventListener('input', e => { const v = +e.target.value; if (v > 0.5 && v < 200) { room()[k] = v; save(); draw(); volUI(); } });
$('rDuctDone').addEventListener('click', ductDone);
$('rDuctCol').addEventListener('change', e => { e.target.dataset.v = e.target.value; const r = room(); if (r.pdf) r.pdf.dcol = e.target.value; if (!e.target.value && detected) detected.dcol = null; detectFromPdf(); });
$('rDuctUndo').addEventListener('click', () => { if (ductPts && ductPts.length) { ductPts.pop(); ductBar(); draw(); } });
$('rDuctCancel').addEventListener('click', () => { ductPts = null; ductBar(); setTool('sel'); });
$('rLeak').addEventListener('change', e => { const h = room().th; h.leak = e.target.value; if (h.leak === 'custom' && !(+h.leakA > 0)) h.leakA = 0.5; save(); syncRoom(); });
$('rLeakA').addEventListener('change', e => { const v = +e.target.value; if (v > 0) room().th.leakA = v; save(); syncRoom(); });
function zoneUI() { const z = room().zone; $('rZoneW').hidden = !z; if (z) $('rZoneOn').checked = !!z.on; }
$('rZoneOn').addEventListener('change', e => { const z = room().zone; if (z) { z.on = e.target.checked ? 1 : 0; save(); draw(); } });
$('rZoneDel').addEventListener('click', e => { e.preventDefault(); delete room().zone; zoneUI(); save(); draw(); });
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
function suggestSize(it) {   // ขนาดเล็กสุดในแคตตาล็อกที่ลมไม่แรงเกินเกณฑ์เสียง (เผื่อ 15%)
  const k = kindOf(it), T = TYPES[k]; if (!T.sizes) return null;
  for (const z of T.sizes) { const p = parseSize(z), tmp = Object.assign({}, it, {size: z, w: p.w, d: p.d, hg: p.d, round: p.round ? 1 : 0}); const inf = supInfo(tmp);
    if (inf.v0 <= (k === 'nozzle' ? 12 : T.mount === 'wall' ? 5 : 4) * 0.85) return z; }
  return T.sizes[T.sizes.length - 1];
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
  } else if (it.t === 'ac') {
    if (changed === 'ak' || changed === 'btu') { acDims(it); lastAc = it.ak; if (changed === 'ak') { if (it.ak === 'cf') it.my = Math.max(1.5, room().H - 0.35); else if (it.ak === 'wall') it.my = Math.min(2.3, room().H - 0.35); } if (onWall(it)) snapWall(it); else { const r = room(), m = 0.3; if (changed === 'ak' && it.tap) [it.x, it.z] = it.tap; it.x = Math.min(r.W - it.w / 2 - m, Math.max(it.w / 2 + m, +it.x)); it.z = Math.min(r.L - it.d / 2 - m, Math.max(it.d / 2 + m, +it.z)); } }
  } else if (it.t === 'ret' || it.t === 'exh') {
    if (it.size && it.size !== 'custom') { const p = parseSize(it.size); if (p) { it.w = p.w; if (it.pos === 'ceil') it.d = p.d; else it.hg = p.d; } }
    if (it.pos !== 'ceil') snapWall(it);
  }
}
let propEl = null;
function props(onlyVals) { queueMicrotask(lockUI);
  const el = propEl || $('rProps');
  if (!sel) { el.innerHTML = '<p class="note" style="font-size:14px">ยังไม่ได้เลือกรายการ แตะหัวจ่าย ช่องลมกลับ หรือสิ่งกีดขวางบนผังเพื่อแก้ค่า</p>'; return; }
  if (onlyVals) { for (const k of ['x', 'z', 'x1', 'z1', 'x2', 'z2']) { const i = $('rp-' + k); if (i && document.activeElement !== i) i.value = sel[k]; } return; }
  const inp = (k, l, ph = '') => `<div><label for="rp-${k}">${l}</label><input id="rp-${k}" data-k="${k}" type="number" inputmode="decimal" step="any" placeholder="${esc(ph)}" value="${esc(sel[k] ?? '')}"></div>`;
  const selF = (k, l, opts, cur = sel[k]) => `<div><label for="rp-${k}">${l}</label><select id="rp-${k}" data-k="${k}">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
  let h = '';
  if (sel.t === 'sup') {
    const k = kindOf(sel), T = TYPES[k], inf = supInfo(sel);
    const sizeF = T.slot ? inp('len', 'ความยาว m') + selF('ns', 'จำนวนช่อง (slot)', [1, 2, 3, 4].map(n => [n, n + ' ช่อง'])) + selF('ax', 'แนวยาวตาม', [['x', 'แกน X'], ['z', 'แกน Z']])
      : selF('size', 'ขนาดหน้ากาก (มม.)', [...T.sizes.map(z => [z, z]), ['custom', 'กำหนดเอง']]);
    const custom = !T.slot && sel.size === 'custom' ? (T.mount === 'wall' ? inp('w', 'กว้าง m') + inp('hg', 'สูง m') : inp('w', 'กว้าง (X) m') + inp('d', 'ยาว (Z) m')) : '';
    const sides = T.blow ? [['x', 'ซ้าย −X'], ['X', 'ขวา +X'], ['z', 'บน −Z'], ['Z', 'ล่าง +Z']] : T.slot ? (sel.ax === 'z' ? [['x', 'ซ้าย −X'], ['X', 'ขวา +X']] : [['z', 'บน −Z'], ['Z', 'ล่าง +Z']]) : null;
    h = `<h3>หัวจ่ายลม${sel.name ? ' ' + esc(sel.name) : ''}</h3><div class="g"><div><label for="rp-name">เลขหน้ากาก (เช่น H12)</label><input id="rp-name" data-txt="name" value="${esc(sel.name || '')}"></div>${inp('meas', 'ค่าวัดจริง CFM')}${selF('kind', 'ประเภทหน้ากาก', Object.entries(TYPES).map(([v, t]) => [v, t.n]), k)}${sizeF}${custom}
      ${T.mount === 'wall' ? inp('my', 'ความสูงติดตั้ง (กึ่งกลาง) m') + selF('tilt', 'มุมใบปรับทิศ', [[0, 'ตรง'], [-15, 'เงยขึ้น 15° (เกาะฝ้า)'], [15, 'ก้มลง 15°'], [30, 'ก้มลง 30°']], +sel.tilt || 0) : ''}
      ${selF('term', 'CFM มาจาก', [['', 'กรอกเอง'], ...terms().map(t => [t.id, 'หัว ' + t.name + ' จากระบบท่อ'])])}
      ${sel.term ? `<div><label>CFM (จากระบบท่อ)</label><input disabled value="${f1(supCfm(sel), 0)}"></div>` : inp('cfm', netOn() ? 'CFM ตามแบบ' : 'CFM')}${!sel.term && netOn() ? `<div><label>CFM ที่ได้จริงจากท่อ/พัดลม</label><input disabled value="${f1(supCfm(sel), 0)}"></div>` : ''}
      ${inp('ts', 'อุณหภูมิลมจ่าย °C', 'ใช้ค่าห้อง ' + f1(room().th.ts, 1))}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      ${sides ? `<label style="margin-top:8px">ทิศทางพ่นลม</label><div class="row">${sides.map(([c, n]) => `<label style="display:flex;gap:6px;align-items:center;font-size:14px;color:var(--ink);min-height:40px"><input type="checkbox" data-blow="${c}" ${(sel.blow || '').includes(c) ? 'checked' : ''} style="width:20px;min-height:20px">${n}</label>`).join('')}</div>` : ''}
      ${(() => { const sg = suggestSize(sel); return sg && sg !== sel.size ? `<p class="note" style="font-size:14px">ขนาดแนะนำสำหรับ ${f1(supCfm(sel), 0)} CFM: <b>${esc(sg)}</b> <button id="rUseSize" data-size="${esc(sg)}" style="min-height:34px;padding:2px 10px;font-size:13px">ใช้ขนาดนี้</button></p>` : ''; })()}
      <p class="note" style="font-size:14px">พื้นที่ลมผ่านจริง ${f1(inf.ak, 3)} m² · ความเร็วที่หน้ากาก <b class="${inf.warn ? 'lo' : ''}">${f1(inf.v0, 1)} m/s</b> · ระยะพุ่งถึง 0.5 m/s ≈ ${f1(inf.t50, 1)} m · ถึง 0.25 m/s ≈ ${f1(inf.t25, 1)} m${inf.warn ? ' · <b class="lo">ลมแรง อาจมีเสียงดัง ลองเพิ่มขนาด</b>' : ''}</p>`;
  } else if (sel.t === 'ac') {
    const T = ACT[sel.ak] || ACT.wall, auto = Math.round(acAutoCfm(sel)), Q = acCfm(sel), oa = Math.min(Q, Math.max(0, +sel.oa || 0));
    const btus = [...new Set([...Object.keys(T.btu).map(Number), +sel.btu || 12000])].sort((a, b) => a - b);
    h = `<h3>แอร์ (เครื่องปรับอากาศ)</h3><div class="g">${selF('ak', 'ประเภท', Object.entries(ACT).map(([v, t]) => [v, t.n]), sel.ak || 'wall')}
      ${selF('btu', 'ขนาด BTU', btus.map(b => [b, b.toLocaleString('en-US') + ' BTU']))}
      <div><label for="rp-btu2">หรือพิมพ์ BTU เอง</label><input id="rp-btu2" data-k="btu" type="number" inputmode="numeric" value="${esc(sel.btu ?? '')}"></div>
      ${inp('cfm', 'ลมออก CFM', 'อัตโนมัติ ' + auto)}${inp('ts', 'อุณหภูมิลมออก °C', 'อัตโนมัติ ' + f1(acAutoTs(sel), 1))}
      ${inp('oa', 'เติมอากาศภายนอกเข้าเครื่อง CFM')}
      ${T.mount === 'wall' ? inp('my', 'ความสูงติดตั้ง m') + selF('tilt', 'ทิศลมออก (บานสวิง)', [[0, 'ตรง 0°'], [10, 'เกือบตรง 10°'], [15, 'ก้มลง 15°'], [30, 'ก้มลง 30°'], [45, 'ก้มลงมาก 45°']], acTilt(sel)) : ''}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      <p class="note" style="font-size:14px">ใช้คำนวณ: <b>${Q} CFM</b>${+sel.cfm > 0 ? ' (ค่าที่กรอกเอง)' : ' (ประมาณจาก BTU — แก้ได้ตาม datasheet หรือค่าวัดหน้างาน)'} · ลมออก ${f1(acTs(sel), 1)} °C · ดูดลมในห้องกลับ ${Q - oa} CFM${oa > 0 ? ` · <b>ทำให้ห้องเป็นบวก +${oa} CFM</b>` : ''}</p>
      <p class="note" style="font-size:13px">แอร์แยกส่วนทั่วไปเป่าลมออกเท่ากับที่ดูดกลับ จึงช่วยเรื่องทิศทางลมและความเย็น แต่ไม่เพิ่มแรงดันห้อง ถ้าเครื่องมีท่อเติมอากาศภายนอก (OA) ใส่ CFM ที่เติมไว้ ส่วนนั้นจะทำให้ห้องเป็นแรงดันบวก</p>`;
  } else if (sel.t === 'ret' || sel.t === 'exh') {
    const wall = sel.pos !== 'ceil', ex = sel.t === 'exh';
    const A = wall ? sel.w * (+sel.hg || 0.3) : sel.w * sel.d, fv = (+sel.cfm || 0) * CFM / Math.max(1e-4, A * rFree(sel));
    h = `<h3>${ex ? 'ช่องลมดูดทิ้ง (Exhaust air)' : 'ช่องลมกลับ (Return grille)'}</h3><div class="g">${selF('rt', 'ประเภทหน้ากาก', RTYPES[sel.t].map(([v, n]) => [v, n]), sel.rt || RTYPES[sel.t][0][0])}${selF('pos', 'ตำแหน่ง', [['low', 'ผนัง ระดับต่ำ'], ['high', 'ผนัง ระดับสูง'], ['ceil', 'บนฝ้า']])}
      ${selF('size', 'ขนาดหน้ากาก (มม.)', [...RSIZES.map(z => [z, z]), ['custom', 'กำหนดเอง']])}
      ${sel.size === 'custom' ? inp('w', wall ? 'ยาวตามผนัง m' : 'กว้าง (X) m') + (wall ? inp('hg', 'สูง m') : inp('d', 'ยาว (Z) m')) : ''}
      ${inp('cfm', ex ? 'CFM ที่ดูดทิ้ง' : 'CFM (0 = แบ่งตามพื้นที่)')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      ${ex || +sel.cfm > 0 ? `<p class="note" style="font-size:14px">ความเร็วผ่านหน้ากาก ≈ ${f1(fv, 1)} m/s${fv > 2.5 ? ' · <b class="lo">สูงไป อาจมีเสียง ลองเพิ่มขนาด</b>' : ''}</p>` : ''}`;
  } else if (sel.t === 'wall') {
    const L = Math.hypot(sel.x2 - sel.x1, sel.z2 - sel.z1);
    h = `<h3>ผนังภายใน · ยาว ${f1(L, 2)} m</h3><div class="g">${selF('mat', 'วัสดุ', [['solid', 'ผนังทึบ'], ['glass', 'กระจก']], sel.mat || 'solid')}${inp('th', 'ความหนา m')}${inp('h', 'ความสูง m (0 = ชนฝ้า)')}${inp('x1', 'ปลาย 1 X')}${inp('z1', 'ปลาย 1 Z')}${inp('x2', 'ปลาย 2 X')}${inp('z2', 'ปลาย 2 Z')}</div>
      <p class="note">ผนังเตี้ยกว่าฝ้า (เช่น partition) ลมจะลอดข้ามด้านบนได้ ลากจุดสี่เหลี่ยมที่ปลายเพื่อยืด/หดผนัง</p>`;
  } else if (sel.t === 'dust') { const r = room(), T = dustT(r);
    const rows = DUSTS.map(k => { const d = dustInfo(sel, r, k); return `<tr><td>${k} µm</td><td style="text-align:right">${d.v == null ? '-' : d.v.toLocaleString('en-US')}</td><td style="text-align:right">${d.lim.toLocaleString('en-US')}</td><td style="color:${dustCol(d.k)};font-weight:700">${d.k == null ? '-' : d.k <= 1 ? 'ผ่าน' : 'เกิน ' + (d.k >= 10 ? Math.round(d.k) : f1(d.k, 1)) + '×'}</td></tr>`; }).join('');
    h = `<h3>จุดวัดฝุ่น Pos ${esc(sel.pos)}</h3><table style="width:100%;font-size:13px;border-collapse:collapse"><tr><th style="text-align:left">ขนาด</th><th style="text-align:right">วัดได้ /ม³</th><th style="text-align:right">เกณฑ์ ISO 7</th><th></th></tr>${rows}</table>
      <div class="g" style="margin-top:8px">${inp('pos', 'เลขจุด (Pos)')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      <p class="note">${sel.est ? '<b>ตำแหน่งนี้เป็นตำแหน่งสมมติ</b> ลากไปวางให้ตรงจุดที่วัดจริง แล้วระบบจะถือว่ายืนยันแล้ว · ' : ''}ที่มา: ${esc(T.by || '-')} ${esc(T.report || '')} วันที่ ${esc(T.date || '-')} · ${esc(T.state || '')}</p>`;
  } else if (sel.t === 'col') {
    h = `<h3>เสา</h3><div class="g">${selF('round', 'รูปทรง', [['0', 'สี่เหลี่ยม'], ['1', 'กลม']], sel.round ? '1' : '0')}${selF('csz', 'ขนาดมาตรฐาน', [['', 'กำหนดเอง'], ['0.3', '300 มม.'], ['0.4', '400 มม.'], ['0.5', '500 มม.'], ['0.6', '600 มม.'], ['0.8', '800 มม.'], ['1', '1000 มม.']], '')}${inp('w', sel.round ? 'เส้นผ่าศูนย์กลาง m' : 'กว้าง (X) m')}${sel.round ? '' : inp('d', 'ยาว (Z) m')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      <p class="note">เสาสูงจากพื้นถึงฝ้า ลมไหลอ้อมเสาในการจำลอง · ลากเพื่อย้าย · ลากจุดมุมเพื่อปรับขนาด · ขนาดล่าสุดจะใช้กับเสาต้นต่อไป</p>`;
  } else if (sel.t === 'furn') {
    h = `<h3>เฟอร์นิเจอร์</h3><div class="g">${selF('fk', 'ชนิด', Object.entries(FURN).map(([v, f]) => [v, f.n]), sel.fk)}${inp('h', 'สูง m')}${inp('w', 'กว้าง (X) m')}${inp('d', 'ยาว (Z) m')}${inp('q', 'ความร้อน W')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div>
      <button id="rRot" style="margin-top:8px">หมุน 90°</button><p class="note">ลมจะไหลอ้อมเฟอร์นิเจอร์ด้วย · ความร้อนใส่เพิ่มได้ เช่น คอมพิวเตอร์ 100–150 W ต่อโต๊ะ</p>`;
  } else if (sel.t === 'door') {
    const gapA = (+sel.w || 0.9) * 0.012 + (2 * (+sel.h || 2.1) + (+sel.w || 0.9)) * 0.002;
    h = `<h3>ประตู / ช่องเปิด</h3><div class="g">${inp('w', 'กว้าง m')}${inp('h', 'สูง m')}${selF('closed', 'สถานะ', [['', 'เปิด / ช่องเปิดโล่ง'], ['1', 'ปิด (ลมผ่านร่องประตู)']], sel.closed ? '1' : '')}${sel.closed ? inp('gap', 'พื้นที่ร่องประตู m²', 'คิดให้ ' + f1(gapA, 3)) : ''}</div>
      ${sel.closed ? '<p class="note">ประตูปิด: ห้องสองฝั่งแยกกัน ลมไหลผ่านร่องใต้/รอบประตูตามความต่างแรงดัน ใช้ดูแรงดันไล่ระดับระหว่างห้อง</p>' : ''}<p class="note">ลากเพื่อเลื่อนตามแนวผนัง ลากปลายเพื่อปรับความกว้าง</p>`;
  } else if (sel.t === 'fan') {
    const T = FANT[sel.fk] || FANT.fcu, ps = FANP[sel.fk] || [];
    h = `<h3>เครื่องส่งลม</h3><div class="g">${selF('fk', 'ประเภทเครื่อง', Object.entries(FANT).map(([v, t]) => [v, t.n]))}
      ${selF('preset', 'ขนาดมาตรฐาน (datasheet ทั่วไป)', [['', '— เลือกเพื่อเติมค่า —'], ...ps.map(([q, p]) => [q + '|' + p, `${q.toLocaleString('en-US')} CFM @ ESP ${p} Pa`])], '')}
      ${inp('qr', 'ลมพิกัด CFM (จาก datasheet)')}${inp('esp', 'แรงดันภายนอกที่พิกัด ESP Pa')}${inp('p0', 'แรงดันสูงสุดตอนลมเป็น 0 Pa', 'อัตโนมัติ ' + Math.round(Math.max(5, +sel.esp || 50) * 1.7))}
      <div style="grid-column:1/-1"><label for="rp-effr">ประสิทธิภาพเครื่อง (ลมที่ทำได้จริงเทียบสเปค) <b id="rEffV">${Math.round(fanEff(sel) * 100)}%</b></label>
        <div style="display:flex;gap:8px;align-items:center"><input id="rp-effr" data-k="eff" type="range" min="10" max="200" step="1" value="${Math.round(fanEff(sel) * 100)}" style="flex:1"><input id="rp-eff" data-k="eff" type="number" min="10" max="200" step="1" inputmode="numeric" value="${esc(sel.eff ?? '')}" placeholder="100" style="width:80px"></div>
        <p class="note" id="rEffN" style="margin:2px 0 0">${effNote(sel)}</p><div id="rEffA">${actualNote(sel)}</div></div>
      ${selF('spd', 'ความเร็วพัดลม', Object.entries(SPD).map(([v, o]) => [v, o[1]]), sel.spd || 'hi')}${inp('dp', 'แรงดันเพิ่ม (ไส้กรองตัน/อุปกรณ์เสริม) Pa')}${inp('elev', 'ระดับติดตั้ง m')}
      <div><label for="rp-fname">ชื่อ/รหัสเครื่อง</label><input id="rp-fname" data-txt="name" maxlength="40" value="${esc(sel.name || '')}" placeholder="เช่น FCU-01"></div></div>
      <div style="margin-top:8px;padding:8px 10px;border:1px solid var(--ln);border-radius:8px"><b>ระบบกรอง</b><div class="g" style="margin-top:6px">
        ${selF('fpre', 'ไส้กรองหยาบในเครื่อง', [['', '— ไม่มี/ไม่ระบุ —'], ...['G3', 'G4'].map(k => [k, FILT[k].n])], (sel.filt || {}).pre || '')}
        ${selF('fmed', 'ไส้กรองกลางในเครื่อง', [['', '— ไม่มี/ไม่ระบุ —'], ...['M5', 'F7', 'F8', 'F9'].map(k => [k, FILT[k].n])], (sel.filt || {}).med || '')}
        ${selF('fst', 'สภาพไส้กรองในเครื่อง', Object.entries(FST).map(([k, v]) => [k, v[1]]), (sel.filt || {}).st || 'mid')}
        ${selF('hcls', 'HEPA ที่หัวจ่าย (ทั้งห้อง)', [['', '— ไม่คิดแรงดันตก —'], ...['H13', 'H14'].map(k => [k, FILT[k].n])], (room().hepa || {}).cls || '')}
        ${selF('hst', 'สภาพ HEPA', Object.entries(FST).map(([k, v]) => [k, v[1]]), (room().hepa || {}).st || 'mid')}</div>
        <p class="note" style="margin:4px 0 0">${(() => { const H = room().hepa || {}, x = FILT[H.cls], e = filtExtra(sel); return `ไส้กรองในเครื่องต่างจากจุดออกแบบ ${e > 0 ? '+' : ''}${e} Pa${x ? ` · HEPA ${H.cls} ตก ${x[(FST[H.st] || FST.mid)[0]]} Pa ต่อหัว (ที่ลมตามแบบ)` : ''} · สเปค ESP ของเครื่องคิดที่ไส้กรองกลางอายุแล้ว ใส่ใหม่ลมจะมากขึ้น ตันลมจะลดลง`; })()}</p></div>
      ${sel.spec ? `<details open style="margin-top:8px"><summary><b>สเปคเครื่องตามเอกสาร</b>${sel.spec.src ? ` <small class="note">${esc(sel.spec.src)}</small>` : ''}</summary><table class="stack" style="font-size:13px">${(sel.spec.rows || []).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>${sel.spec.note ? `<p class="note">${esc(sel.spec.note)}</p>` : ''}</details>` : ''}
      <div id="rFanRes"></div>`;
  } else if (sel.t === 'duct') {
    h = `<h3>ท่อลม</h3><div class="g">${selF('dk', 'ชนิดท่อ', Object.entries(DK).map(([v, t]) => [v, t.n]))}${sel.dk === 'oth' ? `<div><label for="rp-dname">ชื่อท่อ</label><input id="rp-dname" data-txt="name" maxlength="40" value="${esc(sel.name || '')}" placeholder="เช่น ท่อดูดฝุ่น"></div>` : ''}
      ${selF('shape', 'รูปทรง', [['rect', 'สี่เหลี่ยม'], ['round', 'กลม']], sel.shape || 'rect')}
      ${sel.shape === 'round' ? inp('dd', 'เส้นผ่านศูนย์กลาง มม.') : inp('dw', 'กว้าง มม.') + inp('dh', 'สูง มม.')}
      ${inp('cfm', 'ลมในท่อ CFM')}${inp('elev', 'ระดับท้องท่อจากพื้น m')}</div>${sel.hEst ? '<p class="note lo" style="font-size:13px">ความสูงท่ออ่านจากแบบไม่ได้ ระบบใส่ค่าประมาณไว้ ตรวจกับป้ายขนาดในแบบแล้วแก้ช่อง "สูง มม."</p>' : ''}
      <p class="note" id="rDuctNote" style="font-size:14px">${ductNote(sel)}</p>
      <button id="rDuctFit">ใช้ขนาดแนะนำ</button>
      <div class="g">${selF('bend', 'ข้องอ', BENDS, sel.bend || 'rad')}${(sel.bend || 'rad') === 'rad' ? inp('br', 'รัศมีโค้ง R/W (1 = มาตรฐาน)') : ''}</div>
      <p class="note" style="font-size:13px">ค่าสูญเสียข้องอ C = ${bendC(sel).toFixed(2)} ต่อจุด · ลาก ⊕ กลางช่วงท่อเพื่อเพิ่มจุดเลี้ยว · ลากจุดกลมเพื่อย้าย</p>
      <button id="rDuctDelV"${sel.pts.length > 2 ? '' : ' disabled'}>ลบจุดเลี้ยวที่เพิ่งลาก</button>
      <button id="rDuctRev">กลับทิศทางลม</button>
      <p class="note" style="font-size:13px">ลูกศรบนเส้นคือทิศลมไหล ลากจุดกลมเพื่อย้ายแนวท่อ ขนาดแนะนำใช้วิธี equal friction ≤ 0.8 Pa/m และความเร็วไม่เกินเกณฑ์ของชนิดท่อ</p>`;
  } else if (sel.t === 'void') {
    h = `<h3>พื้นที่นอกห้อง</h3><div class="g">${inp('w', 'กว้าง (X) m')}${inp('d', 'ยาว (Z) m')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}</div><p class="note">ใช้ตัดมุมห้องให้เป็นรูปตัว L/U หรือกันส่วนที่ไม่ใช่ห้อง ลมและความร้อนไม่ผ่านส่วนนี้</p>`;
  } else {
    h = `<h3>สิ่งกีดขวาง / เครื่องจักร</h3><div class="g">${inp('w', 'กว้าง (X) m')}${inp('d', 'ยาว (Z) m')}${inp('h', 'สูง m')}${inp('q', 'ความร้อนที่ปล่อย W')}${inp('x', 'ตำแหน่ง X m')}${inp('z', 'ตำแหน่ง Z m')}${window.REAL ? selF('md', 'รูปโมเดล 3 มิติ', REAL.MODELS, sel.md || '') : ''}</div>`;
  }
  el.innerHTML = h + `<button class="del" id="rDel" style="margin-top:10px">ลบรายการนี้</button>`;
  if (sel.t === 'fan') fanUI();
}
// อัปเดตแผงคุณสมบัติขณะกำลังพิมพ์ โดยไม่สร้างช่องที่พิมพ์อยู่ใหม่ (ไม่งั้นเคอร์เซอร์เด้งไปหน้าสุดและตัวเลขกลับด้าน)
function liveProps() { const el = $('rProps'), act = document.activeElement, own = act && el.contains(act) ? [...el.children].find(c => c.contains(act)) : null; if (!own) { props(); return; }
  const box = document.createElement('div'); propEl = box; try { props(); } finally { propEl = null; }
  const nw = [...box.children], tw = nw.find(c => act.id && c.querySelector('#' + CSS.escape(act.id))); if (!tw) { props(); return; }
  const ids = c => [...c.querySelectorAll('input,select')].map(i => i.id).join(); if (ids(own) === ids(tw)) for (const i of tw.querySelectorAll('input,select')) { if (!i.id) continue; const o = own.querySelector('#' + CSS.escape(i.id)); if (o && o !== act) { if (i.type === 'checkbox') o.checked = i.checked; else if (o.value !== i.value) o.value = i.value; o.placeholder = i.placeholder; } }
  for (const c of [...el.children]) if (c !== own) c.remove(); const k = nw.indexOf(tw); own.before(...nw.slice(0, k)); own.after(...nw.slice(k + 1)); }
$('rProps').addEventListener('input', e => {
  if (!sel) return;
  if (e.target.dataset.blow !== undefined) { sel.blow = [...$('rProps').querySelectorAll('[data-blow]')].filter(c => c.checked).map(c => c.dataset.blow).join(''); if (!sel.blow) { e.target.checked = true; sel.blow = e.target.dataset.blow; } save(); draw(); props(); return; }
  if (sel && sel.t === 'fan' && e.target.dataset.k === 'preset') { const [q, p] = e.target.value.split('|'); if (q) { sel.qr = +q; sel.esp = +p; sel.p0 = ''; } save(); props(); draw(); return; }
  if (sel && sel.t === 'fan' && e.target.dataset.k === 'fk') { const T = FANT[e.target.value]; sel.fk = e.target.value; if (T) { sel.w = T.w; sel.d = T.d; const p = (FANP[sel.fk] || [])[Math.floor((FANP[sel.fk] || []).length / 2)]; if (p) { sel.qr = p[0]; sel.esp = p[1]; sel.p0 = ''; } } save(); props(); draw(); return; }
  if (sel && sel.t === 'fan' && ['fpre', 'fmed', 'fst', 'hcls', 'hst'].includes(e.target.dataset.k)) { const k = e.target.dataset.k, v = e.target.value, r = room();
    if (k[0] === 'f') { sel.filt = Object.assign({}, sel.filt, {[{fpre: 'pre', fmed: 'med', fst: 'st'}[k]]: v}); } else { r.hepa = Object.assign({st: 'mid'}, r.hepa, {[k === 'hcls' ? 'cls' : 'st']: v}); }
    save(); props(); draw(); return; }
  if (sel && sel.t === 'duct' && e.target.dataset.k === 'dh') sel.hEst = 0;
  if (e.target.dataset.txt !== undefined) { sel[e.target.dataset.txt] = e.target.value.slice(0, 60); save(); draw(); return; }
  const k = e.target.dataset.k; if (!k) return;
  const isSel = e.target.tagName === 'SELECT';
  sel[k] = isSel ? (['ns', 'btu'].includes(k) ? +e.target.value : e.target.value) : ((k === 'ts' || (sel.t === 'ac' && k === 'cfm')) && e.target.value === '' ? '' : +e.target.value);
  if (sel.t === 'wall') { if (wallHor(sel)) { if (k === 'z1') sel.z2 = sel.z1; if (k === 'z2') sel.z1 = sel.z2; } else { if (k === 'x1') sel.x2 = sel.x1; if (k === 'x2') sel.x1 = sel.x2; } }
  if (sel.t === 'col') { if (k === 'round') { sel.round = sel.round === '1' || sel.round === 1 ? 1 : 0; if (sel.round) sel.d = sel.w; }
    if (k === 'csz' && sel.csz) { sel.w = sel.d = +sel.csz; } delete sel.csz; if (sel.round && k === 'w') sel.d = sel.w; lastCol = {w: +sel.w, d: +sel.d, round: sel.round ? 1 : 0}; }
  if (sel.t === 'furn' && k === 'fk') { const c = FURN[sel.fk]; Object.assign(sel, {w: c.w, d: c.d, h: c.h, q: c.q}); lastFurn = sel.fk; }
  if (isSel || ['len', 'w', 'd', 'hg', 'cfm'].includes(k) || (sel.t === 'ac' && k === 'btu')) derive(sel, k);
  if (sel.t === 'duct' && !isSel) { const n = $('rDuctNote'); if (n) n.innerHTML = ductNote(sel); draw(); }
  if (sel.t === 'fan') { if (sel.p0 === 0) sel.p0 = ''; if (k === 'eff') { if (!(+sel.eff > 0)) sel.eff = ''; const v = Math.round(fanEff(sel) * 100); if (e.target.id !== 'rp-effr') $('rp-effr').value = v; if (e.target.id !== 'rp-eff') $('rp-eff').value = v; $('rEffV').textContent = v + '%'; $('rEffN').innerHTML = effNote(sel); $('rEffA').innerHTML = actualNote(sel); achUI(); } fanUI(); draw(); }
  if (sel.t === 'ac' && !isSel) { const n = $('rProps').querySelector('p.note'); if (n) { const Q = acCfm(sel), oa = Math.min(Q, Math.max(0, +sel.oa || 0)); n.innerHTML = `ใช้คำนวณ: <b>${Q} CFM</b>${+sel.cfm > 0 ? ' (ค่าที่กรอกเอง)' : ' (ประมาณจาก BTU — แก้ได้ตาม datasheet หรือค่าวัดหน้างาน)'} · ลมออก ${f1(acTs(sel), 1)} °C · ดูดลมในห้องกลับ ${Q - oa} CFM${oa > 0 ? ` · <b>ทำให้ห้องเป็นบวก +${oa} CFM</b>` : ''}`; } }
  if (isSel) props(); else if (sel.t === 'sup') { const n = $('rProps').querySelector('p.note'); if (n) { liveProps(); } }
  save(); draw();
});
$('rProps').addEventListener('click', e => { if (sel && sel.t === 'fan' && e.target.id === 'rEffUse') { if (isLocked()) return lockBlocked(); const a = fanActual(sel); if (a) { sel.eff = Math.round(a.pct * 100); save(); props(); draw(); achUI(); } return; }
  if (sel && sel.t === 'fan' && e.target.id === 'rFanSize') { const f = sel, o = fanDesign(f, 'fromFan'); save(); draw(); props();
    $('rMsg2').className = o.err ? 'lo' : 'note'; $('rMsg2').textContent = o.err ? o.err : `แบ่งลม ${Math.round(+f.qr || 0).toLocaleString('en-US')} CFM ของเครื่องให้หน้ากาก และเลือกขนาดหน้ากาก ${o.nT} จุด ท่อ ${o.nD} เส้น (ท่อ: ความเร็วตามเกณฑ์ + แรงเสียดทาน ≤ 0.8 Pa/m, หน้ากาก: ลมไม่แรงจนมีเสียง)${o.linked ? ` · ข้าม ${o.linked} หัวที่ผูกกับระบบท่อด้านบน` : ''}${o.res && !o.res.err ? ` · ระบบท่อใหม่ต้องการแรงดัน ${Math.round(o.espReq)} Pa ที่ ${Math.round(o.qD).toLocaleString('en-US')} CFM${o.espReq > (+f.esp || 0) * 1.05 ? ` มากกว่า ESP ของเครื่อง (${+f.esp} Pa) ควรเลือกเครื่อง ESP สูงขึ้น` : ' เครื่องรับได้'}` : ''}`; return; }
  if (sel && sel.t === 'fan' && e.target.id === 'rFanApply') { const res = fanNet(sel, room()); if (!res || res.err) return; let n = 0, lk = 0;
    for (const [t, Qt] of res.term) { const v = Math.round(Qt / CFM / 5) * 5; if (t.t === 'sup' && t.term) { lk++; continue; } t.cfm = v; n++; }
    for (const [d, Qd] of res.duct) d.cfm = Math.round(Qd / CFM / 5) * 5; save(); draw(); props();
    $('rMsg2').textContent = `ใส่ลมจากเครื่อง ${sel.name || ''} ให้หน้ากาก ${n} จุดและท่อ ${res.duct.size} เส้นแล้ว${lk ? ` (ข้าม ${lk} หัวที่ผูกกับระบบท่อด้านบน)` : ''} กด "จำลอง 3D" เพื่อดูผลในห้อง`; $('rMsg2').className = 'note'; return; }
  if (sel && sel.t === 'duct' && e.target.id === 'rDuctDelV') { if (sel.pts.length > 2) { const n = lastVtx && lastVtx.it === sel && lastVtx.n > 0 && lastVtx.n < sel.pts.length - 1 ? lastVtx.n : sel.pts.length - 2; sel.pts.splice(n, 1); lastVtx = null; save(); draw(); props(); } return; }
  if (sel && sel.t === 'duct' && e.target.id === 'rDuctRev') { sel.pts.reverse(); save(); draw(); return; }
  if (sel && sel.t === 'duct' && e.target.id === 'rDuctFit') { const z = ductSize(sel); if (z) Object.assign(sel, z); save(); draw(); props(); return; }
  if (e.target.id === 'rUseSize' && sel) { sel.size = e.target.dataset.size; derive(sel, 'size'); save(); draw(); props(); return; }
  if (e.target.id === 'rRot' && sel) { [sel.w, sel.d] = [sel.d, sel.w]; sel.rot = sel.rot ? 0 : 1; save(); draw(); props(); return; } if (e.target.id !== 'rDel' || !sel) return; const r = room(); r.items = r.items.filter(i => i !== sel); sel = null; props(); save(); draw(); });

// ---------- PDF ----------
let pdfDoc = null, pdfRS = 0;
// ---------- แบบ DWG/DXF (อ่านในเครื่องด้วย WebAssembly, ไม่ส่งไฟล์ออกไปที่ใด) ----------
// พิกัดแบบเก็บเป็นมิลลิเมตร (แกน Y กลับด้านแล้ว) ใช้ r.pdf = {cad: 1, sc: 1000, ox, oy} ตัวเดียวกับ PDF: world = (mm − ox) / 1000
let cad = null, cadOv = null;
const isCad = () => !!(cad && room().pdf && room().pdf.cad);
const HVL = /hvac|duct|diffuser|grille|register|louver|fan|ahu|fcu|pau|ท่อ|หน้ากาก/i;
function cadPrep() {
  const S = cad.segs, n = cad.sl.length, G = 5000, grid = new Map(), long = [];
  for (let i = 0; i < n; i++) { const x1 = S[i * 4], y1 = S[i * 4 + 1], x2 = S[i * 4 + 2], y2 = S[i * 4 + 3];
    if (Math.abs(x2 - x1) > G || Math.abs(y2 - y1) > G) { long.push(i); continue; }
    const k = Math.floor((x1 + x2) / 2 / G) + ',' + Math.floor((y1 + y2) / 2 / G); const a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); }
  cad.G = G; cad.grid = grid; cad.long = long; cad.hide = cad.hide || new Set();
  cad.layers.forEach(l => { l.hv = HVL.test(l.name); const [r0, g0, b0] = l.c, lum = 0.3 * r0 + 0.59 * g0 + 0.11 * b0; l.css = l.hv ? (lum > 200 ? `rgb(${r0 * 0.6 | 0},${g0 * 0.6 | 0},${b0 * 0.6 | 0})` : `rgb(${r0},${g0},${b0})`) : '#9aa3ad'; });
  cadOv = null;
}
// เส้นในกรอบ (มม.) จากตารางแบ่งช่อง
function cadSegsIn(x0, y0, x1, y1, fn) {
  const G = cad.G, S = cad.segs;
  for (let gx = Math.floor(x0 / G) - 1; gx <= Math.floor(x1 / G); gx++) for (let gy = Math.floor(y0 / G) - 1; gy <= Math.floor(y1 / G); gy++) { const a = cad.grid.get(gx + ',' + gy); if (a) for (const i of a) fn(i); }
  for (const i of cad.long) { const a = Math.min(S[i * 4], S[i * 4 + 2]), b = Math.max(S[i * 4], S[i * 4 + 2]), c = Math.min(S[i * 4 + 1], S[i * 4 + 3]), d = Math.max(S[i * 4 + 1], S[i * 4 + 3]); if (b >= x0 && a <= x1 && d >= y0 && c <= y1) fn(i); }
}
// ภาพรวมของพื้นที่หลัก (ใช้ตอนซูมออกไกล เพื่อไม่ต้องวาดเส้นหลายแสนเส้นทุกเฟรม)
function cadOverview() {
  if (cadOv) return cadOv; const F = cad.focus || cad.main, mx = (F.x1 - F.x0) * 0.15, my = (F.y1 - F.y0) * 0.15, b = {x0: F.x0 - mx, y0: F.y0 - my, x1: F.x1 + mx, y1: F.y1 + my};
  const k = Math.min(4096 / (b.x1 - b.x0), 4096 / (b.y1 - b.y0)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round((b.x1 - b.x0) * k)); c.height = Math.max(1, Math.round((b.y1 - b.y0) * k));
  const g = c.getContext('2d'); g.lineWidth = 1; cadStroke(g, b.x0, b.y0, b.x1, b.y1, (x, y) => [(x - b.x0) * k, (y - b.y0) * k], 0);
  return cadOv = {c, b};
}
function cadStroke(g, x0, y0, x1, y1, T, minLen) {
  const S = cad.segs, SL = cad.sl, L = cad.layers, buck = new Map();
  cadSegsIn(x0, y0, x1, y1, i => { const l = SL[i]; if (cad.hide.has(l)) return; const a = buck.get(l); if (a) a.push(i); else buck.set(l, [i]); });
  const order = [...buck.keys()].sort((a, b) => L[a].hv - L[b].hv);
  for (const l of order) { g.strokeStyle = L[l].css; g.globalAlpha = L[l].hv ? 1 : 0.55; g.beginPath();
    for (const i of buck.get(l)) { const p = T(S[i * 4], S[i * 4 + 1]), q = T(S[i * 4 + 2], S[i * 4 + 3]); if (minLen && Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) < minLen) continue; g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
    g.stroke(); }
  g.globalAlpha = 1;
}
function drawCad(p) {
  const w = cv.clientWidth, h = cv.clientHeight, wx0 = -view.ox / view.s, wx1 = (w - view.ox) / view.s, wz0 = -view.oy / view.s, wz1 = (h - view.oy) / view.s;
  const x0 = wx0 * p.sc + p.ox, x1 = wx1 * p.sc + p.ox, y0 = wz0 * p.sc + p.oy, y1 = wz1 * p.sc + p.oy;
  ctx.save(); ctx.lineWidth = 1;
  if (x1 - x0 > 90000) { const o = cadOverview(), b = o.b; ctx.globalAlpha = 0.9; ctx.drawImage(o.c, sx((b.x0 - p.ox) / p.sc), sz((b.y0 - p.oy) / p.sc), (b.x1 - b.x0) / p.sc * view.s, (b.y1 - b.y0) / p.sc * view.s); }
  else cadStroke(ctx, x0, y0, x1, y1, (x, y) => [sx((x - p.ox) / p.sc), sz((y - p.oy) / p.sc)], 0.6);
  // ป้ายขนาดท่อ/หน้ากาก เมื่อซูมเข้าใกล้
  if (x1 - x0 < 25000) { ctx.fillStyle = css('--mut'); ctx.font = '11px system-ui'; for (const t of cad.texts) { if (t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1 || cad.hide.has(t.l) || !cad.layers[t.l].hv && !/\d\s*[xX×]\s*\d|CFM|SA|RA|EA|OA/.test(t.s)) continue; ctx.fillText(t.s.slice(0, 24), sx((t.x - p.ox) / p.sc), sz((t.y - p.oy) / p.sc)); } }
  ctx.restore();
}
function cadVec() {
  const r = room(), p = r.pdf, key = `cad|${p.ox}|${p.oy}|${r.W}|${r.L}|${[...cad.hide].join(',')}`; if (vecCache && vecCache.key === key) return vecCache;
  const M = 4, bx = {x0: -M, z0: -M, x1: r.W + M, z1: r.L + M}, toW = (x, y) => [(x - p.ox) / p.sc, (y - p.oy) / p.sc], S = cad.segs, segs = [], texts = [], circles = [];
  const styles = cad.layers.map(l => ({k: l.name, c: l.c, n: 0, L: 0}));
  cadSegsIn(bx.x0 * p.sc + p.ox, bx.z0 * p.sc + p.oy, bx.x1 * p.sc + p.ox, bx.z1 * p.sc + p.oy, i => { const l = cad.sl[i]; if (cad.hide.has(l)) return; const a = toW(S[i * 4], S[i * 4 + 1]), b = toW(S[i * 4 + 2], S[i * 4 + 3]); const Ln = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); if (Ln < 0.005) return; segs.push([a[0], a[1], b[0], b[1], l]); styles[l].n++; styles[l].L += Ln; });
  for (const t of cad.texts) { const q = toW(t.x, t.y); if (q[0] > bx.x0 && q[0] < bx.x1 && q[1] > bx.z0 && q[1] < bx.z1 && t.s) texts.push({s: t.s, x: q[0], z: q[1], l: t.l}); }
  const C = cad.circ; for (let i = 0; i < C.length; i += 4) { const q = toW(C[i], C[i + 1]), rr = C[i + 2] / p.sc; if (q[0] > bx.x0 && q[0] < bx.x1 && q[1] > bx.z0 && q[1] < bx.z1) circles.push([q[0] - rr, q[1] - rr, q[0] + rr, q[1] + rr]); }
  const G = 0.5, grid = new Map();
  segs.forEach((sg, i) => { const L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]); if (L > 6) return; const k = Math.floor((sg[0] + sg[2]) / 2 / G) + ',' + Math.floor((sg[1] + sg[3]) / 2 / G); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const near = (x0, z0, x1, z1) => { const out = []; for (let gx = Math.floor(x0 / G) - 1; gx <= Math.floor(x1 / G) + 1; gx++) for (let gz = Math.floor(z0 / G) - 1; gz <= Math.floor(z1 / G) + 1; gz++) { const L = grid.get(gx + ',' + gz); if (L) for (const i of L) out.push(segs[i]); } return out; };
  return vecCache = {key, segs, rects: [], circles, texts, near, styles, page: bx};
}
const cadKind = n => /\(RA\)|return|\bRAG?\b/i.test(n) ? 'ret' : /\(K?EA\)|exhaust|\bK?EAG?\b|kitchen/i.test(n) ? 'exh' : 'sup';
const cadDk = n => /\(RA\)|return/i.test(n) ? 'ra' : /kitchen|\(KEA\)/i.test(n) ? 'kea' : /\(EA\)|exhaust/i.test(n) ? 'ea' : /\(OA\)|\(FA\)|outdoor|fresh/i.test(n) ? 'oa' : 'sa';
async function detectFromCad() {
  const r = room(), p = r.pdf, V = cadVec(), inRoom = (x, z, m = 0.05) => x > -m && z > -m && x < r.W + m && z < r.L + m;
  $('rDetMsg').textContent = 'กำลังอ่านเลเยอร์ท่อลมและหน้ากากในแบบ DWG…'; await new Promise(f => setTimeout(f, 30));
  // 1) หน้ากาก: จากเลเยอร์หน้ากาก ขนาด = กรอบหน้ากากจริงในแบบ
  const out = [];
  for (const o of cad.objs) { if (cad.hide.has(o.l)) continue; const x = (o.x - p.ox) / p.sc, z = (o.y - p.oy) / p.sc; if (!inRoom(x, z)) continue;
    const w = +(o.w / 1000).toFixed(3), d = +(o.d / 1000).toFixed(3); if (out.some(q => Math.hypot(q.x - x, q.z - z) < Math.max(0.15, Math.min(w, d) * 0.4))) continue;
    const type = cadKind(cad.layers[o.l].name); let cfm = 0;
    for (const t of V.texts) { if (Math.hypot(t.x - x, t.z - z) > Math.max(1.2, Math.max(w, d) * 2)) continue; const m1 = t.s.match(/(\d{2,5})\s*CFM/i), m2 = t.s.match(/(\d{2,4})\s*(L\/S|LPS)/i); if (m1) { cfm = +m1[1]; break; } if (m2) { cfm = Math.round(+m2[1] * 2.119); break; } }
    out.push({type, x: +x.toFixed(3), z: +z.toFixed(3), w, d, cfm, cfmLab: !!cfm, src: cad.layers[o.l].name}); }
  // 2) ท่อลม: แยกตามเลเยอร์ (SA/RA/EA/OA) ไม่ต้องเดาสีเส้น
  const terms = out.concat(r.items.filter(i => ['sup', 'ret', 'exh'].includes(i.t)).map(i => ({type: i.t, x: i.x, z: i.z, w: i.w, d: i.d, cfm: i.t === 'sup' ? supCfm(i) : +i.cfm || 0})));
  const byDk = {}; cad.layers.forEach((l, i) => { if (/duct|ท่อ/i.test(l.name) && !cad.hide.has(i) && V.styles[i].n) (byDk[cadDk(l.name)] = byDk[cadDk(l.name)] || []).push(i); });
  let ducts = []; for (const [dk, sids] of Object.entries(byDk)) ducts = ducts.concat(detectDucts(V, r, terms, null, {sids, dk}).ducts);
  // 3) ผนัง: เฉพาะเลเยอร์ผนัง
  const wl = new Set(cad.layers.map((l, i) => /wall|\bwl\b|brk|partition|ผนัง/i.test(l.name) ? i : -1).filter(i => i >= 0));
  const ax = V.segs.filter(sg => wl.has(sg[4])).map(sg => { const hz = Math.abs(sg[1] - sg[3]) < 0.02, vt = Math.abs(sg[0] - sg[2]) < 0.02; if (!hz && !vt) return null; const L = hz ? Math.abs(sg[2] - sg[0]) : Math.abs(sg[3] - sg[1]); if (L < 0.8) return null;
    return hz ? {h: 1, c: (sg[1] + sg[3]) / 2, a: Math.min(sg[0], sg[2]), b: Math.max(sg[0], sg[2])} : {h: 0, c: (sg[0] + sg[2]) / 2, a: Math.min(sg[1], sg[3]), b: Math.max(sg[1], sg[3])}; }).filter(Boolean), walls = [];
  for (let i = 0; i < ax.length; i++) for (let j = i + 1; j < ax.length; j++) { const A = ax[i], B = ax[j]; if (A.h !== B.h) continue; const g = Math.abs(A.c - B.c); if (g < 0.08 || g > 0.3) continue;
    const a = Math.max(A.a, B.a), b = Math.min(A.b, B.b); if (b - a < 0.8) continue; const c = (A.c + B.c) / 2, w = A.h ? {x1: a, z1: c, x2: b, z2: c, th: g} : {x1: c, z1: a, x2: c, z2: b, th: g};
    if (!inRoom((w.x1 + w.x2) / 2, (w.z1 + w.z2) / 2, -0.25)) continue;
    if (!walls.some(o => o.h === A.h && Math.abs((A.h ? o.z1 : o.x1) - c) < 0.15 && Math.min(A.h ? o.x2 : o.z2, b) - Math.max(A.h ? o.x1 : o.z1, a) > -0.1)) walls.push(Object.assign(w, {h: A.h})); }
  detected = {items: out, walls, ducts, dcol: null};
  $('rDuctCol').innerHTML = '<option value="">แยกตามเลเยอร์ของ DWG</option>';
  const n = k => out.filter(o => o.type === k).length, sz = {}; out.forEach(o => { const k = Math.round(o.w * 1000) + '×' + Math.round(o.d * 1000); sz[k] = (sz[k] || 0) + 1; });
  const top = Object.entries(sz).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} (${v})`).join(', ');
  $('rDetMsg').innerHTML = `อ่านจาก DWG: หัวจ่าย <b>${n('sup')}</b> · ลมกลับ <b>${n('ret')}</b> · ลมดูดทิ้ง <b>${n('exh')}</b> · ท่อลม <b>${ducts.length}</b> แนว (${Object.keys(byDk).map(k => DK[k] ? DK[k].s : k).join(', ') || 'ไม่พบเลเยอร์ท่อในห้องนี้'}) · ผนัง <b>${walls.length}</b>${top ? '<br>ขนาดหน้ากาก: ' + esc(top) : ''}${ducts.some(d => d.hEst) ? '<br>ท่อบางแนวไม่มีป้ายขนาด ระบบประมาณความสูงให้ ตรวจอีกครั้ง' : ''}${out.some(o => !o.cfm) ? '<br>แบบไม่ได้ระบุ CFM ที่หน้ากาก ระบบใส่ค่าเริ่มต้นให้ แก้ได้ หรือใช้ "ออกแบบจาก CFM เครื่อง"' : ''}`;
  $('rDetOpts').hidden = !(out.length || walls.length || ducts.length); draw();
}
// หากรอบห้องจาก DWG: ใช้หน้ากากที่อยู่ในจอตอนนี้ (ซูมไปที่ห้องที่ต้องการก่อน)
function cadRoom() {
  const r = room(), p = r.pdf, w = cv.clientWidth, h = cv.clientHeight, wx0 = -view.ox / view.s, wx1 = (w - view.ox) / view.s, wz0 = -view.oy / view.s, wz1 = (h - view.oy) / view.s;
  const pts = cad.objs.filter(o => !cad.hide.has(o.l)).map(o => ({x: (o.x - p.ox) / p.sc, z: (o.y - p.oy) / p.sc, w: o.w / 1000, d: o.d / 1000})).filter(o => o.x > wx0 && o.x < wx1 && o.z > wz0 && o.z < wz1);
  if (!pts.length) { $('rDetMsg').textContent = 'ไม่พบหน้ากากในจอ ซูมไปที่ห้องที่ต้องการก่อน แล้วกดอีกครั้ง (หรือใช้เครื่องมือ "ห้อง" ลากกรอบเอง)'; return; }
  const m = 1.0, x0 = Math.min(...pts.map(o => o.x - o.w / 2)) - m, x1 = Math.max(...pts.map(o => o.x + o.w / 2)) + m, z0 = Math.min(...pts.map(o => o.z - o.d / 2)) - m, z1 = Math.max(...pts.map(o => o.z + o.d / 2)) + m;
  if (x1 - x0 > 80 || z1 - z0 > 80) { $('rDetMsg').textContent = `พื้นที่ในจอกว้าง ${Math.round(x1 - x0)}×${Math.round(z1 - z0)} ม. ใหญ่เกินไปสำหรับห้องเดียว ซูมเข้าไปที่ห้องที่ต้องการก่อน`; return; }
  r.items.forEach(it => moveItem(it, -x0, -z0)); p.ox += x0 * p.sc; p.oy += z0 * p.sc; p.roomSet = 1; r.W = snap(x1 - x0); r.L = snap(z1 - z0); vecCache = null; syncRoom(); save(); fit();
  $('rDetMsg').textContent = `ตั้งห้อง ${r.W}×${r.L} ม. ครอบหน้ากาก ${pts.length} ตัวแล้ว ปรับขอบห้องให้ชนผนังจริงได้ แล้วกด "อ่านแบบอัตโนมัติ"`;
}
function cadLayerUI() {
  const box = $('rCadLay'); if (!box) return; box.hidden = !isCad(); if (!isCad()) return;
  const L = cad.layers.map((l, i) => ({l, i})).filter(o => o.l.n > 0).sort((a, b) => (b.l.hv - a.l.hv) || (b.l.n - a.l.n)).slice(0, 60);
  $('rCadLayL').innerHTML = L.map(({l, i}) => `<label style="display:flex;gap:6px;align-items:center;font-size:13px;margin:2px 0"><input type="checkbox" data-cl="${i}"${cad.hide.has(i) ? '' : ' checked'} style="width:auto;min-height:0"><i style="width:10px;height:10px;border-radius:2px;flex:none;background:${l.css}"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.name)}</span></label>`).join('');
}

// มาตราส่วนแบบ: 1 pt = 0.35278 มม. บนกระดาษ, รูปถูกเรนเดอร์ที่ rs พิกเซลต่อ pt
const PT_MM = 25.4 / 72;
const curRatio = () => { const p = room().pdf; return p && p.rs ? Math.round(1000 * p.rs / (p.sc * PT_MM)) : 0; };
function pdfUI() { const has = !!((pdfImg || isCad()) && room().pdf); $('rPdfAdj').hidden = !has; $('rPdfRatioRow').hidden = $('rPdfMoveRow').hidden = isCad(); cadLayerUI(); if (has && document.activeElement !== $('rRatio')) { const n = curRatio(); $('rRatio').value = n || ''; $('rRatioSel').value = [...$('rRatioSel').options].some(o => +o.value === n) ? String(n) : (n ? 'custom' : ''); } }
function scalePdf(k) {   // ขยาย/ย่อแบบรอบจุดกลางจอ
  const r = room(), p = r.pdf; if (!p) return;
  const wcx = (cv.clientWidth / 2 - view.ox) / view.s, wcz = (cv.clientHeight / 2 - view.oy) / view.s, pxx = wcx * p.sc + p.ox, pxz = wcz * p.sc + p.oy;
  p.sc *= k; p.ox = pxx - wcx * p.sc; p.oy = pxz - wcz * p.sc; p.cal = 1; save(); draw(); pdfUI();
}
$('rPdfS').addEventListener('click', () => scalePdf(1 / 1.02)); $('rPdfL').addEventListener('click', () => scalePdf(1.02));
$('rPdfS5').addEventListener('click', () => scalePdf(1 / 1.1)); $('rPdfL5').addEventListener('click', () => scalePdf(1.1));
$('rRatioSel').addEventListener('change', e => { const v = e.target.value; if (v === 'custom') { $('rRatio').focus(); return; } if (v) { $('rRatio').value = v; $('rRatioGo').click(); } });
$('rRatioGo').addEventListener('click', () => { const p = room().pdf, N = +$('rRatio').value; if (!p || !p.rs || !(N > 0)) return;
  scalePdf((1000 * p.rs / (N * PT_MM)) / p.sc); $('rHint').textContent = `ตั้งมาตราส่วนแบบเป็น 1:${N} แล้ว ใช้ได้เมื่อ PDF เป็นขนาดกระดาษจริงของแบบ ถ้ายังไม่ตรงให้ใช้ "ตั้งสเกล" หรือปุ่มย่อ/ขยาย`; });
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
  try { page.cleanup(); } catch (e) {}
  pdfImg = c; const r = room(); pdfRS = sc;
  if (!r.pdf || r.pdf.w !== c.width || r.pdf.page !== n) {
    const keep = r.pdf && r.pdf.w === c.width ? r.pdf : null;
    r.pdf = keep || {sc: c.width / 30, ox: c.width * 0.1, oy: c.height * 0.1, w: c.width};
    r.pdf.page = n;
  }
  r.pdf.rs = sc; vecCache = null; pdfUI();
  if (!r.pdf.cal) { try { const N = await autoScale(); if (N) { $('rRatio').value = N; $('rRatioGo').click(); $('rDetMsg').textContent = `อ่านมาตราส่วนจากแบบได้ 1:${N} ตั้งให้แล้ว ถ้าไม่ตรงเลือกใหม่ได้`; } } catch (e) {} }
  save(); fit();
  $('rHint').textContent = r.pdf.cal ? 'โหลดแบบแล้ว ใช้สเกลเดิมที่ตั้งไว้' : 'โหลดแบบแล้ว ขั้นต่อไป: กด "ตั้งสเกล" แตะหัว-ท้ายเส้นบอกระยะในแบบ แล้วใส่ระยะจริง';
}
// ---------- แถบเครื่องมือแบบโปรแกรม CAD ----------
function rTab(k) { if (!document.querySelector(`[data-rp="${k}"]`)) k = 'draw'; document.querySelectorAll('[data-rtab]').forEach(b => b.setAttribute('aria-selected', b.dataset.rtab === k)); document.querySelectorAll('[data-rp]').forEach(p => { p.hidden = p.dataset.rp !== k; }); try { localStorage.setItem('af_rtab', k); } catch (e) {} }
document.querySelectorAll('[data-rtab]').forEach(b => b.addEventListener('click', () => rTab(b.dataset.rtab)));
{ let k = 'draw'; try { k = localStorage.getItem('af_rtab') || 'draw'; } catch (e) {} rTab(k); }
$('rRunQ').addEventListener('click', () => $('rRun').click());
// ---------- แก้ไขแบบเต็มจอ ----------
function setFull(on) { const c = document.querySelector('.pn.cad'); if (!c) return; c.classList.toggle('cadfs', on); document.body.classList.toggle('cadfs-on', on);
  const b = $('rFull'); b.setAttribute('aria-pressed', on); b.querySelector('span').textContent = on ? 'ออกเต็มจอ' : 'เต็มจอ'; $('rFullSh').setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5');
  try { if (on && c.requestFullscreen && !document.fullscreenElement) c.requestFullscreen().catch(() => {}); else if (on && c.webkitRequestFullscreen && !document.webkitFullscreenElement) c.webkitRequestFullscreen(); else if (!on && (document.fullscreenElement || document.webkitFullscreenElement)) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
  requestAnimationFrame(() => { sizeCanvas(); fit(); }); }
$('rFull').addEventListener('click', () => setFull(!document.querySelector('.pn.cad.cadfs')));
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => { if (!(document.fullscreenElement || document.webkitFullscreenElement) && document.querySelector('.pn.cad.cadfs')) setFull(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.pn.cad.cadfs') && !document.fullscreenElement) setFull(false); });
window.addEventListener('resize', () => { if (document.querySelector('.pn.cad.cadfs')) { sizeCanvas(); draw(); } });
$('rDust').addEventListener('click', () => { dustOn = !dustOn; try { localStorage.setItem('af_dust', dustOn ? '1' : '0'); } catch (e) {} const r = room();
  if (dustOn && dustT(r).particles && !r.items.some(i => i.t === 'dust') && !isLocked()) { const n = dustAuto(r); if (n) { save(); $('rHint').textContent = `วางจุดวัดฝุ่น ${n} จุดแบบสมมติ (เส้นประ) ลากย้ายให้ตรงจุดที่วัดจริง`; } }
  if (!dustOn && sel && sel.t === 'dust') { sel = null; props(); } dustUI(); draw(); });
$('rDustCut').addEventListener('change', e => { const r = room(); r.dustEst = Object.assign({cuts: [0.5, 0.8, 0.9]}, r.dustEst, {show: +e.target.value}); save(); dustUI(); draw(); });
$('rDustSz').addEventListener('change', e => { dustSz = e.target.value; try { localStorage.setItem('af_dsz', dustSz); } catch (x) {} dustUI(); draw(); if (sel && sel.t === 'dust') props(); });
$('rDustAuto').addEventListener('click', () => { if (isLocked()) return lockBlocked(); const r = room(); if (r.items.some(i => i.t === 'dust' && !i.est) && !confirm('มีจุดวัดที่จัดตำแหน่งแล้ว จะวางใหม่ทั้งหมดแบบสมมติหรือไม่?')) return; const n = dustAuto(r); dustOn = true; try { localStorage.setItem('af_dust', '1'); } catch (e) {} save(); dustUI(); draw(); $('rHint').textContent = n ? `วางจุดวัดฝุ่น ${n} จุดแล้ว (ตำแหน่งสมมติ)` : 'ไม่มีผลวัดฝุ่นในโปรเจกต์'; });
$('rLock').addEventListener('click', () => { const r = room(); r.locked = !r.locked; if (r.locked) { setTool('sel'); ghost = null; } $('rHint').textContent = r.locked ? 'ล็อกผังแล้ว: ซูม เลื่อน แตะดูคุณสมบัติ และจำลองได้ แต่แก้ไขไม่ได้ · กดบันทึกโปรเจกต์เพื่อให้ล็อกติดไปด้วย' : 'ปลดล็อกแล้ว แก้ไขผังได้ตามปกติ';
  AF.changed(); props(); lockUI(); draw(); });
$('rAutoD').checked = autoOn; $('rAutoD').addEventListener('change', e => { autoOn = e.target.checked; try { localStorage.setItem('af_autod', autoOn ? '1' : '0'); } catch (x) {} autoSig = {r: room(), m: autoState(room())}; });
$('rDuctJoin').addEventListener('click', () => { const r = room(); if (!r.items.some(i => i.t === 'duct') && !(r.items.some(i => i.t === 'fan') && r.items.some(ductable))) { $('rHint').textContent = 'วางเครื่องส่งลมกับหน้ากากก่อน แล้วกดอีกครั้ง ระบบจะวางท่อให้'; return; } const n0 = r.items.filter(i => i.t === 'duct').length, st = ductJoin(r); st.flex += autoDuct(r); orientFromFans(r); autoSig = {r, m: autoState(r)};
  save(); draw(); props(); $('rHint').textContent = `ต่อท่อแล้ว: ต่อเข้าข้างท่อ (สามทาง) ${st.tee} · ต่อตรง ${st.merge} · ข้องอ ${st.elbow} จุด · ท่ออ่อนเข้าหน้ากาก ${st.flex} ชุด · ลบท่อลอย ${st.removed} · ปรับระดับท้องท่อให้เท่ากันทั้งกลุ่ม · เหลือท่อ ${r.items.filter(i => i.t === 'duct').length} จาก ${n0} แนว ข้องอทั้งหมดเป็นแบบโค้งรัศมี เปลี่ยนชนิดได้ที่คุณสมบัติท่อ (กด ↶ เพื่อยกเลิก)`; });
document.addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') || e.ctrlKey || e.metaKey) return;
  const map = {Escape: 'sel', v: 'sel', w: 'wall', d: 'duct', s: 'sup', r: 'ret', f: 'fan'}; const t = map[e.key]; if (t) { if (t === 'sel' && ductPts) { ductPts = null; ductBar(); } setTool(t); } });
$('rPdf').addEventListener('change', async e => {
  rTab('pdf');
  const f = e.target.files[0]; if (!f) return;
  cad = null; cadOv = null; cadLayerUI();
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
$('rCad').addEventListener('change', async e => {
  rTab('pdf'); const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!/\.(dwg|dxf)$/i.test(f.name)) { $('rHint').textContent = 'รองรับไฟล์ .dwg และ .dxf'; return; }
  const say = t => { $('rHint').textContent = t; const m = $('rDetMsg'); if (m) m.textContent = t; };
  say(`กำลังเปิด ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`); const t0 = Date.now();
  let w;
  try {
    const buf = await f.arrayBuffer(); w = new Worker('cad-worker.js?v=' + VER, {type: 'module'});
    const out = await new Promise((ok, no) => { w.onmessage = ev => { const d = ev.data; if (d.prog) say(d.prog); else if (d.ok) ok(d.ok); else no(new Error(d.err || 'อ่านไม่ได้')); };
      w.onerror = ev => no(new Error(ev.message || 'ตัวอ่าน DWG ทำงานไม่ได้ในเบราว์เซอร์นี้')); w.postMessage({buf, name: f.name}, [buf]); });
    pdfImg = null; pdfDoc = null; $('rPage').hidden = true; detected = null; $('rDetOpts').hidden = true;
    cad = out; cadPrep();
    const r = room(), F = cad.focus || cad.main;
    if (!(r.pdf && r.pdf.cad && (r.pdf.name === f.name || r.pdf.roomSet))) r.pdf = {cad: 1, sc: 1000, rs: 1, cal: 1, page: 1, name: f.name, ox: (F.x0 + F.x1) / 2 - r.W * 500, oy: (F.y0 + F.y1) / 2 - r.L * 500};
    r.pdf.name = f.name; vecCache = null; pdfUI(); save(); fit();
    const nd = cad.layers.filter(l => /duct/i.test(l.name) && l.n).length, nk = k => cad.objs.filter(o => cadKind(cad.layers[o.l].name) === k).length;
    say(`เปิดแบบ DWG แล้ว (${Math.round((Date.now() - t0) / 1000)} วินาที): ${cad.layers.length} เลเยอร์ · เลเยอร์ท่อลม ${nd} · หน้ากากจ่าย ${nk('sup')} · ลมกลับ ${nk('ret')} · ลมดูดทิ้ง ${nk('exh')} ทั้งแบบ ` +
      `ขั้นต่อไป: ซูมไปที่ห้องที่ต้องการ แล้วกด "หากรอบห้องจากแบบ" (หรือใช้เครื่องมือห้องลากกรอบ) จากนั้นกด "อ่านแบบอัตโนมัติ"`);
  } catch (err) { say('เปิดไฟล์ DWG ไม่ได้: ' + (err && err.message || err)); }
  finally { try { w && w.terminate(); } catch (e) {} }
});
document.addEventListener('change', e => { const i = e.target.dataset && e.target.dataset.cl; if (i == null || !cad) return; if (e.target.checked) cad.hide.delete(+i); else cad.hide.add(+i); cadOv = null; vecCache = null; draw(); });
// ---------- อ่านแบบ PDF อัตโนมัติ (เฉพาะ PDF แบบเวกเตอร์จาก CAD) ----------
let detected = null, vecCache = null, symLib = [], teach = null;
// ดึงเส้น สี่เหลี่ยม วงกลม และตัวอักษร เป็นพิกัดเมตรตามมาตราส่วนปัจจุบัน
async function extractVec() {
  if (isCad()) return cadVec();
  const p = room().pdf, pg = +$('rPage').value || 1;
  const key = `${pg}|${p.sc}|${p.ox}|${p.oy}|${p.rs}`; if (vecCache && vecCache.key === key) return vecCache;
  const page = await pdfDoc.getPage(pg), vp = page.getViewport({scale: p.rs}), OPS = pdfjsLib.OPS, U = pdfjsLib.Util;
  const ol = await page.getOperatorList(), tc = await page.getTextContent();
  const toW = (x, y) => { const q = U.applyTransform([x, y], vp.transform); return [(q[0] - p.ox) / p.sc, (q[1] - p.oy) / p.sc]; };
  // เส้นสั้นกว่า ~0.5 pt บนกระดาษ (จุด/เส้นเสีย/ลายแรเงา) ไม่ใช้ในการอ่านแบบ ตัดทิ้งเพื่อลดหน่วยความจำบนมือถือ
  // เก็บสีเส้นของแต่ละเส้น (แยกท่อลมออกจากผนัง/เส้นสถาปัตย์ที่มักเป็นสีเทา)
  const styles = [], sidOf = {}, sty = c => { const k = c.join(','); if (sidOf[k] == null) { sidOf[k] = styles.length; styles.push({k, c: c.slice(), n: 0, L: 0}); } return sidOf[k]; };
  let sid = sty([0, 0, 0]);
  const tiny = 0.5 * p.rs / p.sc, sg = (a, b, c, d) => { const L = Math.abs(c - a) + Math.abs(d - b); if (L > tiny) { segs.push([a, b, c, d, sid]); styles[sid].n++; styles[sid].L += L; } };
  const segs = [], rects = [], circles = []; let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
  const T = (x, y) => toW(...U.applyTransform([x, y], ctm));
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.save) stack.push([ctm.slice(), sid]); else if (fn === OPS.restore) { const q = stack.pop(); if (q) [ctm, sid] = q; else ctm = [1, 0, 0, 1, 0, 0]; }
    else if (fn === OPS.setStrokeRGBColor) sid = sty([a[0], a[1], a[2]].map(v => Math.round(+v)));
    else if (fn === OPS.setStrokeGray) sid = sty([0, 0, 0].map(() => Math.round(+a[0] * (a[0] <= 1 ? 255 : 1))));
    else if (fn === OPS.transform) ctm = U.transform(ctm, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push([ctm.slice(), sid]); if (a && a[0]) ctm = U.transform(ctm, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { const q = stack.pop(); if (q) [ctm, sid] = q; }
    else if (fn === OPS.constructPath) {
      const ops = a[0], co = a[1]; let k = 0, cur = null, start = null, poly = [], curv = [], nCurve = 0;
      const flush = () => {
        const q2 = []; for (const q of poly) if (!q2.length || Math.hypot(q[0] - q2[q2.length - 1][0], q[1] - q2[q2.length - 1][1]) > 1e-3) q2.push(q);
        if (q2.length > 1 && Math.hypot(q2[0][0] - q2[q2.length - 1][0], q2[0][1] - q2[q2.length - 1][1]) < 1e-3) q2.pop();
        if (q2.length >= 4 && q2.length <= 12) { const xs = q2.map(q => q[0]), zs = q2.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), e = Math.max(0.005, 0.02 * Math.max(x1 - x0, z1 - z0));
          if (x1 - x0 > 0.03 && z1 - z0 > 0.03 && q2.every((q, i) => { const n = q2[(i + 1) % q2.length]; return Math.abs(q[0] - n[0]) < e || Math.abs(q[1] - n[1]) < e; }) && q2.every(q => (Math.abs(q[0] - x0) < e || Math.abs(q[0] - x1) < e) || (Math.abs(q[1] - z0) < e || Math.abs(q[1] - z1) < e))) rects.push([x0, z0, x1, z1]); }
        if (nCurve >= 3 && curv.length) { const xs = curv.map(q => q[0]), zs = curv.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
          if (Math.abs((x1 - x0) - (z1 - z0)) < 0.15 * (x1 - x0 + 1e-6)) circles.push([x0, z0, x1, z1]); }
        poly = []; curv = []; nCurve = 0; };
      for (const op of ops) {
        if (op === OPS.moveTo) { flush(); cur = T(co[k], co[k + 1]); start = cur; poly = [cur]; curv = [cur]; k += 2; }
        else if (op === OPS.lineTo) { const n = T(co[k], co[k + 1]); if (cur) sg(cur[0], cur[1], n[0], n[1]); cur = n; poly.push(n); k += 2; }
        else if (op === OPS.curveTo) { const n = T(co[k + 4], co[k + 5]); curv.push(T(co[k], co[k + 1]), T(co[k + 2], co[k + 3]), n); cur = n; poly = []; nCurve++; k += 6; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { const n = T(co[k + 2], co[k + 3]); curv.push(T(co[k], co[k + 1]), n); cur = n; poly = []; nCurve++; k += 4; }
        else if (op === OPS.closePath) { if (cur && start) { if (poly.length) sg(cur[0], cur[1], start[0], start[1]); poly.push(start); } flush(); cur = start; }
        else if (op === OPS.rectangle) { const x = co[k], y = co[k + 1], w = co[k + 2], h = co[k + 3], c1 = T(x, y), c2 = T(x + w, y), c3 = T(x + w, y + h), c4 = T(x, y + h);
          sg(...c1, ...c2); sg(...c2, ...c3); sg(...c3, ...c4); sg(...c4, ...c1); if (Math.abs(c3[0] - c1[0]) > tiny && Math.abs(c3[1] - c1[1]) > tiny) rects.push([Math.min(c1[0], c3[0]), Math.min(c1[1], c3[1]), Math.max(c1[0], c3[0]), Math.max(c1[1], c3[1])]); k += 4; }
      }
      flush();
    }
  }
  try { page.cleanup(); } catch (e) {}
  const texts = tc.items.filter(t => t.str && t.str.trim()).map(t => { const q = toW(t.transform[4], t.transform[5]); return {s: t.str.trim(), x: q[0], z: q[1]}; });
  const pw = vp.width / p.sc, ph = vp.height / p.sc, o = {x: -p.ox / p.sc, z: -p.oy / p.sc};
  // ดัชนีเชิงพื้นที่ของเส้น (ช่อง 0.5 ม.) ให้ค้นหาเร็วในแบบที่มีเส้นนับแสน
  const G = 0.5, grid = new Map();
  segs.forEach((s, i) => { const L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (L > 6) return; const gx = Math.floor((s[0] + s[2]) / 2 / G), gz = Math.floor((s[1] + s[3]) / 2 / G), k = gx + ',' + gz; (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const near = (x0, z0, x1, z1) => { const out = []; for (let gx = Math.floor(x0 / G) - 1; gx <= Math.floor(x1 / G) + 1; gx++) for (let gz = Math.floor(z0 / G) - 1; gz <= Math.floor(z1 / G) + 1; gz++) { const L = grid.get(gx + ',' + gz); if (L) for (const i of L) out.push(segs[i]); } return out; };
  return vecCache = {key, segs, rects, circles, texts, near, styles, page: {x0: o.x, z0: o.z, x1: o.x + pw, z1: o.z + ph}};
}
// ลายเส้นภายในกรอบ (normalize 0..1) ใช้จับคู่สัญลักษณ์
function innerSegs(V, x0, z0, x1, z1) {
  const w = x1 - x0, d = z1 - z0, m = 0.02 * Math.max(w, d), out = [];
  for (const s of V.near(x0, z0, x1, z1)) { if (Math.min(s[0], s[2]) < x0 - m || Math.max(s[0], s[2]) > x1 + m || Math.min(s[1], s[3]) < z0 - m || Math.max(s[1], s[3]) > z1 + m) continue;
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (L < 0.12 * Math.min(w, d)) continue;
    const u = [(s[0] - x0) / w, (s[1] - z0) / d, (s[2] - x0) / w, (s[3] - z0) / d];
    const onEdge = (Math.abs(u[0] - u[2]) < 0.03 && (u[0] < 0.03 || u[0] > 0.97)) || (Math.abs(u[1] - u[3]) < 0.03 && (u[1] < 0.03 || u[1] > 0.97)); if (!onEdge) out.push(u); }
  return out;
}
// เทียบลายเส้นภายในสัญลักษณ์ (ลองหมุน/กลับด้านครบ 8 แบบ เพราะในแบบอาจวางหมุนไว้) เน้นว่าลายของแม่แบบพบครบไหม เส้นอื่นทับได้บ้าง
const D8 = [(u, v) => [u, v], (u, v) => [1 - u, v], (u, v) => [u, 1 - v], (u, v) => [1 - u, 1 - v], (u, v) => [v, u], (u, v) => [1 - v, u], (u, v) => [v, 1 - u], (u, v) => [1 - v, 1 - u]];
const segMatch = (A, B) => { const t = 0.09, m = (a, b) => (Math.hypot(a[0] - b[0], a[1] - b[1]) < t && Math.hypot(a[2] - b[2], a[3] - b[3]) < t) || (Math.hypot(a[0] - b[2], a[1] - b[3]) < t && Math.hypot(a[2] - b[0], a[3] - b[1]) < t);
  if (!A.length && !B.length) return 1; if (!A.length || !B.length) return 0; let best = 0;
  for (const f of D8) { const A2 = A.map(a => [...f(a[0], a[1]), ...f(a[2], a[3])]); let hit = 0; for (const a of A2) if (B.some(b => m(a, b))) hit++; let hit2 = 0; for (const b of B) if (A2.some(a => m(a, b))) hit2++;
    best = Math.max(best, 0.75 * hit / A.length + 0.25 * hit2 / B.length); } return best; };
async function loadSymbols() { try { if (!AF.sb) return; const {data} = await AF.sb.from('airflow_symbols').select('id,name,type,kind,shape,w,d,segs,cfm,created_by').order('created_at'); symLib = data || []; symUI(); } catch (e) {} }
const canDelSym = s => { const me = AF.ME; return !AF.sb || !s.id || (me && (me.mgr || s.created_by === me.id)); };
function symUI() { const el = $('rSymList'); if (!el) return; el.innerHTML = symLib.length ? symLib.map(s => `<span class="chip">${esc(s.name)} · ${{sup: 'หัวจ่าย', ret: 'ลมกลับ', exh: 'EA', ignore: 'ข้าม'}[s.type]} ${f1(s.w * 1000, 0)}×${f1(s.d * 1000, 0)}${canDelSym(s) ? `<button data-symdel="${esc(s.id)}" aria-label="ลบ">×</button>` : ''}</span>`).join('') : '<span class="note">ยังไม่มีสัญลักษณ์ที่สอนไว้</span>'; }
// หาสัญลักษณ์ทุกตัวที่มีรูปทรงตรงกับแม่แบบ
function matchSymbols(V, sym, area) {
  const res = [], list = sym.shape === 'circle' ? V.circles : V.rects;
  for (const [x0, z0, x1, z1] of list) { const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (area && !(cx > area.x0 && cx < area.x1 && cz > area.z0 && cz < area.z1)) continue;
    const ok = (Math.abs(w - sym.w) < 0.1 * sym.w + 0.02 && Math.abs(d - sym.d) < 0.1 * sym.d + 0.02) || (Math.abs(w - sym.d) < 0.1 * sym.d + 0.02 && Math.abs(d - sym.w) < 0.1 * sym.w + 0.02); if (!ok) continue;
    if (sym.shape === 'rect' && segMatch(sym.segs || [], innerSegs(V, x0, z0, x1, z1)) < 0.65) continue;
    if (!res.some(o => Math.hypot(o.x - cx, o.z - cz) < 0.08)) res.push({x: cx, z: cz, w, d}); }
  return res;
}
// ---------- อ่านแนวท่อลมจากแบบ (ท่อเขียนเป็นเส้นคู่ขนาน ระยะห่าง = ความกว้างท่อ) ----------
const isGrey = c => Math.abs(c[0] - c[1]) < 14 && Math.abs(c[1] - c[2]) < 14;
function ductRuns(V, sids, box, skip) {
  const tol = 0.02, L = [];
  for (const sg of V.segs) { if (sids && !sids.includes(sg[4])) continue; const hz = Math.abs(sg[1] - sg[3]) < tol, vt = Math.abs(sg[0] - sg[2]) < tol; if (hz === vt) continue;
    const a = hz ? Math.min(sg[0], sg[2]) : Math.min(sg[1], sg[3]), b = hz ? Math.max(sg[0], sg[2]) : Math.max(sg[1], sg[3]); if (b - a < 0.015) continue;   // รวมเส้นประ (ท่อเหนือฝ้ามักเขียนเป็นเส้นประ)
    const c = hz ? (sg[1] + sg[3]) / 2 : (sg[0] + sg[2]) / 2; if (box && (hz ? c < box.z0 || c > box.z1 || b < box.x0 || a > box.x1 : c < box.x0 || c > box.x1 || b < box.z0 || a > box.z1)) continue; L.push({h: hz ? 1 : 0, c, a, b}); }
  L.sort((p, q) => p.h - q.h || p.c - q.c || p.a - q.a);
  const M = []; for (const l of L) { let m = null; for (let n = M.length - 1; n >= 0 && n >= M.length - 6; n--) { const o = M[n]; if (o.h === l.h && Math.abs(o.c - l.c) < tol && l.a <= o.b + 0.9) { m = o; break; } } if (m) m.b = Math.max(m.b, l.b); else M.push(Object.assign({}, l)); }
  const E = M.filter(l => l.b - l.a >= 0.8), runs = [];
  for (const h of [1, 0]) { const G = E.filter(l => l.h === h).sort((p, q) => p.c - q.c), cand = [];
    for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) { const A = G[i], B = G[j], sep = B.c - A.c; if (sep < 0.14) continue; if (sep > 2.4) break;
      const a = Math.max(A.a, B.a), b = Math.min(A.b, B.b), ov = b - a; if (ov < 0.4 || ov < 0.55 * Math.min(A.b - A.a, B.b - B.a)) continue; cand.push({A, B, sep, a, b, q: ov / Math.max(A.b - A.a, B.b - B.a) + Math.min(0.3, ov / 20) - sep * 0.05}); }
    // คู่ที่ดีที่สุดก่อน: เส้นสองข้างยาวเท่ากันตลอดแนว (ขอบท่อจริง) ดีกว่าเส้นสั้นที่บังเอิญขนาน
    cand.sort((p, q) => q.q - p.q);
    for (const cd of cand) { const used = l => (l.used || []).some(([u0, u1]) => Math.min(u1, cd.b) - Math.max(u0, cd.a) > 0.2); if (used(cd.A) || used(cd.B)) continue;
      // ตาราง/ช่องตัวอักษร: มีเส้นขนานระยะเท่ากันต่อเป็นขั้นบันได (ไม่ใช่ท่อ)
      const lad = l => G.some(o => o !== cd.A && o !== cd.B && Math.abs(Math.abs(o.c - l.c) - cd.sep) < 0.03 && Math.min(o.b, cd.b) - Math.max(o.a, cd.a) > 0.5 * (cd.b - cd.a) && (l === cd.A ? o.c < l.c : o.c > l.c));
      if (lad(cd.A) || lad(cd.B)) continue;
      // ถ้ามีเส้นขนานอีกเส้นอยู่ระหว่างกลางเกือบทั้งช่วง ไม่ใช่ท่อเดียว (ข้ามไป)
      if (G.some(l => l !== cd.A && l !== cd.B && l.c > cd.A.c + 0.03 && l.c < cd.B.c - 0.03 && Math.min(l.b, cd.b) - Math.max(l.a, cd.a) > 0.8 * (cd.b - cd.a))) continue;
      (cd.A.used = cd.A.used || []).push([cd.a, cd.b]); (cd.B.used = cd.B.used || []).push([cd.a, cd.b]); runs.push({h, c: (cd.A.c + cd.B.c) / 2, a: cd.a, b: cd.b, w: cd.sep}); } }
  // ต่อช่วงท่อแนวเดียวกันที่ขาดเพราะป้าย/ข้อต่อ
  runs.sort((p, q) => p.h - q.h || p.c - q.c || p.a - q.a); const R = [];
  for (const u of runs) { const m = R.find(o => o.h === u.h && Math.abs(o.c - u.c) < 0.05 && Math.abs(o.w - u.w) < 0.06 && u.a <= o.b + Math.max(0.8, u.w * 1.5) && u.b >= o.a - 0.05); if (m) { m.a = Math.min(m.a, u.a); m.b = Math.max(m.b, u.b); } else R.push(Object.assign({}, u)); }
  // เส้นคู่ที่จริง ๆ คือขอบของหน้ากาก/FFU ที่เรียงกัน (ไม่ใช่ท่อ): ขอบเส้นทับขอบหน้ากากเกิน 40% ของความยาว
  const edgeCov = u => { let cov = 0; for (const o of skip || []) { const ow = o.w || 0.6, od = o.d || 0.6;
      for (const e of [u.c - u.w / 2, u.c + u.w / 2]) { const oc = u.h ? [o.z - od / 2, o.z + od / 2] : [o.x - ow / 2, o.x + ow / 2]; if (!oc.some(v => Math.abs(v - e) < 0.06)) continue;
        const lo = u.h ? o.x - ow / 2 : o.z - od / 2, hi = u.h ? o.x + ow / 2 : o.z + od / 2; cov += Math.max(0, Math.min(hi, u.b) - Math.max(lo, u.a)); } } return cov; };
  return R.filter(u => u.b - u.a >= Math.max(1.0, 1.5 * u.w) && edgeCov(u) < 0.4 * (u.b - u.a) && !(skip || []).some(o => { const mx = u.h ? (u.a + u.b) / 2 : u.c, mz = u.h ? u.c : (u.a + u.b) / 2; return Math.abs(mx - o.x) < (o.w || 0.6) / 2 + 0.05 && Math.abs(mz - o.z) < (o.d || 0.6) / 2 + 0.05 && u.b - u.a < Math.max(o.w || 0.6, o.d || 0.6) + 0.3; }));
}
function ductChains(R) {
  const end = (u, e) => u.h ? [e ? u.b : u.a, u.c] : [u.c, e ? u.b : u.a], links = [];
  for (const A of R) if (A.h) for (const B of R) { if (B.h || Math.abs(A.w - B.w) > 0.06) continue; const X = [B.c, A.c], tA = B.w / 2 + 0.35, tB = A.w / 2 + 0.35;
    const eA = Math.abs(X[0] - A.a) < tA ? 0 : Math.abs(X[0] - A.b) < tA ? 1 : -1, eB = Math.abs(X[1] - B.a) < tB ? 0 : Math.abs(X[1] - B.b) < tB ? 1 : -1; if (eA < 0 || eB < 0) continue;
    links.push({A, eA, B, eB, X, d: Math.abs(X[0] - (eA ? A.b : A.a)) + Math.abs(X[1] - (eB ? B.b : B.a))}); }
  links.sort((p, q) => p.d - q.d); const slot = new Map(), key = (u, e) => R.indexOf(u) * 2 + e;
  for (const l of links) { const ka = key(l.A, l.eA), kb = key(l.B, l.eB); if (slot.has(ka) || slot.has(kb)) continue; slot.set(ka, {u: l.B, e: l.eB, X: l.X}); slot.set(kb, {u: l.A, e: l.eA, X: l.X}); }
  const seen = new Set(), out = [];
  const walk = (u, eIn) => { const pts = [end(u, eIn)]; let cur = u, e = eIn; seen.add(cur);
    for (let g = 0; g < 200; g++) { const nx = slot.get(key(cur, 1 - e)); if (!nx || seen.has(nx.u)) { pts.push(end(cur, 1 - e)); break; } pts.push(nx.X); cur = nx.u; e = nx.e; seen.add(cur); }
    return {pts, w: u.w}; };
  for (const u of R) { if (seen.has(u)) continue; const f0 = !slot.has(key(u, 0)), f1 = !slot.has(key(u, 1)); if (f0 || f1) out.push(walk(u, f0 ? 0 : 1)); }
  for (const u of R) if (!seen.has(u)) out.push(walk(u, 0));
  return out;
}
// ท่อแยกที่ตัดผ่านท่อที่ใหญ่กว่า (ข้อต่อสามทาง): แยกเป็น 2 ช่วง ให้แต่ละช่วงไหลออกจากจุดต่อ
function splitTees(ch) {
  const out = []; let q = ch.slice();
  while (q.length) { const c = q.shift(); let done = false;
    for (let n = 1; n < c.pts.length && !done; n++) { const [a, b] = [c.pts[n - 1], c.pts[n]], hor = Math.abs(a[1] - b[1]) < 0.01;
      for (const o of ch) { if (o === c || o.w < c.w - 0.06) continue;
        for (let m = 1; m < o.pts.length; m++) { const [p1, p2] = [o.pts[m - 1], o.pts[m]], oh = Math.abs(p1[1] - p2[1]) < 0.01; if (oh === hor) continue;
          const X = hor ? [p1[0], a[1]] : [a[0], p1[1]], along = hor ? X[0] : X[1], lo = Math.min(hor ? a[0] : a[1], hor ? b[0] : b[1]), hi = Math.max(hor ? a[0] : a[1], hor ? b[0] : b[1]);
          const olo = Math.min(oh ? p1[0] : p1[1], oh ? p2[0] : p2[1]), ohi = Math.max(oh ? p1[0] : p1[1], oh ? p2[0] : p2[1]), oc = oh ? X[0] : X[1];
          if (along > lo + c.w && along < hi - c.w && oc >= olo - o.w / 2 && oc <= ohi + o.w / 2) {
            q.unshift({pts: [...c.pts.slice(0, n), X], w: c.w}, {pts: [X, ...c.pts.slice(n)], w: c.w}); done = true; break; } }
        if (done) break; } }
    if (!done) out.push(c); }
  return out;
}
const segPt = (p, a, b) => segDist({x: p[0], z: p[1]}, {x1: a[0], z1: a[1], x2: b[0], z2: b[1]}).d;
function detectDucts(V, r, terms, colKey, opt) {
  const box = {x0: -0.3, z0: -0.3, x1: r.W + 0.3, z1: r.L + 0.3}, st = V.styles || [];
  let sids = null, used = null;
  if (colKey) { sids = st.map((o, i) => o.k === colKey ? i : -1).filter(i => i >= 0); used = colKey; }
  else { let best = null; const pool = st.map((o, i) => [o, i]).filter(([o]) => o.n >= 4 && !(o.c[0] > 240 && o.c[1] > 240 && o.c[2] > 240));
    for (const [o, i] of pool) { const R = ductRuns(V, [i], box, terms), tot = R.reduce((a, u) => a + (u.b - u.a >= Math.max(1.5, 3 * u.w) ? u.b - u.a : 0), 0); if (!best || tot > best.tot) best = {tot, i, k: o.k}; }
    if (best && best.tot > 1) { sids = [best.i]; used = best.k; } }
  if (opt && opt.sids) { sids = opt.sids; used = null; }
  if (!sids) return {ducts: [], col: null};
  const ch = splitTees(ductChains(ductRuns(V, sids, box, terms))), RXT = /(KEA|KE|SA|RA|OA|FA|EA)?\s*(\d{2,4})\s*[xX×*]\s*(\d{2,4})/;
  const ducts = ch.map(c => { const W = Math.round(c.w * 1000 / 50) * 50, near = (p, t) => { for (let n = 1; n < c.pts.length; n++) if (segPt(p, c.pts[n - 1], c.pts[n]) < t) return true; return false; };
    let dk = null, dh = 0;
    for (const t of V.texts) { const m = t.s.toUpperCase().match(RXT); if (!m || (opt && opt.dk && !m[1]) || !near([t.x, t.z], Math.max(1.5, c.w * 2))) continue; const a = +m[2], b = +m[3];
      if (Math.abs(a - W) <= 80) dh = b; else if (Math.abs(b - W) <= 80) dh = a; else continue; if (m[1]) dk = {KEA: 'kea', KE: 'kea', SA: 'sa', RA: 'ra', OA: 'oa', FA: 'oa', EA: 'ea'}[m[1]]; break; }
    if (opt && opt.dk) dk = opt.dk;
    const tm = terms.filter(o => near([o.x, o.z], c.w / 2 + 0.6)), vote = {sa: 0, ra: 0, ea: 0}; tm.forEach(o => vote[o.type === 'sup' ? 'sa' : o.type === 'ret' ? 'ra' : 'ea']++);
    if (!dk) { const v = Object.entries(vote).sort((a, b) => b[1] - a[1])[0]; dk = v[1] ? v[0] : 'sa'; }
    const tk = {sa: 'sup', ra: 'ret', ea: 'exh'}[dk], mine = tm.filter(o => o.type === tk), cfm = Math.round(mine.reduce((a, o) => a + (+o.cfm || 0), 0));
    let pts = c.pts.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
    // ทิศลม: ลมจ่ายไหลไปหาหน้ากาก, ลมกลับ/ดูดทิ้งไหลจากหน้ากากออกไป
    const dEnd = q => Math.min(9, ...mine.map(o => Math.hypot(o.x - q[0], o.z - q[1]))); if (mine.length && dEnd(pts[0]) < dEnd(pts[pts.length - 1])) pts.reverse(); if (dk !== 'sa' && dk !== 'oa') pts.reverse();
    // ปลายท่อที่อยู่ตรงหน้ากาก: ต่อเข้าจุดกึ่งกลางหน้ากากพอดี
    for (const ei of [0, pts.length - 1]) { const q = pts[ei], o = mine.filter(o => Math.hypot(o.x - q[0], o.z - q[1]) < c.w / 2 + 0.6).sort((p1, p2) => Math.hypot(p1.x - q[0], p1.z - q[1]) - Math.hypot(p2.x - q[0], p2.z - q[1]))[0]; if (!o) continue;
      const nb = pts[ei === 0 ? 1 : ei - 1], hor = Math.abs(nb[1] - q[1]) < 0.01; if (hor) q[0] = o.x; else q[1] = o.z; if (Math.hypot(o.x - q[0], o.z - q[1]) > 0.05) { if (ei === 0) pts.unshift([o.x, o.z]); else pts.push([o.x, o.z]); } }
    return {dk, dw: W, dh: dh || Math.min(W, 400), hEst: !dh, cfm, pts}; }).filter(d => d.pts.length >= 2);
  // ปลายท่อที่ใกล้จุดต่อของท่ออื่น: ต่อให้ชนจุดต่อพอดี (ตามแนวท่อ)
  for (const d of ducts) for (const ei of [0, d.pts.length - 1]) { const q = d.pts[ei], nb = d.pts[ei ? ei - 1 : 1], hor = Math.abs(nb[1] - q[1]) < 0.01, t = d.dw / 2000 + 0.35;
    for (const o of ducts) { if (o === d) continue; const e2 = [o.pts[0], o.pts[o.pts.length - 1]].find(p => Math.hypot(p[0] - q[0], p[1] - q[1]) < t && (hor ? Math.abs(p[1] - q[1]) < 0.05 : Math.abs(p[0] - q[0]) < 0.05)); if (e2) { if (hor) q[0] = e2[0]; else q[1] = e2[1]; break; } } }
  // ท่อที่ไม่มีหน้ากากโดยตรง (ท่อหลัก): ลม = ผลรวมของท่อแยกที่ต่อเข้ามา และหันทิศให้ไหลไปหาท่อแยก
  const onD = (q, d) => { for (let n = 1; n < d.pts.length; n++) if (segPt(q, d.pts[n - 1], d.pts[n]) < d.dw / 2000 + 0.4) return true; return false; };
  for (let it = 0; it < 4; it++) for (const d of ducts) { if (d.cfm) continue; const br = ducts.filter(o => o !== d && o.dk === d.dk && o.cfm && (onD(o.pts[0], d) || onD(o.pts[o.pts.length - 1], d)));
    if (!br.length) continue; d.cfm = br.reduce((a, o) => a + o.cfm, 0); const cp = br.map(o => onD(o.pts[0], d) ? o.pts[0] : o.pts[o.pts.length - 1]);
    const far = q => cp.reduce((a, c) => a + Math.hypot(c[0] - q[0], c[1] - q[1]), 0); if ((far(d.pts[0]) < far(d.pts[d.pts.length - 1])) === (d.dk === 'sa' || d.dk === 'oa')) d.pts.reverse(); }
  for (const d of ducts) { let P = d.pts.map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.01), Q = [];
    // ท่อเดินตามแนวแกนเสมอ: ช่วงที่เฉียงแทรกจุดเลี้ยวมุมฉาก
    P.forEach((p, i) => { if (i && Math.abs(p[0] - P[i - 1][0]) > 0.01 && Math.abs(p[1] - P[i - 1][1]) > 0.01) Q.push([p[0], P[i - 1][1]]); Q.push(p); }); d.pts = Q; }
  return {ducts, col: used};
}
async function detectFromPdf() {
  const r = room(), p = r.pdf;
  if (isCad()) return detectFromCad();
  if (!pdfDoc || !p) { $('rHint').textContent = 'อัปโหลด PDF หรือ DWG ก่อน'; return; }
  if (!p.cal) { $('rHint').textContent = 'ตั้งมาตราส่วนก่อน (เลือก 1:N หรือกด "ตั้งสเกล") เพื่อให้ขนาดที่อ่านได้ถูกต้อง'; return; }
  $('rDetMsg').textContent = 'กำลังอ่านเส้นและตัวอักษรในแบบ…';
  const V = await extractVec(), {segs, rects, circles, texts} = V;
  if (segs.length < 20) { $('rDetMsg').textContent = 'แบบนี้ไม่มีเส้นแบบเวกเตอร์ (อาจเป็นไฟล์สแกน) ระบบอ่านอัตโนมัติไม่ได้ ใช้การแตะวางเองแทน'; return; }
  const inRoom = (x, z, m = 0.05) => x > -m && z > -m && x < r.W + m && z < r.L + m, area = {x0: -0.05, z0: -0.05, x1: r.W + 0.05, z1: r.L + 0.05};
  const RX = {sup: /(^|[^A-Z])(SA|SAD|SAG|SUPPLY|S\.A\.?)([^A-Z]|$)/i, ret: /(^|[^A-Z])(RA|RAG|RAD|RETURN|R\.A\.?)([^A-Z]|$)/i, exh: /(^|[^A-Z])(EA|EAG|EAD|EXH|EXHAUST|E\.A\.?)([^A-Z]|$)/i};
  const readCfm = s => { const lim = Math.max(1.0, Math.max(s.w, s.d) * 2.5), nearT = texts.map(t => ({t, dd: Math.hypot(t.x - s.x, t.z - s.z)})).filter(o => o.dd < lim).sort((a, b) => a.dd - b.dd);
    let type = null; for (const {t} of nearT) { for (const k of ['exh', 'ret', 'sup']) if (RX[k].test(t.s)) { type = k; break; } if (type) break; }
    let cfm = 0; for (const {t} of nearT) { const m1 = t.s.match(/(\d{2,5})\s*(CFM)/i), m2 = t.s.match(/(\d{2,4})\s*(L\/S|LPS)/i); if (m1) { cfm = +m1[1]; break; } if (m2) { cfm = Math.round(+m2[1] * 2.119); break; } }
    if (!cfm) for (const {t} of nearT) if (/^\d{2,4}$/.test(t.s) && +t.s >= 30 && +t.s <= 3000) { cfm = +t.s; break; }
    return {type, cfm}; };
  const out = [], taken = [], isTaken = (x, z) => taken.some(q => Math.hypot(q[0] - x, q[1] - z) < 0.1);
  // 1) คลังสัญลักษณ์ของบริษัทก่อน (แม่นที่สุด)
  for (const sym of symLib) for (const m of matchSymbols(V, sym, area)) { if (isTaken(m.x, m.z)) continue; taken.push([m.x, m.z]); if (sym.type === 'ignore') continue;
    const lab = readCfm(m); out.push({type: sym.type, kind: sym.kind, x: m.x, z: m.z, w: m.w, d: m.d, cfm: lab.cfm || +sym.cfm || 0, cfmLab: !!lab.cfm, round: sym.shape === 'circle', src: sym.name}); }
  // 2) เดาจากรูปทรงทั่วไป: สี่เหลี่ยมมีกากบาท
  const near = (a, b, t) => Math.hypot(a[0] - b[0], a[1] - b[1]) < t, cand = [];
  for (const [x0, z0, x1, z1] of rects) { const w = x1 - x0, d = z1 - z0; if (w < 0.12 || d < 0.12 || w > 1.9 || d > 1.9 || Math.max(w, d) / Math.min(w, d) > 2.2) continue;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; if (!inRoom(cx, cz) || isTaken(cx, cz)) continue;
    const tol = Math.max(0.03, 0.08 * Math.min(w, d)); let dg = 0;
    const loc = V.near(x0, z0, x1, z1); for (const [A, B] of [[[x0, z0], [x1, z1]], [[x1, z0], [x0, z1]]]) if (loc.some(sg => (near([sg[0], sg[1]], A, tol) && near([sg[2], sg[3]], B, tol)) || (near([sg[2], sg[3]], A, tol) && near([sg[0], sg[1]], B, tol)))) dg++;
    cand.push({x: cx, z: cz, w, d, dg}); }
  cand.sort((a, b) => b.w * b.d - a.w * a.d);
  for (const c of cand) { if (out.some(o => Math.hypot(o.x - c.x, o.z - c.z) < Math.max(0.1, Math.min(c.w, c.d) * 0.4))) continue;
    const lab = readCfm(c), type = lab.type || (c.dg === 2 ? 'sup' : c.dg === 1 ? 'ret' : null); if (!type) continue; out.push({type, x: c.x, z: c.z, w: c.w, d: c.d, cfm: lab.cfm}); }
  // 3) ผนัง: เส้นคู่ขนานแนวแกน ห่างกัน 8–30 ซม. ยาว ≥ 0.8 ม.
  const prevCol = detected && detected.dcol, D = detectDucts(V, r, out.concat(r.items.filter(i => ['sup', 'ret', 'exh'].includes(i.t)).map(i => ({type: i.t, x: i.x, z: i.z, w: i.w, d: i.d, cfm: i.t === 'sup' ? supCfm(i) : +i.cfm || 0}))), $('rDuctCol').value || (r.pdf && r.pdf.dcol) || prevCol || null);
  const dSid = (V.styles || []).findIndex(o => o.k === D.col);
  const walls = [], ax = segs.map(sg => { if (dSid >= 0 && sg[4] === dSid) return null; const hz = Math.abs(sg[1] - sg[3]) < 0.02, vt = Math.abs(sg[0] - sg[2]) < 0.02; if (!hz && !vt) return null; const L = hz ? Math.abs(sg[2] - sg[0]) : Math.abs(sg[3] - sg[1]); if (L < 0.8) return null;
    return hz ? {h: 1, c: (sg[1] + sg[3]) / 2, a: Math.min(sg[0], sg[2]), b: Math.max(sg[0], sg[2])} : {h: 0, c: (sg[0] + sg[2]) / 2, a: Math.min(sg[1], sg[3]), b: Math.max(sg[1], sg[3])}; }).filter(Boolean);
  for (let i = 0; i < ax.length; i++) for (let j = i + 1; j < ax.length; j++) { const A = ax[i], B = ax[j]; if (A.h !== B.h) continue; const g = Math.abs(A.c - B.c); if (g < 0.08 || g > 0.3) continue;
    const a = Math.max(A.a, B.a), b = Math.min(A.b, B.b); if (b - a < 0.8) continue; const c = (A.c + B.c) / 2;
    const w = A.h ? {x1: a, z1: c, x2: b, z2: c, th: g} : {x1: c, z1: a, x2: c, z2: b, th: g};
    if (!inRoom((w.x1 + w.x2) / 2, (w.z1 + w.z2) / 2, -0.25)) continue;
    if (!walls.some(o => o.h === A.h && Math.abs((A.h ? o.z1 : o.x1) - c) < 0.15 && Math.min(A.h ? o.x2 : o.z2, b) - Math.max(A.h ? o.x1 : o.z1, a) > -0.1)) walls.push(Object.assign(w, {h: A.h})); }
  detected = {items: out, walls, ducts: D.ducts, dcol: D.col};
  const cs = (V.styles || []).filter(o => o.n >= 4).sort((a, b) => b.L - a.L).slice(0, 8);
  $('rDuctCol').innerHTML = `<option value="">อัตโนมัติ${D.col ? ' (' + D.col + ')' : ''}</option>` + cs.map(o => `<option value="${esc(o.k)}"${o.k === ($('rDuctCol').dataset.v || '') ? ' selected' : ''}>สี RGB ${esc(o.k)}${isGrey(o.c) ? ' (เทา)' : ''}</option>`).join('');
  $('rDuctColSw').style.background = D.col ? `rgb(${D.col})` : 'transparent';
  const n = k => out.filter(o => o.type === k).length, fromLib = out.filter(o => o.src).length;
  $('rDetMsg').innerHTML = `พบ: หัวจ่าย <b>${n('sup')}</b> · ลมกลับ <b>${n('ret')}</b> · ลมดูดทิ้ง <b>${n('exh')}</b> · ท่อลม <b>${D.ducts.length}</b> แนว${D.ducts.some(d => d.hEst) ? ' (ความสูงท่อบางเส้นประมาณเอง เพราะอ่านป้ายขนาดไม่ได้)' : ''} · ผนัง <b>${walls.length}</b> (กรอบเส้นประบนผัง)${fromLib ? ` · จากคลังสัญลักษณ์ ${fromLib}` : ''} · มี CFM ${out.filter(o => o.cfm).length} จุด${out.some(o => o.cfm && o.cfmLab === false) ? ' (บางจุดใช้ค่า CFM ที่ตั้งไว้ในคลังสัญลักษณ์)' : ''}`;
  $('rDetOpts').hidden = !(out.length || walls.length || D.ducts.length); draw();
}
function applyDetected() {
  if (!detected) return; const r = room(), want = k => $('rDet_' + k).checked; let n = 0;
  const near = (x, z, t) => r.items.some(i => i.t === t && Math.hypot(i.x - x, i.z - z) < 0.2);
  for (const o of detected.items) { if (!want(o.type) || near(o.x, o.z, o.type)) continue; n++;
    if (o.type === 'sup') { const kind = TYPES[o.kind] ? o.kind : o.round ? 'round' : 'sq', T = TYPES[kind];
      const it = {id: nid('s'), t: 'sup', kind, size: 'custom', x: +o.x.toFixed(3), z: +o.z.toFixed(3), w: +o.w.toFixed(3) || 0.6, d: +o.d.toFixed(3) || 0.6, round: o.round ? 1 : 0, cfm: o.cfm || 300, blow: 'xXzZ', term: '', ts: ''};
      const mt = (T.sizes || []).find(z => { const p = parseSize(z); return Math.abs(p.w - o.w) < 0.06 && Math.abs(p.d - o.d) < 0.06; }); if (mt) { it.size = mt; derive(it, 'size'); }
      if (T.slot) { it.len = snap(Math.max(o.w, o.d)); it.ns = 2; it.ax = o.w >= o.d ? 'x' : 'z'; derive(it, 'len'); }
      if (T.mount === 'wall') { it.hg = 0.2; it.my = Math.max(0.5, r.H - 0.4); snapWall(it); }
      r.items.push(it); }
    else r.items.push({id: nid(o.type[0]), t: o.type, rt: o.type === 'ret' ? 'egg' : 'grille', size: 'custom', x: +o.x.toFixed(3), z: +o.z.toFixed(3), w: +o.w.toFixed(3) || 0.6, d: +o.d.toFixed(3) || 0.6, hg: 0.3, pos: 'ceil', cfm: o.type === 'exh' ? (o.cfm || 200) : (o.cfm || 0)});
  }
  if (want('duct')) for (const d of detected.ducts || []) { n++; const it = {id: nid('du'), t: 'duct', dk: d.dk, shape: 'rect', dw: d.dw, dh: d.dh, hEst: d.hEst ? 1 : 0, cfm: d.cfm || '', elev: +(r.H + 0.1).toFixed(2), name: '', pts: d.pts.map(p => p.slice())}; r.items.push(it); }
  if (want('duct') && r.pdf && r.pdf.cad) ductJoin(r);
  if (detected.dcol && r.pdf) r.pdf.dcol = $('rDuctCol').value || '';
  if (want('wall')) for (const w of detected.walls) { n++; r.items.push({id: nid('w'), t: 'wall', x1: snap(w.x1), z1: snap(w.z1), x2: snap(w.x2), z2: snap(w.z2), th: Math.max(0.08, Math.min(0.3, snap(w.th))), h: 0}); }
  detected = null; $('rDetOpts').hidden = true; save(); draw();
  $('rDetMsg').textContent = `เพิ่มลงผัง ${n} รายการแล้ว ตรวจและแก้ที่ผิดได้ (แตะเลือกแล้วแก้ หรือกด ↶ ย้อน เพื่อยกเลิกทั้งหมด)`;
}
// ---------- มาตราส่วนจากกรอบชื่อแบบ ----------
async function autoScale() {
  const tc = await (await pdfDoc.getPage(+$('rPage').value || 1)).getTextContent(), all = tc.items.map(t => t.str).join(' ');
  const m = all.match(/(?:SCALE|มาตราส่วน)\s*[:=]?\s*1\s*[:\/]\s*(\d{1,4})/i) || all.match(/(?:^|\s)1\s*:\s*(20|25|50|75|100|125|150|200|250|300|400|500|1000)(?:\s|$)/);
  return m ? +m[1] : 0;
}
// ---------- หากรอบห้องจากแบบ ----------
async function autoRoom() {
  if (isCad()) return cadRoom();
  const r = room(), p = r.pdf; if (!pdfDoc || !p || !p.cal) { $('rDetMsg').textContent = 'ตั้งมาตราส่วนก่อน แล้วค่อยหากรอบห้อง'; return; }
  const V = await extractVec(), pg = V.page, pa = (pg.x1 - pg.x0) * (pg.z1 - pg.z0);
  // สี่เหลี่ยมปิดที่ใหญ่ที่สุด ที่ไม่ใช่กรอบกระดาษ/กรอบชื่อแบบ
  let best = null;
  for (const [x0, z0, x1, z1] of V.rects) { const w = x1 - x0, d = z1 - z0; if (w < 2 || d < 2 || w * d > pa * 0.45) continue;
    const edge = Math.min(x0 - pg.x0, z0 - pg.z0, pg.x1 - x1, pg.z1 - z1); if (edge < 0.01 * Math.max(pg.x1 - pg.x0, pg.z1 - pg.z0)) continue;
    if (V.texts.filter(t => t.x > x0 && t.x < x1 && t.z > z0 && t.z < z1 && /(SCALE|DRAWN|CHECK|PROJECT|DWG|SHEET|มาตราส่วน)/i.test(t.s)).length) continue;
    if (!best || w * d > best.a) best = {x0, z0, x1, z1, a: w * d}; }
  if (!best) { // สำรอง: ขอบเขตของผนังเส้นคู่
    const eg = 0.02 * Math.max(pg.x1 - pg.x0, pg.z1 - pg.z0), inPg = s => Math.min(s[0], s[2]) > pg.x0 + eg && Math.max(s[0], s[2]) < pg.x1 - eg && Math.min(s[1], s[3]) > pg.z0 + eg && Math.max(s[1], s[3]) < pg.z1 - eg;
    const hz = V.segs.filter(s => inPg(s) && Math.abs(s[1] - s[3]) < 0.02 && Math.abs(s[2] - s[0]) > 2), vt = V.segs.filter(s => inPg(s) && Math.abs(s[0] - s[2]) < 0.02 && Math.abs(s[3] - s[1]) > 2);
    if (hz.length >= 2 && vt.length >= 2) { const zs = hz.map(s => s[1]), xs = vt.map(s => s[0]); best = {x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs)}; } }
  // ถ้ามีสัญลักษณ์ที่สอนไว้ในแบบ ใช้ขอบเขตของหัวจ่ายทั้งหมด แล้วขยายไปชนผนังที่ใกล้ที่สุด (แม่นกว่าสำหรับแบบ CAD ที่ผนังเป็นเส้นแยก)
  const ms = []; for (const sym of symLib) if (sym.type !== 'ignore') ms.push(...matchSymbols(V, sym, null));
  if (ms.length >= 3) { const sb = {x0: Math.min(...ms.map(m => m.x - m.w / 2)), x1: Math.max(...ms.map(m => m.x + m.w / 2)), z0: Math.min(...ms.map(m => m.z - m.d / 2)), z1: Math.max(...ms.map(m => m.z + m.d / 2))};
    const inside = best ? ms.filter(m => m.x > best.x0 && m.x < best.x1 && m.z > best.z0 && m.z < best.z1).length : 0;
    if (inside < 0.8 * ms.length) { const W0 = sb.x1 - sb.x0, L0 = sb.z1 - sb.z0, lng = V.segs.filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) > 2);
      const wall = (side) => { const hor = side === 'z0' || side === 'z1', out = side.endsWith('1') ? 1 : -1, c0 = sb[side]; let bestD = 4, pos = null;
        for (const s of lng) { if (hor ? Math.abs(s[1] - s[3]) > 0.02 : Math.abs(s[0] - s[2]) > 0.02) continue; const c = hor ? s[1] : s[0], dd = (c - c0) * out; if (dd < 0.05 || dd > bestD) continue;
          const a0 = Math.min(hor ? s[0] : s[1], hor ? s[2] : s[3]), a1 = Math.max(hor ? s[0] : s[1], hor ? s[2] : s[3]), lo = hor ? sb.x0 : sb.z0, hi = hor ? sb.x1 : sb.z1;
          if (Math.min(a1, hi) - Math.max(a0, lo) < 0.4 * (hi - lo)) continue; bestD = dd; pos = c; }
        return pos == null ? c0 + out * 1.0 : pos; };
      best = {x0: wall('x0'), x1: wall('x1'), z0: wall('z0'), z1: wall('z1'), fromSym: ms.length}; } }
  if (!best) { $('rDetMsg').textContent = 'หากรอบห้องไม่เจอ ใช้ปุ่ม "วาดห้อง" แตะมุมห้องเองแทน'; return; }
  r.items.forEach(it => moveItem(it, -best.x0, -best.z0)); p.ox += best.x0 * p.sc; p.oy += best.z0 * p.sc;
  r.W = snap(best.x1 - best.x0); r.L = snap(best.z1 - best.z0); vecCache = null; syncRoom(); save(); fit();
  $('rDetMsg').textContent = `ตั้งกรอบห้องจากแบบแล้ว ${f1(r.W, 2)} × ${f1(r.L, 2)} ม.${best.fromSym ? ` (จากตำแหน่งสัญลักษณ์ ${best.fromSym} ตัว ขยายถึงผนัง)` : ''} ถ้ายังไม่ใช่ห้องที่ต้องการ ใช้ "วาดห้อง" แทน`;
}
// ---------- สอนสัญลักษณ์ ----------
async function teachAt(pt) {
  const V = await extractVec(); let hit = null;
  for (const [list, shape] of [[V.rects, 'rect'], [V.circles, 'circle']]) for (const [x0, z0, x1, z1] of list) { const w = x1 - x0, d = z1 - z0; const lo = room().pdf.cal ? 0.08 : 0.01, hi = room().pdf.cal ? 2.5 : 20; if (w < lo || d < lo || w > hi || d > hi) continue;
    const m = 0.15; if (pt.x < x0 - m || pt.x > x1 + m || pt.z < z0 - m || pt.z > z1 + m) continue; if (room().pdf.cal && (w > 2 || d > 2)) continue; if (!hit || w * d > hit.w * hit.d) hit = {x0, z0, x1, z1, w, d, shape}; }
  if (!hit) { $('rHint').textContent = 'ไม่พบสัญลักษณ์ตรงนี้ แตะให้อยู่ในกรอบสัญลักษณ์ (สี่เหลี่ยมหรือวงกลม) ในแบบ'; return; }
  teach = Object.assign(hit, {segs: hit.shape === 'rect' ? innerSegs(V, hit.x0, hit.z0, hit.x1, hit.z1) : []});
  teach.count = matchSymbols(V, teach, null).length;
  $('rTeach').hidden = false; $('rTeachInfo').textContent = `${hit.shape === 'circle' ? 'วงกลม' : 'สี่เหลี่ยม'} ${f1(hit.w * 1000, 0)}×${f1(hit.d * 1000, 0)} มม. · ลายเส้นภายใน ${teach.segs.length} เส้น · ในแบบนี้มีตัวที่เหมือนกัน ${teach.count} ตัว`;
  $('rTeachName').value = ''; $('rTeachW').value = Math.round(hit.w * 1000); $('rTeachD').value = Math.round(hit.d * 1000); $('rTeachCfm').value = ''; draw();
}
async function teachSave() {
  if (!teach) return; const type = $('rTeachType').value, kind = type === 'sup' ? $('rTeachKind').value : null, name = $('rTeachName').value.trim() || ({sup: 'หัวจ่าย', ret: 'ลมกลับ', exh: 'ลมดูดทิ้ง', ignore: 'ไม่ใช่หน้ากาก'}[type] + ` ${f1(teach.w * 1000, 0)}`);
  // ถ้าบอกขนาดจริงของสัญลักษณ์ ใช้ตั้งมาตราส่วนแบบให้อัตโนมัติ
  const rw = +$('rTeachW').value / 1000, rd = +$('rTeachD').value / 1000, p = room().pdf;
  if (rw > 0 && rd > 0) { const k = ((teach.w / rw) + (teach.d / rd)) / 2; if (Math.abs(k - 1) > 0.03 || !p.cal) { scalePdf(k); vecCache = null; $('rDetMsg').textContent = `ตั้งมาตราส่วนจากขนาดจริงของสัญลักษณ์แล้ว (1:${curRatio()})`; } teach.w = rw; teach.d = rd; }
  const row = {name, type, kind, shape: teach.shape, w: +teach.w.toFixed(4), d: +teach.d.toFixed(4), segs: teach.segs.map(s => s.map(v => +v.toFixed(3))), cfm: +$('rTeachCfm').value > 0 ? +$('rTeachCfm').value : null};
  if (AF.sb) { const {data, error} = await AF.sb.from('airflow_symbols').insert(row).select('id,name,type,kind,shape,w,d,segs,cfm,created_by').single(); if (error) { $('rTeachInfo').textContent = 'บันทึกไม่สำเร็จ: ' + error.message; return; } symLib.push(data); } else symLib.push(row);
  teach = null; $('rTeach').hidden = true; symUI(); setTool('sel'); await detectFromPdf();
}
$('rDetect').addEventListener('click', () => detectFromPdf().catch(e => { $('rDetMsg').textContent = 'อ่านแบบไม่สำเร็จ: ' + (e.message || e); }));
$('rDetAdd').addEventListener('click', applyDetected);
$('rDetCancel').addEventListener('click', () => { detected = null; $('rDetOpts').hidden = true; $('rDetMsg').textContent = ''; draw(); });
$('rAutoRoom').addEventListener('click', () => autoRoom().catch(e => { $('rDetMsg').textContent = 'หากรอบห้องไม่สำเร็จ: ' + (e.message || e); }));
$('rTeachSave').addEventListener('click', () => teachSave().catch(e => { $('rTeachInfo').textContent = e.message || String(e); }));
$('rTeachCancel').addEventListener('click', () => { teach = null; $('rTeach').hidden = true; setTool('sel'); draw(); });
$('rTeachType').addEventListener('change', e => { $('rTeachKindW').hidden = e.target.value !== 'sup'; });
$('rSymList').addEventListener('click', async e => { const id = e.target.dataset.symdel; if (!id) return; if (AF.sb) { const {error} = await AF.sb.from('airflow_symbols').delete().eq('id', id); if (error) { $('rHint').textContent = error.message; return; } } symLib = symLib.filter(s => s.id !== id); symUI(); });
setTimeout(loadSymbols, 2500);


// ---------- ตัวคำนวณ (Web Worker) ----------
let worker = null;
// จำลองเฉพาะโซน: ตัดห้องเฉพาะกรอบโซน ด้านที่ตัดผ่านพื้นที่เปิดให้ลมไหลเข้า-ออกได้
function zoneRoom(r) {
  const z = r.zone; if (!z || !z.on) return {rr: r, open: []};
  const W = z.x1 - z.x0, L = z.z1 - z.z0, e = 0.06, open = [];
  if (z.x0 > e) open.push('x0'); if (z.x1 < r.W - e) open.push('x1'); if (z.z0 > e) open.push('z0'); if (z.z1 < r.L - e) open.push('z1');
  const items = [];
  for (const it0 of r.items) { const it = JSON.parse(JSON.stringify(it0));
    if (it.t === 'wall') { const hor = wallHor(it);
      if (hor) { if (it.z1 < z.z0 || it.z1 > z.z1) continue; const a = Math.max(z.x0, Math.min(it.x1, it.x2)), b = Math.min(z.x1, Math.max(it.x1, it.x2)); if (b - a < 0.05) continue; Object.assign(it, {x1: a - z.x0, x2: b - z.x0, z1: it.z1 - z.z0, z2: it.z1 - z.z0}); }
      else { if (it.x1 < z.x0 || it.x1 > z.x1) continue; const a = Math.max(z.z0, Math.min(it.z1, it.z2)), b = Math.min(z.z1, Math.max(it.z1, it.z2)); if (b - a < 0.05) continue; Object.assign(it, {z1: a - z.z0, z2: b - z.z0, x1: it.x1 - z.x0, x2: it.x1 - z.x0}); }
      items.push(it); continue; }
    if (it.t === 'duct') { it.pts = it.pts.map(([x, zz]) => [x - z.x0, zz - z.z0]); items.push(it); continue; }
    if (it.t === 'void') { const a = Math.max(z.x0, it.x - it.w / 2), b = Math.min(z.x1, it.x + it.w / 2), c = Math.max(z.z0, it.z - it.d / 2), d = Math.min(z.z1, it.z + it.d / 2); if (b - a < 0.05 || d - c < 0.05) continue;
      Object.assign(it, {x: (a + b) / 2 - z.x0, z: (c + d) / 2 - z.z0, w: b - a, d: d - c}); items.push(it); continue; }
    if (it.x < z.x0 - 0.01 || it.x > z.x1 + 0.01 || it.z < z.z0 - 0.01 || it.z > z.z1 + 0.01) continue;
    if (onWall(it0)) { const wi = wallInfo(it0, r); if (!wi.iw && open.includes(wi.key)) continue; }
    it.x -= z.x0; it.z -= z.z0; if (it.iw) it.iw.c -= it.iw.ax === 'x' ? z.z0 : z.x0; items.push(it); }
  const fr = W * L / (r.W * r.L), th = Object.assign({}, r.th, {people: Math.round((+r.th.people || 0) * fr), env: (+r.th.env || 0) * fr, oa: (+r.th.oa || 0) * fr, odoor: 0});
  return {rr: Object.assign({}, r, {W, L, items, th, zone: null}), open};
}
function runSim(quality) {
  return new Promise((ok, no) => {
    const {rr: r, open} = zoneRoom(room());
    const acs = [];
    for (const it of r.items) { if (it.t !== 'ac') continue; const iwA = onWall(it) ? wallInfo(it, r).iw : null, Q = acCfm(it), oa = Math.min(Q, Math.max(0, +it.oa || 0)), ts = acTs(it), auto = !(it.ts !== '' && it.ts != null && +it.ts > 0);
      if (it.ak === 'cas') { const hole = it.w * 0.45;
        acs.push({t: 'sup', x: +it.x, z: +it.z, w: it.w, d: it.d, mount: 'ceil', down: false, blow: 'xXzZ', hole, ak: 4 * 0.6 * it.w * 0.07, vf: 1, cfm: Q, ts, ac: 1, acAuto: auto},
          {t: 'ret', pos: 'ceil', x: +it.x, z: +it.z, w: hole, d: hole, fix: Q - oa, ac: 1}); }
      else { const my = +it.my || 2.3, cf = it.ak === 'cf', hs = cf ? 0.12 : 0.08;
        acs.push({t: 'sup', x: +it.x, z: +it.z, w: it.w, d: it.w, hg: hs, my, mount: 'wall', down: false, blow: '', ak: it.w * hs * 0.85, vf: 1, cfm: Q, ts, ac: 1, acAuto: auto, iw: iwA, tilt: acTilt(it)},
          {t: 'ret', pos: 'high', x: +it.x, z: +it.z, w: it.w, hg: 0.12, iw: iwA, yc: Math.min(r.H - 0.08, Math.max(0.2, cf ? my - 0.2 : my + 0.2)), fix: Q - oa, ac: 1}); } }
    const items = r.items.filter(it => it.t !== 'ac' && it.t !== 'duct' && it.t !== 'fan').map(it => {
      if (it.t === 'void') return {t: 'obs', x: +it.x, z: +it.z, w: +it.w, d: +it.d, h: r.H + 1, q: 0};
      if (it.t === 'furn') return {t: 'obs', x: +it.x, z: +it.z, w: +it.w, d: +it.d, h: +it.h, q: +it.q || 0};
      if (it.t === 'col') return {t: 'obs', x: +it.x, z: +it.z, w: +it.w, d: +(it.round ? it.w : it.d), h: r.H + 1, q: 0};
      if (it.t !== 'sup') return Object.assign({}, it, onWall(it) ? {iw: wallInfo(it, r).iw} : {});
      const T = TYPES[kindOf(it)], inf = supInfo(it);
      return {t: 'sup', x: +it.x, z: +it.z, w: +it.w, d: +it.d || +it.w, hg: +it.hg || 0.2, my: +it.my || Math.max(0.5, r.H - 0.4), mount: T.mount, down: !!T.down,
        blow: T.down || T.mount === 'wall' ? '' : (T.blow || T.slot ? (it.blow || 'xXzZ') : 'xXzZ'), ak: inf.ak, vf: T.vf || 1, cfm: supCfm(it), ts: supTs(it), iw: T.mount === 'wall' ? wallInfo(it, r).iw : null, tilt: T.mount === 'wall' ? +it.tilt || 0 : 0};
    });
    if (worker) worker.terminate();
    worker = new Worker('sim.js?v=' + VER);
    worker.onmessage = e => {
      const m = e.data;
      if (m.type === 'prog') $('rMsg').textContent = $('rMsg2').textContent = `กำลังคำนวณการไหล… ${Math.round(m.p * 100)}%`;
      else if (m.type === 'err') { no(new Error(m.msg)); worker.terminate(); worker = null; }
      else { ok(wrap(m, r)); worker.terminate(); worker = null; }
    };
    worker.onerror = e => { no(new Error('ตัวคำนวณทำงานไม่ได้: ' + (e.message || ''))); };
    worker.postMessage({W: +r.W, L: +r.L, H: +r.H, items: items.concat(acs), quality, th: r.th, open});
  });
}
function wrap(m, r) {
  const {nx, ny, nz, hx, hy, hz, U, V: Vv, Wf: Wv, T: Tt, Age, solid} = m, W = m.RW, L = m.RL, H = m.RH;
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
  const age = (x, y, z) => tri(Age, nx, ny, nz, x / hx - .5, y / hy - .5, z / hz - .5);
  return {r, W, L, H, hx, hy, hz, nx, ny, nz, vel, temp, age, inSolid, sups: m.sups, Qs: m.Qs, met: m.met, cmf: m.comfort, time: m.time};
}

const STR = 5;   // x,y,z,speed,temp
function trace(F, all, dens = 1) {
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
      const n = Math.max(2, Math.round(3 * dens)), e = Math.min(F.hx, F.hz) * 0.6;
      for (let a = 0; a < n; a++) for (let b = 0; b < Math.max(1, Math.round(2 * dens)); b++) { const t = s.a0 + (s.a1 - s.a0) * (a + .5) / n, y = s.y0 + (s.y1 - s.y0) * (b + .5) / Math.max(1, Math.round(2 * dens));
        const wp = s.wp != null ? s.wp : (s.wl === 'x1' ? F.W : s.wl === 'z1' ? F.L : 0); if (s.wl === 'x0') run(wp + e, y, t); else if (s.wl === 'x1') run(wp - e, y, t); else if (s.wl === 'z0') run(t, y, wp + e); else run(t, y, wp - e); }
      continue;
    }
    const w = s.x1 - s.x0, d = s.z1 - s.z0;
    if (!s.down) {
      const n = Math.max(2, Math.round(3 * dens)), y = F.H - F.hy * 0.5, e = Math.min(F.hx, F.hz) * 0.6, b = s.blow || 'xXzZ';
      for (let a = 0; a < n; a++) { const fx = s.x0 + w * (a + .5) / n, fz = s.z0 + d * (a + .5) / n;
        if (b.includes('z')) run(fx, y, s.z0 - e); if (b.includes('Z')) run(fx, y, s.z1 + e); if (b.includes('x')) run(s.x0 - e, y, fz); if (b.includes('X')) run(s.x1 + e, y, fz); }
    } else {
      const n = Math.max(2, Math.min(6, Math.round(Math.sqrt(w * d) * 3.5 * dens)));
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) run(s.x0 + w * (a + .5) / n, F.H - 0.02, s.z0 + d * (b + .5) / n);
    }
  }
  if (all) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < Math.round(70 * dens); n++) { const x = rnd() * F.W, y = 0.1 + rnd() * (F.H - 0.2), z = rnd() * F.L; if (!F.inSolid(x, y, z)) run(x, y, z); } }
  return lines;
}

// ---------- 3D ----------
let pView = {beam: 1, mep: 1, ppl: 1, tag: 1, open: 0}; try { pView = Object.assign(pView, JSON.parse(localStorage.getItem('af_pv') || '{}')); } catch (e) {}
const pVis = g => { if (g) for (const k of ['beam', 'mep', 'ppl', 'tag']) { const o = g.getObjectByName('grp-' + k); if (o) o.visible = !!pView[k]; } if (R3) R3.renderer.shadowMap.needsUpdate = true; };
let ductTheme = 'sys'; try { ductTheme = localStorage.getItem('af_dth') || 'sys'; } catch (e) {}
let R3 = null, lastF = null, pendingView = 'flow', presMode = false;
const pmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.12, 0.42, 1.0]], [0.28, [0.08, 0.80, 1.0]], [0.52, [0.25, 0.92, 0.42]], [0.76, [0.98, 0.84, 0.22]], [1, [1.0, 0.45, 0.10]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };
let glowTex = null, bgTex = null;
const presBg = () => { const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d'), k = g.createLinearGradient(0, 0, 0, 256); k.addColorStop(0, '#46525d'); k.addColorStop(0.55, '#76838e'); k.addColorStop(1, '#4b565f'); g.fillStyle = k; g.fillRect(0, 0, 8, 256); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; };
const glow = () => { if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return glowTex = new THREE.CanvasTexture(c); };
// เฟอร์นิเจอร์แบบโมเดลเรียบ
function furnMesh(it, P, pres) {
  const grp = new THREE.Group(), k = it.fk || 'desk', w = +it.w, d = +it.d, h = +it.h, along = w >= d;   // along: ด้านยาวตามแกน X
  const M = c => new THREE.MeshLambertMaterial({color: c}), wood = M(pres ? 0xd9d6cf : 0xe9e5dc), dark = M(0x3b4149), grey = M(0x9aa1a8), green = M(0x4f9a52), white = M(0xf4f3ef);
  const box = (bw, bh, bd, x, y, z, m) => { const g = new THREE.BoxGeometry(bw, bh, bd), o = new THREE.Mesh(g, m); o.position.set(x, y, z); grp.add(o); return o; };
  const chair = (x, z, face) => { box(0.46, 0.06, 0.46, x, 0.45, z, dark); const bx = face === 'z' ? 0 : 0.2 * Math.sign(x), bz = face === 'z' ? 0.2 * Math.sign(z || 1) : 0;
    box(face === 'z' ? 0.46 : 0.06, 0.45, face === 'z' ? 0.06 : 0.46, x + bx, 0.72, z + bz, dark); box(0.05, 0.42, 0.05, x, 0.21, z, grey); };
  if (k === 'desk') {
    box(w, 0.04, d, 0, h - 0.02, 0, white); for (const sx of [-1, 1]) box(along ? 0.04 : w - 0.1, h - 0.04, along ? d - 0.1 : 0.04, along ? sx * (w / 2 - 0.05) : 0, (h - 0.04) / 2, along ? 0 : sx * (d / 2 - 0.05), grey);
    const mw = Math.min(0.6, (along ? w : d) * 0.45); box(along ? mw : 0.03, 0.36, along ? 0.03 : mw, along ? 0 : -d / 2 + 0.12, h + 0.25, along ? -d / 2 + 0.12 : 0, dark);
    if (along) chair(0, d / 2 + 0.3, 'z'); else chair(w / 2 + 0.3, 0, 'x');
  } else if (k === 'meet') {
    box(w, 0.05, d, 0, h - 0.025, 0, white); box(Math.min(w, d) * 0.4, h - 0.05, Math.min(w, d) * 0.4, 0, (h - 0.05) / 2, 0, grey);
    const L = along ? w : d, n = Math.max(1, Math.floor(L / 0.8));
    for (let i = 0; i < n; i++) { const t = -L / 2 + L * (i + 0.5) / n; for (const sg of [-1, 1]) along ? chair(t, sg * (d / 2 + 0.3), 'z') : chair(sg * (w / 2 + 0.3), t, 'x'); }
  } else if (k === 'cab') { box(w, h, d, 0, h / 2, 0, white); for (let y = 0.4; y < h; y += 0.45) box(along ? w * 0.9 : 0.01, 0.01, along ? 0.01 : d * 0.9, 0, y, 0, grey);
  } else if (k === 'sofa') { box(w, 0.42, d, 0, 0.21, 0, M(0x6f7f95)); box(along ? w : 0.18, 0.4, along ? 0.18 : d, along ? 0 : -w / 2 + 0.09, 0.6, along ? -d / 2 + 0.09 : 0, M(0x63728a));
  } else if (k === 'plant') { const pot = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.35, w * 0.28, 0.4, 16), M(0xcfcac2)); pot.position.y = 0.2; grp.add(pot);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(w * 0.55, 16, 12), green); leaf.scale.y = Math.max(1, (h - 0.4) / (w * 1.1)); leaf.position.y = 0.4 + (h - 0.4) / 2; grp.add(leaf);
  } else { box(w, h, d, 0, h / 2, 0, dark); for (let y = 0.2; y < h; y += 0.18) box(along ? w * 0.9 : 0.01, 0.02, along ? 0.01 : d * 0.9, 0, y, along ? d / 2 + 0.005 : 0, M(0x4fd1ff)); }
  grp.position.copy(P(+it.x, 0, +it.z)); return grp;
}
// เวลาเดินทางสะสมตามเส้นลม ใช้ร่วมกันทั้งแสง ลูกศร และจุด: ลมเร็วยังวิ่งเร็วกว่า แต่บีบช่วงความเร็วให้ดูต่อเนื่อง (รากที่สองเทียบความเร็วอ้างอิง)
let vShow = 0.3; const lineT = new WeakMap();
const vVis = v => Math.sqrt(Math.max(0.015, v) * vShow * 0.6);
function timeOf(l) { let o = lineT.get(l); if (o && o.v === vShow) return o.t; const n = l.length / STR, t = new Float32Array(n); for (let j = 1; j < n; j++) { const a = j * STR, b = a - STR; t[j] = t[j - 1] + Math.hypot(l[a] - l[b], l[a + 1] - l[b + 1], l[a + 2] - l[b + 2]) / vVis((l[a + 3] + l[b + 3]) / 2); } lineT.set(l, {v: vShow, t}); return t; }
// เลื่อนตำแหน่ง s ไปตามเวลา คืนตำแหน่งแบบเฉลี่ยระหว่างจุด (ไม่กระโดดทีละจุด)
function rideLine(s, dt, end) { const T = s.T || (s.T = timeOf(s.l)), n = end || T.length - 1; if (s.t == null) { s.j = Math.min(n - 1, Math.max(0, Math.floor(s.i || 0))); s.t = T[s.j]; } s.t += dt; if (s.t >= T[n]) { s.t = T[n] > 0 ? s.t % T[n] : 0; s.j = 0; } while (s.j < n - 1 && T[s.j + 1] <= s.t) s.j++; s.f = Math.max(0, Math.min(1, (s.t - T[s.j]) / ((T[s.j + 1] - T[s.j]) || 1))); return s.j; }
// เส้นลมเรืองแสง (โหมดนำเสนอ)
function glowLines(lines0, cf, rad, cx, cz, maxL) {
  const g = new THREE.Group();
  const lines = lines0.map(l => { let acc = 0, n = l.length / STR, i = 1; for (; i < n; i++) { const o = i * STR, p = o - STR; acc += Math.hypot(l[o] - l[p], l[o + 1] - l[p + 1], l[o + 2] - l[p + 2]); if (acc > maxL) break; } return l.slice(0, i * STR); }).filter(l => l.length >= 4 * STR);
  const fade = (l, i) => { const n = l.length / STR, e = Math.min(i, n - 1 - i), f = Math.min(1, e / Math.max(4, n * 0.12)); return cf(l, i).map(v => v * (0.25 + 0.75 * f)); };
  // แสงวิ่งตามเส้น: เฟสคำนวณจากเวลาเดินทางของอากาศ (ระยะ/ความเร็วลมจริง) แสงจึงช้าในจุดลมอับและเร็วใกล้หัวจ่าย
  const flowMat = (gain, base) => new THREE.ShaderMaterial({vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {time: R3.flowU.time, gain: {value: gain}, base: {value: base}},
    vertexShader: 'attribute float tt; varying vec3 vC; varying float vT; void main(){ vC = color; vT = tt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float time; uniform float gain; uniform float base; varying vec3 vC; varying float vT; void main(){ float ph = fract(vT * 0.16 - time * 0.2); float p = smoothstep(0.0, 0.22, ph) * (1.0 - smoothstep(0.22, 0.85, ph)); gl_FragColor = vec4(vC * (base + gain * p), 1.0); }'});
  const dim = Math.max(0.5, Math.min(1, Math.sqrt(260 / Math.max(1, lines.length))));   // เส้นแน่นมาก: ลดแสงไม่ให้ขาวกลืนกัน
  const core = tubes(lines, fade, rad, cx, cz); core.material = flowMat(1.0 * dim, 0.2 * dim);
  const halo = tubes(lines, (l, i) => fade(l, i).map(v => v * 0.22), rad * 3, cx, cz); halo.material = flowMat(0.5 * dim, 0.04 * dim);
  g.add(halo, core); return g;
}
const tmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.17, 0.35, 0.78]], [0.25, [0.42, 0.68, 0.93]], [0.5, [0.97, 0.91, 0.78]], [0.75, [0.96, 0.58, 0.36]], [1, [0.78, 0.12, 0.13]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };
const hmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.10, 0.75, 0.45]], [0.3, [0.45, 0.86, 0.30]], [0.55, [0.98, 0.92, 0.25]], [0.78, [0.99, 0.62, 0.20]], [1, [0.93, 0.20, 0.15]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };
const cmap = t => { t = Math.max(0, Math.min(1, t)); const st = [[0, [0.1, 0.25, 0.9]], [0.3, [0, 0.75, 0.9]], [0.5, [0.1, 0.8, 0.25]], [0.72, [0.98, 0.85, 0.1]], [1, [0.9, 0.1, 0.08]]];
  for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const [a, ca] = st[i - 1], [b, cb] = st[i], u = (t - a) / (b - a); return ca.map((v, q) => v + (cb[q] - v) * u); } return st[4][1]; };

function tubes(lines, cf, rad, cx, cz) {
  // ท่อเส้นลม 5 เหลี่ยม สีตามความเร็ว
  const seg = 5, pos = [], col = [], idx = [], tt = [];
  const T = new THREE.Vector3(), N1 = new THREE.Vector3(), N2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(1, 0, 0);
  for (const l of lines) {
    const n = l.length / STR, stp = 2, pts = [];
    for (let i = 0; i < n; i += stp) pts.push(i); if (pts[pts.length - 1] !== n - 1) pts.push(n - 1);
    if (pts.length < 2) continue;
    const base = pos.length / 3, off = Math.random() * 5; let tcur = off, prev = pts[0];
    pts.forEach((i, q) => {
      for (let j = prev + 1; j <= i; j++) { const o = j * STR, p = o - STR; tcur += Math.hypot(l[o] - l[p], l[o + 1] - l[p + 1], l[o + 2] - l[p + 2]) / vVis((l[o + 3] + l[p + 3]) / 2); } prev = i;
      const a = pts[Math.max(0, q - 1)], b = pts[Math.min(pts.length - 1, q + 1)];
      T.set(l[b * STR] - l[a * STR], l[b * STR + 1] - l[a * STR + 1], l[b * STR + 2] - l[a * STR + 2]).normalize();
      N1.crossVectors(T, Math.abs(T.y) > 0.9 ? ax : up).normalize(); N2.crossVectors(T, N1);
      const c = cf(l, i);
      for (let s = 0; s < seg; s++) { const th = s / seg * Math.PI * 2, cs = Math.cos(th) * rad, sn = Math.sin(th) * rad;
        pos.push(l[i * STR] - cx + N1.x * cs + N2.x * sn, l[i * STR + 1] + N1.y * cs + N2.y * sn, l[i * STR + 2] - cz + N1.z * cs + N2.z * sn); col.push(c[0], c[1], c[2]); tt.push(tcur); }
      if (q > 0) for (let s = 0; s < seg; s++) { const a0 = base + (q - 1) * seg + s, a1 = base + (q - 1) * seg + (s + 1) % seg, b0 = a0 + seg, b1 = a1 + seg; idx.push(a0, b0, a1, a1, b0, b1); }
    });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('tt', new THREE.Float32BufferAttribute(tt, 1)); g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, opacity: 0.9}));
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
function sliceTex(F, vert, pos) {   // vert: ระนาบแนวตั้งตั้งฉากแกน Z ที่ z = pos, ไม่ใช่: แนวนอนที่ y = pos
  const S4 = 5, nu = F.nx * S4, nv = (vert ? F.ny : F.nz) * S4, c = document.createElement('canvas'); c.width = nu; c.height = nv;
  const g = c.getContext('2d'), img = g.createImageData(nu, nv), o = [0, 0, 0], tmode = R3.mode !== 'flow', val = new Float32Array(nu * nv), sol = new Uint8Array(nu * nv);
  for (let k = 0; k < nv; k++) for (let i = 0; i < nu; i++) {
    const x = (i + .5) / nu * F.W, y = vert ? (1 - (k + .5) / nv) * F.H : pos, z = vert ? pos : (k + .5) / nv * F.L, n = i + k * nu;
    if (F.inSolid(x, y, z)) { sol[n] = 1; continue; }
    if (tmode) val[n] = F.temp(x, y, z); else { F.vel(x, y, z, o); val[n] = Math.hypot(o[0], o[1], o[2]); }
  }
  const range = R3.thi - R3.tlo, step = range > 12 ? 2 : range > 5 ? 1 : range > 2 ? 0.5 : 0.25;
  for (let k = 0; k < nv; k++) for (let i = 0; i < nu; i++) {
    const n = i + k * nu, q = n * 4;
    if (sol[n]) { img.data[q] = img.data[q + 1] = img.data[q + 2] = 165; img.data[q + 3] = 255; continue; }
    let cc = tmode ? R3.valT(val[n]) : R3.valV(val[n]);
    if (false) {
      const b0 = Math.floor(val[n] / step), b1 = Math.floor(val[n + 1] / step), b2 = Math.floor(val[n + nu] / step);
      if (b0 !== b1 || b0 !== b2) cc = cc.map(v => v * 0.72);
    }
    img.data[q] = cc[0] * 255; img.data[q + 1] = cc[1] * 255; img.data[q + 2] = cc[2] * 255; img.data[q + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; R3.isoStep = step; return t;
}
function updateSlice() {
  if (!R3 || !R3.slice || !lastF) return;
  const F = lastF, y = +$('rSliceY').value, zp = +$('rVSliceZ').value;
  $('rSliceV').textContent = f1(y, 2) + ' ม.'; $('rVSliceV').textContent = 'Z ' + f1(zp, 2) + ' ม.';
  for (const [m, on, vert, p] of [[R3.slice, $('rSlice').checked && !R3.pres, false, y], [R3.vslice, $('rVSlice').checked && !R3.pres, true, zp]]) {
    m.visible = on; if (!on) continue;
    if (m.material.map) m.material.map.dispose();
    m.material.map = sliceTex(F, vert, p); m.material.needsUpdate = true;
    if (vert) m.position.z = p - F.L / 2; else { const fl = R3.mode !== 'flow'; m.position.y = fl ? 0.012 : p; m.material.opacity = fl ? 1 : 0.92; }
  }
  legend();
}
function legend() {
  const F = R3.F, rows = [];
  if (R3.pres) { $('rLeg').innerHTML = `<div class="lg"><b>อุณหภูมิลม</b><span>${f1(R3.plo, 1)} °C</span><i class="pg"></i><span>${f1(R3.phi, 1)} °C</span></div><p class="note" style="margin:0">โหมดนำเสนอ: สีเส้นลมตามอุณหภูมิ ฟ้า = ลมเย็นจากหัวจ่าย ส้ม = ลมที่อุ่นขึ้น${pView.mep || pView.ppl || pView.beam ? '<br>คานและราวแขวน ท่อน้ำ ท่อดับเพลิง รางไฟ โคม และคน เป็นของประกอบภาพ ไม่ใช่แบบติดตั้ง' : ''}</p>`; return; }
  if (R3.mode === 'none') rows.push('<p class="note">ปิดเส้นลมและอุณหภูมิอยู่ แสดงเฉพาะตัวห้องและอุปกรณ์</p>');
  if (R3.mode === 'flow' || R3.mode === 'both') rows.push(`<div class="lg"><b>ความเร็วลม</b><span>0</span><i></i><span>${f1(R3.vref, 2)} m/s</span></div>`);
  if (R3.mode === 'temp' || R3.mode === 'both') rows.push(`<div class="lg"><b>อุณหภูมิ</b><span>${f1(R3.tlo, 1)} °C</span><i class="tg"></i><span>${f1(R3.thi, 1)} °C</span></div><p class="note" style="margin:0">แผนที่สีบนพื้น = อุณหภูมิที่ความสูง ${f1(+$('rSliceY').value, 2)} ม. · ป้ายในแต่ละห้อง = อุณหภูมิเฉลี่ยโซนคน</p>`);
  else if ($('rSlice').checked || $('rVSlice').checked) {}
  $('rLeg').innerHTML = rows.join('');
}
function setView(mode, init) {
  if (!R3) return; R3.mode = mode;
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === mode));
  if (!init || mode === 'none') { $('rSlice').checked = mode === 'temp' || mode === 'both'; $('rVSlice').checked = false; }
  if (R3.flowG) R3.flowG.visible = R3.pres || mode === 'flow' || mode === 'both';
  if (R3.lbl) R3.lbl.hidden = R3.pres || mode === 'flow' || mode === 'none';
  document.querySelector('.seg').style.display = R3.pres ? 'none' : '';
  updateSlice();
}
// แบ่งห้องตามผนัง แล้วหาอุณหภูมิเฉลี่ยโซนคนของแต่ละห้อง
function roomZones(F) {
  const g = 0.1, nx = Math.max(2, Math.round(F.W / g)), nz = Math.max(2, Math.round(F.L / g)), bar = new Uint8Array(nx * nz), lab = new Int32Array(nx * nz).fill(-1);
  for (const w of F.r.items.filter(i => i.t === 'wall' && !(+i.h > 0 && +i.h < 2))) {
    const hor = wallHor(w), a = hor ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2), b = hor ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2), c = hor ? w.z1 : w.x1;
    for (let t = a; t <= b + 1e-6; t += g / 2) { const i = Math.min(nx - 1, Math.max(0, Math.floor((hor ? t : c) / g))), k = Math.min(nz - 1, Math.max(0, Math.floor((hor ? c : t) / g))); bar[i + k * nx] = 1; }
  }
  const zones = [], o = [0, 0, 0];
  for (let s0 = 0; s0 < nx * nz; s0++) { if (bar[s0] || lab[s0] >= 0) continue;
    const id = zones.length, st = [s0]; lab[s0] = id; let n = 0, sx = 0, sz = 0;
    while (st.length) { const c = st.pop(), i = c % nx, k = (c / nx) | 0; n++; sx += i; sz += k;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = k + dk; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const q = a + b * nx; if (!bar[q] && lab[q] < 0) { lab[q] = id; st.push(q); } } }
    zones.push({n, x: (sx / n + .5) * g, z: (sz / n + .5) * g}); }
  return zones.filter(z => z.n * g * g > 1).map((z, id) => {
    let t = 0, v = 0, c = 0, best = null;
    for (let k = 0; k < nz; k += 2) for (let i = 0; i < nx; i += 2) { if (lab[i + k * nx] !== zones.indexOf(z)) continue;
      const x = (i + .5) * g, zz = (k + .5) * g;
      for (const y of [0.6, 1.1, 1.6]) { if (F.inSolid(x, y, zz)) continue; t += F.temp(x, y, zz); F.vel(x, y, zz, o); v += Math.hypot(o[0], o[1], o[2]); c++; }
      const d = (x - z.x) ** 2 + (zz - z.z) ** 2; if (!F.inSolid(x, 1.1, zz) && (!best || d < best.d)) best = {d, x, z: zz}; }
    return c ? {t: t / c, v: v / c, x: best ? best.x : z.x, z: best ? best.z : z.z, a: z.n * g * g} : null;
  }).filter(Boolean);
}
const ICON_T = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M10 3a2 2 0 0 1 4 0v10.3a4.5 4.5 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="17" r="2" fill="currentColor"/></svg>';
const ICON_W = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
let lastAc = 'wall';
const ICON_V = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="#fff" stroke-width="2"/><path d="M8 9h8M8 12h8M8 15h8" stroke="#fff" stroke-width="2"/></svg>';
function buildLabels(F) {
  const L = R3.lbl; L.innerHTML = ''; R3.tags = [];
  const add = (x, y, z, html, cls) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; L.appendChild(d); R3.tags.push({d, p: new THREE.Vector3(x - F.W / 2, y, z - F.L / 2)}); };
  const multi = F.r.items.some(i => i.t === 'wall');
  const pr = F.met && F.met.press; if (pr && pr.on) for (const o of pr.rooms) add((o.x0 + o.x1) / 2, F.H - 0.3, (o.z0 + o.z1) / 2, `<span class="tt">${o.fixed ? '0' : (o.p >= 0 ? '+' : '') + f1(o.p, 1)} Pa</span>`, 'tag');
  for (const z of roomZones(F)) add(z.x, 2.0, z.z, `<span class="tt">${ICON_T}${f1(z.t, 1)} °C</span><span class="tv">${ICON_W}${f1(z.v, 2)} m/s</span>`, 'tag');
  for (const it of F.r.items) {
    if (it.t !== 'sup' && it.t !== 'ret' && it.t !== 'exh') continue;
    const wallm = onWall(it), y = it.t === 'sup' && wallm ? (+it.my || F.H - 0.4) : wallm ? (it.pos === 'high' ? F.H - 0.4 : 0.3) : F.H;
    add(it.x, y + 0.25, it.z, ICON_V, 'pin ' + it.t);
  }
}
const isoNum = v => v >= 1e6 ? (v / 10 ** Math.floor(Math.log10(v))).toFixed(2).replace(/\.?0+$/, '') + '×10' + '⁰¹²³⁴⁵⁶⁷⁸⁹'.split('').reduce((a, ch, d) => a.replaceAll(String(d), ch), String(Math.floor(Math.log10(v)))) : v < 1 ? String(v) : v.toLocaleString('en-US');
const reqIso = r => isoTgt(r) || 7;
function dustReport(F) { const r = F.r, T = r.test; if (!T || !T.particles || isoTgt(r) == null) return '';
  const n = Math.max(...DUSTS.map(k => (T.particles[k] || []).length)), lim = k => dustLim(r, k), need = reqIso(r);
  const P = k => (T.particles[k] || []).filter(v => v != null), mx = k => P(k).length ? Math.max(...P(k)) : null, av = k => P(k).length ? P(k).reduce((a, b) => a + b, 0) / P(k).length : null;
  const cell = (k, i) => { const v = (T.particles[k] || [])[i]; if (v == null) return '<td>-</td>'; const bad = v > lim(k); return `<td style="text-align:right;${bad ? 'color:#b00020;font-weight:700' : ''}">${v.toLocaleString('en-US')}</td>`; };
  const ptCls = i => Math.max(...DUSTS.map(k => { const v = (T.particles[k] || [])[i]; return v == null ? 1 : isoOf(k, v); }));
  let rows = ''; for (let i = 0; i < n; i++) { const c = ptCls(i); rows += `<tr><td>Pos ${i + 1}</td>${DUSTS.map(k => cell(k, i)).join('')}<td style="${c > need ? 'color:#b00020;font-weight:700' : ''}">${c > 9 ? '&gt; ISO 9' : 'ISO ' + c}</td><td>${DUSTS.every(k => (T.particles[k] || [])[i] == null || T.particles[k][i] <= lim(k)) ? 'ผ่าน' : '<b style="color:#b00020">ไม่ผ่าน</b>'}</td></tr>`; }
  const nf = k => P(k).filter(v => v > lim(k)).length;
  const clsBy = Object.fromEntries(DUSTS.map(k => [k, mx(k) == null ? null : isoOf(k, mx(k))])), room = Math.max(...Object.values(clsBy).filter(v => v != null));
  const sum = DUSTS.map(k => mx(k) == null ? '' : `<tr><td>≥${k} µm</td><td style="text-align:right">${mx(k).toLocaleString('en-US')}</td><td style="text-align:right">${Math.round(av(k)).toLocaleString('en-US')}</td><td style="text-align:right">${isoNum(isoLim(need, k))}</td><td><b style="${clsBy[k] > need ? 'color:#b00020' : 'color:#1a7f37'}">${isoTxt(clsBy[k])}</b></td><td>${isoTxt(isoOf(k, av(k)))}</td></tr>`).join('');
  const hl = c => c === room && c === need ? 'background:#d9f2e1' : c === room ? 'background:#fde2e2' : c === need ? 'background:#e7f0ff' : '';
  const ref = Object.keys(ISO_T).map(Number).map(c => `<tr style="${hl(c)}"><td><b>ISO ${c}</b>${c === need ? ' ← ที่ต้องการ' : ''}${c === room ? ' ← ห้องนี้' : ''}</td>${ISO_SZ.map(k => { const m = DUSTS.includes(k) && mx(k) != null && clsBy[k] === c; return `<td style="text-align:right;${m ? 'outline:2px solid #b00020;font-weight:700' : ''}">${isoNum(isoLim(c, k))}</td>`; }).join('')}<td>${ISO_FED[c] ? ISO_FED[c] + (c < 9 ? ' Cleanroom' : '') : ''}</td></tr>`).join('');
  return `<h2>ผลวัดฝุ่น (Airborne particle count)</h2><p>ที่มา: ${esc(T.by || '-')} รายงาน ${esc(T.report || '-')} วันที่ ${esc(T.date || '-')} · สภาวะ ${esc(T.state || '-')} · เกณฑ์ ISO 14644-1 Class ${need}: 0.5 µm ≤ ${lim('0.5').toLocaleString('en-US')}, 1.0 µm ≤ ${lim('1.0').toLocaleString('en-US')}, 5.0 µm ≤ ${lim('5.0').toLocaleString('en-US')} อนุภาค/ม³</p>
    <p><b>สรุป: ห้องนี้วัดได้เทียบเท่า ${isoTxt(room)}</b> ${room > need ? `ต่ำกว่าที่ต้องการ (ISO ${need}${ISO_FED[need] ? ' / FED ' + ISO_FED[need] : ''}) ${room - need > 9 ? '' : room - need} ระดับ` : `ผ่านระดับที่ต้องการ ISO ${need}`} — ตาม ISO 14644-1 ทุกจุดต้องไม่เกินค่าในตาราง จึงตัดสินจากค่าสูงสุดของทุกขนาดฝุ่น</p>
    <table><tr><th>ขนาดฝุ่น</th><th>ค่าสูงสุดที่วัดได้ /ม³</th><th>ค่าเฉลี่ย /ม³</th><th>เกณฑ์ ISO ${need}</th><th>ค่าสูงสุดตรงกับ</th><th>ค่าเฉลี่ยตรงกับ</th></tr>${sum}</table>
    <h3>เทียบตาราง ISO 14644-1 (อนุภาคสูงสุด/ม³)</h3>
    <table style="font-size:12px"><tr><th>Class</th>${ISO_SZ.map(k => `<th>≥${k} µm</th>`).join('')}<th>FED STD 209E</th></tr>${ref}</table>
    <p class="note">กรอบแดง = ระดับที่ค่าสูงสุดที่วัดได้ของขนาดนั้นตกอยู่ · พื้นฟ้า = ระดับที่ต้องการ · พื้นแดง = ระดับที่ห้องวัดได้ · ห้องนี้วัดเฉพาะ 0.5, 1.0 และ 5.0 µm</p>
    <p>เกินเกณฑ์ ISO ${need}: 0.5 µm ${nf('0.5')}/${n} จุด · 1.0 µm ${nf('1.0')}/${n} จุด · 5.0 µm ${nf('5.0')}/${n} จุด${T.ach ? ` · อัตราเปลี่ยนอากาศที่วัดได้ ${T.ach} ACH` : ''}${T.press_pa != null ? ` · ความดันห้อง ${T.press_pa} Pa` : ''}${T.temp ? ` · ${T.temp} °C / ${T.rh}%RH` : ''}</p>
    <table><tr><th>จุด</th><th>0.5 µm</th><th>1.0 µm</th><th>5.0 µm</th><th>ตรงกับ</th><th>ผล ISO ${need}</th></tr>${rows}</table>${r.items.some(i => i.t === 'dust' && i.est) ? '<p class="note">หมายเหตุ: ตำแหน่งจุดวัดบางจุดบนผังเป็นตำแหน่งสมมติ</p>' : ''}`; }
function buildDust3(F, sc, P) {
  if (!R3.dlbl) { const d = document.createElement('div'); d.className = 'lbls'; R3.renderer.domElement.parentNode.appendChild(d); R3.dlbl = d; }
  R3.dlbl.innerHTML = ''; R3.dtags = []; if (R3.dustG && R3.dustG.parent) R3.dustG.parent.remove(R3.dustG); const g = new THREE.Group(); sc.add(g); R3.dustG = g; const rr0 = room();
  for (const it of rr0.items.filter(i => i.t === 'dust')) { const di = dustInfo(it, rr0), col = new THREE.Color(dustCol(di.k)), rad = 0.12 + (di.k ? Math.min(0.4, Math.log10(Math.max(1, di.k)) * 0.22) : 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8), new THREE.MeshLambertMaterial({color: 0x6b7280})); pole.position.copy(P(it.x, 0.55, it.z)); g.add(pole);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(rad, 18, 12), new THREE.MeshLambertMaterial({color: col, transparent: true, opacity: 0.85})); ball.position.copy(P(it.x, 1.1, it.z)); g.add(ball);
    const d = document.createElement('div'); d.className = 'tag'; d.innerHTML = `<span style="color:${dustCol(di.k)}">Pos ${esc(it.pos)} · ${di.v == null ? '-' : fmtN(di.v)}${di.k ? ' (' + (di.k >= 10 ? Math.round(di.k) : f1(di.k, 1)) + '×)' : ''}</span>`; R3.dlbl.appendChild(d);
    R3.dtags.push({d, p: new THREE.Vector3(it.x - F.W / 2, 1.1 + rad + 0.15, it.z - F.L / 2)}); }
  const dv = dustOn && isoTgt(room()) != null; g.visible = dv; R3.dlbl.hidden = !dv;
}
function frameUpdate() {
  if (!R3.outer || !R3.cam) return;
  const c = R3.cam.position;
  if (R3.ceil) { const e = c.y / Math.hypot(c.x, c.y, c.z); R3.ceil.material.opacity = Math.max(0.08, Math.min(1, (0.62 - e) / 0.25)); R3.ceil.visible = R3.ceil.material.opacity > 0.09; if (R3.ceil.userData.tb) R3.ceil.userData.tb.visible = c.y < R3.H; }
  for (const w of R3.outer) { const toward = w.ax === 'z' ? c.z * w.sg > 0 : c.x * w.sg > 0; w.m.scale.y = toward ? 0.35 : R3.H; }
  const W = R3.renderer.domElement.clientWidth, H = R3.renderer.domElement.clientHeight, v = new THREE.Vector3();
  if (R3.dtags && R3.dlbl && !R3.dlbl.hidden) for (const t of R3.dtags) { v.copy(t.p).project(R3.cam); const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1; t.d.style.display = on ? '' : 'none'; if (on) t.d.style.transform = `translate(${(v.x + 1) / 2 * W}px,${(1 - v.y) / 2 * H}px) translate(-50%,-100%)`; }
  if (!R3.tags || R3.lbl.hidden) return;
  for (const t of R3.tags) { v.copy(t.p).project(R3.cam); const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    t.d.style.display = on ? '' : 'none'; if (on) t.d.style.transform = `translate(${(v.x + 1) / 2 * W}px,${(1 - v.y) / 2 * H}px) translate(-50%,-100%)`; }
}
// เครื่องวาดไม่ทัน: ลดความละเอียดภาพทีละขั้นให้การเคลื่อนไหวลื่น
function adaptRes(dt) { if (!(dt > 0) || dt >= 0.1 || !R3) return; const A = R3.ad || (R3.ad = {e: 1 / 60, n: 0}); A.e += (dt - A.e) * 0.05; if (++A.n < 70) return; const pr = R3.renderer.getPixelRatio(); if (A.e > 1 / 38 && pr > 1) { R3.renderer.setPixelRatio(Math.max(1, pr - 0.25)); A.n = 0; } }
// ---------- ซูม 3D ตามตำแหน่งเมาส์/นิ้ว: ย่อขยายรอบจุดที่ชี้ จุดนั้นจึงอยู่ใต้เมาส์ตลอด ----------
function zoomPoint(cx, cy) {
  const b = R3.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(), cam = R3.cam, F = R3.F; cam.updateMatrixWorld();
  ray.setFromCamera(new THREE.Vector2((cx - b.left) / b.width * 2 - 1, -(cy - b.top) / b.height * 2 + 1), cam);
  const T = []; R3.scene.traverseVisible(o => { const m = o.material; if (o.isMesh && !o.isInstancedMesh && m && !Array.isArray(m) && !m.transparent && !m.isShaderMaterial && o !== R3.mark) T.push(o); });
  const h = ray.intersectObjects(T)[0]; if (h) return h.point.clone();
  const far = 3 * Math.max(F.W, F.L, F.H) + cam.position.distanceTo(R3.ctl.target), p = new THREE.Vector3(); // ชี้ที่ว่าง: ใช้ระดับพื้น ถ้าไกลเกินใช้ระนาบกลางภาพ
  if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) && p.distanceTo(cam.position) < far) return p;
  const n = cam.getWorldDirection(new THREE.Vector3()); return ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, R3.ctl.target), p) ? p : R3.ctl.target.clone();
}
function zoomBy(k, P) {   // k < 1 = เข้าใกล้
  const c = R3.cam.position, t = R3.ctl.target, D = Math.max(R3.F.W, R3.F.L, R3.F.H), dt = c.distanceTo(t), dp = c.distanceTo(P);
  k = k < 1 ? Math.max(k, Math.min(1, 0.25 / dt), Math.min(1, 0.35 / dp)) : Math.min(k, Math.max(1, 8 * D / dt)); if (Math.abs(k - 1) < 1e-6) return;
  c.sub(P).multiplyScalar(k).add(P); t.sub(P).multiplyScalar(k).add(P);
}
function zoomStep() { const z = R3.zm; if (!z || !z.q) return; const n = performance.now(), d = Math.min(0.1, (n - z.t) / 1000); z.t = n; const s = reduce || Math.abs(z.q) < 0.002 ? z.q : z.q * (1 - Math.exp(-d * 16)); z.q -= s; zoomBy(Math.exp(s), z.P); }
function bindZoom(el, ctl) {
  el.addEventListener('wheel', e => { if (!R3 || !R3.scene || !R3.F) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.buttons) return;
    const n = performance.now(); let z = R3.zm; if (!z || n - z.last > 350 || Math.hypot(e.clientX - z.x, e.clientY - z.y) > 3) z = R3.zm = {P: zoomPoint(e.clientX, e.clientY), x: e.clientX, y: e.clientY, q: 0, t: n};
    if (!z.q) z.t = n; z.last = n; const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1); z.q = Math.max(-1.6, Math.min(1.6, z.q + Math.max(-0.35, Math.min(0.35, dy * (e.ctrlKey ? 0.01 : 0.0016)))));
  }, {passive: false, capture: true});
  let pd = 0, P = null; const two = e => { const [a, b] = e.touches; return [Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2]; };
  el.addEventListener('touchstart', e => { ctl.enableZoom = false; if (e.touches.length === 2 && R3 && R3.F) { const [d, x, y] = two(e); pd = d; P = zoomPoint(x, y); if (R3.zm) R3.zm.q = 0; } else P = null; }, {passive: true, capture: true});
  el.addEventListener('touchmove', e => { if (e.touches.length !== 2 || !P) return; const d = two(e)[0]; zoomBy(pd / d, P); pd = d; }, {passive: true, capture: true});
  for (const k of ['touchend', 'touchcancel']) el.addEventListener(k, e => { if (e.touches.length < 2) P = null; if (!e.touches.length) ctl.enableZoom = true; }, {passive: true, capture: true});
}
function show3d(F, lines, keepCam) {
  if (typeof THREE === 'undefined') { $('rMsg').textContent = 'โหลดตัวแสดงผล 3D ไม่ได้ ตรวจอินเทอร์เน็ต'; return; }
  const box = $('v3'), Wd = box.clientWidth, Ht = Math.round(Math.min(620, Math.max(340, Wd * 0.8)));
  if (!R3) {
    const renderer = new THREE.WebGLRenderer({antialias: true}); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setClearColor(0xf7f8fa); box.appendChild(renderer.domElement); box.style.position = 'relative'; const lbl = document.createElement('div'); lbl.className = 'lbls'; box.appendChild(lbl);
    const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 500), zc = {}, ctl = (bindZoom(renderer.domElement, zc), new THREE.OrbitControls(cam, renderer.domElement)); ctl.enableDamping = true; Object.defineProperty(zc, 'enableZoom', {set: v => { ctl.enableZoom = v; }});
    R3 = {renderer, cam, ctl, scene: null, parts: null, mode: pendingView, lbl, flowU: {time: {value: 0}}};
    const ro = new ResizeObserver(() => { const w = box.clientWidth, h = Math.round(Math.min(620, Math.max(340, w * 0.8))); renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }); ro.observe(box);
    const loop = () => { requestAnimationFrame(loop); if (!R3.scene) return; zoomStep(); R3.ctl.update(); if (!reduce && !R3.paused) { const nw = performance.now() / 1000, raw = Math.min(0.1, Math.max(0, nw - (R3.lt || nw))); R3.lt = nw; R3.sdt = R3.sdt ? R3.sdt + (raw - R3.sdt) * 0.12 : raw; R3.ft = (R3.ft || 0) + R3.sdt * flowSpd; adaptRes(raw); R3.flowU.time.value = window.__flowT ?? R3.ft; } if (R3.parts && !reduce && !R3.paused) stepParts(); if (R3.marr && !reduce && !R3.paused) stepArrows(); frameUpdate(); R3.renderer.render(R3.scene, R3.cam); };
    loop();
  }
  R3.renderer.setSize(Wd, Ht); R3.cam.aspect = Wd / Ht; R3.cam.updateProjectionMatrix();
  if (R3.scene) R3.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  const sc = new THREE.Scene(), cx = F.W / 2, cz = F.L / 2, D = Math.max(F.W, F.L, F.H), pres = R3.pres = presMode;
  R3.renderer.setClearColor(pres ? 0x2a3138 : 0xf7f8fa); R3.renderer.outputEncoding = pres ? THREE.sRGBEncoding : THREE.LinearEncoding; R3.renderer.toneMapping = pres ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; R3.renderer.toneMappingExposure = 0.8; R3.renderer.shadowMap.enabled = pres; R3.renderer.shadowMap.type = THREE.PCFSoftShadowMap; R3.renderer.shadowMap.autoUpdate = false; R3.renderer.shadowMap.needsUpdate = true; if (pres) sc.background = presBg(); $('v3').classList.toggle('pres', pres);
  const P = (x, y, z) => new THREE.Vector3(x - cx, y, z - cz);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x99a3ad, pres ? 0.35 : 0.85)); const dl = new THREE.DirectionalLight(pres ? 0xfff4e2 : 0xffffff, pres ? 1.5 : 0.55); dl.position.set(pres ? -D * 0.5 : D, D * (pres ? 1.6 : 2), pres ? D * 0.8 : D * 1.5); sc.add(dl);
  if (pres) { const q = Math.hypot(F.W, F.L) / 2 + 3; dl.castShadow = true; Object.assign(dl.shadow.camera, {left: -q, right: q, top: q, bottom: -q, near: 0.5, far: D * 5 + 20}); dl.shadow.mapSize.set(2048, 2048); dl.shadow.normalBias = 0.03; dl.shadow.radius = 3; }
  // พื้นและผนังด้านหลังโปร่งแสง
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.L), pres ? new THREE.MeshStandardMaterial({color: isoTgt(F.r) != null ? 0x4d5f59 : 0x545b60, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.4}) : new THREE.MeshLambertMaterial({color: 0xeef0f2})); floor.receiveShadow = pres; floor.rotation.x = -Math.PI / 2; floor.position.y = -0.002; sc.add(floor);
  if (!pres) { const grid = new THREE.GridHelper(Math.max(F.W, F.L) + 4, Math.round(Math.max(F.W, F.L)) + 4, 0xdde2e6, 0xe8ecef); grid.position.y = -0.01; sc.add(grid); }
  // ผนังรอบห้องสีขาวทึบ ด้านที่หันเข้ากล้องจะเตี้ยลงอัตโนมัติ
  R3.ceil = null;
  if (pres) {   // แผ่นพื้น/ฝ้าหนา + ผนังกระจกรอบห้อง
    const SL = 0.22, CL = 0.03, slabM = new THREE.MeshLambertMaterial({color: 0x8e979f});
    const fl = new THREE.Mesh(new THREE.BoxGeometry(F.W + 0.5, SL, F.L + 0.5), slabM); fl.position.y = -SL / 2 - 0.004; sc.add(fl);
    const cl = new THREE.Mesh(new THREE.BoxGeometry(F.W, CL, F.L), new THREE.MeshLambertMaterial({color: 0xb4bcc1, emissive: 0x39404a, transparent: true, opacity: 1})); cl.position.y = F.H + CL / 2; cl.renderOrder = 10; sc.add(cl); R3.ceil = cl;
    if (F.W * F.L < 900) { const t = [], y = F.H - 0.006; for (let u = 0.6; u < F.W - 0.05; u += 0.6) t.push(new THREE.Vector3(u - F.W / 2, y, -F.L / 2), new THREE.Vector3(u - F.W / 2, y, F.L / 2)); for (let u = 0.6; u < F.L - 0.05; u += 0.6) t.push(new THREE.Vector3(-F.W / 2, y, u - F.L / 2), new THREE.Vector3(F.W / 2, y, u - F.L / 2)); const tb = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(t), new THREE.LineBasicMaterial({color: 0xb9c1c7, transparent: true, opacity: 0.5})); cl.userData.tb = tb; sc.add(tb); }
    const glass = new THREE.MeshLambertMaterial({color: 0x9fc6e0, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false});
    for (const [a, rotY, x, z] of [[F.W, 0, 0, -F.L / 2], [F.W, 0, 0, F.L / 2], [F.L, Math.PI / 2, -F.W / 2, 0], [F.L, Math.PI / 2, F.W / 2, 0]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(a, F.H), glass); m.rotation.y = rotY; m.position.set(x, F.H / 2, z); sc.add(m);
}
  }
  const OW = 0.15, owM = new THREE.MeshLambertMaterial({color: 0xf6f5f1}), owE = new THREE.LineBasicMaterial({color: 0xc9c5bc});
  R3.outer = pres ? [] : [['x0', F.W + 2 * OW, OW, -F.L / 2 - OW / 2, 'z'], ['x1', F.W + 2 * OW, OW, F.L / 2 + OW / 2, 'z'], ['z0', OW, F.L, -F.W / 2 - OW / 2, 'x'], ['z1', OW, F.L, F.W / 2 + OW / 2, 'x']].map(([k, a, b, pos, ax]) => {
    const g = new THREE.BoxGeometry(a, 1, b); g.translate(0, 0.5, 0); const m = new THREE.Mesh(g, owM); const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), owE); m.add(e);
    if (ax === 'z') m.position.set(0, 0, pos); else m.position.set(pos, 0, 0); m.scale.y = F.H; sc.add(m); return {m, ax, sg: Math.sign(pos)}; });
  R3.H = F.H;
  const panel = (x, y, z, a, b, col, orient) => { if (pres) col = col === 0x1f5fbf ? 0x7fe3ff : col === 0xd81f14 ? 0xff8a50 : 0xc9a2ff; const m = new THREE.Mesh(new THREE.PlaneGeometry(a, b), new THREE.MeshBasicMaterial({color: col, transparent: true, opacity: pres ? 0.95 : 0.55, side: THREE.DoubleSide, depthWrite: false}));
    if (orient === 'h') m.rotation.x = -Math.PI / 2; if (orient === 'x') m.rotation.y = Math.PI / 2; m.position.copy(P(x, y, z)); sc.add(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({color: col})); e.rotation.copy(m.rotation); e.position.copy(m.position); sc.add(e); return m; };
  // โมเดลเสมือนจริง: โหมดนำเสนอเติมท่อที่ยังไม่ได้ต่อให้ในภาพ (ไม่แก้ผัง ไม่เปลี่ยนผลคำนวณ)
  let real = null; if (window.REAL) try { const rr = {...F.r, items: F.r.items.slice()}; if (pres && autoOn) { autoDuct(rr); }
    if (pres || !window.__noEnv) sc.environment = REAL.envMap(R3.renderer);
    real = REAL.build({r: rr, H: F.H, cx, cz, pres, theme: ductTheme, open: !!pView.open, clean: isoTgt(F.r) != null, wallInfo, onWall, kindOf, TYPES, alongDuct}); sc.add(real); pVis(real); } catch (e) { console.error(e); real = null; }
  R3.real = real;
  for (const it of F.r.items) {
    if (real && ['fan', 'duct', 'ac', 'furn', 'obs'].includes(it.t)) continue;
    if (real && ['sup', 'ret', 'exh', 'door'].includes(it.t) && pres) continue;
    if (it.t === 'fan') { const hh = it.fk === 'ahu' ? 1.2 : it.fk === 'fcu' ? 0.3 : 0.45, g = new THREE.BoxGeometry(it.w, hh, it.d), m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0x64748b, transparent: pres, opacity: pres ? 0.6 : 1}));
      m.position.copy(P(it.x, (+it.elev || F.H + 0.1) + hh / 2, it.z)); sc.add(m); const e2 = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({color: 0x1e293b})); e2.position.copy(m.position); sc.add(e2); continue; }
    if (it.t === 'duct') { const D = DK[it.dk] || DK.oth, rd = it.shape === 'round', a = (rd ? +it.dd || 300 : +it.dw || 300) / 1000, b = (rd ? +it.dd || 300 : +it.dh || 250) / 1000, y = (+it.elev || F.H + 0.1) + b / 2;
      const mat = new THREE.MeshLambertMaterial({color: D.c3, transparent: true, opacity: pres ? 0.5 : 0.8});
      // ตัดปลายช่วงท่อตรงตามรัศมีข้องอ แล้วเติมส่วนโค้งเป็นชิ้นสั้น ๆ
      const rads = it.pts.map((_, n) => n > 0 && n < it.pts.length - 1 ? bendRad(it, n) : 0);
      for (let n = 1; n < it.pts.length - 1; n++) { const rr = rads[n]; if (!(rr > 0)) continue; const [px, pz] = it.pts[n - 1], [cx, cz] = it.pts[n], [qx, qz] = it.pts[n + 1];
        const u1 = [(cx - px), (cz - pz)], l1 = Math.hypot(...u1) || 1, u2 = [(qx - cx), (qz - cz)], l2 = Math.hypot(...u2) || 1; u1[0] /= l1; u1[1] /= l1; u2[0] /= l2; u2[1] /= l2;
        const s0 = [cx - u1[0] * rr, cz - u1[1] * rr], s1 = [cx + u2[0] * rr, cz + u2[1] * rr], K = 8; let prev = s0;
        for (let k = 1; k <= K; k++) { const t = k / K, q = [(1 - t) * (1 - t) * s0[0] + 2 * (1 - t) * t * cx + t * t * s1[0], (1 - t) * (1 - t) * s0[1] + 2 * (1 - t) * t * cz + t * t * s1[1]], L = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
          const g = rd ? new THREE.CylinderGeometry(a / 2, a / 2, L + 0.02, 16) : new THREE.BoxGeometry(L + 0.02, b, a), m = new THREE.Mesh(g, mat); m.position.copy(P((q[0] + prev[0]) / 2, y, (q[1] + prev[1]) / 2));
          if (rd) { m.rotation.z = Math.PI / 2; m.rotation.y = -Math.atan2(q[1] - prev[1], q[0] - prev[0]); } else m.rotation.y = -Math.atan2(q[1] - prev[1], q[0] - prev[0]); sc.add(m); prev = q; } }
      for (let n = 1; n < it.pts.length; n++) { const [ax0, az0] = it.pts[n - 1], [bx0, bz0] = it.pts[n], L0 = Math.hypot(bx0 - ax0, bz0 - az0); if (L0 < 0.01) continue;
        const ux = (bx0 - ax0) / L0, uz = (bz0 - az0) / L0, c0 = rads[n - 1] > 0 ? rads[n - 1] : -a / 2, c1 = rads[n] > 0 ? rads[n] : -a / 2, ax = ax0 + ux * c0, az = az0 + uz * c0, bx = bx0 - ux * c1, bz = bz0 - uz * c1, L = Math.max(0.01, L0 - c0 - c1);
        const g = rd ? new THREE.CylinderGeometry(a / 2, a / 2, L, 16) : new THREE.BoxGeometry(L, b, a), m = new THREE.Mesh(g, mat);
        m.position.copy(P((ax + bx) / 2, y, (az + bz) / 2)); if (rd) { m.rotation.z = Math.PI / 2; m.rotation.y = -Math.atan2(bz - az, bx - ax); } else m.rotation.y = -Math.atan2(bz - az, bx - ax); sc.add(m); }
      // ท่อตั้ง: ปลายท่อที่ต่อกับท่ออื่นต่างระดับ หรือต่อเข้าเครื่องส่งลม
      for (const [px, pz] of [it.pts[0], it.pts[it.pts.length - 1]]) { let y2 = null;
        const f = F.r.items.find(i => i.t === 'fan' && Math.abs(px - i.x) <= i.w / 2 + 0.6 && Math.abs(pz - i.z) <= i.d / 2 + 0.6); if (f) { const hh = f.fk === 'ahu' ? 1.2 : f.fk === 'fcu' ? 0.3 : 0.45; y2 = (+f.elev || F.H + 0.1) + hh / 2; }
        if (y2 == null) for (const o of F.r.items) { if (o === it || o.t !== 'duct' || o.dk !== it.dk) continue; const ob = (o.shape === 'round' ? +o.dd || 300 : +o.dh || 250) / 1000, oy = (+o.elev || F.H + 0.1) + ob / 2; if (Math.abs(oy - y) < 0.05) continue;
          if (alongDuct([px, pz], {pts: o.pts}).dd < (o.shape === 'round' ? +o.dd || 300 : +o.dw || 300) / 2000 + 0.1) { y2 = oy; break; } }
        if (y2 == null || Math.abs(y2 - y) < 0.05) continue; const hgt = Math.abs(y2 - y), g = new THREE.BoxGeometry(Math.min(a, 0.9), hgt, Math.min(a, 0.9)), m = new THREE.Mesh(g, mat); m.position.copy(P(px, Math.min(y, y2) + hgt / 2, pz)); sc.add(m); }
      // คอท่อลงหน้ากากฝ้า (เมื่อปลายท่ออยู่ตรงหน้ากาก)
      for (const [px, pz] of [it.pts[0], it.pts[it.pts.length - 1]]) { const tm = F.r.items.find(i => ['sup', 'ret', 'exh'].includes(i.t) && !onWall(i) && Math.hypot(i.x - px, i.z - pz) < 0.06); if (!tm) continue;
        const hgt = Math.max(0.05, (+it.elev || F.H + 0.1) - F.H), nk = Math.min(a, 0.35), g = new THREE.BoxGeometry(nk, hgt, nk), m = new THREE.Mesh(g, mat); m.position.copy(P(px, F.H + hgt / 2, pz)); sc.add(m); }
      continue; }
    if (it.t === 'ac') { const box = (x, y, z, a, b, c) => { const g = new THREE.BoxGeometry(a, b, c), m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: pres ? 0x9fe9e4 : 0xf2f5f7, transparent: pres, opacity: pres ? 0.6 : 1}));
        m.position.copy(P(x, y, z)); sc.add(m); const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({color: 0x0b8f8a})); e.position.copy(m.position); sc.add(e); };
      if (it.ak === 'cas') box(it.x, F.H - 0.03, it.z, it.w, 0.05, it.w);
      else { const wi = wallInfo(it, F.r), wl = wi.key, wp = wi.pos, dep = it.ak === 'cf' ? 0.65 : 0.22, hh = it.ak === 'cf' ? 0.22 : 0.3, y = +it.my || 2.3;
        if (wl === 'x0' || wl === 'x1') box(wl === 'x0' ? wp + dep / 2 : wp - dep / 2, y, it.z, dep, hh, it.w); else box(it.x, y, wl === 'z0' ? wp + dep / 2 : wp - dep / 2, it.w, hh, dep); }
      continue; }
    if (it.t === 'sup' && TYPES[kindOf(it)].mount === 'wall') { const wi = wallInfo(it, F.r), wl = wi.key, wp = wi.pos, hg = +it.hg || 0.2, y = +it.my || F.H - 0.4;
      if (wl === 'x0' || wl === 'x1') panel(wl === 'x0' ? wp + 0.004 : wp - 0.004, y, it.z, it.w, hg, 0x1f5fbf, 'x'); else panel(it.x, y, wl === 'z0' ? wp + 0.004 : wp - 0.004, it.w, hg, 0x1f5fbf, 'z'); }
    else if (it.t === 'sup') { panel(it.x, F.H - 0.004, it.z, it.w, it.d, 0x1f5fbf, 'h');
      if (pres) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: glow(), color: 0x5fd8ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false})); const s0 = Math.max(it.w, it.d) * 2.2; sp.scale.set(s0, s0 * 0.6, 1); sp.position.copy(P(it.x, F.H - 0.15, it.z)); sc.add(sp); }
      if (!TYPES[kindOf(it)].down) { const g = new THREE.BufferGeometry().setFromPoints([P(it.x - it.w / 2, F.H - 0.006, it.z - it.d / 2), P(it.x + it.w / 2, F.H - 0.006, it.z + it.d / 2), P(it.x + it.w / 2, F.H - 0.006, it.z - it.d / 2), P(it.x - it.w / 2, F.H - 0.006, it.z + it.d / 2)]); sc.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0x0d3a80}))); } }
    else if (it.t === 'ret' || it.t === 'exh') { const col = it.t === 'ret' ? 0xd81f14 : 0x8a3ffc;
      if (it.pos === 'ceil') panel(it.x, F.H - 0.004, it.z, it.w, it.d, col, 'h');
      else { const wi = wallInfo(it, F.r), wl = wi.key, wp = wi.pos, hg = +it.hg || 0.3, y = it.pos === 'high' ? F.H - 0.25 - hg / 2 : 0.1 + hg / 2;
        if (wl === 'x0' || wl === 'x1') panel(wl === 'x0' ? wp + 0.004 : wp - 0.004, y, it.z, it.w, hg, col, 'x');
        else panel(it.x, y, wl === 'z0' ? wp + 0.004 : wp - 0.004, it.w, hg, col, 'z'); }
    } else if (it.t === 'wall') {
      const hor = wallHor(it), a = hor ? Math.min(it.x1, it.x2) : Math.min(it.z1, it.z2), b = hor ? Math.max(it.x1, it.x2) : Math.max(it.z1, it.z2), c = hor ? it.z1 : it.x1;
      const th = Math.max(0.06, +it.th || 0.12), top = +it.h > 0 ? Math.min(F.H, +it.h) : F.H;
      const ds = F.r.items.filter(d => d.t === 'door' && (d.ax === 'x') === hor && Math.abs((hor ? d.z : d.x) - c) < 0.15).map(d => [Math.max(a, (hor ? d.x : d.z) - d.w / 2), Math.min(b, (hor ? d.x : d.z) + d.w / 2), Math.min(top, +d.h || 2.1)]).filter(d => d[1] > d[0]).sort((p, q) => p[0] - q[0]);
      const pieces = []; let cur = a;
      for (const [d0, d1, dh] of ds) { if (d0 > cur) pieces.push([cur, d0, 0, top]); if (dh < top) pieces.push([d0, d1, dh, top]); cur = Math.max(cur, d1); }
      if (cur < b) pieces.push([cur, b, 0, top]);
      const gl = it.mat === 'glass', wm = gl ? new THREE.MeshLambertMaterial({color: 0x9fc6e0, transparent: true, opacity: pres ? 0.16 : 0.3, depthWrite: false}) : new THREE.MeshLambertMaterial({color: pres ? 0xd6dade : 0xf6f5f1}), em = new THREE.LineBasicMaterial({color: gl ? 0x5d6873 : 0xc9c5bc});
      for (const [p0, p1, y0, y1] of pieces) { if (p1 - p0 < 0.01 || y1 - y0 < 0.01) continue;
        const g = new THREE.BoxGeometry(hor ? p1 - p0 : th, y1 - y0, hor ? th : p1 - p0), m = new THREE.Mesh(g, wm);
        m.position.copy(hor ? P((p0 + p1) / 2, (y0 + y1) / 2, c) : P(c, (y0 + y1) / 2, (p0 + p1) / 2)); sc.add(m);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), em); e.position.copy(m.position); sc.add(e); }
    } else if (it.t === 'door') { if (it.closed) { const hh = Math.min(F.H, +it.h || 2.1), g = new THREE.BoxGeometry(it.ax === 'z' ? 0.05 : it.w, hh - 0.02, it.ax === 'z' ? it.w : 0.05), mm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0xc8a26b, transparent: pres, opacity: pres ? 0.5 : 1})); mm.position.copy(P(it.x, hh / 2 + 0.02, it.z)); sc.add(mm); }
    } else if (it.t === 'void') { const g = new THREE.BoxGeometry(it.w, F.H, it.d), mm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0x3a4048, transparent: true, opacity: pres ? 0.35 : 0.8})); mm.position.copy(P(it.x, F.H / 2, it.z)); sc.add(mm);
    } else if (it.t === 'col') { const g = it.round ? new THREE.CylinderGeometry(it.w / 2, it.w / 2, F.H, 24) : new THREE.BoxGeometry(it.w, F.H, it.d), mm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0xb9bcc0, transparent: pres, opacity: pres ? 0.5 : 1})); mm.position.copy(P(it.x, F.H / 2, it.z)); sc.add(mm);
    } else if (it.t === 'furn') { sc.add(furnMesh(it, P, pres));
    } else {
      const g = new THREE.BoxGeometry(it.w, it.h, it.d), mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({color: 0xe9e7e2}));
      mesh.position.copy(P(it.x, it.h / 2, it.z)); sc.add(mesh);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({color: 0x5a646d})); e.position.copy(mesh.position); sc.add(e);
    }
  }
  const sp = []; lines.forEach(l => { for (let i = 3; i < l.length; i += STR) sp.push(l[i]); }); sp.sort((a, b) => a - b);
  const vref = Math.max(0.05, sp[Math.floor(sp.length * 0.97)] || 0.5), mt = F.met;
  const tlo = Math.min(mt.tsup, mt.tmin), thi = Math.max(tlo + 1, mt.tmax, mt.tret);
  // สีอุณหภูมิ: ฟ้า = เย็นกว่า, ครีม = อุณหภูมิที่ต้องการ, แดง = ร้อนกว่า (ใช้ช่วงในโซนคนอยู่)
  const lo0 = Math.min(mt.tmin, mt.tocc - 0.5), hi0 = Math.max(mt.tmax, mt.tocc + 0.5);
  const tmid = mt.tset > lo0 && mt.tset < hi0 ? mt.tset : (lo0 + hi0) / 2, lo = Math.min(lo0, tmid - 0.5), hi = Math.max(hi0, tmid + 0.5);
  R3.vref = vref; vShow = vref; R3.tlo = lo; R3.thi = hi; R3.tmid = tmid; R3.valV = v => cmap(v / vref);
  R3.valT = t => hmap((t - lo) / (hi - lo));
  const cf = (l, i) => R3.valV(l[i * STR + 3]);
  // ห้องใหญ่ไม่ให้เส้นหนาตามขนาดห้อง
  const rad = Math.min(D, 14) * 0.0016 * flowThk, fg = new THREE.Group(); sc.add(fg); R3.flowG = fg;
  const plo = Math.min(mt.tsup, mt.tmin), phi = Math.max(plo + 1, mt.tmax, mt.tret);
  if (pres) fg.add(glowLines(lines, (l, i) => pmap((l[i * STR + 4] - plo) / (phi - plo)), rad * 0.8, cx, cz, (F.W + F.L + F.H) * 0.8));
  else { fg.add(tubes(lines, cf, rad, cx, cz)); fg.add(arrows(lines, cf, rad * 1.3, cx, cz, Math.max(1.5, D * 0.3))); }
  R3.plo = plo; R3.phi = phi;
  // ระนาบสี แนวนอน/แนวตั้ง
  const mat = () => new THREE.MeshBasicMaterial({transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false});
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.L), mat()); sl.rotation.x = -Math.PI / 2; sl.position.y = 1.1; sl.visible = false; sc.add(sl); R3.slice = sl;
  const vs = new THREE.Mesh(new THREE.PlaneGeometry(F.W, F.H), mat()); vs.position.set(0, F.H / 2, 0); vs.visible = false; sc.add(vs); R3.vslice = vs;
  // อนุภาค
  const per = pres ? 1 : 2, np = lines.length * per, pp = new Float32Array(np * 3), pc = new Float32Array(np * 3), st = [];
  lines.forEach(l => { for (let q = 0; q < per; q++) st.push({l, i: Math.random() * (l.length / STR)}); });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
  fg.add(new THREE.Points(pg, pres ? new THREE.PointsMaterial({size: rad * 9, map: glow(), color: 0x8fd8ee, transparent: true, opacity: 0.5, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false}) : new THREE.PointsMaterial({size: rad * 6, vertexColors: true})));
  R3.parts = {st, pp, pc, pg, cx, cz, ds: 0.3 * Math.min(F.hx, F.hy, F.hz)};
  R3.marr = null;
  if (pres && lines.length) {   // ลูกศรทิศทางลมที่วิ่งตามเส้น
    const pick = lines.filter((l, i) => i % Math.max(1, Math.round(lines.length / 160)) === 0), cone = new THREE.ConeGeometry(rad * 3, rad * 10, 10); cone.translate(0, rad * 4, 0);
    const mesh = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({transparent: true, opacity: 0.6, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false}), pick.length * 2);
    const st2 = []; pick.forEach(l => { const n = l.length / STR; for (let q = 0; q < 2; q++) st2.push({l, i: Math.random() * n * 0.7}); });
    fg.add(mesh); R3.marr = {mesh, st: st2, cx, cz, ds: 0.3 * Math.min(F.hx, F.hy, F.hz), maxL: (F.W + F.L) * 0.7, last: null, col: (l, i) => pmap((l[i * STR + 4] - plo) / (phi - plo))};
    stepArrows(true);
  }
  const mk = new THREE.Mesh(new THREE.SphereGeometry(rad * 4, 16, 12), new THREE.MeshBasicMaterial({color: 0x111111})); mk.visible = false; sc.add(mk); R3.mark = mk; R3.floor = floor; R3.F = F; R3.lines = lines;
  if (pres) sc.traverse(o => { const m = o.material; if (m && m.color && !m.isShaderMaterial && !(o.name || '').startsWith('real-') && !m.__l) { m.color.convertSRGBToLinear(); m.__l = 1; } if (o.isMesh && m && m.isMeshLambertMaterial && !m.transparent) o.receiveShadow = true; });
  R3.scene = sc;
  const radS = Math.hypot(F.W, F.H, F.L) / 2, dist = radS / Math.sin(THREE.MathUtils.degToRad(R3.cam.fov / 2)) * (R3.cam.aspect < 1 ? 1.2 / R3.cam.aspect : 1.0), dv = (pres ? new THREE.Vector3(1, 0.42, 1.3) : new THREE.Vector3(1, 0.85, 1.15)).normalize().multiplyScalar(dist * (pres ? 0.95 : 1));
  if (!keepCam) { R3.cam.position.set(dv.x, F.H * 0.4 + dv.y, dv.z); R3.ctl.target.set(0, F.H * 0.4, 0); R3.ctl.update(); }
  $('rSliceY').max = (F.H - 0.05).toFixed(2); $('rVSliceZ').max = (F.L - 0.05).toFixed(2); if (+$('rVSliceZ').value > F.L) $('rVSliceZ').value = (F.L / 2).toFixed(2);
  stepParts(true); buildLabels(F); R3.sc3 = sc; R3.P3 = P; buildDust3(F, sc, P); achUI(); setView(R3.mode || 'flow', !!R3.shown); R3.shown = true;
}
function stepArrows(init) {
  const A = R3.marr; if (!A) return; const t = R3.flowU.time.value, dt = init || A.last === null ? 0 : Math.max(0, Math.min(0.1, t - A.last)); A.last = t;
  const w = A.w || (A.w = {M: new THREE.Matrix4(), Q: new THREE.Quaternion(), D: new THREE.Vector3(), Y: new THREE.Vector3(0, 1, 0), S: new THREE.Vector3(), P: new THREE.Vector3(), C: new THREE.Color()});
  A.st.forEach((s, n) => {
    const l = s.l, cnt = l.length / STR;
    if (!s.lim) { let acc = 0, j = 1; for (; j < cnt; j++) { const o = j * STR, p = o - STR; acc += Math.hypot(l[o] - l[p], l[o + 1] - l[p + 1], l[o + 2] - l[p + 2]); if (acc > A.maxL) break; } s.lim = Math.max(2, Math.min(cnt - 1, j - 1)); }
    const j = rideLine(s, dt * 1.25, s.lim), f = s.f, a = j * STR, b = a + STR, x = l[a] + (l[b] - l[a]) * f, y = l[a + 1] + (l[b + 1] - l[a + 1]) * f, z = l[a + 2] + (l[b + 2] - l[a + 2]) * f;
    // ทิศจากช่วงหน้า-หลังแบบเฉลี่ย หัวลูกศรจึงหมุนนุ่ม
    const g = (q, c) => { const u = Math.min(cnt - 1, q) * STR, v = Math.min(cnt - 1, q + 1) * STR; return l[u + c] + (l[v + c] - l[u + c]) * f; }, k0 = Math.max(0, j - 2); w.D.set(g(j + 3, 0) - g(k0, 0), g(j + 3, 1) - g(k0, 1), g(j + 3, 2) - g(k0, 2)); if (w.D.lengthSq() < 1e-10) w.D.set(0, -1, 0); w.D.normalize();
    const e = s.T[s.lim], q = Math.max(0, Math.min(1, s.t / Math.min(1, e * 0.2), (e - s.t) / Math.min(1, e * 0.2))); w.S.setScalar(Math.max(0.001, q * q * (3 - 2 * q)));
    w.Q.setFromUnitVectors(w.Y, w.D); w.P.set(x - A.cx, y, z - A.cz); w.M.compose(w.P, w.Q, w.S); A.mesh.setMatrixAt(n, w.M);
    const c = A.col(l, j); A.mesh.setColorAt(n, w.C.setRGB(Math.min(1, c[0] * 1.3), Math.min(1, c[1] * 1.3), Math.min(1, c[2] * 1.3)));
  });
  A.mesh.instanceMatrix.needsUpdate = true; if (A.mesh.instanceColor) A.mesh.instanceColor.needsUpdate = true;
}
let last = performance.now();
function stepParts(init) {
  const P = R3.parts, dt = init ? 0 : (R3.sdt || 0) * flowSpd * (R3.pres ? 1.25 : 2.5);
  P.st.forEach((s, n) => { const l = s.l, a = rideLine(s, dt) * STR, b = a + STR, f = s.f;
    P.pp[n * 3] = l[a] + (l[b] - l[a]) * f - P.cx; P.pp[n * 3 + 1] = l[a + 1] + (l[b + 1] - l[a + 1]) * f; P.pp[n * 3 + 2] = l[a + 2] + (l[b + 2] - l[a + 2]) * f - P.cz;
    P.pc[n * 3] = P.pc[n * 3 + 1] = P.pc[n * 3 + 2] = 1;
  });
  P.pg.attributes.position.needsUpdate = true; P.pg.attributes.color.needsUpdate = true;
}

const r0 = () => room();
// ช่องความสบาย (ห้องทั่วไปไม่มี PMV/PPD)
function cmfUI(F) {
    const c = F.cmf, sens = p => p < -2.5 ? 'หนาว' : p < -1.5 ? 'เย็น' : p < -0.5 ? 'ค่อนข้างเย็น' : p <= 0.5 ? 'สบาย' : p <= 1.5 ? 'ค่อนข้างอุ่น' : p <= 2.5 ? 'อุ่น' : 'ร้อน';
    const g = (v, good, warn) => v >= good ? '' : v >= warn ? 'hi' : 'lo';
    $('rCmf').innerHTML = [
      [f1(c.adpi * 100, 0) + '%', 'ADPI (ควร ≥ 80%)', g(c.adpi, 0.8, 0.7)],
      ...(!pmvOn(F.r) ? [] : [[`${f1(c.pmv, 2)} · ${sens(c.pmv)}`, `PMV เฉลี่ย (−0.5 ถึง +0.5 = สบาย)`, Math.abs(c.pmv) <= 0.5 ? '' : Math.abs(c.pmv) <= 1 ? 'hi' : 'lo'],
      [f1(c.ppd, 0) + '%', 'PPD คนที่ไม่พอใจ (ควร ≤ 10%)', c.ppd <= 10 ? '' : c.ppd <= 20 ? 'hi' : 'lo'],
      [f1(c.pmvOk * 100, 0) + '%', 'พื้นที่ที่ |PMV| ≤ 0.5', g(c.pmvOk, 0.8, 0.5)]]),
      [f1(c.drBad * 100, 0) + '%', pmvOn(F.r) ? 'พื้นที่ลมโกรก DR > 20%' : 'พื้นที่ลมโกรก DR > 20% (แจ้งเพื่อทราบ)', !pmvOn(F.r) || c.drBad <= 0.1 ? '' : c.drBad <= 0.25 ? 'hi' : 'lo'],
      [f1(c.ageOcc / 60, 1) + ' นาที', `อายุอากาศเฉลี่ยโซนคน (ค่าระบาย ${f1(c.tauN / 60, 1)} นาที)`, ''],
      [f1(c.eff * 100, 0) + '%', 'ประสิทธิภาพการเปลี่ยนอากาศ (ผสมดี 50%, แทนที่ > 50%)', c.eff >= 0.45 ? '' : 'hi']
    ].map(([b, s, k]) => `<div><b class="${k}">${b}</b><span>${s}</span></div>`).join('') + (pmvOn(F.r) ? `<p class="note" style="grid-column:1/-1;margin:0">คำนวณที่ ${f1(c.met, 1)} met · ${f1(c.clo, 1)} clo · ความชื้น ${f1(c.rh, 0)}% · อุณหภูมิผิวผนังเท่าอุณหภูมิอากาศ (ISO 7730, ASHRAE 55)</p>` : '');
}
// กล่องตรวจตามเกณฑ์ (เรียกซ้ำได้เมื่อเปลี่ยนข้อกำหนด ISO โดยไม่ต้องจำลองใหม่)
function stdUI(F) {
    { const {P, rows} = stdChecks(F);
      $('rStd').innerHTML = `<b>${P ? `ตรวจตามชนิดห้อง "${esc(P.n)}" (${esc(P.std)})` : 'ตรวจตามเกณฑ์ความสบายทั่วไป (เลือกชนิดห้องเพื่อตรวจตามมาตรฐานเฉพาะ)'}</b><ul style="margin:6px 0 0;padding-left:18px">${rows.map(o => `<li class="${o.ok ? '' : 'lo'}"><b>${o.ok ? '✓ ผ่าน' : '✗ ไม่ผ่าน'}</b> ${o.label} <span class="note">(${o.val})</span></li>`).join('')}</ul>${pmvOn(F.r) ? '' : `<p class="note" style="margin:6px 0 0">แจ้งเพื่อทราบ: พื้นที่ลมโกรก ${f1(F.cmf.drBad * 100, 0)}% ของโซนคน (ห้องทั่วไปไม่มีเกณฑ์กำหนด)</p>`}${rows.some(o => !o.ok) ? '<p class="note" style="margin:6px 0 0">กด "แก้ให้ผ่านเกณฑ์" ให้ระบบปรับแก้ให้อัตโนมัติ</p>' : ''}`; $('rStd').hidden = false; }
}
async function doRun(quiet) {
  $('rMsg').textContent = 'กำลังเตรียมการคำนวณ…'; $('rMsg2').textContent = 'กำลังคำนวณ… ผลจะแสดงในกรอบด้านล่าง'; $('rMsg2').className = 'note'; $('rRun').disabled = true;
  const t0 = performance.now();
  try {
    const F = await runSim($('rQ').value); lastF = F; window.__lf = F;
    const lines = trace(F, $('rAll').checked, +$('rDens').value);
    show3d(F, lines);
    const m = F.met;
    const ok = m.load <= m.cap;
    $('rTmp').innerHTML = [
      [f1(m.tocc, 1) + ' °C', 'อุณหภูมิเฉลี่ยโซนคน 0.1–1.8 ม.'], [`${f1(m.tmin, 1)}–${f1(m.tmax, 1)} °C`, 'ต่ำสุด–สูงสุดในโซนคน'],
      [m.tret == null ? '–' : f1(m.tret, 1) + ' °C', 'อุณหภูมิลมกลับ'], [f1(m.grad, 1) + ' °C', 'ความต่างระดับศีรษะ 1.1 ม. กับพื้น' + (m.grad > 3 ? ' (เกิน 3 °C)' : '')],
      [f1(m.load, 0) + ' W', 'ความร้อนรวมในห้อง'], [f1(m.cap, 0) + ' W', `ทำความเย็นได้ (sensible) ที่ห้อง ${f1(m.tset, 0)} °C`],
      [f1(m.rhCalc, 0) + '%', `ความชื้นสัมพัทธ์ที่คำนวณ (${f1(m.wRoom * 1000, 1)} g/kg)`], ...(m.acLoad != null ? [[f1(m.acLoad * 100, 0) + '%', 'แอร์ทำงาน (% ของความเย็นเต็มที่ ตามเทอร์โมสตัท)']] : [])
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('') +
      `<p style="grid-column:1/-1;margin:0;font-weight:600" class="${ok ? '' : 'lo'}">${ok ? `ลมพอสำหรับความร้อนนี้ ห้องเฉลี่ยราว ${f1(m.tmix, 1)} °C ตามสมดุลพลังงาน` : `ลมไม่พอ ห้องจะอุ่นกว่า ${f1(m.tset, 0)} °C (เฉลี่ยราว ${f1(m.tmix, 1)} °C) เพิ่ม CFM หรือลดอุณหภูมิลมจ่าย`}</p>`;
    cmfUI(F);
    stdUI(F);
    $('rMet').innerHTML = [
      [f1(F.Qs / CFM, 0) + ' CFM', 'ลมจ่ายรวม'], [`${f1(m.qr, 0)} / ${f1(m.qe, 0)}`, 'ลมกลับ / ลมดูดทิ้ง (CFM)'], [f1(achInfo(F.r, F).sim, 1), `อัตราเปลี่ยนอากาศ ACH (ครั้ง/ชม.) · ปริมาตร ${Math.round(achInfo(F.r, F).vol).toLocaleString('en-US')} ม³`],
      [f1(m.mean, 2) + ' m/s', 'ความเร็วเฉลี่ยโซนคน 0.1–1.8 ม.'], [f1(m.still * 100, 0) + '%', 'โซนคนที่ลมนิ่ง < 0.05 m/s'],
      [f1(m.draft * 100, 0) + '%', 'โซนคนที่ลมแรง > 0.25 m/s (เสี่ยงรู้สึกลมโกรก)'], [`${F.nx}×${F.ny}×${F.nz}`, 'จำนวนช่องคำนวณ']
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
    pressUI(F);
    { const c2 = F.cmf, pr = m.press && m.press.on && m.press.rooms.length ? Math.min(...m.press.rooms.filter(o => !o.fixed).map(o => o.p)) : null, a = achInfo(room(), F);
      room().simSum = {at: new Date().toISOString(), Qs: Math.round(F.Qs / CFM), ach: +f1(a.sim, 1), tocc: +f1(m.tocc, 1), tmin: +f1(m.tmin, 1), tmax: +f1(m.tmax, 1), grad: +f1(m.grad, 1), rh: +f1(m.rhCalc, 0), pmv: +f1(c2.pmv, 2), ppd: +f1(c2.ppd, 0), adpi: +f1(c2.adpi * 100, 0), dr: +f1(c2.drBad * 100, 0), age: +f1(c2.ageOcc / 60, 1), eff: +f1(c2.eff * 100, 0), still: +f1(m.still * 100, 0), press: pr == null ? null : +f1(pr, 1),
        checks: stdChecks(F).rows.map(o => ({k: o.k, label: o.label, ok: o.ok, val: String(o.val)}))}; AF.changed(); }
    $('rMsg').textContent = `คำนวณเสร็จใน ${f1((performance.now() - t0) / 1000, 1)} วินาที (จำลองเวลาจริง ${f1(F.time, 0)} วินาที) · ลากเพื่อหมุน บีบเพื่อซูม`;
    if (!quiet) { $('rMsg2').textContent = 'เสร็จแล้ว เลื่อนลงดูผล 3D'; $('v3').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'center'}); }
    $('rRun').disabled = false; return F;
  } catch (err) { const m = err.message || String(err); $('rMsg').textContent = m; $('rMsg2').textContent = '⚠ ' + m; $('rMsg2').className = 'lo'; console.error(err); $('rRun').disabled = false; if (quiet) throw err; }
}
$('rRun').addEventListener('click', () => doRun());
// รายการตรวจตามมาตรฐาน (ใช้ทั้งแสดงผลและปุ่มแก้ให้ผ่าน)
// ห้องที่มีผลวัดฝุ่นแต่ยังไม่ได้เลือกชนิดห้อง: ถือเป็นคลีนรูมตามเกณฑ์ในรายงาน
const effPreset = r => r.isoCls === 'none' ? (/^iso\d$/.test(r.preset || '') ? '' : r.preset) : isoSet(r) ? (PRESETS[r.preset] && !/^iso\d$/.test(r.preset) ? r.preset : 'iso' + r.isoCls) : PRESETS[r.preset] ? r.preset : r.test && r.test.particles ? (+((r.test.limits || {})['0.5']) > 352000 ? 'iso8' : 'iso7') : r.preset;
// ตั้งค่าห้องตามชนิดห้องให้เหมาะสม: คน (ตามพื้นที่สุทธิ), ไฟ, อุปกรณ์, อุณหภูมิ, ความชื้น, ลมจ่าย (จากสมดุลความร้อน), อากาศภายนอก
function presetApply(r, P) { const RQ = /14644/.test(P.std) ? reqOf(r) : {}, voids = r.items.filter(i => i.t === 'void').reduce((a, v) => a + v.w * v.d, 0), area = Math.max(1, r.W * r.L - voids), vol = area * r.H;
  const tset = RQ.t ? (RQ.t[0] + RQ.t[1]) / 2 : P.tset, rh = RQ.rh ? (RQ.rh[0] + RQ.rh[1]) / 2 : P.rh, people = Math.max(1, Math.round(area / P.ap)), clean = /14644|170/.test(P.std), ach = RQ.ach || P.ach;
  Object.assign(r.th, {people, light: P.light, eq: P.eq, tset, rh, met: P.met, clo: P.clo});
  // ลมจ่าย: ใช้ลมของหัวจ่ายที่มี (หรือขั้นต่ำตาม ACH) แล้วหาอุณหภูมิลมจ่ายจากความร้อนรวม
  const sup = r.items.filter(i => i.t === 'sup'), qSup = sup.reduce((a, i) => a + supCfm(i), 0), qAch = ach * vol / 1.699, q = Math.max(qSup, clean ? qAch : 0) * CFM;
  const load = people * 75 + (P.light + P.eq) * area + (+r.th.env || 0);
  let ts = q > 0 ? tset - load / (1.2 * 1005 * q) : tset - 10; ts = Math.round(Math.max(12.5, Math.min(clean ? tset - 2 : 18, ts)) * 2) / 2; r.th.ts = ts; r.items.forEach(i => { if (i.t === 'sup') i.ts = ''; });
  let oa, oaWhy; if (P.rp) { oa = (P.rp * people + P.ra * area) * 2.119; oaWhy = 'ASHRAE 62.1'; } else if (P.oach) { oa = P.oach * vol / 1.699; oaWhy = `ASHRAE 170 ${P.oach} ACH`; }
  else if (clean) { oa = Math.max((2.5 * people + 0.3 * area) * 2.119, 0.1 * Math.max(qSup, qAch)); oaWhy = 'คน + 10% ของลมจ่าย เพื่อรักษาแรงดันบวก'; } else { oa = (2.5 * people + 0.3 * area) * 2.119; oaWhy = 'ขั้นต่ำ ASHRAE 62.1'; }
  r.th.oa = Math.ceil(oa / 5) * 5; return {ach, oaWhy}; }
function stdChecks(F) {
  const m = F.met, c = F.cmf; let P = PRESETS[effPreset(F.r)]; const th = F.r.th, rows = [], chk = (k, ok, label, val, x) => rows.push(Object.assign({k, ok, label, val}, x || {}));
  const acsI = F.r.items.filter(i => i.t === 'ac'), vol = F.r.W * F.r.L * F.r.H, qac = acsI.reduce((a, i) => a + acCfm(i), 0), clean = P && /14644|170/.test(P.std);
  const volA = achInfo(F.r, F).vol, achX = (clean && qac ? Math.max(0, F.Qs / CFM - qac) : F.Qs / CFM) * 1.699 / volA, oaT = (+th.oa || 0) + acsI.reduce((a, i) => a + Math.min(acCfm(i), Math.max(0, +i.oa || 0)), 0);
  const RQ = reqOf(F.r); if (P && /14644/.test(P.std) && (RQ.ach || RQ.t || RQ.press)) P = Object.assign({}, P, RQ.ach ? {ach: RQ.ach} : {}, RQ.t ? {tr: RQ.t} : {}, RQ.rh ? {rhr: RQ.rh} : {});
  if (P) { chk('ach', achX >= P.ach, `อัตราเปลี่ยนอากาศ ≥ ${P.ach} ACH${RQ.ach ? (RQ.achBy ? ` (อ้างอิง${esc(RQ.achBy)})` : ` (${esc(RQ.by || 'ผู้ใช้')} กำหนด)`) : ''}${clean && qac ? ' (ไม่นับลมหมุนเวียนของแอร์ เพราะไม่ผ่านแผ่นกรองของระบบ)' : ''}`, f1(achX, 1) + ' ACH', {need: P.ach * volA / 1.699, have: achX * volA / 1.699});
    if (P.rp) { const need = (P.rp * (+th.people || 0) + P.ra * F.r.W * F.r.L) * 2.119; chk('oa', oaT >= need, `อากาศภายนอก (OA) ≥ ${f1(need, 0)} CFM — ASHRAE 62.1: ${P.rp} L/s ต่อคน + ${P.ra} L/s ต่อ m²`, f1(oaT, 0) + ' CFM', {need}); }
    if (P.oach) { const need = P.oach * vol / 1.699; chk('oa', oaT >= need, `อากาศภายนอก (OA) ≥ ${P.oach} ACH = ${f1(need, 0)} CFM (ASHRAE 170)`, f1(oaT, 0) + ' CFM', {need}); }
    chk('temp', m.tocc >= P.tr[0] && m.tocc <= P.tr[1], `อุณหภูมิโซนคน ${P.tr[0]}–${P.tr[1]} °C`, f1(m.tocc, 1) + ' °C');
    if (P.rhr) chk('rh', c.rh >= P.rhr[0] && c.rh <= P.rhr[1], `ความชื้น ${P.rhr[0]}–${P.rhr[1]}%`, f1(c.rh, 0) + '%');
    const pr = m.press; if (pr && pr.on && pr.rooms.length && (P.down || /14644|170/.test(P.std))) { const need = RQ.press || (/14644/.test(P.std) ? 5 : 2.5), ps = pr.rooms.filter(o => !o.fixed).map(o => o.p), mn = Math.min(...ps), mx = Math.max(...ps); chk('press', mn >= need && mx <= 30, `แรงดันห้องเป็นบวก +${need} ถึง +30 Pa (${/14644/.test(P.std) ? 'ISO 14644-4 แนะนำ 5–20 Pa' : 'ASHRAE 170'} · เกิน 30 Pa ประตูเปิดยาก)`, mn === mx ? f1(mn, 1) + ' Pa' : `${f1(mn, 1)} ถึง ${f1(mx, 1)} Pa`, {need}); }
    if (P.adpi) chk('adpi', c.adpi >= 0.8, 'ADPI ≥ 80%', f1(c.adpi * 100, 0) + '%');
    if (P.down) chk('down', F.r.items.some(i => i.t === 'sup' && TYPES[kindOf(i)].down), 'มีหัวจ่ายแบบลงตรง (HEPA/laminar) เหนือพื้นที่ทำงาน', 'ตรวจจากชนิดหน้ากาก'); }
  if (!P && !pmvOn(F.r)) chk('temp', Math.abs(m.tocc - m.tset) <= 2, `อุณหภูมิโซนคน ${f1(m.tset - 2, 0)}–${f1(m.tset + 2, 0)} °C (ที่ตั้งไว้ ±2)`, f1(m.tocc, 1) + ' °C');
  if (pmvOn(F.r)) chk('pmv', Math.abs(c.pmv) <= 0.5, 'PMV −0.5 ถึง +0.5 (ISO 7730 ระดับ B)', f1(c.pmv, 2)); if (pmvOn(F.r) && !(P && /14644/.test(P.std))) chk('dr', c.drBad <= 0.2, 'พื้นที่ลมโกรก DR > 20% ไม่เกิน 20%', f1(c.drBad * 100, 0) + '%');
  chk('grad', m.grad <= 3, 'ความต่างอุณหภูมิศีรษะ–พื้น ≤ 3 °C (ASHRAE 55)', f1(m.grad, 1) + ' °C');
  return {P, rows};
}
// ---------- เปรียบเทียบโปรเจกต์ (เช่น Before / After) ----------
let cmpHtml = '', cmpOther = null, cmpAB = null;
// ประเมินฝุ่นหลังปรับปรุง (โปรเจกต์ออกแบบที่มีผลวัดห้องเดิมเป็น baseline): ฝุ่น ∝ แหล่งฝุ่น ÷ ลมสะอาด (สมมติผสมทั่วห้อง)
function dustEstimate(r, cut = 0) { const B = r.baseline; if (r.test || !B || !B.particles || !+B.supply_cfm || isoTgt(r) == null) return null;
  const qN = r.items.filter(i => i.t === 'sup').reduce((a, i) => a + supCfm(i), 0); if (!qN) return null; const f = +B.supply_cfm / qN * (1 - cut), res = {f, qB: +B.supply_cfm, qN, cut, size: {}};
  const n = Math.max(...DUSTS.map(k => (B.particles[k] || []).length));
  for (const k of DUSTS) { const P = (B.particles[k] || []).map(v => v * f); if (!P.length) continue; const mx = Math.max(...P), av = P.reduce((a, b) => a + b, 0) / P.length;
    res.size[k] = {mx, av, cls: isoOf(k, mx), clsAv: isoOf(k, av), pass: P.filter(v => v <= dustLim(r, k)).length, n: P.length}; }
  res.pts = []; for (let i = 0; i < n; i++) res.pts.push(Math.max(...DUSTS.map(k => { const v = (B.particles[k] || [])[i]; return v == null ? 1 : isoOf(k, v * f); })));
  res.cls = Math.max(...Object.values(res.size).map(o => o.cls)); return res; }
function dustEstReport(r) { const cuts = [0, ...((r.dustEst && r.dustEst.cuts) || [0.5, 0.8])].filter((v, i, a) => a.indexOf(v) === i), E = cuts.map(c => dustEstimate(r, c)).filter(Boolean); if (!E.length) return '';
  const B = r.baseline, need = reqIso(r), cnt = pts => { const m = {}; pts.forEach(c => { m[c] = (m[c] || 0) + 1; }); return Object.keys(m).sort((a, b) => a - b).map(c => `ISO ${c > 9 ? '>9' : c}: ${m[c]}`).join(' · '); };
  const iso = c => c > 9 ? '>ISO 9' : 'ISO ' + c, rows = [];
  const basePts = []; for (let i = 0; i < (B.particles['0.5'] || []).length; i++) basePts.push(Math.max(...DUSTS.map(k => { const v = (B.particles[k] || [])[i]; return v == null ? 1 : isoOf(k, v); })));
  for (const k of DUSTS) { const P = B.particles[k] || []; if (!P.length) continue; const mx = Math.max(...P), av = P.reduce((a, b) => a + b, 0) / P.length;
    rows.push(`<tr><td>≥${k} µm สูงสุด</td><td>${fmtN(mx)} · ${isoTxt(isoOf(k, mx))}</td>${E.map(o => `<td>${fmtN(o.size[k].mx)} · ${isoTxt(o.size[k].cls)}</td>`).join('')}</tr>`);
    rows.push(`<tr><td>≥${k} µm เฉลี่ย</td><td>${fmtN(av)} · ${iso(isoOf(k, av))}</td>${E.map(o => `<td>${fmtN(o.size[k].av)} · ${iso(o.size[k].clsAv)}</td>`).join('')}</tr>`);
    rows.push(`<tr><td>จุดผ่าน ISO ${need} (≥${k} µm)</td><td>${P.filter(v => v <= dustLim(r, k)).length}/${P.length}</td>${E.map(o => `<td>${o.size[k].pass}/${o.size[k].n}</td>`).join('')}</tr>`); }
  rows.push(`<tr><td>จำนวนจุดตามระดับ</td><td>${cnt(basePts)}</td>${E.map(o => `<td>${cnt(o.pts)}</td>`).join('')}</tr>`);
  const head = E.map(o => `<th>${o.cut ? `ลม ${Math.round(o.qN).toLocaleString('en-US')} CFM + แหล่งฝุ่นลด ${Math.round(o.cut * 100)}%` : `เพิ่มลมอย่างเดียว ${Math.round(o.qN).toLocaleString('en-US')} CFM`}</th>`).join('');
  const vol = +B.volume_m3 || +B.volume || r.W * r.L * r.H, worst = Math.max(...DUSTS.map(k => Math.max(...(B.particles[k] || [0])) / dustLim(r, k)));
  return `<h2>ประเมินฝุ่นหลังปรับปรุง (ค่าประเมิน ยังไม่ใช่ผลวัด)</h2><p>ฐาน: ผลวัดห้องเดิม ${esc(B.by || '')} ${esc(B.report || '')} ${esc(B.date || '')} ที่ลมจ่าย ${(+B.supply_cfm).toLocaleString('en-US')} CFM · สมมติฝุ่นในห้องแปรผันตามแหล่งฝุ่น ÷ ลมสะอาด (อากาศผสมทั่วห้อง) ผลจริงอาจต่างตามการกระจายลมและแหล่งฝุ่นจริง</p>
    <table><tr><th>หัวข้อ</th><th>ห้องเดิม (วัดจริง)</th>${head}</tr>${rows.join('')}</table>
    ${r.dustEst && r.dustEst.note ? `<p>${esc(r.dustEst.note)}</p>` : ''}
    <p class="note">ถ้าเพิ่มลมอย่างเดียว ต้องใช้ราว ${Math.round(worst * B.supply_cfm * 1.699 / vol).toLocaleString('en-US')} ACH ทุกจุดจึงจะผ่าน ISO ${need} ซึ่งทำไม่ได้จริง จึงต้องลดแหล่งฝุ่นควบคู่ (HEPA ใหม่ + leak test, แรงดันห้องบวก, การแต่งกาย/เครื่องจักร)</p>`; }
function projSum(r, nm) { const sup = r.items.filter(i => i.t === 'sup'), fans = r.items.filter(i => i.t === 'fan'), T = r.test || {}, a = achInfo(r, null), S0 = r.simSum || null, S = S0 && !pmvOn(r) ? Object.assign({}, S0, {pmv: null, ppd: null, checks: (S0.checks || []).filter(o => o.k !== 'pmv' && o.k !== 'dr')}) : S0;
  const iso = {}; if (T.particles && isoTgt(r) != null) for (const k of DUSTS) { const P = (T.particles[k] || []).filter(v => v != null); if (P.length) iso[k] = {mx: Math.max(...P), av: P.reduce((x, y) => x + y, 0) / P.length, cls: isoOf(k, Math.max(...P)), nf: P.filter(v => v > dustLim(r, k)).length, n: P.length}; }
  if (!T.particles) { const E = dustEstimate(r, 0); if (E) for (const k of DUSTS) if (E.size[k]) iso[k] = {mx: E.size[k].mx, av: E.size[k].av, cls: E.size[k].cls, nf: E.size[k].n - E.size[k].pass, n: E.size[k].n, est: 1}; }
  const act = fans.map(f => fanActual(f, r)).filter(Boolean)[0];
  return {nm, r, S, a, nSup: sup.length, qDesign: sup.reduce((x, i) => x + (+i.cfm || 0), 0), qMeas: sup.reduce((x, i) => x + (+i.meas || 0), 0), nRet: r.items.filter(i => i.t === 'ret').length, nDuct: r.items.filter(i => i.t === 'duct').length,
    fans: fans.map(f => { const a = fanActual(f, r); return {name: f.name || 'เครื่อง', qr: +f.qr || 0, esp: +f.esp || 0, eff: Math.round(fanEff(f) * 100), act: a ? Math.round(a.pct * 100) : null}; }), act: act ? Math.round(act.pct * 100) : null, T, iso, ts: +r.th.ts, oa: +r.th.oa || 0, tset: +r.th.tset}; }
function cmpTable(A, B) { // A = เทียบกับ (เช่น Before), B = โปรเจกต์นี้ (เช่น After)
  const fmt = (v, u = '', d = 0) => v == null || v === '' || Number.isNaN(v) ? '–' : (typeof v === 'number' ? (d ? f1(v, d) : Math.round(v).toLocaleString('en-US')) : esc(v)) + (u ? ' ' + u : '');
  const diff = (x, y, better, d = 0) => { if (x == null || y == null || typeof x !== 'number' || typeof y !== 'number') return ''; const dv = y - x; if (Math.abs(dv) < 10 ** -d / 2) return '<span class="note">เท่าเดิม</span>';
    const good = better === 'up' ? dv > 0 : better === 'down' ? dv < 0 : null; return `<b style="color:${good == null ? 'inherit' : good ? '#1a7f37' : '#b00020'}">${dv > 0 ? '+' : '−'}${d ? f1(Math.abs(dv), d) : Math.round(Math.abs(dv)).toLocaleString('en-US')}${x ? ` (${dv > 0 ? '+' : '−'}${Math.round(Math.abs(dv / x) * 100)}%)` : ''}</b>`; };
  const rows = [], sec = t => rows.push(`<tr><th colspan="4" style="text-align:left;background:var(--soft)">${t}</th></tr>`), row = (l, x, y, u, better, d) => rows.push(`<tr><td style="text-align:left">${l}</td><td>${fmt(x, u, d)}</td><td>${fmt(y, u, d)}</td><td>${diff(x, y, better, d)}</td></tr>`);
  sec('ระบบลม'); row('จำนวนหัวจ่าย', A.nSup, B.nSup, 'หัว', 'up'); row('ลมจ่ายรวมตามแบบ (กรอกที่หัวจ่าย)', A.qDesign, B.qDesign, 'CFM', 'up'); row('ลมจ่ายรวมจากท่อ/พัดลม (ผลจำลองล่าสุด)', A.S && A.S.Qs, B.S && B.S.Qs, 'CFM', 'up'); row('ลมวัดจริงที่หัวจ่ายรวม', A.qMeas || null, B.qMeas || null, 'CFM', 'up'); row('ช่องลมกลับ', A.nRet, B.nRet, 'จุด'); row('ท่อดัก', A.nDuct, B.nDuct, 'เส้น');
  row('อุณหภูมิลมจ่าย', A.ts, B.ts, '°C', null, 1); row('อากาศภายนอก (OA)', A.oa, B.oa, 'CFM');
  const nf = Math.max(A.fans.length, B.fans.length); for (let i = 0; i < nf; i++) { const x = A.fans[i], y = B.fans[i]; row(`เครื่อง ${esc((y || x).name)}: ลมตามสเปค`, x && x.qr, y && y.qr, 'CFM', 'up'); row(`เครื่อง ${esc((y || x).name)}: ตั้งทำงานที่`, x && x.eff, y && y.eff, '%', 'up'); row(`เครื่อง ${esc((y || x).name)}: ทำได้จริงจากค่าวัด`, x && x.act, y && y.act, '%', 'up'); }
  sec('อัตราเปลี่ยนอากาศ (ACH)' + (reqOf(B.r).ach ? ` — เป้า ${reqOf(B.r).ach} ACH` : '')); row('ผลจำลอง', A.S && A.S.ach, B.S && B.S.ach, 'ACH', 'up', 1); row('วัดจริง', A.a.meas, B.a.meas, 'ACH', 'up', 1); row('สเปคเครื่อง × ประสิทธิภาพ', A.a.spec, B.a.spec, 'ACH', 'up', 1);
  sec('ผลวัดจริงหน้างาน'); row('รายงาน', A.T.report ? `${A.T.report} (${A.T.date || ''})` : null, B.T.report ? `${B.T.report} (${B.T.date || ''})` : null);
  for (const k of DUSTS) { const x = A.iso[k], y = B.iso[k]; if (!x && !y) continue; row(`ฝุ่น ≥${k} µm สูงสุด${(x && x.est) || (y && y.est) ? ' <small class="note">(* = ประเมิน)</small>' : ''}`, x && x.mx, y && y.mx, '/ม³', 'down'); rows.push(`<tr><td style="text-align:left">ฝุ่น ≥${k} µm ตรงกับ</td><td>${x ? isoTxt(x.cls) + (x.est ? '*' : '') : '–'}</td><td>${y ? isoTxt(y.cls) + (y.est ? '*' : '') : '–'}</td><td>${x && y ? (y.cls < x.cls ? `<b style="color:#1a7f37">ดีขึ้น ${x.cls - y.cls} ระดับ</b>` : y.cls > x.cls ? `<b style="color:#b00020">แย่ลง ${y.cls - x.cls} ระดับ</b>` : '<span class="note">เท่าเดิม</span>') : ''}</td></tr>`); row(`จุดที่เกิน ISO 7 (≥${k} µm)`, x && x.nf, y && y.nf, 'จุด', 'down'); }
  row('แรงดันห้องวัดจริง', A.T.press_pa ?? null, B.T.press_pa ?? null, 'Pa', 'up', 2); row('อุณหภูมิวัดจริง', A.T.temp ?? null, B.T.temp ?? null, '°C', null, 1); row('ความชื้นวัดจริง', A.T.rh ?? null, B.T.rh ?? null, '%RH', null, 1);
  sec('ผลจำลอง'); const s1 = A.S || {}, s2 = B.S || {};
  row('อุณหภูมิโซนคน', s1.tocc, s2.tocc, '°C', null, 1); if (s1.pmv != null || s2.pmv != null) { row('PMV', s1.pmv, s2.pmv, '', null, 2); row('PPD คนไม่พอใจ', s1.ppd, s2.ppd, '%', 'down'); } row('ADPI', s1.adpi, s2.adpi, '%', 'up'); row('พื้นที่ลมโกรก', s1.dr, s2.dr, '%', pmvOn(A.r) || pmvOn(B.r) ? 'down' : null);
  row('อายุอากาศเฉลี่ยโซนคน', s1.age, s2.age, 'นาที', 'down', 1); row('ประสิทธิภาพการเปลี่ยนอากาศ', s1.eff, s2.eff, '%', 'up'); row('โซนลมนิ่ง < 0.05 m/s', s1.still, s2.still, '%', 'down'); row('แรงดันห้อง (จำลอง)', s1.press, s2.press, 'Pa', 'up', 1);
  const ck = new Map(); for (const [S, i] of [[s1, 0], [s2, 1]]) for (const o of S.checks || []) { const k = o.label; if (!ck.has(k)) ck.set(k, [null, null]); ck.get(k)[i] = o; }
  if (ck.size) { sec('ผ่านเกณฑ์'); for (const [l, [x, y]] of ck) rows.push(`<tr><td style="text-align:left">${l}</td><td>${x ? (x.ok ? '✓ ' : '<b class="lo">✗</b> ') + esc(x.val) : '–'}</td><td>${y ? (y.ok ? '✓ ' : '<b class="lo">✗</b> ') + esc(y.val) : '–'}</td><td>${x && y && x.ok !== y.ok ? (y.ok ? '<b style="color:#1a7f37">ผ่านแล้ว</b>' : '<b style="color:#b00020">ไม่ผ่านแล้ว</b>') : ''}</td></tr>`); }
  const when = S => S && S.at ? new Date(S.at).toLocaleString('th-TH', {dateStyle: 'short', timeStyle: 'short'}) : 'ยังไม่มีผลจำลองที่บันทึกไว้';
  return `<div style="overflow-x:auto"><table class="stack cmp" style="font-size:13px;min-width:560px"><thead><tr><th style="text-align:left">หัวข้อ</th><th>${esc(A.nm)}</th><th>${esc(B.nm)}</th><th>ผลต่าง</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="note">ผลจำลอง: ${esc(A.nm)} — ${when(A.S)} · ${esc(B.nm)} — ${when(B.S)} · ผลจำลองของโปรเจกต์ที่เทียบมาจากการกด "จำลอง 3D" แล้วบันทึกครั้งล่าสุดของโปรเจกต์นั้น · สีเขียว = ดีขึ้น สีแดง = แย่ลง</p>`; }
async function cmpOpen() { const box = $('rCmpBox'); box.hidden = false; const sb = AF.sb; if (!sb) { box.innerHTML = '<p class="lo">ต้องเข้าสู่ระบบก่อนจึงจะเปรียบเทียบได้</p>'; return; }
  box.innerHTML = '<p class="note">กำลังโหลดรายการโปรเจกต์…</p>'; const {data, error} = await sb.from('airflow_projects').select('id,name,updated_at').order('updated_at', {ascending: false}).limit(300);
  if (error) { box.innerHTML = `<p class="lo">โหลดรายการไม่สำเร็จ: ${esc(error.message)}</p>`; return; }
  const cur = AF.S.name || '', guess = cmpOther || (data.find(p => p.name !== cur && /before/i.test(p.name) && cur && p.name.toLowerCase().startsWith(cur.toLowerCase().replace(/\s*(before|after)\s*$/i, ''))) || data.find(p => p.name !== cur && /before/i.test(p.name)) || {}).id;
  box.innerHTML = `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><label for="rCmpSel">เทียบ "${esc(cur || 'โปรเจกต์นี้')}" กับ</label><select id="rCmpSel" style="width:auto;max-width:100%"><option value="">— เลือกโปรเจกต์ —</option>${data.filter(p => p.name !== cur).map(p => `<option value="${p.id}"${p.id === guess ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select><button id="rCmpX" type="button">ปิด</button></div><div id="rCmpRes"></div>`;
  if (guess) cmpRun(guess); }
async function cmpRun(id) { cmpOther = id; const out = $('rCmpRes'); if (!id) { out.innerHTML = ''; cmpHtml = ''; return; } out.innerHTML = '<p class="note">กำลังโหลด…</p>';
  const {data, error} = await AF.sb.from('airflow_projects').select('name,data').eq('id', id).single(); if (error || !data || !data.data || !data.data.room) { out.innerHTML = '<p class="lo">เปิดโปรเจกต์นั้นไม่ได้</p>'; return; }
  const A = projSum(data.data.room, data.name), B = projSum(room(), AF.S.name || 'โปรเจกต์นี้'); cmpHtml = cmpTable(A, B); cmpAB = [A, B];
  out.innerHTML = `<div class="row" style="margin:8px 0"><button class="pri" id="rCmpPdf" type="button">ดาวน์โหลดรายงานเปรียบเทียบ (PDF)</button></div>` + cmpHtml + '<p class="note">ตารางนี้จะใส่ในรายงาน PDF ด้วย เมื่อกด "รายงาน PDF" ขณะเปิดการเปรียบเทียบอยู่ · ปุ่ม "ดาวน์โหลดรายงานเปรียบเทียบ" ออกรายงานเฉพาะการเปรียบเทียบ (เลือก "บันทึกเป็น PDF" ในหน้าพิมพ์)</p>'; }
function cmpReport() { if (!cmpAB) return; const [A, B] = cmpAB, el = $('report'), now = new Date(), who = ($('hdrWho') ? $('hdrWho').textContent : '').split('·')[0].trim();
  const n0 = (v, d = 0) => v == null || Number.isNaN(+v) ? '–' : d ? f1(+v, d) : Math.round(+v).toLocaleString('en-US');
  const dl = (x, y, better, d = 0, pct = true) => { if (x == null || y == null) return ''; const dv = y - x; if (Math.abs(dv) < 10 ** -d / 2) return '<span class="cd n">เท่าเดิม</span>'; const g = better === 'up' ? dv > 0 : better === 'down' ? dv < 0 : null;
    return `<span class="cd ${g == null ? 'n' : g ? 'g' : 'b'}">${dv > 0 ? '▲ +' : '▼ −'}${pct && x ? Math.round(Math.abs(dv / x) * 100) + '%' : d ? f1(Math.abs(dv), d) : Math.round(Math.abs(dv)).toLocaleString('en-US')}</span>`; };
  const sA = A.S || {}, sB = B.S || {}, RQ = reqOf(B.r), ref = RQ.ach || A.a.tgt || B.a.tgt || 0, refBy = RQ.achBy || (RQ.ach ? (RQ.by || '') + ' กำหนด' : B.a.by || '');
  const kpi = (l, x, y, u, better, d, pct) => `<div class="ck"><span class="cl">${l}</span><b>${n0(y, d)} <small>${u}</small></b><span class="cf">${esc(A.nm)}: ${n0(x, d)} ${u}</span>${dl(x, y, better, d, pct)}</div>`;
  const mx = Math.max(ref ? ref * 1.25 : 0, (sA.ach || 0) * 1.2, (sB.ach || 0) * 1.2, 10), bh = v => Math.max(0, (v || 0) / mx * 120);
  const bar = (v, x, lab, cls) => `<rect x="${x}" y="${140 - bh(v)}" width="70" height="${bh(v)}" rx="4" class="${cls}"/><text x="${x + 35}" y="${134 - bh(v)}" text-anchor="middle" class="bv">${v == null ? '–' : f1(v, 1)}</text><text x="${x + 35}" y="156" text-anchor="middle" class="bl">${esc(lab.length > 22 ? lab.slice(0, 21) + '…' : lab)}</text>`;
  const chart = `<svg viewBox="0 0 330 165" class="cch">${ref ? `<line x1="20" x2="320" y1="${140 - bh(ref)}" y2="${140 - bh(ref)}" class="rl"/><text x="318" y="${136 - bh(ref)}" text-anchor="end" class="rt">${refBy ? 'อ้างอิง' : 'เป้า'} ${ref} ACH</text>` : ''}<line x1="20" x2="320" y1="140" y2="140" stroke="#cfd6e0"/>${bar(sA.ach, 60, A.nm, 'ba')}${bar(sB.ach, 200, B.nm, 'bb')}</svg>`;
  const ckB = (sB.checks || []), okN = ckB.filter(o => o.ok).length, bad = ckB.filter(o => !o.ok);
  const pts = []; if (sA.Qs && sB.Qs) pts.push(`ลมจ่ายรวม${sB.Qs >= sA.Qs ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.round(Math.abs(sB.Qs / sA.Qs - 1) * 100)}% จาก ${n0(sA.Qs)} เป็น ${n0(sB.Qs)} CFM`);
  if (sA.ach != null && sB.ach != null) pts.push(`อัตราเปลี่ยนอากาศจาก ${f1(sA.ach, 1)} เป็น ${f1(sB.ach, 1)} ACH${ref ? (sB.ach >= ref ? ` ถึงค่า${refBy ? 'อ้างอิง' : 'เป้า'} ${ref} ACH แล้ว` : ` ยังต่ำกว่าค่า${refBy ? 'อ้างอิง' : 'เป้า'} ${ref} ACH`) : ''}`);
  if (sB.tocc != null) pts.push(`อุณหภูมิโซนคน ${f1(sB.tocc, 1)} °C${sB.pmv != null ? ` · PMV ${f1(sB.pmv, 2)} · PPD ${n0(sB.ppd)}%` : ''}`);
  for (const k of DUSTS) { const x = A.iso[k], y = B.iso[k]; if (x && y) { pts.push(`ฝุ่น ≥${k} µm สูงสุด ${isoTxt(x.cls)}${x.est ? '*' : ''} → ${isoTxt(y.cls)}${y.est ? '*' : ''}${y.cls < x.cls ? ` (ดีขึ้น ${x.cls - y.cls} ระดับ)` : y.cls > x.cls ? ' (แย่ลง)' : ' (ระดับเท่าเดิม)'}`); break; } }
  if (ckB.length) pts.push(`${esc(B.nm)} ผ่านเกณฑ์ ${okN}/${ckB.length} ข้อ${bad.length ? ' · ยังไม่ผ่าน: ' + bad.map(o => esc(o.label.replace(/\s*\(.*$/, ''))).join(', ') : ''}`);
  const volL = P => `${esc(P.nm)}: ${n0(P.a.vol)} ม³ (${esc(P.a.volSrc || '')})`;
  const when = S => S && S.at ? new Date(S.at).toLocaleString('th-TH', {dateStyle: 'medium', timeStyle: 'short'}) : 'ยังไม่มีผลจำลองที่บันทึก';
  el.className = 'cmpr';
  el.innerHTML = `<div class="cb"><div class="cbl"><img src="logo.png" alt=""><span>ECONOVA ENGINEERING</span></div><div class="ck2">AIRFLOW SIMULATION · COMPARISON REPORT</div><h1>รายงานเปรียบเทียบผลจำลองระบบปรับอากาศ</h1><p class="cs">${esc(A.nm)} <b>เทียบกับ</b> ${esc(B.nm)}</p>
    <div class="cm"><div><i>จัดทำโดย</i>${esc(who || 'Econova Engineering')}</div><div><i>วันที่ออกรายงาน</i>${now.toLocaleDateString('th-TH', {dateStyle: 'long'})}</div><div><i>ผลจำลอง ${esc(A.nm)}</i>${when(A.S)}</div><div><i>ผลจำลอง ${esc(B.nm)}</i>${when(B.S)}</div></div></div>
  <h2><span>1</span>ผลลัพธ์หลัก</h2>
  <div class="cks">${kpi('ลมจ่ายรวม', sA.Qs, sB.Qs, 'CFM', 'up', 0, true)}${kpi('อัตราเปลี่ยนอากาศ', sA.ach, sB.ach, 'ACH', 'up', 1, true)}${kpi('อุณหภูมิโซนคน', sA.tocc, sB.tocc, '°C', null, 1, false)}${sA.pmv != null || sB.pmv != null ? kpi('PMV', sA.pmv, sB.pmv, '', null, 2, false) : kpi('พื้นที่ลมโกรก', sA.dr, sB.dr, '%', null, 0, false)}</div>
  <div class="c2"><div class="cc"><h3>อัตราเปลี่ยนอากาศ (ACH)</h3>${chart}<p class="cn">ACH = ลมจ่าย (CFM) × 1.699 ÷ ปริมาตรห้อง (ม³)<br>${volL(A)}<br>${volL(B)}</p></div>
    <div class="cc"><h3>สรุปประเด็น</h3><ul class="cp">${pts.map(t => `<li>${t}</li>`).join('')}</ul></div></div>
  <h2 class="pb"><span>2</span>ตารางเปรียบเทียบรายละเอียด</h2>${cmpHtml}
  <p class="cn">* = ค่าประเมินจากปริมาณลมสะอาด ไม่ใช่ค่าวัดจริง · ผลจำลองเป็นค่าเพื่อเปรียบเทียบทางเลือก ควรยืนยันด้วยการตรวจวัดหน้างาน</p>
  <div class="csg"><div>จัดทำโดย</div><div>ตรวจสอบโดย</div><div>รับทราบโดย</div></div>
  <p class="rf">Airflow Simulator · Econova Engineering · airflow.econovaengineer.com</p>`;
  const done = () => { el.className = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  const img = el.querySelector('img'); const go = () => { try { window.print(); } catch (e) { $('rMsg2').textContent = 'เบราว์เซอร์นี้สั่งพิมพ์ไม่ได้'; } };
  img && !img.complete ? (img.onload = img.onerror = go) : go(); }
function pressUI(F) {
  const pr = F.met.press, el = $('rPress'); $('rPressW').hidden = !(pr && pr.on); if (!pr || !pr.on) { el.innerHTML = ''; return; }
  const rows = pr.rooms.map((o, n) => `<tr><td>ห้อง ${n + 1}<br><small class="note">X ${f1(o.x0, 1)}–${f1(o.x1, 1)} · Z ${f1(o.z0, 1)}–${f1(o.z1, 1)}</small></td><td><b class="${o.p < -0.5 ? 'lo' : ''}">${o.fixed ? 'อ้างอิง 0' : (o.p >= 0 ? '+' : '') + f1(o.p, 1)} Pa</b></td><td>${f1(o.extra, 0)}</td><td>${f1(o.leak, 0)}${o.open ? ` · โซน ${f1(o.open, 0)}` : ''}</td></tr>`).join('');
  const drs = pr.doors.map((d, n) => `<li>ประตูปิดที่ X ${f1(d.x, 1)} Z ${f1(d.z, 1)}: ต่างกัน ${f1(Math.abs(d.dp), 1)} Pa ลมไหล ${f1(Math.abs(d.q), 0)} CFM ${d.q >= 0 ? '→' : '←'} (ร่อง ${f1(d.A, 3)} m²)</li>`).join('');
  el.innerHTML = `<table class="stack"><thead><tr><th>ห้อง</th><th>แรงดัน</th><th>ลมเกิน CFM</th><th>รั่วออก CFM</th></tr></thead><tbody>${rows}</tbody></table>${drs ? `<ul style="font-size:14px">${drs}</ul>` : ''}
    <p class="note">ลมเกิน = ลมจ่าย − ลมกลับ/ดูดทิ้งที่กำหนด CFM ไว้ ส่วนนี้รั่วออกทางร่องประตูและรอยต่อ ยิ่งห้องแน่น แรงดันยิ่งสูง (คิดแบบช่องรั่ว Cd 0.61)${pr.infil > 1 ? ` · มีอากาศภายนอกรั่วเข้า ${f1(pr.infil, 0)} CFM (คิดเป็นความร้อนเพิ่มแล้ว)` : ''}</p>`;
}

// ---------- ปรับแก้อัตโนมัติ ----------
// เป้าหมาย: อุณหภูมิโซนคน ≈ อุณหภูมิที่ต้องการ, ลมไม่แรงจนมีเสียง, ใช้ลมไม่เกินจำเป็น
async function autoTune() {
  const r = room(), RHO = 1.2, CP = 1005, tset = +r.th.tset || 25, log = [], btn = $('rAuto');
  const sups = () => r.items.filter(i => i.t === 'sup' && supCfm(i) > 0);
  const acs = r.items.filter(i => i.t === 'ac'), btuSum = () => acs.reduce((a, i) => a + (+i.btu || 0), 0);
  if (!sups().length && !acs.length) { $('rMsg2').textContent = 'ยังไม่มีหัวจ่ายหรือแอร์ในห้อง'; $('rMsg2').className = 'lo'; return; }
  const h0 = hist.length, s0 = snapNow();
  btn.disabled = true; const st = msg => { $('rMsg2').textContent = msg; $('rMsg2').className = 'note'; };
  try {
    st('ปรับแก้อัตโนมัติ: คำนวณสภาพปัจจุบัน…');
    let F = await doRun(true); const before = {tocc: F.met.tocc, pmv: F.cmf.pmv, adpi: F.cmf.adpi, ppd: F.cmf.ppd, cfm: F.Qs / CFM, ts: +r.th.ts, btu: btuSum()};
    // 1) สมดุลพลังงาน: หาอุณหภูมิลมจ่าย หรือปริมาณลมที่ต้องใช้
    const load = F.met.load, Qs = F.Qs;
    if (acs.length) {   // มีแอร์: เลือกขนาด BTU ให้พอกับความร้อนส่วนที่หัวจ่ายลมยังรับไม่ไหว (เผื่อ 10%)
      const capSup = sups().reduce((a, i) => a + Math.max(0, RHO * CP * supCfm(i) * CFM * (tset - supTs(i))), 0), needW = Math.max(0, load - capSup) * 1.1, cur = Math.max(1, btuSum());
      let short = 0;
      for (const it of acs) { const T = ACT[it.ak] || ACT.wall, ks = Object.keys(T.btu).map(Number).sort((a, b) => a - b), want = needW * (+it.btu || 12000) / cur / (0.2931 * 0.75);
        let nb = ks.find(k => k >= want); if (!nb) { nb = ks[ks.length - 1]; short++; } nb = Math.max(ks[0], nb); if (nb !== +it.btu) { it.btu = nb; derive(it, 'btu'); } it.ts = ''; }
      log.push(`เลือกขนาดแอร์จากความร้อนในห้อง ${f1(load, 0)} W: รวม ${f1(before.btu, 0)} → ${f1(btuSum(), 0)} BTU`);
      if (short) log.push(`แอร์ ${short} เครื่องใช้ขนาดใหญ่สุดของประเภทนั้นแล้วยังไม่พอ ควรเพิ่มจำนวนแอร์`);
      if (acs.some(i => +i.cfm > 0)) log.push('แอร์บางเครื่องกรอก CFM เองไว้ จึงคงค่า CFM นั้น');
    }
    if (sups().length && !acs.length) {
    let ts = tset - load / (RHO * CP * Qs) - 0.5, f = 1;
    const free = sups().filter(i => !i.term);
    if (ts < 12.5) { ts = 13; f = load / (RHO * CP * Qs * (tset - 0.5 - ts)); }
    else if (ts > 18.5) { ts = 17; f = Math.max(0.35, load / (RHO * CP * Qs * (tset - 0.5 - ts))); }
    if (Math.abs(f - 1) > 0.03 && free.length) { const fixedQ = sups().filter(i => i.term).reduce((a, i) => a + supCfm(i), 0), totQ = Qs / CFM, need = totQ * f - fixedQ, curFree = free.reduce((a, i) => a + +i.cfm, 0);
      const k = Math.max(0.3, need / Math.max(1, curFree)); free.forEach(i => { i.cfm = Math.round(i.cfm * k / 5) * 5; });
      log.push(`ปรับลมจ่ายหัวที่กรอกเอง ×${f1(k, 2)} (รวม ${f1(before.cfm, 0)} → ${f1(free.reduce((a, i) => a + +i.cfm, 0) + fixedQ, 0)} CFM)`); }
    else if (Math.abs(f - 1) > 0.03) log.push('หัวจ่ายทุกหัวผูกกับระบบท่อ จึงไม่ปรับ CFM ให้ (ปรับที่ระบบท่อแทน)');
    r.th.ts = Math.round(ts * 2) / 2; r.items.forEach(i => { if (i.t === 'sup') i.ts = ''; });
    if (r.th.ts !== before.ts) log.push(`ตั้งอุณหภูมิลมจ่ายจากสมดุลพลังงาน ${f1(before.ts, 1)} → ${f1(r.th.ts, 1)} °C`);
    }
    // 2) ขนาดหน้ากากให้ลมไม่แรงจนมีเสียง
    let rs = 0; for (const it of sups()) { const sg = suggestSize(it); if (sg && sg !== it.size && TYPES[kindOf(it)].sizes) { it.size = sg; derive(it, 'size'); rs++; } }
    if (rs) log.push(`เปลี่ยนขนาดหน้ากาก ${rs} หัว ให้ความเร็วลมเหมาะสม`);
    syncRoom(); save(); draw(); props();
    // 3) จำลองซ้ำแล้วแก้อุณหภูมิลมจ่ายจากผลจริง
    for (let it = 1; it <= 3; it++) {
      st(`ปรับแก้อัตโนมัติ: จำลองรอบที่ ${it}…`);
      F = await doRun(true); const err = tset - F.met.tocc;
      if (Math.abs(err) <= 0.4) break;
      if (acs.length) {   // แอร์: ปรับอุณหภูมิลมออก (เหมือนเทอร์โมสตัทลดรอบคอมเพรสเซอร์)
        let moved = false; for (const a of acs) { const o = acTs(a), n = Math.round(Math.min(20, Math.max(10, o + 0.85 * err)) * 2) / 2; if (Math.abs(n - o) >= 0.25) { a.ts = n; moved = true; } }
        if (!moved) break; save(); log.push(`รอบ ${it}: โซนคนได้ ${f1(F.met.tocc, 1)} °C → ปรับลมออกแอร์เป็น ${acs.map(a => f1(acTs(a), 1)).join(', ')} °C`); continue; }
      const nts = Math.min(19, Math.max(12, r.th.ts + 0.85 * err)); if (Math.abs(nts - r.th.ts) < 0.25) break;
      r.th.ts = Math.round(nts * 2) / 2; syncRoom(); save(); log.push(`รอบ ${it}: โซนคนได้ ${f1(F.met.tocc, 1)} °C → ปรับลมจ่ายเป็น ${f1(r.th.ts, 1)} °C`);
    }
    const a = F.cmf, ok = Math.abs(tset - F.met.tocc) <= 0.6;
    const tips = [];
    if (pmvOn(r) && a.drBad > 0.2) tips.push('ยังมีลมโกรกบางจุด ลองย้ายหัวจ่ายออกจากตำแหน่งที่คนนั่ง หรือใช้หน้ากากแบบ swirl/perforated');
    if (a.adpi < 0.7) tips.push('ADPI ยังต่ำ ลองกระจายหัวจ่ายให้ทั่วห้องมากขึ้น');
    if (a.eff < 0.4) tips.push('อากาศหมุนวนไม่ทั่ว ลองย้ายช่องลมกลับให้ห่างจากหัวจ่าย');
    for (const fn of r.items.filter(i => i.t === 'fan')) { const o = fanDesign(fn, 'fromTerms'); if (o.err) continue;
      log.push(`เครื่อง ${fn.name || (FANT[fn.fk] || FANT.fcu).n.split(' ')[0]}: เลือกขนาดท่อ ${o.nD} เส้น หน้ากาก ${o.nT} จุดตาม CFM ใหม่ · ต้องการ ${Math.round(o.qD).toLocaleString('en-US')} CFM @ ${Math.round(o.espReq)} Pa${o.qD > (+fn.qr || 0) * 1.05 || o.espReq > (+fn.esp || 0) * 1.05 ? ' (เกินพิกัดเครื่อง ควรเลือกเครื่องใหญ่ขึ้น)' : ' (เครื่องรับได้)'}`); }
    $('rAutoLog').innerHTML = `<b>${ok ? 'ปรับเสร็จ ห้องใกล้อุณหภูมิที่ต้องการแล้ว' : 'ปรับได้ใกล้ที่สุดเท่าที่ทำได้'}</b><table class="stack"><thead><tr><th>ค่า</th><th>ก่อน</th><th>หลัง</th></tr></thead><tbody>${[
      ['อุณหภูมิโซนคน', f1(before.tocc, 1) + ' °C', f1(F.met.tocc, 1) + ' °C'], ...(pmvOn(r) ? [['PMV', f1(before.pmv, 2), f1(a.pmv, 2)], ['PPD', f1(before.ppd, 0) + '%', f1(a.ppd, 0) + '%']] : []),
      ['ADPI', f1(before.adpi * 100, 0) + '%', f1(a.adpi * 100, 0) + '%'], ['ลมจ่ายรวม', f1(before.cfm, 0) + ' CFM', f1(F.Qs / CFM, 0) + ' CFM'], ['อุณหภูมิลมจ่าย', f1(before.ts, 1) + ' °C', f1(r.th.ts, 1) + ' °C'], ...(acs.length ? [['แอร์รวม', f1(before.btu, 0) + ' BTU', f1(btuSum(), 0) + ' BTU']] : [])
    ].map(row => `<tr><td>${row[0]}</td><td>${row[1]}</td><td>${row[2]}</td></tr>`).join('')}</tbody></table>
      <ul>${log.map(l => `<li>${esc(l)}</li>`).join('')}${tips.map(t => `<li><b>คำแนะนำ:</b> ${esc(t)}</li>`).join('')}</ul><p class="note">ไม่พอใจผล กด "↶ ย้อน" เพื่อกลับค่าเดิมได้</p>`;
    $('rAutoLog').hidden = false; st('ปรับแก้อัตโนมัติเสร็จแล้ว ดูสรุปด้านล่างปุ่ม'); $('rAutoLog').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'center'});
  } catch (e) { $('rMsg2').textContent = '⚠ ' + (e.message || e); $('rMsg2').className = 'lo'; }
  if (snapNow() !== s0) { hist.length = h0; hist.push(s0); fut = []; lastSnap = snapNow(); undoUI(); }
  btn.disabled = false;
}
$('rAuto').addEventListener('click', autoTune);

// ระยะจากขอบหน้ากากถึงผนัง/พื้นที่นอกห้องในทิศ x, X, z, Z (ใช้ปิดด้านที่พ่นชนผนัง ตามหลักการติดตั้งจริง)
function wallGap(it, dir, r) {
  const ax = dir.toLowerCase() === 'x', sg = dir === dir.toUpperCase() ? 1 : -1, c0 = ax ? it.x : it.z, half = (ax ? it.w : it.d) / 2, o = ax ? it.z : it.x;
  let best = sg > 0 ? (ax ? r.W : r.L) - (c0 + half) : c0 - half;
  for (const w of r.items) {
    if (w.t === 'wall' && !(+w.h > 0 && +w.h < r.H - 0.3)) { const hor = wallHor(w); if (hor === ax) continue; const p = hor ? w.z1 : w.x1, lo = hor ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2), hi = hor ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2);
      if (o < lo || o > hi) continue; const d = (p - c0) * sg - half; if (d >= -0.01 && d < best) best = d; }
    if (w.t === 'void') { const lo = ax ? w.z - w.d / 2 : w.x - w.w / 2, hi = ax ? w.z + w.d / 2 : w.x + w.w / 2; if (o < lo || o > hi) continue;
      const near = sg > 0 ? (ax ? w.x - w.w / 2 : w.z - w.d / 2) : (ax ? w.x + w.w / 2 : w.z + w.d / 2), d = (near - c0) * sg - half; if (d >= -0.01 && d < best) best = d; } }
  return best;
}
// ---------- สรุปว่าต้องแก้ตรงไหน: เทียบรายการก่อน/หลัง ----------
const TN = {sup: 'หัวจ่าย', ret: 'ช่องลมกลับ', exh: 'ดูดทิ้ง', ac: 'แอร์', fan: 'เครื่องส่งลม', duct: 'ท่อ', wall: 'ผนัง', col: 'เสา'};
const FN = {eff: 'ตั้งเครื่องที่ % ของสเปค', cfm: 'ลม (CFM)', size: 'ขนาดหน้ากาก', kind: 'ชนิดหน้ากาก', blow: 'ทิศพ่นลม', tilt: 'มุมใบปรับทิศ', ts: 'อุณหภูมิลมจ่าย', btu: 'ขนาดแอร์ BTU', oa: 'อากาศภายนอก CFM', dw: 'ท่อกว้าง', dh: 'ท่อสูง', dd: 'ท่อกลม Ø', qr: 'ลมเครื่อง', esp: 'แรงดันเครื่อง'};
const itName = it => `${TN[it.t] || it.t}${it.name ? ' ' + esc(it.name) : ''}`, itPos = it => it.t === 'duct' ? '' : ` <small class="note">(X ${f1(it.x, 1)}, Z ${f1(it.z, 1)})</small>`;
const fv = (k, v) => v === '' || v == null ? 'อัตโนมัติ' : k === 'blow' ? String(v).length + ' ทิศ' : k === 'tilt' ? v + '°' : k === 'ts' ? v + ' °C' : typeof v === 'number' ? v.toLocaleString('en-US') : v;
function fixDiff(js0, r) { const a = JSON.parse(js0), A = new Map(a.items.map(i => [i.id, i])), B = new Map(r.items.map(i => [i.id, i])), raw = [], marks = new Set(), rows = { push: o => raw.push(o) };
  const thL = {ts: 'อุณหภูมิลมจ่ายรวม', oa: 'อากาศภายนอก (OA) CFM', tset: 'อุณหภูมิที่ต้องการ'};
  for (const k of Object.keys(thL)) if (String(a.th[k] ?? '') !== String(r.th[k] ?? '')) rows.push({w: 'ค่าตั้งระบบ', what: thL[k], from: fv(k, a.th[k]), to: fv(k, r.th[k])});
  for (const it of r.items) { const o = A.get(it.id); if (!o) { if (!TN[it.t]) continue; marks.add(it.id); rows.push({id: it.id, w: itName(it) + itPos(it), what: 'ติดตั้งเพิ่ม', from: '-', to: `${it.size || ''} ${it.cfm ? it.cfm + ' CFM' : ''}`}); continue; }
    if (it.x != null && Math.hypot((+it.x || 0) - (+o.x || 0), (+it.z || 0) - (+o.z || 0)) > 0.05) { marks.add(it.id); rows.push({id: it.id, w: itName(it) + itPos(it), what: 'ย้ายตำแหน่ง', from: `X ${f1(o.x, 1)}, Z ${f1(o.z, 1)}`, to: `X ${f1(it.x, 1)}, Z ${f1(it.z, 1)}`}); }
    for (const k of Object.keys(FN)) if ((k in it || k in o) && String(o[k] ?? '') !== String(it[k] ?? '')) { marks.add(it.id); rows.push({id: it.id, w: itName(it) + itPos(it), what: FN[k], from: fv(k, o[k]), to: fv(k, it[k])}); } }
  for (const o of a.items) if (!B.has(o.id) && TN[o.t]) rows.push({w: itName(o) + itPos(o), what: 'ถอดออก', from: o.size || '', to: '-'});
  const g = new Map(); for (const o of raw) { const key = o.id || o.w; if (!g.has(key)) g.set(key, {id: o.id, w: o.w, ch: []}); g.get(key).ch.push(o); }
  return {rows: [...g.values()], n: raw.length, marks}; }
// ---------- คำแนะนำจากผลวัดจริงหน้างาน (เช่น รายงานทดสอบคลีนรูม) ----------
function measAdvice(r, F) { const T = r.test; if (!T || !T.particles || isoTgt(r) == null) return '';
  const sup0 = r.items.filter(i => i.t === 'sup'), sup = sup0.some(i => +i.meas > 0) ? sup0.filter(i => +i.meas > 0) : sup0, mq = i => +i.meas > 0 ? +i.meas : +i.cfm || 0, Q = +T.supply_cfm || sup.reduce((a, i) => a + mq(i), 0), vol = (+T.volume || +T.volume_m3) || r.W * r.L * r.H;
  const cls = isoTgt(r), RQ = reqOf(r), achT = RQ.ach || (PRESETS['iso' + cls] ? PRESETS['iso' + cls].ach : 90), achM = +T.ach || Q * 1.699 / vol, li = [];
  const ms = sup.filter(i => +i.meas > 0).map(i => +i.meas).sort((a, b) => a - b), med = ms[ms.length >> 1] || 0, low = sup.filter(i => +i.meas > 0 && +i.meas < med * 0.7);
  const fans = r.items.filter(i => i.t === 'fan' && +i.qr > 0), qF = fans.reduce((a, i) => a + +i.qr, 0);
  if (qF) li.push(`<b>เครื่องส่งลมตามสเปค</b> ${fans.map(i => `${esc(i.name || '')} ${(+i.qr).toLocaleString('en-US')} CFM`).join(' + ')} = ${Math.round(qF).toLocaleString('en-US')} CFM (${f1(qF * 1.699 / vol, 1)} ACH${achT ? `, เป้า ${achT} ACH` : ''}) แต่วัดที่หน้า HEPA ได้รวม ${Math.round(Q).toLocaleString('en-US')} CFM = ${Math.round(Q / qF * 100)}% ของสเปค — ลมหายไประหว่างทางราว ${Math.round(qF - Q).toLocaleString('en-US')} CFM ควรตรวจลมที่ปากเครื่อง, ไส้กรอง G4/F8 ตัน, damper และรอยรั่วท่อ${fans.some(i => i.spec && /9[7-9]%/.test(JSON.stringify(i.spec))) ? ' · มอเตอร์ใช้แรงเกือบเต็มแล้ว ถ้าต้องเพิ่มลมต้องเปลี่ยนมอเตอร์/พัดลม' : ''}`);
  if (achM < achT) { const need = achT * vol / 1.699, hepa = sup.filter(i => TYPES[kindOf(i)].down), area = hepa.length ? hepa.reduce((a, i) => a + i.w * i.d, 0) / hepa.length : 0.72, vmax = 0.45 * area / 0.000472;
    const per = need / Math.max(1, sup.length), addN = Math.ceil(Math.max(0, need - sup.length * vmax) / vmax);
    li.push(`<b>อัตราเปลี่ยนอากาศ</b> วัดได้ ${f1(achM, 1)} ACH (ลมจ่ายรวม ${Math.round(Q).toLocaleString('en-US')} CFM) แต่ ${RQ.ach ? `${esc(RQ.by || '')} กำหนด` : `ISO Class ${cls} ควรได้ราว`} ${achT} ACH = ${Math.round(need).toLocaleString('en-US')} CFM ต้องเพิ่มอีก ${Math.round(need - Q).toLocaleString('en-US')} CFM — ${per <= vmax ? `เร่งลมหัว HEPA เดิม ${sup.length} หัวเป็นเฉลี่ยหัวละ ${Math.round(per)} CFM (ความเร็วหน้า HEPA ไม่เกิน 0.45 m/s)` : `หัวเดิมเร่งได้ไม่เกินหัวละ ~${Math.round(vmax)} CFM จึงต้องติด HEPA เพิ่มราว ${addN} หัว`} และเครื่องส่งลม/AHU ต้องจ่ายได้ ${Math.round(need).toLocaleString('en-US')} CFM`); }
  const pT = RQ.press || 5; if (T.press_pa != null && +T.press_pa < pT) li.push(`<b>แรงดันห้อง</b> วัดได้ ${T.press_pa} Pa ต่ำกว่า${RQ.press ? `ที่ ${esc(RQ.by || '')} กำหนด +${pT} Pa` : 'เกณฑ์ ≥ 5 Pa'} (ISO 14644-4 แนะนำ 5–20 Pa เทียบห้องข้างเคียง) — หรี่ damper ช่องลมกลับ หรือเพิ่มลม OA จนได้ 5–10 Pa และอุดรอยรั่วรอบประตู/ฝ้า`);
  if (low.length) li.push(`<b>HEPA ลมต่ำกว่าหัวอื่นมาก</b> (ต่ำกว่า 70% ของค่ากลาง ${Math.round(med)} CFM): ${low.map(i => `<a href="#" data-sel="${esc(i.id)}">${esc(i.name || i.id)}</a> ${i.meas}`).join(', ')} — ตรวจ damper กล่อง HEPA, ฟิลเตอร์อุดตัน หรือท่ออ่อนหัก/พับ`);
  const pts = r.items.filter(i => i.t === 'dust').map(it => ({it, d: dustInfo(it, r, '0.5'), d5: dustInfo(it, r, '5.0')})).filter(o => o.d.k > 1).sort((a, b) => b.d.k - a.d.k);
  if (pts.length) { const rets = r.items.filter(i => i.t === 'ret'), rows = pts.slice(0, 8).map(o => { const it = o.it, near = sup.map(i => [i, Math.hypot(i.x - it.x, i.z - it.z)]).sort((a, b) => a[1] - b[1]), n1 = near[0], rt = rets.map(i => Math.hypot(i.x - it.x, i.z - it.z)).sort((a, b) => a - b)[0];
      let age = null; try { age = F && F.age ? F.age(it.x, 1.1, it.z) : null; } catch (e) {} const tip = [];
      if (n1 && n1[1] > 2.5) tip.push(`HEPA ใกล้สุดห่าง ${f1(n1[1], 1)} ม. ควรเพิ่ม HEPA เหนือจุดนี้`);
      if (n1 && low.includes(n1[0])) tip.push(`HEPA ${esc(n1[0].name || '')} ข้างบนลมต่ำ ตรวจ/ปรับ damper`);
      if (rt == null || rt > 8) tip.push(`ช่องลมกลับใกล้สุดห่าง ${rt == null ? '-' : f1(rt, 1) + ' ม.'} ควรเพิ่ม RA ระดับต่ำใกล้จุดนี้`);
      if (age && age > 120) tip.push(`อากาศค้างนาน ~${Math.round(age / 60)} นาที (จากผลจำลอง)`);
      if (o.d5.k > 3 && n1 && n1[1] < 1.2) tip.push('ฝุ่น 5 µm สูงทั้งที่อยู่ใต้ HEPA: ทำ leak test ฟิลเตอร์/ซีลกรอบ หรือมีแหล่งฝุ่นจากงาน/คนตรงนี้');
      if (!tip.length) tip.push('ลมถึงดี น่าจะมาจากแหล่งฝุ่นในพื้นที่ (คน/เครื่องจักร/วัสดุ) หรือ HEPA รั่ว');
      return `<tr><td><a href="#" data-sel="${esc(it.id)}">Pos ${esc(it.pos)}</a></td><td>${fmtN(o.d.v)} (${o.d.k >= 10 ? Math.round(o.d.k) : f1(o.d.k, 1)}×)</td><td>${n1 ? `${esc(n1[0].name || '')} ${f1(n1[1], 1)} ม. · ${mq(n1[0])} CFM` : '-'}</td><td style="text-align:left;min-width:220px">${tip.join(' · ')}</td></tr>`; }).join('');
    li.push(`<b>จุดฝุ่นเกินมากที่สุด</b> (0.5 µm, ${Math.min(8, pts.length)} จุดแย่สุดจาก ${pts.length} จุดที่เกิน)${r.items.some(i => i.t === 'dust' && i.est) ? ' <small class="note">— ตำแหน่งจุดยังเป็นตำแหน่งสมมติ</small>' : ''}<table class="stack" style="font-size:13px"><thead><tr><th>จุด</th><th>วัดได้</th><th>HEPA ใกล้สุด</th><th style="text-align:left">ควรแก้</th></tr></thead><tbody>${rows}</tbody></table>`); }
  else if (!r.items.some(i => i.t === 'dust')) li.push('ยังไม่ได้วางจุดวัดฝุ่นบนผัง กดปุ่ม "จุดวัดฝุ่น" ใต้ภาพ 3D แล้วกดแก้ให้ผ่านเกณฑ์อีกครั้ง จะได้คำแนะนำรายจุด');
  if (!li.length) return '';
  return `<h4 style="margin:14px 0 6px">จากผลวัดจริงหน้างาน (${esc(T.by || '')} ${esc(T.report || '')} ${esc(T.date || '')})</h4><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul>`; }
// วางหัวจ่ายเพิ่มในจุดที่ลมไปไม่ถึง: ห่างหัวเดิม, อากาศค้างนาน, ฝุ่นวัดได้สูง
function addSups(r, n, F, proto, cfm) { const added = [], sup = () => r.items.filter(i => i.t === 'sup'), g = 0.5, cl = Math.max(0.9, Math.max(proto.w, proto.d) / 2 + 0.6);
  const blocked = (x, z) => x < cl || z < cl || x > r.W - cl || z > r.L - cl || r.items.some(o => (o.t === 'void' || o.t === 'col' || (o.t === 'obs' && +o.h > r.H - 0.3)) && Math.abs(x - o.x) < o.w / 2 + cl && Math.abs(z - o.z) < o.d / 2 + cl) || r.items.some(w => w.t === 'wall' && segDist({x, z}, w).d < cl);
  const dust = r.items.filter(i => i.t === 'dust').map(i => ({x: i.x, z: i.z, k: dustInfo(i, r, '0.5').k || 0}));
  let ageMax = 1; const ageAt = (x, z) => { try { return F && F.age ? F.age(x, 1.1, z) || 0 : 0; } catch (e) { return 0; } };
  const cand = []; for (let z = cl; z <= r.L - cl; z += g) for (let x = cl; x <= r.W - cl; x += g) if (!blocked(x, z)) { const a = ageAt(x, z); ageMax = Math.max(ageMax, a); cand.push({x, z, a}); }
  for (let k = 0; k < n; k++) { const S = sup(); let best = null, bs = -1;
    for (const c of cand) { const d = Math.min(...S.map(i => Math.hypot(i.x - c.x, i.z - c.z))); if (d < 1.6) continue;
      const dz = dust.reduce((a, p) => a + Math.log10(1 + p.k) / (1 + Math.hypot(p.x - c.x, p.z - c.z) ** 2 / 4), 0), sc = Math.min(d, 6) / 6 + 0.8 * c.a / ageMax + 0.6 * dz;
      if (sc > bs) { bs = sc; best = c; } }
    if (!best) break; const it = JSON.parse(JSON.stringify(proto)); Object.assign(it, {id: nid('s'), x: snap(best.x), z: snap(best.z), cfm, meas: '', term: '', name: 'ใหม่-' + (k + 1), ts: ''}); r.items.push(it); added.push(it); }
  return added; }
// ---------- แก้ให้ผ่านเกณฑ์ (ปรับค่าตั้งอัตโนมัติจนผ่านมาตรฐานของชนิดห้อง) ----------
async function fixPass() {
  const r = room(), RHO = 1.2, CP = 1005, tset = +r.th.tset || 25, btn = $('rFix'), P = PRESETS[effPreset(r)], log = [];
  const st = msg => { $('rMsg2').textContent = msg; $('rMsg2').className = 'note'; };
  const sups = () => r.items.filter(i => i.t === 'sup' && supCfm(i) > 0), free = () => sups().filter(i => !i.term), acs = () => r.items.filter(i => i.t === 'ac');
  if (!sups().length && !acs().length) { $('rMsg2').textContent = 'ยังไม่มีหัวจ่ายหรือแอร์ในห้อง'; $('rMsg2').className = 'lo'; return; }
  const h0 = hist.length, s0 = snapNow(); btn.disabled = true; $('rAuto').disabled = true; const net0 = r.useNet; r.useNet = false;
  const cl = (v, a, b) => Math.max(a, Math.min(b, v)), vlim = it => kindOf(it) === 'nozzle' ? 12 : TYPES[kindOf(it)].mount === 'wall' ? 5 : 4;
  const sizeFor = (it, fac) => { const T = TYPES[kindOf(it)]; if (!T.sizes) return null; for (const z of T.sizes) { const p = parseSize(z), tmp = Object.assign({}, it, {size: z, w: p.w, d: p.d, hg: p.d, round: p.round ? 1 : 0}); if (supInfo(tmp).v0 <= vlim(it) * fac) return z; } return T.sizes[T.sizes.length - 1]; };
  try {
    st('แก้ให้ผ่านเกณฑ์: ตรวจสภาพปัจจุบัน…');
    let F = await doRun(true); const before = stdChecks(F).rows, b0 = {tocc: F.met.tocc, pmv: F.cmf.pmv, cfm: F.Qs / CFM, ts: +r.th.ts};
    let needAdd = 0, addCnt = 0, best = {n: before.filter(o => !o.ok).length, js: snapNow()}, drStep = 0, swirl = false, relaid = false, lastN = best.n, stall = 0;
    const trimSides = () => { let n = 0; for (const i of sups()) { const T = TYPES[kindOf(i)]; if (!T.blow || T.mount !== 'ceil') continue;
      const cur = i.blow || 'xXzZ', gaps = ['x', 'X', 'z', 'Z'].map(d => [d, wallGap(i, d, r)]);
      let keep = gaps.filter(([d, g]) => cur.includes(d) && g >= 0.6).map(([d]) => d);
      if (keep.length < 2) keep = gaps.filter(([d]) => cur.includes(d)).sort((a, b) => b[1] - a[1]).slice(0, Math.min(2, cur.length)).map(([d]) => d);
      const nb = ['x', 'X', 'z', 'Z'].filter(d => keep.includes(d)).join(''); if (nb && nb !== cur) { i.blow = nb; n++; } } return n; };
    for (let it = 1; it <= 8; it++) {
      const rows = stdChecks(F).rows, get = k => rows.find(o => o.k === k), fail = k => { const o = get(k); return o && !o.ok; }, nf = rows.filter(o => !o.ok).length;
      if (nf < best.n) best = {n: nf, js: snapNow()}; if (!nf) break;
      if (nf >= lastN && it > 1) stall++; else stall = 0; lastN = nf; if (stall >= 4) break;
      const m = F.met, c = F.cmf, acts = [], clean = P && /14644|170/.test(P.std);
      if (it === 1) { const n = trimSides(); if (n) acts.push(`ปิดด้านพ่นลมที่ชนผนังใกล้กว่า 0.6 ม. ของหน้ากาก ${n} หัว (ให้ลมไม่กระแทกผนังแล้วตกใส่คน)`); }
      const pmv = pmvOn(r) ? c.pmv : 0, pmvT = pmv < -0.5 ? (-0.5 - pmv) * 2.5 : pmv > 0.5 ? -(pmv - 0.5) * 2.5 : 0, eT = cl((tset - m.tocc) + pmvT, -4, 4);
      const qAc = acs().reduce((a, i) => a + acCfm(i), 0) * CFM, capAc = acs().reduce((a, i) => a + RHO * CP * acCfm(i) * CFM * Math.max(0, tset - acTs(i)), 0);
      const cold = m.tocc < tset - 0.6 || pmv < -0.5, warm = m.tocc > tset + 0.6 || pmv > 0.5, drafty = fail('dr') || fail('adpi');
      // 1) อากาศภายนอกตามมาตรฐาน
      if (fail('oa')) { const acOa = acs().reduce((a, i) => a + Math.min(acCfm(i), Math.max(0, +i.oa || 0)), 0), v = Math.ceil(Math.max(0, get('oa').need - acOa) / 5) * 5;
        if (v !== +r.th.oa) { r.th.oa = v; acts.push(`ตั้งอากาศภายนอก (OA) ${v} CFM ตาม ${P.rp ? 'ASHRAE 62.1' : 'ASHRAE 170'} (ระบบ AHU/พัดลมเติมอากาศต้องเติมได้จริง)`); } }
      // 2) แอร์: ขนาด BTU และความแรงลม
      for (const a of acs()) { const T = ACT[a.ak] || ACT.wall, ks = Object.keys(T.btu).map(Number).sort((x, y) => x - y);
        if (warm && !sups().length) { const nb = ks.find(k => k > +a.btu); if (nb) { a.btu = nb; derive(a, 'btu'); acts.push(`เพิ่มขนาดแอร์เป็น ${nb.toLocaleString('en-US')} BTU`); } }
        if (cold && a.ts !== '' && +a.ts > 0) { a.ts = ''; acts.push('ให้แอร์ทำงานตามเทอร์โมสตัท (ยกเลิกอุณหภูมิลมออกที่กรอกไว้)'); }
        if ((fail('dr') || fail('adpi') || fail('grad')) && T.mount === 'wall' && acTilt(a) > 10) { a.tilt = 10; acts.push(`ปรับบานสวิงแอร์ ${f1(+a.btu / 1000, 0)}k ให้ลมออกเกือบแนวนอน (ลมเย็นไม่พุ่งใส่คนโดยตรง)`); }
        else if (fail('dr') && !warm) { const cur = acCfm(a), lo = Math.round(acAutoCfm(a) * 0.6); if (cur > lo) { a.cfm = Math.max(lo, Math.round(cur * 0.85 / 5) * 5); acts.push(`ลดความแรงพัดลมแอร์ ${f1(+a.btu / 1000, 0)}k เป็น ${a.cfm} CFM เพื่อลดลมโกรก`); } } }
      if (fail('down')) { let q = 0; for (const i of sups()) if (TYPES[kindOf(i)].mount === 'ceil' && !TYPES[kindOf(i)].down) { i.kind = 'hepa'; q++; }
        if (q) acts.push(`เปลี่ยนหัวจ่ายฝ้า ${q} หัวเป็นแบบ HEPA ลงตรง (คลีนรูมต้องใช้ HEPA ที่ฝ้าเหนือพื้นที่ทำงาน)`); }
      // 3) หัวจ่าย: ปริมาณลมและอุณหภูมิลมจ่ายจากสมดุลพลังงาน
      const fs = free();
      if (fs.length) {
        const fixedQ = sups().filter(i => i.term).reduce((a, i) => a + supCfm(i), 0) * CFM, curFree = fs.reduce((a, i) => a + +i.cfm, 0) * CFM;
        const loadS = Math.max(m.load * 0.15, m.load - capAc), dT = drafty ? 8 : 10;
        const achNeed = get('ach') ? Math.max(0, get('ach').need * CFM - (clean ? 0 : qAc)) : 0;
        const Qt = Math.max(loadS / (RHO * CP * dT), achNeed * 1.03, (fixedQ + curFree) * 0.3);
        const achDrv = fail('ach') || (achNeed > 0 && achNeed * 1.03 >= loadS / (RHO * CP * dT)), k = cl((Qt - fixedQ) / Math.max(1e-4, curFree), 0.35, fail('ach') ? 2.2 : 1.6);
        if (Math.abs(k - 1) > 0.05 && !(cold && k > 1 && !fail('ach')) && !(warm && k < 1 && !fail('ach'))) { fs.forEach(i => { i.cfm = Math.max(20, Math.round(i.cfm * k / 5) * 5); });
          acts.push(`${k < 1 ? 'ลด' : 'เพิ่ม'}ลมจ่ายหัวที่กรอกเอง ×${f1(k, 2)} (รวม ${f1((fixedQ + curFree) / CFM, 0)} → ${f1(fixedQ / CFM + fs.reduce((a, i) => a + +i.cfm, 0), 0)} CFM)`); }
        // คลีนรูม: หัวจ่ายแต่ละหัวเร่งได้ไม่เกินความเร็วหน้า ~0.5 m/s ส่วนที่เกินต้องเพิ่มจำนวนหัว
        if (clean && it === 1) { const ms = fs.map(i => +i.cfm).sort((a, b) => a - b), med = ms[ms.length >> 1] || 0, lo = fs.filter(i => +i.cfm < med * 0.7);
          if (lo.length) { lo.forEach(i => { i.cfm = Math.round(med / 5) * 5; }); acts.push(`ปรับ damper/เปลี่ยนฟิลเตอร์ HEPA ที่ลมต่ำ ${lo.length} หัว (${lo.slice(0, 8).map(i => i.name || i.id).join(', ')}${lo.length > 8 ? '…' : ''}) ให้ได้ลมเท่าหัวทั่วไป ~${Math.round(med)} CFM`); } }
        if (clean) { let ex = 0, nc = 0, capSum = 0; for (const i of fs) { const cap = Math.max(+i.meas || 0, Math.round(0.5 * i.w * i.d / 0.000472 / 5) * 5); capSum += cap; if (+i.cfm > cap) { ex += +i.cfm - cap; i.cfm = cap; nc++; } }
          if (nc && addCnt < 80) { const avgCap = capSum / fs.length, addN = Math.min(80 - addCnt, Math.ceil(ex / Math.max(1, avgCap))), proto = fs.slice().sort((a, b) => b.w * b.d - a.w * a.d)[0], cfmN = Math.round(Math.max(+proto.meas || 0, 0.5 * proto.w * proto.d / 0.000472) / 5) * 5;
            const ad = addSups(r, addN, F, proto, cfmN); addCnt += ad.length; if (ad.length) acts.push(`ติดหัวจ่าย/HEPA เพิ่ม ${ad.length} หัว (${esc(proto.size || '')} หัวละ ${cfmN} CFM) ในจุดที่ลมไปไม่ถึง อากาศค้าง และฝุ่นสูง เพราะหัวเดิมเร่งลมได้ไม่เกินความเร็วหน้าหัว ~0.5 m/s`); if (ad.length >= addN) nc = 0; }
          if (nc) { const addN = Math.ceil(ex / Math.max(1, capSum / fs.length)); needAdd = Math.max(needAdd, addN); acts.push(`หัวจ่าย ${nc} หัวเร่งลมได้ไม่เกินความเร็วหน้าหัว ~0.5 m/s (ตั้งไว้ที่ค่าสูงสุดแล้ว) ลมที่ยังขาด ${f1(ex, 0)} CFM ต้องติดหัวจ่าย/HEPA เพิ่มราว ${addN} หัว`); } }
        const Qn = fixedQ + fs.reduce((a, i) => a + +i.cfm, 0) * CFM, ts0 = +r.th.ts || 14;
        let ts = Math.abs(k - 1) > 0.05 ? tset - loadS / (RHO * CP * Qn) - 0.3 + pmvT * 0.5 : ts0 + 0.85 * eT;
        // ช่วงที่คอยล์เย็นทำได้จริง: 12.5–18 °C (ห้องที่ลมเยอะเพราะ ACH เช่นคลีนรูม ลมจ่ายอุ่นได้ถึง tset − 1.5)
        ts = Math.round(cl(ts, Math.max(12.5, tset - 12), achDrv ? tset - 1.5 : Math.min(18, tset - 3)) * 2) / 2;
        if (Math.abs(ts - ts0) >= 0.5) { r.th.ts = ts; r.items.forEach(i => { if (i.t === 'sup') i.ts = ''; }); acts.push(`ตั้งอุณหภูมิลมจ่าย ${f1(ts0, 1)} → ${f1(ts, 1)} °C`); }
      } else if (sups().length && (cold || warm)) acts.push('หัวจ่ายทุกหัวผูกกับระบบท่อ จึงไม่ปรับ CFM ให้ (ปรับที่ระบบท่อแทน)');
      // 4) ลมโกรก / ADPI: ขยายหน้ากาก แล้วเปลี่ยนเป็น swirl
      if (drafty && fs.length) { drStep++;
        let n = 0; for (const i of sups()) { const z = sizeFor(i, cl(0.85 - 0.15 * drStep, 0.4, 0.85)); if (z && z !== i.size) { i.size = z; derive(i, 'size'); n++; } }
        if (n) acts.push(`ขยายหน้ากาก ${n} หัว ให้ลมออกช้าลง`);
        let g = 0; for (const i of sups()) if (TYPES[kindOf(i)].mount === 'wall' && kindOf(i) === 'grille' && (+i.my || 0) > r.H - 0.7 && +i.tilt !== -15) { i.tilt = -15; g++; }
        if (g) acts.push(`ตั้งใบปรับทิศหน้ากากติดผนัง ${g} หัว ให้เงยขึ้น 15° ลมเกาะฝ้าแล้วค่อยกระจายลง`);
        // หัวจ่ายน้อยเกินพื้นที่: จัดหัวจ่ายฝ้าใหม่เป็นตารางระยะห่างตามจริง (ราว 3–3.5 ม.) แบ่ง CFM เท่ากัน
        const ce = sups().filter(i => TYPES[kindOf(i)].mount === 'ceil'), nNeed = Math.ceil(r.W * r.L / 12);
        if (drStep >= 3 && !relaid && ce.length && ce.length === sups().length && ce.every(i => !i.term) && ce.length < nNeed) {
          const nx2 = Math.max(1, Math.round(Math.sqrt(nNeed * r.W / r.L))), nz2 = Math.max(1, Math.ceil(nNeed / nx2)), pts = [];
          for (let a = 0; a < nx2; a++) for (let b = 0; b < nz2; b++) { const p = {x: snap(r.W * (a + .5) / nx2), z: snap(r.L * (b + .5) / nz2), w: 0.6, d: 0.6};
            if (r.items.some(o => (o.t === 'void' || o.t === 'obs' && +o.h > r.H - 0.3) && Math.abs(p.x - o.x) < o.w / 2 + 0.4 && Math.abs(p.z - o.z) < o.d / 2 + 0.4)) continue;
            if (r.items.some(w => w.t === 'wall' && segDist(p, w).d < 0.5)) continue; pts.push(p); }
          if (pts.length > ce.length) { const tot = ce.reduce((a, i) => a + +i.cfm, 0), proto = ce[0];
            r.items = r.items.filter(i => !ce.includes(i));
            pts.forEach((p, n) => { const it2 = JSON.parse(JSON.stringify(proto)); Object.assign(it2, {id: nid('s'), x: p.x, z: p.z, cfm: Math.round(tot / pts.length / 5) * 5, blow: 'xXzZ'}); derive(it2, 'size'); const z = sizeFor(it2, 0.7); if (z) { it2.size = z; derive(it2, 'size'); } r.items.push(it2); });
            relaid = true; trimSides(); acts.push(`จัดหัวจ่ายฝ้าใหม่ ${ce.length} → ${pts.length} หัว เป็นตารางระยะห่างราว ${f1(r.W / nx2, 1)} × ${f1(r.L / nz2, 1)} ม. แบ่งลมเท่ากัน`); } }
        if ((drStep >= 2 || !n) && !swirl) { let q = 0; for (const i of sups()) if (['sq', 'round'].includes(kindOf(i))) { i.kind = 'swirl'; derive(i, 'kind'); const z = sizeFor(i, 0.7); if (z) { i.size = z; derive(i, 'size'); } q++; }
          swirl = true; if (q) acts.push(`เปลี่ยนหน้ากากฝ้า ${q} หัวเป็นแบบ swirl (ลมผสมเร็ว ลดลมโกรก)`); } }
      // 5) แรงดันห้อง: ตั้ง CFM ลมกลับให้ห้องเป็นบวกตามเป้า
      if (fail('press')) { const pr = m.press, A = pr.rooms.reduce((a, o) => a + o.area, 0), tgt = get('press').need * 2, off = 0.61 * A * Math.sqrt(2 * tgt / 1.2) / CFM;
        const rets = r.items.filter(i => i.t === 'ret'), qExh = r.items.filter(i => i.t === 'exh').reduce((a, i) => a + (+i.cfm || 0), 0), qS = sups().reduce((a, i) => a + supCfm(i), 0) + acs().reduce((a, i) => a + Math.min(acCfm(i), Math.max(0, +i.oa || 0)), 0);
        if (rets.length) { const tot = Math.max(0, qS - qExh - off), w = rets.map(i => +i.cfm > 0 ? +i.cfm : 1), ws = w.reduce((a, b) => a + b, 0);
          rets.forEach((i, n) => { i.cfm = Math.max(0, Math.round(tot * w[n] / ws / 5) * 5); }); acts.push(`ตั้งลมกลับรวม ${f1(tot, 0)} CFM ให้ลมเกิน ${f1(off, 0)} CFM ห้องเป็นบวกประมาณ +${tgt} Pa`); } }
      if (!acts.length) break;
      log.push(`<b>รอบ ${it}</b>: ` + acts.map(esc).join(' · '));
      syncRoom(); save(); draw(); props();
      st(`แก้ให้ผ่านเกณฑ์: จำลองรอบที่ ${it}…`); F = await doRun(true);
    }
    // ระบบส่งลม: เลือกขนาดท่อตาม CFM หน้ากากสุดท้าย และบอกว่าเครื่องต้องได้เท่าไร
    for (const fn of r.items.filter(i => i.t === 'fan')) { const o = fanDesign(fn, 'fromTerms'); if (o.err) continue;
      log.push(`<b>เครื่อง ${esc(fn.name || (FANT[fn.fk] || FANT.fcu).n.split(' ')[0])}</b>: เลือกขนาดท่อ ${o.nD} เส้น หน้ากาก ${o.nT} จุดตาม CFM ใหม่ · ต้องการ ${Math.round(o.qD).toLocaleString('en-US')} CFM @ ${Math.round(o.espReq)} Pa${o.qD > (+fn.qr || 0) * 1.05 || o.espReq > (+fn.esp || 0) * 1.05 ? ` <b class="lo">(เกินพิกัดเครื่อง ${(+fn.qr || 0).toLocaleString('en-US')} CFM @ ${+fn.esp || 0} Pa ควรเลือกเครื่องใหญ่ขึ้น)</b>` : ' (เครื่องรับได้)'}`); }
    let after = stdChecks(F).rows;
    if (after.filter(o => !o.ok).length > best.n) { restoreRoom(best.js); st('แก้ให้ผ่านเกณฑ์: ใช้ชุดค่าที่ดีที่สุดแล้วจำลองซ้ำ…'); F = await doRun(true); after = stdChecks(F).rows; }
    const tuneHtml = fanTuneHtml(fanTune(r0())); save();
    const nS = r0().items.filter(i => i.t === 'sup').length, nNeed = Math.max(1, Math.ceil(r0().W * r0().L / 12)), few = nS && nS < nNeed ? ` (ห้องนี้ควรมีหัวจ่ายประมาณ ${nNeed} หัว ระยะห่างราว 3–3.5 ม. ตอนนี้มี ${nS} หัว)` : '';
    const left = after.filter(o => !o.ok), hint = {rh: 'ความชื้นขึ้นกับคอยล์เย็นและอากาศที่รั่วเข้า ลองลดอุณหภูมิลมจ่ายหรือเติม OA ที่ผ่านการลดความชื้น', grad: 'ลองใช้หน้ากากที่พ่นลมลงมากขึ้น หรือเพิ่มลมกลับระดับต่ำ', down: 'ต้องเปลี่ยนหัวจ่ายเหนือพื้นที่ทำงานเป็น HEPA/laminar เอง', press: 'ตรวจว่าเลือก "ความรั่วของห้อง" แล้ว และมีช่องลมกลับที่กำหนด CFM ได้', temp: 'แอร์/ลมจ่ายอาจไม่พอกับความร้อน ลองเพิ่มหัวจ่ายหรือแอร์', pmv: 'ตรวจกิจกรรม (met) และเสื้อผ้า (clo) ให้ตรงกับคนใช้ห้องจริง', dr: 'ย้ายหัวจ่าย/แอร์ให้พ้นตำแหน่งที่คนนั่ง' + few, adpi: (r0().items.some(i => i.t === 'sup') ? 'กระจายหัวจ่ายให้ทั่วห้องมากขึ้น' + few : 'แอร์เครื่องเดียวกระจายลมไม่ทั่ว ลองติดแอร์ที่ผนังด้านยาวให้เป่าตามความยาวห้อง หรือแบ่งเป็น 2 เครื่องเล็ก'), ach: (needAdd ? `ติดหัวจ่าย/HEPA เพิ่มราว ${needAdd} หัว กระจายในโซนที่ฝุ่นเกิน และเลือก AHU ที่จ่ายลมรวมได้พอ` : 'เพิ่มจำนวนหัวจ่าย') + few, oa: 'ต้องมีระบบเติมอากาศภายนอก'};
    const mark = o => o ? (o.ok ? '<b>✓</b>' : '<b class="lo">✗</b>') : '–';
    $('rAutoLog').innerHTML = `<b>${left.length ? `แก้แล้ว ยังเหลือ ${left.length} ข้อที่ยังไม่ผ่าน` : 'ผ่านเกณฑ์ครบทุกข้อแล้ว'}</b>
      <table class="stack"><thead><tr><th>เกณฑ์</th><th>ก่อน</th><th>หลัง</th></tr></thead><tbody>${after.map(o => { const b = before.find(x => x.k === o.k && x.label === o.label) || before.find(x => x.k === o.k); return `<tr><td>${o.label}</td><td>${mark(b)} ${b ? b.val : ''}</td><td>${mark(o)} ${o.val}</td></tr>`; }).join('')}</tbody></table>
      ${(() => { const D = fixDiff(s0, r0()); fixMark = D.marks; draw();
        const cnt = {}; D.rows.forEach(o => o.ch.forEach(c => { const k = (o.id ? o.w.replace(/ .*/, '') : o.w) + ': ' + c.what; cnt[k] = (cnt[k] || 0) + 1; }));
        return D.rows.length ? `<h4 style="margin:14px 0 6px">ต้องแก้ ${D.rows.length} จุด <small class="note">(กรอบส้มบนผัง · แตะชื่อเพื่อไปที่อุปกรณ์)</small></h4><ul>${Object.entries(cnt).map(([k, n]) => `<li>${k} — ${n} จุด</li>`).join('')}</ul>
          <details${D.rows.length <= 12 ? ' open' : ''}><summary>ดูรายการทีละจุด</summary><table class="stack" style="font-size:13px"><thead><tr><th>อุปกรณ์</th><th style="text-align:left">แก้อะไร (เดิม → ใหม่)</th></tr></thead><tbody>${D.rows.map(o => `<tr><td>${o.id ? `<a href="#" data-sel="${esc(o.id)}">${o.w}</a>` : o.w}</td><td style="text-align:left">${o.ch.map(c => `${c.what}: ${esc(String(c.from))} → <b>${esc(String(c.to))}</b>`).join('<br>')}</td></tr>`).join('')}</tbody></table></details>` : `<p>จากผลจำลอง ไม่ต้องเปลี่ยนค่าใด${PRESETS[effPreset(r0())] ? '' : ' — <b>ห้องนี้ยังไม่ได้เลือกชนิดห้อง จึงตรวจแค่ความสบาย</b> ถ้าเป็นคลีนรูมให้เลือกชนิดห้อง "คลีนรูม ISO 7" แล้วกดใหม่ จะตรวจอัตราเปลี่ยนอากาศและแรงดันห้องด้วย'}</p>`; })()}
      ${tuneHtml}
      ${measAdvice(r0(), F)}
      <h4 style="margin:14px 0 6px">ขั้นตอนที่ระบบทำ</h4>
      <ul>${log.map(l => `<li>${l}</li>`).join('') || '<li>ไม่มีค่าที่ต้องปรับ</li>'}${left.map(o => `<li><b>ยังไม่ผ่าน:</b> ${esc(o.label.split(' (')[0])} — ${esc(hint[o.k] || 'ปรับเพิ่มเติมเอง')}</li>`).join('')}</ul>
      <p class="note">ค่าที่ระบบเปลี่ยนให้แก้กลับได้ทั้งหมดด้วยปุ่ม "↶ ย้อน" ครั้งเดียว</p>`;
    $('rAutoLog').hidden = false; st(left.length ? `แก้ให้ผ่านเกณฑ์เสร็จ: ยังเหลือ ${left.length} ข้อ ดูสรุปด้านล่างปุ่ม` : 'แก้ให้ผ่านเกณฑ์เสร็จ: ผ่านครบทุกข้อ'); $('rAutoLog').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'center'});
  } catch (e) { $('rMsg2').textContent = '⚠ ' + (e.message || e); $('rMsg2').className = 'lo'; }
  if (snapNow() !== s0) { hist.length = h0; hist.push(s0); fut = []; lastSnap = snapNow(); undoUI(); }
  btn.disabled = false; $('rAuto').disabled = false;
}
$('rFix').addEventListener('click', fixPass);
$('rVol').addEventListener('change', e => { const r = room(), v = +e.target.value; if (v > 0) { r.vol = Math.round(v * 10) / 10; r.volSrc = 'กำหนดในโปรเจกต์'; } else { delete r.vol; delete r.volSrc; } save(); achUI(); });
$('rUseNet').addEventListener('change', e => { room().useNet = e.target.checked; save(); $('rMsg2').textContent = e.target.checked ? (netOn() ? 'จำลองด้วยลมที่คำนวณจากท่อ พัดลม และแดมเปอร์ กด "จำลอง 3D" ใหม่' : 'ยังใช้ลมตามแบบ เพราะท่อยังต่อไม่ครบทุกหัว') : 'จำลองด้วยลมตามแบบของแต่ละหัว กด "จำลอง 3D" ใหม่'; $('rMsg2').className = 'note'; });
$('bCmp') && $('bCmp').addEventListener('click', () => { const t = document.querySelector('[data-rtab=sim]'); if (t) t.click(); cmpOpen(); setTimeout(() => $('rCmpBox').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'}), 50); });
$('rCmp').addEventListener('click', () => { if (!$('rCmpBox').hidden) { $('rCmpBox').hidden = true; return; } cmpOpen(); });
$('rCmpBox').addEventListener('click', e => { if (e.target.id === 'rCmpPdf') cmpReport(); });
$('rCmpBox').addEventListener('change', e => { if (e.target.id === 'rCmpSel') cmpRun(e.target.value); });
$('rCmpBox').addEventListener('click', e => { if (e.target.id === 'rCmpX') $('rCmpBox').hidden = true; });
$('rAutoLog').addEventListener('click', e => { const a = e.target.closest('[data-sel]'); if (!a) return; e.preventDefault(); const it = room().items.find(i => i.id === a.dataset.sel); if (!it) return;
  if (it.t === 'dust' && !dustOn) { dustOn = true; dustUI(); } sel = it; const q = rectOf(it, room()); if (q) { view.ox = cv.clientWidth / 2 - (q[0] + q[2]) / 2 * view.s; view.oy = cv.clientHeight / 2 - (q[1] + q[3]) / 2 * view.s; } props(); draw(); cv.scrollIntoView({behavior: 'smooth', block: 'center'}); });
$('rSlice').addEventListener('change', updateSlice);
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { if (R3 && R3.F) setView(b.dataset.view); else { document.querySelectorAll('[data-view]').forEach(x => x.setAttribute('aria-pressed', x === b)); if (R3) R3.mode = b.dataset.view; else pendingView = b.dataset.view; } }));
// ความเร็ว/ความหนาเส้นลม (จำค่าไว้ในเครื่อง)
let flowSpd = 0.4, flowThk = 0.8; try { flowSpd = +localStorage.getItem('af_fspd') || 0.4; flowThk = +localStorage.getItem('af_fthk') || 0.8; } catch (e) {}
$('rFSpd').value = flowSpd; $('rFSpdV').textContent = flowSpd.toFixed(2).replace(/0$/, '') + '×'; $('rFThk').value = String(flowThk);
$('rFSpd').addEventListener('input', e => { flowSpd = +e.target.value; $('rFSpdV').textContent = flowSpd.toFixed(2).replace(/0$/, '') + '×'; try { localStorage.setItem('af_fspd', flowSpd); } catch (x) {} });
$('rFThk').addEventListener('change', e => { flowThk = +e.target.value; try { localStorage.setItem('af_fthk', flowThk); } catch (x) {} if (R3 && R3.F) show3d(R3.F, R3.lines, true); });
$('rPres').addEventListener('click', () => { presMode = !presMode; $('rPres').setAttribute('aria-pressed', presMode); $('rPres').textContent = presMode ? 'กลับโหมดวิเคราะห์' : 'โหมดนำเสนอ'; $('rPvBox').hidden = !presMode; if (R3 && R3.F) show3d(R3.F, R3.lines, false); });
document.querySelectorAll('[data-pv]').forEach(c => { const k = c.dataset.pv; c.checked = !!pView[k]; c.addEventListener('change', () => { pView[k] = c.checked ? 1 : 0; try { localStorage.setItem('af_pv', JSON.stringify(pView)); } catch (x) {} if (!R3 || !R3.F) return; if (k === 'open') show3d(R3.F, R3.lines, true); else pVis(R3.real); }); });
$('rDuctTh').value = ductTheme; $('rDuctTh').addEventListener('change', e => { ductTheme = e.target.value; try { localStorage.setItem('af_dth', ductTheme); } catch (x) {} if (R3 && R3.F) show3d(R3.F, R3.lines, true); });
$('rVSlice').addEventListener('change', updateSlice); $('rVSliceZ').addEventListener('input', updateSlice);
if (typeof THREE !== 'undefined') { let down = null; const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  $('v3').addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  $('v3').addEventListener('pointerup', e => {
    if (!down || !R3 || !R3.F || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const b = R3.renderer.domElement.getBoundingClientRect(); v2.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1);
    ray.setFromCamera(v2, R3.cam);
    const tg = [R3.slice, R3.vslice].filter(m => m.visible); if (!tg.length) tg.push(R3.floor); const hit = ray.intersectObjects(tg)[0]; if (!hit) return;
    const F = R3.F, x = hit.point.x + F.W / 2, z = hit.point.z + F.L / 2, y = hit.object === R3.floor ? 1.1 : hit.object === R3.slice ? +$('rSliceY').value : hit.point.y, o = [0, 0, 0];
    if (F.inSolid(x, y, z)) { $('rProbe').textContent = 'จุดนี้อยู่ในผนังหรือสิ่งกีดขวาง'; return; }
    F.vel(x, y, z, o); R3.mark.position.set(hit.point.x, y, hit.point.z); R3.mark.visible = true;
    $('rProbe').innerHTML = `จุด X ${f1(x, 1)} · Z ${f1(z, 1)} · สูง ${f1(y, 2)} ม. → <b>${f1(F.temp(x, y, z), 1)} °C</b> · ลม <b>${f1(Math.hypot(o[0], o[1], o[2]), 2)} m/s</b> · อายุอากาศ <b>${f1(F.age(x, y, z) / 60, 1)} นาที</b>`;
  });
}
$('rSliceY').addEventListener('input', updateSlice);
// ---------- ลบทั้งหมด (เลือกหมวดได้ และต้องยืนยันก่อนลบ) ----------
const CLR = [['dust', 'จุดวัดฝุ่น'], ['col', 'เสา'], ['sup', 'หัวจ่าย'], ['ret', 'ช่องลมกลับ'], ['exh', 'ช่องลมดูดทิ้ง'], ['ac', 'แอร์'], ['fan', 'เครื่องส่งลม'], ['duct', 'ท่อลม'], ['wall', 'ผนังและประตู'], ['void', 'พื้นที่นอกห้อง'], ['furn', 'เฟอร์นิเจอร์'], ['obs', 'สิ่งกีดขวาง/เครื่องจักร'], ['zone', 'โซนจำลอง'], ['pdf', 'แบบ PDF พื้นหลัง']];
function clrCount(k) { const r = room(); if (k === 'zone') return r.zone ? 1 : 0; if (k === 'pdf') return r.pdf || pdfImg ? 1 : 0; if (k === 'wall') return r.items.filter(i => i.t === 'wall' || i.t === 'door').length; return r.items.filter(i => i.t === k).length; }
function clearDialog() { const rows = CLR.map(([k, n]) => [k, n, clrCount(k)]).filter(o => o[2] > 0);
  if (!rows.length) { $('rMsg2').textContent = 'ผังว่างอยู่แล้ว ไม่มีอะไรให้ลบ'; $('rMsg2').className = 'note'; return; }
  $('modB').innerHTML = `<h3 style="margin:0 0 6px">ลบสิ่งที่สร้างไว้ในผัง</h3><p class="note" style="margin:0 0 8px">เลือกสิ่งที่จะลบ (ขนาดห้องและค่าตั้งห้องยังอยู่)</p>
    <label style="display:flex;gap:10px;align-items:center;min-height:44px;font-weight:700;border-bottom:1px solid var(--ln)"><input type="checkbox" id="clrAll" checked style="width:22px;min-height:22px"> เลือกทั้งหมด</label>
    ${rows.map(([k, n, c]) => `<label style="display:flex;gap:10px;align-items:center;min-height:42px"><input type="checkbox" data-clr="${k}" checked style="width:22px;min-height:22px"> ${n} <span class="note" style="margin-left:auto">${c} รายการ</span></label>`).join('')}
    <div id="clrStep" style="margin-top:10px"><button id="clrGo" style="width:100%;color:var(--red);border-color:var(--red)">ลบที่เลือก</button></div>`;
  $('mod').hidden = false; }
$('modB').addEventListener('click', e => {
  if (e.target.id === 'clrAll') { $('modB').querySelectorAll('[data-clr]').forEach(c => { c.checked = e.target.checked; }); return; }
  if (e.target.dataset && e.target.dataset.clr !== undefined) { const cs = [...$('modB').querySelectorAll('[data-clr]')]; $('clrAll').checked = cs.every(c => c.checked); return; }
  const ks = () => [...$('modB').querySelectorAll('[data-clr]')].filter(c => c.checked).map(c => c.dataset.clr);
  if (e.target.id === 'clrGo') { const k = ks(); if (!k.length) return; const n = k.reduce((a, x) => a + clrCount(x), 0);
    $('clrStep').innerHTML = `<p style="margin:0 0 8px;font-weight:700;color:var(--red)">ยืนยันลบ ${n} รายการ (${k.map(x => CLR.find(o => o[0] === x)[1]).join(', ')}) ?</p><p class="note" style="margin:0 0 8px">ถ้าลบผิด กด "↶ ย้อน" เพื่อเอากลับได้</p><div class="row"><button id="clrYes" style="flex:1;background:var(--red);border-color:var(--red);color:#fff">ยืนยันลบ</button><button id="clrNo" style="flex:1">ยกเลิก</button></div>`; return; }
  if (e.target.id === 'clrNo') { $('mod').hidden = true; return; }
  if (e.target.id === 'clrYes') { const k = new Set(ks()), r = room(); let n = 0;
    const before = r.items.length; r.items = r.items.filter(i => !(k.has(i.t) || (k.has('wall') && i.t === 'door'))); n += before - r.items.length;
    if (k.has('zone') && r.zone) { delete r.zone; zoneUI(); n++; }
    if (k.has('pdf') && (r.pdf || pdfImg)) { r.pdf = null; pdfImg = null; pdfDoc = null; cad = null; cadOv = null; vecCache = null; detected = null; $('rPage').hidden = true; $('rDetOpts').hidden = true; try { $('rPdf').value = ''; } catch (x) {} pdfUI(); n++; }
    sel = null; props(); save(); draw(); $('mod').hidden = true; $('rMsg2').textContent = `ลบแล้ว ${n} รายการ · กด "↶ ย้อน" ถ้าต้องการเอากลับ`; $('rMsg2').className = 'note'; } });
$('rClear').addEventListener('click', clearDialog);
$('rPause').addEventListener('click', () => { if (R3) { R3.paused = !R3.paused; $('rPause').textContent = R3.paused ? 'เล่นอนุภาค' : 'หยุดอนุภาค'; } });
$('rReset').addEventListener('click', () => { AF.S.room = exRoom(); sel = null; pdfImg = null; cad = null; cadOv = null; syncRoom(); props(); save(); fit(); });

// เริ่มต้น
AF.syncTree = syncTree;
// ===== ผู้ช่วยวิเคราะห์ (Agent หลัก + Subagent 4 ด้าน) — ทำงานในเครื่อง ไม่ใช้ API =====
let agLast = null;
const agSev = {3: ['วิกฤต', 'a3'], 2: ['ควรแก้', 'a2'], 1: ['ข้อสังเกต', 'a1'], 0: ['ผ่าน', 'a0']};
function agCtx(r, F, nm) { const pk = effPreset(r), P = PRESETS[pk] || null, clean = isoTgt(r) != null, S = r.simSum || null, a = achInfo(r, F || null), RQ = reqOf(r);
  const fans = r.items.filter(i => i.t === 'fan'), sups = r.items.filter(i => i.t === 'sup'), down = sups.filter(i => TYPES[kindOf(i)].down && !TYPES[kindOf(i)].ffu);
  return {r, F, nm, P, pk, clean, S, a, RQ, fans, sups, down, rets: r.items.filter(i => i.t === 'ret'), isoT: isoTgt(r), cur: r === room()}; }
const agF = (sev, title, why, fix, act) => ({sev, title, why, fix, act});
const agN = v => Math.round(v).toLocaleString('en-US');
// Subagent 1 — การกระจายลม / ACH
function agAir(c) { const {r, S, a, fans} = c, out = [];
  if (!S) out.push(agF(2, 'ยังไม่มีผลจำลองของโปรเจกต์นี้', 'ผู้ช่วยต้องใช้ผลจำลองเพื่อดูอุณหภูมิ ลมโกรก และ ACH ที่เกิดขึ้นจริงในห้อง', 'กด "จำลอง 3D" แล้ววิเคราะห์อีกครั้ง', c.cur ? {label: 'จำลอง 3D ตอนนี้', desc: 'รันการจำลอง 3D ของโปรเจกต์นี้', sim: 1} : null));
  const ach = S && S.ach != null ? S.ach : a.sim ?? a.spec, tgt = a.tgt;
  if (ach != null && tgt) { const ref = c.RQ.achBy ? 'ค่าอ้างอิง' : 'เป้า', need = tgt * a.vol / 1.699, have = ach * a.vol / 1.699;
    if (ach < tgt) { const effs = fans.map(f => Math.round(fanEff(f) * 100)), k = need / Math.max(1, have), effNew = fans.map(f => Math.min(150, Math.round(fanEff(f) * 100 * k / 5) * 5)), capd = effNew.some((e, i) => e < Math.round(fanEff(fans[i]) * 100 * k)), short = capd ? need - fans.reduce((s, f, i) => s + have * (fanEff(f) * 100 > 0 ? effNew[i] / (fanEff(f) * 100) : 1) / fans.length, 0) : 0;
      const why = [`ห้องปริมาตร ${agN(a.vol)} ม³ ต้องการลม ${agN(need)} CFM แต่ได้ ${agN(have)} CFM (ขาด ${agN(need - have)} CFM)`];
      if (fans.length) why.push(`พัดลมตั้งทำงานที่ ${effs.join(' / ')}%`); const dirty = fans.filter(f => (f.filt || {}).st === 'dirty'); if (dirty.length) why.push('ไส้กรองในเครื่องอยู่ในสภาพตัน ลมตก');
      const capMax = fans.reduce((s, f) => s + (+f.qr || 0), 0) * 2; if (capMax && need > capMax) why.push(`แม้เร่งพัดลมถึง 200% ก็ได้ราว ${agN(capMax)} CFM ไม่พอ ต้องเพิ่มแหล่งลม (FFU/เครื่องหมุนเวียน)`);
      out.push(agF(ach < tgt * 0.8 ? 3 : 2, `อัตราเปลี่ยนอากาศ ${f1(ach, 1)} ACH ต่ำกว่า${ref} ${tgt} ACH`, why.join(' · '),
        fans.length ? `เพิ่มลมราว ${Math.round((k - 1) * 100)}%: ตั้งพัดลมเป็น ${effNew.join(' / ')}%${effNew.some(e => e > 100) ? ' (เกิน 100% ต้องเพิ่มรอบ/มอเตอร์ กำลังมอเตอร์เพิ่มราว ×' + f1(Math.max(...effNew) ** 3 / 1e6, 1) + ')' : ''} ${capd ? ` · จำกัดไว้ที่ 150% เพื่อความปลอดภัยของมอเตอร์ ยังขาดราว ${agN(Math.max(0, short))} CFM ต้องเพิ่มแหล่งลม เช่น FFU/เครื่องกรองหมุนเวียน` : ''} หรือกด "แก้ให้ผ่านเกณฑ์" ให้ระบบเพิ่ม/ปรับหัวจ่าย` : 'เพิ่มหัวจ่าย หรือกด "แก้ให้ผ่านเกณฑ์"',
        fans.length ? {label: `ตั้งพัดลมเป็น ${effNew.join(' / ')}%`, desc: `เปลี่ยนประสิทธิภาพพัดลม ${fans.map((f, i) => `${f.name || 'เครื่อง'} ${effs[i]}% → ${effNew[i]}%`).join(', ')}`, run: () => fans.forEach((f, i) => { f.eff = effNew[i]; })} : (c.cur ? {label: 'แก้ให้ผ่านเกณฑ์อัตโนมัติ', desc: 'ให้ระบบปรับ/เพิ่มหัวจ่ายเอง', click: 'rFix'} : null))); }
    else out.push(agF(0, `อัตราเปลี่ยนอากาศ ${f1(ach, 1)} ACH ถึง${ref} ${tgt} ACH`, '', '')); }
  const hot = c.down.map(it => { const A = (+it.w || 0.6) * (+it.d || 0.6), v = supCfm(it) * CFM / A; return {it, v}; }).filter(o => o.v > 0.6).sort((x, y) => y.v - x.v);
  if (hot.length) { const net = c.cur && !agNoNet && netOn();
    out.push(agF(hot[0].v > 1 ? 2 : 1, `หัว HEPA ลมเกินพิกัดหน้าแผ่น ${hot.length} หัว`, `สูงสุด ${hot.slice(0, 4).map(o => `${esc(o.it.name || 'หัว')} ${f1(o.v, 2)} m/s`).join(', ')} · ค่าที่เหมาะ ~0.45 m/s ลมแรงเกินทำให้แผ่นกรองเสื่อมเร็วและเกิดลมโกรก`,
      net ? 'หรี่แดมเปอร์หัวที่ลมเกินให้เหลือราว 0.45 m/s แล้วจำลองซ้ำ (ลมส่วนเกินจะไปหัวอื่น)' : 'ปรับแดมเปอร์หน้างาน (TAB) ให้แต่ละหัวไม่เกิน ~0.45 m/s',
      net ? {label: `หรี่แดมเปอร์ ${hot.length} หัว`, desc: hot.map(o => `${o.it.name || 'หัว'} ${Math.round(+o.it.dmp || 100)}% → ${Math.max(10, Math.round((+o.it.dmp || 100) * 0.45 / o.v))}%`).join(', '), run: () => hot.forEach(o => { o.it.dmp = Math.max(10, Math.round((+o.it.dmp || 100) * 0.45 / o.v)); })} : null)); }
  const loud = c.sups.filter(it => !TYPES[kindOf(it)].down && supInfo(it).warn).map(it => ({it, z: suggestSize(it)})).filter(o => o.z && o.z !== o.it.size);
  if (loud.length) out.push(agF(1, `หน้ากากลมเร็วเกิน (เสียงดัง) ${loud.length} หัว`, loud.slice(0, 4).map(o => `${esc(o.it.name || 'หัว')} ${f1(supInfo(o.it).v0, 1)} m/s`).join(', '), 'เปลี่ยนเป็นขนาดที่แนะนำ',
    {label: `เปลี่ยนขนาด ${loud.length} หัว`, desc: loud.map(o => `${o.it.name || 'หัว'} ${o.it.size || '-'} → ${o.z}`).join(', '), run: () => loud.forEach(o => { const p = parseSize(o.z); Object.assign(o.it, {size: o.z, w: p.w, d: p.d, hg: p.d, round: p.round ? 1 : 0}); })}));
  const q = c.down.map(it => supCfm(it)).filter(v => v > 0).sort((x, y) => x - y);
  if (q.length >= 6) { const med = q[q.length >> 1], low = c.down.filter(it => supCfm(it) < med * 0.5);
    if (low.length) { const net = c.cur && !agNoNet && netOn();
      out.push(agF(2, `ลมกระจายไม่สม่ำเสมอ: ${low.length} หัวได้ลมต่ำกว่าครึ่งของค่ากลาง`, `ค่ากลาง ${agN(med)} CFM/หัว · หัวที่ต่ำ: ${low.slice(0, 5).map(it => `${esc(it.name || 'หัว')} ${agN(supCfm(it))}`).join(', ')}${low.length > 5 ? ' …' : ''} · มักเกิดจากหัวอยู่ปลายสาย/แดมเปอร์ปิด/ท่อแคบ`,
        net ? 'เปิดแดมเปอร์หัวที่ลมน้อยให้สุด แล้วจำลองซ้ำ' : 'ตรวจแดมเปอร์และท่อแยกของหัวเหล่านี้หน้างาน',
        net ? {label: `เปิดแดมเปอร์ ${low.length} หัวเป็น 100%`, desc: low.map(it => `${it.name || 'หัว'} ${Math.round(+it.dmp || 100)}% → 100%`).join(', '), run: () => low.forEach(it => { it.dmp = 100; })} : null)); } }
  if (c.sups.length) { const qS = (S && S.Qs) || c.sups.reduce((s, i) => s + supCfm(i), 0), per = c.rets.length ? qS / c.rets.length : Infinity;
    if (!c.rets.length) out.push(agF(2, 'ไม่มีช่องลมกลับในห้อง', 'ลมจ่ายต้องมีทางกลับ ไม่เช่นนั้นการไหลและแรงดันห้องผิดจากจริง', 'วางช่องลมกลับ (คลีนรูมควรอยู่ผนังระดับต่ำ)'));
    else if (per > 3000) out.push(agF(1, `ช่องลมกลับน้อย (${c.rets.length} จุด ~${agN(per)} CFM/จุด)`, 'ลมกลับไหลรวมเป็นทางเดียว เกิดโซนลมนิ่งด้านตรงข้าม', 'เพิ่มช่องลมกลับให้กระจายรอบห้อง ไม่เกินราว 2,000–2,500 CFM/จุด')); }
  if (S) { if (!pmvOn(r)) { if (S.dr != null) out.push(Object.assign(agF(0, `พื้นที่ลมโกรก ${S.dr}% ของโซนคน (ห้องทั่วไปไม่มีเกณฑ์กำหนด)`, '', ''), {info: 1})); } else if (S.dr > 25) out.push(agF(2, `พื้นที่ลมโกรก ${S.dr}% ของโซนคน`, 'ลมความเร็วสูง/ลมเย็นตกลงตรงคน', 'ลดลมหัวที่แรงเกิน (ดูข้อหัว HEPA) หรือเพิ่มอุณหภูมิลมจ่าย'));
    if (S.still > 15) out.push(agF(1, `โซนลมนิ่ง ${S.still}%`, 'มีมุมที่ลมไม่ถึง ฝุ่น/ความร้อนสะสม', 'ย้าย/เพิ่มหัวจ่ายหรือช่องลมกลับใกล้มุมนั้น'));
    if (S.age > 5) out.push(agF(1, `อายุอากาศเฉลี่ย ${f1(S.age, 1)} นาที`, 'อากาศสดใช้เวลานานกว่าจะถึงคน', 'เพิ่มลมหรือย้ายช่องลมกลับให้ไกลจากหัวจ่าย'));
    if (c.P && c.P.adpi && S.adpi < 80) out.push(agF(1, `ADPI ${S.adpi}% (ควร ≥ 80%)`, 'ความเร็วลม/อุณหภูมิโซนคนไม่สม่ำเสมอ', 'ปรับสมดุลลมหัวจ่าย')); }
  return out; }
// Subagent 2 — อุณหภูมิ / ความชื้น / ภาระความเย็น
function agThermal(c) { const {r, S, F, P, RQ} = c, out = [], th = r.th || {}, tr = RQ.t || (P && P.tr) || [23, 26], ts = +th.ts || 14;
  if (S && S.tocc != null) { const t = S.tocc, mid = (tr[0] + tr[1]) / 2;
    if (t > tr[1] || t < tr[0]) { const up = t < tr[0], d = Math.min(3, Math.ceil(Math.abs(t - mid) * 2) / 2), tsN = Math.max(12.5, Math.min(22, ts + (up ? d : -d)));
      out.push(agF(Math.abs(t - mid) > 2 ? 3 : 2, `อุณหภูมิโซนคน ${f1(t, 1)} °C นอกช่วง ${tr[0]}–${tr[1]} °C`, `ลมจ่าย ${f1(ts, 1)} °C${F && F.met ? ` · ความร้อนในห้อง ${agN(F.met.load)} W เทียบความสามารถทำความเย็น ${agN(F.met.cap)} W` : ''}`, `${up ? 'เพิ่ม' : 'ลด'}อุณหภูมิลมจ่ายเป็น ${f1(tsN, 1)} °C แล้วจำลองซ้ำ`,
        {label: `ตั้งลมจ่าย ${f1(tsN, 1)} °C`, desc: `อุณหภูมิลมจ่าย ${f1(ts, 1)} → ${f1(tsN, 1)} °C`, run: () => { r.th.ts = tsN; r.items.forEach(i => { if (i.t === 'sup') i.ts = ''; }); }})); }
    else out.push(agF(0, `อุณหภูมิโซนคน ${f1(t, 1)} °C อยู่ในช่วง ${tr[0]}–${tr[1]} °C`, '', ''));
    if (S.tmax - S.tmin > 4) out.push(agF(1, `อุณหภูมิในโซนคนต่างกัน ${f1(S.tmin, 1)}–${f1(S.tmax, 1)} °C`, 'บางจุดได้ลมเย็นมาก บางจุดลมไม่ถึง', 'ปรับสมดุลลมและตำแหน่งหัวจ่าย')); }
  if (S && S.pmv != null && pmvOn(r)) { if (Math.abs(S.pmv) > 0.5) out.push(agF(2, `PMV ${f1(S.pmv, 2)} (ควรอยู่ −0.5 ถึง +0.5)`, S.pmv < 0 ? 'คนรู้สึกเย็นเกิน: ลมเย็น/ลมแรง/ชุดบาง' : 'คนรู้สึกร้อน: ลมไม่พอหรือภาระความร้อนสูง', S.pmv < 0 ? 'เพิ่มอุณหภูมิห้อง/ลมจ่าย หรือลดความเร็วลมที่โซนคน' : 'ลดอุณหภูมิลมจ่ายหรือเพิ่มลม'));
    else out.push(agF(0, `ความสบาย PMV ${f1(S.pmv, 2)} / PPD ${S.ppd}%`, '', '')); }
  if (F && F.met && F.met.load > F.met.cap) { const m = F.met, dT = Math.max(2, (+th.tset || 25) - ts), qAdd = (m.load - m.cap) / (1.2 * 1005 * dT) / CFM;
    out.push(agF(2, `ภาระความร้อน ${agN(m.load)} W มากกว่าที่ลมจ่ายทำความเย็นได้ ${agN(m.cap)} W`, `ขาด ${agN(m.load - m.cap)} W ห้องจะอุ่นกว่าที่ตั้งไว้`, `เพิ่มลมราว ${agN(qAdd)} CFM หรือลดอุณหภูมิลมจ่าย (ตรวจคอยล์/น้ำเย็นของ AHU รองรับด้วย)`)); }
  if (S && S.grad > 3) out.push(agF(2, `อุณหภูมิศีรษะ–พื้นต่างกัน ${f1(S.grad, 1)} °C`, 'ลมร้อนลอยค้างด้านบน (ASHRAE 55 ≤ 3 °C)', 'เพิ่มลมกลับ/ลมดูดด้านบน หรือจ่ายลมลงให้ถึงพื้น'));
  if (S && S.rh != null) { const rr = RQ.rh || (P && P.rhr); if (rr && (S.rh > rr[1] + 10 || S.rh < rr[0] - 10)) out.push(agF(1, `ความชื้นที่คำนวณได้ ~${S.rh}% (เกณฑ์ ${rr[0]}–${rr[1]}%)`, 'ค่าประมาณจากสมมติฐานลมจ่าย ยังไม่ใช่ค่าวัด', 'ยืนยันด้วยค่าวัดจริง ถ้าสูงจริงให้ลดอุณหภูมิคอยล์/เพิ่ม reheat')); }
  if (!+th.people && c.P && c.P.ap) out.push(agF(1, 'ยังไม่ได้ใส่จำนวนคน', 'ภาระความร้อนจะต่ำกว่าจริง', 'ใส่จำนวนคนในส่วนภาระความร้อน'));
  return out; }
// Subagent 3 — ฝุ่น / ISO 14644 / แรงดันห้อง
function agDust(c) { const {r, RQ, isoT} = c, out = [], T = r.test || {};
  if (!c.clean) { out.push(agF(0, 'โปรเจกต์นี้ไม่ได้กำหนด ISO (ห้องทั่วไป) ไม่ต้องตรวจคลาสฝุ่น', '', '')); return out; }
  const ps = projSum(r, c.nm);
  for (const k of ['0.5', '1.0', '5.0']) { const x = ps.iso[k]; if (!x) continue; const L = isoLim(isoT, k), fac = L ? x.mx / L : 0;
    if (isoT && x.cls > isoT) { out.push(agF(3, `ฝุ่น ≥${k} µm ${x.est ? 'ประเมินได้' : 'วัดได้'} ${isoTxt(x.cls)} (เป้า ISO ${isoT})`, `ค่าสูงสุด ${agN(x.mx)} /ม³ เกินเกณฑ์ ${f1(fac, 1)} เท่า · ${x.nf}/${x.n} จุดเกิน${fac > 5 ? ' · เกินมากขนาดนี้ส่วนใหญ่มาจากแหล่งฝุ่นในห้อง (HEPA รั่ว แรงดันห้องต่ำ คน/เครื่องจักร) มากกว่าปริมาณลม' : ''}`,
      `ต้องลดฝุ่นลงราว ${Math.round((1 - 1 / fac) * 100)}% : ทดสอบรอยรั่ว HEPA (ISO 14644-3) ทำแรงดันห้องบวก ควบคุมชุด/การเข้าออก แล้วจึงเพิ่มลม`)); break; }
    else if (isoT && k === '0.5') out.push(agF(0, `ฝุ่น ≥0.5 µm ${isoTxt(x.cls)}${x.est ? ' (ประเมิน)' : ''} ผ่าน ISO ${isoT}`, '', '')); }
  if (!Object.keys(ps.iso).length && c.clean) out.push(agF(1, 'ยังไม่มีข้อมูลฝุ่นวัดจริง', 'ประเมินคลาส ISO ไม่ได้', 'ใส่ผลวัดฝุ่น (ข้อมูลวัดจริง) หรือผลวัดห้องเดิมเพื่อประเมิน'));
  const pM = T.press_pa, pT = RQ.press; if (pM != null && pT && pM < pT) out.push(agF(2, `แรงดันห้องวัดได้ ${f1(pM, 2)} Pa ต่ำกว่า ${pT} Pa`, 'ห้องดันอากาศออกไม่พอ ฝุ่นจากภายนอกรั่วเข้าทางประตู/ช่องท่อ', 'เพิ่มอากาศใหม่ที่กรองแล้ว ลดลมกลับเล็กน้อย และอุดรอยรั่ว'));
  if (c.clean && c.S && c.S.press == null) out.push(agF(1, 'แบบจำลองยังไม่ได้คำนวณแรงดันห้อง', 'ยังไม่ได้ตั้งค่ารอยรั่ว/ประตู', 'ตั้งค่าการรั่วของห้องเพื่อประเมิน Pa'));
  const H = r.hepa || {}; if (c.down.length && H.st === 'dirty') out.push(agF(2, 'HEPA อยู่ในสภาพตัน', 'แรงดันตกสูง ลมผ่านหัวจ่ายลดลง', 'เปลี่ยน HEPA แล้วตั้งสถานะเป็นใหม่', {label: 'ตั้ง HEPA เป็นของใหม่', desc: 'สถานะ HEPA: ตัน → ใหม่', run: () => { r.hepa = Object.assign({}, r.hepa, {st: 'new'}); }}));
  if (c.clean && isoT <= 8 && !c.down.length && !c.sups.some(i => TYPES[kindOf(i)].ffu)) out.push(agF(3, 'ไม่มีหัวจ่าย HEPA/FFU แบบลงตรง', 'คลีนรูมต้องจ่ายลมผ่าน HEPA ลงพื้นที่ทำงาน', 'เปลี่ยนหัวจ่ายเป็น HEPA หรือกด "แก้ให้ผ่านเกณฑ์"', c.cur ? {label: 'แก้ให้ผ่านเกณฑ์อัตโนมัติ', desc: 'ให้ระบบเปลี่ยน/เพิ่มหัว HEPA', click: 'rFix'} : null));
  return out; }
// Subagent 4 — พัดลม / ท่อ / ไส้กรอง
function agFan(c) { const {r, fans} = c, out = [];
  if (!fans.length) { if (c.sups.length) out.push(agF(1, 'ยังไม่ได้ใส่เครื่องส่งลม (AHU/พัดลม)', 'วิเคราะห์ % การทำงานและแรงดันไม่ได้', 'วางเครื่องส่งลมและใส่สเปค CFM/ESP')); return out; }
  for (const f of fans) { const nm = esc(f.name || 'เครื่อง'), e = fanEff(f), act = fanActual(f, r), F_ = f.filt || {};
    if (e > 1.5) out.push(agF(3, `${nm} ตั้งทำงาน ${Math.round(e * 100)}% ของสเปค`, `รอบพัดลม ×${f1(e, 2)} กำลังมอเตอร์ ×${f1(e ** 3, 1)} แรงดัน ×${f1(e * e, 1)} เกินพิกัดเครื่องเดิมมาก`, 'ต้องเปลี่ยนมอเตอร์/พัดลม หรือเพิ่มแหล่งลมแทน ยืนยันกับผู้ผลิตก่อน'));
    else if (e > 1) out.push(agF(2, `${nm} ตั้งทำงาน ${Math.round(e * 100)}% ของสเปค`, `กำลังมอเตอร์เพิ่ม ×${f1(e ** 3, 2)} ตรวจพิกัดมอเตอร์และสายพาน`, 'ยืนยันกับผู้ผลิตก่อนเพิ่มรอบ'));
    if (act && act.pct < 0.7) out.push(agF(2, `${nm} ส่งลมได้จริง ${Math.round(act.pct * 100)}% ของสเปค (จากค่าวัด)`, `วัดได้ ${agN(act.q)} จาก ${agN(act.qr)} CFM · สาเหตุที่พบบ่อย: ไส้กรองตัน สายพานหย่อน แดมเปอร์ปิด ท่อรั่ว`, 'เปลี่ยนไส้กรอง ตรวจสายพาน/รอบ แล้ววัดซ้ำ'));
    if (F_.st === 'dirty') { const fx = Object.assign({}, f, {filt: Object.assign({}, F_, {st: 'new'})}), save_ = filtExtra(f) - filtExtra(fx);
      out.push(agF(2, `${nm} ไส้กรองอยู่ในสภาพตัน`, `แรงดันตกเพิ่มราว ${agN(save_)} Pa เทียบกับไส้กรองใหม่ ทำให้ลมลด`, 'เปลี่ยนไส้กรอง', {label: `ตั้งไส้กรอง ${nm} เป็นของใหม่`, desc: `สถานะไส้กรอง ${f.name || 'เครื่อง'}: ตัน → ใหม่`, run: () => { f.filt = Object.assign({}, f.filt, {st: 'new'}); }})); }
    if (c.clean && !F_.med) out.push(agF(1, `${nm} ไม่ได้ระบุไส้กรองกลาง (Medium)`, 'คลีนรูมควรมี Pre + Medium ก่อน HEPA เพื่อยืดอายุ HEPA', 'ระบุ G4 + F8 (หรือเทียบเท่า)')); }
  const ducts = r.items.filter(i => i.t === 'duct'); if (c.cur && !agNoNet && ducts.length && r.useNet !== false && !netOn()) out.push(agF(1, 'ระบบท่อยังไม่ได้ใช้คำนวณลมแต่ละหัว', 'ท่อยังเชื่อมไม่ครบหรือยังไม่ได้ตั้งค่าโค้งพัดลม ลมแต่ละหัวจึงใช้ค่าที่กรอก', 'เชื่อมหัวจ่ายเข้ากับท่อที่ใกล้ที่สุด', {label: 'เชื่อมหัวจ่ายเข้าท่ออัตโนมัติ', desc: 'ต่อหัวจ่ายที่ยังไม่ต่อเข้าท่อใกล้สุด (ไม่เกิน 3.5 ม.)', run: () => { connectTerms(r); }}));
  if (!out.length) out.push(agF(0, 'พัดลม ไส้กรอง และระบบท่อไม่พบปัญหา', '', ''));
  if (c.cur && R3 && R3.real && R3.real.audit && R3.F === lastF) try { const A = R3.real.audit(), nm = t => esc(t.replace(/^(\w+) (\S+) @(\S+)/, (m, a, b, p) => `${a.toUpperCase()} ${b.replace('x', '×')} ที่ X,Z ${p}`)); if (A.open.length) out.push(agF(1, `ท่อปลายตันหรือปลายลอย ${A.open.length} จุด`, A.open.slice(0, 4).map(nm).join(' · '), 'ตรวจกับแบบ: ลบช่วงที่ไม่ใช้ หรือเพิ่มหน้ากากที่ปลายท่อ')); const cl = A.clash.filter(t => (m => !m || m[1] !== m[2])(t.match(/^(\w+) .* × (\w+) /))); if (cl.length) out.push(agF(2, `ท่อต่างระบบชนกัน ${cl.length} จุด`, cl.slice(0, 4).map(nm).join(' · '), 'ปรับระดับท้องท่อ (ค่าระดับ) ของเส้นใดเส้นหนึ่งให้พ้นกัน')); } catch (e) {}
  return out; }
const AG_SUBS = [{k: 'air', n: 'การกระจายลม / ACH', fn: agAir}, {k: 'th', n: 'อุณหภูมิ / ความชื้น / ภาระความเย็น', fn: agThermal}, {k: 'dust', n: 'ฝุ่น / ISO 14644 / แรงดันห้อง', fn: agDust}, {k: 'fan', n: 'พัดลม / ท่อ / ไส้กรอง', fn: agFan}];
function agAnalyze(r, F, nm) { const c = agCtx(r, F, nm), subs = AG_SUBS.map(s => { let f = []; try { f = s.fn(c); } catch (e) { f = [agF(1, 'วิเคราะห์ส่วนนี้ไม่สำเร็จ', esc(e.message || String(e)), '')]; } f.forEach(x => { x.sub = s.k; }); const bad = f.filter(x => x.sev > 0);
    return Object.assign({}, s, {f, score: Math.max(0, 100 - bad.reduce((a, x) => a + [0, 3, 10, 22][x.sev], 0))}); });
  const all = subs.flatMap(s => s.f).filter(x => x.sev > 0).sort((a, b) => b.sev - a.sev), score = Math.round(subs.reduce((a, s) => a + s.score, 0) / subs.length);
  const n3 = all.filter(x => x.sev === 3).length, n2 = all.filter(x => x.sev === 2).length, worst = subs.slice().sort((a, b) => a.score - b.score)[0];
  const verdict = !all.length ? 'ไม่พบปัญหา ระบบผ่านทุกด้านที่ตรวจ' : `${n3 ? `พบปัญหาวิกฤต ${n3} ข้อ` : 'ไม่มีปัญหาวิกฤต'}${n2 ? ` และควรแก้ ${n2} ข้อ` : ''} · ด้านที่ต้องดูก่อนคือ${worst.n}`;
  return {c, subs, all, score, verdict}; }
function agFind(id) { const [i, j] = id.split('.').map(Number); return agLast && agLast.subs[i] && agLast.subs[i].f[j]; }
function agItem(x, id, cur) { const [t, cls] = x.info ? ['แจ้งเพื่อทราบ', 'a1'] : agSev[x.sev]; return `<div class="agi ${cls}"><div class="agh"><span class="ags">${t}</span><b>${x.title}</b></div>${x.why ? `<p><i>สาเหตุ</i>${x.why}</p>` : ''}${x.fix ? `<p><i>ทางแก้</i>${x.fix}</p>` : ''}${x.act && cur ? `<button type="button" class="agb" data-ag="${id}">${esc(x.act.label)}</button>` : ''}</div>`; }
function agRender(Rz, box) { const cur = Rz.c.cur, sc = Rz.score, col = sc >= 85 ? 'light-dark(#1a7f37,#5fd38a)' : sc >= 60 ? 'light-dark(#b26a00,#f0b85c)' : 'light-dark(#b00020,#ff8f86)';
  const subH = Rz.subs.map((s, i) => { const bad = s.f.filter(x => x.sev > 0).length; return `<details class="agsub"><summary><span class="agsc" style="color:${s.score >= 85 ? 'light-dark(#1a7f37,#5fd38a)' : s.score >= 60 ? 'light-dark(#b26a00,#f0b85c)' : 'light-dark(#b00020,#ff8f86)'}">${s.score}</span> ${s.n} <small class="note">${bad ? `${bad} ประเด็น` : 'ผ่าน'}</small></summary>${s.f.map((x, j) => agItem(x, i + '.' + j, cur)).join('')}</details>`; }).join('');
  const top = Rz.all.slice(0, 5).map((x, n) => `<li><b>${x.title}</b>${x.fix ? ` — ${x.fix}` : ''}</li>`).join('');
  box.innerHTML = `<div class="aghd"><b>Agent ออกแบบและปรับแก้</b><button type="button" id="agX">ปิด</button></div>
    ${cur ? `<div class="agask"><input id="agQ" placeholder="สั่งงาน เช่น ปรับ ACH 10 ห้อง 23 องศา" autocomplete="off" enterkeyhint="send" aria-label="คำสั่งหรือคำถามถึง Agent"><button type="button" class="pri" id="agQB">ส่ง</button></div><details class="agex"><summary>ตัวอย่างคำสั่ง</summary>${cmChips()}</details>` : ''}<div id="agAns" aria-live="polite"></div>
    <div class="agtop"><div class="agscore" style="border-color:${col};color:${col}">${sc}</div><div><b>Agent หลัก</b><p>วิกฤต ${Rz.all.filter(x => x.sev === 3).length} · ควรแก้ ${Rz.all.filter(x => x.sev === 2).length} · แนะนำ ${Rz.all.filter(x => x.sev === 1).length}</p><p class="note">${Rz.c.S ? `ผลจำลอง ${new Date(Rz.c.S.at).toLocaleString('th-TH', {dateStyle: 'short', timeStyle: 'short'})}` : 'ยังไม่มีผลจำลอง'}</p></div></div>
    ${cur ? '<div class="row agbt"><button type="button" class="pri" id="agFixA">แก้ให้ทั้งหมด</button><button type="button" data-agc="ต่อท่อให้ครบ" data-go="1">ต่อท่อให้ครบ</button><button type="button" data-agc="ออกแบบขนาดท่อ" data-go="1">ปรับขนาดท่อ</button><button type="button" id="agRe">จำลองแล้วตรวจซ้ำ</button></div>' : ''}
    ${top ? `<details class="agplan"><summary><b>ลำดับการแก้ที่แนะนำ</b></summary><ol>${top}</ol></details>` : ''}
    ${subH}
    <p class="note">ทำงานตามกฎและสูตรในเครื่อง ไม่มีค่าใช้จ่าย · ผลเป็นแบบเบื้องต้น วิศวกรต้องตรวจก่อนใช้งานจริง</p>
    <button type="button" id="agAll">วิเคราะห์ทุกโปรเจกต์</button><div id="agAllRes"></div>`; }
function agOpen() { const box = $('rAgentBox'); box.hidden = false; agLast = agAnalyze(room(), lastF, AF.S.name || 'โปรเจกต์นี้');
  box.innerHTML = `<div class="agrun">${AG_SUBS.map(s => `<div><span class="agspin"></span>Subagent: ${s.n}</div>`).join('')}<div><span class="agspin"></span>Agent หลัก: รวมผลและจัดลำดับการแก้</div></div>`;
  const rows = [...box.querySelectorAll('.agrun>div')]; rows.forEach((d, i) => setTimeout(() => { d.classList.add('ok'); }, 180 + i * 160));
  setTimeout(() => { agRender(agLast, box); box.scrollIntoView({behavior: 'smooth', block: 'start'}); }, 180 + rows.length * 160 + 150); }
const AG_KW = [['air', /ach|ลม|หัวจ่าย|โกรก|กระจาย|diffuser|hepa|ลมกลับ|air/i], ['th', /ร้อน|เย็น|อุณหภูมิ|ชื้น|rh|pmv|สบาย|โหลด|ความร้อน|temp/i], ['dust', /ฝุ่น|iso|particle|แรงดัน|pa\b|คลีน|clean|รั่ว/i], ['fan', /พัดลม|ahu|fan|มอเตอร์|ไส้กรอง|filter|ท่อ|duct|แดมเปอร์|%/i]];
function agAsk(q) { const out = $('agAns'); if (!agLast || !out) return; const hit = AG_KW.filter(([, re]) => re.test(q)).map(([k]) => k), subs = agLast.subs.filter(s => !hit.length || hit.includes(s.k));
  const items = subs.flatMap(s => s.f.map((x, j) => [x, agLast.subs.indexOf(s) + '.' + j])).sort((a, b) => b[0].sev - a[0].sev);
  out.innerHTML = `<div class="agans"><p class="note">${hit.length ? `ส่งคำถามให้ Subagent: ${subs.map(s => s.n).join(', ')}` : 'ไม่แน่ใจว่าถามด้านไหน จึงสรุปทุกด้าน'}</p>${items.length ? items.slice(0, 6).map(([x, id]) => agItem(x, id, agLast.c.cur)).join('') : '<p>ไม่พบประเด็นในด้านนี้</p>'}</div>`; }
async function agAllRun() { const out = $('agAllRes'); if (!AF.sb) { out.innerHTML = '<p class="lo">ต้องเข้าสู่ระบบก่อน</p>'; return; } out.innerHTML = '<p class="note">กำลังโหลดโปรเจกต์ทั้งหมด…</p>';
  const {data, error} = await AF.sb.from('airflow_projects').select('id,name,updated_at,data').order('updated_at', {ascending: false}).limit(100); if (error) { out.innerHTML = `<p class="lo">โหลดไม่สำเร็จ: ${esc(error.message)}</p>`; return; }
  const rows = []; agNoNet = true; try { for (const p of data || []) { const r = p.data && p.data.room; if (!r || !Array.isArray(r.items)) continue; let Rz; try { Rz = agAnalyze(r, null, p.name); } catch (e) { continue; }
    rows.push(`<tr><td style="text-align:left">${esc(p.name)}</td><td><b style="color:${Rz.score >= 85 ? 'light-dark(#1a7f37,#5fd38a)' : Rz.score >= 60 ? 'light-dark(#b26a00,#f0b85c)' : 'light-dark(#b00020,#ff8f86)'}">${Rz.score}</b></td><td>${Rz.all.filter(x => x.sev === 3).length} / ${Rz.all.filter(x => x.sev === 2).length}</td><td style="text-align:left">${Rz.all[0] ? Rz.all[0].title : 'ไม่พบปัญหา'}</td></tr>`); } } finally { agNoNet = false; }
  out.innerHTML = `<div style="overflow-x:auto;margin-top:8px"><table class="stack cmp" style="font-size:13px;min-width:520px"><thead><tr><th style="text-align:left">โปรเจกต์</th><th>คะแนน</th><th>วิกฤต / ควรแก้</th><th style="text-align:left">ประเด็นสำคัญที่สุด</th></tr></thead><tbody>${rows.join('')}</tbody></table></div><p class="note">วิเคราะห์จากข้อมูลและผลจำลองที่บันทึกไว้ของแต่ละโปรเจกต์ (ไม่ใช้ลมจากระบบท่อ) · เปิดโปรเจกต์แล้วกด "ผู้ช่วยวิเคราะห์" เพื่อดูรายละเอียดและแก้</p>`; }
// ===== ช่องสั่งงาน Agent: แปลคำสั่งภาษาไทยเป็นการแก้ผังจริง (กฎในเครื่อง ไม่ใช้ API) แล้วจำลองตรวจผล =====
const CM_ROOM = [['meeting', /ห้องประชุม|meeting/i], ['office', /ออฟฟิศ|สำนักงาน|office/i], ['class', /ห้องเรียน|ห้องอบรม/i], ['rest', /ร้านอาหาร|โรงอาหาร|แคนทีน/i], ['retail', /ร้านค้า|โชว์รูม/i], ['server', /ห้อง\s*(?:server|เซิร์ฟเวอร์)|ดาต้าเซ็นเตอร์|data\s*center/i], ['or', /ห้องผ่าตัด/], ['patient', /ห้องผู้ป่วย|ห้องพักคนไข้/]];
const CM_HEAD = [['hepa', /hepa|เฮปา/i], ['ffu', /ffu/i], ['swirl', /swirl|สเวิร์ล|ลมหมุน/i], ['slot', /slot|สล็อต/i], ['perf', /รูพรุน|perforat/i], ['round', /หัวจ่ายกลม|หน้ากากกลม|แบบกลม/], ['sq', /สี่เหลี่ยม|square/i]];
const CM_EX = ['ACH 10', 'ห้อง 23 องศา', 'ลมรวม 3600 CFM', 'เพิ่มหัวจ่าย 2 หัว', 'เพิ่มลมกลับ 2 จุด', 'ต่อท่อให้ครบ', 'แก้ให้ผ่านเกณฑ์', 'ออกแบบห้องประชุม 8x6 สูง 3'];
const cmN = v => Math.round(v).toLocaleString('en-US');
const cmNorm = q => String(q || '').replace(/[๐-๙]/g, d => '๐๑๒๓๔๕๖๗๘๙'.indexOf(d)).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/[×✕*]/g, 'x').replace(/°\s*c?|℃|องศาเซลเซียส|องศา\s*c\b/gi, ' องศา ').replace(/\s+/g, ' ').trim();
const cmLoad = r => { const v = r.items.filter(i => i.t === 'void').reduce((a, i) => a + i.w * i.d, 0), A = Math.max(1, r.W * r.L - v); return (+r.th.people || 0) * 75 + ((+r.th.light || 0) + (+r.th.eq || 0)) * A + (+r.th.env || 0) + r.items.reduce((a, i) => a + (['obs', 'furn'].includes(i.t) ? +i.q || 0 : 0), 0); };
const cmQ = r => r.items.filter(i => i.t === 'sup').reduce((a, i) => a + supCfm(i), 0);
const cmMain = r => r.items.filter(i => i.t === 'sup' && !TYPES[kindOf(i)].ffu);
// จุดวางบนฝ้าที่ว่าง: เลือกจุดไกลจากหัวเดิมที่สุดทีละจุด
function cmSpots(r, n, avoid, gap = 0.6) { const C = []; for (let x = 0.9; x <= r.W - 0.8; x += 0.3) for (let z = 0.9; z <= r.L - 0.8; z += 0.3) { const p = {x: snap(x), z: snap(z)}; if (r.items.some(o => (o.t === 'void' || o.t === 'col' || (o.t === 'obs' && +o.h > r.H - 0.4)) && Math.abs(p.x - o.x) < o.w / 2 + 0.45 && Math.abs(p.z - o.z) < o.d / 2 + 0.45) || r.items.some(w => w.t === 'wall' && segDist(p, w).d < 0.55)) continue; if (r.items.some(o => ['sup', 'ret', 'exh', 'ac'].includes(o.t) && !onWall(o) && Math.hypot(o.x - p.x, o.z - p.z) < gap + 0.3)) continue; C.push(p); }
  const got = [], P = avoid.map(i => ({x: +i.x, z: +i.z})); for (let k = 0; k < n && C.length; k++) { let b = null; for (const p of C) { const wall = Math.min(p.x, r.W - p.x, p.z, r.L - p.z), d = Math.min(wall * 1.8, ...P.map(q => Math.hypot(q.x - p.x, q.z - p.z))); if (!b || d > b.d + 1e-6) b = {p, d}; } if (!b || b.d < gap) break; got.push(b.p); P.push(b.p); } return got; }
function cmGrid(r, n) { let b = null; for (let nx = 1; nx <= n; nx++) { const nz = Math.ceil(n / nx), sx2 = r.W / nx, sz2 = r.L / nz, s = Math.max(sx2 / sz2, sz2 / sx2) + (nx * nz - n) * 0.35; if (!b || s < b.s) b = {nx, nz, s}; } const P = []; for (let a = 0; a < b.nx; a++) for (let c = 0; c < b.nz; c++) { const p = {x: snap(r.W * (a + .5) / b.nx), z: snap(r.L * (c + .5) / b.nz)}; if (r.items.some(o => ['void', 'col'].includes(o.t) && Math.abs(p.x - o.x) < o.w / 2 + 0.4 && Math.abs(p.z - o.z) < o.d / 2 + 0.4) || r.items.some(w => w.t === 'wall' && segDist(p, w).d < 0.5)) continue; P.push(p); } return P; }
const cmHead = (r, p, kind, cfm) => { const it = {id: nid('s'), t: 'sup', kind, x: p.x, z: p.z, w: 0.6, d: 0.6, cfm: Math.ceil(cfm / 5 - 0.01) * 5, blow: 'xXzZ', term: '', ts: ''}; derive(it, 'kind'); if (kind === 'hepa' || kind === 'ffu') { it.size = '1200x600'; derive(it, 'size'); } else { const z = suggestSize(it); if (z) { it.size = z; derive(it, 'size'); } } return it; };
// ตั้งลมรวม: แบ่งตามสัดส่วนเดิมของแต่ละหัว ปรับขนาดหน้ากาก แล้วปรับ % พัดลมถ้าใช้ลมจากระบบท่อ
function cmFlow(X, tot, why) { const {r, log, warn} = X, H = cmMain(r).filter(i => !i.term), linked = r.items.filter(i => i.t === 'sup' && i.term); if (linked.length) warn.push(`หัว ${linked.length} ตัวผูกกับผังท่อด้านบน จึงไม่ได้ปรับ CFM ของหัวเหล่านั้น`);
  if (!H.length) { warn.push('ยังไม่มีหัวจ่ายในห้อง สั่ง "เพิ่มหัวจ่าย 4 หัว" ก่อน หรือสั่ง "ออกแบบห้อง…"'); return; } const ffu = r.items.filter(i => i.t === 'sup' && TYPES[kindOf(i)].ffu).reduce((a, i) => a + supCfm(i), 0), q0 = cmQ(r), des = H.reduce((a, i) => a + (+i.cfm || 0), 0), need = Math.max(20 * H.length, tot - ffu - linked.reduce((a, i) => a + supCfm(i), 0));
  if (ffu > tot) warn.push(`FFU อย่างเดียวให้ลม ${cmN(ffu)} CFM เกินเป้าแล้ว`); H.forEach(i => { i.cfm = Math.max(20, Math.ceil((des > 0 ? (+i.cfm || 0) / des : 1 / H.length) * need / 5) * 5); });
  let rs = 0; H.forEach(i => { if (supInfo(Object.assign({}, i)).warn) { const z = suggestSize(i); if (z && z !== i.size) { i.size = z; derive(i, 'size'); rs++; } } }); save();
  if (netOn()) { const F = r.items.filter(i => i.t === 'fan' && (FANT[i.fk] || FANT.fcu).side === 'sa' && +i.qr > 0), e0 = F.map(f => Math.round(fanEff(f) * 100)); for (let k = 0; k < 6; k++) { const q = cmQ(r); if (!(q > 0) || Math.abs(q / tot - 1) < 0.015) break; F.forEach(f => { f.eff = Math.round(Math.max(10, Math.min(200, fanEff(f) * 100 * (tot / q) ** 0.95))); }); save(); }
    F.forEach((f, i) => { const e = Math.round(fanEff(f) * 100); if (e !== e0[i]) log.push([`${f.name || (FANT[f.fk] || FANT.fcu).n.split(' ')[0]}: ความเร็ว/กำลังพัดลม`, e0[i] + '%', e + '%']); if (e > 110) warn.push(`${f.name || 'เครื่องส่งลม'} ต้องทำงาน ${e}% ของสเปค ${cmN(+f.qr)} CFM เกินพิกัด ต้องเช็คมอเตอร์หรือเปลี่ยนเครื่องใหญ่ขึ้น`); }); const q = cmQ(r); if (Math.abs(q / tot - 1) > 0.05) warn.push(`ระบบท่อที่มีให้ลมได้ ${cmN(q)} CFM ไม่ถึงเป้า ${cmN(tot)} CFM ต้องขยายท่อหรือเปลี่ยนพัดลม`); }
  else { const F = r.items.filter(i => i.t === 'fan' && (FANT[i.fk] || FANT.fcu).side === 'sa'), cap = F.reduce((a, f) => a + (+f.qr || 0), 0); if (cap && tot > cap * 1.05) warn.push(`ลม ${cmN(tot)} CFM เกินพิกัดเครื่องรวม ${cmN(cap)} CFM`); }
  log.push([`ลมจ่ายรวม${why ? ' (' + why + ')' : ''}`, cmN(q0) + ' CFM', cmN(cmQ(r)) + ' CFM']); if (rs) log.push(['ขนาดหน้ากากที่ลมแรงเกิน', '', `ปรับ ${rs} หัว`]); X.goal.cfm = tot; X.dirty = 1; }
// อุณหภูมิลมจ่ายจากสมดุลความร้อน
function cmTs(X) { const {r, log, warn} = X, q = cmQ(r) * CFM, L = cmLoad(r), t = +r.th.tset || 24, o = +r.th.ts; if (!(q > 0)) return; let ts = t - L / (1.2 * 1005 * q); const lo = 12.5; if (ts < lo) { warn.push(`ความร้อน ${cmN(L)} W มากกว่าที่ลม ${cmN(q / CFM)} CFM รับได้แม้จ่ายที่ ${lo} °C ต้องเพิ่มลมอีกราว ${cmN(L / (1.2 * 1005 * Math.max(2, t - lo)) / CFM - q / CFM)} CFM`); ts = lo; } ts = Math.round(Math.min(t - 0.5, ts) * 2) / 2; r.th.ts = ts; r.items.forEach(i => { if (i.t === 'sup' && !TYPES[kindOf(i)].ffu) i.ts = ''; }); if (ts !== o) log.push(['อุณหภูมิลมจ่าย', f1(o, 1) + ' °C', f1(ts, 1) + ' °C']); X.dirty = 1; }
function cmRet(X, n, where) { const {r, log, warn} = X, clean = isoTgt(r) != null, wall = where === 'wall' || (!where && clean), q = cmQ(r) / Math.max(1, n + r.items.filter(i => i.t === 'ret').length) || 600; let k = 0;
  if (wall) { const S = [['z', 0, r.W], ['z', r.L, r.W], ['x', 0, r.L], ['x', r.W, r.L]].sort((a, b) => b[2] - a[2]), C = []; for (const [a, v, L] of S.slice(0, 4)) for (let u = 0.8; u <= L - 0.8; u += 0.4) { const p = a === 'z' ? {x: snap(u), z: v} : {x: v, z: snap(u)}; if (!r.items.some(o => o.t === 'void' && Math.abs(p.x - o.x) < o.w / 2 + 0.2 && Math.abs(p.z - o.z) < o.d / 2 + 0.2)) C.push(p); } const P = r.items.filter(i => i.t === 'ret').map(i => ({x: +i.x, z: +i.z})); for (; k < n; k++) { let b = null; for (const p of C) { const d = P.length ? Math.min(...P.map(o => Math.hypot(o.x - p.x, o.z - p.z))) : 10 - Math.abs((p.z === 0 || p.z === r.L ? p.x - r.W / 2 : p.z - r.L / 2)); if (!b || d > b.d) b = {p, d}; } if (!b || b.d < 0.9) break; P.push(b.p); const it = {id: nid('r'), t: 'ret', rt: 'louver', size: '600x300', x: b.p.x, z: b.p.z, w: 0.6, d: 0.3, hg: 0.3, pos: 'low', cfm: 0}; it.size = retSize(it, q); derive(it, 'size'); snapWall(it); r.items.push(it); } }
  else for (const p of cmSpots(r, n, r.items.filter(i => ['sup', 'ret'].includes(i.t)), 0.5)) { const it = {id: nid('r'), t: 'ret', rt: 'egg', size: '600x600', x: p.x, z: p.z, w: 0.6, d: 0.6, hg: 0.3, pos: 'ceil', cfm: 0}; it.size = retSize(it, q); derive(it, 'size'); r.items.push(it); k++; }
  if (k < n) warn.push(`หาที่วางช่องลมกลับได้ ${k} จาก ${n} จุด`); if (k) { log.push([`ช่องลมกลับ${wall ? 'ผนังต่ำ' : 'บนฝ้า'}`, '', `เพิ่ม ${k} จุด`]); X.dirty = 1; } }
function cmFan(X, fk, q, n = 1) { const {r, log} = X, T = FANT[fk], out = []; for (let i = 0; i < n; i++) { const qr = Math.max(100, Math.ceil(q / n / 50) * 50), clean = r.items.some(o => o.t === 'sup' && kindOf(o) === 'hepa'), big = fk === 'ahu' || fk === 'oau', w = fk === 'ahu' ? (qr > 6000 ? 2.8 : 2.2) : T.w, d = fk === 'ahu' ? (qr > 6000 ? 1.7 : 1.3) : T.d, at = r.L * (i + .5) / n, busy = r.items.filter(o => o.t === 'fan' && o.x > r.W && Math.abs(o.z - at) < 1.6).length, f = {id: nid('fn'), t: 'fan', fk, qr, esp: fk === 'ahu' ? (clean ? 700 : 350) : fk === 'oau' ? 300 : fk === 'fcu' ? 80 : 200, p0: '', spd: 'hi', dp: 0, x: snap(r.W + w / 2 + 0.8 + busy * 3), z: snap(at), w, d, elev: +(r.H + 0.1).toFixed(2), name: ''}; r.items.push(f); out.push(f); }
  log.push([`${T.n.split(' (')[0]}`, '', `เพิ่ม ${n} เครื่อง เครื่องละ ${cmN(out[0].qr)} CFM`]); X.dirty = 1; return out; }
// ออกแบบระบบลมทั้งห้อง
function cmDesign(X, o) { const {r, log, warn} = X, keep = r.items.filter(i => !['sup', 'ret', 'exh', 'duct', 'fan', 'ac', ...(o.fresh ? ['wall', 'door', 'void', 'obs', 'furn', 'col', 'dust'] : [])].includes(i.t)); r.items = keep;
  if (o.fresh) { delete r.pdf; delete r.zone; delete r.vol; delete r.test; delete r.baseline; delete r.hepa; delete r.adj; delete r.simSum; r.th.leak = ''; r.th.env = Math.round(r.W * r.L * 20 / 50) * 50; }
  const P = PRESETS[effPreset(r)] || (o.fresh ? null : null), clean = isoTgt(r) != null || (P && P.down); if (P) presetApply(r, P); if (o.tset) r.th.tset = o.tset; if (o.people != null) r.th.people = o.people; if (o.eqW != null) r.th.eq = Math.round(o.eqW / (r.W * r.L) * 10) / 10;
  const vol = achInfo(r, null).vol, L = cmLoad(r), t = +r.th.tset || 24, qA = (o.ach || (P && P.ach) || 6) * vol / 1.699, qL = L / (1.2 * 1005 * 10) / CFM, Q = Math.ceil((o.cfm || Math.max(qA, o.ach ? 0 : qL)) / 50) * 50, area = r.W * r.L;
  const kind = o.kind || (clean ? 'hepa' : r.H > 4.5 ? 'swirl' : 'sq'), n = Math.max(1, o.heads || (clean ? Math.max(Math.ceil(Q / 620), Math.ceil(area / 16)) : Math.max(Math.ceil(Q / 500), Math.ceil(area / 14)))), pts = cmGrid(r, n); pts.forEach((p, i) => { const h = cmHead(r, p, kind, Q / pts.length); h.name = 'H' + (i + 1); r.items.push(h); });
  log.push(['ลมจ่ายรวมที่ออกแบบ', '', `${cmN(Q)} CFM = ${f1(Q * 1.699 / vol, 1)} ACH`], ['หัวจ่าย', '', `${TYPES[kind].n.split(' (')[0]} ${pts.length} หัว หัวละ ${cmN(Q / Math.max(1, pts.length))} CFM`]); if (o.cfm && o.ach && Math.abs(qA / o.cfm - 1) > 0.04) warn.push(`ACH ${o.ach} ต้องใช้ ${cmN(qA)} CFM แต่สั่ง ${cmN(o.cfm)} CFM ผมใช้ค่า CFM`);
  cmRet(X, o.rets || Math.max(clean ? 2 : 1, Math.ceil(Q / (clean ? 1500 : 1400)))); const fk = o.fk || (Q > 2200 || clean ? 'ahu' : 'fcu'); cmFan(X, fk, Q); save(); if (!r.items.some(i => i.t === 'duct')) { autoDuct(r, 60); save(); } const nd = r.items.filter(i => i.t === 'duct').length; log.push(['ท่อลม', '', nd ? `วางให้ ${nd} ช่วง พร้อมขนาด` : 'ยังวางไม่ได้']); cmTs(X); X.goal.cfm = Q; X.goal.tset = t; if (netOn()) { const q = cmQ(r); if (Math.abs(q / Q - 1) > 0.02) { const m = log.length; cmFlow(X, Q); log.splice(m); } } X.dirty = 1; }

// แปลคำสั่ง → รายการงาน; take() ตัดข้อความที่ใช้แล้วออก เพื่อบอกได้ว่าส่วนไหนไม่เข้าใจ
function cmParse(q0) { let q = cmNorm(q0), m = null; const r = room(), J = [], o = {}, take = re => { const m = q.match(re); if (m) q = q.replace(m[0], ' ; '); return m; }, job = (k, n, run, x) => { const mm = m; J.push(Object.assign({k, n, run: run && (X => { m = mm; return run(X); })}, x || {})); }, add = /เพิ่ม|วาง|ใส่|ติดตั้ง|ขอ/.test(q);
  const design = /ออกแบบ|สร้างห้อง|สร้างระบบ|สร้างผัง/.test(q) && !/ออกแบบ\s*(?:ขนาด)?ท่อ/.test(q);
  if (take(/ย้อนกลับ|ยกเลิกที่แก้|undo|เอาคืน/i)) return {J: [{k: 'undo'}], q};
  // ชนิดห้อง / ISO
  if (take(/ห้องทั่วไป|ไม่(?:ต้อง)?กำหนด\s*iso|ยกเลิก\s*iso/i)) job('iso', 'ห้องทั่วไป', X => { r.isoCls = 'none'; if (/^iso\d$/.test(r.preset || '')) r.preset = ''; X.log.push(['มาตรฐานห้องสะอาด', '', 'ไม่กำหนด (ห้องทั่วไป)']); }, {pre: 1});
  m = take(/(?:คลีนรูม|ห้องสะอาด|cleanroom)?\s*iso\s*(?:class\s*)?(\d)/i) || (take(/คลีนรูม|ห้องสะอาด|cleanroom/i) ? [0, '8', 1] : null); if (m) { const c = +m[1]; if (c < 7 || c > 9) job('warn', '', X => X.warn.push(`ระบบรองรับ ISO 7–9 ยังตั้ง ISO ${c} ไม่ได้`), {pre: 1}); else job('iso', 'ISO ' + c, X => { const was = isoTgt(r); r.isoCls = c; r.preset = 'iso' + c; if (m[2]) X.warn.push('ไม่ได้ระบุ Class จึงใช้ ISO 8'); if (!design) X.log.push(['มาตรฐานห้องสะอาด', was ? 'ISO ' + was : 'ไม่กำหนด', 'ISO ' + c]); }, {pre: 1}); }
  for (const [k, re] of CM_ROOM) if ((design || /เปลี่ยน|ตั้ง|เป็นห้อง|ใช้เป็น|ปรับเป็น/.test(q)) && take(re)) { job('preset', PRESETS[k].n, X => { r.preset = k; r.isoCls = 'none'; if (!design) { presetApply(r, PRESETS[k]); } X.log.push(['ชนิดห้อง', '', PRESETS[k].n]); X.dirty = 1; }, {pre: 1}); break; }
  // ขนาดห้อง (หน้ากากเป็น มม. ≥ 100 จึงแยกกันได้)
  m = q.match(/(\d+(?:\.\d+)?)\s*(?:m|ม\.?|เมตร)?\s*x\s*(\d+(?:\.\d+)?)\s*(?:m|ม\.?|เมตร)?(?:\s*x\s*(\d+(?:\.\d+)?))?/i); const dim = {}; if (m && +m[1] < 100 && +m[2] < 100) { dim.W = +m[1]; dim.L = +m[2]; if (m[3]) dim.H = +m[3]; q = q.replace(m[0], ' ; '); } for (const [k, re] of [['W', /กว้าง\s*(\d+(?:\.\d+)?)\s*(?:เมตร|ม\.?)?/], ['L', /ยาว\s*(\d+(?:\.\d+)?)\s*(?:เมตร|ม\.?)?/], ['H', /(?:ฝ้า\s*)?สูง\s*(\d+(?:\.\d+)?)\s*(?:เมตร|ม\.?)?/]]) { const a = take(re); if (a) dim[k] = +a[1]; }
  for (const k in dim) if (dim[k] < (k === 'H' ? 2 : 1) || dim[k] > (k === 'H' ? 30 : 150)) { const v = dim[k]; delete dim[k]; job('warn', '', X => X.warn.push(`ขนาด ${v} ม. อยู่นอกช่วงที่จำลองได้ จึงไม่ได้ตั้ง`), {pre: 1}); }
  if (Object.keys(dim).length) job('dim', 'ขนาดห้อง', X => { const a = `${r.W}×${r.L}×${r.H}`; Object.assign(r, dim); if (!design && +r.vol > 0) { delete r.vol; X.warn.push('ลบปริมาตรที่กำหนดเองแล้ว ให้คิดจากขนาดห้องใหม่'); } X.log.push(['ขนาดห้อง (ม.)', a, `${r.W}×${r.L}×${r.H}`]); const out = r.items.filter(i => i.x != null && !['fan'].includes(i.t) && (i.x > r.W + 0.05 || i.z > r.L + 0.05)); if (!design && out.length) X.warn.push(`มี ${out.length} รายการอยู่นอกห้องขนาดใหม่ ต้องย้ายหรือลบ`); X.dirty = 1; }, {pre: 1});
  const a1 = take(/(\d+(?:\.\d+)?)\s*(?:ach|รอบ(?:ต่อ|\/)\s*ช)/i) || take(/(?:ach|เปลี่ยนอากาศ)[^\d;]{0,14}(\d+(?:\.\d+)?)/i);
  // ลบ
  if (/ลบ|เอา.{0,20}ออก|ถอด/.test(q)) { const nm = (q.match(/\b([a-z]{1,4}-?\d+)\b/i) || [])[1], it = nm && (r.items.find(i => String(i.name || '').toLowerCase() === nm.toLowerCase()) || (/^h\d+$/i.test(nm) && (z => z && !z.name ? z : null)(r.items.filter(i => i.t === 'sup')[+nm.slice(1) - 1]))); if (it) { q = q.replace(nm, ' '); take(/ลบ|ออก|ถอด/); job('del', `ลบ ${nm.toUpperCase()}`, X => { r.items = r.items.filter(i => i !== it); X.log.push([nm.toUpperCase(), 'มีอยู่', 'ลบแล้ว']); X.dirty = 1; }, {ask: `ลบ ${nm.toUpperCase()}`}); } else for (const [t, re, n] of [['duct', /ท่อ(?:ลม)?/, 'ท่อลม'], ['sup', /หัวจ่าย/, 'หัวจ่าย'], ['ret', /(?:ช่อง)?ลมกลับ/, 'ช่องลมกลับ'], ['exh', /(?:ช่อง)?ดูดทิ้ง/, 'ช่องดูดทิ้ง'], ['ac', /แอร์/, 'แอร์'], ['fan', /เครื่องส่งลม|ahu|fcu|พัดลม/i, 'เครื่องส่งลม'], ['furn', /เฟอร์นิเจอร์|โต๊ะ/, 'เฟอร์นิเจอร์'], ['obs', /เครื่องจักร|สิ่งกีดขวาง/, 'เครื่องจักร']]) if (re.test(q)) { const c = r.items.filter(i => i.t === t).length; q = q.replace(re, ' ').replace(/ลบ|ออก|ถอด|ทั้งหมด/, ' '); if (!c) { job('warn', '', X => X.warn.push(`ไม่มี${n}ให้ลบ`)); break; } job('del', `ลบ${n}ทั้งหมด`, X => { r.items = r.items.filter(i => i.t !== t); X.log.push([n, c + ' รายการ', 'ลบแล้ว']); X.dirty = 1; }, {ask: `ลบ${n}ทั้งหมด ${c} รายการ`}); break; } }
  // ภาระห้อง
  if (m = take(/(\d+)\s*คน/)) { const v = +m[1]; o.people = v; job('th', 'คน', X => { const a = +r.th.people || 0; r.th.people = v; X.log.push(['จำนวนคน', a + ' คน', v + ' คน']); X.dirty = X.load = 1; }); }
  if (m = take(/(?:\boa\b|อากาศใหม่|อากาศภายนอก|อากาศบริสุทธิ์)[^\d;]{0,14}(\d+)\s*(?:cfm)?/i)) { const v = +m[1]; job('th', 'OA', X => { const a = +r.th.oa || 0; r.th.oa = v; X.log.push(['อากาศใหม่ (OA)', cmN(a) + ' CFM', cmN(v) + ' CFM']); X.dirty = 1; }); }
  if (m = take(/(?:ความชื้น|\brh\b)[^\d;]{0,10}(\d+)\s*%?/i)) { const v = +m[1]; job('th', 'RH', X => { const a = r.th.rh; r.th.rh = v; X.log.push(['ความชื้นที่ใช้คำนวณ', (a || 'อัตโนมัติ') + '', v + '%']); X.warn.push('ความชื้นเป็นค่าที่ใช้คำนวณความสบาย โปรแกรมไม่ได้ออกแบบเครื่องลดความชื้นให้'); X.dirty = 1; }); }
  if (m = take(/(?:เครื่องจักร|ความร้อน|อุปกรณ์|โหลด|ฮีท|heat)[^\d;]{0,18}(\d+(?:\.\d+)?)\s*(kw|กิโลวัตต์|w\b|วัตต์)/i)) { const v = +m[1] * (/k|กิโล/i.test(m[2]) ? 1000 : 1); o.eqW = v; job('th', 'ความร้อน', X => { const A = r.W * r.L - r.items.filter(i => i.t === 'void').reduce((a, i) => a + i.w * i.d, 0), a = (+r.th.eq || 0) * A; r.th.eq = Math.round(v / A * 10) / 10; X.log.push(['ความร้อนอุปกรณ์/เครื่องจักร', cmN(a) + ' W', cmN(v) + ' W']); X.dirty = X.load = 1; }); }
  // อุณหภูมิ
  if (m = take(/(?:ลมจ่าย|ลมเย็น|supply)[^\d;]{0,16}(\d{1,2}(?:\.\d)?)\s*(?:องศา|c\b)/i)) { const v = +m[1]; if (v < 8 || v > 40) job('warn', '', X => X.warn.push(`อุณหภูมิลมจ่าย ${v} °C อยู่นอกช่วงใช้งาน`)); else { o.ts = v; job('ts', 'ลมจ่าย', X => { const a = +r.th.ts; r.th.ts = v; r.items.forEach(i => { if (i.t === 'sup' && !TYPES[kindOf(i)].ffu) i.ts = ''; }); X.log.push(['อุณหภูมิลมจ่าย', f1(a, 1) + ' °C', f1(v, 1) + ' °C']); X.fixTs = X.dirty = 1; }); } }
  if (m = take(/(?:อุณหภูมิ[^\d;]{0,18})?(\d{2}(?:\.\d)?)\s*(?:-|–|ถึง|~)\s*(\d{2}(?:\.\d)?)\s*(?:องศา|c\b)?/i)) { const a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]); if (a >= 10 && b <= 40) { o.tr = [a, b]; o.tset = (a + b) / 2; } }
  else if ((m = take(/(\d{2}(?:\.\d)?)\s*(?:องศา|c\b)/i)) || (m = take(/(?:อุณหภูมิ|เย็น|ตั้งห้อง|แอร์ตั้ง)[^\d;]{0,14}(\d{2}(?:\.\d)?)(?!\d|\s*(?:cfm|%|ach|หัว|จุด|ตัว))/i))) { const v = +m[1]; if (v >= 10 && v <= 40) { o.tset = v; o.tr = [v - 1, v + 1]; } }
  if (o.tset) job('tset', 'อุณหภูมิห้อง', X => { const a = +r.th.tset; r.th.tset = o.tset; X.log.push(['อุณหภูมิห้องที่ต้องการ', f1(a, 1) + ' °C', o.tr[1] - o.tr[0] > 2.01 || String(o.tset).includes('.') ? `${o.tr[0]}–${o.tr[1]} °C (ตั้งกลาง ${f1(o.tset, 1)})` : f1(o.tset, 1) + ' °C']); X.goal.tr = o.tr; X.dirty = X.load = 1; });
  else if (m = take(/(?:เย็น(?:ขึ้น|กว่านี้)|ร้อน(?:ไป|เกิน|เกินไป)|อุ่น(?:ไป|เกิน))|(?:หนาว(?:ไป|เกิน)|เย็น(?:ไป|เกิน)|อุ่นขึ้น)/)) { const cold = /หนาว|เย็นไป|เย็นเกิน|อุ่นขึ้น/.test(m[0]), d = cold ? 1.5 : -1.5; job('ts', 'ปรับลมจ่าย', X => { const a = +r.th.ts, v = Math.max(12, Math.min((+r.th.tset || 25) - 0.5, a + d)); r.th.ts = v; r.items.forEach(i => { if (i.t === 'sup' && !TYPES[kindOf(i)].ffu) i.ts = ''; }); X.log.push(['อุณหภูมิลมจ่าย', f1(a, 1) + ' °C', f1(v, 1) + ' °C']); if (v === a) X.warn.push('ลมจ่ายถึงขีดจำกัดแล้ว ต้องปรับปริมาณลมแทน'); X.fixTs = X.dirty = 1; }); }
  // รายหัว
  const hd = new Map(); r.items.filter(i => i.t === 'sup').forEach((i, n) => { if (i.name) hd.set(String(i.name).toLowerCase(), i); }); r.items.filter(i => i.t === 'sup').forEach((i, n) => { if (!i.name && !hd.has('h' + (n + 1))) hd.set('h' + (n + 1), i); });
  for (let k = 0; k < 40; k++) { const N = [...hd.keys()].sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); if (!N.length) break; m = q.match(new RegExp(`(?:^|[^a-z0-9])(${N.join('|')})(?![0-9a-z])[^\\d;%]{0,20}(\\d{1,5})\\s*(cfm|%)`, 'i')); if (!m) break; q = q.replace(m[0], ' ; '); const it = hd.get(m[1].toLowerCase()), v = +m[2], pc = m[3] === '%', hn = it.name || m[1].toUpperCase(); job('head', hn, X => { if (pc) { const a = +it.dmp > 0 ? +it.dmp : 100; it.dmp = Math.max(5, Math.min(100, v)); X.log.push([`${hn}: แดมเปอร์`, a + '%', it.dmp + '%']); } else { const a = supCfm(it); it.cfm = v; if (supInfo(Object.assign({}, it)).warn) { const z = suggestSize(it); if (z) { it.size = z; derive(it, 'size'); } } save(); X.log.push([`${hn}: ลม`, cmN(a) + ' CFM', cmN(supCfm(it)) + ' CFM']); if (Math.abs(supCfm(it) / v - 1) > 0.05) X.warn.push(`${hn} ได้ลมจริง ${cmN(supCfm(it))} CFM เพราะลมคิดจากพัดลมและท่อ ต้องปรับแดมเปอร์หรือ % พัดลมด้วย`); } X.dirty = 1; }); }
  // ชื่อหัวที่ไม่มีในผัง: ห้ามตีความตัวเลขเป็นลมรวมทั้งห้อง
  for (let k = 0; k < 20; k++) { m = take(/(?:^|[^a-z0-9])((?!iso|ach|oa|rh|btu|ahu|fcu|oau|ffu)[a-z]{1,3}-?\d{1,3})(?![0-9a-z])[^\d;%]{0,20}(?:\d{1,5}\s*(?:cfm|%))?/i); if (!m) break; const n = m[1].toUpperCase(); job('warn', '', X => X.warn.push(`ไม่พบหัว ${n} ในผัง จึงไม่ได้แก้ (หัวที่มี: ${[...hd.keys()].slice(0, 8).map(v => v.toUpperCase()).join(', ') || 'ไม่มี'}${hd.size > 8 ? ' …' : ''})`)); }
  // แอร์ / เครื่องส่งลม (อ่านก่อนลมรวม เพื่อไม่ให้ CFM ของเครื่องถูกตีความเป็นลมห้อง)
  if (/แอร์/.test(q) && add) { const b = take(/(\d{4,6})\s*(?:btu|บีทียู)/i) || take(/(\d{1,2})000\s*/), c = take(/(\d{1,2})\s*(?:ตัว|เครื่อง|ชุด)/), ak = /4\s*ทิศ|สี่ทิศ|cassette|ฝังฝ้า/i.test(q) ? 'cas' : /แขวน/.test(q) ? 'cf' : 'wall'; take(/4\s*ทิศทาง|สี่ทิศทาง|cassette|แขวน(?:ใต้ฝ้า)?|ติดผนัง|ฝังฝ้า/i); take(/(?:เพิ่ม|วาง|ใส่|ติดตั้ง)?\s*แอร์/); const L = Object.keys(ACT[ak].btu).map(Number), want = b ? (b[0].includes('000 ') || +b[1] < 100 ? +b[1] * (+b[1] < 100 ? 1000 : 1) : +b[1]) : 0; job('ac', 'แอร์', X => { const n = c ? Math.min(20, +c[1]) : 1; let B = want || cmLoad(r) / 0.2931 / 0.75 / n; const btu = L.find(v => v >= B * 0.98) || L[L.length - 1]; const pts = ak === 'cas' ? cmSpots(r, n, r.items.filter(i => ['sup', 'ac'].includes(i.t)), 1) : [...Array(n)].map((_, i) => r.W >= r.L ? {x: snap(r.W * (i + .5) / n), z: 0} : {x: 0, z: snap(r.L * (i + .5) / n)}); pts.forEach(p => { const it = {id: nid('a'), t: 'ac', ak, btu, cfm: '', ts: '', oa: 0, x: p.x, z: p.z, tap: [p.x, p.z], my: ak === 'cf' ? Math.max(1.5, r.H - 0.35) : Math.min(2.3, r.H - 0.35)}; acDims(it); if (onWall(it)) snapWall(it); r.items.push(it); }); X.log.push([ACT[ak].n, '', `เพิ่ม ${pts.length} เครื่อง ${cmN(btu)} BTU`]); if (!want) X.warn.push('ไม่ได้ระบุ BTU จึงเลือกจากความร้อนในห้อง'); else if (btu !== want) X.warn.push(`ไม่มีรุ่น ${cmN(want)} BTU จึงใช้ ${cmN(btu)} BTU`); X.dirty = 1; }); }
  if (add && !design && (m = take(/(?:เพิ่ม|วาง|ใส่|ติดตั้ง)\s*(?:เครื่อง)?\s*(ahu|fcu|oau|แฟนคอยล์|พัดลมดูด(?:ทิ้ง|อากาศ|ควัน)?|พัดลมเติมอากาศ|พัดลมส่งลม)(?:[^\d;]{0,14}(\d{2,6})\s*cfm)?/i))) { const s = m[1].toLowerCase(), fk = /ahu/.test(s) ? 'ahu' : /oau/.test(s) ? 'oau' : /fcu|แฟน/.test(s) ? 'fcu' : /ดูด/.test(s) ? 'ef' : 'sf', c = take(/(\d{1,2})\s*(?:ตัว|เครื่อง|ชุด)/), v = +m[2] || 0; job('fan', s.toUpperCase(), X => { const n = c ? +c[1] : 1, q1 = v ? v * n : (fk === 'ef' ? r.items.filter(i => i.t === 'exh').reduce((a, i) => a + (+i.cfm || 0), 0) || 300 : cmQ(r) || 1000); cmFan(X, fk, q1, n); if (!v) X.warn.push(`ไม่ได้ระบุ CFM ของเครื่อง จึงใช้ ${cmN(q1 / n)} CFM`); }); }
  if (m = take(/(?:พัดลม|เครื่องส่งลม|ahu|fcu|ประสิทธิภาพเครื่อง)[^\d;]{0,16}(\d{1,3})\s*%/i)) { const v = Math.max(10, Math.min(200, +m[1])); job('eff', 'พัดลม', X => { const F = r.items.filter(i => i.t === 'fan'); if (!F.length) { X.warn.push('ยังไม่มีเครื่องส่งลม'); return; } F.forEach(f => { const a = Math.round(fanEff(f) * 100); f.eff = v; X.log.push([`${f.name || FANT[f.fk].n.split(' ')[0]}: พัดลม`, a + '%', v + '%']); }); if (v > 100) X.warn.push('เกิน 100% ของสเปค ต้องเช็คมอเตอร์และพูลเลย์'); save(); if (!netOn()) X.warn.push('หัวจ่ายยังไม่ได้ใช้ลมจากระบบท่อ การปรับ % พัดลมจึงยังไม่เปลี่ยนลมในห้อง'); X.dirty = 1; }); }
  // หัวจ่าย / ลมกลับ / ดูดทิ้ง
  const kd = (CM_HEAD.find(([, re]) => re.test(q)) || [])[0]; if (m = take(/(?:จัด|วาง)\s*(?:ผัง)?หัวจ่าย(?:ใหม่)?[^\d;]{0,22}(?:(\d{1,3})\s*(?:หัว|จุด|ตัว))?/)) { if (design) o.heads = +m[1] || 0; else job('grid', 'จัดหัวจ่าย', X => { const H = cmMain(r).filter(i => TYPES[kindOf(i)].mount === 'ceil'), n = +m[1] || Math.max(H.length, Math.ceil(r.W * r.L / 12)), Q = H.reduce((a, i) => a + supCfm(i), 0) || Math.max(300 * n, 6 * achInfo(r, null).vol / 1.699), k = kd || (H[0] ? kindOf(H[0]) : isoTgt(r) != null ? 'hepa' : 'sq'); r.items = r.items.filter(i => !H.includes(i)); const P = cmGrid(r, n); P.forEach((p, i) => { const h = cmHead(r, p, k, Q / P.length); h.name = 'H' + (i + 1); r.items.push(h); }); X.log.push(['หัวจ่ายฝ้า', H.length + ' หัว', `${P.length} หัว เรียงเป็นตาราง หัวละ ${cmN(Q / P.length)} CFM`]); X.goal.keep = Q; X.dirty = 1; }, {ask: cmMain(r).length ? 'ลบหัวจ่ายฝ้าเดิมแล้วจัดใหม่เป็นตาราง (ชื่อหัวและค่าวัดเดิมจะหาย)' : ''}); }
  else if (m = take(/(?:เพิ่ม|ใส่|ติดตั้ง|ขอ)\s*(?:หัวจ่าย|หน้ากาก(?:จ่าย)?|ffu|hepa|เฮปา)[^\d;]{0,22}(?:(\d{1,3})\s*(?:หัว|จุด|ตัว|ชุด)?(?!\s*(?:cfm|x|\d)))?/i)) { const n = Math.min(60, +m[1] || 1), per = take(/(?:หัวละ|ตัวละ|จุดละ)\s*(\d{2,5})\s*(?:cfm)?/i), k0 = /ffu/i.test(m[0]) ? 'ffu' : kd; if (design) { o.heads = n; if (k0) o.kind = k0; } else job('addh', 'เพิ่มหัวจ่าย', X => { const H = cmMain(r), k = k0 || (H[0] && TYPES[kindOf(H[0])].mount === 'ceil' ? kindOf(H[0]) : isoTgt(r) != null ? 'hepa' : 'sq'), Q = H.reduce((a, i) => a + supCfm(i), 0), P = cmSpots(r, n, r.items.filter(i => i.t === 'sup')), v = per ? +per[1] : k === 'ffu' ? 600 : Q ? Q / (H.length + P.length) : 300; let c = r.items.filter(i => i.t === 'sup').length; if (Q && !per && k !== 'ffu') { H.forEach(i => { if (!i.term) i.cfm = Math.round((+i.cfm || 0) * H.length / (H.length + P.length) / 5) * 5; }); X.log.push(['ลมต่อหัวเดิม', cmN(Q / H.length) + ' CFM', `${cmN(Q / (H.length + P.length))} CFM (ลมรวมเท่าเดิม)`]); X.goal.keep = Q; } P.forEach(p => { const h = cmHead(r, p, k, v); while (r.items.some(i => i.name === 'H' + (++c))); h.name = (k === 'ffu' ? 'FFU' : 'H') + c; r.items.push(h); }); X.log.push([TYPES[k].n.split(' (')[0], '', `เพิ่ม ${P.length} หัว หัวละ ${cmN(v)} CFM`]); if (P.length < n) X.warn.push(`มีที่ว่างบนฝ้าให้วางได้ ${P.length} จาก ${n} หัว`); X.dirty = 1; }); }
  else if (kd && /เปลี่ยน|ใช้/.test(q)) { take(CM_HEAD.find(x => x[0] === kd)[1]); if (design) o.kind = kd; else job('kind', 'ชนิดหัวจ่าย', X => { const H = cmMain(r).filter(i => TYPES[kindOf(i)].mount === 'ceil'); if (!H.length) { X.warn.push('ยังไม่มีหัวจ่ายฝ้าให้เปลี่ยน'); return; } const a = [...new Set(H.map(i => TYPES[kindOf(i)].n.split(' (')[0]))].join(', '); H.forEach(i => { i.kind = kd; derive(i, 'kind'); i.size = kd === 'hepa' || kd === 'ffu' ? '1200x600' : suggestSize(i) || i.size; derive(i, 'size'); }); X.log.push([`ชนิดหัวจ่าย ${H.length} หัว`, a, TYPES[kd].n.split(' (')[0]]); X.dirty = 1; }); }
  else if (design && kd) { take(CM_HEAD.find(x => x[0] === kd)[1]); o.kind = kd; }
  if (m = take(/(\d{3,4})\s*x\s*(\d{3,4})/)) { const z = [m[1], m[2]].join('x'), ret = /ลมกลับ|return|รีเทิร์น/i.test(q); if (ret) take(/(?:ขยาย|เปลี่ยน|ปรับ)?\s*(?:ขนาด)?\s*(?:ช่อง|หน้ากาก)?ลมกลับ/); job('size', 'ขนาดหน้ากาก', X => { const H = r.items.filter(i => ret ? i.t === 'ret' : i.t === 'sup' && !TYPES[kindOf(i)].slot); if (!H.length) return; const a = [...new Set(H.map(i => i.size === 'custom' ? `${Math.round(i.w * 1000)}x${Math.round((onWall(i) ? +i.hg : i.d) * 1000)}` : i.size))].join(', '), p = parseSize(z); H.forEach(i => { i.size = 'custom'; i.round = 0; i.w = p.w; if (onWall(i)) i.hg = p.d; else i.d = p.d; }); X.log.push([ret ? 'ขนาดช่องลมกลับ' : 'ขนาดหัวจ่าย', a, z + ' มม.']); X.dirty = 1; }); }
  if (m = take(/(?:เพิ่ม|ใส่|วาง|ติดตั้ง|ขอ)?\s*(?:ช่อง|หน้ากาก)?\s*(?:ลมกลับ|รีเทิร์น|return(?:\s*air)?)[^\d;]{0,18}(?:(\d{1,2})\s*(?:จุด|ช่อง|ตัว|หัว))/i) || (add ? take(/(?:เพิ่ม|ใส่|วาง|ติดตั้ง)\s*(?:ช่อง|หน้ากาก)?\s*(?:ลมกลับ|รีเทิร์น|return)/i) : null)) { const n = +m[1] || 1, w = /ผนัง/.test(m[0] + q) ? 'wall' : /ฝ้า/.test(m[0] + q) ? 'ceil' : ''; if (design) o.rets = n; else job('ret', 'ลมกลับ', X => cmRet(X, n, w)); }
  else if (take(/(?:ขยาย|เพิ่มขนาด)\s*(?:ช่อง|หน้ากาก)?ลมกลับ/)) job('retz', 'ขยายลมกลับ', X => { const R = r.items.filter(i => i.t === 'ret'), qn = cmQ(r) / Math.max(1, R.length); if (!R.length) { X.warn.push('ยังไม่มีช่องลมกลับ'); return; } let c = 0; R.forEach(i => { const z = retSize(i, +i.cfm || qn), p = parseSize(z), A = i.w * (onWall(i) ? +i.hg || 0.3 : i.d); if (p.w * p.d > A + 0.001) { i.size = z; derive(i, 'size'); c++; } }); X.log.push(['ช่องลมกลับ', '', c ? `ขยาย ${c} ช่อง ให้ลมผ่านไม่เกิน 2 m/s` : 'ขนาดพออยู่แล้ว']); if (c) X.dirty = 1; });
  if (m = take(/(?:เพิ่ม|ใส่|วาง|ติดตั้ง)\s*(?:ช่อง|หน้ากาก)?\s*(?:ลม)?ดูดทิ้ง[^\d;]{0,14}(?:(\d{1,2})\s*(?:จุด|ช่อง|ตัว))?(?:[^\d;]{0,10}(\d{2,5})\s*cfm)?/i)) { const n = +m[1] || 1, v = +m[2] || 200; job('exh', 'ดูดทิ้ง', X => { const P = cmSpots(r, n, r.items.filter(i => ['sup', 'exh'].includes(i.t))); P.forEach(p => { const it = {id: nid('e'), t: 'exh', rt: 'grille', size: '300x300', x: p.x, z: p.z, w: 0.3, d: 0.3, hg: 0.3, pos: 'ceil', cfm: v}; it.size = retSize(it, v); derive(it, 'size'); r.items.push(it); }); X.log.push(['ช่องลมดูดทิ้ง', '', `เพิ่ม ${P.length} จุด จุดละ ${cmN(v)} CFM`]); if (!m[2]) X.warn.push('ไม่ได้ระบุลมดูดทิ้ง จึงใช้จุดละ 200 CFM'); X.dirty = 1; }); }
  // ลมรวม / ACH
  const pct = take(/(เพิ่ม|ลด)\s*(?:ปริมาณ)?ลม[^\d;]{0,10}(\d{1,3})\s*%/), abs = take(/(เพิ่ม|ลด)\s*(?:ปริมาณ)?ลม(?:อีก)?\s*(\d{2,6})\s*cfm/i), c1 = take(/(\d{2,6})\s*(?:cfm|ซีเอฟเอ็ม)/i) || (a1 || /ลม/.test(q) ? take(/(?:^|[^\d.])(\d{3,6})(?![\d.]|\s*(?:btu|w|%|x|คน))/i) : null);
  if (a1) o.ach = +a1[1]; if (c1) o.cfm = +c1[1]; if (o.ach > 600) { const v = o.ach; delete o.ach; job('warn', '', X => X.warn.push(`ACH ${v} สูงผิดปกติ จึงไม่ได้ตั้ง`)); }
  if (!design) { if (o.ach || o.cfm || pct || abs) job('flow', 'ลมรวม', X => { const vol = achInfo(r, null).vol, q1 = cmQ(r); let t, w = ''; if (o.cfm) { t = o.cfm; w = `= ${f1(t * 1.699 / vol, 1)} ACH`; if (o.ach && Math.abs(o.ach * vol / 1.699 / t - 1) > 0.04) X.warn.push(`ACH ${o.ach} ของห้องนี้ต้องใช้ ${cmN(o.ach * vol / 1.699)} CFM แต่สั่ง ${cmN(t)} CFM (${f1(t * 1.699 / vol, 1)} ACH) ผมใช้ค่า CFM`); } else if (o.ach) { t = o.ach * vol / 1.699; w = `ACH ${o.ach} × ${cmN(vol)} ม³`; X.goal.ach = o.ach; } else if (pct) { t = q1 * (1 + (pct[1] === 'ลด' ? -1 : 1) * +pct[2] / 100); w = `${pct[1]} ${pct[2]}%`; } else { t = Math.max(50, q1 + (abs[1] === 'ลด' ? -1 : 1) * +abs[2]); w = `${abs[1]} ${abs[2]} CFM`; } cmFlow(X, t, w); }); }
  // ไส้กรอง / ท่อ
  if (m = take(/(?:เปลี่ยน|ตั้ง|ใส่)?\s*(?:ไส้กรอง|ฟิลเตอร์|filter)[^;]{0,12}?(ใหม่|สะอาด|ตัน)|เปลี่ยนไส้กรอง/i)) { const st = m[1] === 'ตัน' ? 'dirty' : 'new'; job('filt', 'ไส้กรอง', X => { const F = r.items.filter(i => i.t === 'fan'); F.forEach(f => { f.filt = Object.assign({}, f.filt, {st}); }); if (r.hepa) r.hepa = Object.assign({}, r.hepa, {st}); X.log.push(['สภาพไส้กรอง', '', FST[st][1]]); if (!F.some(f => f.filt.pre || f.filt.med) && !(r.hepa && r.hepa.cls)) X.warn.push('ยังไม่ได้เลือกชนิดไส้กรองที่เครื่อง ค่านี้จึงยังไม่มีผลกับแรงดัน'); X.dirty = 1; }); }
  if (take(/(?:ออกแบบ|ปรับ|เลือก|ขยาย|คำนวณ)\s*(?:ขนาด)?\s*ท่อ(?:ลม)?(?:ใหม่)?|ขนาดท่อ(?:ให้พอดี|ใหม่)?/)) job('dsize', 'ขนาดท่อ', X => { const F = r.items.filter(i => i.t === 'fan'); let n = 0; const er = []; for (const f of F) { const z = fanDesign(f, 'fromTerms'); if (z.err) er.push(z.err); else n += z.nD; } if (n) { X.log.push(['ขนาดท่อ', '', `เลือกใหม่ ${n} ช่วงตามลมจริง`]); X.dirty = 1; } else X.warn.push(er[0] || 'ยังไม่มีเครื่องส่งลมที่ต่อท่อ'); });
  if (!design && take(/(?:ต่อ|เชื่อม|เดิน|วาง)\s*ท่อ[^;]*/)) job('duct', 'ต่อท่อ', X => { const T = r.items.filter(ductable), un = T.filter(t => !termLink(r, t)).length, n = autoDuct(r, 60); orientFromFans(r); const left = T.filter(t => !termLink(r, t)).length; if (n) { X.log.push(['หน้ากากที่ยังไม่ต่อท่อ', un + ' จุด', left + ' จุด'], ['ท่อที่เพิ่ม', '', n + ' ช่วง']); X.dirty = 1; } else if (un) X.warn.push('ต่อไม่ได้: ยังไม่มีท่อหลักหรือเครื่องส่งลมของระบบนั้น สั่ง "เพิ่ม AHU 4000 CFM" ก่อน'); else X.log.push(['ท่อลม', '', 'ต่อครบทุกหน้ากากแล้ว']); if (left && n) X.warn.push(`ยังเหลือ ${left} หน้ากากที่ไม่มีเครื่องรองรับ (เช่น ลมดูดทิ้งต้องมีพัดลมดูด)`); }, {last: 1});
  if (design) { job('design', 'ออกแบบ', X => { const fresh = !!(dim.W || dim.L); cmDesign(X, Object.assign({fresh}, o)); if (o.ts) r.th.ts = o.ts; X.goal.tr = o.tr || [(+r.th.tset || 24) - 1.5, (+r.th.tset || 24) + 1.5]; }, {ask: r.items.length ? (dim.W || dim.L ? 'สร้างห้องใหม่แทนผังที่เปิดอยู่ (ผัง เฟอร์นิเจอร์ และแบบพื้นหลังเดิมจะถูกแทน)' : 'ออกแบบระบบลมใหม่ทั้งห้อง: แทนหัวจ่าย ลมกลับ ท่อ และเครื่องเดิม (ผนังและเครื่องจักรยังอยู่)') : ''}); }
  if (take(/แก้(?:ไข)?(?:ให้)?\s*(?:ทั้งหมด|ผ่าน[^;]*|ปัญหา[^;]*)|(?:ทำ|ปรับ)ให้ผ่าน[^;]*|(?:เย็น|ลม)(?:ให้)?ทั่ว(?:ถึง|ทั้ง|ท้อง|ห้อง)*[^;]*|ลดลมโกรก/)) job('fix', 'แก้ให้ผ่าน', null, {fix: 1});
  // การแสดงผล
  if (take(/สังกะสี/)) job('view', '', X => { $('rDuctTh').value = 'galv'; $('rDuctTh').dispatchEvent(new Event('change')); X.log.push(['สีท่อลม', '', 'สังกะสีจริง']); }, {view: 1}); if (take(/ฟอยล์|หุ้มฉนวน/)) job('view', '', X => { $('rDuctTh').value = 'foil'; $('rDuctTh').dispatchEvent(new Event('change')); X.log.push(['สีท่อลม', '', 'หุ้มฉนวนฟอยล์']); }, {view: 1});
  if (take(/(?:เปิด|เข้า)?\s*โหมด\s*นำเสนอ/)) job('view', '', X => { if (!presMode) $('rPres').click(); X.log.push(['มุมมอง', '', 'โหมดนำเสนอ']); }, {view: 1}); if (take(/เปิดฝา[^;]*/)) job('view', '', X => { if (!presMode) $('rPres').click(); const c = document.querySelector('[data-pv=open]'); if (!c.checked) c.click(); X.log.push(['เครื่องส่งลม', '', 'เปิดฝาให้เห็นข้างใน']); }, {view: 1});
  if (take(/(?:ออก|ทำ|ขอ)?\s*(?:รายงาน|report)[^;]*/i)) job('report', '', () => $('rReport').click(), {view: 1, end: 1}); if (take(/จำลอง[^;]*|\bsimulate\b/i)) job('sim', 'จำลอง', X => { X.dirty = 1; });
  return {J, o, q, rest: (q.match(/\d+(?:\.\d+)?/g) || [])}; }
const cmAsk = q => /ทำไม|เพราะอะไร|ไหม|มั้ย|หรือไม่|หรือเปล่า|เท่าไ|กี่|อย่างไร|ยังไง|คืออะไร|\?/.test(q);
let cmBusy = false;
async function agCmd(q, okd) { const out = $('agAns'); if (!out || cmBusy) return; q = String(q || '').trim(); if (!q) return;
  if (cmAsk(q)) { agAsk(q); return; } const P = cmParse(q);
  if (P.J.length === 1 && P.J[0].k === 'undo') { if ($('rUndo').disabled) out.innerHTML = '<div class="agans"><p>ไม่มีอะไรให้ย้อนแล้ว</p></div>'; else { $('rUndo').click(); agRe(q, '<p><b>ย้อนกลับแล้ว</b> กด "จำลองแล้วตรวจซ้ำ" เพื่อดูผลของค่าเดิม</p>'); } return; }
  if (!P.J.length) { if (AG_KW.some(([, re]) => re.test(q)) && !/ปรับ|ตั้ง|เพิ่ม|ลด|เปลี่ยน|แก้|ทำ|จัด/.test(q)) { agAsk(q); return; } out.innerHTML = `<div class="agans"><p><b>ยังไม่เข้าใจคำสั่งนี้ จึงยังไม่ได้แก้อะไร</b></p><p class="note">ลองบอกสิ่งที่จะแก้พร้อมตัวเลข เช่น</p>${cmChips()}</div>`; return; }
  const edit = P.J.filter(j => !j.view); if (edit.length && isLocked()) { out.innerHTML = '<div class="agans"><p><b>โปรเจกต์ถูกล็อกอยู่</b> กด "ปลดล็อก" ก่อน แล้วสั่งใหม่</p></div>'; return; }
  const asks = P.J.map(j => j.ask).filter(Boolean); if (asks.length && !okd) { out.innerHTML = `<div class="agans"><p><b>ยืนยันก่อนทำ</b></p><ul>${asks.map(a => `<li>${esc(a)}</li>`).join('')}</ul><div class="row" style="gap:6px"><button type="button" class="pri" id="agYes">ยืนยัน ทำเลย</button><button type="button" id="agNo">ไม่ทำ</button></div></div>`; $('agYes').onclick = () => agCmd(q, true); $('agNo').onclick = () => { out.innerHTML = ''; }; return; }
  cmBusy = true; $('agQB').disabled = true; const r = room(), h0 = hist.length, s0 = snapNow(), X = {r, log: [], warn: [], goal: {}}, say = t => { out.innerHTML = `<div class="agans"><p><span class="agspin"></span> ${t}</p></div>`; }; let F = null, err = null;
  try { say('กำลังแก้ผังตามคำสั่ง…'); await new Promise(k => setTimeout(k, 30)); const rank = j => j.pre ? 0 : j.last ? 3 : j.end ? 9 : j.view ? 8 : ['th', 'tset'].includes(j.k) ? 1 : j.k === 'flow' ? 4 : j.k === 'dsize' ? 5 : j.k === 'ts' ? 6 : 2, des = P.J.some(j => j.k === 'design');
    for (const j of P.J.map((j, i) => [j, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0])) { if (!j.run || j.end || (des && ['th', 'tset'].includes(j.k))) continue; j.run(X); if (!j.view) save(); }
    if (des) X.log.unshift(...(P.o.people != null ? [['จำนวนคน', '', P.o.people + ' คน']] : []));
    if (X.goal.keep && !X.goal.cfm && netOn() && Math.abs(cmQ(r) / X.goal.keep - 1) > 0.03) cmFlow(X, X.goal.keep, 'คงลมรวมเดิม');
    if (X.goal.tr && !X.fixTs && !des) cmTs(X); save(); syncRoom(); props(); draw(); fit(); try { achUI(); } catch (e) {}
    const fixJ = P.J.some(j => j.fix), can = r.items.some(i => (i.t === 'sup' && supCfm(i) > 0) || i.t === 'ac');
    if (fixJ && can) { say('กำลังจำลองและแก้ทีละรอบให้ผ่านเกณฑ์ (ใช้เวลาหลายรอบ)…'); await fixPass(); X.log.push(['แก้ให้ผ่านเกณฑ์', '', 'ระบบปรับให้แล้ว ดูรายละเอียดใต้ปุ่ม']); X.dirty = 1; F = lastF; }
    else if (X.dirty && can) { say('แก้แล้ว กำลังจำลองเพื่อตรวจผล…'); F = await doRun(true);
      // อุณหภูมิยังไม่เข้าช่วงที่สั่ง: ปรับลมจ่ายตามผลจำลอง ไม่เกิน 3 รอบ
      if (X.goal.tr && !X.fixTs) for (let k = 0; k < 3; k++) { const m = F.met, [a, b] = X.goal.tr, mid = (a + b) / 2, wide = b - a > 2.5, bad = wide ? m.tmin < a || m.tmax > b : m.tocc < a || m.tocc > b; if (!bad) break; const v = Math.round(Math.max(12, Math.min(mid - 0.5, +r.th.ts + (mid - m.tocc))) * 2) / 2; if (v === +r.th.ts) break; const L = X.log.find(l => l[0] === 'อุณหภูมิลมจ่าย'); if (L) L[2] = f1(v, 1) + ' °C'; else X.log.push(['อุณหภูมิลมจ่าย', f1(+r.th.ts, 1) + ' °C', f1(v, 1) + ' °C']); r.th.ts = v; save(); syncRoom(); say(`ห้องได้ ${f1(m.tocc, 1)} °C กำลังปรับลมจ่ายเป็น ${f1(v, 1)} °C แล้วจำลองซ้ำ…`); F = await doRun(true); } }
    else if (X.dirty) X.warn.push('ยังจำลองไม่ได้ เพราะยังไม่มีหัวจ่ายหรือแอร์ที่มีลม');
  } catch (e) { err = e; console.error(e); }
  if (snapNow() !== s0) { hist.length = h0; hist.push(s0); fut = []; lastSnap = snapNow(); undoUI(); } cmBusy = false;
  if (P.rest.length) X.warn.push(`ตัวเลขที่ยังไม่ได้ใช้: ${P.rest.join(', ')} (ผมไม่แน่ใจว่าหมายถึงอะไร)`); if (err) X.warn.push('ทำไม่ครบ: ' + (err.message || err));
  const res = []; if (F) { const m = F.met, a = achInfo(r, F), g = X.goal, chk = (n, v, ok) => res.push(`<li class="${ok === false ? 'lo' : ''}">${ok == null ? '•' : ok ? '✓' : '✗'} ${n}: <b>${v}</b></li>`); chk('ลมจ่ายรวม', `${cmN(F.Qs / CFM)} CFM · ${f1(a.sim, 1)} ACH`, g.ach ? Math.abs(a.sim / g.ach - 1) < 0.06 : g.cfm ? Math.abs(F.Qs / CFM / g.cfm - 1) < 0.06 : null); chk('อุณหภูมิโซนคน', `${f1(m.tocc, 1)} °C (${f1(m.tmin, 1)}–${f1(m.tmax, 1)})`, g.tr ? (g.tr[1] - g.tr[0] > 2.5 ? m.tmin >= g.tr[0] - 0.05 && m.tmax <= g.tr[1] + 0.05 : m.tocc >= g.tr[0] - 0.05 && m.tocc <= g.tr[1] + 0.05) : null); stdChecks(F).rows.filter(o2 => !o2.ok && o2.k !== 'temp').slice(0, 4).forEach(o2 => chk(o2.k === 'ach' && /อ้างอิง/.test(o2.label) ? o2.label : esc(o2.label.split(' (')[0]), o2.val, false)); }
  if (F && !X.goal.tr && Math.abs(F.met.tocc - (+r.th.tset || 25)) > 1.5) X.warn.push(`ห้องเฉลี่ย ${f1(F.met.tocc, 1)} °C ห่างจากที่ตั้งไว้ ${f1(+r.th.tset, 1)} °C ถ้าต้องการให้ปรับลมจ่ายตาม สั่ง "ห้อง ${f1(+r.th.tset, 0)} องศา"`);
  const row = l => `<tr><td style="text-align:left">${esc(l[0])}</td><td>${l[1] ? esc(l[1]) + ' → ' : ''}<b>${esc(l[2])}</b></td></tr>`;
  agRe(q, `<p><b>${X.log.length ? (err ? 'แก้ไปบางส่วน' : 'ทำตามคำสั่งแล้ว') : 'ยังไม่ได้แก้อะไร'}</b></p>${X.log.length ? `<table class="agct"><tbody>${X.log.map(row).join('')}</tbody></table>` : ''}${res.length ? `<p style="margin-top:8px"><b>ผลจำลองหลังแก้</b></p><ul class="agcr">${res.join('')}</ul>` : ''}${X.warn.length ? `<p style="margin-top:8px"><b>ควรรู้</b></p><ul>${X.warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}${X.log.length && edit.length ? '<div class="row" style="gap:6px;margin-top:8px"><button type="button" id="agUndo">↶ ย้อนกลับ</button><button type="button" id="agSee">ดูภาพ 3D</button></div><p class="note">ยังไม่ได้บันทึกขึ้นระบบ ถ้าพอใจให้กด "บันทึก" ที่โปรเจกต์</p>' : ''}`);
  const rep = P.J.find(j => j.end); if (rep) rep.run(X); }
const cmChips = () => `<div class="agch">${CM_EX.map(t => `<button type="button" data-agc="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
// วิเคราะห์ใหม่หลังแก้ แล้วแสดงคำตอบค้างไว้ในกล่อง
function agRe(q, html) { const box = $('rAgentBox'); agLast = agAnalyze(room(), lastF, AF.S.name || 'โปรเจกต์นี้'); agRender(agLast, box); const o = $('agAns'); o.innerHTML = `<div class="agans"><p class="note">คำสั่ง: ${esc(q)}</p>${html}</div>`; const u = $('agUndo'), v = $('agSee'); if (u) u.onclick = () => agCmd('ย้อนกลับ'); if (v) v.onclick = () => $('v3').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'center'}); $('rAgentBox').scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'}); }
// แก้ให้ทั้งหมด: ทำทุกทางแก้ที่ระบบแก้เองได้ แล้วจำลองและไล่แก้ให้ผ่านเกณฑ์
async function agFixAll(okd) { const out = $('agAns'); if (cmBusy || !agLast) return; if (isLocked()) { out.innerHTML = '<div class="agans"><p><b>โปรเจกต์ถูกล็อกอยู่</b> กด "ปลดล็อก" ก่อน</p></div>'; return; } agLast = agAnalyze(room(), lastF, AF.S.name || 'โปรเจกต์นี้'); const A = agLast.all.filter(x => x.act && x.act.run);
  if (!okd) { out.innerHTML = `<div class="agans"><p><b>ผู้ช่วยจะทำตามนี้</b></p><ol>${A.map(x => `<li>${esc(x.act.desc || x.act.label)}</li>`).join('')}<li>จำลองแล้วปรับลม อุณหภูมิลมจ่าย ขนาดและชนิดหัวจ่าย จนผ่านเกณฑ์หรือครบ 8 รอบ</li></ol><p class="note">CFM และแดมเปอร์ของแต่ละหัวอาจเปลี่ยน ย้อนกลับได้ในครั้งเดียว</p><div class="row" style="gap:6px"><button type="button" class="pri" id="agYes">ยืนยัน แก้ให้ทั้งหมด</button><button type="button" id="agNo">ไม่ทำ</button></div></div>`; $('agYes').onclick = () => agFixAll(true); $('agNo').onclick = () => { out.innerHTML = ''; }; return; }
  cmBusy = true; const h0 = hist.length, s0 = snapNow(), sc0 = agLast.score, log = []; const bad0 = room().simSum && room().simSum.checks ? room().simSum.checks.filter(o => !o.ok).length : null; let e1 = null; out.innerHTML = '<div class="agans"><p><span class="agspin"></span> กำลังแก้และจำลองทีละรอบ… ห้องใหญ่อาจใช้เวลาหลายนาที</p></div>';
  try { for (const x of A) { x.act.run(); log.push(x.act.desc || x.act.label); } save(); syncRoom(); draw(); if (room().items.some(i => i.t === 'sup' || i.t === 'ac')) { await fixPass(); } } catch (e) { e1 = e; } if (snapNow() !== s0) { hist.length = h0; hist.push(s0); fut = []; lastSnap = snapNow(); undoUI(); } cmBusy = false; props(); draw();
  let sc = agAnalyze(room(), lastF, '').score, bad = lastF ? stdChecks(lastF).rows.filter(o => !o.ok) : [], kept = false;
  // แก้แล้วแย่ลง: คืนค่าเดิม
  if (bad0 != null && sc < sc0 && bad.length >= bad0 && snapNow() !== s0) { restoreRoom(s0); hist.length = h0; undoUI(); try { await doRun(true); } catch (e) {} sc = agAnalyze(room(), lastF, '').score; bad = lastF ? stdChecks(lastF).rows.filter(o => !o.ok) : []; kept = true; log.length = 0; } agRe('แก้ให้ทั้งหมด', `<p><b>${kept ? `ลองปรับแล้วได้คะแนนต่ำกว่าเดิม จึงคงค่าเดิมไว้ (${sc})` : `คะแนน ${sc0} → ${sc}`}</b></p>${log.length ? `<ul>${log.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}<p>${bad.length ? `ยังไม่ผ่าน ${bad.length} ข้อ: ${bad.map(o => esc(o.label.split(' (')[0]) + ' (' + o.val + ')').join(' · ')}` : 'ผ่านเกณฑ์ที่ตรวจครบทุกข้อ'}</p>${e1 ? `<p class="lo">${esc(e1.message || e1)}</p>` : ''}<div class="row" style="gap:6px">${kept ? '' : '<button type="button" id="agUndo">↶ ย้อนกลับ</button>'}<button type="button" id="agSee">ดูภาพ 3D</button></div>`); }
$('rAgent').addEventListener('click', () => { if (!$('rAgentBox').hidden) { $('rAgentBox').hidden = true; return; } agOpen(); });
$('rAgentBox').addEventListener('keydown', e => { if (e.target.id === 'agQ' && e.key === 'Enter' && !e.isComposing) agCmd(e.target.value); });
$('rAgentBox').addEventListener('click', async e => { const t = e.target, id = t.id;
  if (id === 'agX') { $('rAgentBox').hidden = true; return; } if (id === 'agQB') { agCmd($('agQ').value); return; } if (id === 'agFixA') { agFixAll(); return; } if (t.dataset && t.dataset.agc) { const c = t.dataset.agc; if (t.dataset.go) agCmd(c); else { $('agQ').value = c; $('agQ').focus(); } return; } if (id === 'agAll') { agAllRun(); return; }
  if (id === 'agRe') { $('rRun').click(); const t0 = lastF; for (let i = 0; i < 600 && lastF === t0; i++) await new Promise(ok => setTimeout(ok, 500)); agOpen(); return; }
  const ag = t.dataset && t.dataset.ag; if (!ag) return; const x = agFind(ag); if (!x || !x.act) return; const A = x.act;
  if (A.sim) { $('rRun').click(); return; } if (A.click) { $(A.click).click(); return; }
  if (isLocked()) { alert('โปรเจกต์ถูกล็อกอยู่ กด "ปลดล็อก" ก่อนจึงจะแก้ได้'); return; }
  if (!confirm(`ผู้ช่วยจะแก้ดังนี้:\n${A.desc}\n\nยืนยันหรือไม่? (กดย้อนกลับ/Undo ได้)`)) return;
  try { A.run(); } catch (err) { alert('แก้ไม่สำเร็จ: ' + (err.message || err)); return; }
  save(); syncRoom(); props(); draw(); try { achUI(); } catch (er) {}
  t.outerHTML = '<p class="agdone">แก้แล้ว — กด "จำลองแล้ววิเคราะห์ซ้ำ" เพื่อดูผลใหม่</p>'; });

// ===== รายละเอียดการปรับตั้งค่า: เทียบค่าฐาน (r.adj.base) กับค่าปัจจุบัน + ค่าที่ต้องตั้งรายหัว =====
function adjSnap(r, nm) { const s = r.simSum || {}, heads = {}; for (const i of r.items) if (i.t === 'sup') heads[i.name || i.id] = [Math.round(i.meas != null && i.meas !== '' ? +i.meas : supCfm(i)), +i.dmp > 0 ? Math.round(+i.dmp) : null];
  const T = r.test || {}; return {nm, at: new Date().toISOString(), ts: +r.th.ts || null, oa: +r.th.oa || 0, tset: +r.th.tset || null, hepa: r.hepa ? {cls: r.hepa.cls, st: r.hepa.st} : null, press: T.press_pa ?? s.press ?? null, leakA: r.th.leak === 'custom' ? +r.th.leakA || null : null,
    fans: r.items.filter(i => i.t === 'fan').map(f => ({n: f.name || 'เครื่อง', eff: Math.round(fanEff(f) * 100), filt: f.filt ? {pre: f.filt.pre, med: f.filt.med, st: f.filt.st} : null, dp: +f.dp || 0})), ret: r.items.filter(i => i.t === 'ret').length, ffu: r.items.filter(i => i.t === 'sup' && TYPES[kindOf(i)].ffu).length, heads, Qs: s.Qs || null, ach: s.ach ?? null}; }
const adjSt = {new: 'ใหม่', mid: 'กลางอายุ', dirty: 'ตัน'};
function adjHtml(r, nm) { const A = r.adj || {}, B = A.base || null, C = adjSnap(r, nm), n0 = v => Math.round(v).toLocaleString('en-US'), rows = [], same = '<span class="note">คงเดิม</span>';
  const row = (l, x, y, how) => rows.push(`<tr><td style="text-align:left">${l}</td>${B ? `<td>${x ?? '–'}</td>` : ''}<td><b>${y ?? '–'}</b></td><td style="text-align:left">${B && String(x) === String(y) ? same : how || ''}</td></tr>`), b = B || {fans: [], heads: {}};
  const ft = f => f ? [f.pre, f.med].filter(Boolean).join(' + ') + ` (${adjSt[f.st] || '-'})` : 'ไม่ได้ระบุ';
  C.fans.forEach((f, k) => { const o = b.fans.find(x => x.n === f.n) || b.fans[k]; row(`${esc(f.n)}: ความเร็วพัดลม`, o && o.eff + '%', f.eff + '%', 'ปรับรอบ (VFD/พูลเลย์) จนลมรวมได้ตามเป้า'); row(`${esc(f.n)}: ไส้กรองในเครื่อง`, o && ft(o.filt), ft(f.filt), 'เปลี่ยนไส้กรองและตรวจซีลกรอบ'); });
  row('HEPA ที่หัวจ่าย', B && (B.hepa ? `${B.hepa.cls} (${adjSt[B.hepa.st] || '-'})` : 'ชุดเดิม'), C.hepa ? `${C.hepa.cls} (${adjSt[C.hepa.st] || '-'})` : 'ไม่ได้ระบุ', 'เปลี่ยนแผ่น แล้วสแกนรอยรั่วทุกหัว');
  row('เครื่องกรองหมุนเวียน / FFU', B && B.ffu + ' ชุด', C.ffu + ' ชุด', 'ติดตั้งตามตำแหน่งในผัง'); row('ช่องลมกลับ', B && B.ret + ' จุด', C.ret + ' จุด', 'เพิ่มตามแบบท่อลมกลับ');
  row('อุณหภูมิลมจ่าย', B && f1(B.ts, 1) + ' °C', f1(C.ts, 1) + ' °C', 'ตั้งที่ตัวควบคุมคอยล์น้ำเย็น'); row('อากาศใหม่ (OA)', B && n0(B.oa) + ' CFM', n0(C.oa) + ' CFM', 'ตั้งแดมเปอร์อากาศใหม่/PAU');
  if (C.leakA) row('พื้นที่รอยรั่วของห้อง (ประเมิน)', B && B.leakA ? f1(B.leakA, 2) + ' ม²' : null, f1(C.leakA, 2) + ' ม²', 'อุดรอยรั่วประตู ฝ้า และช่องท่อ'); const S = r.simSum || {};
  if (S.press != null || (B && B.press != null)) row('แรงดันห้อง', B && B.press != null ? f1(B.press, 1) + ' Pa (วัด)' : null, S.press != null ? f1(S.press, 1) + ' Pa (จำลอง)' : '–', 'ปรับหลังอุดรอยรั่ว');
  if (S.Qs) row('ลมจ่ายรวม', B && B.Qs ? n0(B.Qs) + ' CFM' : null, n0(S.Qs) + ' CFM', 'ผลจำลองล่าสุด'); if (S.ach != null) row('ACH', B && B.ach != null ? f1(B.ach, 1) : null, f1(S.ach, 1), 'ผลจำลองล่าสุด');
  const cut = r.dustEst && r.dustEst.show, E = !r.test && dustEstimate(r, +cut || 0), dust = E ? `<h4>ฝุ่นที่ประเมินได้ (ยังไม่ใช่ผลวัด)</h4><p>${cut ? `<b>สมมติว่าลดแหล่งฝุ่นได้ ${Math.round(cut * 100)}%</b> ` : ''}จุดแย่สุดได้ <b>${isoTxt(E.cls)}</b> · ถ้าไม่ลดแหล่งฝุ่นเลยได้ <b>${isoTxt(dustEstimate(r, 0).cls)}</b></p>` : '';
  const sup = r.items.filter(i => i.t === 'sup').slice().sort((x, y) => String(x.name || '').localeCompare(String(y.name || ''), 'th', {numeric: true})), hr = sup.map(i => { const k = i.name || i.id, o = b.heads[k], q = supCfm(i), T = TYPES[kindOf(i)], ff = !!T.ffu, v = q * CFM / ((+i.w || 0.6) * (+i.d || 0.6)), des = +i.cfm || 0, d = o ? q - o[0] : 0;
    return `<tr><td style="text-align:left">${esc(k)}</td>${B ? `<td>${o ? n0(o[0]) : 'ใหม่'}</td>` : ''}<td><b>${n0(des || q)}</b></td><td>${n0(q)}</td>${B ? `<td style="white-space:nowrap">${o ? (Math.abs(d) < 5 ? '=' : (d > 0 ? '▲ ' : '▼ ') + n0(Math.abs(d))) : '–'}</td><td>${o && o[1] ? o[1] + '%' : '–'}</td>` : ''}<td><b>${ff ? '–' : (+i.dmp > 0 ? Math.round(+i.dmp) : 100) + '%'}</b></td><td class="${T.down && !ff && v > 0.6 ? 'lo' : ''}">${T.down || ff ? f1(v, 2) : '–'}</td></tr>`; }).join('');
  const steps = (A.steps || []).length ? `<h4>ลำดับงานหน้างาน</h4><ol class="adjs">${A.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : '';
  return `${A.note ? `<p>${esc(A.note)}</p>` : ''}<h4>ค่าระบบที่ต้องตั้ง</h4><div style="overflow-x:auto"><table class="stack cmp adj1" style="font-size:13px;min-width:${B ? 520 : 360}px"><thead><tr><th style="text-align:left">รายการ</th>${B ? `<th>เดิม (${esc(B.nm || 'ค่าฐาน')})</th>` : ''}<th>ตั้งใหม่</th><th style="text-align:left">วิธีปรับ</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    ${steps}${dust}<h4>ค่าลมและแดมเปอร์รายหัว (${sup.length} หัว)</h4><div class="adjh" style="overflow:auto"><table class="stack cmp" style="font-size:13px;min-width:${B ? 560 : 380}px"><thead><tr><th style="text-align:left">หัว</th>${B ? '<th>ลมเดิม</th>' : ''}<th>ลมเป้าหมาย</th><th>ลมจำลอง</th>${B ? '<th>เพิ่ม/ลด</th><th>แดมเปอร์เดิม</th>' : ''}<th>แดมเปอร์ใหม่</th><th>ความเร็ว m/s</th></tr></thead><tbody>${hr}</tbody></table></div>
    <p class="note">หน่วยลมเป็น CFM · % แดมเปอร์เป็นค่าเริ่มต้นจากแบบจำลอง หน้างานให้ปรับจนลมที่วัดได้ใกล้ "ลมเป้าหมาย" (±10%)</p>`; }
function adjOpen() { const x = $('rAdjBox'), r = room(); x.hidden = false; x.innerHTML = `<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap"><b style="flex:1 1 200px">รายละเอียดการปรับตั้งค่า</b><button type="button" id="adjBase">ใช้ค่าปัจจุบันเป็นค่าเดิม</button><button type="button" id="adjX">ปิด</button></div>${r.adj && r.adj.base ? '' : '<p class="note">ยังไม่มีค่าเดิมให้เทียบ กด "ใช้ค่าปัจจุบันเป็นค่าเดิม" ก่อนเริ่มปรับ แล้วระบบจะแสดงว่าเปลี่ยนอะไรไปบ้าง</p>'}${adjHtml(r, AF.S.name || 'โปรเจกต์นี้')}`; }
$('rAdj').addEventListener('click', () => { if (!$('rAdjBox').hidden) { $('rAdjBox').hidden = true; return; } adjOpen(); $('rAdjBox').scrollIntoView({behavior: 'smooth', block: 'start'}); });
$('rAdjBox').addEventListener('click', e => { if (e.target.id === 'adjX') { $('rAdjBox').hidden = true; return; } if (e.target.id !== 'adjBase') return;
  if (isLocked()) { alert('โปรเจกต์ถูกล็อกอยู่ กด "ปลดล็อก" ก่อน'); return; } const r = room(); if (!confirm(r.adj && r.adj.base ? 'แทนค่าเดิมที่ใช้เทียบด้วยค่าปัจจุบัน? ตารางเทียบเดิมจะหายไป (กดย้อนกลับได้)' : 'เก็บค่าปัจจุบันเป็นค่าเดิมสำหรับเทียบ?')) return;
  r.adj = Object.assign({}, r.adj, {base: adjSnap(r, (AF.S.name || 'ค่าเดิม') + ' ' + new Date().toLocaleDateString('th-TH'))}); save(); adjOpen(); });

AF.onLoad = () => { $('rAgentBox').hidden = true; $('rAdjBox').hidden = true; agLast = null; queueMicrotask(lockUI); queueMicrotask(dustUI); sel = null; hist = []; fut = []; try { if (AF.S.treeSrc !== 'manual') syncTree(); } catch (e) {} lastSnap = snapNow(); autoSig = {r: room(), m: autoState(room())}; undoUI(); syncRoom(); props(); sizeCanvas(); fit(); };
const ro = new ResizeObserver(() => { sizeCanvas(); draw(); }); ro.observe(cv);
room(); lastSnap = snapNow(); undoUI(); syncRoom(); setTool('sel'); props(); sizeCanvas(); fit();
$('rUndo').addEventListener('click', () => { if (!hist.length) return; fut.push(snapNow()); restoreRoom(hist.pop()); });
$('rRedo').addEventListener('click', () => { if (!fut.length) return; hist.push(snapNow()); restoreRoom(fut.pop()); });
document.addEventListener('keydown', e => { if (!(e.ctrlKey || e.metaKey) || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); $('rUndo').click(); } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); $('rRedo').click(); } });
$('rDup').addEventListener('click', () => { if (!sel) { $('rHint').textContent = 'แตะเลือกรายการที่ต้องการคัดลอกก่อน'; return; }
  const c = JSON.parse(JSON.stringify(sel)); c.id = nid(sel.t[0]); moveItem(c, 0.5, 0.5); if (onWall(c)) snapWall(c); room().items.push(c); sel = c; save(); draw(); props(); });
window.__room = { adjSnap, supCfm: i => supCfm(i), netOn: () => netOn(), connectTerms, orientFromFans, ductJoin, fanNet, cad: () => cad, setView: v => { view = v; draw(); }, runSim, trace, extractVec, ductRuns, det: () => detected, toScreen: (x, z) => [sx(x), sz(z)]};
// ---------- รายงาน PDF (พิมพ์/บันทึกเป็น PDF จากเบราว์เซอร์) ----------
function snap3d() { R3.renderer.render(R3.scene, R3.cam); return R3.renderer.domElement.toDataURL('image/jpeg', 0.9); }
// หัวข้อลมกลับ (Return Air) ในรายงาน: สมดุลลม + ลมจริงของแต่ละช่องจากผลจำลอง
function raReport(F, {td, th, rtN, rtP, rtA, rtZ, n0}) {
  const m = F.met, Qs = F.Qs / CFM, rq = new Map((m.rets || []).map(o => [o.id, o.q])), L = F.r.items.filter(i => i.t === 'ret'), ffu = F.r.items.filter(i => i.t === 'sup' && TYPES[kindOf(i)].ffu).reduce((a, i) => a + supCfm(i), 0), diff = Qs - m.qr - m.qe, tot = L.reduce((a, i) => a + (rq.get(i.id) || 0), 0);
  const rows = L.map((it, n) => { const q = rq.get(it.id), v = q == null ? null : q * CFM / Math.max(1e-4, rtA(it) * rFree(it));
    return `<tr>${td([esc(it.name || 'RA-' + (n + 1)), rtN(it), rtP[it.pos] || '-', rtZ(it), q == null ? '–' : `<b>${n0(q)}</b>`, q == null || !tot ? '–' : f1(q / tot * 100, 0) + '%', v == null ? '–' : f1(v, 1) + (v > 2.5 ? ' ⚠' : ''), `${f1(it.x, 2)}, ${f1(it.z, 2)}`])}</tr>`; }).join('');
  const hi = L.some(it => rq.get(it.id) * CFM / Math.max(1e-4, rtA(it) * rFree(it)) > 2.5);
  return `<h2>ลมกลับ (Return Air)</h2>
  <div class="rm" style="grid-template-columns:repeat(4,1fr);margin-bottom:6px"><div><b>${n0(m.qr)} CFM</b><span>ลมกลับรวม (${f1(m.qr * 1.699, 0)} ม³/ชม.)</span></div><div><b>${Qs ? f1(m.qr / Qs * 100, 0) : '–'}%</b><span>ของลมจ่าย ${n0(Qs)} CFM</span></div><div><b>${n0(m.qe)} CFM</b><span>ลมดูดทิ้ง</span></div><div><b>${n0(Math.abs(diff))} CFM</b><span>${diff > Qs * 0.005 ? 'ลมส่วนเกิน ออกทางรอยรั่ว/ประตู (ห้องแรงดันบวก)' : diff < -Qs * 0.005 ? 'ลมที่ไหลเข้าจากภายนอก (ห้องแรงดันลบ)' : 'ผลต่าง (ลมเข้า–ออกสมดุล)'}</span></div></div>
  ${rows ? `<table>${th(['ช่อง', 'หน้ากาก', 'ตำแหน่ง', 'ขนาด (มม.)', 'ลมกลับ CFM', 'สัดส่วน', 'ความเร็ว m/s', 'X, Z (ม.)'])}${rows}<tr>${td(['<b>รวม</b>', '', '', '', `<b>${n0(tot)}</b>`, '100%', '', ''])}</tr></table>` : '<p>ไม่มีช่องลมกลับในผังนี้ (หรือเป็นลมกลับเข้าแอร์โดยตรง)</p>'}
  <p class="note">ลมกลับรายช่องมาจากผลจำลอง: ช่องที่ไม่ได้กำหนด CFM จะแบ่งลมตามพื้นที่หน้ากาก · ความเร็วคิดจากพื้นที่ช่องเปิดสุทธิ${hi ? ' · ⚠ เกิน 2.5 m/s อาจมีเสียงดัง ควรเพิ่มขนาดหรือจำนวนช่อง' : ''}${m.qr - tot > 1 ? ` · ลมกลับเข้าแอร์ในห้องอีก ${n0(m.qr - tot)} CFM` : ''}${ffu > 0 ? ` · <b>ตัวเลขนี้รวมลมที่ FFU/เครื่องกรองดูดหมุนเวียนในห้อง ${n0(ffu)} CFM</b> ลมกลับเข้า AHU จริงราว ${n0(Math.max(0, m.qr - ffu))} CFM และลมรายช่องจะลดลงตามสัดส่วน` : ''}</p>`; }
function buildReport() {
  const r = room(), F = lastF, S = AF.S, R = AF.R;
  if (!F || !R3 || !R3.scene) { $('rMsg2').textContent = 'กด "จำลอง 3D" ก่อน แล้วค่อยออกรายงาน'; $('rMsg2').className = 'lo'; return null; }
  const imgs = {}; const m0 = R3.mode, p0 = presMode;
  if (p0) imgs.pres = snap3d();
  if (p0) { presMode = false; show3d(F, R3.lines, true); }
  setView('flow'); imgs.flow = snap3d(); setView('temp'); imgs.temp = snap3d();
  if (p0) { presMode = true; show3d(F, R3.lines, true); } setView(m0);
  imgs.plan = cv.toDataURL('image/png');
  const m = F.met, c = F.cmf, td = (a) => a.map(v => `<td>${v}</td>`).join(''), th = a => `<tr>${a.map(v => `<th>${v}</th>`).join('')}</tr>`;
  const sups = r.items.filter(i => i.t === 'sup').map((it, n) => { const T = TYPES[kindOf(it)], inf = supInfo(it);
    return `<tr>${td([n + 1, esc(T.n), esc(T.slot ? `ยาว ${f1(it.len, 2)} ม. ${it.ns} ช่อง` : it.size === 'custom' ? `${f1(it.w * 1000, 0)}×${f1((T.mount === 'wall' ? it.hg : it.d) * 1000, 0)}` : it.size || '-'), f1(supCfm(it), 0), f1(supTs(it), 1), f1(inf.v0, 1) + (inf.warn ? ' ⚠' : ''), f1(inf.t25, 1), `${f1(it.x, 2)}, ${f1(it.z, 2)}`])}</tr>`; }).join('');
  const rtN = it => esc(((RTYPES[it.t] || []).find(x => x[0] === it.rt) || (RTYPES[it.t] || [['', '-']])[0])[1]), rtP = {low: 'ผนังต่ำ', high: 'ผนังสูง', ceil: 'ฝ้า'}, rtA = it => it.w * (it.pos === 'ceil' ? it.d : +it.hg || 0.3), rtZ = it => `${f1(it.w * 1000, 0)}×${f1((it.pos === 'ceil' ? it.d : +it.hg || 0.3) * 1000, 0)}`, n0 = v => Math.round(v).toLocaleString('en-US');
  const rex = r.items.filter(i => i.t === 'exh').map((it, n) => `<tr>${td([esc(it.name || 'EA-' + (n + 1)), rtN(it), rtP[it.pos] || '-', rtZ(it), n0(+it.cfm || 0), f1((+it.cfm || 0) * CFM / Math.max(1e-4, rtA(it) * rFree(it)), 1), `${f1(it.x, 2)}, ${f1(it.z, 2)}`])}</tr>`).join('');
  const raH = raReport(F, {td, th, rtN, rtP, rtA, rtZ, n0});
  const fnr = r.items.filter(i => i.t === 'fan').map((it, n) => { let res = null; try { res = fanNet(it, r); } catch (e) {} return `<tr>${td([n + 1, esc((FANT[it.fk] || FANT.fcu).n + (it.name ? ' ' + it.name : '')), `${f1(+it.qr || 0, 0)} @ ${f1(+it.esp || 0, 0)} Pa`, (SPD[it.spd] || SPD.hi)[1], res && !res.err ? f1(res.Q / CFM, 0) : '–', res && !res.err ? f1(res.P, 0) : '–', Math.round(fanEff(it) * 100) + '%', (a => a ? Math.round(a.pct * 100) + '%' + (a.mode === 'total' ? '*' : '') : '–')(fanActual(it, r))])}</tr>`; }).join('');
  const dur = r.items.filter(i => i.t === 'duct').map((it, n) => { const c = ductCalc(it); return `<tr>${td([n + 1, esc((DK[it.dk] || DK.oth).n + (it.dk === 'oth' && it.name ? ' ' + it.name : '')), it.shape === 'round' ? 'Ø' + (+it.dd || 300) : (+it.dw || 300) + '×' + (+it.dh || 250), +it.cfm > 0 ? f1(+it.cfm, 0) : '–', f1(c.L, 1), +it.cfm > 0 ? f1(c.V, 1) : '–', +it.cfm > 0 ? f1(c.dpm, 2) : '–'])}</tr>`; }).join('');
  const acr = r.items.filter(i => i.t === 'ac').map((it, n) => `<tr>${td([n + 1, esc((ACT[it.ak] || ACT.wall).n), f1(+it.btu || 0, 0), f1(acCfm(it), 0) + (+it.cfm > 0 ? '' : ' (ประมาณ)'), f1(acTs(it), 1), f1(+it.oa || 0, 0), `${f1(it.x, 2)}, ${f1(it.z, 2)}`])}</tr>`).join('');
  const furnQ = r.items.filter(i => i.t === 'obs' || i.t === 'furn').reduce((a, i) => a + (+i.q || 0), 0);
  const termRows = (S.items || []).filter(x => x.kind === 'term').map(t => { const q = R ? R.q[t.id] || 0 : 0, mm = +t.meas || 0;
    return `<tr>${td([esc(t.name), f1(+t.q, 0), f1(q, 0), f1(t.q > 0 ? q / t.q * 100 : 0, 0) + '%', f1(+t.open || 100, 0) + '%', mm > 0 ? f1(mm, 0) : '-', mm > 0 ? f1((q - mm) / mm * 100, 0) + '%' : '-'])}</tr>`; }).join('');
  const who = ($('hdrWho') ? $('hdrWho').textContent : '').split('·')[0].trim(), now = new Date();
  const el = $('report');
  el.innerHTML = `<header class="rh"><img src="logo.png" alt="Econova Engineering"><div><h1>รายงานการจำลองการกระจายลมและอุณหภูมิ</h1><p>${esc(S.name || 'โปรเจกต์ไม่มีชื่อ')} · จัดทำโดย ${esc(who || '-')} · ${now.toLocaleDateString('th-TH', {dateStyle: 'long'})} ${now.toLocaleTimeString('th-TH', {timeStyle: 'short'})}</p></div></header>
  <h2>สรุปผล</h2>
  <div class="rk">${[[f1(m.tocc, 1) + ' °C', 'อุณหภูมิเฉลี่ยโซนคน'], ...(pmvOn(F.r) ? [[f1(c.pmv, 2), 'PMV เฉลี่ย'], [f1(c.ppd, 0) + '%', 'PPD']] : [[`${f1(m.tmin, 1)}–${f1(m.tmax, 1)} °C`, 'ต่ำสุด–สูงสุดโซนคน'], [f1(c.drBad * 100, 0) + '%', 'พื้นที่ลมโกรก (แจ้งเพื่อทราบ)']]), [f1(c.adpi * 100, 0) + '%', 'ADPI'], [f1(achInfo(F.r, F).sim, 1), `ACH (ปริมาตร ${Math.round(achInfo(F.r, F).vol).toLocaleString('en-US')} ม³)`], [f1(c.ageOcc / 60, 1) + ' นาที', 'อายุอากาศโซนคน']].map(([b, t]) => `<div><b>${b}</b><span>${t}</span></div>`).join('')}</div>
  <p>${m.load <= m.cap ? `ปริมาณลมพอสำหรับภาระความร้อน ${f1(m.load, 0)} W ห้องเฉลี่ยราว ${f1(m.tmix, 1)} °C` : `ปริมาณลมไม่พอสำหรับภาระความร้อน ${f1(m.load, 0)} W ห้องจะอุ่นกว่า ${f1(m.tset, 0)} °C (เฉลี่ยราว ${f1(m.tmix, 1)} °C)`}${pmvOn(F.r) ? ` · ${Math.abs(c.pmv) <= 0.5 ? 'ความรู้สึกเชิงความร้อนอยู่ในช่วงสบาย' : c.pmv < 0 ? 'ผู้ใช้ส่วนใหญ่จะรู้สึกเย็นเกินไป' : 'ผู้ใช้ส่วนใหญ่จะรู้สึกอุ่นเกินไป'}` : ''} · ${c.adpi >= 0.8 ? 'การกระจายลมผ่านเกณฑ์ ADPI ≥ 80%' : 'การกระจายลมยังไม่ผ่านเกณฑ์ ADPI ≥ 80%'}</p>
  ${imgs.pres ? `<figure><img src="${imgs.pres}" alt="ภาพนำเสนอการไหลของอากาศ"></figure>` : ''}
  <div class="r2c"><figure><img src="${imgs.flow}" alt="เส้นลม"><figcaption>เส้นลม สีตามความเร็ว</figcaption></figure><figure><img src="${imgs.temp}" alt="อุณหภูมิ"><figcaption>อุณหภูมิที่ระดับ ${f1(+$('rSliceY').value, 2)} ม.</figcaption></figure></div>
  ${$('rStd').hidden ? '' : `<h2>ตรวจตามเกณฑ์</h2><div>${$('rStd').innerHTML}</div>`}
  <h2>ข้อมูลห้อง</h2>
  <p>มาตรฐานห้องสะอาด: <b>${isoTgt(r) == null ? 'ไม่กำหนด (ห้องทั่วไป)' : `ISO 14644-1 Class ${isoTgt(r)}`}</b></p>
  <p>ขนาด ${f1(r.W, 2)} × ${f1(r.L, 2)} ม. สูงฝ้า ${f1(r.H, 2)} ม. (ปริมาตรกรอบห้อง ${f1(r.W * r.L * r.H, 1)} ม³) · ลมจ่ายรวม ${f1(F.Qs / CFM, 0)} CFM · ลมกลับ ${f1(m.qr, 0)} CFM · ลมดูดทิ้ง ${f1(m.qe, 0)} CFM</p>
  ${(() => { const A = achInfo(F.r, F); return `<p>อัตราเปลี่ยนอากาศ (ACH) = ลมจ่าย ${f1(F.Qs / CFM, 0)} CFM × 1.699 ÷ ปริมาตรห้อง ${Math.round(A.vol).toLocaleString('en-US')} ม³ = <b>${f1(A.sim, 1)} ACH</b> · ปริมาตรที่ใช้มาจาก${esc(A.volSrc)}${Math.abs(A.vol - r.W * r.L * r.H) > 1 ? ` (ไม่ใช้ปริมาตรกรอบห้อง ${Math.round(r.W * r.L * r.H).toLocaleString('en-US')} ม³ เพราะรวมพื้นที่นอกห้องและช่องว่าง)` : ''} · 1 CFM = 1.699 ม³/ชม.</p>`; })()}
  <p>ภาระความร้อน: คน ${r.th.people || 0} คน · ไฟ ${r.th.light || 0} W/m² · ผนัง/หลังคา/กระจก ${r.th.env || 0} W · เครื่องจักรและเฟอร์นิเจอร์ ${furnQ > 0 ? f1(furnQ, 0) + ' W' : 'N/A'} · รวม ${f1(m.load, 0)} W · ลมจ่าย ${f1(r.th.ts, 1)} °C · ห้องที่ต้องการ ${f1(r.th.tset, 1)} °C</p>
  <figure><img src="${imgs.plan}" alt="ผังห้อง" class="plan"><figcaption>ผังห้อง (มุมมองจากด้านบน)</figcaption></figure>
  <h2>ตารางหัวจ่ายลม</h2><table>${th(['#', 'ประเภท', 'ขนาด (มม.)', 'CFM', 'ลมจ่าย °C', 'ความเร็วหน้ากาก m/s', 'ระยะพุ่งถึง 0.25 m/s (ม.)', 'ตำแหน่ง X, Z (ม.)'])}${sups}</table>
  ${raH}
  ${fnr ? `<h2>เครื่องส่งลม</h2><table>${th(['#', 'เครื่อง', 'พิกัด (CFM @ ESP)', 'ความเร็วพัดลม', 'ส่งลมได้ (CFM)', 'แรงดันใช้งาน (Pa)', 'ประสิทธิภาพที่ตั้ง', 'ประสิทธิภาพจริงจากค่าวัด'])}${fnr}</table>${/\*<\/td>/.test(fnr) ? '<p class="note">* ท่อยังไม่ต่อถึงหัวจ่าย คิดจากลมที่วัดได้ที่หัวจ่ายรวมทั้งระบบเทียบลมตามสเปครวมทุกเครื่อง (รวมลมรั่วระหว่างทาง)</p>' : ''}` : ''}
  ${dur ? `<h2>ท่อลม</h2><table>${th(['#', 'ชนิด', 'ขนาด (มม.)', 'CFM', 'ยาว (ม.)', 'ความเร็ว (m/s)', 'แรงเสียดทาน (Pa/m)'])}${dur}</table>` : ''}
  ${acr ? `<h2>แอร์ (เครื่องปรับอากาศ)</h2><table>${th(['#', 'ประเภท', 'BTU', 'CFM', 'ลมออก °C', 'OA CFM', 'X, Z (ม.)'])}${acr}</table>` : ''}
  ${rex ? `<h2>ลมดูดทิ้ง (Exhaust Air)</h2><table>${th(['ช่อง', 'หน้ากาก', 'ตำแหน่ง', 'ขนาด (มม.)', 'CFM', 'ความเร็ว m/s', 'X, Z (ม.)'])}${rex}</table>` : ''}
  <h2>ผลอุณหภูมิ</h2><div class="rm">${$('rTmp').innerHTML}</div>
  <h2>ความสบายและคุณภาพอากาศ</h2><div class="rm">${$('rCmf').innerHTML}</div>
  <h2>การกระจายลม</h2><div class="rm">${$('rMet').innerHTML}</div>
  ${!$('rPressW').hidden ? `<h2>แรงดันห้อง</h2>${$('rPress').innerHTML}` : ''}
  ${termRows ? `<h2>ระบบท่อลม</h2><p>พัดลม: ลมรวม ${esc($('oQ').textContent)} CFM · ความดัน ${esc($('oP').textContent)}</p><table>${th(['หัวจ่าย', 'ลมตามแบบ', 'ลมจำลอง', '% ของแบบ', 'แดมเปอร์', 'วัดจริง', 'ต่างจากวัด'])}${termRows}</table>` : ''}
  ${cmpHtml && !$('rCmpBox').hidden ? `<h2>เปรียบเทียบโปรเจกต์</h2>${cmpHtml}` : ''}
  ${F.r.adj && F.r.adj.base ? `<h2>รายละเอียดการปรับตั้งค่า</h2>${adjHtml(F.r, S.name || 'โปรเจกต์นี้')}` : ''}
  ${dustReport(F)}
  ${dustEstReport(F.r)}
  <h2>สมมติฐาน</h2><ul><li>จำลองการไหลแบบ Navier–Stokes บนกริด ${F.nx}×${F.ny}×${F.nz} ช่อง พร้อมความหนืดปั่นป่วนคงที่และแรงลอยตัวของอากาศร้อน เฉลี่ยผลช่วงที่คงตัว</li><li>ผนังไม่ถ่ายเทความร้อนนอกจากค่าที่กรอก อุณหภูมิผิวผนังเท่าอุณหภูมิอากาศ ไม่คิดความชื้นแฝง</li>${pmvOn(F.r) ? `<li>ความสบายตาม ISO 7730 / ASHRAE 55 ที่ ${f1(c.met, 1)} met, ${f1(c.clo, 1)} clo, ความชื้น ${f1(c.rh, 0)}% · ADPI ตาม ASHRAE 113</li>` : '<li>ADPI ตาม ASHRAE 113</li>'}<li>ระยะพุ่งเป็นค่าประมาณจากสูตรทั่วไป ควรตรวจกับแคตตาล็อกผู้ผลิต · ผลใช้ประกอบการออกแบบ ไม่ใช้แทนการวัดจริง (TAB)</li></ul>
  <p class="rf">Airflow Simulator · Econova Engineering · airflow.econovaengineer.com</p>`;
  return el;
}
$('rReport').addEventListener('click', () => { const el = buildReport(); if (!el) return; const imgs = [...el.querySelectorAll('img')];
  Promise.all(imgs.map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; }))).then(() => { try { window.print(); } catch (e) { $('rMsg2').textContent = 'เบราว์เซอร์นี้สั่งพิมพ์ไม่ได้'; } }); });
// ---------- ส่งออกไฟล์ 2D / 3D ----------
// รูป 3D ความละเอียดสูงจากมุมกล้องปัจจุบัน (ไม่เกิน 3840 พิกเซล)
async function shotHi(o) { const {renderer: g, cam, scene: sc} = R3, el = g.domElement, p0 = g.getPixelRatio(), v0 = g.getSize(new THREE.Vector2()), bg = sc.background, fog = sc.fog, a0 = g.getClearAlpha(), k = Math.min(3840, g.capabilities.maxTextureSize) / Math.max(v0.x, v0.y), W = Math.round(v0.x * k), H = Math.round(v0.y * k), c = document.createElement('canvas'); let b;
  try { if (o.bg !== 'cur') { sc.background = null; sc.fog = null; g.setClearAlpha(0); } g.setPixelRatio(1); g.setSize(W, H, false); g.render(sc, cam); c.width = W; c.height = H; const x = c.getContext('2d'); if (o.bg !== 'none') { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); } x.drawImage(el, 0, 0); }
  finally { sc.background = bg; sc.fog = fog; g.setClearAlpha(a0); g.setPixelRatio(p0); g.setSize(v0.x, v0.y, false); g.render(sc, cam); }
  b = await new Promise(ok => c.toBlob(ok, 'image/png')); c.width = c.height = 1; if (!b) throw new Error('หน่วยความจำไม่พอสำหรับรูปขนาดนี้'); return b; }
const expCtx = () => { const r = room(), ok = lastF && R3 && R3.scene && R3.F === lastF, col = v => { const q = Math.min(5, Math.floor(Math.max(0, v / (R3.vref || .5)) * 6)); return [0x2f5fd0, 0x2aa5dc, 0x3cc48a, 0xb8d23a, 0xf0a030, 0xe03a24][q]; };
  return {r, name: AF.S.name || 'โปรเจกต์', theme: ductTheme, clean: isoTgt(r) != null, wallInfo, onWall, kindOf, TYPES, alongDuct, rectOf, ductLabel,
    cfmOf: i => { if (i.t === 'sup') return supCfm(i); if (i.t === 'ac') return acCfm(i); if (i.t === 'ret' && ok && lastF.met) { const o = (lastF.met.rets || []).find(o => o.id === i.id); if (o) return o.q; } return +i.cfm || 0; }, fanOf: f => { try { const q = fanNet(f, r); return q && !q.err ? [q.Q / CFM, q.P] : null; } catch (e) { return null; } },
    total: r.items.filter(i => i.t === 'sup').reduce((a, i) => a + (supCfm(i) || 0), 0), lines: ok && R3.lines && R3.lines.length ? {L: R3.lines, STR, val: col, off: r.zone && r.zone.on && Math.abs(lastF.W - r.W) > .01 ? [-r.zone.x0, -r.zone.z0] : [0, 0]} : null, shot: ok ? shotHi : null, iso: isoTgt(r),
    sendBuild: async S => { const sb = AF.sb; let who = null; try { who = AF.ME; } catch (e) {} if (!sb || !who) throw new Error('ต้องเข้าสู่ระบบก่อน'); const {data, error} = await sb.from('build_projects').insert({name: S.name, kind: S.kind, data: S, owner_name: who.name}).select('id').single(); if (error) throw new Error(/row-level|42501|permission/i.test(error.message + error.code) ? 'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้ Build ให้ผู้ดูแลเปิดสิทธิ์ก่อน' : error.message); return data.id; }}; };
$('rExp').addEventListener('click', () => AFX.open(expCtx)); $('rExp3').addEventListener('click', () => AFX.open(expCtx, 'd3'));
// แจ้งเมื่อมีเวอร์ชันใหม่บนเว็บ
const checkUpdate = async () => { try { const t = await (await fetch('index.html?t=' + Date.now(), {cache: 'no-store'})).text();
  if (!t.includes('room.js?v=' + VER) && !document.getElementById('updBar')) { const d = document.createElement('div'); d.id = 'updBar';
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:60;background:#0f172a;color:#fff;border-radius:10px;padding:12px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;font-size:15px';
    d.innerHTML = '<span>มีเวอร์ชันใหม่ของโปรแกรม</span><button style="background:#fff;color:#0f172a;border:0">โหลดใหม่</button>';
    d.querySelector('button').onclick = () => { const u = new URL(location.href); u.searchParams.set('r', Date.now()); location.replace(u.toString()); }; document.body.appendChild(d); } } catch (e) {} };
setTimeout(checkUpdate, 4000); setInterval(checkUpdate, 120000);
})();
