// يفتح دفاتر CollaNote ‏(.cnote) ويحوّلها لدفاتر عادية: الصفحات والـPDF والخط والصور والنصوص والتسجيلات.
import * as S from './store.js';
import * as K from './ink.js';
import { uid, busy } from './util.js';
import { pdfPages, addImage, fflate } from './io.js';

const META = /(^|\/)(basenote\.cdat|note without pdf\.cnote)$/i, PAGE = /(^|\/)(\d+)\.cpage$/i, junk = n => /(^|\/)(__MACOSX\/|\.)/.test(n);
const dirOf = n => n.slice(0, n.lastIndexOf('/') + 1);
const json = u8 => JSON.parse(new TextDecoder().decode(u8));
const b64 = s => { const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a; };
const num = (v, d = 0) => Number.isFinite(+v) ? +v : d;

// المصدر: ملف مضغوط، أو قائمة ملفات من مجلد
// قارئ ZIP صغير: CollaNote يكتب ملفاته بصيغة ZIP64 مع أحجام بعد البيانات، ومكتبة الضغط ما تقرأها صح
export async function zipSource(u8) {
  const F = await fflate(), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), big = p => Number(v.getBigUint64(p, true)), U = p => v.getUint32(p, true), H = p => v.getUint16(p, true), m = new Map();
  let e = u8.length - 22; const low = Math.max(0, e - 65535); while (e >= low && U(e) !== 0x06054b50) e--;
  if (e < low) throw new Error('zip');
  let n = H(e + 10), p = U(e + 16);
  if (e >= 20 && U(e - 20) === 0x07064b50) { const q = big(e - 12); if (U(q) === 0x06064b50) { n = big(q + 32); p = big(q + 48); } }
  for (; n-- > 0 && U(p) === 0x02014b50;) {
    const how = H(p + 10), nl = H(p + 28), xl = H(p + 30); let c = U(p + 20), full = U(p + 24), at = U(p + 42); const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)).normalize('NFC');
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end; x += 4 + H(x + 2)) if (H(x) === 1) { let y = x + 4; if (full === 0xffffffff) { full = big(y); y += 8; } if (c === 0xffffffff) { c = big(y); y += 8; } if (at === 0xffffffff) at = big(y); }
    if (!name.endsWith('/') && !junk(name)) m.set(name, [at, c, full, how]);
    p += 46 + nl + xl + H(p + 32);
  }
  return { names: [...m.keys()], read: async k => {
    const [at, c, full, how] = m.get(k), d = at + 30 + H(at + 26) + H(at + 28), b = u8.subarray(d, d + c);
    if (how === 0) return b; if (how === 8) return F.inflateSync(b, { out: new Uint8Array(full) }); throw new Error('zip ' + how);
  } };
}
export function folderSource(files) {
  const m = new Map(files.map(f => [f.webkitRelativePath || f.name, f]).filter(([n]) => !junk(n)));
  return { names: [...m.keys()], read: async n => new Uint8Array(await S.read(m.get(n))) };
}
// كل الدفاتر الموجودة داخل المصدر
export async function findNotes(src, fallback = '', deep = 0) {
  const out = [], dirs = new Set(src.names.filter(n => PAGE.test(n)).map(dirOf));
  for (const d of dirs) out.push({ src, d, title: (d.replace(/\/$/, '').split('/').pop() || fallback).replace(/(\.cnote)?(\.zip)?$/i, '') });
  if (deep < 2) for (const n of src.names) if (/\.(cnote|zip)$/i.test(n) && !META.test(n)) {
    const u8 = await src.read(n); if (u8[0] !== 80 || u8[1] !== 75) continue;
    out.push(...await findNotes(await zipSource(u8), n.split('/').pop(), deep + 1).catch(() => []));
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'ar', { numeric: true }));
}

// ——— الحبر (protobuf) ———
function* fields(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
  const vi = () => { let n = 0, m = 1, c; do { if (i >= b.length) throw new Error('ink'); c = b[i++]; n += (c & 127) * m; m *= 128; } while (c & 128); return n; };
  while (i < b.length) {
    const t = vi(), f = Math.floor(t / 8), w = t & 7;
    if (w === 0) yield [f, vi()];
    else if (w === 5) { yield [f, v.getFloat32(i, true)]; i += 4; }
    else if (w === 1) { yield [f, v.getFloat64(i, true)]; i += 8; }
    else if (w === 2) { const l = vi(); if (i + l > b.length) throw new Error('ink'); yield [f, b.subarray(i, i + l)]; i += l; }
    else throw new Error('ink');
  }
}
const hx = v => Math.round(Math.min(1, Math.max(0, v || 0)) * 255).toString(16).padStart(2, '0');
const MARKS = new Set([5, 27, 29]);
function stroke(buf, s) {
  const pts = []; let width = 0, col = [0, 0, 0, 0], type = 1, exact = 0;
  for (const [f, v] of fields(buf)) {
    if (f === 2) { const p = [0, 0, 0]; for (const [k, x] of fields(v)) if (k < 4) p[k - 1] = x; if (Math.abs(p[0]) < 1e6 && Math.abs(p[1]) < 1e6) pts.push(p); }
    else if (f === 3) { for (const [k, x] of fields(v)) { if (k === 1) width = x; else if (k === 3) type = x; else if (k === 2) for (const [c, y] of fields(x)) if (c < 5) col[c - 1] = y; } }
    else if (f === 6) exact = v;
  }
  if (!pts.length) return null;
  width ||= 1.5; const a = col[3] || 1, rgb = '#' + hx(col[0]) + hx(col[1]) + hx(col[2]), flat = (g, x) => { const o = []; for (const p of pts) o.push(p[0] * s, p[1] * s, x ? x(p[2] || width) : .5); return o; };
  const ws = pts.map(p => p[2] || width).sort((x, y) => x - y), w = ws[ws.length >> 1];
  if (MARKS.has(type)) return K.mkStroke('h', rgb, w * s, flat(), exact && pts.length < 12 ? { g: 1 } : {});
  const c = a < .98 ? rgb + hx(a) : rgb;
  if (exact) return K.mkStroke('l', c, w * s, flat(), { g: 1 });
  // نحوّل عرض كل نقطة إلى ضغط يعطي نفس السماكة في قلم الحبر عندنا
  return K.mkStroke('f', c, w * s, flat(0, q => Math.pow(Math.min(1, Math.max(0, .5 - (.5 - q / w / 2) / .62)), 1 / .7)));
}
function ink(list, s) {
  const out = []; let bad = 0;
  for (const t of list || []) if (t) try { for (const [f, v] of fields(b64(t))) if (f === 1) try { const o = stroke(v, s); if (o) out.push(o); } catch { bad++; } } catch { bad++; }
  return [out, bad];
}

// ——— النص المكتوب (NSAttributedString داخل bplist) ———
function plist(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), T = b.length - 32, os = b[T + 6], rs = b[T + 7], tab = Number(v.getBigUint64(T + 24)), top = Number(v.getBigUint64(T + 16));
  const int = (p, n) => { let x = 0; for (let i = 0; i < n; i++) x = x * 256 + b[p + i]; return x; };
  const obj = (r, depth = 0) => {
    if (depth > 40) throw new Error('plist');
    let p = int(tab + r * os, os); const h = b[p] >> 4; let l = b[p] & 15; p++;
    if (h === 0) return l === 9 ? true : l === 8 ? false : null;
    if (h === 1) return int(p, 1 << l);
    if (h === 2) return l === 2 ? v.getFloat32(p) : v.getFloat64(p);
    if (h === 3) return v.getFloat64(p);
    if (h === 8) return { uid: int(p, l + 1) };
    if (l === 15) { const n = 1 << (b[p] & 15); l = int(p + 1, n); p += 1 + n; }
    if (h === 4) return b.subarray(p, p + l);
    if (h === 5) return new TextDecoder('latin1').decode(b.subarray(p, p + l));
    if (h === 6) return new TextDecoder('utf-16be').decode(b.subarray(p, p + l * 2));
    if (h === 10) return Array.from({ length: l }, (_, i) => obj(int(p + i * rs, rs), depth + 1));
    if (h === 13) { const o = {}; for (let i = 0; i < l; i++) o[obj(int(p + i * rs, rs), depth + 1)] = obj(int(p + (l + i) * rs, rs), depth + 1); return o; }
    return null;
  };
  return obj(top);
}
const SYS = { redColor: '#ff3b30', systemRedColor: '#ff3b30', blueColor: '#007aff', systemBlueColor: '#007aff', greenColor: '#34c759', orangeColor: '#ff9500', purpleColor: '#af52de', grayColor: '#8e8e93', yellowColor: '#ffcc00', whiteColor: '#ffffff' };
function text(u8) {
  const r = plist(u8), O = r.$objects, g = x => x?.uid != null ? O[x.uid] : x, root = g(r.$top.root); let s = g(root.NSString); if (s && typeof s === 'object') s = g(s['NS.string']);
  let at = g(root.NSAttributes); if (at?.['NS.objects'] && !at['NS.keys']) at = g(at['NS.objects'][0]);
  const A = {}; (at?.['NS.keys'] || []).forEach((k, i) => (A[g(k)] = g(at['NS.objects'][i])));
  const f = A.NSFont || {}, c = A.NSColor || {}; let col = SYS[g(c.UISystemColorName)] || '#000000';
  if (c.UIRed != null) col = '#' + hx(c.UIRed) + hx(c.UIGreen) + hx(c.UIBlue); else if (c.UIWhite != null) col = '#' + hx(c.UIWhite).repeat(3);
  return { v: String(s || '').replace(/\n+$/, ''), fs: num(f.UIFontPointSize ?? f.NSSize, 17) || 17, c: col };
}
const kind = u => u[0] === 0x89 ? 'image/png' : u[0] === 0xff ? 'image/jpeg' : u[0] === 0x52 ? 'image/webp' : u[0] === 0x47 ? 'image/gif' : u[4] === 0x66 && u[5] === 0x74 ? 'image/heic' : '';
async function picture(u8, w, h, deg) {
  const type = kind(u8); if (!type) throw new Error('image');
  let file = new File([u8], 'صورة', { type });
  if (Math.abs(deg % 360) > .5) {                 // الصور المائلة ندوّرها داخل الصورة نفسها
    const u = URL.createObjectURL(file), im = new Image(); im.src = u; await im.decode(); URL.revokeObjectURL(u);
    const r = deg * Math.PI / 180, W = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r)), H = Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r)), k = Math.min(im.naturalWidth / w, 2000 / Math.max(W, H)), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.max(1, W * k); c.height = Math.max(1, H * k); g.translate(c.width / 2, c.height / 2); g.rotate(r); g.drawImage(im, -w * k / 2, -h * k / 2, w * k, h * k);
    file = new File([await new Promise(o => c.toBlob(o, 'image/png'))], 'صورة', { type: 'image/png' }); c.width = 0; w = W; h = H;
  }
  return { b: (await addImage(file)).id, w, h };
}

const TPL = [[/dot/i, 'dots'], [/grid|square/i, 'grid'], [/line|ruled/i, 'lines']];
export async function importNote({ src, d, title }, parent) {
  const names = src.names.filter(n => dirOf(n) === d), find = r => names.find(n => r.test(n)), mn = find(META), meta = mn ? json(await src.read(mn)) : {};
  const W = num(meta.size?.[0]) || 1050, H = num(meta.size?.[1]) || 1485, name = title || String(meta.name || '').normalize('NFC').trim() || 'دفتر';
  const list = names.filter(n => PAGE.test(n)).sort((a, b) => a.match(PAGE)[2] - b.match(PAGE)[2]), pdfs = new Map(), pages = [], inks = [], lost = { ink: 0, old: 0, att: 0, pdf: 0, aud: 0 }, marks = new Map((meta.bookmarks || []).map(b => [b.pageID, b.title]));
  const pdf = async i => {
    if (!pdfs.has(i)) { const n = names.find(x => x.slice(d.length) === i + '.pdf'); pdfs.set(i, n ? await pdfPages(new File([await src.read(n)], name + '.pdf', { type: 'application/pdf' })).catch(e => (console.warn(e), null)) : null); }
    return pdfs.get(i);
  };
  let k = 0;
  for (const n of list) {
    busy(`أفتح «${name}»: صفحة ${++k} من ${list.length}`);
    let p; try { p = json(await src.read(n)); } catch { lost.ink++; p = {}; }
    const bg = p.pdfPointer && (await pdf(num(p.pdfPointer.pdfIndex)))?.[num(p.pdfPointer.pageIndex)]; if (p.pdfPointer && !bg) lost.pdf++;
    const w = W > H ? 877 : 620, paper = String(p.paperOrTemplate ?? meta.paperOrTemplate ?? ''), m = bg ? { ...bg, i: uid() } : { i: uid(), w, h: Math.round(w * H / W), t: TPL.find(([r]) => r.test(paper))?.[1] || 'blank', c: 'white' };
    const s = m.w / W, objs = [];
    for (const a of p.attachments || []) try {
      const aw = num(a.bound?.[1]?.[0]) * W * s, ah = num(a.bound?.[1]?.[1]) * H * s, cx = num(a.center?.[0]) * W * s, cy = num(a.center?.[1]) * H * s;
      if (a.type === 'image' && a.imageInData) { const q = await picture(b64(a.imageInData), aw, ah, num(a.rotatedDegree)); objs.push({ i: uid(), k: 'i', b: q.b, x: cx - q.w / 2, y: cy - q.h / 2, w: q.w, h: q.h }); }
      else if (a.type === 'text' && a.attStringData) { const t = text(b64(a.attStringData)); if (t.v) objs.push({ i: uid(), k: 't', x: cx - aw / 2, y: cy - ah / 2, w: Math.max(aw, 20), fs: t.fs * s, c: t.c, v: t.v }); }
      else lost.att++;
    } catch (e) { console.warn('attachment', e); lost.att++; }
    const [st, bad] = ink(p._dkDrawing, s); lost.ink += bad;
    if (!st.length && (p.drawing || '').length > 200) lost.old++;
    if (!bg && st.length > 2 && st.filter(o => /^#[e-f].[e-f].[e-f]./.test(o.c)).length > st.length / 2) m.c = 'dark';
    objs.push(...st); if (marks.get(p.id)) m.ti = String(marks.get(p.id)).slice(0, 80);
    pages.push(m); if (objs.length) inks.push([m.i, objs]);
    if (k % 3 === 0) await new Promise(r => setTimeout(r));
  }
  if (!pages.length) throw new Error('no pages');
  const it = S.newItem('note', name, parent, { pages, ...(pdfs.size && { pdf: 1 }), cv: { c: pdfs.size ? 1 : 3, p: 0 }, pr: {} }), rec = [];
  const add = async (u8, dur) => { const i = await S.putBlob({ type: 'audio/mp4' }, 'تسجيل', u8.slice().buffer); rec.push({ i, d: Math.round(dur * 1000), at: Date.now(), n: `تسجيل ${rec.length + 1}` }); };
  for (const a of meta.audios || []) try { if (a.audioData) await add(b64(a.audioData), num(a.duration)); else if (!names.some(n => /\.m4a$/i.test(n))) lost.aud++; } catch { lost.aud++; }
  if (!rec.length) for (const [i, n] of names.filter(n => /\.(m4a|caf|aac)$/i.test(n)).entries()) await add(await src.read(n), num(meta.audios?.[i]?.duration)).catch(() => lost.aud++);
  if (rec.length) it.rec = rec;
  const u = Date.now(); for (const [id, o] of inks) { await S.put('inks', { id, u, o }); it.pr[id] = u; await S.mark('p:' + id + ':' + it.id); }
  await S.saveItem(it);
  const L = [[lost.pdf, 'صفحة ما لقيت خلفيتها'], [lost.ink, 'خط ما انقرأ'], [lost.old, 'صفحة خطها بصيغة CollaNote القديمة وما انفتح'], [lost.att, 'صورة أو نص ما انفتح'], [lost.aud, 'تسجيل ما انفتح']].filter(x => x[0]).map(x => `${x[1]}: ${x[0]}`);
  return { it, warn: L.length ? `«${name}» انفتح، لكن: ${L.join('، ')}.` : '' };
}
