// واجهة الترجمة داخل الدفتر: لمسة على كلمة، مربع حول فقرة، الصفحة بالعربي في مكانها، والنص مع ترجمته.
import * as S from './store.js';
import * as IO from './io.js';
import * as K from './ink.js';
import * as R from './reader.js';
import * as M from './translate.js';
import { term, termsIn } from './terms.js';
import { el, btn, pop, toast, dialog, uid, clamp, $ } from './util.js';

let H = null, auto = false, running = false, ses = 0, note2 = '';
export const setHost = h => (H = h);
export const showing = () => auto;
export function reset() { auto = false; ses++; note2 = ''; $('#trp')?.remove(); $('#trbar').hidden = $('#orig').hidden = true; }

// ——— بيانات الصفحة ———
const VER = 2;
const say = t => { note2 = t || ''; const s = $('#trbar .st'); if (s) s.textContent = t || HINT; };
const HINT = 'المس كلمة أو فقرة، أو ارسم مربعًا بالقلم حول أي جزء';
const objs = async p => { if (!p.objs) await H.need(p); return p.objs || []; };
async function data(p) {                         // الفقرات مع ترجمتها، من المحفوظ إن وجد
  if (p.ar) return p.ar;
  const c = await S.get('thumbs', 'ar:' + p.m.i).catch(() => null); if (c?.v === VER && c.bl.length) return p.ar = { bl: c.bl, ob: c.ob, done: true };
  const all = await R.blocks(p.m, await objs(p), () => say('أقرأ النص من الصورة…')), ok = b => !b.code && R.worthy(b), wide = all.filter(b => b.n > 1), B = all.filter(ok), ob = all.filter(b => !ok(b)).map(b => ({ bb: b.bb }));
  const bl = B.map(b => {
    const { en, m, bb, fs, n, x0, x1, strong } = b, col = wide.filter(o => Math.min(o.bb[2], bb[2]) - Math.max(o.bb[0], bb[0]) > Math.min(bb[2] - bb[0], o.bb[2] - o.bb[0]) * .6 && bb[0] > o.bb[0] - fs * 3 && bb[2] < o.bb[2] + fs * 3);      // عرض العمود من الفقرات اللي فوقه وتحته
    return { en, m: m.map(({ t, bb, base }) => ({ t, bb, base })), bb, fs, n, b: strong ? 1 : 0, mid: (centred(x0, x1, n, p.m.w) || (n === 1 && col.length > 0 && Math.abs((bb[0] + bb[2] - Math.min(...col.map(o => o.bb[0])) - Math.max(...col.map(o => o.bb[2]))) / 2) < fs)) && !(col.length && Math.abs(bb[0] - Math.min(...col.map(o => o.bb[0]))) < fs * 1.5), cx: [Math.min(bb[0], ...col.map(o => o.bb[0])), Math.max(bb[2], ...col.map(o => o.bb[2]))] };
  });
  if (bl.length) await tones(p, bl);
  return p.ar ||= { bl, ob, done: !bl.length };
}
const spread = a => Math.max(...a) - Math.min(...a);
const centred = (a, b, n, w) => { const c = a.map((x, i) => (x + b[i]) / 2); return n > 1 ? spread(c) < 6 && spread(a) > 14 : Math.abs(c[0] - w / 2) < 8 && a[0] > w * .2; };
// لون الخلفية والكتابة حول كل فقرة، حتى تندمج الترجمة مع الصفحة
async function tones(p, bl) {
  const s = Math.min(1.5, 1400 / p.m.w), c = await IO.pageCanvas(p.m, (await objs(p)).filter(o => o.k === 'i'), p.m.w * s), g = c.getContext('2d');
  for (const b of bl) {
    const x = clamp(b.bb[0] * s - 2, 0, c.width - 2) | 0, y = clamp((b.bb[1] + b.fs * .1) * s, 0, c.height - 2) | 0, w = clamp((b.bb[2] - b.bb[0]) * s + 4, 1, c.width - x) | 0, h = clamp((b.bb[3] - b.bb[1] - b.fs * .28) * s, 1, c.height - y) | 0, d = g.getImageData(x, y, w, h).data, n = new Map();
    for (let i = 0; i < d.length; i += 4 * Math.max(1, d.length / 24000 | 0)) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4, q = n.get(k) || n.set(k, [0, 0, 0, 0]).get(k); q[0]++; q[1] += d[i]; q[2] += d[i + 1]; q[3] += d[i + 2]; }
    const L = [...n.values()].sort((a, b) => b[0] - a[0]).map(q => [q[0], q[1] / q[0] | 0, q[2] / q[0] | 0, q[3] / q[0] | 0]), bg = L[0], far = q => Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]) + Math.abs(q[3] - bg[3]), top = Math.max(0, ...L.map(far)), fg = L.filter(q => far(q) > top * .86)[0];
    // كم الفراغ الحقيقي يمين الفقرة وتحتها، حتى ما نغطي رسمة أو خطًا
    const same = (px, i) => Math.abs(px[i] - bg[1]) + Math.abs(px[i + 1] - bg[2]) + Math.abs(px[i + 2] - bg[3]) < 40, W = Math.min(c.width - x - w, Math.ceil((b.cx[1] - b.bb[2] + 2) * s)), D = Math.min(c.height - y - h - 1, Math.ceil(b.fs * 3 * s)); let fr = 0, fd = 0;
    if (W > 1) { const px = g.getImageData(x + w, y, W, h).data; scan: for (; fr < W; fr++) for (let q = 0; q < h; q++) if (!same(px, (q * W + fr) * 4)) break scan; }
    const y2 = Math.min(c.height - 2, Math.ceil(b.bb[3] * s)); if (D > 1 && y2 + D < c.height) { const px = g.getImageData(x, y2, w, D).data; scan2: for (; fd < D; fd++) for (let q = 0; q < w; q++) if (!same(px, (fd * w + q) * 4)) break scan2; }
    b.fr = Math.max(0, fr / s - 2); b.fd = Math.max(0, fd / s - 1);
    b.bg = `rgb(${bg.slice(1).map(v => v > 246 ? 255 : v)})`; b.fg = fg && top > 200 ? `rgb(${fg.slice(1)})` : bg[1] + bg[2] + bg[3] > 380 ? '#1b1b1b' : '#ffffff';
  }
  c.width = 0;
}
const arabic = t => (t.match(/[\u0620-\u064a]/g) || []).length > (t.match(/[A-Za-z\u00c0-\u024f]/g) || []).length * .6;   // نص بلغة ثانية نتركه مثل ما هو
async function fill(p, step) {                   // يترجم ما بقي على دفعات حتى يظهر أول بأول
  const a = await data(p), me = ses, rest = a.bl.filter(b => b.ar == null);
  for (let i = 0; i < rest.length; i += 4) { const q = rest.slice(i, i + 4), r = await M.translate(q.map(b => b.en)); q.forEach((b, k) => { b.ar = arabic(r[k].replace(R.MRE, '')) ? r[k] : ''; }); a.L = null; if (me !== ses) return a; step?.(a); }
  if (!a.done || rest.length) { a.done = true; if (a.bl.length) S.put('thumbs', { id: 'ar:' + p.m.i, v: VER, ob: a.ob, bl: a.bl }).catch(() => {}); }
  return a;
}

// ——— الصفحة بالعربي في مكانها ———
const mg = document.createElement('canvas').getContext('2d');
const face = (b, fs) => `${b.b ? 600 : 400} ${fs}px ${K.FONT}`;
// يوزّع الكلام والمعادلات على أسطر من اليمين لليسار
function lines(b, W, fs) {
  mg.font = face(b, fs); const k = fs / (b.fs * .92), sp = mg.measureText(' ').width, out = []; let cur = null;
  const open = () => out.push(cur = { p: [], w: 0, a: fs * 1.02, d: fs * .36 });
  open();
  for (const word of b.ar.split(' ')) {
    if (!word) continue; const parts = word.split(/([\uE100-\uE1FF])/).filter(Boolean).map(s => { const q = /[\uE100-\uE1FF]/.test(s) && b.m[s.charCodeAt(0) - R.PUA]; if (!q) { const t = s.replace(R.MRE, ''); return { s: t, w: mg.measureText(t).width }; } const r = Math.min(k, W / (q.bb[2] - q.bb[0])); return { q, w: (q.bb[2] - q.bb[0]) * r, a: (q.base - q.bb[1]) * r, d: (q.bb[3] - q.base) * r, r }; }), w = parts.reduce((n, x) => n + x.w, 0);
    if (cur.p.length && cur.w + sp + w > W) open(); if (cur.p.length) { cur.p.push({ sp: 1, w: sp }); cur.w += sp; }
    cur.p.push(...parts); cur.w += w; for (const x of parts) if (x.q) { cur.a = Math.max(cur.a, x.a); cur.d = Math.max(cur.d, x.d); }
  }
  // الكلمات المتجاورة تنرسم مرة وحدة حتى يترتب العربي مع الأرقام
  for (const l of out) { const p = []; for (const x of l.p) { const z = p.at(-1), s = x.sp ? ' ' : x.s; if (s != null && z && z.s != null) z.s += s; else p.push(s != null ? { s, w: 0 } : x); } for (const x of p) if (x.s != null) x.w = mg.measureText(x.s).width; l.p = p; l.w = p.reduce((n, x) => n + x.w, 0); }
  return { L: out, h: out.reduce((n, l) => n + l.a + l.d, 0), w: Math.max(...out.map(l => l.w)) };
}
// مكان كل فقرة: داخل عمودها، وما تنزل على اللي تحتها، ومقاس الخط واحد للفقرات المتشابهة
function arrange(p, a) {
  if (a.L) return a.L; const all = [...a.bl, ...a.ob], L = [], hit = (x0, x1, o) => o.bb[0] < x1 && o.bb[2] > x0;
  for (const b of a.bl) {
    if (!b.ar) continue; let r = b.mid ? b.bb[2] : b.bb[2] + Math.min(b.fr || 0, Math.max(0, (b.cx?.[1] ?? b.bb[2]) - b.bb[2])), l = b.bb[0];
    for (const o of all) if (o !== b && o.bb[1] < b.bb[3] - 1 && o.bb[3] > b.bb[1] + 1 && o.bb[0] >= b.bb[2] - 2) r = Math.min(r, o.bb[0] - 3);
    r = Math.max(r, b.bb[2]); let low = b.bb[3] + (b.fd || 0); for (const o of all) if (o !== b && o.bb[1] >= b.bb[3] - b.fs * .5 && hit(l, r, o)) low = Math.min(low, o.bb[1] - 1);
    L.push({ b, l, r, H: Math.max(b.bb[3] - b.bb[1], low - b.bb[1]) });
  }
  const best = q => { let fs = q.b.fs * .94; for (; fs > q.b.fs * .5; fs *= .96) if (lines(q.b, q.r - q.l, fs).h <= q.H + .5) return fs; return 0; };
  for (const q of L) q.fs = best(q);
  const G = {}; for (const q of L) if (q.fs) (G[(q.b.b ? 'b' : '') + Math.round(Math.log(q.b.fs) / .12)] ||= []).push(q);
  for (const g of Object.values(G)) { const v = g.map(q => q.fs).sort((x, y) => x - y), one = Math.max(v[v.length * .15 | 0], v[v.length >> 1] * .82); for (const q of g) q.fs = Math.min(q.fs, one); }
  return a.L = L.filter(q => q.fs).map(q => { const t = lines(q.b, q.r - q.l, q.fs), h0 = q.b.bb[3] - q.b.bb[1], free = Math.max(0, h0 - t.h), lead = t.L.length > 1 ? Math.min(free / t.L.length, q.fs * .32) : 0; q.b.h = Math.max(h0, t.h); return { ...q, ...t, lead, top: Math.min(free - lead * t.L.length, q.fs * .2) / 2 }; });
}
export function draw(g, p, c, night) {
  if (!auto || !p.ar) return; const src = p.m.b && p.bg, k = src ? src.width / p.m.w : 1, L = arrange(p, p.ar).filter(q => !c || (q.b.bb[1] - 4 < c[3] && q.b.bb[1] + q.b.h + 4 > c[1] && q.l - 4 < c[2] && q.r + 4 > c[0]));
  if (p.m.b && !src) return; g.save(); g.textBaseline = 'alphabetic'; g.direction = 'rtl'; g.textAlign = 'right';
  for (const { b, l, r, h } of L) { g.fillStyle = night ? K.flip(b.bg, night) : b.bg; g.fillRect(l - 1.5, b.bb[1] - 1, b.bb[2] - l + 3, b.bb[3] - b.bb[1] + 2); if (h > b.bb[3] - b.bb[1]) g.fillRect(l, b.bb[1], r - l, h); }
  for (const { b, l, r, fs, L: rows, lead, top } of L) {
    g.fillStyle = night ? K.flip(b.fg, night) : b.fg; g.font = face(b, fs); let y = b.bb[1] + top;
    for (const row of rows) {
      const base = y + lead / 2 + row.a; let x = b.mid ? (l + r + row.w) / 2 : r;
      for (const s of row.p) { if (s.q) { const q = s.q.bb; if (src) g.drawImage(src, q[0] * k, q[1] * k, (q[2] - q[0]) * k, (q[3] - q[1]) * k, x - s.w, base - s.a, s.w, s.a + s.d); else g.fillText('\u2066' + s.q.t + '\u2069', x, base); } else g.fillText(s.s, x, base); x -= s.w; }
      y += row.a + row.d + lead;
    }
  }
  g.restore();
}
export async function togglePage() {
  if (auto) { auto = false; say(''); paint(); H.render(); return; }
  if (!await M.ensure()) return; auto = true; paint(); H.render(); run(true);
}
async function run(told) {                       // يمشي مع التصفح: الصفحات الظاهرة أولًا
  if (running) return; running = true; const me = ses;
  try {
    for (;;) {
      const p = auto && me === ses && H.visible().find(p => !p.ar?.done && !p.arBad); if (!p) break;
      say('أترجم الصفحة…');
      try { const a = await fill(p, () => auto && H.render(p)); if (me !== ses) break; if (!a.bl.length && told) toast('ما لقيت كلامًا إنجليزيًا مطبوعًا في هذه الصفحة.'); told = false; }
      catch (e) { if (me !== ses) break; console.warn(e); p.arBad = true; toast('تعذرت ترجمة هذه الصفحة. أغلق الترجمة وافتحها لتجرب مرة ثانية.'); }
      if (auto) H.render();
    }
  } finally { running = false; if (me === ses) say(''); }
}
export const seen = () => { if (auto && !running) run(); };

// ——— شريط الترجمة ———
export function bar(on) {
  const b = $('#trbar'); b.hidden = !on; if (!on) return;
  b.replaceChildren(el('span', { class: 'st', role: 'status' }, note2 || HINT), el('div', { class: 'row' },
    el('button', { type: 'button', class: 'soft pg', icon: 'translate', onclick: togglePage }), el('button', { type: 'button', class: 'soft', onclick: side }, 'النص وترجمته'), el('button', { type: 'button', class: 'soft', onclick: free }, 'اكتب نصًا')));
  paint();
}
function paint() { const b = $('#trbar .pg'); if (b) { b.classList.toggle('on', auto); b.setAttribute('aria-pressed', auto); b.lastChild.nodeType === 3 ? (b.lastChild.data = auto ? 'رجّع الأصل' : 'عرّب الصفحة') : b.append(auto ? 'رجّع الأصل' : 'عرّب الصفحة'); } const o = $('#orig'); if (o) o.hidden = !auto; for (const p of H.pages()) if (!auto) delete p.arBad; }

// ——— نافذة النتيجة ———
const wait = () => el('p', { class: 'mut' }, 'أترجم…');
function card(anchor) { const box = el('div', { class: 'tr' }, wait()); pop(anchor, box, 'trpop'); const P = box.parentElement; return { box, set(...k) { if (!box.isConnected) return false; box.replaceChildren(...k.flat().filter(Boolean)); const r = P.getBoundingClientRect(); if (r.bottom > innerHeight - 10) P.style.top = Math.max(10, anchor.top - 8 - r.height > 10 ? anchor.top - 8 - r.height : innerHeight - 10 - r.height) + 'px'; return true; }, gone: () => !box.isConnected }; }
const shut = b => { void b; dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); };
const act = (ic, t, f) => el('button', { type: 'button', class: 'soft', icon: ic, onclick: f }, t);
const speak = t => M.canSpeak && act('sound', 'انطق', () => M.speak(t));
const err = (c, e) => { console.warn(e); c.set(el('p', {}, 'تعذرت الترجمة. جرّب مرة ثانية.')); };
async function saveCards(list, p = H.page()) {
  const N = 'مصطلحات مترجمة'; let d = [...S.items.values()].find(i => i.t === 'deck' && !i.tr && i.name === N); if (!d) d = S.newItem('deck', N, null, { cards: [], c: 3 });
  const has = new Set(d.cards.map(c => c.q?.toLowerCase())), n = list.filter(x => !has.has(x.en.toLowerCase())); d.cards.push(...n.map(x => ({ i: uid(), q: x.en, a: x.ar, ...(p && H.id() && { s: { n: H.id(), p: p.m.i } }) }))); await S.saveItem(d);
  toast(n.length ? `انحفظت في بطاقات «${N}»` : 'محفوظة عندك من قبل.');
}
const clean = s => s.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)]+$/g, '').replace(/['’]s$/, '');
function phrase(b, w) {                          // لو الكلمة جزء من مصطلح نأخذ المصطلح كامل
  const i = b.words.indexOf(w); for (let n = 5; n > 1; n--) for (let s = Math.max(0, i - n + 1); s <= i && s + n <= b.words.length; s++) { const q = b.words.slice(s, s + n).map(x => x.t); if (q.slice(0, -1).some(x => /[.,;:?!)]$/.test(x))) continue; const t = clean(q.join(' ')); if (term(t)) return t; }
  return clean(w.t);
}
export async function tap(p, x, y) {
  if (!await M.ensure()) return; const at = H.screen(p, x, y);
  if (auto && p.ar) { const b = p.ar.bl.find(b => b.ar && x > b.bb[0] - 4 && x < b.bb[2] + 4 && y > b.bb[1] - 4 && y < Math.max(b.bb[3], b.bb[1] + (b.h || 0)) + 4); if (b) { const c = card(H.rect(p, b.bb)); c.set(full(p, R.plain(b.en, b.m), R.plain(b.ar, b.m), b.bb)); return; } }
  const c = card(at);
  try {
    const O = await objs(p), B = await R.blocks(p.m, O, () => { say('أقرأ النص من الصورة…'); c.set(el('p', { class: 'mut' }, 'أقرأ النص من الصورة…')); }); say(''); if (c.gone()) return;
    const h = R.wordAt(B, x, y), o = !h && [...O].reverse().find(o => o.k === 't' && K.hits(o, x, y, 4));
    if (o) { const [ar] = await M.translate([o.v]); c.set(full(p, o.v, ar, K.bbox(o))); return; }
    if (!h || !/[A-Za-z]/.test(h.w.t)) return void c.set(el('p', {}, B.length ? 'المس كلمة إنجليزية، أو ارسم مربعًا حول الجزء اللي تبيه.' : 'ما لقيت كلامًا مطبوعًا هنا. خط اليد ما ينقرأ مضبوطًا.'));
    const en = phrase(h.b, h.w), T = term(en), s = R.sentence(h.b.t, h.w.at), long = s.split(' ').length > 2 && s.length > en.length + 3 && R.worth(s), r = await M.translate(long ? [en, s] : [en]);
    const low = /^[A-Z][a-z]+$/.test(en) ? (await M.translate([en.toLowerCase()]))[0] : r[0], ar = T ? T[0].ar : low.replace(/[.،]$/, '');
    const extra = T && T.length > 1 ? el('p', { class: 'fld2' }, T.map(t => el('span', {}, el('small', {}, t.f), t.ar))) : null;
    c.set(el('div', { class: 'hd' }, el('b', { dir: 'ltr', lang: 'en' }, en), el('strong', { lang: 'ar' }, ar)), extra, long && el('div', { class: 'sen' }, el('p', { dir: 'ltr', lang: 'en' }, mark(s, h.b.t, h.w, en)), el('p', { class: 'ar' }, r[1])),
      el('div', { class: 'row' }, speak(en), act('cards', 'احفظها بطاقة', () => saveCards([{ en, ar }])), long && act('copy', 'انسخ الجملة', () => copy(r[1]))));
  } catch (e) { err(c, e); }
}
const mark = (s, t, w, en) => { const from = t.indexOf(s), k = Math.max(0, s.indexOf(en, Math.max(0, w.at - from - en.length))); return s.substr(k, en.length) === en ? [s.slice(0, k), el('mark', {}, en), s.slice(k + en.length)] : [s]; };
const copy = t => navigator.clipboard?.writeText(t).then(() => toast('انتسخت الترجمة.'), () => toast('تعذر النسخ.'));
const full = (p, en, ar, bb) => [el('p', { class: 'ar big' }, ar), el('p', { class: 'src', dir: 'ltr', lang: 'en' }, en), el('div', { class: 'row' }, act('text', 'حطها على الصفحة', e => { shut(e.currentTarget); H.stick(p, ar, bb); }), act('copy', 'نسخ', () => copy(ar)), speak(en))];
export async function region(p, r) {
  if (!await M.ensure()) return; const c = card(H.rect(p, r));
  try {
    const L = (await R.region(p.m, await objs(p), r, () => { say('أقرأ النص من الصورة…'); c.set(el('p', { class: 'mut' }, 'أقرأ النص من الصورة…')); })); say(''); if (c.gone()) return;
    if (!L.length) return void c.set(el('p', {}, 'ما لقيت كلامًا إنجليزيًا واضحًا داخل المربع.')); c.set(wait());
    const A = await M.translate(L); c.set(full(p, L.join('\n'), A.join('\n'), r));
  } catch (e) { say(''); err(c, e); }
}

// ——— النص وترجمته جنب الصفحة ———
async function side() {
  if ($('#trp')) { closeSide(); return; } if (!await M.ensure()) return;
  const body = el('div', { class: 'bd' }), P = el('aside', { id: 'trp' }, el('div', { class: 'ph' }, el('b', {}, 'النص وترجمته'), btn('x', 'إغلاق', closeSide)), body); $('#work').append(P); H.side(true); sideFill();
}
function closeSide() { $('#trp')?.remove(); H.side(false); }
let sideP = null;
async function sideFill() {
  const body = $('#trp .bd'), p = H.page(); if (!body) return; sideP = p; body.replaceChildren(el('p', { class: 'mut' }, 'أترجم…'));
  const list = a => { if (sideP !== p || !body.isConnected) return; const T = termsIn(a.bl.map(b => R.plain(b.en, b.m)).join(' . '), 14);
    body.replaceChildren(...[T.length && el('section', { class: 'terms' }, el('h3', {}, 'مصطلحات الصفحة'), el('ul', {}, T.map(t => el('li', {}, el('span', { dir: 'ltr', lang: 'en' }, t.en), el('span', {}, t.ar)))), el('button', { type: 'button', class: 'soft', icon: 'cards', onclick: () => saveCards(T) }, 'احفظها بطاقات')),
      ...a.bl.map(b => el('button', { type: 'button', class: 'pair', onclick: () => H.show(p, b.bb) }, el('span', { class: 'ar' }, b.ar ? R.plain(b.ar, b.m) : b.ar == null ? '…' : 'ما انترجمت'), el('span', { class: 'src', dir: 'ltr', lang: 'en' }, R.plain(b.en, b.m))))].filter(Boolean)); };
  try { const a = await fill(p, list); if (a.bl.length) list(a); else if (sideP === p) body.replaceChildren(el('p', { class: 'mut' }, 'ما لقيت كلامًا إنجليزيًا مطبوعًا في هذه الصفحة.')); } catch (e) { console.warn(e); if (sideP === p) body.replaceChildren(el('p', {}, 'تعذرت ترجمة الصفحة. أغلق القائمة وافتحها مرة ثانية.')); } finally { say(''); }
}
export const turned = () => { if ($('#trp') && sideP !== H.page()) { clearTimeout(turned.t); turned.t = setTimeout(() => $('#trp') && sideP !== H.page() && sideFill(), 350); } };

// ——— نص حر ———
async function free() {
  if (!await M.ensure()) return; let t, n = 0, last = '';
  const a = el('textarea', { id: 'trin', rows: 4, dir: 'ltr', lang: 'en', class: 'fld', placeholder: 'Type or paste English text' }), o = el('div', { class: 'out', role: 'status' }, el('p', { class: 'mut' }, 'الترجمة تطلع هنا.')); a.setAttribute('aria-label', 'النص الإنجليزي');
  a.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const me = ++n, L = a.value.split('\n'), q = L.filter(x => /[A-Za-z]/.test(x)); if (!q.length) return; try { const r = await M.translate(q); if (me !== n) return; let k = 0; last = L.map(x => /[A-Za-z]/.test(x) ? r[k++] : x).join('\n'); o.replaceChildren(el('p', { class: 'ar big' }, last)); } catch (e) { console.warn(e); o.replaceChildren(el('p', {}, 'تعذرت الترجمة. جرّب مرة ثانية.')); } }, 350); };
  setTimeout(() => a.focus(), 60);
  const r = await dialog('ترجمة نص', el('div', { class: 'form tr' }, a, o), [{ label: 'إغلاق', value: null }, { label: 'حطها على الصفحة', main: true, value: 1 }]); clearTimeout(t); n++;
  if (r) last ? H.stick(null, last) : toast('اكتب نصًا إنجليزيًا أول.');
}
