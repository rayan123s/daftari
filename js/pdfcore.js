// قراءة ورسم ملفات PDF. يشتغل داخل pdfw.js على خيط مستقل حتى لا يتعطل القلم والسحب، وإذا المتصفح ما يدعم يشتغل في الصفحة نفسها.
import * as pdfjs from '../vendor/pdf/pdf.js';
const here = p => new URL('../' + p, import.meta.url).href, inWorker = typeof document === 'undefined';
class Canv {                                      // بديل لا يحتاج صفحة
  create(w, h) { const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h)); return { canvas, context: canvas.getContext('2d') }; }
  reset(e, w, h) { e.canvas.width = w; e.canvas.height = h; }
  destroy(e) { e.canvas.width = e.canvas.height = 0; e.canvas = e.context = null; }
}
class NoFilter { addFilter() { return 'none'; } addHCMFilter() { return 'none'; } addAlphaFilter() { return 'none'; } addLuminosityFilter() { return 'none'; } addHighlightHCMFilter() { return 'none'; } destroy() {} }
const docs = new Map();
export async function open(id, data, password) {
  if (inWorker) globalThis.pdfjsWorker ||= await import('../vendor/pdf/worker.js'); else pdfjs.GlobalWorkerOptions.workerSrc = here('vendor/pdf/worker.js');
  const t = pdfjs.getDocument({ data: new Uint8Array(data), password, wasmUrl: here('vendor/pdf/wasm/'), standardFontDataUrl: here('vendor/pdf/fonts/'), isEvalSupported: false, ...(inWorker && { CanvasFactory: Canv, FilterFactory: NoFilter, disableFontFace: true, useSystemFonts: false, useWorkerFetch: true, isOffscreenCanvasSupported: true, ownerDocument: {} }) });
  const d = await t.promise; docs.set(id, d); return d.numPages;
}
export const close = async id => { const d = docs.get(id); docs.delete(id); await d?.destroy(); };
const page = async (id, n) => { const d = docs.get(id); if (!d) throw Object.assign(new Error('closed'), { name: 'Closed' }); return d.getPage(n + 1); };
export async function sizes(id, step) {
  const d = docs.get(id), out = []; for (let n = 1; n <= d.numPages; n++) { const v = (await d.getPage(n)).getViewport({ scale: 1 }); out.push([v.width, v.height]); if (n % 40 === 0) step?.(n, d.numPages); } return out;
}
const tasks = new Map();
export async function render(id, n, mw, scale, [x, y, w, h], key) {
  const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale)), c = inWorker ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d', { alpha: false });
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const p = await page(id, n), s = mw / p.getViewport({ scale: 1 }).width * scale, t = p.render({ canvasContext: g, canvas: c, viewport: p.getViewport({ scale: s, offsetX: -x * scale, offsetY: -y * scale }) });
  tasks.set(key, t); try { await t.promise; } finally { tasks.delete(key); }
  p.cleanup(); if (!inWorker) return c;
  const b = c.transferToImageBitmap(); return b;
}
export const stop = key => tasks.get(key)?.cancel();
export async function text(id, n) { return (await (await page(id, n)).getTextContent()).items.map(i => i.str + (i.hasEOL ? ' ' : '')).join(''); }
// عناصر النص مع مواضعها على مقاس صفحتنا
export async function items(id, n, mw) {
  const p = await page(id, n), V = p.getViewport({ scale: mw / p.getViewport({ scale: 1 }).width }).transform, tc = await p.getTextContent(), fonts = {};
  for (const f of new Set(tc.items.map(i => i.fontName))) { let name = ''; try { name = p.commonObjs.has(f) ? p.commonObjs.get(f).name || '' : ''; } catch {} fonts[f] = { mono: tc.styles[f]?.fontFamily === 'monospace', name }; }
  return { V: [...V], items: tc.items.filter(i => i.str != null).map(({ str, transform, width, fontName }) => ({ str, transform, width, fontName })), fonts };
}
