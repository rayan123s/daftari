// استيراد وتصدير: PDF، صور، ملفات، ونسخة احتياطية كاملة.
import * as S from './store.js';
import { uid, toast, busy, ask, dialog, el } from './util.js';
import * as K from './ink.js';

const here = p => new URL('../' + p, import.meta.url).href;
const script = (src, g) => window[g] ? Promise.resolve(window[g]) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = here(src); s.onload = () => ok(window[g]); s.onerror = () => no(new Error('load ' + src)); document.head.append(s); });
const pdfLib = () => script('vendor/pdf-lib.min.js', 'PDFLib');
export const fflate = () => script('vendor/fflate.js', 'fflate');
let pdfjsP;
const pdfjs = () => pdfjsP ||= import('../vendor/pdf/pdf.js').then(m => { m.GlobalWorkerOptions.workerSrc = here('vendor/pdf/worker.js'); return m; });
async function openPdf(data, password) {
  const m = await pdfjs();
  return m.getDocument({ data: new Uint8Array(data.slice(0)), password, wasmUrl: here('vendor/pdf/wasm/'), standardFontDataUrl: here('vendor/pdf/fonts/'), isEvalSupported: false }).promise;
}

// ——— خلفيات الصفحات (PDF أو صورة) ———
const docs = new Map(), imgs = new Map();
export function pdfDoc(id) {
  if (!docs.has(id)) {
    if (docs.size > 3) { const k = docs.keys().next().value; docs.get(k).then(d => d?.destroy()).catch(() => {}); docs.delete(k); }
    const p = S.getBlob(id).then(b => b && openPdf(b.data, b.pw)); docs.set(id, p); p.then(d => { if (!d) docs.delete(id); }, () => docs.delete(id));
  }
  return docs.get(id);
}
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
export async function renderBg(m, scale, rect) {
  const [x, y, w, h] = rect || [0, 0, m.w, m.h], c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  if (m.n == null) { const im = await imageReady(m.b); if (!im) return null; g.drawImage(im, -x * scale, -y * scale, m.w * scale, m.h * scale); return c; }
  const d = await pdfDoc(m.b); if (!d) return null;
  const p = await d.getPage(m.n + 1), v0 = p.getViewport({ scale: 1 }), s = m.w / v0.width * scale;
  await p.render({ canvasContext: g, canvas: c, viewport: p.getViewport({ scale: s, offsetX: -x * scale, offsetY: -y * scale }) }).promise;
  p.cleanup(); return c;
}
export async function pageText(m) {
  if (!m.b || m.n == null) return ''; const d = await pdfDoc(m.b); if (!d) return '';
  const t = await (await d.getPage(m.n + 1)).getTextContent(); return t.items.map(i => i.str + (i.hasEOL ? ' ' : '')).join('');
}
export async function pageCanvas(m, objs, width) {
  const s = width / m.w, c = document.createElement('canvas'); c.width = Math.round(width); c.height = Math.round(m.h * s);
  const g = c.getContext('2d'); g.scale(s, s); K.drawPaper(g, m);
  if (m.b) { const b = await renderBg(m, s).catch(() => null); if (b) { g.drawImage(b, 0, 0, m.w, m.h); b.width = 0; } }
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
export async function addMedia(file) {
  if (file.size > 300 * 1048576) throw Object.assign(new Error('big'), { name: 'TooBig' });
  const data = await S.read(file), type = MIME[file.name.split('.').pop().toLowerCase()] || file.type, u = URL.createObjectURL(new Blob([data], { type })), v = document.createElement('video');
  const ev = (n, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('timeout')), ms); v.addEventListener(n, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(Object.assign(new Error('format'), { name: 'BadFormat' })); }, { once: true }); });
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; const meta = ev('loadedmetadata', 12000); v.src = u; v.load(); await meta;
    const d = Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0, w = v.videoWidth, h = v.videoHeight, out = { d, n: base(file.name) };
    if (w && h) {
      out.vid = 1; out.vw = w; out.vh = h;
      try {
        if (v.readyState < 2) await ev('loadeddata', 5000); const sk = ev('seeked', 5000); v.currentTime = Math.min(.5, (v.duration || 1) / 4); await sk;
        const k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        out.pb = await S.putBlob(await new Promise(r => c.toBlob(r, 'image/jpeg', .82)), 'صورة المقطع'); c.width = 0;
      } catch (e) { console.warn('poster', e); }
    }
    out.b = await S.putBlob({ type }, file.name, data); return out;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); }
}
export async function pdfPages(file) {
  const data = await S.read(file); let d, pw;
  for (;;) {
    try { d = await openPdf(data, pw); break; }
    catch (e) { if (e?.name !== 'PasswordException') throw e; busy(); pw = await ask(pw ? 'كلمة المرور غير صحيحة، جرّب مرة ثانية' : 'الملف محمي، اكتب كلمة المرور', '', 'فتح'); if (!pw) return null; busy('أفتح الملف…'); }
  }
  const b = await S.putBlob({ type: 'application/pdf' }, file.name, data), pages = [];
  if (pw) await S.put('blobs', { ...(await S.get('blobs', b)), pw });
  for (let n = 0; n < d.numPages; n++) {
    const v = (await d.getPage(n + 1)).getViewport({ scale: 1 }), k = (v.width > v.height ? 877 : 620) / v.width;
    pages.push({ i: uid(), w: Math.round(v.width * k), h: Math.round(v.height * k), b, n, c: 'white' });
    if (n % 40 === 39) busy(`أجهّز الصفحات ${n + 1} من ${d.numPages}`);
  }
  d.destroy(); return pages;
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
      if (K.isLine(o.k)) pg.drawSvgPath(path, { x: 0, y: H, borderColor: col, borderWidth: o.w, borderLineCap: LineCapStyle.Round, borderOpacity: o.k === 'h' ? .5 : alpha(o.c), blendMode: o.k === 'h' && !dark ? BlendMode.Multiply : BlendMode.Normal });
      else pg.drawSvgPath(path, { x: 0, y: H, color: col, opacity: o.k === 'p' ? .7 : alpha(o.c) });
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
    const items = [...S.items.values()].map(i => Object.fromEntries(Object.entries(i).filter(([k]) => k[0] !== '_'))), ids = new Set(), meta = {}; let missing = 0;
    for (const it of S.items.values()) for (const b of await S.blobsOf(it)) ids.add(b);
    let n = 0;
    for (const id of ids) { busy(`أجهّز النسخة الاحتياطية: ${++n} من ${ids.size}`); const b = await S.getBlob(id).catch(() => null); if (!b) { missing++; continue; } meta[id] = { type: b.type, name: b.name, size: b.size, pw: b.pw }; add('blobs/' + id, new Uint8Array(b.data)); }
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
