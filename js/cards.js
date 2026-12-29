// بطاقات المراجعة: مجموعات، ومراجعة متباعدة حسب ما تتذكر.
import * as S from './store.js';
import * as IO from './io.js';
import { emit, el, btn, dialog, ask, sure, toast, menu, uid, clamp } from './util.js';
const DAY = 864e5;
const endToday = () => new Date().setHours(23, 59, 59, 999);
export const decks = () => [...S.items.values()].filter(i => i.t === 'deck' && !i.tr).sort((a, b) => b.u - a.u);
export const due = d => d.cards.filter(c => (c.due || 0) <= endToday());
export const nCards = n => n === 1 ? 'بطاقة واحدة' : n === 2 ? 'بطاقتان' : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? 'بطاقات' : 'بطاقة'}`;
export async function newDeck(open) { const n = await ask('مجموعة بطاقات جديدة', '', 'إنشاء'); if (!n) return; const d = S.newItem('deck', n, null, { cards: [], c: Math.floor(Math.random() * 8) }); await S.saveItem(d); open?.(d.id); return d; }
const pic = (id, cls) => { const im = el('img', { alt: 'كتابة بخط اليد', class: cls || '' }); S.getBlob(id).then(b => { if (!b) return im.replaceWith(el('small', {}, 'الصورة غير موجودة على هذا الجهاز')); const u = URL.createObjectURL(new Blob([b.data], { type: b.type })); im.onload = im.onerror = () => URL.revokeObjectURL(u); im.src = u; }).catch(console.warn); return im; };
const side = (t, b) => [b && pic(b), t && el('span', { dir: 'auto' }, t)];
const area = (id, label, v = '') => { const a = el('textarea', { id, rows: 2, dir: 'auto', value: v, class: 'fld' }); return [el('label', { class: 'lab' }, label, a), a]; };

export async function editCard(d, c) {
  const [l1, q] = area('cq', 'السؤال', c?.q), [l2, a] = area('ca', 'الجواب', c?.a);
  const r = await dialog(c ? 'تعديل البطاقة' : 'بطاقة جديدة', el('div', { class: 'form' }, c?.qb && pic(c.qb, 'prev'), l1, c?.ab && pic(c.ab, 'prev'), l2), [{ label: 'إلغاء', value: null }, { label: 'حفظ', main: true, value: 1 }]);
  if (!r) return; const Q = q.value.trim(), A = a.value.trim(); if (!(Q || c?.qb) || !(A || c?.ab)) return toast('اكتب السؤال والجواب حتى تنحفظ البطاقة.');
  if (c) Object.assign(c, { q: Q, a: A }); else d.cards.push({ i: uid(), q: Q, a: A }); await S.saveItem(d);
}
async function quick(d) {
  const [l, a] = area('cm', 'كل سطر بطاقة: السؤال ثم = ثم الجواب'); a.rows = 8; a.placeholder = 'عاصمة اليابان = طوكيو\nderivative = المشتقة';
  if (!await dialog('إضافة عدة بطاقات', l, [{ label: 'إلغاء', value: null }, { label: 'إضافة', main: true, value: 1 }])) return;
  const L = a.value.split('\n').map(x => { const i = x.indexOf('='); return i > 0 && { i: uid(), q: x.slice(0, i).trim(), a: x.slice(i + 1).trim() }; }).filter(x => x && x.q && x.a);
  if (!L.length) return toast('ما لقينا أسطرًا فيها علامة =.'); d.cards.push(...L); await S.saveItem(d); toast('انضافت ' + nCards(L.length));
}
// من تحديد القلم إلى بطاقة: الصورة سؤال أو جواب
export async function fromInk(canvas, src) {
  let where = 'a', D = decks(), sel = D[0]?.id || '';
  const [l, t] = area('ci', 'السؤال'), lab = l.firstChild, im = el('img', { src: canvas.toDataURL(), alt: 'الجزء المحدد', class: 'prev' });
  const seg = el('div', { class: 'seg' }, [['a', 'المحدد هو الجواب'], ['q', 'المحدد هو السؤال']].map(([k, n]) => el('button', { type: 'button', class: k === where ? 'on' : '', onclick(e) { where = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); lab.textContent = k === 'a' ? 'السؤال' : 'الجواب'; } }, n)));
  const s = el('select', { id: 'cd', class: 'fld' }, D.map(d => el('option', { value: d.id }, d.name)), el('option', { value: '' }, 'مجموعة جديدة…')); s.value = sel;
  if (!await dialog('بطاقة من كتابتك', el('div', { class: 'form' }, im, seg, l, el('label', { class: 'lab' }, 'المجموعة', s)), [{ label: 'إلغاء', value: null }, { label: 'حفظ', main: true, value: 1 }])) return;
  const v = t.value.trim(); if (!v) return toast(where === 'a' ? 'اكتب السؤال حتى تنحفظ البطاقة.' : 'اكتب الجواب حتى تنحفظ البطاقة.');
  const d = S.items.get(s.value) || await newDeck(); if (!d) return;
  const b = await S.putBlob(await new Promise(r => canvas.toBlob(r, 'image/png')), 'بطاقة');
  d.cards.push(where === 'a' ? { i: uid(), q: v, a: '', ab: b, s: src } : { i: uid(), q: '', qb: b, a: v, s: src }); await S.saveItem(d); toast(`انحفظت في «${d.name}»`);
}

export function deckView(d) {
  const n = due(d).length, box = el('div', { class: 'deck' });
  box.append(el('div', { class: 'row' }, el('button', { class: 'main', type: 'button', icon: 'cards', disabled: !d.cards.length, onclick: () => study(d) }, n ? `راجع ${nCards(n)}` : 'راجع الكل'), el('button', { class: 'soft', type: 'button', icon: 'plus', onclick: () => editCard(d) }, 'بطاقة'), el('button', { class: 'soft', type: 'button', icon: 'zap', onclick: () => quick(d) }, 'إضافة عدة بطاقات')));
  if (!d.cards.length) box.append(el('p', { class: 'none' }, 'المجموعة فاضية. أضف بطاقة هنا، أو حدد جزءًا من كتابتك داخل أي دفتر واضغط «بطاقة مراجعة».'));
  else if (!n) box.append(el('p', { class: 'none' }, 'خلصت مراجعة اليوم. البطاقات ترجع لك في موعدها.'));
  box.append(el('ul', { class: 'clist' }, d.cards.map(c => el('li', {}, el('div', {}, side(c.q, c.qb)), el('div', {}, side(c.a, c.ab)), btn('more', 'خيارات البطاقة', e => menu(e.currentTarget, [{ icon: 'edit', label: 'تعديل', run: () => editCard(d, c) }, { icon: 'trash', label: 'حذف', danger: true, run: async () => { if (!await sure('تحذف البطاقة؟', 'ينحذف السؤال والجواب من هذه المجموعة.')) return; d.cards = d.cards.filter(x => x !== c); await S.saveItem(d); await S.dropBlobs([c.qb, c.ab].filter(Boolean)); } }]))))));
  return box;
}

// أربع درجات: كل ما كانت أسهل ابتعد موعدها
export function grade(c, g) {
  const ef = c.ef || 2.3, iv = c.iv || 0;
  if (!g) return { ef: Math.max(1.3, ef - .2), iv: 0, due: Date.now() };
  const e = Math.max(1.3, ef + [0, -.15, 0, .15][g]), v = iv < 1 ? [0, 1, 2, 4][g] : Math.max(iv + 1, Math.round(iv * [0, 1.2, e, e * 1.3][g]));
  return { ef: e, iv: v, due: new Date().setHours(0, 0, 0, 0) + v * DAY };
}
const days = v => v === 1 ? 'بكرة' : v === 2 ? 'بعد يومين' : `بعد ${v} ${v <= 10 ? 'أيام' : 'يومًا'}`;
// الصفحة التي طلعت منها البطاقة، إذا كانت باقية
function source(c) { const n = c.s && S.items.get(c.s.n), x = n && !n.tr ? n.pages.findIndex(m => m.i === c.s.p) : -1; return x < 0 ? null : { note: n, x, m: n.pages[x], b: c.s.b }; }
async function shotOf(q, w, h) {                 // قص من الصفحة حول المكان المقصود
  const { m, b } = q, k = w / h, z = b || [0, 0, m.w, m.w / k]; let W = clamp(Math.max(z[2] - z[0] + 60, (z[3] - z[1] + 60) * k, m.w * .5), 0, m.w), H = W / k; if (H > m.h) { H = m.h; W = Math.min(m.w, H * k); }
  const x = clamp((z[0] + z[2] - W) / 2, 0, m.w - W), y = clamp((z[1] + z[3] - H) / 2, 0, m.h - H), r = Math.min(2, devicePixelRatio || 1), f = await IO.pageCanvas(m, await S.loadInk(m.i), Math.min(2200, m.w * w * r / W)), s = f.width / m.w;
  const c = el('canvas', { width: W * s, height: H * s }); c.getContext('2d').drawImage(f, x * s, y * s, W * s, H * s, 0, 0, W * s, H * s); f.width = 0; return c;
}
export function study(d) {
  let q = due(d); if (!q.length) q = [...d.cards]; q = q.map(c => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const all = [...q], total = q.length, st = new Map(), root = el('div', { id: 'study' }); let shown = false, good = 0;
  const end = () => { root.remove(); removeEventListener('keydown', key); };
  const answer = async g => { const c = q.shift(); Object.assign(c, grade(c, g)); st.set(c, g ? 'k' : 'm'); if (g) good++; else q.push(c); shown = false; draw(); await S.saveItem(d); };
  const key = e => { if (document.querySelector('dialog')) return; if (e.key === 'Escape') end(); else if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); shown = true; draw(); } else if (shown && /^[1-4]$/.test(e.key)) answer(+e.key - 1); };
  const draw = () => {
    const c = q[0], pr = total <= 30 ? el('div', { class: 'prog seg2' }, all.map(x => el('i', { class: x === c ? 'o' : st.get(x) || '' }))) : el('div', { class: 'prog' }, el('i', { style: `width:${good / total * 100}%` }));
    const head = el('header', {}, btn('right', 'إنهاء المراجعة', end), el('b', { dir: 'auto' }, d.name), pr, el('span', { class: 'cnt' }, `${good} من ${total}`));
    if (!c) { root.replaceChildren(head, el('div', { class: 'fin' }, el('h2', {}, 'خلصت المراجعة'), el('p', {}, `راجعت ${nCards(total)}. كل بطاقة ترجع لك في موعدها.`), el('button', { class: 'main', type: 'button', onclick: end }, 'تم'))); return; }
    const src = source(c), card = el(shown ? 'div' : 'button', { ...(!shown && { type: 'button' }), class: 'fc' + (shown ? ' open' : ''), onclick() { if (!shown) { shown = true; draw(); } } }, el('small', {}, 'السؤال'), el('div', { class: 'q' }, side(c.q, c.qb)), shown ? el('div', { class: 'a' }, el('small', {}, 'الجواب'), side(c.a, c.ab)) : el('small', { class: 'tapme' }, 'فكّر في الجواب، ثم المس البطاقة'));
    let pg = null;
    if (src) {
      const open = el('button', { type: 'button', class: 'goto', icon: 'book', onclick() { end(); emit('openat', { note: src.note, page: src.x }); } }, `من صفحة ${src.x + 1}، افتحها`);
      pg = el('div', { class: 'spg' + (shown ? '' : ' wait') }, shown ? open : el('p', {}, `من «${src.note.name}»`, el('br'), 'الصفحة تظهر مع الجواب'));
      if (shown) requestAnimationFrame(() => { const r = pg.getBoundingClientRect(); if (r.width) shotOf(src, r.width, r.height).then(v => pg.isConnected && pg.prepend(v)).catch(e => { console.warn(e); pg.prepend(el('p', {}, 'الصفحة غير موجودة على هذا الجهاز.')); }); });
    }
    root.replaceChildren(head, el('div', { class: 'duo' + (pg ? ' two' : '') }, card, pg || ''), el('div', { class: 'gr4' + (shown ? '' : ' hid') }, ['نسيت', 'صعبة', 'عرفتها', 'سهلة'].map((n, g) => el('button', { type: 'button', class: 'g' + g, disabled: !shown, onclick: () => answer(g) }, el('b', {}, n), el('small', {}, g ? days(grade(c, g).iv) : 'الآن')))));
  };
  draw(); document.body.append(root); addEventListener('keydown', key);
}
