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
export function reset() { auto = false; ses++; note2 = ''; $('#trp')?.remove(); $('#trbar').hidden = true; }

// ——— بيانات الصفحة ———
const VER = 1;
const say = t => { note2 = t || ''; const s = $('#trbar .st'); if (s) s.textContent = t || HINT; };
const HINT = 'المس كلمة أو فقرة، أو ارسم مربعًا بالقلم حول أي جزء';
const objs = async p => { if (!p.objs) await H.need(p); return p.objs || []; };
async function data(p) {                         // الفقرات مع ترجمتها، من المحفوظ إن وجد
  if (p.ar) return p.ar;
  const c = await S.get('thumbs', 'ar:' + p.m.i).catch(() => null); if (c?.v === VER && c.bl.length) return p.ar = { bl: c.bl, ob: c.ob, done: true };
  const all = await R.blocks(p.m, await objs(p), () => say('أقرأ النص من الصورة…')), ok = b => !b.code && R.worth(b.t), B = all.filter(ok), ob = all.filter(b => !ok(b)).map(b => ({ bb: b.bb }));
  const bl = B.map(({ t, bb, fs, n, x0, x1 }) => ({ en: t, bb, fs, n, mid: centred(x0, x1, n, p.m.w) }));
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
    const L = [...n.values()].sort((a, b) => b[0] - a[0]).map(q => [q[0], q[1] / q[0] | 0, q[2] / q[0] | 0, q[3] / q[0] | 0]), bg = L[0], far = q => Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]) + Math.abs(q[3] - bg[3]), top = Math.max(0, ...L.map(far)), fg = L.filter(q => far(q) > top * .7)[0];
    b.bg = `rgb(${bg.slice(1).map(v => v > 246 ? 255 : v)})`; b.fg = fg && top > 200 ? `rgb(${fg.slice(1)})` : bg[1] + bg[2] + bg[3] > 380 ? '#1b1b1b' : '#fff';
  }
  c.width = 0;
}
const arabic = t => (t.match(/[\u0620-\u064a]/g) || []).length > (t.match(/[A-Za-z\u00c0-\u024f]/g) || []).length * .6;   // نص بلغة ثانية نتركه مثل ما هو
async function fill(p, step) {                   // يترجم ما بقي على دفعات حتى يظهر أول بأول
  const a = await data(p), me = ses, rest = a.bl.filter(b => b.ar == null);
  for (let i = 0; i < rest.length; i += 4) { const q = rest.slice(i, i + 4), r = await M.translate(q.map(b => b.en)); q.forEach((b, k) => { b.ar = arabic(r[k]) ? r[k] : ''; b.f = null; }); if (me !== ses) return a; step?.(a); }
  if (!a.done || rest.length) { a.done = true; if (a.bl.length) S.put('thumbs', { id: 'ar:' + p.m.i, v: VER, ob: a.ob, bl: a.bl.map(({ f, ...b }) => b) }).catch(() => {}); }
  return a;
}

// ——— الصفحة بالعربي في مكانها ———
function fit(b, m, all) {
  if (b.f) return b.f; const w = b.bb[2] - b.bb[0], h = b.bb[3] - b.bb[1];
  // نستفيد من الفراغ الموجود تحت الفقرة وعلى جنبها إذا احتجناه
  let low = m.h - 4, L = 6, X = m.w - 6;
  for (const o of all) { if (o === b) continue; if (o.bb[1] >= b.bb[3] - 2 && o.bb[0] < b.bb[2] && o.bb[2] > b.bb[0]) low = Math.min(low, o.bb[1] - 2); if (o.bb[1] < b.bb[3] && o.bb[3] > b.bb[1]) { if (o.bb[0] >= b.bb[2] - 2) X = Math.min(X, o.bb[0] - 6); if (o.bb[2] <= b.bb[0] + 2) L = Math.max(L, o.bb[2] + 6); } }
  const room = Math.min(low - b.bb[1], h + b.fs * .8), wide = b.n === 1 ? clamp(w * 1.5, w, b.mid ? 2 * Math.min(X - (b.bb[0] + b.bb[2]) / 2, (b.bb[0] + b.bb[2]) / 2 - L) : X - b.bb[0]) : w;
  let fs = Math.max(5, b.fs * .92), t;
  for (;;) { t = { k: 't', v: b.ar, w: Math.max(wide, 20), fs }; const n = K.textLayout(t).lines.length; if (n * fs * 1.42 <= Math.max(room, fs * 1.5) || fs <= b.fs * .55) break; fs *= .95; }
  const n = K.textLayout(t).lines, used = Math.max(...n.map(l => meas(l[0], fs))), W = Math.max(w, used), x = b.mid ? (b.bb[0] + b.bb[2]) / 2 - W / 2 : b.bb[0], H1 = Math.min(Math.max(h, n.length * fs * 1.42), Math.max(h * .97, low - b.bb[1]));
  return b.f = { fs, n: n.map(l => l[0].trim()), x, w: W, h: H1, top: (H1 - n.length * fs * 1.42) / 2 };
}
const mg = document.createElement('canvas').getContext('2d');
const meas = (s, fs) => { mg.font = `${fs}px ${K.FONT}`; return mg.measureText(s.trim()).width; };
export function draw(g, p) {
  if (!auto || !p.ar) return; g.save(); g.textBaseline = 'alphabetic'; g.direction = 'rtl';
  const l = p.ar.bl.filter(b => b.ar).map(b => [b, fit(b, p.m, [...p.ar.bl, ...p.ar.ob])]);
  for (const [b, f] of l) { g.fillStyle = b.bg; g.fillRect(f.x - 2, b.bb[1] - 1, f.w + 4, f.h + 2); }
  for (const [b, f] of l) { g.fillStyle = b.fg; g.font = `${f.fs}px ${K.FONT}`; g.textAlign = b.mid ? 'center' : 'right'; f.n.forEach((s, i) => g.fillText(s, b.mid ? f.x + f.w / 2 : f.x + f.w, b.bb[1] + f.top + f.fs * (1.42 * i + 1.06))); }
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
      try { const a = await fill(p, () => auto && H.render()); if (me !== ses) break; if (!a.bl.length && told) toast('ما لقيت كلامًا إنجليزيًا مطبوعًا في هذه الصفحة.'); told = false; }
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
async function saveCards(list) {
  const N = 'مصطلحات مترجمة'; let d = [...S.items.values()].find(i => i.t === 'deck' && !i.tr && i.name === N); if (!d) d = S.newItem('deck', N, null, { cards: [], c: 3 });
  const has = new Set(d.cards.map(c => c.q?.toLowerCase())), n = list.filter(x => !has.has(x.en.toLowerCase())); d.cards.push(...n.map(x => ({ i: uid(), q: x.en, a: x.ar }))); await S.saveItem(d);
  toast(n.length ? `انحفظت في بطاقات «${N}»` : 'محفوظة عندك من قبل.');
}
const clean = s => s.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)]+$/g, '').replace(/['’]s$/, '');
function phrase(b, w) {                          // لو الكلمة جزء من مصطلح نأخذ المصطلح كامل
  const i = b.words.indexOf(w); for (let n = 5; n > 1; n--) for (let s = Math.max(0, i - n + 1); s <= i && s + n <= b.words.length; s++) { const q = b.words.slice(s, s + n).map(x => x.t); if (q.slice(0, -1).some(x => /[.,;:?!)]$/.test(x))) continue; const t = clean(q.join(' ')); if (term(t)) return t; }
  return clean(w.t);
}
export async function tap(p, x, y) {
  if (!await M.ensure()) return; const at = H.screen(p, x, y);
  if (auto && p.ar) { const b = p.ar.bl.find(b => b.ar && x > b.bb[0] - 4 && x < b.bb[2] + 4 && y > b.bb[1] - 4 && y < b.bb[1] + (b.f?.h || 0) + 4); if (b) { const c = card(H.rect(p, b.bb)); c.set(full(p, b.en, b.ar, b.bb)); return; } }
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
  const body = el('div', { class: 'bd' }), P = el('aside', { id: 'trp' }, el('div', { class: 'ph' }, el('b', {}, 'النص وترجمته'), btn('x', 'إغلاق', closeSide)), body); $('#work').append(P); H.refit(); sideFill();
}
function closeSide() { $('#trp')?.remove(); H.refit(); }
let sideP = null;
async function sideFill() {
  const body = $('#trp .bd'), p = H.page(); if (!body) return; sideP = p; body.replaceChildren(el('p', { class: 'mut' }, 'أترجم…'));
  const list = a => { if (sideP !== p || !body.isConnected) return; const T = termsIn(a.bl.map(b => b.en).join(' . '), 14);
    body.replaceChildren(...[T.length && el('section', { class: 'terms' }, el('h3', {}, 'مصطلحات الصفحة'), el('ul', {}, T.map(t => el('li', {}, el('span', { dir: 'ltr', lang: 'en' }, t.en), el('span', {}, t.ar)))), el('button', { type: 'button', class: 'soft', icon: 'cards', onclick: () => saveCards(T) }, 'احفظها بطاقات')),
      ...a.bl.map(b => el('button', { type: 'button', class: 'pair', onclick: () => H.show(p, b.bb) }, el('span', { class: 'ar' }, b.ar || (b.ar == null ? '…' : 'ما انترجمت')), el('span', { class: 'src', dir: 'ltr', lang: 'en' }, b.en)))].filter(Boolean)); };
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
