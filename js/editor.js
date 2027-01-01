// المحرّر: لوحة متصلة من الصفحات، القلم يكتب والإصبع يحرّك ويكبّر.
import * as S from './store.js';
import * as K from './ink.js';
import * as IO from './io.js';
import { pull } from './sync.js';
import * as A from './audio.js';
import { Tiles } from './tiles.js';
import * as Tr from './trans.js';
import * as St from './stickers.js';
import { fromInk } from './cards.js';
import { add as addTask } from './tasks.js';
import { $, el, btn, icon, on, clamp, uid, toast, pop, sit, menu, dialog, ask, sure, prefs, pref } from './util.js';

const GAP = 22;
let note = null, pages = [], view = { s: 1, x: 0, y: 0 }, vw = 1, vh = 1, topY = 0, dpr = 2, onClose;
let undo = [], redo = [], sel = null, cur = null, editing = null, hidden = null, laser = [], clip = null, session = 0;
const root = $('#editor'), stage = $('#stage'), scene = $('#scene'), live = $('#live'), lg = live.getContext('2d');

// ——— إعدادات الأدوات ———
const PALETTE = [K.INK, '#c0392b', '#2f7d5f', '#d79a3c', '#2f5fa8', '#c46a3a', '#7a4b8d', '#8a7d74'];
const HL = ['#ffe14d', '#7df0a8', '#ff9ecb', '#86d3ff', '#ffb26b', '#c9a7ff'];
const T = Object.assign({ tool: 'f', last: 'f', f: { c: K.INK, w: 2.4 }, b: { c: '#2b8cff', w: 2 }, r: { c: '#ff4f8b', w: 5 }, p: { c: '#8a8599', w: 2.2 }, h: { c: HL[0], w: 16, st: false }, e: { m: 'part', w: 14, hl: false }, sh: { k: 'rect', c: '#7a4dff', w: 2.4 }, t: { c: K.INK, fs: 18 }, m: { c: '#d79a3c' }, hold: true, finger: false, pen: 'f', place: 'left' }, prefs.tools);
const saveT = () => pref('tools', T);
const PENS = { f: 'قلم حبر', b: 'قلم جاف', r: 'فرشاة', p: 'رصاص', h: 'هايلايت' };
const isPen = t => t in PENS;
const conf = () => T[T.tool];

// ——— فتح وإغلاق ———
export async function open(it, close) {
  closeVid(); onClose = close; note = it; session++; undo = []; redo = []; sel = null; (T.tool === 'x' || T.tool === 'g') && (T.tool = 'f'); Tr.reset();
  root.hidden = false; $('#library').hidden = true; $('#title').textContent = it.name;   look(); it.o = Date.now(); S.saveItem(it, false);
  layout(true); drawTray(); strip(); measure(); goTo(it._lp || 0, true); btns();
}
export async function close() {
  if (!note) return;
  commitText(); closeVid(); Tr.reset(); A.closePlayer(); await A.stop(); const dead = deadMedia(); await flush(); if (dead.length) S.dropBlobs(dead).catch(console.warn); for (const p of pages) dropBg(p);
  const done = onClose; note = null; pages = []; tiles.free(); document.documentElement.dataset.theme = prefs.theme || 'light'; root.hidden = true; $('#library').hidden = false; done?.();
}
export const current = () => note;

function layout(fresh) {
  const old = new Map(fresh ? [] : pages.map(p => [p.m.i, p])); let y = 0;
  pages = note.pages.map(m => { const p = old.get(m.i) || { m, objs: null }; old.delete(m.i); p.m = m; p.x = -m.w / 2; p.y = y; y += m.h + GAP; return p; });
  for (const p of old.values()) dropBg(p);
  wide = Math.max(...pages.map(p => p.m.w));
}
let wide = 1, left = 0;
function measure() {
  const r = stage.getBoundingClientRect(); if (!r.width) return false;
  topY = r.top; vw = r.width; vh = r.height; dpr = Math.min(3, devicePixelRatio || 1);
  const d = tray.getBoundingClientRect(), side = d.height > d.width && d.width; ins = !side ? [0, 0, d.width ? r.bottom - d.top : 0] : d.left - r.left < r.right - d.right ? [d.right - r.left, 0, 0] : [0, r.right - d.left, 0];
  left = r.left; tiles.size(vw, vh, dpr);
  live.width = vw * dpr; live.height = vh * dpr;
  return true;
}
const maxW = () => wide;
let ins = [0, 0, 0];                             // المساحة التي يأخذها شريط الأدوات: يسار، يمين، تحت
const midX = () => (vw + ins[0] - ins[1]) / 2;
const fitS = () => Math.min((vw - ins[0] - ins[1] - (vw > 700 ? 40 : 12)) / maxW(), 2);
export function goTo(i, reset) {
  const p = pages[clamp(i, 0, pages.length - 1)]; if (!p) return; if (reset) view.s = fitS();
  view.x = midX(); view.y = topPad() - p.y * view.s; bound(); settle(0);
}
const topPad = () => 16, botPad = () => 96 + ins[2];
function bound() {
  const W = maxW() * view.s, last = pages[pages.length - 1], H = (last.y + last.m.h) * view.s;
  view.x = W <= vw - ins[0] - ins[1] - 8 ? midX() : clamp(view.x, vw - ins[1] - W / 2 - 24, W / 2 + ins[0] + 24);
  view.y = H + topPad() + botPad() < vh ? topPad() : clamp(view.y, vh - H - botPad(), topPad());
}
function zoomAt(k, px, py) { const s = clamp(view.s * k, .25, 9); const r = s / view.s; view.x = px - (px - view.x) * r; view.y = py - (py - view.y) * r; view.s = s; }

// ——— العرض ———
let raf = 0, settleT = 0;
const pageIx = y => { let a = 0, b = pages.length - 1; while (a < b) { const m = (a + b) >> 1; if (pages[m].y + pages[m].m.h + GAP > y) b = m; else a = m + 1; } return a; };   // أول صفحة تنتهي بعد هذا الموضع
function between(y0, y1) { const o = []; for (let i = pageIx(y0); i < pages.length && pages[i].y < y1; i++) if (pages[i].y + pages[i].m.h > y0) o.push(pages[i]); return o; }
const tiles = new Tiles(scene, (g, r) => { for (const p of between(r[1], r[3])) drawPage(g, p, [r[0] - p.x, r[1] - p.y, r[2] - p.x, r[3] - p.y]); }, () => { const l = pages[pages.length - 1]; return l ? [-wide / 2, 0, wide / 2, l.y + l.m.h] : [0, 0, 1, 1]; });
function moved() {
  bound(); if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(); });
  clearTimeout(settleT); settleT = setTimeout(calm, 120);
}
const calm = () => touches.size > 1 && g?.live ? (settleT = setTimeout(calm, 120)) : rest();      // الرسم الحاد بعد ما ترتفع الأصابع، حتى ما يقطع التقريب
function settle(ms) { clearTimeout(settleT); place(); if (ms) settleT = setTimeout(rest, ms); else rest(); }
function place() {
  if (!note) return; const r = vis(0, .7); for (const p of between(r[1], r[3])) need(p);
  tiles.move(view); if (sel || cur || laser.length || inked) overlay(); chrome(); bgQueue();
}
function rest() { if (!note) return; tiles.rest(view); bgQueue(); trim(); Tr.seen(); }
const vis = (mx, my) => { const s = view.s; return [(-mx * vw - view.x) / s, (-my * vh - view.y) / s, (vw * (1 + mx) - view.x) / s, (vh * (1 + my) - view.y) / s]; };
const inView = (p, r) => p.y < r[3] && p.y + p.m.h > r[1];
const pageR = p => [p.x, p.y, p.x + p.m.w, p.y + p.m.h], onPage = (p, b) => [b[0] + p.x - 2, b[1] + p.y - 2, b[2] + p.x + 2, b[3] + p.y + 2];
function render(p) { if (!note) return; tiles.dirty(p?.m ? pageR(p) : null); if (!p?.m) rest(); }
const worldT = (g, v = view) => g.setTransform(v.s * dpr, 0, 0, v.s * dpr, v.x * dpr, v.y * dpr);
let night = prefs.night || '';                    // لون كلام الصفحة في وضع الظلام، وفاضي يعني عادي
const isDark = p => night ? 2 : p.m.c === 'dark' && !p.m.b;
function drawPage(g, p, c) {
  const m = p.m; g.save(); g.translate(p.x, p.y);
  g.beginPath(); g.rect(Math.max(0, c[0]), Math.max(0, c[1]), Math.min(m.w, c[2]) - Math.max(0, c[0]), Math.min(m.h, c[3]) - Math.max(0, c[1])); g.clip();
  K.drawPaper(g, m, night);
  if (p.bg) g.drawImage(p.bg, 0, 0, m.w, m.h);
  if (p.rg && p.rgs > p.bs) g.drawImage(p.rg, ...p.rgr);
  const im = Tr.showing() && p.objs?.some(o => o.k === 'i'); if (!im) Tr.draw(g, p, c, night);
  const d = isDark(p);
  if (p.objs) for (const o of p.objs) if (!hidden?.has(o.i) && K.hitBB(K.bbox(o), c)) { const f = A.ghost(o); if (f) { g.save(); g.globalAlpha = .14; } K.drawObj(g, o, d, id => IO.image(id, () => later(p))); if (f) g.restore(); }
  if (im) Tr.draw(g, p, c, night);
  g.restore();
}
const lateP = new Set(); let laterT; const later = p => { lateP.add(p); laterT ||= setTimeout(() => { laterT = 0; for (const q of lateP) if (pages.includes(q)) render(q); lateP.clear(); }, 16); };
function redraw(p, bb) { if (bb) tiles.dirty(onPage(p, bb), true); else render(p); }      // يعيد رسم المستطيل المتغير فقط
async function need(p) {
  if (p.objs || p.loading) return; p.loading = true; const n = note, s = session;
  try { if (n._want?.[p.m.i]) await Promise.race([pull(n, p.m.i), new Promise(r => setTimeout(r, 5000))]).catch(() => {}); const o = await S.loadInk(p.m.i); if (s === session) { p.objs = o; if (o.length || Tr.showing()) later(p); } } finally { p.loading = false; }
}
function trim() {
  const r = vis(0, 5); if (pages.length > 30) for (const p of pages) if (p.objs && !inView(p, r) && !pend.has(p) && !inHist(p) && cur?.p !== p && sel?.p !== p && editing?.p !== p) p.objs = null;
  // صور الصفحات كبيرة، فنحتفظ بالأقرب فقط
  const c = (vh / 2 - view.y) / view.s, v = vis(0, .2), have = pages.filter(p => p.bg).sort((a, b) => Math.abs(a.y + a.m.h / 2 - c) - Math.abs(b.y + b.m.h / 2 - c)); let sum = 0;
  for (const p of have) { sum += p.bg.width * p.bg.height; if (sum > 26e6 && !inView(p, v)) dropBg(p); }
}
const inHist = p => undo.some(h => h.p === p || h.q === p) || redo.some(h => h.p === p || h.q === p);
function dropBg(p) { IO.free(p.bg); IO.free(p.rg); p.bg = p.rg = null; p.bs = 0; }

// خلفيات PDF تنرسم على خيط مستقل: الأقرب للنظر أولًا، ثم الصفحة اللي بعدها. ومعها قص حاد عند التكبير العالي.
let bgBusy = null;
const bgT = p => Math.min(view.s * dpr, Math.sqrt(5.5e6 / (p.m.w * p.m.h)));
function bgNext() {
  const r = vis(0, .15), mid = (r[1] + r[3]) / 2, far = vis(0, 1.1), miss = p => p.m.b && !p.miss && (!p.bg || p.bs < bgT(p) * .9), by = (a, b) => Math.abs(a.y + a.m.h / 2 - mid) - Math.abs(b.y + b.m.h / 2 - mid);
  return between(r[1], r[3]).filter(miss).sort(by)[0] || between(far[1], far[3]).filter(miss).sort(by)[0];
}
const inView2 = () => { const r = vis(0, 0); return between(r[1], r[3]).some(p => p.m.b && !p.bg); };
async function bgQueue() {
  if (tiles.busy && !inView2()) return;
  if (bgBusy) { const p = bgBusy.p; if (p && !inView(p, vis(0, 1.5))) IO.stopBg(bgBusy.key); return; }
  if (!bgNext() && !sharpNext()) return; const ses = session;
  try {
    for (;;) {
      if (ses !== session || !note) break; const p = bgNext();
      if (p) {
        const t = bgT(p), nt = night, me = bgBusy = { p, key: uid() }, c = await IO.renderBg(p.m, t, null, me.key, nt).catch(e => { if (e?.name === 'RenderingCancelledException') return 0; console.warn(e); return null; });
        if (ses !== session || nt !== night || !pages.includes(p)) { IO.free(c); continue; }
        if (c) { IO.free(p.bg); p.bg = c; p.bs = t; render(p); trim(); } else if (c === null) { p.miss = 1; setTimeout(() => (p.miss = 0), 20000); if (inView(p, vis(0, 0))) toast('تعذر عرض هذه الصفحة. لو الدفتر من جهاز ثاني، اتصل بالإنترنت لتنزيلها.'); }
        continue;
      }
      const q = sharpNext(); if (!q) break; const [z, rc, want] = q, key = uid(), nt = night; bgBusy = { p: z, key };
      const c = await IO.renderBg(z.m, want, rc, key, nt).catch(() => null); if (ses !== session || nt !== night || !pages.includes(z)) { IO.free(c); continue; }
      if (c) { IO.free(z.rg); z.rg = c; z.rgr = rc; z.rgs = want; tiles.dirty(onPage(z, [rc[0], rc[1], rc[0] + rc[2], rc[1] + rc[3]])); } else { z.rgr = rc; z.rgs = want; }
    }
  } finally { bgBusy = null; }
}
function sharpNext() {
  const want = view.s * dpr, v = vis(0, 0); if (Math.abs(view.s / (tiles.cur?.s || 1) - 1) > 1e-6) return null;
  for (const p of between(v[1], v[3])) {
    if (!p.m.b || !p.bg || want <= Math.sqrt(5.5e6 / (p.m.w * p.m.h)) * 1.15) continue; const m = p.m, cut = k => { const e = vis(k, k), a = Math.max(0, e[0] - p.x), b = Math.max(0, e[1] - p.y); return [a, b, Math.min(m.w, e[2] - p.x) - a, Math.min(m.h, e[3] - p.y) - b]; }, n = cut(0), h = p.rgr;
    if (n[2] < 2 || n[3] < 2 || (h && Math.abs(p.rgs / want - 1) < .02 && n[0] >= h[0] - 1 && n[1] >= h[1] - 1 && n[0] + n[2] <= h[0] + h[2] + 1 && n[1] + n[3] <= h[1] + h[3] + 1)) continue;
    return [p, cut(.2), want];
  }
  return null;
}

const last = {}, put = (q, t) => { if (last[q] !== t) $(q).textContent = last[q] = t; };
let mark = -1;
// عناصر الواجهة التي تتبع الصفحات
function chrome() {
  if (!note) return;
  const mid = (vh * .4 - view.y) / view.s; const i = pageIx(mid);
  if (note._lp !== i) { note._lp = i; clearTimeout(chrome.t); const n = note; chrome.t = setTimeout(() => S.saveItem(n, false), 1500); }
  put('#pageno', `${i + 1} من ${pages.length}`); if (mark !== i) { mark = i; markTh(); } put('#zoom', Math.round(view.s / fitS() * 100) + '%');
  const l = pages[pages.length - 1], b = $('#addpage'); b.style.transform = `translate(-50%,0) translate(${view.x}px,${(l.y + l.m.h) * view.s + view.y + 18}px)`;
  Tr.turned(); if (editing) placeText(); if (sel) placeBar(); if (vid) placeVid();
}

// ——— الطبقة الحيّة ———
let inked = false;
function overlay() {
  cur?.paint?.(); if (cur?.step && !sel && !laser.length && cur.step(!inked)) { inked = true; return; }
  if (inked) { lg.setTransform(1, 0, 0, 1, 0, 0); lg.clearRect(0, 0, live.width, live.height); } inked = !!(cur?.draw || sel || laser.length); if (!inked) return; worldT(lg);
  if (cur?.draw) { lg.save(); lg.translate(cur.p.x, cur.p.y); cur.draw(lg); lg.restore(); }
  if (sel) drawSel();
  if (laser.length) {
    const now = performance.now(); laser = laser.filter(q => now - q.t < 900);
    lg.lineCap = 'round'; for (let i = 1; i < laser.length; i++) { const a = laser[i - 1], b = laser[i]; if (b.up) continue; const k = 1 - (now - b.t) / 900; lg.strokeStyle = `rgba(255,40,90,${k})`; lg.lineWidth = (2 + 4 * k) / view.s; lg.beginPath(); lg.moveTo(a.x, a.y); lg.lineTo(b.x, b.y); lg.stroke(); }
    if (laser.length) requestAnimationFrame(overlay);
  }
}
let ovRaf = 0, ovT = 0; const ov = () => { if (!ovRaf) { ovT = performance.now(); ovRaf = requestAnimationFrame(() => { ovRaf = 0; overlay(); if (cur?.seenAt) { const w = penLog.wait; w.push(performance.now() - cur.seenAt); if (w.length > 300) w.shift(); cur.seenAt = null; } if (cur?.type === 'pen') penLog.frame = Math.max(penLog.frame, Math.round(performance.now() - ovT)); }); } };

// ——— الحفظ والتراجع ———
const pend = new Map();
function commit(p, after, bb, hist = true) {
  const before = p.objs; p.objs = after; if (hist) { undo.push({ p, a: before, b: after }); if (undo.length > 300) undo.shift(); redo = []; }
  queue(p); redraw(p, bb); btns();
}
function queue(p, ms = 900) { clearTimeout(pend.get(p)); const n = note; pend.set(p, setTimeout(() => cur ? queue(p, 400) : save(p, n), ms)); }
async function save(p, n) { clearTimeout(pend.get(p)); pend.delete(p); if (p.objs) try { await S.saveInk(n, p.m.i, p.objs); } catch (e) { console.warn(e); toast('تعذر الحفظ على الجهاز. افحص المساحة المتاحة.'); } }
export const flush = () => Promise.all([...pend.keys()].map(p => save(p, note)));
function step(from, to, key) {
  commitText(); const h = from.pop(); if (!h) return; to.push(h);
  if (!pages.includes(h.p)) { const q = pages.find(x => x.m.i === h.p.m.i); if (!q) return step(from, to, key); h.p = q; }
  h.p.objs = h[key]; if (h.q) { h.q.objs = h[key + '2']; queue(h.q); } clearSel(); queue(h.p); btns();
  if (!inView(h.p, vis(0, 0))) goTo(pages.indexOf(h.p)); else render();
}
const doUndo = () => step(undo, redo, 'a'), doRedo = () => step(redo, undo, 'b');
function btns() { $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length; }

// ——— المؤشرات: القلم يكتب، الإصبع يحرّك ———
const touches = new Map(); let pen = false, lastPen = 0, g = null, inert = 0, space = false, tapInfo = null, lastTap = 0, ate = 0;
const xy = e => [e.clientX - left, e.clientY - topY];
const world = (x, y) => [(x - view.x) / view.s, (y - view.y) / view.s];
const pageAt = (wx, wy) => pages.find(p => wy >= p.y - GAP / 2 && wy < p.y + p.m.h + GAP / 2 && wx > p.x - 30 && wx < p.x + p.m.w + 30);

// سجل بسيط لحالة القلم، يطلع في الإعدادات لو احتجنا نعرف وين الخلل
export const penLog = { strokes: 0, cancelled: 0, joined: 0, missed: 0, repeated: 0, gap: 0, frame: 0, moves: 0, points: 0, part: 0, wait: [] };
const KEEP = new Set(['f', 'b', 'r', 'p', 'h', 'e']);
// Safari يكرر نقاط القلم أحيانًا أو يرسلها متأخرة، فناخذ الجديد فقط
let still = 0;
function feed(e) {
  if (cur.ld) { cur.ld.add(e.timeStamp, ...xy(e)); clearTimeout(still); still = setTimeout(() => { if (cur?.ld) { cur.ld.stop(); ov(); } }, 50); }      // وقف القلم: يرجع الحبر لمكانه بالضبط
  const l = e.getCoalescedEvents?.() || [], c0 = cur, pg = penLog; if (e.pointerType === 'pen') { pg.moves++; pg.points += Math.max(1, l.length); if (e.clientX % 1 || e.clientY % 1) pg.part++; c0.seenAt ??= e.timeStamp; }
  const [ex, ey] = xy(e), seen = c0.seen ||= []; let took = false;
  if (e.pointerType === 'pen') { const d = e.timeStamp - (c0.at || e.timeStamp); if (d > penLog.gap && d < 500 && Math.hypot(ex - c0.px, ey - c0.py) > 25) penLog.gap = Math.round(d); c0.at = e.timeStamp; }
  const put = (a, b, c) => { c0.px = a; c0.py = b; seen.push(a, b); if (seen.length > 64) seen.splice(0, 2); took = true; cur.move(...local(a, b), c.pressure, c); };
  for (const c of l) {
    if (cur !== c0) return; const [a, b] = xy(c); let dup = c.timeStamp < c0.ts; for (let i = 0; i < seen.length && !dup; i += 2) dup = seen[i] === a && seen[i + 1] === b && c.timeStamp <= c0.ts;
    if (dup) { penLog.repeated++; continue; } c0.ts = c.timeStamp; if (a !== c0.px || b !== c0.py) put(a, b, c);
  }
  if (!took && cur === c0 && (ex !== c0.px || ey !== c0.py)) put(ex, ey, e);      // مهما صار، الخط يوصل لمكان القلم
}
// راحة اليد تنعرف من توقيتها مع القلم فقط. مقاس اللمسة ما ينفع: إصبع عادي على الأيباد يوصل 70 وأكثر
const held = new Map(); let penAt = 0, downs = 0;      // held: لمسات نزلت مع القلم أو بعده مباشرة
const REST = 120;
function adopt(e, x, y) {                               // إصبع نزل بعد القلم مباشرة وصار يتحرك: نمشي معه
  const h = held.get(e.pointerId); if (!h || pen || h.palm || e.timeStamp - lastPen < REST || Math.hypot(x - h.x, y - h.y) < 12 || (T.finger && !touches.size)) return;
  held.delete(e.pointerId); touches.set(e.pointerId, { x, y, x0: h.x, y0: h.y }); tapInfo = { t: h.t, n: touches.size, mv: true }; cancel(); gest(true);
}
function letGo() { if (cur) finish(true); pen = false; touches.clear(); held.clear(); g = null; tapInfo = null; }
// أحيانًا يضيع حدث الرفع، فيظن التطبيق إن القلم أو الإصبع باقي على الشاشة. نطابق مع اللمسات الحقيقية
function truth(e) {
  const l = [...e.touches || []];
  if (!l.length) { const n = downs; setTimeout(() => { if (n === downs && (!pen || performance.now() - penAt > 400) && (pen || touches.size || cur?.type === 'touch')) letGo(); }, 60); return; }
  if (e.type !== 'touchstart' || !l[0].touchType) return; const n = l.filter(t => t.touchType !== 'stylus').length;
  if (pen && n === l.length && e.timeStamp - penAt > 400) { if (cur?.type === 'pen') finish(true); pen = false; for (const h of held.values()) h.palm = false; }
  if (touches.size > n) { for (const k of touches.keys()) if (touches.size > n) touches.delete(k); if (touches.size === 1) tapInfo = { t: e.timeStamp, n: 1, mv: false }; if (!cur) gest(); }
}
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button,textarea,.selbar,.vid')) return;
  e.preventDefault(); downs++; cancelAnimationFrame(inert); inert = 0; const [x, y] = xy(e);
  ate = 0; if (editing) { const o = commitText(), p = o && pages.find(q => q.objs?.includes(o)); if (T.tool === 't') { if (p) select(p, [o]); ate = e.pointerId; if (e.pointerType !== 'touch') return; } }
  if (e.pointerType === 'touch') {
    if (pen || (prefs.pen && e.timeStamp - lastPen < REST)) { held.set(e.pointerId, { x, y, t: e.timeStamp, palm: pen }); return; }
    touches.set(e.pointerId, { x, y, x0: x, y0: y });
    if (touches.size === 1) tapInfo = { t: e.timeStamp, n: 1, mv: false }; else if (tapInfo) tapInfo.n = Math.max(tapInfo.n, touches.size);
    try { stage.setPointerCapture(e.pointerId); } catch {}
    if (touches.size === 2 && pinch()) return;
    if (touches.size === 1 && (T.finger || onSel(x, y))) { start(e, x, y); g = null; } else { cancel(); gest(); }
    return;
  }
  if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || space)) { g = { mouse: e.pointerId, x, y, vx: 0, vy: 0, live: true }; stage.setPointerCapture(e.pointerId); return; }
  if (e.pointerType === 'pen') { if (cur) { penLog.missed++; finish(true); } pen = true; penAt = e.timeStamp; touches.clear(); for (const h of held.values()) h.palm = true; g = null; if (!prefs.pen) { pref('pen', 1); } }
  try { stage.setPointerCapture(e.pointerId); } catch {}
  start(e, x, y);
});
stage.addEventListener('pointermove', e => {
  const [x, y] = xy(e); if (e.pointerType === 'pen') penAt = e.timeStamp;
  if (cur && e.pointerId === cur.id) {
    e.preventDefault(); cur.alt = e.shiftKey; feed(e); ov(); return;
  }
  // القلم على الشاشة وما وصلت بداية الضربة، فنبدأها من هنا بدل ما تضيع
  if (e.pointerType === 'pen' && !cur && (e.buttons & 1) && e.pressure > 0 && KEEP.has(T.tool) && !sel && !editing && e.timeStamp - lastPen > 40) { penLog.missed++; pen = true; touches.clear(); g = null; try { stage.setPointerCapture(e.pointerId); } catch {} start(e, x, y); return; }
  if (e.pointerType === 'touch') {
    const t = touches.get(e.pointerId); if (!t) return adopt(e, x, y); t.x = x; t.y = y;
    if (Math.hypot(x - t.x0, y - t.y0) > 9 && tapInfo) tapInfo.mv = true;
    if (cur?.pinch) { cur.pinch(); ov(); return; }
    if (g) pan(e.timeStamp); return;
  }
  if (g?.mouse === e.pointerId) { view.x += x - g.x; view.y += y - g.y; g.x = x; g.y = y; moved(); return; }
  if (!cur && (T.tool === 'e' || (e.pointerType === 'pen' && isPen(T.tool)))) { eraserDot = [x, y]; dot(); clearTimeout(near); if (T.tool !== 'e') near = setTimeout(() => { eraserDot = null; dot(); }, 900); }
});
let eraserDot = null, near = 0;
function dot() {                                       // الممحاة دائرة بحجمها، والقلم نقطة بلونه وسماكته تبان قبل ما يلمس الشاشة
  const d = $('#dot'), t = T.tool, show = eraserDot && (t === 'e' || isPen(t)); d.hidden = !show; if (!show) return; const r = Math.max(t === 'e' ? 0 : 3, T[t].w * view.s * (t === 'f' || t === 'b' ? .84 : 1)), p = t !== 'e' && pageAt(...world(...eraserDot));
  d.style.cssText = `width:${r}px;height:${r}px;transform:translate(${eraserDot[0] - r / 2}px,${eraserDot[1] - r / 2}px)` + (t === 'e' ? '' : `;border:0;opacity:${t === 'h' ? .4 : .55};background:${K.showColor(T[t].c, p && isDark(p))}`);
}
stage.addEventListener('pointerleave', () => { eraserDot = null; dot(); });
// انقطاع من النظام ما يرمي اللي انكتب: نحفظه مثل ما هو
function finish(ok) { const c = cur; cur = null; clearTimeout(c.hold); ok || c.keep ? c.end?.() : c.cancel?.(); overlay(); if (tiles.busy) { tiles.busy = false; tiles.wake(); bgQueue(); } }
function up(e, cancelled) {
  if (cur?.pinch && touches.has(e.pointerId)) { finish(true); touches.clear(); g = null; tapInfo = null; return; }
  const mine = cur && e.pointerId === cur.id;
  if (cur && e.pointerId === cur.id) { if (cancelled) penLog.cancelled++; finish(!cancelled); }
  if (e.pointerType === 'pen') { pen = false; lastPen = e.timeStamp; eraserDot = null; dot(); }
  if (g?.mouse === e.pointerId) g = null; held.delete(e.pointerId);
  if (touches.delete(e.pointerId)) {
    if (!touches.size) {
      const quick = tapInfo && !tapInfo.mv && !cancelled && e.timeStamp - tapInfo.t < 280;
      const tap2 = quick && !(prefs.pen && e.timeStamp - lastPen < 1200);
      if (mine || ate === e.pointerId) g?.live && fling(); else if (tap2 && tapInfo.n === 2) doUndo(); else if (tap2 && tapInfo.n === 3) doRedo();
      else if (quick && tapInfo.n === 1 && !T.finger) { const [x, y] = xy(e); const had = sel && !sel.soft; if (sel && !onSel(x, y)) clearSel(); if (tapObj(x, y, had) || had) { lastTap = 0; g = null; tapInfo = null; return; } if (e.timeStamp - lastTap < 320) dbl(x, y); lastTap = e.timeStamp; }
      else if (g?.live) fling(); g = null; tapInfo = null;
    } else gest(true);
  }
}
addEventListener('pointerup', e => up(e)); addEventListener('pointercancel', e => up(e, true));
for (const t of ['touchstart', 'touchend', 'touchcancel']) addEventListener(t, truth, { passive: true });
document.addEventListener('visibilitychange', () => document.hidden && letGo());
// Safari: يمنع القائمة والتحديد و«الكتابة اليدوية» من سرقة ضربات القلم
for (const t of ['touchstart', 'touchmove']) stage.addEventListener(t, e => { if (!e.target.closest('button,textarea,.selbar,.vid')) e.preventDefault(); }, { passive: false });
stage.addEventListener('touchmove', e => { if (cur?.fix && cur.type === 'pen') for (const t of e.changedTouches) if (t.touchType === 'stylus') cur.fix(...local(t.clientX - left, t.clientY - topY)); }, { passive: true });
for (const t of ['contextmenu', 'gesturestart', 'dblclick', 'selectstart']) stage.addEventListener(t, e => e.target.tagName !== 'TEXTAREA' && e.preventDefault());

// Safari يزيح المنطقة لوحده عند التركيز على زر أو مربع نص، فنرجعها فورًا
for (const e of [stage, root, $('#work'), document.body, document.documentElement]) (e === document.documentElement ? document : e).addEventListener('scroll', () => { if (!note || document.activeElement?.closest?.('dialog')) return; if (e.scrollTop) e.scrollTop = 0; if (e.scrollLeft) e.scrollLeft = 0; });

function gest(live) { const a = [...touches.values()]; if (!a.length) { g = null; return; } g = { ...mid(a), live: !!live, h: [] }; }
const mid = a => ({ x: a.reduce((s, t) => s + t.x, 0) / a.length, y: a.reduce((s, t) => s + t.y, 0) / a.length, d: a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0 });
function pan(t) {
  const a = [...touches.values()], m = mid(a);
  if (!g.live) { if (Math.hypot(m.x - g.x, m.y - g.y) < 7 && Math.abs(m.d - g.d) < 9) return; g = { ...m, live: true, h: [] }; return; }
  view.x += m.x - g.x; view.y += m.y - g.y; if (m.d && g.d) zoomAt(m.d / g.d, m.x, m.y);
  g.h.push([t, m.x, m.y]); if (g.h.length > 6) g.h.shift(); if (m.d) g.h = []; g.x = m.x; g.y = m.y; g.d = m.d; moved();
}
function fling() {
  const h = g.h; if (!h || h.length < 3) return; const a = h[0], b = h[h.length - 1], dt = b[0] - a[0]; if (dt < 5 || performance.now() - b[0] > 80) return;
  let vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt, t0 = performance.now();
  const go = t => { const d = Math.min(40, t - t0); t0 = t; const y = view.y; view.x += vx * d; view.y += vy * d; const f = Math.pow(.9975, d); vx *= f; vy *= f; moved(); inert = Math.hypot(vx, vy) > .03 && (y !== view.y || Math.abs(vx) > .1) ? requestAnimationFrame(go) : 0; };
  inert = requestAnimationFrame(go);
}
function dbl(x, y) { const f = fitS(); zoomAt(Math.abs(view.s / f - 1) < .05 ? 1.9 : f / view.s, x, y); bound(); settle(0); }
stage.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = xy(e), k = e.deltaMode ? 24 : 1; if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * k * .008), x, y); else { view.x -= e.deltaX * k; view.y -= e.deltaY * k; } moved(); }, { passive: false });
const local = (x, y) => { const [a, b] = world(x, y); return [a - cur.p.x, b - cur.p.y]; };

// ——— بداية كل أداة ———
function start(e, x, y) {
  if (eraserDot && T.tool !== 'e') { eraserDot = null; clearTimeout(near); dot(); }
  const [wx, wy] = world(x, y); let t = T.tool; if (e.buttons & 32) t = 'e';
  if (sel && onSel(x, y)) return grab(e, x, y);
  if (sel) { clearSel(); if (t === 't') return; }
  if (t === 'x') { laser.push({ x: wx, y: wy, t: performance.now(), up: true }); cur = { id: e.pointerId, p: { x: 0, y: 0 }, move(a, b) { laser.push({ x: a, y: b, t: performance.now() }); } }; return; }
  const p = pageAt(wx, wy); if (!p || !p.objs) return;
  const lx = wx - p.x, ly = wy - p.y, pr = e.pointerType === 'pen' ? e.pressure : .5, ctx = { id: e.pointerId, p, type: e.pointerType, ts: -1, keep: e.pointerType === 'pen' && t !== 'g' && t !== 't' };
  tiles.busy = true; if (e.pointerType === 'pen') penLog.strokes++;
  // لمسة على صوت أو مقطع تشغّله، ولو تحرك القلم نكمل كتابة عادية
  const md = t !== 'l' && t !== 'e' && t !== 'g' && mediaAt(p, lx, ly);
  if (md) { cur = { ...ctx, move(a, b, q, ev) { if (Math.hypot(a - lx, b - ly) < 6 / view.s) return; begin(t, ctx, lx, ly, pr); cur.move(a, b, q, ev); }, end: () => hit(md), keep: false }; return; }
  begin(t, ctx, lx, ly, pr); ov();
}
function begin(t, ctx, lx, ly, pr) {
  const p = ctx.p;
  if (isPen(t)) ink(ctx, t, lx, ly, pr); else if (t === 'e') erase(ctx, lx, ly); else if (t === 'sh') shape(ctx, lx, ly); else if (t === 'l') lasso(ctx, lx, ly); else if (t === 'm') tape(ctx, lx, ly); else if (t === 'g') area(ctx, lx, ly);
  else if (t === 't') { cur = { ...ctx, move() {}, end() { const o = [...p.objs].reverse().find(o => o.k === 't' && K.hits(o, lx, ly, 6)); text(p, o, lx, ly); } }; }
}
function cancel() { if (cur) { clearTimeout(cur.hold); cur.cancel?.(); cur = null; tiles.busy = false; overlay(); } }

let lastInk = null;
function ink(ctx, k, x, y, pr) {
  const { c, w, st } = T[k], p = ctx.p, sim = ctx.type !== 'pen' && k !== 'h' ? 1 : 0, dark = isDark(p); let pts = [x, y, pr || .1], snap = null, hx = x, hy = y, old = null;
  // انقطاع قصير جدًا في نفس المكان: نكمّل نفس الخط
  if (ctx.type === 'pen' && lastInk && lastInk.p === p && lastInk.k === k && p.objs.at(-1) === lastInk.o && performance.now() - lastInk.t < 60 && Math.hypot(lastInk.x - x, lastInk.y - y) * view.s < 8) { old = lastInk; pts = [...old.pts, x, y, pr || .1]; penLog.joined++; }
  live.classList.toggle('hl', k === 'h' && !dark);
  const C = new K.Calm(1 / view.s, 24); for (let i = 0; i < pts.length; i += 3) C.add(pts[i], pts[i + 1], pts[i + 2]);
  const bits = []; let from = 0, box = null;            // قطع الخط الثابتة، وآخر مستطيل انرسم
  const bbOf = q => { let a = 1e9, b = 1e9, d = -1e9, e = -1e9; for (let i = 0; i < q.length; i += 3) { a = Math.min(a, q[i]); b = Math.min(b, q[i + 1]); d = Math.max(d, q[i]); e = Math.max(e, q[i + 1]); } const m = w + 2 / view.s; return [a - m, b - m, d + m, e + m]; };
  const arm = () => { clearTimeout(cur.hold); if (T.hold) cur.hold = setTimeout(() => { if (!cur) return; const r = K.recognise(pts, 60 / view.s); if (r) { const b = K.joinBB(r.pts.flatMap((v, i) => i % 3 ? [] : [[v, r.pts[i + 1], v, r.pts[i + 1]]])); snap = { ...r, from: r.pts, cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, ex: hx, ey: hy }; navigator.vibrate?.(8); ov(); } }, 560); };
  // رأس الحبر المتوقع
  const lead = () => ctx.type !== 'pen' || snap || !cur?.ld ? [] : cur.ld.tip(30, 80).map(q => local(...q));
  cur = { ...ctx, ld: new K.Lead(),
    move(nx, ny, q) {
      if (snap) {                              // والقلم ثابت: الخط يلحق القلم، والشكل يكبر ويصغر معه
        if (snap.kind === 'line') { const [ax, ay] = snap.pts, L = Math.hypot(nx - ax, ny - ay); snap.pts = K.shapePts('line', ax, ay, Math.abs(nx - ax) < L * .03 ? ax : nx, Math.abs(ny - ay) < L * .03 ? ay : ny); }
        else { const s = clamp(Math.hypot(nx - snap.cx, ny - snap.cy) / (Math.hypot(snap.ex - snap.cx, snap.ey - snap.cy) || 1), .15, 8); snap.pts = snap.from.map((v, i) => i % 3 === 0 ? snap.cx + (v - snap.cx) * s : i % 3 === 1 ? snap.cy + (v - snap.cy) * s : v); }
        return;
      }
      const n = pts.length, d = Math.hypot(nx - pts[n - 3], ny - pts[n - 2]); if (d < .4 / view.s) return;
      if (k === 'h' && (st || cur.alt)) pts = [pts[0], pts[1], .5, nx, Math.abs(ny - pts[1]) < 14 ? pts[1] : ny, .5];
      else { pts.push(nx, ny, sim ? .5 : q || pts[n - 1]); C.add(nx, ny, pts.at(-1)); }      // ضغط صفر يعني القراءة ما وصلت
      if (Math.hypot(nx - hx, ny - hy) > 3.2 / view.s) { hx = nx; hy = ny; arm(); }
    },
    // أحداث اللمس تعطي مكان القلم بالكسور حتى لو حدث المؤشر مقرّب
    fix(nx, ny) { const n = pts.length; if (!snap && n > 3 && !(k === 'h' && (st || cur.alt)) && Math.hypot(nx - pts[n - 3], ny - pts[n - 2]) * view.s < 1.2) { pts[n - 3] = nx; pts[n - 2] = ny; C.fix(nx, ny); } },
    // القلم العادي: نمسح ونرسم آخر الخط فقط، والباقي يبقى على الشاشة
    step() {
      if (snap || (k !== 'f' && k !== 'b')) return false; const t = C.tail(lead()), H = C.head;
      while (H.length - from > 150) { const q = H.slice(Math.max(0, from - 24), from + 123); bits.push([K.inkPath(k, w, q, sim), bbOf(q)]); from += 120; }
      const q = H.slice(Math.max(0, from - 24)).concat(t), bb = bbOf(q), r = box ? K.joinBB([box, bb]) : bb, o = { k, c, w, live: 1 }; box = bb;
      lg.save(); worldT(lg); lg.translate(p.x, p.y); lg.beginPath(); lg.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); lg.clip(); lg.clearRect(r[0], r[1], r[2] - r[0], r[3] - r[1]);
      for (const [path, b] of bits) if (K.hitBB(b, r)) K.drawObj(lg, o, dark, null, path); K.drawObj(lg, o, dark, null, K.inkPath(k, w, q, sim)); lg.restore(); return true;
    },
    draw(g) {
      if (snap) { K.drawObj(g, { k: k === 'h' ? 'h' : 'l', c, w: k === 'h' ? w : w * .9, g: 1, live: 1 }, dark, null, (K.linePath(snap.pts, snap.z))); return; }
      K.drawObj(g, { k, c, w, live: 1 }, dark, null, K.inkPath(k, w, k === 'h' && pts.length === 6 ? pts : C.all(lead()), sim));
    },
    end() {
      const o = snap ? K.mkStroke(k === 'h' ? 'h' : 'l', c, k === 'h' ? w : w * .9, snap.pts, { ...(snap.z && { z: 1 }), ...(k === 'h' && { g: 1 }) }) : K.mkStroke(k, c, w, k === 'h' && pts.length === 6 ? pts : C.all(), sim ? { s: 1 } : {});
      if (old) { p.objs = p.objs.filter(q => q !== old.o); undo.pop(); redraw(p, K.bbox(old.o)); }
      add(p, o); lastInk = snap || k === 'h' ? null : { p, k, o, pts, x: pts.at(-3), y: pts.at(-2), t: performance.now() };
      if (snap && k !== 'h') { select(p, [o], true); }
    }, cancel() {} };
  arm();
}
// إضافة عنصر: نرسمه فوق الموجود مباشرة بدون إعادة رسم الصفحة
function add(p, o) {
  if (o.k !== 's') Object.assign(o, A.stamp());
  const a = [...p.objs, o]; undo.push({ p, a: p.objs, b: a }); redo = []; p.objs = a; queue(p); btns();
  tiles.stamp(onPage(p, K.bbox(o)), g => { g.translate(p.x, p.y); g.beginPath(); g.rect(0, 0, p.m.w, p.m.h); g.clip(); K.drawObj(g, o, isDark(p), id => IO.image(id, () => later(p))); });
}
function erase(ctx, x, y) {
  const p = ctx.p, before = p.objs, { m, w, hl } = T.e, r = w / 2; let lx = x, ly = y, hot = null; const paint = () => { if (hot) { const b = hot; hot = null; redraw(p, b); } };
  const at = (x, y) => {
    let bb = null; const out = [];
    for (const o of p.objs) {
      if (K.isBox(o) || (hl && o.k !== 'h') || !K.hits(o, x, y, r)) { out.push(o); continue; }
      if (m === 'part') { const q = K.split(o, x, y, r); if (q[0] === o) { out.push(o); continue; } out.push(...q); }
      bb = bb ? K.joinBB([bb, K.bbox(o)]) : K.bbox(o);
    }
    if (bb) { p.objs = out; hot = hot ? K.joinBB([hot, bb]) : bb; }
  };
  const mv = (nx, ny) => { const d = Math.hypot(nx - lx, ny - ly), n = Math.max(1, Math.ceil(d / r)); for (let i = 1; i <= n; i++) at(lx + (nx - lx) * i / n, ly + (ny - ly) * i / n); lx = nx; ly = ny; eraserDot = [(nx + p.x) * view.s + view.x, (ny + p.y) * view.s + view.y]; dot(); };
  cur = { ...ctx, move: mv, paint, end() { paint(); const a = p.objs; if (a !== before) { p.objs = before; commit(p, a, [0, 0, 0, 0]); } }, cancel() { p.objs = before; render(p); } };
  mv(x, y);
}
function shape(ctx, x, y) {
  const { k, c, w } = T.sh, p = ctx.p; let pts = null;
  cur = { ...ctx, move(nx, ny) {
    let dx = nx - x, dy = ny - y; if (cur.alt && K.closedShape(k)) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = m * Math.sign(dx); dy = m * Math.sign(dy); }
    if (!K.closedShape(k)) { const d = Math.hypot(dx, dy); if (Math.abs(dy) < d * .035) dy = 0; if (Math.abs(dx) < d * .035) dx = 0; }
    pts = Math.hypot(dx, dy) > 4 ? K.shapePts(k, x, y, x + dx, y + dy) : null; },
    draw(g) { if (pts) K.drawObj(g, { k: 'l', c, w }, isDark(p), null, (K.linePath(pts, K.closedShape(k)))); },
    end() { if (!pts) return; const o = K.mkStroke('l', c, w, pts, K.closedShape(k) ? { z: 1 } : {}); add(p, o); select(p, [o], true); } };
}

// شريط الإخفاء: اسحب لتغطي الجواب، والمسه ليظهر أو يختفي
const toggleTape = (p, o) => { const n = { ...o, o: o.o ? 0 : 1 }; commit(p, p.objs.map(x => x === o ? n : x), K.bbox(o), false); };
const tapeAt = (p, x, y) => [...(p.objs || [])].reverse().find(o => o.k === 'm' && K.hits(o, x, y, 2));
function tape(ctx, x, y) {
  const p = ctx.p, c = T.m.c, hit = tapeAt(p, x, y); let o = null;
  cur = { ...ctx, move(a, b) { if (!o && Math.hypot(a - x, b - y) < 5 / view.s) return; let h = b - y, y0 = y; if (Math.abs(h) < 16) { h = 24; y0 = y - 12; } o = { k: 'm', c, x: Math.min(x, a), y: Math.min(y0, y0 + h), w: Math.abs(a - x), h: Math.abs(h) }; },
    draw(g) { if (o) { g.globalAlpha = .75; K.drawObj(g, o, isDark(p)); } }, end() { if (o && o.w > 6) add(p, { ...o, i: uid() }); else if (hit) toggleTape(p, hit); } };
}
// أداة الترجمة: لمسة لكلمة، أو سحب مربع حول جزء
function area(ctx, x, y) {
  const p = ctx.p; let r = null;
  cur = { ...ctx, move(a, b) { if (r || Math.hypot(a - x, b - y) > 7 / view.s) r = [Math.min(x, a), Math.min(y, b), Math.max(x, a), Math.max(y, b)]; },
    draw(g) { if (!r) return; g.fillStyle = '#2f5d5022'; g.strokeStyle = '#2f5d50'; g.lineWidth = 2 / view.s; g.beginPath(); g.roundRect(r[0], r[1], r[2] - r[0], r[3] - r[1], 5); g.fill(); g.stroke(); },
    end() { r ? Tr.region(p, r) : Tr.tap(p, x, y); } };
}
function tapObj(x, y, had) {
  const [wx, wy] = world(x, y), p = pageAt(wx, wy); if (!p?.objs) return false; const lx = wx - p.x, ly = wy - p.y;
  if (T.tool === 'g') { Tr.tap(p, lx, ly); return true; }
  if (A.playing()) { const o = [...p.objs].reverse().find(o => o.r && K.hits(o, lx, ly, 10 / view.s)); if (o && A.tap(o)) return true; }
  const s = mediaAt(p, lx, ly), t = tapeAt(p, lx, ly); if (s && !(t && p.objs.indexOf(t) > p.objs.indexOf(s) && !t.o)) { hit(s); return true; }
  if (t) { toggleTape(p, t); return true; }
  const o = [...p.objs].reverse().find(o => (o.k === 'i' || o.k === 't') && K.hits(o, lx, ly, 6 / view.s));
  if (T.tool === 't' && (o ? o.k === 't' : !had)) { text(p, o, lx, ly); return true; }
  if (o) { select(p, [o]); return true; }
  if (T.tool === 'l') { const q = [...p.objs].reverse().find(q => K.hits(q, lx, ly, 10 / view.s)); if (q) { select(p, [q]); return true; } }
  return false;
}
function allTapes(open) { for (const p of pages) if (p.objs?.some(o => o.k === 'm')) { p.objs = p.objs.map(o => o.k === 'm' ? { ...o, o: open } : o); queue(p); } render(); }

// ——— الصوت والمقاطع على الصفحة ———
const mediaAt = (p, x, y) => [...(p.objs || [])].reverse().find(o => o.k === 's' && K.hits(o, x, y, 2));
let vid = null;
const hit = o => o.vid ? playVid(o) : (closeVid(), A.toggle(note, o));
function closeVid() { if (!vid) return; vid.v.pause(); vid.box.remove(); for (const u of [vid.url, vid.pic]) u && URL.revokeObjectURL(u); vid.v.removeAttribute('src'); vid = null; }
async function playVid(o) {
  const same = vid?.id === o.i; closeVid(); if (same) return; A.closePlayer();
  const v = el('video', { controls: true, playsInline: true, autoplay: true, preload: 'auto' }), go = el('button', { type: 'button', class: 'go', icon: 'play', 'aria-label': 'تشغيل المقطع', onclick: () => v.play().catch(() => {}) }), box = el('div', { class: 'vid wait' }, v, go, btn('x', 'إغلاق المقطع', closeVid)), me = vid = { id: o.i, v, box };
  v.setAttribute('playsinline', ''); go.hidden = true; const pic = o.pb && IO.image(o.pb); if (pic) box.style.background = '#000'; v.load(); stage.append(box); placeVid();      // داخل اللمسة نفسها، حتى يسمح Safari بالتشغيل
  const b = await S.getBlob(o.b).catch(e => { console.warn('vid', e); return null; }); if (vid !== me) return; if (!b) { closeVid(); return toast('هذا المقطع محفوظ على جهاز ثاني فقط.'); }
  const pb = o.pb && await S.getBlob(o.pb).catch(() => null); if (vid !== me) return; if (pb) v.poster = me.pic = URL.createObjectURL(new Blob([pb.data], { type: pb.type }));
  const src = t => { me.url && URL.revokeObjectURL(me.url); v.src = me.url = URL.createObjectURL(new Blob([b.data], { type: t })); }; let tries = 0;
  const start = () => v.play().catch(e => { if (vid === me && e?.name === 'NotAllowedError') { box.classList.remove('wait'); go.hidden = false; } });
  v.onerror = () => { if (vid !== me || !v.src) return; if (!tries++ && b.type !== 'video/mp4') { src('video/mp4'); return start(); } closeVid(); toast('الآيباد ما قدر يشغّل هذا المقطع. افتحه في تطبيق الصور، واحفظه من جديد ثم جرّب.'); };
  v.onplaying = () => { box.classList.remove('wait'); go.hidden = true; if (!o.pb && !me.done) { me.done = 1; setTimeout(() => lateShot(v, o, me), 500); } }; v.onloadeddata = () => box.classList.remove('wait');
  src(b.type); start();
}
// مقطع انحفظ بدون صورة: ناخذها أول ما يشتغل
async function lateShot(v, o, me) {
  if (vid !== me || !v.videoWidth) return; const k = Math.min(1, 1000 / Math.max(v.videoWidth, v.videoHeight)), c = el('canvas', { width: v.videoWidth * k, height: v.videoHeight * k }); let pic = null;
  try { if (IO.grab(v, c.getContext('2d'), c)) pic = await new Promise(r => c.toBlob(r, 'image/jpeg', .82)); } catch (e) { console.warn(e); } if (!pic) return;
  const pb = await S.putBlob(pic, 'صورة المقطع'), p = pages.find(p => p.objs?.some(x => x.i === o.i)); if (!p) return; await IO.imageReady(pb);
  commit(p, p.objs.map(x => x.i === o.i ? { ...x, pb, h: x.w * v.videoHeight / v.videoWidth, d: x.d || Math.round(v.duration * 1000) || 0 } : x), null, false);
}
function placeVid() {
  for (const p of pages) { const o = p.objs?.find(o => o.i === vid.id); if (!o) continue; const s = view.s, w = Math.max(o.w * s, 260), h = w * o.h / o.w; vid.box.style.cssText = `left:${(o.x + p.x + o.w / 2) * s + view.x - w / 2}px;top:${(o.y + p.y + o.h / 2) * s + view.y - h / 2}px;width:${w}px;height:${h}px`; return; }
  if (pages.every(p => p.objs)) closeVid();
}
async function putMedia(r, sel1 = true) {
  const [p, x, y] = await here(), o = IO.mediaObj(r, p.m, x, y), { w, h } = o; let top = o.y; const left = o.x;
  for (let n = 0; n < 40; n++) { const z = p.objs.find(o => K.isBox(o) && K.hitBB(K.bbox(o), [left, top, left + w, top + h])); if (!z) break; const t = K.bbox(z)[3] + 12; if (t + h > p.m.h) break; top = t; }
  o.y = top;
  if (r.pb) await IO.imageReady(r.pb); add(p, o);
  const sy = (o.y + p.y) * view.s + view.y; if (sy < 0 || sy + h * view.s > vh) { view.y += vh / 2 - sy - h * view.s / 2; bound(); settle(0); }
  if (sel1) { setTool('l'); select(p, [o]); }
}
async function insertMedia(files) {
  const { busy } = await import('./util.js');
  for (const f of files) {
    busy(f.size > 3e7 ? 'أضيف المقطع، والكبير ياخذ شوي…' : 'أضيف ' + f.name);
    try { const r = await IO.addMedia(f); busy(); await putMedia(r); toast(r.vid ? 'انضاف المقطع. اضغطه ويشتغل.' : 'انضاف الصوت. اضغطه ويشتغل.'); }
    catch (e) { console.warn(e); busy(); toast(IO.mediaErr(e)); }
  }
}
const AUD = 'audio/*,.mp3,.m4a,.aac,.wav,.caf,.ogg,.flac';
async function renameMedia(p, o) { const n = await ask('اسم الصوت', o.n || ''); if (n) { const q = { ...o, n }; commit(p, p.objs.map(x => x.i === o.i ? q : x)); select(p, [q]); } }
// عند إغلاق الدفتر: نحذف ملفات الصوت والمقاطع اللي مسحها المستخدم، لأنها كبيرة
function deadMedia() {
  const all = new Map(), keep = new Set((clip?.list || []).flatMap(o => [o.b, o.pb]));
  for (const h of [...undo, ...redo]) for (const l of [h.a, h.b, h.a2, h.b2]) for (const o of l || []) if (o.k === 's') all.set(o.i, o);
  for (const p of pages) for (const o of p.objs || []) all.delete(o.i);
  return [...all.values()].flatMap(o => [o.b, o.pb]).filter(b => b && !keep.has(b));
}

// ——— التحديد ———
function lasso(ctx, x, y) {
  const p = ctx.p, poly = [[x, y]];
  cur = { ...ctx, move(a, b) { poly.push([a, b]); },
    draw(g) { g.beginPath(); poly.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.setLineDash([6 / view.s, 5 / view.s]); g.lineWidth = 2 / view.s; g.strokeStyle = '#9c3d2e'; g.fillStyle = '#9c3d2e1f'; g.fill(); g.stroke(); },
    end() {
      const b = K.joinBB(poly.map(q => [...q, ...q])); let list;
      if (Math.max(b[2] - b[0], b[3] - b[1]) < 8 / view.s) { const o = [...p.objs].reverse().find(o => K.hits(o, x, y, 8 / view.s)); list = o ? [o] : []; if (!o && clip) return pasteMenu(p, x, y); }
      else list = p.objs.filter(o => K.lassoed(o, poly));
      if (list.length) select(p, list);
    } };
}
function select(p, list, soft) { const one = list.length === 1 && list[0].k === 'l' ? list[0] : null; clearTimeout(softT); if (soft) softT = setTimeout(() => sel?.soft && !cur && clearSel(), 7000);
  sel = { soft, one, line: one && !one.z && K.points(one).length === 6, p, ids: new Set(list.map(o => o.i)), list, bb: K.joinBB(list.map(K.bbox)), s: 1, dx: 0, dy: 0 }; if (soft) $('.selbar')?.remove(); else placeBar(true); overlay(); const z = sel; if (list.some(o => o.k === 'i')) setTimeout(() => sel === z && picOf(z), 60); }
let softT = 0;
function clearSel() { if (!sel) return; const sel0 = sel; sel = null; const { p, bb } = sel0; $('.selbar')?.remove(); if (hidden) { hidden = null; redraw(p, bb); } overlay(); }
const selBox = () => { const { bb, p, s, dx, dy } = sel, x = bb[0] + dx, y = bb[1] + dy; return [(x + p.x) * view.s + view.x, (y + p.y) * view.s + view.y, (bb[2] - bb[0]) * s * view.s, (bb[3] - bb[1]) * s * view.s]; };
// مقابض الخط والشكل: طرفا الخط، ومنتصف اليمين والأسفل والزاوية للشكل
function grips() {
  if (!sel || sel.drag) return []; const [x, y, w, h] = selBox(); if (sel.list.length === 1 && sel.list[0].k === 't') return [['r', x + w + 5, y + h / 2], ['l', x - 5, y + h / 2]]; if (!sel.one) return []; const P = K.points(sel.one), S = (a, b) => [(a + sel.p.x) * view.s + view.x, (b + sel.p.y) * view.s + view.y];
  return sel.line ? [['a', ...S(P[0], P[1])], ['b', ...S(P[3], P[4])]] : [['x', x + w + 5, y + h / 2], ['y', x + w / 2, y + h + 5]];
}
const gripAt = (x, y) => corner(x, y) < 0 ? grips().find(([, a, b]) => Math.hypot(a - x, b - y) < 24)?.[0] : null;
// زوايا التكبير: 0 فوق يسار، 1 فوق يمين، 2 تحت يمين، 3 تحت يسار. داخل العنصر الصغير تضيق حتى يبقى مكان للسحب
const corners = () => { const [x, y, w, h] = selBox(); return [[x - 5, y - 5], [x + w + 5, y - 5], [x + w + 5, y + h + 5], [x - 5, y + h + 5]]; };
function corner(x, y) { if (!sel || sel.line) return -1; const [a, b, w, h] = selBox(), inn = x > a && x < a + w && y > b && y < b + h, R = inn ? Math.min(26, Math.min(w, h) / 3) : 28; let m = -1, d0 = R; corners().forEach(([c, d], i) => { const d1 = Math.hypot(c - x, d - y); if (d1 < d0) { m = i; d0 = d1; } }); return m; }
function onSel(x, y) { if (!sel) return false; if (corner(x, y) >= 0 || gripAt(x, y)) return true;
  if (sel.soft || sel.line) { const [a, b] = world(x, y); return K.hits(sel.one, a - sel.p.x, b - sel.p.y, 13 / view.s); }
  const [a, b, w, h] = selBox(); return x > a - 14 && x < a + w + 24 && y > b - 14 && y < b + h + 24; }
// صورة وحدة للتحديد بدقة الشاشة، فالسحب يحركها بدون إعادة رسم
function picOf(z) {
  if (z.pic) return z.pic; const { bb, list, p } = z, w = bb[2] - bb[0], h = bb[3] - bb[1], k = Math.min(view.s * dpr * 1.3, 2600 / Math.max(w, h)), c = el('canvas', { width: Math.max(1, Math.ceil(w * k)), height: Math.max(1, Math.ceil(h * k)) }), g = c.getContext('2d');
  g.scale(c.width / w, c.height / h); g.translate(-bb[0], -bb[1]); for (const o of list) K.drawObj(g, o, isDark(p), IO.image); return z.pic = c;
}
function lift(z) { z.drag = true; picOf(z); hidden = z.ids; $('.selbar')?.remove(); z.list.length > 30 ? tiles.dirty(onPage(z.p, z.bb)) : redraw(z.p, z.bb); }      // التحديد الكبير على دفعات حتى ما يتجمد
function putBack(z) { const was = z.drag; z.drag = false; z.s = 1; z.dx = z.dy = 0; hidden = null; if (was) redraw(z.p, z.bb); placeBar(true); }
// إصبعين على العنصر المحدد: تكبير وتصغير وتحريك
function pinch() {
  if (!sel || sel.soft || sel.line || editing) return false; const a = [...touches.values()], m = mid(a), [bx, by, bw, bh] = selBox(); if (m.x < bx - 20 || m.x > bx + bw + 20 || m.y < by - 20 || m.y > by + bh + 20) return false;
  cancel(); const z = sel, [x0, y0] = selBox(); g = null; tapInfo = null; tiles.busy = true;
  cur = { id: -1, type: 'touch', p: z.p, keep: true, move() {}, pinch() {
    const n = mid([...touches.values()]); if (!z.drag) { if (Math.abs(n.d - m.d) < 4 && Math.hypot(n.x - m.x, n.y - m.y) < 4) return; lift(z); }
    const k = clamp(n.d / (m.d || 1), .08, 12); z.s = k; z.dx = (n.x - (m.x - x0) * k - view.x) / view.s - z.p.x - z.bb[0]; z.dy = (n.y - (m.y - y0) * k - view.y) / view.s - z.p.y - z.bb[1];
  }, end() { if (z.drag) drop(z); else placeBar(true); }, cancel() { putBack(z); } }; return true;
}
// عرض مربع النص من اليمين أو اليسار، والكلام يترتب معه
function widen(e, k) {
  const S0 = sel, o = S0.list[0], p = S0.p; let now = null; $('.selbar')?.remove(); hidden = S0.ids; redraw(p, S0.bb);
  cur = { id: e.pointerId, p, keep: true, type: e.pointerType, move(a) { const w = clamp(k === 'r' ? a - o.x : o.x + o.w - a, o.fs * 1.6, p.m.w); now = { ...o, w, x: k === 'r' ? o.x : o.x + o.w - w, au: 0 }; sel = { ...S0, list: [now], bb: K.bbox(now), pic: null }; },
    draw(g) { K.drawObj(g, now || o, isDark(p)); }, end() { hidden = null; if (now) { commit(p, p.objs.map(q => q.i === o.i ? now : q), K.joinBB([S0.bb, K.bbox(now)])); select(p, [now]); } else { redraw(p, S0.bb); select(p, [o]); } }, cancel() { hidden = null; redraw(p, S0.bb); select(p, [o]); } };
}
function drawSel() {
  const { p, bb, s, dx, dy, drag } = sel;
  if (drag) { lg.save(); lg.translate(p.x + bb[0] + dx, p.y + bb[1] + dy); lg.scale(s, s);
    const w = bb[2] - bb[0], h = bb[3] - bb[1]; lg.drawImage(picOf(sel), 0, 0, w, h); lg.restore(); }
  const [x, y, w, h] = selBox(), ball = (a, b, r) => { lg.fillStyle = '#9c3d2e'; lg.beginPath(); lg.arc(a, b, r, 0, 7); lg.fill(); lg.strokeStyle = '#fff'; lg.lineWidth = 2.5; lg.stroke(); }; lg.save(); lg.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!sel.line) { lg.strokeStyle = '#9c3d2e'; lg.lineWidth = 1.6; lg.setLineDash([6, 5]); lg.strokeRect(x - 5, y - 5, w + 10, h + 10); lg.setLineDash([]); for (const [a, b] of corners()) ball(a, b, 8); }
  for (const [, a, b] of grips()) ball(a, b, sel.line ? 9 : 7); lg.restore();
}
// سحب مقبض: طرف الخط، أو توسيع الشكل من جهة واحدة
function stretch(e, k) {
  const S0 = sel, o = S0.one, p = S0.p, P = K.points(o), [x0, y0, x1, y1] = K.ptsBB(o); let now = null; $('.selbar')?.remove(); hidden = S0.ids; redraw(p, S0.bb); S0.drag = false; S0.stretch = true;
  cur = { id: e.pointerId, p, keep: true, type: e.pointerType, move(a, b) {
    let q = [...P]; if (k === 'a' || k === 'b') { const i = k === 'a' ? 0 : 3, j = 3 - i, L = Math.hypot(a - P[j], b - P[j + 1]); q[i] = Math.abs(a - P[j]) < L * .03 ? P[j] : a; q[i + 1] = Math.abs(b - P[j + 1]) < L * .03 ? P[j + 1] : b; }
    else { const c = k === 'x' ? 0 : 1, lo = c ? y0 : x0, s = Math.max(.05, ((c ? b : a) - lo) / ((c ? y1 : x1) - lo || 1)); q = P.map((v, i) => i % 3 === c ? lo + (v - lo) * s : v); }
    now = { ...K.mkStroke('l', o.c, o.w, q, { ...(o.z && { z: 1 }) }), i: o.i, ...(o.r && { r: o.r, a: o.a }) }; sel = { ...S0, one: now, list: [now], bb: K.bbox(now), stretch: true };
  }, draw(g) { K.drawObj(g, now || o, isDark(p)); }, end() { hidden = null; if (now) { commit(p, p.objs.map(q => q.i === o.i ? now : q), K.joinBB([S0.bb, K.bbox(now)])); select(p, [now], S0.soft); } else { redraw(p, S0.bb); select(p, [o]); } }, cancel() { hidden = null; redraw(p, S0.bb); select(p, [o], S0.soft); } };
}
function grab(e, x, y) {
  clearTimeout(softT); const gr = gripAt(x, y); if (gr) return sel.list[0].k === 't' ? widen(e, gr) : stretch(e, gr);
  const z = sel, c = corner(x, y), [x0, y0, x1, y1] = z.bb, w = x1 - x0, h = y1 - y0, L = c === 0 || c === 3, U = c === 0 || c === 1, ax = L ? x1 : x0, ay = U ? y1 : y0; let sx, sy;
  const far = (a, b) => Math.max(1e-3, (Math.abs(a - ax) * (L === a < ax ? 1 : -1) * w + Math.abs(b - ay) * (U === b < ay ? 1 : -1) * h) / (w * w + h * h || 1)), [wx, wy] = world(x, y), f0 = far(wx - z.p.x, wy - z.p.y);
  cur = { id: e.pointerId, p: z.p, keep: true, type: e.pointerType, move(a, b) {
    if (sx == null) { sx = wx - z.p.x; sy = wy - z.p.y; } if (!z.drag) { if (Math.hypot(a - sx, b - sy) < (e.pointerType === 'touch' ? 5 : 2) / view.s) return; lift(z); }
    if (c >= 0) { z.s = clamp(far(a, b) / f0, .08, 12); z.dx = L ? w * (1 - z.s) : 0; z.dy = U ? h * (1 - z.s) : 0; } else { z.dx = a - sx; z.dy = b - sy; }
  }, end() {
    if (z.drag) return drop(z); z.soft = false; const o = z.list.length === 1 && c < 0 ? z.list[0] : null;
    if (o?.k === 't') { clearSel(); return text(z.p, o); } placeBar(true); if (o?.k === 's') hit(o);
  }, cancel() { putBack(z); } };
}
function drop(z) {
  const { p, bb, s, dx, dy, ids } = z, cx = (bb[0] + bb[2]) / 2 + dx, cy = (bb[1] + bb[3]) / 2 + dy, q = pageAt(cx + p.x, cy + p.y);
  hidden = null; const moved = z.list.map(o => K.transform(o, s, bb[0], bb[1], dx, dy)), rest = p.objs.filter(o => !ids.has(o.i));
  if (q && q !== p && q.objs) {
    const there = moved.map(o => K.transform(o, 1, 0, 0, p.x - q.x, p.y - q.y)), a = p.objs, a2 = q.objs, b2 = [...q.objs, ...there];
    p.objs = rest; q.objs = b2; undo.push({ p, a, b: rest, q, a2, b2 }); redo = []; queue(p); queue(q); btns(); redraw(p, bb); redraw(q, K.joinBB(there.map(K.bbox))); select(q, there);
  } else { const m = new Map(moved.map(o => [o.i, o])); commit(p, p.objs.map(o => m.get(o.i) || o), K.joinBB([bb, ...moved.map(K.bbox)])); select(p, moved, z.soft); }
}
const named = (b, t) => { b.classList.add('named'); b.append(el('span', {}, t)); return b; };
function placeBar(fresh) {
  let b = $('.selbar');
  if (fresh || !b) {
    b?.remove(); if (sel.drag) return; const { p, ids } = sel;
    const dup = () => { const n = sel.list.map(o => K.transform(o, 1, 0, 0, 18, 18, false)); commit(p, [...p.objs, ...n]); select(p, n); };
    const copy = () => { clip = { list: sel.list, bb: sel.bb }; };
    const rm = () => { const l = p.objs.filter(o => !ids.has(o.i)), bb = sel.bb; clearSel(); commit(p, l, bb); };
    const color = c => { const n = p.objs.map(o => ids.has(o.i) && o.c ? { ...o, c, i: o.i } : o); commit(p, n); select(p, n.filter(o => ids.has(o.i))); };
    const only = sel.list.length === 1 ? sel.list[0] : null;
    b = el('div', { class: 'selbar' }, only?.k === 's' && named(btn('play', 'تشغيل', () => { clearSel(); hit(only); }), 'تشغيل'), only?.k === 's' && !only.vid && btn('edit', 'تسمية', () => renameMedia(p, only)), only?.k === 't' && btn('edit', 'تعديل', () => { clearSel(); text(p, only); }), only && (only.k === 'i' || (only.k === 't' && /[A-Za-z]{2}/.test(only.v))) && named(btn('translate', 'ترجمة', () => { const bb = sel.bb; clearSel(); Tr.region(p, bb); }), 'ترجم'), !only?.vid && btn('palette', 'اللون', e => pop(e.currentTarget, el('div', { class: 'sw' }, PALETTE.map(c => el('button', { class: 'dotc', style: `--c:${c}`, 'aria-label': c, onclick: () => color(c) }))))),
      btn('copy', 'نسخ', () => { copy(); toast('انتسخ. المس أي مكان فاضي بأداة التحديد للصقه.'); clearSel(); }), btn('plus', 'تكرار', dup), named(btn('cards', 'بطاقة مراجعة', () => { const { list, bb } = sel; clearSel(); fromInk(snap(list, bb), { n: note.id, p: p.m.i, b: bb.map(Math.round) }); }), 'بطاقة'), named(btn('sticker', 'حفظ كعنصر', () => saveEl()), 'عنصر'), btn('cut', 'قص', () => { copy(); rm(); }), btn('trash', 'حذف', rm));
    stage.append(b);
  }
  const [x, y, w, h] = selBox(), bw = b.offsetWidth; b.style.transform = `translate(${clamp(x + w / 2 - bw / 2, 8, Math.max(8, vw - bw - 8))}px,${y > 70 ? y - 64 : Math.min(vh - 60, y + h + 22)}px)`;
}
function snap(list, bb) {
  const w = bb[2] - bb[0] + 16, h = bb[3] - bb[1] + 16, k = Math.min(3, 1400 / Math.max(w, h)), c = el('canvas', { width: w * k, height: h * k }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(k, k); g.translate(8 - bb[0], 8 - bb[1]); for (const o of list) K.drawObj(g, o, false, IO.image); return c;
}
async function saveEl() {
  const { list, bb } = sel, objs = list.map(({ r, a, ...o }) => o); if (JSON.stringify(objs).length > 180000) return toast('التحديد كبير. احفظ جزءًا أصغر منه.');
  await S.saveItem(S.newItem('el', 'عنصر', null, { objs, bb })); clearSel(); toast('انحفظ في عناصرك. تلقاه في زر الملصقات.');
}
async function here() { const p = pages[note._lp || 0]; if (!p.objs) await need(p); const c = world(midX(), vh / 2); return [p, clamp(c[0] - p.x, 0, p.m.w), clamp(c[1] - p.y, 0, p.m.h)]; }
function pasteMenu(p, x, y) { const r = stage.getBoundingClientRect(); menu({ left: (x + p.x) * view.s + view.x + r.left, top: (y + p.y) * view.s + view.y + r.top, bottom: (y + p.y) * view.s + view.y + r.top, width: 0 }, [{ icon: 'paste', label: 'لصق هنا', run: () => paste(p, x, y) }]); }
function paste(p, x, y) { if (!clip) return; const { bb } = clip, n = clip.list.map(o => K.transform(o, 1, 0, 0, x - (bb[0] + bb[2]) / 2, y - (bb[1] + bb[3]) / 2, false)); commit(p, [...p.objs, ...n]); setTool('l'); select(p, n); }

// ——— النص ———
function text(p, o, x, y) {
  const w = Math.min(300, p.m.w - 40), t = o ? { ...o } : { i: uid(), k: 't', x, y: y - T.t.fs * .8, w, fs: T.t.fs, c: T.t.c, v: '', au: 1 }, at = o ? K.isRtl(o.v) ? o.x + o.w : o.x : clamp(x, 12, p.m.w - 12);
  const ta = el('textarea', { id: 'textbox', dir: 'auto', value: t.v, spellcheck: false, placeholder: 'اكتب هنا' }); ta.setAttribute('aria-label', 'مربع نص');
  editing = { p, t, ta, at, o, isNew: !o }; if (o) { hidden = new Set([o.i]); redraw(p, K.bbox(o)); }
  stage.append(ta); ta.addEventListener('input', placeText); placeText(); ta.focus({ preventScroll: true }); setTimeout(() => ta.focus({ preventScroll: true }), 30);
  ta.addEventListener('blur', () => setTimeout(() => editing?.ta === ta && commitText(), 150));
}
function placeText() {
  const { p, t, ta, at } = editing, s = view.s, v = ta.value;
  if (t.au) {                                           // المربع على قد الكلام: العربي يمتد يسار مكان اللمسة، والإنجليزي يمين
    const rtl = !v || K.isRtl(v), room = rtl ? at - 12 : p.m.w - 12 - at, most = Math.max(room, Math.min(160, p.m.w - 24)); t.w = Math.min(most, Math.max(v ? t.fs * 1.5 : t.fs * 4.5, K.textWidth(v, t.fs) + t.fs * .6)); t.x = clamp(rtl ? at - t.w : at, 12, p.m.w - 12 - t.w);
  }
  ta.style.cssText = `left:${(t.x + p.x) * s + view.x}px;top:${(t.y + p.y) * s + view.y}px;width:${t.w * s}px;font-size:${t.fs * s}px;color:${K.showColor(t.c, isDark(p))};height:0`;
  ta.style.height = Math.max(ta.scrollHeight, t.fs * s * 1.5) + 'px';
}
function commitText() {
  if (!editing) return null; const { p, t, ta, o, isNew } = editing; editing = null; const v = ta.value.replace(/\s+$/, ''); ta.remove(); hidden = null; scrollTo(0, 0);
  const bb = isNew ? null : K.bbox(o); if (!v) { if (!isNew) commit(p, p.objs.filter(q => q.i !== o.i), bb); return null; }
  const n = { ...t, v }; if (isNew) { add(p, n); return n; } if (v === o.v) { redraw(p, bb); return p.objs.find(q => q.i === o.i); } commit(p, p.objs.map(q => q.i === o.i ? n : q), K.joinBB([bb, K.bbox(n)])); return n;
}
async function insertBlob(id, w, h) { const [p, x, y] = await here(), o = { i: uid(), k: 'i', b: id, w, h, x: clamp(x - w / 2, 0, p.m.w - w), y: clamp(y - h / 2, 0, p.m.h - h) }; await IO.imageReady(id); add(p, o); setTool('l'); select(p, [o]); }
async function insertObjs(list, bb) { const [p, x, y] = await here(), n = list.map(o => K.transform(o, 1, 0, 0, x - (bb[0] + bb[2]) / 2, y - (bb[1] + bb[3]) / 2, false)); commit(p, [...p.objs, ...n]); setTool('l'); select(p, n); }
async function insertImages(files) {
  for (const f of files.filter(IO.isImg)) {
    try {
      const r = await IO.addImage(f), i = note._lp || 0, p = pages[i]; if (!p.objs) await need(p);
      const k = Math.min(1, p.m.w * .6 / r.w, p.m.h * .6 / r.h), w = r.w * k, h = r.h * k, c = world(midX(), vh / 2), o = { i: uid(), k: 'i', b: r.id, w, h, x: clamp(c[0] - p.x - w / 2, 0, p.m.w - w), y: clamp(c[1] - p.y - h / 2, 0, Math.max(0, p.m.h - h)) };
      await IO.imageReady(r.id); add(p, o); setTool('l'); select(p, [o]);
    } catch (e) { console.warn(e); toast('تعذر فتح هذه الصورة.'); }
  }
}
addEventListener('paste', e => { if (!note || editing || document.querySelector('dialog')) return; const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); insertImages(f); insertMedia(f.filter(IO.isMedia)); } else if (clip) { const p = pages[note._lp || 0], c = world(midX(), vh / 2); paste(p, c[0] - p.x, c[1] - p.y); } });

// ——— الصفحات ———
async function changed() { note.pages = pages.map(p => p.m); layout(); await S.saveItem(note); layout(); bound(); render(); if (!$('#panel').hidden) thumbs(); }
function insertPage(at, m) { clearSel(); const src = pages[clamp(at - 1, 0, pages.length - 1)]?.m || {}; const b = src.b ? { w: src.w, h: src.h, t: 'blank', c: 'white' } : src; const p = { m: { i: uid(), w: b.w, h: b.h, t: b.t, c: b.c, ...m }, objs: [] }; pages.splice(at, 0, p); changed(); return p; }
async function dupPage(i) { const s = pages[i], n = { m: { ...s.m, i: uid() }, objs: null }; await flush(); const o = (await S.loadInk(s.m.i)).map(o => ({ ...o })); n.objs = o; pages.splice(i + 1, 0, n); await changed(); if (o.length) queue(n); goTo(i + 1); }
async function delPage(i) {
  if (pages.length === 1) return toast('لازم يبقى في الدفتر صفحة وحدة على الأقل.');
  clearSel(); await flush(); const [p] = pages.splice(i, 1); (note.dp ||= []).push(p.m.i); await changed();
  const n = note; toast('انحذفت الصفحة', { label: 'تراجع', run: async () => { if (note !== n) return; note.dp = note.dp.filter(x => x !== p.m.i); pages.splice(i, 0, p); await changed(); goTo(i); } });
}
function movePage(i, d) { const j = i + d; if (j < 0 || j >= pages.length) return; [pages[i], pages[j]] = [pages[j], pages[i]]; changed(); }
$('#addpage').onclick = () => { insertPage(pages.length); goTo(pages.length - 1); };

function showPanel(show) { $('#panel').hidden = !show; $('#pagesbtn').classList.toggle('on', show); $('#pagesbtn').setAttribute('aria-pressed', show); }
function panel(show) { showPanel(show); if (innerWidth > 1000) pref('strip', show ? 1 : 0); refit(); if (show) thumbs(); }
// شريط الصفحات مفتوح من البداية على الشاشة العريضة، وصوره تنتظر حتى تظهر الصفحة نفسها
function strip() { const on = innerWidth > 1000 && prefs.strip !== 0 && pages.length > 1, n = session; mark = -1; $('#onlymarks').classList.remove('on'); showPanel(on); io?.disconnect(); $('#thumbs').replaceChildren(); if (on) setTimeout(() => n === session && note && !$('#panel').hidden && thumbs(), 700); }
function markTh() { const box = $('#thumbs'); if ($('#panel').hidden || !box.firstChild) return; for (const x of box.querySelectorAll('.th.on')) x.classList.remove('on'); const d = box.querySelector(`.th[data-n="${note._lp}"]`); if (!d) return; d.classList.add('on'); const a = d.offsetTop - box.offsetTop, h = d.offsetHeight; if (a < box.scrollTop || a + h > box.scrollTop + box.clientHeight) box.scrollTop = a - (box.clientHeight - h) / 2; }
function refit() { if (!note) return; const near = Math.abs(view.s / fitS() - 1) < .05, i = note._lp || 0; measure(); if (near) goTo(i, true); else { view.x = midX(); bound(); settle(0); } }
let io;
function thumbs() {
  io?.disconnect(); const box = $('#thumbs'); const keep = new Map([...box.children].map(c => [c.dataset.i, $('img', c)?.src]));
  io = new IntersectionObserver(es => es.forEach(async e => { if (!e.isIntersecting) return; io.unobserve(e.target); const p = pages[e.target.dataset.n]; if (!p) return; const n = note; if (pend.has(p)) await save(p, note); const src = await IO.thumb(n, p.m).catch(() => ''); if (src) $('img', e.target).src = src; }), { root: box, rootMargin: '300px' });
  const lazy = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { lazy.unobserve(e.target); e.target.make(); io.observe(e.target); } }), { root: box, rootMargin: '500px' }), one = io; one.stop = one.disconnect; one.disconnect = () => { lazy.disconnect(); one.stop(); };
  const only = $('#onlymarks').classList.contains('on');
  box.replaceChildren(...pages.map((p, i) => {
    if (only && !p.m.m && !p.m.ti) return ''; const d = el('div', { class: 'th' + (i === note._lp ? ' on' : '') + (p.m.c === 'dark' && !p.m.b ? ' dk' : ''), style: `--ar:${p.m.w}/${p.m.h}` }); d.make = () => d.append(el('button', { class: 'thb', 'aria-label': 'صفحة ' + (i + 1), onclick() { goTo(i); if (innerWidth <= 860) panel(false); } }, el('img', { alt: '', style: `aspect-ratio:${p.m.w}/${p.m.h}`, src: keep.get(p.m.i) || 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' })),
      el('div', { class: 'thf' }, el('span', {}, el('b', {}, i + 1), p.m.ti && el('em', { dir: 'auto' }, p.m.ti)), p.m.m && el('i', { class: 'mk', icon: 'mark' }), btn('more', 'خيارات الصفحة ' + (i + 1), e => pageMenu(e.currentTarget, i), 'ib sm')));
    d.dataset.i = p.m.i; d.dataset.n = i; lazy.observe(d); return d;
  }));
  if (only && !box.querySelector('.th')) box.replaceChildren(el('p', { class: 'none' }, 'ما عندك صفحات معلّمة. افتح خيارات أي صفحة واختر «علامة» أو «عنوان الصفحة».'));
  markTh();
}
function pageMenu(a, i) {
  const m = pages[i].m;
  menu(a, [{ icon: 'mark', label: m.m ? 'إزالة العلامة' : 'علامة', run() { m.m = m.m ? 0 : 1; changed(); } }, { icon: 'heading', label: m.ti ? 'تعديل العنوان' : 'عنوان الصفحة', run: async () => { const t = await ask('عنوان الصفحة', m.ti || ''); if (t != null) { m.ti = t; changed(); } } }, { icon: 'plus', label: 'صفحة بعدها', run() { insertPage(i + 1); goTo(i + 1); } }, { icon: 'copy', label: 'تكرار', run: () => dupPage(i) },
    !m.b && { icon: 'palette', label: 'تغيير الورق', run: () => paper(a, i) }, '-', i > 0 && { icon: 'pageUp', label: 'نقل لأعلى', run: () => movePage(i, -1) }, i < pages.length - 1 && { icon: 'pageDown', label: 'نقل لأسفل', run: () => movePage(i, 1) },
    { icon: 'image', label: 'حفظ كصورة', run: async () => { await flush(); IO.exportPng(note, m); } }, '-', { icon: 'trash', label: 'حذف الصفحة', danger: true, run: () => delPage(i) }]);
}
function paper(a, i) { const m = pages[i].m; const f = paperForm(m, false); f.addEventListener('pick', () => { m.t = f.val.t; m.c = f.val.c; changed(); }); pop(a, f, 'wide'); }
// منتقي الورق، يستخدمه أيضًا إنشاء الدفتر
export function paperForm(v, sizes = true) {
  const val = { t: v.t || 'lines', c: v.c || 'white', w: v.w || 620, h: v.h || 877 }, box = el('div', { class: 'paper' }); box.val = val;
  const draw = () => {
    box.replaceChildren(...[el('div', { class: 'tpls' }, Object.entries(K.TPLS).map(([t, n]) => { const c = el('canvas', { width: 132, height: 170 }), g = c.getContext('2d'); g.scale(.42, .42); K.drawPaper(g, { t, c: val.c, w: 314, h: 405 }); return el('button', { type: 'button', class: t === val.t ? 'on' : '', onclick() { val.t = t; draw(); box.dispatchEvent(new Event('pick')); } }, c, el('span', {}, n)); })),
      el('div', { class: 'row' }, Object.entries(K.PAPERS).map(([c, [n, h]]) => el('button', { type: 'button', class: 'dotc' + (c === val.c ? ' on' : ''), style: `--c:${h}`, title: n, 'aria-label': n, onclick() { val.c = c; draw(); box.dispatchEvent(new Event('pick')); } }))),
      sizes && el('div', { class: 'seg' }, Object.values(K.SIZES).map(([n, w, h]) => el('button', { type: 'button', class: w === val.w && h === val.h ? 'on' : '', onclick() { val.w = w; val.h = h; draw(); } }, n)))].filter(Boolean));
  };
  draw(); return box;
}

// ——— صينية الأقلام ———
const PIC = { f: 'ink', b: 'ball', r: 'brush', p: 'pencil', h: 'hl', e: 'eraser' };
const SHAPES = { line: 'خط', arrow: 'سهم', rect: 'مربع', ellipse: 'دائرة', tri: 'مثلث', heart: 'قلب', star: 'نجمة' };
const EXTRA = { t: ['text', 'نص'], sh: ['shapes', 'شكل'], m: ['tape', 'شريط'], x: ['laser', 'ليزر'] };
const tray = $('#tray');
function setTool(t) { commitText(); if (t !== 'l') clearSel(); if (T.tool !== t) { T.last = T.tool; T.tool = t; } if (isPen(t) && t !== 'h') T.pen = t; saveT(); drawTray(); }
// الزر المختار حاليًا، ولو انرسم الشريط من جديد والنافذة مفتوحة
const anchorOf = k => ({ side: tray.offsetHeight > tray.offsetWidth ? (T.place === 'right' ? -1 : 1) : 0, getBoundingClientRect: () => (tray.querySelector(`[data-k=${k}]`) || tray).getBoundingClientRect(), contains: e => !!tray.querySelector(`[data-k=${k}]`)?.contains(e) });
function drawTray() {
  const t = T.tool, pen = PENS[T.pen] && T.pen !== 'h' ? T.pen : 'f', at = tray.scrollTop;
  const one = (k, ic, n, on, run, c) => { const b = el('button', { type: 'button', class: 'tl' + (on ? ' on' : ''), title: n, onclick: run }); b.innerHTML = icon(ic); b.dataset.k = k; b.append(el('small', {}, n), c ? el('u', { style: `--c:${K.showColor(c, night ? 2 : 0)}` }) : ''); b.setAttribute('aria-label', n); if (on != null) b.setAttribute('aria-pressed', !!on); return b; };
  const tool = (key, k, ic, n, c) => one(key, ic, n, t === k, () => T.tool === k ? RANGE[k] || k === 'm' ? options(key) : 0 : setTool(k), c);
  root.classList.toggle('dr', T.place === 'right');
  tray.replaceChildren(tool('pen', pen, PIC[pen], 'قلم', T[pen].c), tool('h', 'h', 'hl', 'هايلايت', T.h.c), tool('e', 'e', 'eraser', 'ممحاة'), tool('l', 'l', 'lasso', 'تحديد'), el('hr'), tool('g', 'g', 'translate', 'ترجم'),
    ...(EXTRA[t] ? [tool('x', t, t === 'sh' ? T.sh.k : EXTRA[t][0], EXTRA[t][1], T[t]?.c)] : []), one('add', 'plus', 'أضف', null, () => addMenu(anchorOf('add'))));
  tray.scrollTop = at;
  dot(); if ($('#trbar').hidden === (T.tool === 'g')) { Tr.bar(T.tool === 'g'); const r = stage.getBoundingClientRect(), d = r.top - topY; if (r.width && vw > 1) { measure(); if (d && view.y < topPad()) view.y -= d; bound(); settle(0); } }
}
const addMenu = a => { commitText(); menu(a, [{ icon: 'video', label: 'مقطع فيديو', run: async () => insertMedia(await IO.pick('video/*,.mp4,.mov,.m4v')) }, { icon: 'image', label: 'صورة', run: async () => insertImages(await IO.pick('image/*')) }, { icon: 'mic', label: 'سجّل بصوتك', run: () => A.recordHere(note) }, { icon: 'sound', label: 'ملف صوت', run: async () => insertMedia(await IO.pick(AUD)) }, '-',
  { icon: 'text', label: 'نص', run: () => setTool('t') }, { icon: 'shapes', label: 'شكل', run: () => setTool('sh') }, { icon: 'tape', label: 'شريط إخفاء', run: () => setTool('m') }, { icon: 'sticker', label: 'ملصقات وعناصر', run: () => St.open(anchorOf('add'), insertBlob, insertObjs) }, { icon: 'laser', label: 'مؤشر ليزر', run: () => setTool('x') }]); };
const more = again => { const c = conf(), i = el('input', { type: 'color', value: c.c, id: 'pickcolor', onchange() { c.c = i.value; if (T.tool !== 'h') { const l = [...(prefs.colors || PALETTE)]; if (!l.includes(i.value)) { l.splice(7, 1, i.value); pref('colors', l); } } saveT(); drawTray(); again?.(); } }); i.setAttribute('aria-label', 'لون مخصص'); return el('label', { class: 'dotc any' + ([...(prefs.colors || PALETTE), ...HL].includes(c.c) ? '' : ' on'), title: 'لون مخصص' }, i); };
const seg = (opts, v, f) => el('div', { class: 'seg' }, opts.map(([k, n]) => el('button', { type: 'button', class: k === v ? 'on' : '', onclick: () => f(k) }, n)));
const RANGE = { f: [.6, 9], b: [.5, 7], r: [2, 26], p: [.8, 9], h: [6, 44], e: [5, 60], sh: [.8, 12], t: [10, 64] };
function options(key) {
  const box = el('div', { class: 'opts' }), a = anchorOf(key);
  const tick = (l, v, f) => el('label', { class: 'tick' }, el('input', { type: 'checkbox', checked: v, onchange: e => { f(e.target.checked); saveT(); } }), el('span', {}, l)), lab = t => el('h3', {}, t);
  const fill = () => {
    const k = T.tool, c = conf(), rg = RANGE[k], kf = k === 't' ? 'fs' : 'w', out = [];
    if (key === 'pen') out.push(el('div', { class: 'kinds' }, ['f', 'b', 'r', 'p'].map(q => { const b = el('button', { type: 'button', class: k === q ? 'on' : '', onclick() { setTool(q); fill(); } }); b.innerHTML = icon(PIC[q]); b.append(el('small', {}, PENS[q].replace('قلم ', ''))); b.setAttribute('aria-label', PENS[q]); b.setAttribute('aria-pressed', k === q); return b; })));
    if (k === 'sh') out.push(el('div', { class: 'kinds four' }, Object.entries(SHAPES).map(([q, n]) => { const b = el('button', { type: 'button', class: c.k === q ? 'on' : '', onclick() { c.k = q; saveT(); drawTray(); fill(); } }); b.innerHTML = icon(q); b.append(el('small', {}, n)); b.setAttribute('aria-pressed', c.k === q); return b; })));
    if (k === 'e') out.push(seg([['part', 'جزئية'], ['all', 'الخط كامل']], c.m, v => { c.m = v; saveT(); fill(); }));
    if (c.c) out.push(lab('اللون'), el('div', { class: 'sws' }, (k === 'h' ? HL : prefs.colors || PALETTE).slice(0, 8).map(h => el('button', { type: 'button', class: 'dotc' + (c.c === h ? ' on' : ''), style: `--c:${h}`, 'aria-label': 'لون ' + h, onclick() { c.c = h; saveT(); drawTray(); fill(); } })), more(fill)));
    if (rg) {
      const [lo, hi] = rg, v = x => +(lo + (hi - lo) * (x / 100) ** 2).toFixed(2), P = [20, 46, 78], now = Math.sqrt((c[kf] - lo) / (hi - lo)) * 100, near = P.reduce((m, x) => Math.abs(x - now) < Math.abs(m - now) ? x : m);
      const show = x => k === 't' ? el('b', { style: `font-size:${12 + x / 6}px` }, 'أ') : el('i', { style: `height:${k === 'e' ? 6 + x / 4 : clamp(v(x), 1.5, 22)}px;${k === 'e' ? `width:${6 + x / 4}px;border-radius:50%;` : ''}background:${c.c || 'var(--mut)'}` }), names = ['صغير', 'وسط', 'كبير'];
      const B = P.map((x, i) => { const b = el('button', { type: 'button', class: x === near && Math.abs(x - now) < 9 ? 'on' : '', onclick() { c[kf] = v(x); saveT(); fill(); dot(); } }, show(x)); b.setAttribute('aria-label', names[i]); return b; });
      const r = el('input', { type: 'range', id: 'width', min: 0, max: 100, value: now, oninput() { c[kf] = v(r.value); saveT(); dot(); B.forEach(b => b.classList.remove('on')); } }); r.setAttribute('aria-label', k === 't' ? 'الحجم' : 'السماكة');
      out.push(lab(k === 't' ? 'الحجم' : 'السماكة'), el('div', { class: 'wids' }, B), r);
    }
    if (k === 'h') out.push(tick('خط مستقيم دائمًا', c.st, v => (c.st = v)));
    if (k === 'e') out.push(tick('امسح الهايلايت فقط', c.hl, v => (c.hl = v)));
    if (key === 'pen') out.push(tick('ثبّت القلم آخر الرسمة يصير شكلًا مرتبًا', T.hold, v => (T.hold = v)));
    box.replaceChildren(...out); if (box.isConnected) sit(box.parentNode, a);
  };
  fill(); pop(a, box);
}

// ——— الشريط العلوي ———
$('#back').onclick = close; $('#undo').onclick = doUndo; $('#redo').onclick = doRedo;
$('#pagesbtn').onclick = () => panel($('#panel').hidden); $('#panelx').onclick = () => panel(false);
$('#panelx').innerHTML = icon('x'); $('#panelx').setAttribute('aria-label', 'إغلاق الصفحات');
$('#onlymarks').onclick = e => { e.currentTarget.classList.toggle('on'); thumbs(); };
$('#title').onclick = async () => { const n = await ask('اسم الدفتر', note.name); if (n) { note.name = n; $('#title').textContent = n; S.saveItem(note); } };
$('#zoom').onclick = () => { view.s = fitS() ; const i = note._lp || 0; goTo(i, true); };
$('#pageno').onclick = () => panel($('#panel').hidden);
$('#share').onclick = e => menu(e.currentTarget, [{ icon: 'pdf', label: 'تصدير الدفتر PDF', run: async () => { await flush(); IO.exportPdf(note); } }, { icon: 'image', label: 'حفظ الصفحة كصورة', run: async () => { await flush(); IO.exportPng(note, pages[note._lp || 0].m); } }]);
$('#more').onclick = e => { const a = e.currentTarget, i = note._lp || 0, tapes = pages.flatMap(p => (p.objs || []).filter(o => o.k === 'm')), anyClosed = tapes.some(o => !o.o); menu(a, [
  { icon: 'plus', label: 'صفحة جديدة بعد هذه', run() { insertPage(i + 1); goTo(i + 1); } }, { icon: 'up', label: 'إدراج PDF بعد هذه', run: () => insertPdf(i) }, !pages[i].m.b && { icon: 'palette', label: 'ورق هذه الصفحة', run: () => paper(a, i) }, '-',
  { icon: 'search', label: 'بحث في الدفتر', run: find }, { icon: 'tasks', label: 'إضافة مهمة', run: async () => { const t = await ask('مهمة جديدة', `راجع ${note.name}`, 'إضافة'); if (t) { await addTask(t); toast('انضافت إلى المهام'); } } }, tapes.length && { icon: 'eye', label: anyClosed ? 'إظهار كل الأشرطة' : 'إخفاء كل الأشرطة', run: () => allTapes(anyClosed ? 1 : 0) }, '-',
  { icon: 'finger', label: 'الكتابة بالإصبع', on: T.finger, run() { T.finger = !T.finger; saveT(); toast(T.finger ? 'الإصبع يكتب، وبإصبعين تحرّك الصفحة' : 'الإصبع يحرّك، والقلم يكتب'); } }, { icon: 'dock', label: T.place === 'right' ? 'الأدوات على اليسار' : 'الأدوات على اليمين', run() { T.place = T.place === 'right' ? 'left' : 'right'; saveT(); drawTray(); refit(); } }, '-', { icon: 'eraser', label: 'مسح كل ما في الصفحة', danger: true, run: async () => { const p = pages[i]; if (p.objs?.length && await sure('تمسح الصفحة؟', 'ينمسح كل ما كتبته فيها، وتقدر ترجعه بزر التراجع.', 'مسح')) commit(p, []); } }]); };
async function insertPdf(i) { const [f] = await IO.pick('application/pdf,.pdf', false); if (!f) return; const { busy } = await import('./util.js'); busy('أفتح الملف…'); try { const l = await IO.pdfPages(f); if (l) { pages.splice(i + 1, 0, ...l.map(m => ({ m, objs: null }))); await changed(); goTo(i + 1); } } catch (e) { console.warn(e); toast('تعذر فتح ملف PDF.'); } busy(); }

// ——— البحث داخل الدفتر: نص PDF، والنص المكتوب بالكيبورد، وعناوين الصفحات ———
const norm = s => s.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
const texts = new Map();
async function find() {
  await flush(); const i = el('input', { type: 'text', id: 'findin', placeholder: 'كلمة أو جملة', dir: 'auto', autocomplete: 'off' }), out = el('div', { class: 'moves' }); i.setAttribute('aria-label', 'بحث في الدفتر'); let run = 0;
  const close = () => out.closest('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
  const go = async () => {
    const me = ++run, k = norm(i.value.trim()), n = note; out.replaceChildren(); if (k.length < 2) return; let hits = 0; const st = el('p', {}, 'أبحث…'); out.append(st);
    for (const [x, m] of n.pages.entries()) {
      if (!texts.has(m.i)) texts.set(m.i, await IO.pageText(m).catch(() => ''));
      const own = (n.pr?.[m.i] ? await S.loadInk(m.i) : []).filter(o => o.k === 't').map(o => o.v).join(' '); if (me !== run) return;
      const full = [m.ti, own, texts.get(m.i)].filter(Boolean).join(' · ').normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, ''), at = norm(full).indexOf(k); if (at < 0) continue;
      hits++; const a = Math.max(0, at - 28); st.before(el('button', { type: 'button', class: 'hit', onclick() { close(); goTo(x); } }, el('b', {}, `صفحة ${x + 1}`), el('span', { dir: 'auto' }, (a ? '…' : '') + full.slice(a, at), el('mark', {}, full.slice(at, at + k.length)), full.slice(at + k.length, at + k.length + 40)))); if (hits >= 60) break;
    }
    if (hits) st.remove(); else st.textContent = 'ما لقيناها. البحث يشمل نص PDF والنص المكتوب بالكيبورد وعناوين الصفحات، ولا يقرأ خط اليد.';
  };
  let t; i.oninput = () => { clearTimeout(t); t = setTimeout(go, 250); }; setTimeout(() => i.focus(), 50);
  dialog('بحث في الدفتر', el('div', { class: 'form' }, i, out), [{ label: 'إغلاق', value: null }]);
}
// ——— وضع الظلام: صفحة سوداء وكلام ملوّن ———
const NIGHT = { '#ffe9a8': 'أصفر هادي', '#ffffff': 'أبيض', '#b9f3c4': 'أخضر', '#bfe3ff': 'سماوي', '#ffd0a6': 'برتقالي' };
function look() { document.documentElement.dataset.theme = night ? 'dark' : prefs.theme || 'light'; root.classList.toggle('night', !!night); $('#nightbtn').classList.toggle('on', !!night); $('#nightbtn').setAttribute('aria-pressed', !!night); }
function setNight(c) { night = c; pref('night', c); if (c) pref('nightc', c); look(); drawTray(); for (const p of pages) dropBg(p); if (editing) placeText(); render(); }
$('#nightbtn').onclick = e => {
  if (night) return setNight(''); setNight(NIGHT[prefs.nightc] ? prefs.nightc : '#ffe9a8');
  const box = el('div', { class: 'opts' }), fill = () => box.replaceChildren(el('h3', {}, 'لون الكلام'), el('div', { class: 'sws' }, Object.entries(NIGHT).map(([c, n]) => el('button', { type: 'button', class: 'dotc' + (c === night ? ' on' : ''), style: `--c:${c}`, title: n, 'aria-label': n, onclick() { setNight(c); fill(); } })))); fill(); pop(e.currentTarget, box);
};
$('#findbtn').onclick = find; $('#mic').onclick = () => A.press(note);
$('#orig').onclick = () => Tr.togglePage();
let hadStrip = false;     // لوحة الترجمة تاخذ مكان شريط الصفحات حتى ما تصغر الصفحة
Tr.setHost({ side(on) { if (on) { hadStrip = !$('#panel').hidden; if (hadStrip) showPanel(false); } else if (hadStrip) { hadStrip = false; showPanel(true); thumbs(); } refit(); }, id: () => note?.id, need, render: p => note && render(p), pages: () => pages, page: () => pages[note?._lp || 0], refit,
  visible: () => { if (!note) return []; const r = vis(0, 0), m = pages[note._lp || 0]; return pages.filter(p => inView(p, r)).sort((a, b) => (b === m) - (a === m)); },
  screen: (p, x, y) => { const r = stage.getBoundingClientRect(), a = (x + p.x) * view.s + view.x + r.left, b = (y + p.y) * view.s + view.y + r.top; return { left: a, width: 0, top: b - 14, bottom: b + 14 }; },
  rect: (p, q) => { const r = stage.getBoundingClientRect(), y0 = (q[1] + p.y) * view.s + view.y + r.top, y1 = (q[3] + p.y) * view.s + view.y + r.top; return { left: (q[0] + p.x) * view.s + view.x + r.left, width: (q[2] - q[0]) * view.s, top: clamp(y0, r.top, innerHeight - 60), bottom: clamp(y1, r.top + 20, innerHeight - 20) }; },
  show: (p, q) => { view.y = vh * .3 - (p.y + q[1]) * view.s; bound(); settle(0); },
  async stick(p, v, q) {
    let x, y, w; if (p) { w = clamp(q[2] - q[0], 160, p.m.w - 24); x = clamp(q[2] - w, 12, p.m.w - w - 12); y = q[3] + 6; } else { const h = await here(); p = h[0]; w = Math.min(320, p.m.w - 40); x = clamp(h[1] - w / 2, 12, p.m.w - w - 12); y = h[2]; }
    if (!p.objs) await need(p); const o = { i: uid(), k: 't', x, y, w, fs: 13, c: '#1f4a3f', bg: '#fdf1c7', v }, h = K.textLayout(o).h; o.y = clamp(y, 4, Math.max(4, p.m.h - h - 4)); add(p, o); render(); setTool('l'); select(p, [o]); toast('انحطت على الصفحة. اسحبها للمكان اللي تبيه.');
  } });
A.setHost({ place: (r, n) => note && putMedia({ b: r.i, d: r.d, n }, false), refresh: () => note && render(), crossed: (id, a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return pages.some(p => p.objs?.some(o => o.r === id && o.a > lo && o.a <= hi)); } });

addEventListener('keydown', e => {
  if (!note || e.target.closest?.('input,textarea,dialog')) return; const k = e.key.toLowerCase(), m = e.metaKey || e.ctrlKey;
  if (k === ' ') { space = true; e.preventDefault(); }
  else if (m && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); } else if (m && k === 'y') { e.preventDefault(); doRedo(); }
  else if (m && k === 'c' && sel) clip = { list: sel.list, bb: sel.bb };
  else if ((k === 'delete' || k === 'backspace') && sel) $('.selbar button:last-child')?.click();
  else if (k === 'escape') clearSel(); else if (!m) { const t = { p: 'f', b: 'b', h: 'h', e: 'e', l: 'l', t: 't', s: 'sh', m: 'm' }[k]; if (t) setTool(t); }
});
addEventListener('keyup', e => e.key === ' ' && (space = false));
matchMedia('(min-width:1001px)').addEventListener('change', e => { if (!note) return; const on = e.matches && prefs.strip !== 0 && pages.length > 1; showPanel(on); refit(); if (on) thumbs(); });      // لف الآيباد
new ResizeObserver(() => { if (!note || document.activeElement?.id === 'textbox') return; const r = stage.getBoundingClientRect(); if (Math.abs(r.width - vw) < 1 && Math.abs(r.height - vh) < 1) return; const f = view.s / fitS(), i = note._lp || 0, same = Math.abs(r.width - vw) < 1, top = topY; if (!measure()) return; if (same) { view.y += top - topY; bound(); return settle(0); }   // انفتح شريط الصوت: تبقى الصفحة مكانها تحت الإصبع
  if (Math.abs(f - 1) < .05) goTo(i, true); else { bound(); settle(0); } }).observe(stage);
document.addEventListener('visibilitychange', () => document.hidden && note && flush());
addEventListener('pagehide', () => note && flush());
document.fonts?.ready.then(() => { for (const p of pages) if (p.objs) K.clearTextCache(p.objs); if (note) render(); });
on('ink', async ({ pid, note: n }) => { if (note?.id !== n) return; const p = pages.find(p => p.m.i === pid); if (!p?.objs || cur?.p === p || pend.has(p)) return; p.objs = await S.loadInk(pid); undo = undo.filter(h => h.p !== p && h.q !== p); redo = []; btns(); render(); });
on('pages', id => { if (note?.id === id) { layout(); bound(); render(); } });
on('gone', id => { if (note?.id === id) { note = null; pages = []; root.hidden = true; $('#library').hidden = false; toast('هذا الدفتر انحذف من جهاز ثاني.'); } });
