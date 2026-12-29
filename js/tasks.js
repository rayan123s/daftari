// المهام: قائمة واحدة مرتبة حسب الموعد.
import * as S from './store.js';
import { el, btn, ask, toast } from './util.js';
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const all = () => [...S.items.values()].filter(i => i.t === 'task');
const today = () => iso(new Date());
export const dueCount = () => all().filter(t => !t.done && t.d && t.d <= today()).length;
const say = d => { const x = new Date(d + 'T12:00'), n = Math.round((x - new Date(today() + 'T12:00')) / 864e5); return n === 0 ? 'اليوم' : n === 1 ? 'بكرة' : n === -1 ? 'أمس' : new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'short' }).format(x); };
let box, list, name, date;
export async function add(n, d) { await S.saveItem(S.newItem('task', n, null, { d: d || '' })); }
export const focus = () => name?.focus();
export function view() {
  if (!box) {
    name = el('input', { type: 'text', id: 'tname', class: 'fld', placeholder: 'مهمة جديدة', dir: 'auto', autocomplete: 'off' }); name.setAttribute('aria-label', 'المهمة');
    date = el('input', { type: 'date', id: 'tdate', class: 'fld' }); date.setAttribute('aria-label', 'الموعد'); list = el('div');
    box = el('div', { class: 'tasks' }, el('form', { onsubmit(e) { e.preventDefault(); const v = name.value.trim(); if (!v) return name.focus(); add(v, date.value); name.value = ''; name.focus(); } }, name, date, el('button', { class: 'main', type: 'submit', icon: 'plus' }, 'إضافة')), list);
  }
  const t = today(), T = all(), by = (a, b) => (a.d || '9').localeCompare(b.d || '9') || a.created - b.created, open = T.filter(x => !x.done).sort(by);
  const G = [['متأخرة', open.filter(x => x.d && x.d < t), 'late'], ['اليوم', open.filter(x => x.d === t)], ['القادمة', open.filter(x => x.d > t)], ['بدون موعد', open.filter(x => !x.d)], ['خلصت', T.filter(x => x.done).sort((a, b) => b.done - a.done).slice(0, 40)]].filter(g => g[1].length);
  list.replaceChildren(...G.map(([n, L, c]) => el('section', { class: c || '' }, el('h2', {}, n), el('ul', {}, L.map(row)))), ...(G.length ? [] : [el('p', { class: 'none' }, 'ما عندك مهام. اكتب أول واحدة فوق، والموعد اختياري.')]));
  return box;
}
function row(t) {
  const c = el('input', { type: 'checkbox', checked: !!t.done, onchange() { t.done = c.checked ? Date.now() : 0; S.saveItem(t); } }), d = el('input', { type: 'date', value: t.d || '', onchange() { t.d = d.value; S.saveItem(t); } }); d.setAttribute('aria-label', 'موعد ' + t.name);
  return el('li', { class: t.done ? 'done' : '' }, el('label', {}, c, el('span', { dir: 'auto' }, t.name)), el('label', { class: 'when' }, t.d ? say(t.d) : 'أضف موعدًا', d),
    btn('edit', 'تعديل ' + t.name, async () => { const n = await ask('المهمة', t.name); if (n) { t.name = n; S.saveItem(t); } }, 'ib sm'), btn('trash', 'حذف ' + t.name, async () => { const { name, d, done } = t; await S.destroy(t); toast('انحذفت المهمة', { label: 'تراجع', run: () => S.saveItem(S.newItem('task', name, null, { d, done })) }); }, 'ib sm'));
}
