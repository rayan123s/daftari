// الملصقات الجاهزة وعناصرك المحفوظة.
import * as S from './store.js';
import * as K from './ink.js';
import * as IO from './io.js';
import { el, btn, pop, sure, prefs, pref } from './util.js';
const F = '"El Messiri","Readex Pro",sans-serif';
const note = (c, d) => [150, 150, g => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.lineTo(150, 0); g.lineTo(150, 150); g.lineTo(34, 150); g.lineTo(0, 116); g.fill(); g.fillStyle = d; g.beginPath(); g.moveTo(0, 116); g.lineTo(34, 116); g.lineTo(34, 150); g.fill(); }];
const tag = (t, c, i = '#fff') => { const w = 44 + t.length * 13; return [w, 44, g => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, 44); g.lineTo(0, 44); g.lineTo(12, 22); g.fill(); g.fillStyle = i; g.font = `700 23px ${F}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl'; g.fillText(t, w / 2 + 5, 23); }]; };
const path = (d, c, line) => [72, 72, g => { g.scale(3, 3); const p = new Path2D(d); if (line) { g.strokeStyle = c; g.lineWidth = 3; g.lineCap = g.lineJoin = 'round'; g.stroke(p); } else { g.fillStyle = c; g.fill(p); } }];
const STICK = {
  n1: note('#ffe08a', '#e0b84c'), n2: note('#f7b9a4', '#d98a70'), n3: note('#b9d8b4', '#8bb384'), n4: note('#b5cbe6', '#86a3c6'),
  t1: tag('مهم', '#9c3d2e'), t2: tag('للاختبار', '#31476b'), t3: tag('راجعها', '#2f5d50'), t4: tag('واجب', '#7a4b6d'), t5: tag('قانون', '#d79a3c', '#2b1a0f'), t6: tag('مثال', '#c46a3a', '#2b1a0f'),
  star: path('M12 2l3 6.500 7 .9-5.200 4.800 1.400 7L12 17.700 5.800 21.200l1.400-7L2 9.400l7-.9z', '#d79a3c'), heart: path('M12 21C5 15.500 2 12 2 8a5 5 0 0 1 10-1.500A5 5 0 0 1 22 8c0 4-3 7.500-10 13z', '#9c3d2e'),
  ok: path('M4 13l5 5L20 6', '#2f7d5f', 1), no: path('M5 5l14 14M19 5L5 19', '#b3392b', 1), ex: path('M12 3v11M12 20h.01', '#b3392b', 1), q: path('M7 8a5 5 0 1 1 7 4.600c-1.500.8-2 1.600-2 3M12 20.500h.01', '#31476b', 1), up: path('M12 21V4M5 11l7-7 7 7', '#31476b', 1), left: path('M21 12H4M11 5l-7 7 7 7', '#31476b', 1),
};
const canvas = ([w, h, f], s) => { const c = el('canvas', { width: w * s, height: h * s }), g = c.getContext('2d'); g.scale(s, s); f(g); return c; };
export function open(anchor, addImage, addObjs) {
  const box = el('div', { class: 'stk' }), mine = [...S.items.values()].filter(i => i.t === 'el'); let close;
  const put = async k => {
    close(); const s = STICK[k], M = prefs.stk || {}; let id = M[k];
    if (!id || !(await S.get('blobs', id))) { await document.fonts?.load(`700 23px ${F}`, 'ا').catch(() => {}); const c = canvas(s, 4), b = await new Promise(r => c.toBlob(r, 'image/png')); id = await S.putBlob(b, 'ملصق'); pref('stk', { ...M, [k]: id }); }
    addImage(id, s[0], s[1]);
  };
  const grp = f => el('div', { class: 'stg' }, Object.entries(STICK).filter(([k]) => f.test(k)).map(([k, s]) => { const b = el('button', { type: 'button', onclick: () => put(k) }, canvas(s, 2)); b.setAttribute('aria-label', 'ملصق'); return b; }));
  box.append(el('h3', {}, 'ملاحظات لاصقة'), grp(/^n\d/), el('h3', {}, 'عناوين'), grp(/^t/), el('h3', {}, 'رموز'), grp(/^(star|heart|ok|no|ex|q|up|left)$/), el('h3', {}, 'عناصري'));
  if (!mine.length) box.append(el('p', {}, 'حدد أي رسمة بأداة التحديد ثم اضغط «حفظ كعنصر»، وتلقاها هنا في كل دفاترك.'));
  else box.append(el('div', { class: 'stg my' }, mine.map(i => {
    const w = i.bb[2] - i.bb[0], h = i.bb[3] - i.bb[1], k = Math.min(3, 200 / Math.max(w, h)), c = el('canvas', { width: Math.max(8, w * k), height: Math.max(8, h * k) });
    const draw = () => { const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, -i.bb[0] * k, -i.bb[1] * k); i.objs.forEach(o => K.drawObj(g, o, false, id => IO.image(id, draw))); }; draw();
    const b = el('button', { type: 'button', onclick() { close(); addObjs(i.objs, i.bb); } }, c); b.setAttribute('aria-label', 'عنصر محفوظ');
    return el('div', {}, b, btn('x', 'حذف العنصر', async () => { close(); if (await sure('تحذف العنصر؟', 'ينحذف من عناصرك المحفوظة، ونسخه داخل الدفاتر تبقى.')) S.destroy(i); }, 'ib sm'));
  })));
  close = pop(anchor, box);
}
