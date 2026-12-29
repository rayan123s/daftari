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
  const q = await IO.pageItems(m); if (!q) return null; const { V, items, fonts } = q, lines = []; let cur = null;
  for (const it of items) {
    if (!it.str.trim()) { if (cur && it.str) cur.sp = true; continue; }
    const t = it.transform, a = V[0] * t[0] + V[2] * t[1], b = V[1] * t[0] + V[3] * t[1], x = V[0] * t[4] + V[2] * t[5] + V[4], y = V[1] * t[4] + V[3] * t[5] + V[5], k = Math.hypot(V[0], V[1]);
    if (Math.abs(b) > Math.abs(a) * .2 || a <= 0) continue;                    // نص مائل أو مقلوب
    const fs = Math.hypot(V[0] * t[2] + V[2] * t[3], V[1] * t[2] + V[3] * t[3]) || a, w = it.width * k, f = fonts[it.fontName] || {}, mono = f.mono && !/CMR|CMBX|CMTI/.test(f.name), mf = MFONT.test(f.name), ital = /ital|obli|CMMI|CMTI/i.test(f.name);
    const gap = cur ? x - cur.end : 0, big = cur ? Math.max(fs, cur.fs) : fs, same = cur && Math.abs(y - cur.base) < big * .5 && gap > -fs * .6 && gap < big * 1.9, sup = same && fs < cur.fs * .86 && y < cur.base - cur.fs * .16, sub = same && fs < cur.fs * .86 && y > cur.base + cur.fs * .06;
    const low = /CMSY|CMEX|MTEX|MTSY|LMMathE|LMMathS|TXEX|TXSY/i.test(f.name) && /[√∫∑∏∮⎧-⎭\uF8E0-\uF8FF]/.test(it.str), tall = /EX/i.test(f.name) ? 2.2 : 1.1;      // رموز TeX الكبيرة ترسم تحت خطها
    const s = sup ? raise(it.str) : it.str, full = mc.measureText(s).width || 1, words = []; for (const q of s.matchAll(/\S+/g)) { const x0 = mc.measureText(s.slice(0, q.index)).width / full * w, x1 = mc.measureText(s.slice(0, q.index + q[0].length)).width / full * w; words.push({ t: q[0].replace('¨ı', 'ï'), x: x + x0, y: y - fs * (low ? .04 : .82), w: x1 - x0, h: fs * (low ? tall : 1.06), mf: mf || sup || sub, ital }); }
    if (!same) lines.push(cur = { words: [], base: y, fs, end: x, fonts: {}, mono: 0, bold: 0, n: 0 });
    if (same && !cur.sp && !/^\s/.test(s) && gap < fs * .17 && cur.words.length) { const l = cur.words.at(-1), f = words.shift(), top = Math.min(l.y, f.y); l.h = Math.max(l.y + l.h, f.y + f.h) - top; l.y = top; if ((l.mf || f.mf) && !/[A-Za-z]{3}/.test(l.t + (f.mf ? '' : f.t))) l.mf = true; else if (l.mf !== f.mf && (sup || sub)) l.mf = l.t.length < 3; l.ital = l.ital && f.ital; l.t += f.t; l.w = f.x + f.w - l.x; }
    cur.words.push(...words); cur.sp = /\s$/.test(s); cur.end = x + w; cur.n += s.length; cur.mono += mono ? s.length : 0; cur.bold += /bold|black|heavy|semi|CMBX|demi|-medi\b/i.test(f.name) ? s.length : 0; cur.fonts[it.fontName] = (cur.fonts[it.fontName] || 0) + s.length;
    if (s.length > 3 && fs > cur.fs) { cur.fs = fs; cur.base = y; }
  }
  return gather(lines.filter(l => l.words.length).map(l => ({ ...l, ...box(l.words) }))).map(l => ({ ...l, ...box(l.words), font: Object.entries(l.fonts).sort((a, b) => b[1] - a[1])[0][0], strong: l.bold > l.n * .7, code: l.mono > l.n * .6 || codey(l.words.map(w => w.t).join(' ')) }));
}
const MFONT = /CMMI|CMSY|CMEX|MSBM|MSAM|EUFM|EUSM|symbol|MTMI|MTSY|MTEX|MT-?Extra|MathPi|MathematicalPi|Mathematica|Euclid|RMTMI|STIX.*(Math|Size)|CambriaMath|Universal-?Greek/i;
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ', '-': '⁻', '−': '⁻', '+': '⁺', '(': '⁽', ')': '⁾' };
const raise = t => [...t].every(c => SUP[c] || c === ' ') ? [...t].map(c => SUP[c] || c).join('') : t;
const proseW = t => (t.match(/[A-Za-z]{3,}/g) || []).some(x => !MATHW.test(x));
// أجزاء المعادلة داخل السطر (بسط ومقام وجذر) تجي منفصلة، فنرجعها لسطرها
function gather(L) {
  const txt = L.map(l => ({ ...l, sat: !proseW(l.words.map(w => w.t).join(' ')) && l.n < 26 })), near = (i, d) => { for (let j = i + d, n = 0; j >= 0 && j < txt.length && n < 9; j += d, n++) if (!txt[j].sat) return txt[j]; return null; }, own = new Map();
  txt.forEach((l, i) => {
    if (!l.sat) return; const pre = near(i, -1); if (BUL.test(l.words[0].t) && !(pre && Math.abs(pre.base - l.base) < l.fs * .3 && l.x > pre.x + pre.w - l.fs && l.x < pre.x + pre.w + l.fs * 3)) return; let best = null;
    for (const h of [near(i, -1), near(i, 1)]) { if (!h) continue; const dy = Math.abs(l.y + l.h / 2 - (h.base - h.fs * .3)), wrap = l.x > h.x - h.fs * .5 && l.x < h.x + h.w + h.fs * 1.9; if (dy < h.fs * 1.05 && wrap && l.h < h.fs * 2.6 && l.w < h.fs * 14 && (!best || dy < best.dy)) best = { h, dy }; }
    if (best) (own.get(best.h) || own.set(best.h, []).get(best.h)).push(l);
  });
  const out = [], gone = new Set([...own.values()].flat());
  for (const l of txt) {
    if (gone.has(l)) continue; const add = own.get(l); if (add) { for (const a of add) l.words.push(...a.words.map(w => ({ ...w, mf: w.mf || !/^[a-z]{2,}[.,;:]?$/i.test(w.t) }))); l.words.sort((a, b) => a.x - b.x || a.y - b.y); l.tall = true; Object.assign(l, box(l.words)); }
    const p = out.at(-1), gap = p ? l.x - p.x - p.w : 0;
    if (p && !l.sat && !p.sat && (add || p.tall) && Math.abs(p.base - l.base) < l.fs * .25 && gap > -l.fs * .6 && gap < l.fs * 1.9) { p.words = [...p.words, ...l.words].sort((a, b) => a.x - b.x || a.y - b.y); p.n += l.n; p.bold += l.bold; p.tall = true; for (const f in l.fonts) p.fonts[f] = (p.fonts[f] || 0) + l.fonts[f]; Object.assign(p, box(p.words)); continue; }
    out.push(l);
  }
  return out;
}
// أسطر متتالية بنفس المقاس وتحت بعض تصير فقرة واحدة
function group(lines) {
  const out = [];
  for (const l of [...lines].sort((a, b) => a.base - b.base || a.x - b.x)) {
    let best = null;
    if (!BUL.test(l.words[0].t)) for (const b of out) {
      const p = b.at(-1), dy = l.base - p.base, ov = Math.min(l.x + l.w, p.x + p.w) - Math.max(l.x, p.x);
      if (dy < l.fs * .5 || dy > Math.max(l.fs, p.fs) * (l.tall || p.tall ? 2.3 : 1.75) || ov < Math.min(l.w, p.w) * .4 || Math.max(l.fs, p.fs) / Math.min(l.fs, p.fs) > 1.22 || l.code !== p.code) continue;
      const t0 = b[0].words, fullw = p.x + p.w > l.x + l.w - l.fs * 2.5 && !/[.?!:]$/.test(p.words.at(-1).t); if (BUL.test(t0[0].t) && t0[1] && l.x < t0[1].x - l.fs * .4 && !(b.length > 1 ? l.x > p.x - l.fs * .6 : l.x > p.x - l.fs * 3 && (fullw || p.x + p.w > l.x + l.w - l.fs * .7))) continue;
      if (b.length > 1 && !l.tall && !p.tall && dy > (p.base - b.at(-2).base) * 1.25) continue;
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
// كلمات الفقرة، والمعادلات داخلها تتحول إلى رمز واحد (من PUA) ومعه مكانها الأصلي حتى تبقى بشكلها
export const PUA = 0xE100, MRE = /[\uE100-\uE1FF]/g;
const CORE = /[=<>≤≥≠≈±×÷√∫∑∏∞πθαβγδελμσφψωΔΩ∂∇^∈→∪∩·∣|⁰¹²³⁴-⁹⁺⁻ⁿ−]|^[+\/*[\]{}]$|^\|/u, OP = /[=<>≤≥≠≈±×÷√∫∑+\-−·/^(]$/, OP0 = /^[=<>≤≥≠≈±×÷+\-−·/^)²³⁰¹⁴-⁹ⁿ]/;
function kind(w, i) {
  const t = w.t.replace(/[.,;:?!]+$/, ''), b = t.replace(/^[(["“]+|[)\]"”]+$/g, ''); if (/[A-Za-z]{3,}/.test(t.replace(/\b(sin|cos|tan|sec|csc|cot|log|lim|max|min|exp)\b/gi, ''))) return 0; if (/^C\+\+/.test(t) || (!i && BUL.test(w.t))) return 0;
  if (w.mf || CORE.test(t) || /^[A-Za-z]\([^)]{1,8}\)$/.test(t) || /^\d*[a-z]\d*\/?\d*$/.test(b) && /[b-hj-z]/.test(b) && b.length < 4 && !/^(ft|in|cm|mm|kg|km|lb|yd|mi|ms|mg|by|my|of|or|to|we|so|no|up|us)$/.test(b)) return 2;
  if (/^[B-HJ-Z]$/.test(b) && w.ital) return 2;
  return MATHW.test(b) || /^[-−(]?[\d.,/]+\)?$/.test(t) || /^[+\-–−*/()[\]]+$/.test(t) ? 1 : 0;
}
function runs(words) {                           // أي الكلمات معادلة
  const k = words.map(kind), on = k.map(x => x === 2), end = i => /[,;:.?!]$/.test(words[i].t), brk = i => words[i].br || end(i - 1);
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < words.length; i++) if (!on[i] && k[i] === 1) { const L = i > 0 && on[i - 1] && !brk(i), R = i + 1 < words.length && on[i + 1] && !brk(i + 1); if ((L && (OP.test(words[i - 1].t) || OP0.test(words[i].t) || MATHW.test(words[i].t))) || (R && (OP0.test(words[i + 1].t) || OP.test(words[i].t) || MATHW.test(words[i].t)))) on[i] = true; }
  return on;
}
const HYP = /(^|[\s(-])(cross|self|well|one|two|three|four|five|high|low|long|short|right|left|real|time|large|small|half|full|open|closed|first|second|third|so|all|ever|free|object|user|end|end-to|step-by|state-of)-$/i;      // شرطة أصلية وليست كسر سطر
function make(ls) {
  const words = []; let t = '', en = '', last = null; const m = [], raw = ls.flatMap((l, n) => l.words.map((w, i) => ({ ...w, br: !i, base: l.base, lfs: l.fs, up: n ? ls[n - 1].base + l.fs * .24 : -1e9, dn: ls[n + 1] ? ls[n + 1].base - l.fs * .72 : 1e9 }))), code = ls.every(l => l.code), on = code ? [] : runs(raw);
  raw.forEach((w, i) => {
    const hy = w.br && t && /[a-z]-$/.test(t) && /^[a-z]/.test(w.t), keep = hy && HYP.test(t); if (hy) { if (!keep) t = t.slice(0, -1); } else if (t) t += ' ';
    words.push({ ...w, at: t.length }); t += w.t;
    if (on[i]) {
      const p = w.t.match(/[.,;:?!]+$/)?.[0] || '', full = mc.measureText(w.t).width || 1, W = w.w * (1 - mc.measureText(p).width / full), bb = [w.x, Math.min(w.y, w.base - w.lfs * .8), w.x + W, Math.max(w.y + w.h, w.base + w.lfs * .24)], q = w.t.slice(0, w.t.length - p.length);
      if (last && !w.br) { last.t += ' ' + q; last.bb = K.joinBB([last.bb, bb]); en += p; }
      else { if (m.length > 200) return; last = { t: q, bb, base: w.base, up: w.up, dn: w.dn }; m.push(last); en += (en ? ' ' : '') + String.fromCharCode(PUA + m.length - 1) + p; }
      if (p) last = null;
    } else { last = null; if (hy) { if (!keep) en = en.slice(0, -1); } else if (en) en += ' '; en += w.t; }
  });
  const b = box(ls), fs = med(ls.map(l => l.fs)), over = m.some(q => /[√∫∑]/.test(q.t)) ? .12 : .04;
  for (const q of m) { q.bb = [q.bb[0] - fs * .08, Math.max(q.bb[1] - fs * over, q.up), q.bb[2] + fs * .1, Math.min(q.bb[3] + fs * .05, q.dn)].map(v => Math.round(v * 10) / 10); q.base = Math.round(q.base * 10) / 10; delete q.up; delete q.dn; }
  return { t, en, m, words, bb: [b.x, b.y, b.x + b.w, b.y + b.h], fs, n: ls.length, strong: ls.every(l => l.strong), x0: ls.map(l => l.x), x1: ls.map(l => l.x + l.w), code };
}
export const plain = (s, m) => s.replace(MRE, c => { const q = m?.[c.charCodeAt(0) - PUA]; return q ? '\u2068' + q.t + '\u2069' : ''; });
// نص يستاهل الترجمة بعد ما نشيل المعادلات
export const worthy = b => { const s = b.en.replace(MRE, ' ').trim(), w = (s.match(/[A-Za-z]{3,}/g) || []).filter(x => !MATHW.test(x)); return worth(s.replace(/^\(?[\da-h]{1,3}[.)]\s*/i, '')) && (!b.m.length || w.length >= 2); };
// فقرتان متداخلتان في المكان هما فقرة واحدة
function untangle(G) {
  const area = b => b.w * b.h; let L = G.map(ls => ({ ls, ...box(ls) }));
  for (let again = true, n = 0; again && n < 60; n++) { again = false; out: for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j], ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (ox <= 0 || oy <= 0 || ox * oy < Math.min(area(a), area(b)) * .4) continue; const ls = [...a.ls, ...b.ls].sort((p, q) => Math.abs(p.base - q.base) < p.fs * .4 ? p.x - q.x : p.base - q.base); L[i] = { ls, ...box(ls) }; L.splice(j, 1); again = true; break out; } }
  return L.map(q => q.ls);
}
// أسطر الصورة تمر على نفس تجميع الفقرات
const DESC = /[gjpqyQ,;()]/;
function splitCols(L) {                          // قارئ الصور يدمج العمودين، فنفصلهم من مكان بداية العمود الثاني
  const h = med(L.map(l => med(l.map(w => w.h)))), W = L.flat(), x1 = Math.max(...W.map(w => w.x + w.w)), x0 = Math.min(...W.map(w => w.x)); let best = null;
  for (const c of new Set(W.map(w => Math.round(w.x)))) { if (c < x0 + (x1 - x0) * .25 || c > x0 + (x1 - x0) * .8) continue;
    const n = L.filter(l => l.some((w, i) => i && Math.abs(w.x - c) < h * .35 && w.x - l[i - 1].x - l[i - 1].w > h * .5)).length, cross = W.filter(w => w.x < c - h * .4 && w.x + w.w > c + h * .1).length; if (n >= 3 && cross <= n * .25 && (!best || n > best.n)) best = { c, n }; }
  if (!best) return L; const cut = best.c - h * .4; return L.flatMap(l => { const a = l.filter(w => w.x < cut), b = l.filter(w => w.x >= cut), z = a.at(-1); return a.length && b.length && b[0].x - z.x - z.w > h * .5 ? [a, b] : [l]; });
}
function fromOcr(P, s, ox = 0, oy = 0) {
  let L = P.flat().map(l => l.words.map(w => ({ t: w.t, x: w.x / s + ox, y: w.y / s + oy, w: w.w / s, h: w.h / s, mf: w.c < 62 && !/[A-Za-z]{4}/.test(w.t) }))); if (!L.length) return []; L = splitCols(L);
  const size = l => { const v = l.filter(w => /[A-Za-z]{3}/.test(w.t)).map(w => w.h / (/[A-Zbdfhklt]/.test(w.t) ? (DESC.test(w.t) ? .93 : .72) : DESC.test(w.t) ? .7 : .5)); return v.length ? med(v) : med(l.map(w => w.h)) / .8; }, page = med(L.map(size));
  return untangle(group(L.map(words => {
    if (words.length > 1 && /^[+«»©*°·e]$/.test(words[0].t)) words[0].t = '•'; let fs = size(words); if (Math.abs(Math.log(fs / page)) < .24) fs = page;
    const b = box(words), t = words.map(w => w.t).join(' '), real = words.filter(w => /[A-Za-z]{3}/.test(w.t)), base = med((real.length ? real : words).map(w => w.y + w.h - (DESC.test(w.t) ? fs * .21 : 0))); return { words, x: b.x, w: b.w, y: base - fs * .8, h: fs * 1.05, base, fs, font: '', tall: b.h > fs * 1.35, code: codey(t) };
  }))).map(make);
}

// كل فقرات الصفحة. الصفحة المصوّرة تُقرأ بالتعرف على النص.
const memo = new Map();
export function blocks(m, objs, onOcr) {
  if (memo.has(m.i)) return memo.get(m.i);
  const go = (async () => {
    if (!m.b && !objs.some(o => o.k === 'i')) return [];
    const L = m.b && m.n != null ? await pdfLines(m).catch(e => { console.warn(e); return null; }) : null;
    if (L && L.reduce((n, l) => n + l.n, 0) > 25) return untangle(group(L)).map(make);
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
