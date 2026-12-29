// يقرأ النص الإنجليزي من الصفحة مع مكانه: من نص PDF مباشرة، أو من الصورة إذا كانت الصفحة مصوّرة.
import * as IO from './io.js';
import * as K from './ink.js';
import { ocr } from './translate.js';

const med = a => [...a].sort((x, y) => x - y)[a.length >> 1] || 0;
const box = l => { const x = Math.min(...l.map(w => w.x)), y = Math.min(...l.map(w => w.y)); return { x, y, w: Math.max(...l.map(w => w.x + w.w)) - x, h: Math.max(...l.map(w => w.y + w.h)) - y }; };
const BUL = /^([•▪◦●■□–*-]|\(?\d{1,3}[.)]|\(?[a-hA-H][.)])$/;
const mc = document.createElement('canvas').getContext('2d'); mc.font = '100px sans-serif';

// أسطر من عناصر PDF
async function pdfLines(m) {
  const d = await IO.pdfDoc(m.b); if (!d) return null;
  const p = await d.getPage(m.n + 1), v0 = p.getViewport({ scale: 1 }), V = p.getViewport({ scale: m.w / v0.width }).transform, tc = await p.getTextContent(), lines = []; let cur = null;
  for (const it of tc.items) {
    if (!it.str?.trim()) { if (cur && it.str) cur.sp = true; continue; }
    const t = it.transform, a = V[0] * t[0] + V[2] * t[1], b = V[1] * t[0] + V[3] * t[1], x = V[0] * t[4] + V[2] * t[5] + V[4], y = V[1] * t[4] + V[3] * t[5] + V[5], k = Math.hypot(V[0], V[1]);
    if (Math.abs(b) > Math.abs(a) * .2 || a <= 0) continue;                    // نص مائل أو مقلوب
    const fs = Math.hypot(V[0] * t[2] + V[2] * t[3], V[1] * t[2] + V[3] * t[3]) || a, w = it.width * k, mono = tc.styles[it.fontName]?.fontFamily === 'monospace';
    const s = it.str, full = mc.measureText(s).width || 1, words = []; for (const q of s.matchAll(/\S+/g)) { const x0 = mc.measureText(s.slice(0, q.index)).width / full * w, x1 = mc.measureText(s.slice(0, q.index + q[0].length)).width / full * w; words.push({ t: q[0].replace('¨ı', 'ï'), x: x + x0, y: y - fs * .82, w: x1 - x0, h: fs * 1.06 }); }
    const gap = cur ? x - cur.end : 0, same = cur && Math.abs(y - cur.base) < Math.max(fs, cur.fs) * .45 && gap > -fs * .6 && gap < Math.max(fs, cur.fs) * 1.9;
    if (!same) lines.push(cur = { words: [], base: y, fs, end: x, fonts: {}, mono: 0, n: 0 });
    if (same && !cur.sp && !/^\s/.test(s) && gap < fs * .17 && cur.words.length) { const l = cur.words.at(-1), f = words.shift(); l.t += f.t; l.w = f.x + f.w - l.x; }
    cur.words.push(...words); cur.sp = /\s$/.test(s); cur.end = x + w; cur.n += s.length; cur.mono += mono ? s.length : 0; cur.fonts[it.fontName] = (cur.fonts[it.fontName] || 0) + s.length;
    if (s.length > 3 && fs > cur.fs) { cur.fs = fs; cur.base = y; }
  }
  p.cleanup();
  return lines.filter(l => l.words.length).map(l => ({ ...l, ...box(l.words), font: Object.entries(l.fonts).sort((a, b) => b[1] - a[1])[0][0], code: l.mono > l.n * .6 || codey(l.words.map(w => w.t).join(' ')) }));
}
// أسطر متتالية بنفس المقاس وتحت بعض تصير فقرة واحدة
function group(lines) {
  const out = [];
  for (const l of [...lines].sort((a, b) => a.base - b.base || a.x - b.x)) {
    let best = null;
    if (!BUL.test(l.words[0].t)) for (const b of out) {
      const p = b.at(-1), dy = l.base - p.base, ov = Math.min(l.x + l.w, p.x + p.w) - Math.max(l.x, p.x);
      if (dy < l.fs * .5 || dy > Math.max(l.fs, p.fs) * 1.75 || ov < Math.min(l.w, p.w) * .4 || Math.max(l.fs, p.fs) / Math.min(l.fs, p.fs) > 1.22 || l.code !== p.code) continue;
      const t0 = b[0].words; if (BUL.test(t0[0].t) && t0[1] && l.x < t0[1].x - l.fs * .4) continue;
      if (b.length > 1 && dy > (p.base - b.at(-2).base) * 1.25) continue;
      if (/[.?!:]$/.test(p.words.at(-1).t) && /^[A-Z]/.test(l.words[0].t) && dy > l.fs * 1.4) continue;
      if (l.x > p.x + l.fs * .8 && l.x < p.x + l.fs * 3 && /[.?!:)]$/.test(p.words.at(-1).t) && /^[A-Z]/.test(l.words[0].t)) continue;      // بداية فقرة بمسافة
      if (b.length === 1 && p.w < l.w * .5 && /^[A-Z0-9(]/.test(l.words[0].t)) continue;      // عنوان قصير فوق فقرة
      if (l.font !== p.font && p.w < l.w * .85) continue;
      if (/[.?!:]$/.test(p.words.at(-1).t) && p.w < Math.max(...b.map(q => q.w), l.w) * .72) continue;
      if (!best || dy < best.dy) best = { b, dy };
    }
    if (best) best.b.push(l); else out.push([l]);
  }
  return out;
}
const MATHW = /^(sin|cos|tan|sec|csc|cot|log|lim|max|min|exp|arcsin|arccos|arctan|dx|dy|dt|du)$/i;
const codey = t => /^\s*#\s*include|[;{}]\s*$|\bc(out|in)\s*(<<|>>)|\b(int|float|double|char|bool|void|string)\s+\w+\s*(\[|=|\()|\w\(\)\s*[;{]|::|\w\s*\+=/.test(t) && (t.match(/\w+/g) || []).length < 14;
// هل يستاهل ترجمة؟ نتجاهل المعادلات والأكواد وأرقام الصفحات
export function worth(t) {
  const w = (t.match(/[A-Za-z]{3,}/g) || []).filter(x => !MATHW.test(x)), solid = t.replace(/\s/g, ''), L = (t.match(/[A-Za-z]/g) || []).length;
  if (!w.length || L < solid.length * .5 || (t.match(/[ğşıİŞĞ]/g) || []).length > t.length * .012) return false;      // تركي وليس إنجليزيًا
  if (codey(t) || (/https?:|\w@\w/.test(t) && w.length < 6)) return false;
  return !(/[=∫∑√≤≥]/.test(t) && w.length < 3);
}
function make(ls) {
  const words = []; let t = '';
  for (const l of ls) for (const [i, w] of l.words.entries()) {
    const hy = !i && t && /[a-z]-$/.test(t) && /^[a-z]/.test(w.t); if (hy) t = t.slice(0, -1); else if (t) t += ' ';
    words.push({ ...w, at: t.length }); t += w.t;
  }
  const b = box(ls), fs = med(ls.map(l => l.fs));
  return { t, words, bb: [b.x, b.y, b.x + b.w, b.y + b.h], fs, n: ls.length, x0: ls.map(l => l.x), x1: ls.map(l => l.x + l.w), code: ls.every(l => l.code) };
}
// أسطر الصورة تمر على نفس تجميع الفقرات
const fromOcr = (P, s, ox = 0, oy = 0) => group(P.flat().map(l => {
  const words = l.words.map(w => ({ t: w.t, x: w.x / s + ox, y: w.y / s + oy, w: w.w / s, h: w.h / s })); if (words.length > 1 && /^[+«»©*°·e]$/.test(words[0].t)) words[0].t = '•';
  const b = box(words), t = words.map(w => w.t).join(' '), low = /[gjpqy,;()]/.test(t), fs = b.h / (low ? .93 : .74); return { words, x: b.x, w: b.w, y: b.y - fs * .08, h: fs * 1.08, base: low ? b.y + b.h - fs * .21 : b.y + b.h, fs, font: '', code: codey(t) };
})).map(make);

// كل فقرات الصفحة. الصفحة المصوّرة تُقرأ بالتعرف على النص.
const memo = new Map();
export function blocks(m, objs, onOcr) {
  if (memo.has(m.i)) return memo.get(m.i);
  const go = (async () => {
    if (!m.b && !objs.some(o => o.k === 'i')) return [];
    const L = m.b && m.n != null ? await pdfLines(m).catch(e => { console.warn(e); return null; }) : null;
    if (L && L.reduce((n, l) => n + l.n, 0) > 25) return group(L).map(make);
    onOcr?.(); const c = await IO.pageCanvas(m, objs.filter(o => o.k === 'i'), Math.min(2000, m.w * 3)), r = fromOcr(await ocr(c), c.width / m.w); c.width = 0; return r;
  })();
  memo.set(m.i, go); go.catch(() => memo.delete(m.i)); if (memo.size > 60) memo.delete(memo.keys().next().value); return go;
}
export const forget = id => memo.delete(id);
// النص داخل مربع مرسوم
export async function region(m, objs, r, onOcr) {
  const inside = (await blocks(m, objs, onOcr)).map(b => { const w = b.words.filter(w => w.x + w.w / 2 > r[0] && w.x + w.w / 2 < r[2] && w.y + w.h / 2 > r[1] && w.y + w.h / 2 < r[3]); return w.length && { ...b, t: b.words.length === w.length ? b.t : w.map(x => x.t).join(' ') }; }).filter(Boolean);
  const typed = objs.filter(o => o.k === 't' && K.hitBB(K.bbox(o), r)).map(o => ({ t: o.v }));
  const all = [...inside, ...typed].filter(b => /[A-Za-z]{2}/.test(b.t)); if (all.length) return all.map(b => b.t);
  onOcr?.(); const s = Math.min(4, 2400 / m.w), c = await IO.pageCanvas(m, objs.filter(o => o.k !== 's' && o.k !== 'h'), m.w * s), x = Math.max(0, r[0]) * s, y = Math.max(0, r[1]) * s, w = Math.min(m.w, r[2]) * s - x, h = Math.min(m.h, r[3]) * s - y, q = document.createElement('canvas');
  if (w < 8 || h < 8) return []; q.width = w + 40; q.height = h + 40; const g = q.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, q.width, q.height); g.drawImage(c, x, y, w, h, 20, 20, w, h); c.width = 0;
  const out = fromOcr(await ocr(q), s); q.width = 0; return out.map(b => b.t).filter(t => /[A-Za-z]{2}/.test(t));
}
// أقرب كلمة للمسة
export function wordAt(B, x, y) {
  let best = null, d0 = 1e9;
  for (const b of B) { if (x < b.bb[0] - 8 || x > b.bb[2] + 8 || y < b.bb[1] - 6 || y > b.bb[3] + 6) continue; for (const w of b.words) { const d = Math.hypot(Math.max(w.x - x, 0, x - w.x - w.w), Math.max(w.y - y, 0, y - w.y - w.h)); if (d < d0) { d0 = d; best = { b, w }; } } }
  return d0 < 9 ? best : null;
}
export function sentence(t, at) { let s = 0; for (const q of t.matchAll(/[.?!]["”)]?\s+(?=[A-Z(“"0-9])/g)) { const e = q.index + q[0].length; if (/\b(Fig|Eq|Ch|Sec|vs|Dr|Mr|Prof|No|e\.g|i\.e|[A-Z])\.\s+$/.test(t.slice(Math.max(0, e - 9), e))) continue; if (e > at) return t.slice(s, e).trim(); s = e; } return t.slice(s).trim(); }
