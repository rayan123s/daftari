// الخيط المستقل لملفات PDF: يستقبل الطلب ويرد بالنتيجة
import * as C from './pdfcore.js';
self.onmessage = async ({ data: { k, f, a } }) => {
  if (f === 'stop') return C.stop(a[0]);
  try {
    if (f === 'sizes') a.push((n, of) => postMessage({ k, step: [n, of] }));
    const r = await C[f](...a); postMessage({ k, r }, typeof ImageBitmap !== 'undefined' && r instanceof ImageBitmap ? [r] : []);
  } catch (e) { postMessage({ k, e: { name: e?.name || 'Error', message: String(e?.message || e), code: e?.code } }); }
};
postMessage({ ready: 1 });
