// استيراد وتصدير: PDF، صور، ملفات، ونسخة احتياطية كاملة.
import * as S from './store.js';
import { uid, toast, busy, ask, dialog, el } from './util.js';
import * as K from './ink.js';

const here = p => new URL('../' + p, import.meta.url).href;
const script = (src, g) => window[g] ? Promise.resolve(window[g]) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = here(src); s.onload = () => ok(window[g]); s.onerror = () => no(new Error('load ' + src)); document.head.append(s); });
const pdfLib = () => script('vendor/pdf-lib.min.js', 'PDFLib');
export const fflate = () => script('vendor/fflate.js', 'fflate');
// ملفات PDF على خيط مستقل. لو تعذر، نفس الكود يشتغل هنا.
let W = null, core = null, wn = 0; const calls = new Map();
function worker() {
  return W ||= new Promise(ok => {
    if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.transferToImageBitmap) return ok(null);
    let w, up = false; const t = setTimeout(() => up || ok(null), 15000);
    const die = e => { console.warn('pdf worker', e?.message || e); w?.terminate(); for (const c of calls.values()) c.no(Object.assign(new Error('worker'), { name: 'WorkerDied' })); calls.clear(); docs.clear(); if (up) W = null; else ok(null); };
    try { w = new Worker(new URL('./pdfw.js', import.meta.url), { type: 'module' }); } catch (e) { return ok(null); }
    w.onerror = die; w.onmessage = ({ data: d }) => { if (d.ready) { up = true; clearTimeout(t); return ok(w); } const c = calls.get(d.k); if (!c) return; if (d.step) return c.step?.(...d.step); calls.delete(d.k); if (d.e) c.no(Object.assign(new Error(d.e.message), d.e)); else c.ok(d.r); };
  });
}
async function pdfCall(f, a, { move = [], step } = {}) {
  const w = await worker(); if (!w) { core ||= await import('./pdfcore.js'); return core[f](...a, ...(step ? [step] : [])); }
  return new Promise((ok, no) => { const k = ++wn; calls.set(k, { ok, no, step }); w.postMessage({ k, f, a }, move); });
}
export const stopBg = async key => { const w = await worker(); w ? w.postMessage({ f: 'stop', a: [key] }) : core?.stop(key); };
export const free = c => { if (c) c.close ? c.close() : (c.width = 0); };

// ——— خلفيات الصفحات (PDF أو صورة) ———
const docs = new Map(), imgs = new Map();
export function pdfDoc(id) {                      // يفتح الملف مرة وحدة، ويرجع عدد صفحاته
  const had = docs.get(id); if (had) { docs.delete(id); docs.set(id, had); return had; }
  if (docs.size > 2) { const k = docs.keys().next().value; docs.delete(k); pdfCall('close', [k]).catch(() => {}); }
  const p = (async () => { const own = S.durable() && await S.get('blobs', id), b = own || await S.getBlob(id); if (!b) return null; const data = own ? b.data : b.data.slice(0); return pdfCall('open', [id, data, b.pw], { move: [data] }); })();
  docs.set(id, p); p.then(n => { if (!n && docs.get(id) === p) docs.delete(id); }, () => docs.get(id) === p && docs.delete(id)); return p;
}
// يعيد المحاولة مرة إذا انقفل الملف أو طاح الخيط
async function onDoc(m, f, a) { for (let n = 0; ; n++) { if (!await pdfDoc(m.b)) return null; try { return await pdfCall(f, [m.b, ...a]); } catch (e) { if (n || !/^(Closed|WorkerDied)$/.test(e?.name)) throw e; docs.delete(m.b); } } }
export function image(id, cb) {
  const c = imgs.get(id); if (c?.img) return c.img; if (c) { cb && c.cbs.push(cb); return null; }
  const e = { cbs: cb ? [cb] : [] }; imgs.set(id, e);
  S.getBlob(id).then(b => {
    if (!b) { imgs.delete(id); return; }
    const u = URL.createObjectURL(new Blob([b.data], { type: b.type })), im = new Image();
    im.onload = () => { e.img = im; e.cbs.forEach(f => f()); e.cbs = []; if (imgs.size > 60) imgs.delete(imgs.keys().next().value); setTimeout(() => URL.revokeObjectURL(u), 1000); };
    im.onerror = () => imgs.delete(id); im.src = u;
  }).catch(() => imgs.delete(id));
  return null;
}
export const imageReady = id => new Promise(ok => { const t = setTimeout(() => ok(null), 15000), im = image(id, () => { clearTimeout(t); ok(imgs.get(id)?.img); }); if (im) { clearTimeout(t); ok(im); } });

// يرسم خلفية صفحة على كانفس بمقياس معيّن، أو جزءًا منها
export async function renderBg(m, scale, rect, key, tint) { const c = await rawBg(m, scale, rect, key); return c && tint ? K.nightBg(c, tint) : c; }
async function rawBg(m, scale, rect, key = uid()) {
  const [x, y, w, h] = rect || [0, 0, m.w, m.h];
  if (m.n != null) {
    const b = await onDoc(m, 'render', [m.n, m.w, scale, [x, y, w, h], key]); if (!b || !b.close) return b;
    const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d', { alpha: false }).drawImage(b, 0, 0); b.close(); return c;      // نسخة على كرت الشاشة، فالرسم منها خفيف
  }
  const im = await imageReady(m.b); if (!im) return null; const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, -x * scale, -y * scale, m.w * scale, m.h * scale); return c;
}
export const pageText = async m => m.b && m.n != null ? await onDoc(m, 'text', [m.n]) || '' : '';
// اسم مقترح للملف: أكبر كلام مكتوب في أول صفحة، أو أول سطر
export async function pageTitle(m) {
  const L = []; for (const i of (await pageItems(m))?.items || []) {
    const fs = Math.hypot(i.transform[2], i.transform[3]), [x, y] = i.transform.slice(4), l = L.at(-1); if (!i.str.trim()) { if (l) l.t += ' '; continue; }
    if (l && Math.abs(l.y - y) < fs * .3 && Math.abs(l.fs - fs) < fs * .3) { l.t += (x > l.x + fs * .2 ? ' ' : '') + i.str; l.x = x + i.width; } else L.push({ t: i.str, fs, y, x: x + i.width });
  }
  const ok = L.map(l => ({ ...l, t: l.t.replace(/\s+/g, ' ').trim() })).filter(l => (l.t.match(/\p{L}/gu) || []).length >= Math.max(4, l.t.length * .5)), top = Math.max(0, ...ok.map(l => l.fs)), i = ok.findIndex(l => l.fs > top * .97); if (i < 0) return '';
  let t = ok[i].t; if (ok[i + 1] && t.length < 28 && ok[i + 1].fs > top * .97 && Math.abs(ok[i].y - ok[i + 1].y) < top * 1.8 && ok.filter(l => l.fs > top * .97).length < 4) t += ' ' + ok[i + 1].t;
  if (/[A-Za-z]{4}/.test(t) && /[\u0600-\u06ff]/.test(t)) t = t.replace(/[\u0600-\u06ff\ufb50-\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();      // العربي جنب الإنجليزي يطلع من PDF مقلوب
  return t.length > 60 ? t.slice(0, 60).replace(/\s\S*$/, '') : t;
}
export const pageItems = m => onDoc(m, 'items', [m.n, m.w]);
export async function pageCanvas(m, objs, width) {
  const s = width / m.w, c = document.createElement('canvas'); c.width = Math.round(width); c.height = Math.round(m.h * s);
  const g = c.getContext('2d'); g.scale(s, s); K.drawPaper(g, m);
  if (m.b) { const b = await renderBg(m, s).catch(() => null); if (b) { g.drawImage(b, 0, 0, m.w, m.h); free(b); } }
  for (const o of objs) if (o.k === 'i') await imageReady(o.b); else if (o.pb) await imageReady(o.pb);
  for (const o of objs) K.drawObj(g, o, m.c === 'dark' && !m.b, image);
  return c;
}
export async function thumb(note, m) {
  const u = (note.pr?.[m.i] || 0) + m.t + m.c + m.w, t = await S.get('thumbs', m.i);
  if (t?.u === u) return t.d;
  const c = await pageCanvas(m, await S.loadInk(m.i), 300), d = c.toDataURL('image/jpeg', .8); c.width = 0;
  if (m.b && !(await S.get('blobs', m.b))) return d;
  await S.put('thumbs', { id: m.i, u, d }).catch(() => {});
  return d;
}

// ——— استيراد ———
const base = n => n.replace(/\.[^.]+$/, '');
export async function addImage(file) {               // يصغّر الصور الكبيرة حتى تبقى خفيفة
  const u = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = u; await im.decode();
    const k = Math.min(1, 2200 / Math.max(im.naturalWidth, im.naturalHeight));
    if (k === 1 && file.size < 2e6 && /png|jpeg|webp|gif/.test(file.type)) return { id: await S.putBlob(file, file.name), w: im.naturalWidth, h: im.naturalHeight };
    const c = document.createElement('canvas'); c.width = im.naturalWidth * k; c.height = im.naturalHeight * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const t = file.type === 'image/png' ? 'image/png' : 'image/jpeg', b = await new Promise(r => c.toBlob(r, t, .88)), out = { id: await S.putBlob(b, file.name || 'صورة'), w: c.width, h: c.height };
    c.width = 0; return out;
  } finally { URL.revokeObjectURL(u); }
}
// يجهّز ملف صوت أو مقطع: يحفظه، ويقرأ مدته، ويأخذ صورة من أول المقطع
const MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', caf: 'audio/x-caf', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
export const isMedia = f => /^(audio|video)\//.test(f.type) || (f.name.split('.').pop().toLowerCase() in MIME);
const isVid = (f, type) => /^video/.test(type || f.type);
export const mediaType = (name, type) => MIME[name.split('.').pop().toLowerCase()] || type || 'video/mp4';
// يفحص المقطع داخل الصفحة نفسها، لأن Safari ما يجهّز صورة لمقطع خارجها
async function probe(src, type) {
  const go = async t => {
    const u = URL.createObjectURL(new Blob([src], { type: t })), v = document.createElement('video'), out = {};
    Object.assign(v, { muted: true, defaultMuted: true, playsInline: true, autoplay: true, preload: 'auto' }); v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.className = 'probe'; document.body.append(v);
    const till = (ns, ms) => new Promise(ok => { const end = r => { clearTimeout(q); for (const n of [...ns, 'error']) v.removeEventListener(n, on); ok(r); }, on = e => end(e.type), q = setTimeout(() => end(''), ms); for (const n of [...ns, 'error']) v.addEventListener(n, on); });
    try {
      const meta = till(['loadedmetadata'], 9000); v.src = u; v.load(); const r = await meta; if (r === 'error' || v.error) { console.warn('probe', t, v.error?.code, v.error?.message, src.byteLength ?? src.size); return { bad: 1 }; } if (!r) return out;
      if (Number.isFinite(v.duration)) out.d = Math.round(v.duration * 1000); out.vw = v.videoWidth; out.vh = v.videoHeight; if (!out.vw) return out;
      const c = document.createElement('canvas'), k = Math.min(1, 1000 / Math.max(out.vw, out.vh)), g = c.getContext('2d', { willReadFrequently: true }); c.width = out.vw * k; c.height = out.vh * k;
      for (const at of [Math.min(.4, (v.duration || 1) / 4), Math.min(1.5, (v.duration || 1) / 2), 0]) {
        if (v.readyState < 2) { v.play().catch(() => {}); await till(['loadeddata', 'timeupdate', 'playing'], 2500); } v.pause();
        const sk = till(['seeked'], 1800); v.currentTime = at; await sk; if (v.readyState < 2) continue; await new Promise(r => setTimeout(r, 60));
        if (grab(v, g, c)) { out.pic = await new Promise(r => c.toBlob(r, 'image/jpeg', .82)); break; }
      }
      c.width = 0; return out;
    } catch (e) { console.warn('probe', e); return out; } finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(u); }
  };
  let r = await go(type); if (r.bad) { await new Promise(q => setTimeout(q, 500)); r = await go(type); } if (r.bad && type !== 'video/mp4' && isVid({}, type)) r = await go('video/mp4'); return r;      // التعثر أحيانًا مؤقت
}
// يرسم اللقطة، ويرجع false إذا طلعت فاضية
export function grab(v, g, c) { g.clearRect(0, 0, c.width, c.height); g.drawImage(v, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let lo = 765, hi = 0; for (let i = 0; i < d.length; i += 4 * 97) { if (!d[i + 3]) continue; const q = d[i] + d[i + 1] + d[i + 2]; lo = Math.min(lo, q); hi = Math.max(hi, q); } return hi > lo + 12; }
export async function addMedia(file) {
  if (file.size > 500 * 1048576) throw Object.assign(new Error('big'), { name: 'TooBig' });
  const type = mediaType(file.name, file.type); let b;
  if (S.durable() && file.size > 3e6) b = await S.putFile(file, file.name, type).catch(e => { if (e?.name === 'QuotaExceededError') throw e; console.warn('putFile', e); });
  if (!b) { const data = await S.read(file); if (!data.byteLength) throw Object.assign(new Error('empty'), { name: 'FileReadError' }); b = await S.putBlob({ type }, file.name, data); }
  return mediaInfo(b, file.name, type);
}
export async function mediaInfo(b, name, type, keep) {
  const r = await probe((await S.get('blobs', b)).data, type), out = { b, d: r.d || 0, n: base(name) };
  if (r.bad) { if (!keep) { await S.del('blobs', b); await S.del('dirty', 'b:' + b); } throw Object.assign(new Error('format'), { name: 'BadFormat' }); }
  if (r.vw || (isVid({}, type) && r.vw == null)) { out.vid = 1; out.vw = r.vw || 16; out.vh = r.vh || 9; if (r.pic) out.pb = await S.putBlob(r.pic, 'صورة المقطع').catch(() => undefined); }
  return out;
}
export function mediaObj(r, m, x = m.w / 2, y = m.h * .3) {
  const k = r.vid ? Math.min(m.w * .55 / r.vw, m.h * .45 / r.vh) : 0, w = k ? r.vw * k : 230, h = k ? r.vh * k : 56, lim = (v, hi) => Math.min(Math.max(0, hi), Math.max(0, v));
  return { i: uid(), k: 's', b: r.b, n: r.n, d: r.d, x: lim(x - w / 2, m.w - w), y: lim(y - h / 2, m.h - h), w, h, ...(r.vid ? { vid: 1, ...(r.pb && { pb: r.pb }) } : { c: '#9c3d2c' }) };
}
// دفتر جديد فيه المقطع، حتى يشتغل ويتكتب حوله
export async function mediaNote(r, name, parent) { const m = { i: uid(), w: 620, h: 877, t: 'lines', c: 'white' }, it = S.newItem('note', base(name), parent, { pages: [m], cv: { c: 2, p: 0 }, pr: {} }); await S.saveItem(it); await S.saveInk(it, m.i, [mediaObj(r, m)]); return it; }
export const mediaErr = e => e?.name === 'TooBig' ? 'المقطع أكبر من 500 ميجا. قصّه من تطبيق الصور، ثم جرّب.' : e?.name === 'BadFormat' ? 'الآيباد ما يشغّل هذا النوع. جرّب MP4 أو MOV أو MP3 أو M4A.' : e?.name === 'QuotaExceededError' ? 'مساحة الجهاز لا تكفي لهذا الملف.' : 'ما قدرنا نقرأ هذا الملف. احفظه في تطبيق «الملفات» ثم اختره من هناك.';
export async function pdfPages(file) {
  const data = await S.read(file), b = await S.putBlob({ type: 'application/pdf' }, file.name, data), drop = async () => { await S.del('blobs', b).catch(() => {}); await S.del('dirty', 'b:' + b).catch(() => {}); }; let again = false;
  for (;;) {
    try { await pdfDoc(b); break; }
    catch (e) {
      if (e?.name !== 'PasswordException') { await drop(); throw e; } busy(); const pw = await ask(again ? 'كلمة المرور غير صحيحة، جرّب مرة ثانية' : 'الملف محمي، اكتب كلمة المرور', '', 'فتح'); if (!pw) { await drop(); return null; }
      again = true; busy('أفتح الملف…'); await S.put('blobs', { ...(await S.get('blobs', b)), pw });
    }
  }
  const L = await pdfCall('sizes', [b], { step: (n, of) => busy(`أجهّز الصفحات ${n} من ${of}`) });
  return L.map(([w, h], n) => { const k = (w > h ? 877 : 620) / w; return { i: uid(), w: Math.round(w * k), h: Math.round(h * k), b, n, c: 'white' }; });
}
export const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isImg = f => /^image\//.test(f.type) && !/svg/.test(f.type);
const why = (e, n) => e?.name === 'QuotaExceededError' ? `مساحة الجهاز لا تكفي لملف «${n}».`
  : e?.name === 'FileReadError' ? `الآيباد ما قدر يقرأ «${n}». افتحه مرة في تطبيق الملفات حتى يكتمل تنزيله، ثم استورده.`
  : `تعذر استيراد «${n}». الرمز: ${e?.name || 'خطأ'}${e?.message ? '، ' + String(e.message).slice(0, 90) : ''}`;
export async function importFiles(files, parent) {
  const made = [], bad = []; let stuck = false; files = [...files];
  const each = async (f, run) => { try { await run(); } catch (e) { console.warn(f.name, e); if (/\.cnote(\.zip)?$/i.test(f.name)) stuck = true; else bad.push(why(e, f.name)); } };
  try {
    const pics = files.filter(isImg), pages = [];
    if (pics.length) busy('أضيف الصور…');
    for (const f of pics) await each(f, async () => { const r = await addImage(f), w = r.w > r.h ? 877 : 620; pages.push({ i: uid(), w, h: Math.round(w * r.h / r.w), b: r.id, c: 'white' }); });
    if (pages.length) await each(pics[0], async () => { const it = S.newItem('note', base(pics[0].name) || 'صور', parent, { pages, cv: { c: 3, p: 0 }, pr: {} }); await S.saveItem(it); made.push(it); });
    for (const f of files) if (!isImg(f)) await each(f, async () => {
      if (isPdf(f)) { busy('أفتح ' + f.name); const pages = await pdfPages(f); if (!pages) return; const it = S.newItem('note', base(f.name), parent, { pages, pdf: 1, cv: { c: 1, p: 0 }, pr: {} }); await S.saveItem(it); made.push(it); }
      else if (/\.daftari[^/]*\.zip$/i.test(f.name)) await restore(f);
      else if (/\.(cnote|zip)$/i.test(f.name)) {
        busy('أفتح ' + f.name); const data = await S.read(f), C = await import('./cnote.js'); let l = [];
        try { l = await C.findNotes(await C.zipSource(new Uint8Array(data)), f.name); } catch (e) { if (/cnote/i.test(f.name)) throw e; }
        if (l.length) await notes(C, l, parent, made, bad);
        else if (/cnote/i.test(f.name)) throw new Error('cnote');
        else { const b = await S.putBlob(f, f.name, data), it = S.newItem('file', f.name, parent, { b, size: data.byteLength, mime: f.type }); await S.saveItem(it); made.push(it); }
      }
      else if (isMedia(f)) { busy('أجهّز ' + f.name); try { made.push(await mediaNote(await addMedia(f), f.name, parent)); } catch (e) { console.warn(e); bad.push(`«${f.name}»: ${mediaErr(e)}`); } }
      else { busy('أحفظ ' + f.name); const b = await S.putBlob(f, f.name), it = S.newItem('file', f.name, parent, { b, size: f.size, mime: f.type }); await S.saveItem(it); made.push(it); }
    });
  } finally { busy(); }
  if (bad.length) await dialog('ملاحظات على الاستيراد', el('div', { class: 'paper' }, bad.map(t => el('p', { dir: 'auto' }, t))), [{ label: 'تم', main: true, value: 1 }]);
  if (stuck) made.push(...await collaHelp(parent));
  return made;
}
async function notes(C, l, parent, made, bad) {
  for (const n of l) try { const r = await C.importNote(n, parent); made.push(r.it); if (r.warn) bad.push(r.warn); } catch (e) { console.warn(e); bad.push(why(e, n.title)); }
}
// الآيباد ما يسلّم بعض دفاتر CollaNote للمتصفح مباشرة، فنعطي طريقين يشتغلون
async function collaHelp(parent) {
  const v = await dialog('دفتر CollaNote يحتاج خطوة', el('div', { class: 'paper' }, el('p', {}, 'الآيباد ما سلّم هذا الدفتر للتطبيق. اضغطه أول:'),
    el('ol', {}, ['افتح تطبيق «الملفات».', 'اضغط مطولًا على الدفتر، ثم «ضغط».', 'ارجع هنا واختر الملف المضغوط الجديد.'].map(t => el('li', {}, t))),
    el('p', {}, 'أو اختر المجلد اللي فيه دفاترك، وأفتحها كلها مرة وحدة.')), [{ label: 'اختيار الملف المضغوط', main: true, value: 'zip' }, { label: 'اختيار مجلد', value: 'dir' }, { label: 'إلغاء', value: null }]);
  if (v === 'zip') { const f = await pick(''); return f.length ? importFiles(f, parent) : []; }
  return v === 'dir' ? importFolder(parent) : [];
}
export async function importFolder(parent) {
  const files = await pick('', true, true), made = [], bad = []; if (!files.length) return made;
  try {
    busy('أبحث عن الدفاتر…'); const C = await import('./cnote.js'); let l = await C.findNotes(C.folderSource(files)); busy();
    if (!l.length) { await dialog('ما لقيت دفاتر CollaNote', el('div', { class: 'paper' }, el('p', {}, 'اختر المجلد اللي داخله ملفات الدفاتر.')), [{ label: 'تم', main: true, value: 1 }]); return made; }
    if (l.length > 1) {
      const box = l.map(n => el('label', { class: 'ck' }, el('input', { type: 'checkbox', checked: true }), el('span', { dir: 'auto' }, n.title)));
      if (!await dialog(`لقيت ${l.length} من الدفاتر`, el('div', { class: 'paper cks' }, box), [{ label: 'استيراد المحدد', main: true, value: 1 }, { label: 'إلغاء', value: null }])) return made;
      l = l.filter((_, i) => box[i].firstChild.checked);
    }
    await notes(C, l, parent, made, bad);
  } catch (e) { console.warn(e); bad.push(why(e, 'المجلد')); } finally { busy(); }
  if (bad.length) await dialog('ملاحظات على الاستيراد', el('div', { class: 'paper' }, bad.map(t => el('p', { dir: 'auto' }, t))), [{ label: 'تم', main: true, value: 1 }]);
  return made;
}
export function pick(accept, multiple = true, dir = false) {
  document.querySelectorAll('input.pick').forEach(x => x.remove());      // يبقى الحقل في الصفحة إلى أن تكتمل القراءة
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept || ''; i.multiple = multiple; if (dir) i.webkitdirectory = true; i.hidden = true; i.className = 'pick'; document.body.append(i); i.onchange = () => { ok([...i.files]); }; i.oncancel = () => { ok([]); i.remove(); }; i.click(); });
}

// ——— حفظ خارج التطبيق ———
const safe = s => (s || 'ملف').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
export async function saveFile(name, blob) {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (!d) return toast('الحفظ غير متاح هنا. افتح التطبيق من المتصفح.');
    try { await d.save({ filename: name, data: blob }); toast('تم الحفظ'); }
    catch (e) { if (e.code !== 'declined') toast(e.code === 'rejected_extension' ? 'هذا النوع من الملفات لا يمكن تنزيله من هنا.' : 'تعذر حفظ الملف. جرّب مرة ثانية.'); }
    return;
  }
  const f = new File([blob], name, { type: blob.type });
  if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function exportPng(note, m) {
  busy('أجهّز الصورة…');
  try { const c = await pageCanvas(m, await S.loadInk(m.i), m.w * 3), b = await new Promise(r => c.toBlob(r, 'image/png')); busy(); await saveFile(`${safe(note.name)} - ${note.pages.indexOf(m) + 1}.png`, b); }
  catch (e) { console.warn(e); toast('تعذر تصدير الصفحة.'); } finally { busy(); }
}
const alpha = c => c.length > 7 ? parseInt(c.slice(7, 9), 16) / 255 : 1;
const toPng = c => new Promise(r => c.toBlob(async b => r(await b.arrayBuffer()), 'image/png'));
export async function buildPdf(note) {
  const L = await pdfLib(), { PDFDocument, rgb, degrees, BlendMode, LineCapStyle } = L, out = await PDFDocument.create(), src = new Map();
  out.setTitle(note.name);
  const hex = (c, dark) => { const v = parseInt(K.showColor(c, dark).slice(1, 7), 16); return rgb((v >> 16) / 255, (v >> 8 & 255) / 255, (v & 255) / 255); };
  let k = 0;
  for (const m of note.pages) {
    busy(`أجهّز PDF: ${++k} من ${note.pages.length}`);
    const pg = out.addPage([m.w, m.h]), H = m.h, dark = m.c === 'dark' && !m.b;
    const raster = async (cv, x, y, w, h) => pg.drawImage(await out.embedPng(await toPng(cv)), { x, y: H - y - h, width: w, height: h });
    if (m.b) {
      let ok = false;
      if (m.n != null) try {
        if (!src.has(m.b)) src.set(m.b, PDFDocument.load((await S.getBlob(m.b)).data));
        const p = (await src.get(m.b)).getPage(m.n), cb = p.getCropBox(), R = ((p.getRotation().angle % 360) + 360) % 360;
        const e = await out.embedPage(p, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height });
        const [w, h] = R % 180 ? [m.h, m.w] : [m.w, m.h], at = { 0: [0, 0], 90: [0, m.h], 180: [m.w, m.h], 270: [m.w, 0] }[R];
        pg.drawPage(e, { x: at[0], y: at[1], width: w, height: h, rotate: degrees(-R) }); ok = true;
      } catch (e) { console.warn('embed', e); }
      if (!ok) { const c = await renderBg(m, 2.5); if (c) { const j = await new Promise(r => c.toBlob(async b => r(await b.arrayBuffer()), 'image/jpeg', .88)); pg.drawImage(await out.embedJpg(j), { x: 0, y: 0, width: m.w, height: m.h }); c.width = 0; } }
    } else {
      pg.drawRectangle({ x: 0, y: 0, width: m.w, height: m.h, color: hex(K.PAPERS[m.c]?.[1] || '#ffffff') });
      if (m.t && m.t !== 'blank') {
        const { L: ls, D, B, T } = K.tplLines(m.t, m.w, m.h), c1 = dark ? '#ffffff' : '#5b6fd6', c2 = '#b84836';
        for (const l of ls) pg.drawLine({ start: { x: l[0], y: H - l[1] }, end: { x: l[2], y: H - l[3] }, thickness: l[4] ? 1.1 : .8, color: hex(l[4] ? c2 : c1), opacity: l[4] ? .5 : dark ? .15 : .24 });
        for (const [x, y] of D) pg.drawCircle({ x, y: H - y, size: 1, color: hex(c1), opacity: .45 });
        for (const [x, y, w, h] of B) pg.drawRectangle({ x, y: H - y - h, width: w, height: h, borderColor: hex(c1), borderWidth: 1.2, borderOpacity: .5 });
        if (T.length) { const c = document.createElement('canvas'); c.width = m.w * 3; c.height = m.h * 3; const g = c.getContext('2d'); g.scale(3, 3); g.font = `600 13px ${K.FONT}`; g.fillStyle = '#b84836'; g.textAlign = 'right'; g.direction = 'rtl'; for (const [s, x, y] of T) g.fillText(s, x, y); await raster(c, 0, 0, m.w, m.h); }
      }
    }
    for (const o of await S.loadInk(m.i)) {
      if (o.k === 'i') { const b = await S.getBlob(o.b); if (!b) continue; const im = b.type === 'image/png' ? await out.embedPng(b.data) : b.type === 'image/jpeg' ? await out.embedJpg(b.data) : null; if (im) pg.drawImage(im, { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h }); else { const i = await imageReady(o.b), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); await raster(c, o.x, o.y, o.w, o.h); } continue; }
      if (o.k === 't') { const q = o.bg ? 7 : 0, W = o.w + 2 * q, h = K.textLayout(o).h + o.fs * .3 + q, c = document.createElement('canvas'), s = Math.min(4, 3000 / Math.max(W, h)); c.width = Math.ceil(W * s); c.height = Math.ceil(h * s); const g = c.getContext('2d'); g.scale(s, s); g.translate(q - o.x, q / 2 - o.y); K.drawObj(g, o, dark); await raster(c, o.x - q, o.y - q / 2, W, h); continue; }
      if (o.k === 's') { if (o.pb) await imageReady(o.pb); const c = document.createElement('canvas'), s = Math.min(4, 2000 / Math.max(o.w, o.h)); c.width = Math.ceil(o.w * s); c.height = Math.ceil(o.h * s); const g = c.getContext('2d'); g.scale(s, s); g.translate(-o.x, -o.y); K.drawObj(g, o, dark, image); await raster(c, o.x, o.y, o.w, o.h); continue; }
      if (o.k === 'm') { const q = { x: o.x, y: H - o.y - o.h, width: o.w, height: o.h }, c = hex(o.c, dark); pg.drawRectangle(o.o ? { ...q, borderColor: c, borderWidth: 1, borderDashArray: [5, 4], borderOpacity: .8 } : { ...q, color: c }); continue; }
      const path = K.svgOf(o); if (!path) continue; const col = hex(o.c, dark);
      if (K.isLine(o)) pg.drawSvgPath(path, { x: 0, y: H, borderColor: col, borderWidth: o.w, borderLineCap: LineCapStyle.Round, borderOpacity: o.k === 'h' ? .5 : alpha(o.c), blendMode: o.k === 'h' && !dark ? BlendMode.Multiply : BlendMode.Normal });
      else pg.drawSvgPath(path, { x: 0, y: H, color: col, opacity: o.k === 'h' ? .5 : o.k === 'p' ? .7 : alpha(o.c), blendMode: o.k === 'h' && !dark ? BlendMode.Multiply : BlendMode.Normal });
    }
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
export async function exportPdf(note) {
  busy('أجهّز PDF…');
  try { const b = await buildPdf(note); busy(); await saveFile(safe(note.name) + '.pdf', b); }
  catch (e) { console.warn(e); toast('تعذر تصدير الدفتر.'); } finally { busy(); }
}

// ——— النسخة الاحتياطية ———
export async function backup() {
  busy('أجهّز النسخة الاحتياطية…');
  try {
    const F = await fflate(), parts = []; let fin; const done = new Promise((ok, no) => (fin = [ok, no]));
    const z = new F.Zip((e, d, last) => { if (e) return fin[1](e); parts.push(d); if (parts.length > 200) parts.splice(0, parts.length, new Blob(parts)); if (last) fin[0](); });
    const add = (name, data, zip) => { const f = zip ? new F.ZipDeflate(name, { level: 6 }) : new F.ZipPassThrough(name); z.add(f); f.push(data, true); };
    const addBig = async (name, blob) => { const f = new F.ZipPassThrough(name), n = 4194304; z.add(f); for (let at = 0; at < blob.size; at += n) f.push(new Uint8Array(await blob.slice(at, at + n).arrayBuffer()), at + n >= blob.size); };
    const items = [...S.items.values()].map(i => Object.fromEntries(Object.entries(i).filter(([k]) => k[0] !== '_'))), ids = new Set(), meta = {}; let missing = 0;
    for (const it of S.items.values()) for (const b of await S.blobsOf(it)) ids.add(b);
    let n = 0;
    for (const id of ids) { busy(`أجهّز النسخة الاحتياطية: ${++n} من ${ids.size}`); const b = await S.getBlob(id).catch(() => null); if (!b) { missing++; continue; } meta[id] = { type: b.type, name: b.name, size: b.size, pw: b.pw }; if (b.data instanceof Blob) await addBig('blobs/' + id, b.data); else add('blobs/' + id, new Uint8Array(b.data)); }
    add('data.json', F.strToU8(JSON.stringify({ v: 1, items, inks: await S.all('inks'), blobs: meta })), true);
    z.end(); await done; busy();
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await saveFile(`${day}.daftari.zip`, new Blob(parts, { type: 'application/zip' }));
    if (missing) toast(`${missing} من الملفات ما كانت على الجهاز ولم تدخل النسخة.`);
  } catch (e) { console.warn(e); toast('تعذر إنشاء النسخة الاحتياطية.'); } finally { busy(); }
}
export async function restore(file) {
  busy('أسترجع النسخة…');
  try {
    const F = await fflate(), z = F.unzipSync(new Uint8Array(await S.read(file))), d = JSON.parse(F.strFromU8(z['data.json'])); let n = 0;
    for (const [id, m] of Object.entries(d.blobs)) if (z['blobs/' + id] && !(await S.get('blobs', id))) { await S.put('blobs', { id, ...m, data: z['blobs/' + id].slice().buffer }); await S.mark('b:' + id); }
    const inks = new Map(d.inks.map(i => [i.id, i]));
    for (const it of d.items) {
      const cur = S.items.get(it.id); if (cur && cur.u >= it.u) continue;
      for (const p of it.pages || []) if (inks.has(p.i)) { await S.put('inks', inks.get(p.i)); await S.mark('p:' + p.i + ':' + it.id); }
      await S.saveItem({ ...it, _b: cur?._b }); n++;
    }
    toast(n ? `رجعت ${n} من العناصر` : 'كل ما في النسخة موجود عندك أصلًا');
  } catch (e) { console.warn(e); toast('هذا الملف ليس نسخة احتياطية صالحة من دفتري.'); } finally { busy(); }
}
export { safe };
