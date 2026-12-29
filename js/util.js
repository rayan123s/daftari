import { I } from './icons.js';
export const $ = (s, r = document) => r.querySelector(s);
export const bus = new EventTarget();
export const emit = (t, d) => bus.dispatchEvent(new CustomEvent(t, { detail: d }));
export const on = (t, f) => bus.addEventListener(t, e => f(e.detail));
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => (b % 36).toString(36)).join('') + (Date.now() % 46656).toString(36);
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n] || ''}</svg>`;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ينشئ عنصرًا؛ النصوص تمر عبر textContent دائمًا
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'icon') e.innerHTML = icon(v);
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}
export const btn = (ic, label, onclick, cls = 'ib') => {
  const b = el('button', { class: cls, type: 'button', onclick, title: label, icon: ic });
  b.setAttribute('aria-label', label);
  return b;
};

let toastT;
export function toast(msg, action) {
  const t = $('#toast');
  t.replaceChildren(el('span', {}, msg));
  if (action) t.append(el('button', { onclick() { t.className = ''; action.run(); } }, action.label));
  t.className = 'on';
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), action ? 6000 : 3200);
}
export function busy(msg) { const b = $('#busy'); b.hidden = !msg; if (msg) $('span', b).textContent = msg; }

// نافذة منبثقة بجانب زر
let closePop = null;
export const popOpen = () => !!closePop;
export function pop(anchor, content, cls = '') {
  closePop?.();
  const p = el('div', { class: 'pop ' + cls }, content);
  document.body.append(p);
  const a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
  const w = p.offsetWidth, h = p.offsetHeight;
  p.style.left = clamp(a.left + a.width / 2 - w / 2, 10, Math.max(10, innerWidth - w - 10)) + 'px';
  p.style.top = (a.bottom + h + 12 < innerHeight ? a.bottom + 8 : a.top - h - 8 > 8 ? a.top - h - 8 : Math.max(10, innerHeight - h - 10)) + 'px';
  const out = e => { if (!p.contains(e.target)) { close(); if (anchor.contains?.(e.target)) { e.stopPropagation(); swallow(); } } };
  const swallow = () => addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true });
  const key = e => e.key === 'Escape' && close();
  const close = () => { p.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', key); closePop = null; };
  setTimeout(() => closePop === close && addEventListener('pointerdown', out, true));
  addEventListener('keydown', key);
  closePop = close;
  return close;
}
export function menu(anchor, items) {
  const box = el('div', { class: 'menu', role: 'menu' });
  const close = pop(anchor, box);
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { box.append(el('hr')); continue; }
    const b = el('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', icon: it.icon, onclick() { close(); it.run(); } });
    b.append(el('span', {}, it.label));
    if (it.on) b.append(el('i', { icon: 'check' }));
    box.append(b);
  }
  // المقاس يتغير بعد إضافة العناصر، فنعيد وضعها
  const p = box.parentNode, a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, w = p.offsetWidth, h = p.offsetHeight;
  p.style.left = clamp(a.left + a.width / 2 - w / 2, 10, Math.max(10, innerWidth - w - 10)) + 'px';
  p.style.top = clamp(a.bottom + h + 12 < innerHeight ? a.bottom + 8 : a.top - h - 8, 10, Math.max(10, innerHeight - h - 10)) + 'px';
}

export function dialog(title, body, actions) {
  return new Promise(res => {
    const d = el('dialog', { class: 'dlg' });
    const done = v => { d.close(); d.remove(); res(v); };
    const f = el('form', { onsubmit(e) { e.preventDefault(); done(actions.find(a => a.main)?.value ?? true); } },
      el('h2', {}, title), body,
      el('div', { class: 'acts' }, actions.map(a => el('button', { type: a.main ? 'submit' : 'button', class: (a.main ? 'main ' : '') + (a.danger ? 'danger' : ''), onclick: a.main ? null : () => done(a.value) }, a.label))));
    d.append(f);
    d.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    d.addEventListener('pointerdown', e => e.target === d && done(null));
    document.body.append(d);
    d.showModal();
  });
}
export async function ask(title, value = '', label = 'حفظ') {
  const i = el('input', { type: 'text', value, dir: 'auto', id: 'ask-name', autocomplete: 'off' });
  i.setAttribute('aria-label', title);
  setTimeout(() => { i.focus(); i.select(); }, 50);
  const r = await dialog(title, i, [{ label: 'إلغاء', value: null }, { label, main: true, value: true }]);
  return r ? i.value.trim() : null;
}
export const sure = (title, text, label = 'حذف') =>
  dialog(title, el('p', {}, text), [{ label: 'إلغاء', value: false }, { label, main: true, danger: true, value: true }]);

export const prefs = JSON.parse((() => { try { return localStorage.getItem('daftari') } catch { return null } })() || '{}');
export function pref(k, v) { prefs[k] = v; try { localStorage.setItem('daftari', JSON.stringify(prefs)); } catch {} }
export const fmtDate = t => new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'short' }).format(t);
export const fmtSize = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
