// المكتبة: المجلدات والدفاتر والملفات.
import * as S from './store.js';
import * as IO from './io.js';
import * as Sync from './sync.js';
import * as Cards from './cards.js';
import * as Tasks from './tasks.js';
import { open as openNote, close as closeNote, paperForm, penLog } from './editor.js';
import { $, el, btn, icon, on, menu, dialog, ask, sure, toast, pref, prefs, fmtDate, fmtSize, uid, busy } from './util.js';

export const COLORS = ['#9c3d2e', '#2f5d50', '#d79a3c', '#31476b', '#7a4b6d', '#c46a3a', '#5b6b3a', '#3e3a39'];
const PT = ['', '<circle cx="66" cy="112" r="46"/><circle cx="18" cy="130" r="30" fill="#fff" opacity=".45"/>', '<path d="M0 92q12-12 25 0t25 0 25 0 25 0v45H0z"/><path d="M0 108q12-12 25 0t25 0 25 0 25 0v30H0z" fill="#fff" opacity=".4"/>', '<path d="M-10 134 100 60v22L-10 156zM-10 100 100 26v10L-10 110z"/>', Array.from({ length: 35 }, (_, i) => `<circle cx="${8 + (i % 5) * 20}" cy="${10 + (i / 5 | 0) * 20}" r="4.500"/>`).join(''), '<path d="M50 74l9 19 21 3-15 15 4 21-19-10-19 10 4-21-15-15 21-3z"/>'];
export function cover(cv = {}, name = '', cls = '') {
  const c = el('div', { class: 'cover ' + cls, style: `--c:${COLORS[cv.c] || COLORS[0]}` });
  c.innerHTML = `<svg class="pt" viewBox="0 0 100 133" preserveAspectRatio="xMidYMid slice" fill="#2a1609" style="fill:#2a1609"><g opacity=".2">${PT[cv.p] || ''}</g></svg>`;
  if (name && cls) c.append(el('div', { class: 'lb', dir: 'auto' }, name)); return c;
}
const count = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`;
const VERSION = 22;
let sec = prefs.sec || 'all', folder = null, q = '', deck = null;
const DOC = new Set(['note', 'folder', 'file']);
const lib = $('#library'), grid = $('#grid');
const inTrash = i => { for (let n = 0; i && n < 50; n++) { if (i.tr) return true; i = S.items.get(i.parent); } return false; };
const live = () => [...S.items.values()].filter(i => DOC.has(i.t) && !inTrash(i));
const go = (s, f = null) => { sec = s; folder = f; deck = null; q = $('#q').value = ''; if (!f) pref('sec', s); grid.scrollTop = 0; draw(); };

function list() {
  if (q) { const k = q.toLowerCase(); return live().filter(i => i.name.toLowerCase().includes(k)); }
  if (sec === 'trash') return [...S.items.values()].filter(i => i.tr && i.t !== 'task');
  if (sec === 'folders' && !folder) return live().filter(i => i.t === 'folder' && !S.items.get(i.parent));
  if (sec === 'fav') return live().filter(i => i.fav);
  if (sec === 'recent') return live().filter(i => i.t === 'note').sort((a, b) => b.o - a.o).slice(0, 24);
  return live().filter(i => (S.items.get(i.parent) ? i.parent : null) === folder);
}
let dq = 0; const draw = () => { if (!dq) dq = requestAnimationFrame(() => { dq = 0; if (!lib.hidden) paint(); }); };
export { draw };
function paint() {
  const L = live(), folders = L.filter(i => i.t === 'folder').sort((a, b) => a.name.localeCompare(b.name, 'ar')), F = S.items.get(folder);
  if (folder && (!F || inTrash(F))) folder = null; const D = S.items.get(deck); if (deck && (!D || D.tr)) deck = null;
  const nav = (id, ic, name, n) => el('button', { type: 'button', class: (folder ? 'folders' : sec) === id && !q ? 'on' : '', icon: ic, onclick: () => go(id) }, el('span', {}, name), n ? el('small', {}, n) : null);
  $('#nav').replaceChildren(nav('all', 'book', 'كل الدفاتر'), nav('recent', 'clock', 'الأخيرة'), nav('fav', 'star', 'المفضلة'), nav('folders', 'folder', 'المجلدات'), nav('cards', 'cards', 'البطاقات', Cards.decks().reduce((n, d) => n + Cards.due(d).length, 0)), nav('tasks', 'tasks', 'المهام', Tasks.dueCount()));
  $('#trashbtn').classList.toggle('on', sec === 'trash' && !folder);
  const own = !q && !folder && (sec === 'cards' || sec === 'tasks'), fo = sec === 'folders' && !folder && !q;
  $('#find').hidden = $('#sort').hidden = own; $('#newfolder').hidden = own || fo || sec !== 'all' && !folder; $('#new span').textContent = sec === 'cards' ? 'مجموعة جديدة' : fo ? 'مجلد جديد' : 'دفتر جديد';
  $('#where').textContent = q ? 'نتائج البحث' : folder ? F.name : { all: 'كل الدفاتر', recent: 'الأخيرة', fav: 'المفضلة', trash: 'المحذوفات', folders: 'المجلدات', cards: deck ? D.name : 'بطاقات المراجعة', tasks: 'المهام' }[sec];
  const cr = []; for (let f = S.items.get(F?.parent); f; f = S.items.get(f.parent)) { const id = f.id; cr.unshift(el('button', { onclick: () => go('folders', id) }, f.name), el('i', { icon: 'left' })); }
  $('#crumbs').replaceChildren(...(own && deck ? [el('button', { onclick: () => go('cards') }, 'كل المجموعات'), el('i', { icon: 'left' }), el('span', {}, D.name)] : folder && !q ? [el('button', { onclick: () => go('folders') }, 'المجلدات'), el('i', { icon: 'left' }), ...cr, el('span', {}, F.name)] : []));
  const by = prefs.sort || 'o', items = list(); if (sec !== 'recent' || q) items.sort((a, b) => (b.t === 'folder') - (a.t === 'folder') || (by === 'name' ? a.name.localeCompare(b.name, 'ar', { numeric: true }) : (b[by] || 0) - (a[by] || 0)));
  $('#new').hidden = sec === 'trash' && !folder || own && (sec === 'tasks' || !!deck); $('#paste').hidden = $('#import').hidden = sec === 'trash' && !folder || own || fo;
  grid.classList.toggle('own', own && (sec === 'tasks' || !!deck));
  if (own) { if (sec === 'tasks') { const v = Tasks.view(); if (grid.firstChild !== v || grid.children.length > 1) grid.replaceChildren(v); } else if (deck) grid.replaceChildren(Cards.deckView(D)); else { const L = Cards.decks(); grid.replaceChildren(...(L.length ? L.map(card) : [empty()])); } return status(); }
  if (!items.length) grid.replaceChildren(empty()); else {
    const old = new Map([...grid.children].filter(c => c.dataset.k).map(c => [c.dataset.k, c]));
    const next = items.map(i => { const k = [i.id, i.name, i.fav, i.tr, i.u, i.o, i._lo, i.t === 'folder' && S.children(i.id).filter(c => !c.tr).length].join('|'), c = old.get(k) || card(i); c.dataset.k = k; return c; });
    grid.replaceChildren(...next);
  }
  status();
}
function empty() {
  if (q) return el('div', { id: 'empty' }, el('h2', {}, 'ما لقينا شيء بهذا الاسم'), el('p', {}, 'جرّب كلمة أقصر، أو تأكد من المحذوفات.'));
  if (sec === 'trash') return el('div', { id: 'empty' }, el('h2', {}, 'المحذوفات فاضية'), el('p', {}, 'أي شيء تحذفه يبقى هنا إلى أن تمسحه نهائيًا.'));
  if (sec === 'fav') return el('div', { id: 'empty' }, el('h2', {}, 'ما عندك مفضلة بعد'), el('p', {}, 'افتح خيارات أي دفتر واختر «إضافة للمفضلة».'));
  if (sec === 'cards') return el('div', { id: 'empty' }, el('h2', {}, 'راجع ببطاقات سؤال وجواب'), el('p', {}, 'أنشئ مجموعة لكل مادة. البطاقة الصعبة ترجع لك أقرب، والسهلة تبتعد.'), el('button', { class: 'main', icon: 'plus', onclick: create }, 'مجموعة جديدة'));
  if (sec === 'folders' && !folder) return el('div', { id: 'empty' }, el('h2', {}, 'ما عندك مجلدات بعد'), el('p', {}, 'أنشئ مجلدًا لكل مادة أو ترم، ثم انقل له دفاترك.'), el('button', { class: 'main', icon: 'plus', onclick: newFolder }, 'مجلد جديد'));
  return el('div', { id: 'empty' }, el('div', { class: 'fan' }, cover({ c: 1 }), cover({ c: 0 }), cover({ c: 2 }), cover({ c: 3 })), el('h2', {}, folder ? 'المجلد فاضي' : 'ابدأ أول دفتر لك'), el('p', {}, 'اكتب بالقلم على ورق جاهز، أو جيب ملف PDF واكتب فوقه.'),
    el('div', { class: 'row' }, el('button', { class: 'main', icon: 'plus', onclick: newNote }, 'دفتر جديد'), el('button', { class: 'soft', icon: 'up', onclick: doImport }, 'استيراد ملف')));
}
function card(i) {
  const c = el('div', { class: 'it' }); let face, sub;
  if (i.t === 'folder') { const n = S.children(i.id).filter(c => !c.tr).length; face = el('div', { class: 'fold' }); const h = COLORS[i.c ?? 2]; face.innerHTML = `<svg viewBox="0 0 160 132"><path d="M8 26a12 12 0 0 1 12-12h40l14 15h66a12 12 0 0 1 12 12v72a12 12 0 0 1-12 12H20a12 12 0 0 1-12-12z" style="fill:${h}"/><path d="M8 26a12 12 0 0 1 12-12h40l14 15h66a12 12 0 0 1 12 12v72a12 12 0 0 1-12 12H20a12 12 0 0 1-12-12z" fill="#2a1609" opacity=".25"/><rect x="24" y="24" width="112" height="70" rx="5" fill="#fff"/><path d="M4 56a11 11 0 0 1 11-11h130a11 11 0 0 1 11 12l-5 58a12 12 0 0 1-12 11H21a12 12 0 0 1-12-11z" style="fill:${h}"/></svg>`; sub = n ? count(n, 'عنصر واحد', 'عنصران', 'عناصر', 'عنصرًا') : 'فاضي'; dropOn(c, i.id); }
  else if (i.t === 'deck') { const n = Cards.due(i).length; face = el('div', { class: 'cover dk', style: `--c:${COLORS[i.c ?? 3]}`, icon: 'cards' }); sub = Cards.nCards(i.cards.length); if (n) c.append(el('div', { class: 'due' }, `${n} لليوم`)); }
  else if (i.t === 'file') { face = el('div', { class: 'doc', icon: 'file' }, (i.name.split('.').pop() || '').slice(0, 5).toUpperCase()); sub = fmtSize(i.size); }
  else {
    const m = i.pages[0]; sub = `${count(i.pages.length, 'صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة')}، ${fmtDate(i.o)}`;
    if (m?.b) { const im = el('img', { alt: '' }); face = el('div', { class: 'cover pic' }, im, i.pdf && el('u', {}, 'PDF')); IO.thumb(i, m).then(d => (im.src = d)).catch(() => { im.replaceWith(el('span')); }); } else face = cover(i.cv, i.name);
  }
  if (i.fav) c.append(el('div', { class: 'fav' }));
  const o = el('button', { type: 'button', class: 'open', onclick: () => openItem(i) }, face); o.setAttribute('aria-label', 'فتح ' + i.name);
  c.append(o, el('div', { class: 'cap' }, el('div', {}, el('b', { dir: 'auto' }, i.name), el('small', {}, sub)), btn('more', 'خيارات ' + i.name, e => itemMenu(e.currentTarget, i))));
  c.addEventListener('contextmenu', e => { e.preventDefault(); itemMenu(c, i); });
  if (!i.tr) { c.draggable = true; c.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-daftari', i.id); e.dataTransfer.effectAllowed = 'move'; }); }
  return c;
}
function dropOn(e, id) {
  e.addEventListener('dragover', v => { if (v.dataTransfer.types.includes('text/x-daftari')) { v.preventDefault(); e.classList.add('over'); } });
  e.addEventListener('dragleave', () => e.classList.remove('over'));
  e.addEventListener('drop', v => { e.classList.remove('over'); const it = S.items.get(v.dataTransfer.getData('text/x-daftari')); if (it) { v.preventDefault(); v.stopPropagation(); moveTo(it, id); } });
}
function moveTo(it, id) { for (let f = S.items.get(id); f; f = S.items.get(f.parent)) if (f.id === it.id) return toast('ما ينفع تنقل المجلد داخل نفسه.'); it.parent = id; S.saveItem(it); toast(id ? `انتقل إلى ${S.items.get(id).name}` : 'انتقل إلى كل الدفاتر'); }
on('openat', ({ note, page }) => { note._lp = page; openItem(note); });
export function openItem(i) {
  if (i.tr) return toast('استرجعه أولًا حتى تفتحه.');
  if (i.t === 'folder') return go('folders', i.id);
  if (i.t === 'deck') { deck = i.id; return draw(); }
  if (i.t === 'note') { try { sessionStorage.open = i.id; } catch {} return openNote(i, () => { try { sessionStorage.removeItem('open'); } catch {} draw(); }); }
  return showFile(i);
}
async function getFile(i) { const b = await S.getBlob(i.b).catch(() => null); if (!b) { toast('الملف غير موجود على هذا الجهاز.'); return; } return IO.saveFile(i.name, new Blob([b.data], { type: b.type })); }
async function showFile(i) {
  if (IO.isMedia({ name: i.name, type: i.mime || '' })) return playFile(i);
  const r = await dialog(i.name, el('p', {}, `${fmtSize(i.size)}، أضيف ${fmtDate(i.created)}. هذا النوع ينحفظ كما هو، ولا يمكن الكتابة عليه. للكتابة فوقه احفظه من برنامجه بصيغة PDF ثم استورده.`), [{ label: 'إغلاق', value: null }, { label: 'تنزيل الملف', main: true, value: 1 }]);
  if (r) getFile(i);
}
async function playFile(i) {
  const b = await S.getBlob(i.b).catch(() => null); if (!b) return toast('الملف غير موجود على هذا الجهاز.');
  const type = IO.mediaType(i.name, b.type), u = URL.createObjectURL(new Blob([b.data], { type })), v = el(/^audio/.test(type) ? 'audio' : 'video', { controls: true, playsInline: true, preload: 'auto', class: 'big' }); v.setAttribute('playsinline', ''); v.src = u;
  const r = await dialog(i.name, el('div', { class: 'form' }, v), [{ label: 'إغلاق', value: null }, { label: 'تنزيل', value: 'dl' }, { label: 'حطه في دفتر', main: true, value: 'note' }]); v.pause(); v.removeAttribute('src'); URL.revokeObjectURL(u);
  if (r === 'dl') getFile(i); if (r === 'note') { busy('أجهّز الدفتر…'); try { const q = { b: i.b, ...(await IO.mediaInfo(i.b, i.name, type, true)) }; openItem(await IO.mediaNote(q, i.name, i.parent)); } catch (e) { console.warn(e); toast(IO.mediaErr(e)); } busy(); }
}
function itemMenu(a, i) {
  if (i.tr) return menu(a, [{ icon: 'restore', label: 'استرجاع', run() { i.tr = 0; S.saveItem(i); } }, { icon: 'trash', label: 'حذف نهائي', danger: true, run: async () => { if (await sure('حذف نهائي؟', `«${i.name}» ${i.t === 'folder' ? 'وكل ما بداخله ' : ''}ينمسح من كل أجهزتك وما يمكن استرجاعه.`)) S.destroy(i); } }]);
  menu(a, [{ icon: 'edit', label: 'تغيير الاسم', run: async () => { const n = await ask('الاسم الجديد', i.name); if (n) { i.name = n; S.saveItem(i); } } }, i.t !== 'deck' && { icon: 'star', label: i.fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة', run() { i.fav = i.fav ? 0 : 1; S.saveItem(i); } },
    (i.t === 'folder' || i.t === 'deck' || (i.t === 'note' && !i.pages[0]?.b)) && { icon: 'palette', label: i.t !== 'note' ? 'اللون' : 'الغلاف', run: () => look(i) }, i.t !== 'deck' && { icon: 'move', label: 'نقل إلى مجلد', run: () => pickFolder(i) },
    i.t === 'note' && { icon: 'copy', label: 'نسخة ثانية', run: () => dup(i) }, i.t === 'note' && { icon: 'pdf', label: 'تصدير PDF', run: () => IO.exportPdf(i) }, i.t === 'file' && { icon: 'down', label: 'تنزيل الملف', run: () => getFile(i) }, '-',
    { icon: 'trash', label: 'حذف', danger: true, run() { i.tr = Date.now(); S.saveItem(i); toast('انتقل إلى المحذوفات', { label: 'تراجع', run() { i.tr = 0; S.saveItem(i); } }); } }]);
}
async function dup(i) {
  const pages = [], pr = {}, n = S.newItem('note', i.name + ' (نسخة)', i.parent, { cv: i.cv, pdf: i.pdf, pr, rec: i.rec });
  for (const m of i.pages) { const p = { ...m, i: uid() }; pages.push(p); const o = await S.loadInk(m.i); if (o.length) { pr[p.i] = Date.now(); await S.put('inks', { id: p.i, u: pr[p.i], o }); } }
  n.pages = pages; await S.saveItem(n); for (const p of Object.keys(pr)) await S.mark('p:' + p + ':' + n.id);
}
function folderList(cur, pick, skip) {
  const box = el('div', { class: 'moves' }), fs = live().filter(f => f.t === 'folder' && f.id !== skip);
  const add = (id, name, d) => box.append(el('button', { type: 'button', class: cur === id ? 'on' : '', icon: id ? 'folder' : 'book', style: `--in:${d * 22}px;--fc:${id ? COLORS[S.items.get(id).c ?? 2] : '#d79a3c'}`, onclick: () => pick(id) }, el('span', {}, name), id && el('small', {}, (n => n ? count(n, 'ملف واحد', 'ملفان', 'ملفات', 'ملف') : 'فاضي')(S.children(id).filter(c => !c.tr).length)), el('i', { icon: 'check' })));
  add(null, 'كل الدفاتر', 0); const walk = (p, d) => fs.filter(f => (S.items.get(f.parent) ? f.parent : null) === p).forEach(f => { add(f.id, f.name, d); walk(f.id, d + 1); }); walk(null, 0);
  return box;
}
async function pickFolder(i) {
  const box = folderList(i.parent || null, id => { moveTo(i, id); box.closest('dialog').dispatchEvent(new Event('cancel', { cancelable: true })); }, i.id);
  if (box.children.length === 1) box.append(el('p', {}, 'ما عندك مجلدات بعد. أنشئ واحدًا من قسم المجلدات.'));
  dialog('نقل إلى', box, [{ label: 'إلغاء', value: null }]);
}
function coverForm(cv, nameOf) {
  const box = el('div', { class: 'covers' }), draw = () => box.replaceChildren(cover(cv, nameOf() || 'دفتر جديد', 'big'), el('div', {}, el('div', { class: 'row' }, COLORS.map((h, i) => el('button', { type: 'button', class: 'dotc' + (cv.c === i ? ' on' : ''), style: `--c:${h}`, 'aria-label': 'لون الغلاف ' + (i + 1), onclick() { cv.c = i; draw(); } }))), el('div', { class: 'row pts' }, PT.map((_, i) => el('button', { type: 'button', class: cv.p === i ? 'on' : '', 'aria-label': 'نقشة ' + (i + 1), onclick() { cv.p = i; draw(); } }, cover({ c: cv.c, p: i }, '', 'mini'))))));
  draw(); box.draw = draw; return box;
}
async function look(i) {
  if (i.t !== 'note') { const b = el('div', { class: 'row' }); let c = i.c ?? 2; const d = () => b.replaceChildren(...COLORS.map((h, n) => el('button', { type: 'button', class: 'dotc' + (n === c ? ' on' : ''), style: `--c:${h}`, 'aria-label': 'لون ' + (n + 1), onclick() { c = n; d(); } }))); d(); if (await dialog('اللون', b, [{ label: 'إلغاء', value: null }, { label: 'حفظ', main: true, value: 1 }])) { i.c = c; S.saveItem(i); } return; }
  const cv = { c: 0, p: 0, ...i.cv }; if (await dialog('غلاف الدفتر', coverForm(cv, () => i.name), [{ label: 'إلغاء', value: null }, { label: 'حفظ', main: true, value: 1 }])) { i.cv = cv; S.saveItem(i); }
}
export async function newNote() {
  const cv = { c: Math.floor(Math.random() * COLORS.length), p: 0 }, name = el('input', { type: 'text', id: 'newname', placeholder: 'اسم الدفتر', dir: 'auto', autocomplete: 'off' }); name.setAttribute('aria-label', 'اسم الدفتر');
  const cf = coverForm(cv, () => name.value), pf = paperForm(prefs.paper || {}); name.oninput = () => cf.draw();
  if (!await dialog('دفتر جديد', el('div', { class: 'paper', style: 'padding:0;gap:18px' }, name, cf, pf), [{ label: 'إلغاء', value: null }, { label: 'إنشاء', main: true, value: 1 }])) return;
  pref('paper', pf.val); const { t, c, w, h } = pf.val, it = S.newItem('note', name.value.trim() || 'دفتر ' + fmtDate(Date.now()), folder, { cv, pages: [{ i: uid(), w, h, t, c }], pr: {} });
  await S.saveItem(it); openItem(it);
}
const create = () => sec === 'cards' ? Cards.newDeck(id => { deck = id; draw(); }) : sec === 'folders' && !folder ? newFolder() : newNote();
async function newFolder() { const n = await ask('مجلد جديد', '', 'إنشاء'); if (n) { await S.saveItem(S.newItem('folder', n, folder, { c: Math.floor(Math.random() * COLORS.length) })); } }
async function take(files) { const m = await IO.importFiles(files, folder); if (m.length === 1 && m[0].t === 'note') openItem(m[0]); else if (m.length) toast(`انضاف ${m.length} من الملفات`); }
// الاختصار ينسخ الملف كنص Base64، لأن Safari ما يعطي الموقع ملف PDF منسوخًا
function decode(t) {
  let u; try { u = Uint8Array.from(atob(t.replace(/^data:[^,]*,/, '').replace(/[^A-Za-z0-9+/]/g, '')), c => c.charCodeAt(0)); } catch { return null; }
  const k = [['pdf', 'application/pdf', '%PDF'], ['png', 'image/png', '\x89PNG'], ['jpg', 'image/jpeg', '\xff\xd8\xff']].find(k => [...k[2]].every((c, i) => u[i] === c.charCodeAt(0)));
  return k && new File([u], 'x.' + k[0], { type: k[1] });
}
const NOFILE = 'ما فيه ملف منسوخ. شارك الملف من جديد واختر «دفتري».';
// زر «استلمه» أو «ملف مشترك». القراءة لازم تبدأ داخل الضغطة نفسها
export function receive() {
  let r; try { r = navigator.clipboard.readText(); } catch (e) { r = Promise.reject(e); }
  r.then(t => { const f = t && decode(t); f ? saveSheet(f) : noFile(!t ? NOFILE : `المنسوخ مو ملف PDF ولا صورة (${t.length} حرف، يبدأ بـ «${t.slice(0, 12)}»). شارك الملف من جديد واختر «دفتري».`); }, e => noFile(`الآيباد ما سمح بقراءة الملف (${e?.name || 'خطأ'}). جرّب مرة ثانية، واضغط «لصق» لما تطلع لك.`));
}
function noFile(why) {
  if ($('#pbox')) return; const box = el('textarea', { id: 'pbox', class: 'fld', rows: 2, placeholder: 'اضغط هنا مطولًا، ثم «لصق»', onpaste(e) { e.preventDefault(); const f = e.clipboardData.files[0] || decode(e.clipboardData.getData('text')); if (!f) return toast(NOFILE); shut(box); saveSheet(f); } });
  dialog('ما وصل الملف', el('div', { class: 'form' }, el('p', { role: 'status' }, why), el('label', { class: 'lab' }, 'أو الصقه بنفسك', box)), [{ label: 'إغلاق', value: null }]);
}
const shut = x => x.closest('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
// الآيباد يفتح التطبيق على الرئيسية دائمًا وما يقول إنه جاي من المشاركة، فنعرض زرًا صغيرًا ما يعطّل شيء
export function offer(always) {
  $('#offer')?.remove(); if (!always && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches) || document.querySelector('dialog,#study')) return;
  const bar = el('div', { id: 'offer', role: 'group' }), hide = () => bar.remove(); bar.setAttribute('aria-label', 'ملف مشترك');
  bar.append(el('span', { icon: 'file' }), el('b', {}, 'فيه ملف مشترك؟'), el('button', { type: 'button', class: 'main', onclick() { receive(); setTimeout(hide, 400); } }, 'استلمه')); document.body.append(bar); setTimeout(hide, lib.hidden ? 8000 : 20000);
  if (lib.hidden) { const out = e => { if (!bar.contains(e.target)) { hide(); removeEventListener('pointerdown', out, true); } }; addEventListener('pointerdown', out, true); }      // داخل الدفتر يختفي أول ما تكتب
}
// نافذة الحفظ: الملف في جهة، واسمه ومكانه في الجهة الثانية
async function saveSheet(f) {
  let pages, blob; const pdf = IO.isPdf(f); busy('أفتح الملف…');
  try {
    if (pdf) pages = await IO.pdfPages(f); else { const r = await IO.addImage(f), w = r.w > r.h ? 877 : 620; pages = [{ i: uid(), w, h: Math.round(w * r.h / r.w), b: r.id, c: 'white' }]; }
  } catch (e) { console.warn(e); busy(); return noFile('الملف وصل لكن ما انفتح، ممكن يكون خربان. شاركه من جديد.'); }
  if (!pages) return busy(); blob = pages[0].b;
  const guess = pdf && await IO.pageTitle(pages[0]).catch(() => ''); busy();
  let to = folder || (live().some(x => x.id === prefs.lastf && x.t === 'folder') ? prefs.lastf : null);
  const name = el('input', { type: 'text', id: 'pname', value: guess || 'ملف ' + fmtDate(Date.now()), dir: 'auto', autocomplete: 'off' }), wrap = el('div');
  const mk = el('button', { type: 'button', class: 'mk2', icon: 'folderPlus', async onclick() { const n = await ask('مجلد جديد', '', 'إنشاء'); if (!n) return; const d = S.newItem('folder', n, null, { c: Math.floor(Math.random() * COLORS.length) }); await S.saveItem(d); to = d.id; show(); } }, 'مجلد جديد');
  const body = el('div', { class: 'form' }, el('label', { class: 'lab' }, 'الاسم', el('span', { class: 'nm' }, name, el('i', { icon: 'edit' }))), el('div', { class: 'lab' }, 'المكان', wrap), mk), shot = el('div', { class: 'shot' }, el('div', { class: 'pg0', style: `aspect-ratio:${pages[0].w}/${pages[0].h}` }), el('small', {}, pdf ? `${count(pages.length, 'صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة')}، PDF` : 'صورة'));
  const res = dialog('حفظ الملف', body, [{ label: 'إلغاء', value: null }, { label: 'حفظ', main: true, value: 1 }]), dlg = body.closest('dialog'), ok = $('.acts .main', dlg);
  dlg.classList.add('sheet'); $('form', dlg).append(shot); $('#offer')?.remove(); const h = $('h2', dlg); h.tabIndex = -1; h.focus();      // حتى ما تنفتح لوحة المفاتيح لوحدها
  const show = () => { wrap.replaceChildren(folderList(to, id => { to = id; show(); })); ok.textContent = to ? `حفظ في ${S.items.get(to).name}` : 'حفظ في كل الدفاتر'; const o = $('.on', wrap), m = o.parentNode; m.scrollTop = Math.max(0, o.offsetTop - m.offsetTop - 60); }; show();
  IO.pageCanvas(pages[0], [], 520).then(c => $('.pg0', shot).append(c)).catch(console.warn);
  if (!await res) return S.dropBlobs([blob]);
  pref('lastf', to); await closeNote(); const it = S.newItem('note', name.value.trim() || 'ملف', to, { pages, ...(pdf && { pdf: 1 }), cv: { c: pdf ? 1 : 3, p: 0 }, pr: {} }); await S.saveItem(it); openItem(it);
}
async function doImport() { const f = await IO.pick(''); if (f.length) take(f); }

function status() {
  const s = Sync.state, map = { local: ['settings', 'الإعدادات والحفظ'], sync: ['cloud', 'أحفظ نسخة في السحابة…'], ok: ['cloud', 'محفوظ على الجهاز والسحابة'], wait: ['cloudOff', 'محفوظ على الجهاز، السحابة بالانتظار'], full: ['cloudOff', 'السحابة امتلأت'] }[s.mode], b = $('#status');
  b.innerHTML = icon(map[0]); b.title = map[1]; b.setAttribute('aria-label', map[1]);
}
// أرقام من آخر كتابة، تساعد نعرف سبب التقطيع
function penCheck() {
  const p = penLog, w = [...p.wait].sort((a, b) => a - b), ms = k => w.length ? Math.round(w[w.length * k | 0]) : 0, L = [['إصدار Safari', navigator.userAgent.match(/Version\/([\d.]+)/)?.[1] || 'غير معروف'], ['من القلم إلى الرسم', `${ms(.5)} إلى ${ms(.9)} جزء من الألف`], ['نقاط في كل حركة', (p.points / (p.moves || 1)).toFixed(1)], ['مواقع دقيقة', Math.round(100 * p.part / (p.moves || 1)) + '%'], ['ضربات', p.strokes], ['قطعها الآيباد', p.cancelled], ['ضاعت بدايتها أو نهايتها', p.missed], ['انوصلت بعد انقطاع', p.joined], ['نقاط مكررة انحذفت', p.repeated], ['أطول انقطاع إشارة', p.gap + ' جزء من الألف'], ['أبطأ رسمة', p.frame + ' جزء من الألف']];
  dialog('فحص القلم', p.strokes ? el('ul', { class: 'clist chk' }, L.map(([a, b]) => el('li', {}, el('span', {}, a), el('b', {}, b)))) : el('p', {}, 'افتح دفتر واكتب فيه شوي، ثم ارجع هنا.'), [{ label: 'تم', main: true, value: 1 }]);
}
// يمسح ملفات التطبيق المخزنة فقط ويجيب الأحدث. الدفاتر في مكان ثاني وما تتأثر.
async function update() {
  try { const r = await fetch(new URL('../sw.js', import.meta.url) + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw 0; } catch { return toast('التحديث يحتاج إنترنت. اتصل ثم جرّب مرة ثانية.'); }
  for (const r of await navigator.serviceWorker?.getRegistrations() || []) await r.unregister();
  for (const k of await caches.keys()) if (k !== 'daftari-tr') await caches.delete(k); location.reload();
}
async function storage() {
  const e = await navigator.storage?.estimate?.().catch(() => null), lo = []; for (const i of live()) if (i.t !== 'folder' && await Sync.localOnly(i)) lo.push(i.name);
  const theme = el('div', { class: 'seg' }, [['light', 'فاتح'], ['dark', 'ليلي'], ['auto', 'مثل الآيباد']].map(([k, n]) => el('button', { type: 'button', class: (prefs.theme || 'light') === k ? 'on' : '', onclick(e) { pref('theme', k); document.documentElement.dataset.theme = k; theme.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, n)));
  const body = el('div', { class: 'paper' }, theme, el('p', {}, { local: 'كل شغلك محفوظ داخل هذا الجهاز فقط. خذ نسخة احتياطية كل فترة.', sync: 'أحفظ نسخة في السحابة الآن.', ok: 'شغلك محفوظ على الجهاز، ومعه نسخة سحابية تظهر على أجهزتك الثانية.' }[Sync.state.mode] || Sync.state.note), e?.usage ? el('p', {}, `المستخدم على الجهاز: ${fmtSize(e.usage)}${e.quota ? ` من ${fmtSize(e.quota)} يسمح بها المتصفح` : ''}`) : null,
    lo.length ? el('p', {}, 'على هذا الجهاز فقط، لأن حجمها أو نوعها لا يدخل السحابة: ' + lo.join('، ')) : null,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'soft', icon: 'zip', onclick() { body.closest('dialog').dispatchEvent(new Event('cancel', { cancelable: true })); IO.backup(); } }, 'نسخة احتياطية كاملة'), el('button', { type: 'button', class: 'soft', icon: 'restore', async onclick() { const [f] = await IO.pick('.zip,application/zip', false); if (f) { body.closest('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true })); IO.restore(f); } } }, 'استرجاع نسخة')),
    el('div', { class: 'row' }, el('span', { style: 'flex:1' }, 'النسخة ' + VERSION), el('button', { type: 'button', class: 'soft', icon: 'edit', onclick: penCheck }, 'فحص القلم'), window.claude?.use ? null : el('button', { type: 'button', class: 'soft', icon: 'flip', onclick: update }, 'تحديث التطبيق')));
  dialog('الإعدادات والحفظ', body, [{ label: 'تم', main: true, value: 1 }]);
}
export function init() {
  $('#new').innerHTML = icon('plus'); $('#new').append(el('span', {}, 'دفتر جديد')); $('#import').innerHTML = icon('up') + '<span>استيراد</span>'; $('#sort').innerHTML = icon('sort'); $('#trashbtn').innerHTML = icon('trash'); $('#newfolder').innerHTML = icon('folderPlus'); $('#find i').innerHTML = icon('search');
  $('#new').onclick = create; $('#newfolder').onclick = newFolder; $('#trashbtn').onclick = () => go('trash'); $('#import').onclick = doImport; $('#paste').innerHTML = icon('paste') + '<span>ملف مشترك</span>'; $('#paste').onclick = receive; $('#status').onclick = storage;
  $('#q').oninput = e => { q = e.target.value.trim(); draw(); };
  $('#sort').onclick = e => menu(e.currentTarget, [['o', 'آخر استخدام'], ['created', 'تاريخ الإنشاء'], ['name', 'الاسم']].map(([k, n]) => ({ icon: k === 'name' ? 'text' : 'clock', label: n, on: (prefs.sort || 'o') === k, run() { pref('sort', k); draw(); } })));
  on('items', draw); on('sync', () => !lib.hidden && status()); on('full', () => toast('مساحة الجهاز امتلأت. احذف ملفات لا تحتاجها أو خذ نسخة احتياطية.'));
  let dn = 0; const hasF = e => e.dataTransfer?.types.includes('Files');
  addEventListener('dragenter', e => { if (hasF(e)) { dn++; $('#drop').hidden = false; } }); addEventListener('dragleave', e => { if (hasF(e) && --dn <= 0) { dn = 0; $('#drop').hidden = true; } });
  addEventListener('dragover', e => hasF(e) && e.preventDefault()); addEventListener('drop', e => { if (!hasF(e)) return; e.preventDefault(); dn = 0; $('#drop').hidden = true; if (lib.hidden) toast('ارجع للدفاتر ثم أفلت الملف هناك.'); else take([...e.dataTransfer.files]); });
  draw();
}
