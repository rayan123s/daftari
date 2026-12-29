// محرك الترجمة: يشتغل كله داخل الجهاز. يتحمل مرة واحدة ثم يعمل بدون إنترنت.
import { term, before, after, hold, release } from './terms.js';
import { busy, dialog, el, prefs, pref, toast } from './util.js';
import { fflate } from './io.js';
const at = p => new URL('../vendor/' + p, import.meta.url).href;
const FILES = [['tr/model.bin.gz', 22857819], ['tr/lex.bin.gz', 1639219], ['tr/vocab.bin.gz', 418930], ['tr/bergamot-translator-worker.wasm', 5174294]], TOTAL = FILES.reduce((s, f) => s + f[1], 0);
let W = null, booting = null, n = 0, idle = 0; const wait = new Map(), memo = new Map();

export const ready = () => !!prefs.trk;
async function grab(show) {
  let got = 0; const out = [];
  for (const [f] of FILES) {
    const r = await fetch(at(f)); if (!r.ok) throw Object.assign(new Error('http ' + r.status), { name: 'Net' });
    const rd = r.body?.getReader?.(), parts = []; if (rd) for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; show?.(Math.min(99, got / TOTAL * 100 | 0)); } else parts.push(new Uint8Array(await r.arrayBuffer()));
    out.push(new Uint8Array(await new Blob(parts).arrayBuffer()));
  }
  const F = await fflate(); return out.slice(0, 3).map(u => (u[0] === 31 && u[1] === 139 ? F.gunzipSync(u) : u).slice().buffer);
}
const call = (name, args, move = []) => new Promise((ok, no) => { wait.set(++n, [ok, no]); W.postMessage({ id: n, name, args }, move); });
export function stop() { W?.terminate(); W = null; booting = null; for (const [, no] of wait.values()) no(new Error('stopped')); wait.clear(); }
async function boot(show) {
  const [model, shortlist, vocab] = await grab(show);
  W = new Worker(at('tr/translator-worker.js'));
  W.onmessage = ({ data: d }) => { const q = wait.get(d.id); if (!q) return; wait.delete(d.id); if (d.error) q[1](Object.assign(new Error(d.error.message || 'engine'), { name: 'Engine' })); else q[0](d.result); };
  W.onerror = e => { console.warn('translator', e.message); stop(); };
  await call('initialize', [{ cacheSize: 0 }]);
  await call('loadTranslationModel', [{ from: 'en', to: 'ar' }, { model, shortlist, vocabs: [vocab], qualityModel: null, config: {} }], [model, shortlist, vocab]);
}
const engine = show => booting ||= boot(show).catch(e => { stop(); throw e; });

// قارئ الصور يتحمل بهدوء بعد المترجم، حتى يشتغل هو بعد بدون إنترنت
function stash() { if (!navigator.serviceWorker?.controller) return; caches.open('daftari-tr').then(async c => { for (const f of ['ocr/tesseract.esm.min.js', 'ocr/worker.min.js', 'ocr/tesseract-core-simd-lstm.wasm.js', 'ocr/eng.traineddata.gz']) if (!await c.match(at(f))) await fetch(at(f)); }).catch(() => {}); }

// أول مرة: نستأذن قبل التحميل
export async function ensure() {
  if (W && booting) { await booting; return true; }
  const first = !ready();
  if (first && !await dialog('تجهيز المترجم', el('div', { class: 'paper' }, el('p', {}, `يحمّل مرة وحدة (${Math.round(TOTAL / 1e6)} ميجا)، وبعدها يترجم بدون إنترنت وبدون حد.`), el('p', {}, 'الترجمة كلها داخل جهازك، وملفاتك ما تطلع منه.')), [{ label: 'مو الآن', value: null }, { label: 'تحميل', main: true, value: 1 }])) return false;
  try { busy(first ? 'أحمّل المترجم…' : 'أشغّل المترجم…'); await engine(p => first && busy(`أحمّل المترجم: ${p}%`)); pref('trk', 1); stash(); if (first) toast('المترجم جاهز، ويشتغل بدون إنترنت.'); return true; }
  catch (e) { console.warn(e); toast(e.name === 'Net' || e instanceof TypeError ? 'ما قدرت أحمّل المترجم. تأكد من الإنترنت، ثم جرّب.' : 'المترجم ما اشتغل على هذا الجهاز. يحتاج iPadOS 16.4 أو أحدث.'); return false; }
  finally { busy(); }
}

// المعادلات تمر في المترجم كرموز X2 و X3، لأنه ينقلها كما هي
const MR = /[\uE100-\uE1FF]/g;
const mathOut = s => { const m = []; return { s: s.replace(MR, c => { m.push(c); return 'X' + (m.length + 1); }).replace(/(X\d+)(?=[A-Za-z])/g, '$1 '), m }; };
function mathIn(t, m) { if (t == null) return null; for (let i = m.length - 1; i >= 0; i--) { const q = t.split(new RegExp(`X ?${i + 2}(?!\\d)`)); if (q.length !== 2) return null; t = q.join(m[i]); } return t.replace(/ـ\s?(?=[\uE100-\uE1FF])/g, 'ـ '); }
const BUL = /^\s*((?:[•▪◦●■□–\-*]|\(?[0-9]{1,3}[.)]|\(?[a-hA-H][.)])\s+)/;
export async function translate(texts) {
  await engine(); clearTimeout(idle);
  const out = new Array(texts.length), todo = [];
  texts.forEach((t, i) => {
    const s = t.replace(/\s+/g, ' ').trim(); if (memo.has(s)) { out[i] = memo.get(s); return; }
    const b = s.match(BUL)?.[1] || '', body = s.slice(b.length), g = body.split(' ').length > 1 && term(body);
    if (g) { out[i] = b + g[0].ar; memo.set(s, out[i]); } else todo.push([i, s, b, body]);
  });
  if (todo.length) {
    const go = async l => (await call('translate', [{ models: [{ from: 'en', to: 'ar' }], texts: l.map(text => ({ text, html: false, qualityScores: false })) }])).map(x => x.target.text);
    const one = async (L, held) => { const M = L.map(t => mathOut(before(t))), H = M.map(m => held ? hold(m.s, m.m.length) : { s: m.s, h: [] }); return (await go(H.map(h => h.s))).map((t, k) => mathIn(release(t, H[k].h, M[k].m.length), M[k].m)); };
    const r = await one(todo.map(q => q[3]), true), gone = () => r.flatMap((t, k) => t == null ? [k] : []); let lost = gone();
    if (lost.length) (await one(lost.map(k => todo[k][3]), false)).forEach((t, j) => (r[lost[j]] = t));
    // ضاعت معادلة من الترجمة: نترجم جملة جملة، والجملة اللي ما تضبط تبقى بالأصل
    for (const k of gone()) { const L = todo[k][3].split(/(?<=[.?!;:])\s+/), q = await one(L, true); r[k] = q.map((t, i) => t ?? L[i]).join(' '); }
    todo.forEach(([i, s, b, body], k) => { out[i] = b + after(body.replace(MR, 'x'), r[k]); if (memo.size > 3000) memo.clear(); memo.set(s, out[i]); });
  }
  idle = setTimeout(() => !wait.size && stop(), 180000);      // نفضّي الذاكرة إذا ما استُخدم
  return out;
}

// ——— قراءة النص من الصور ———
let ocrP = null, ocrIdle = 0;
export async function ocr(canvas) {
  clearTimeout(ocrIdle);
  ocrP ||= import('../vendor/ocr/tesseract.esm.min.js').then(m => (m.default || m).createWorker('eng', 1, { workerPath: at('ocr/worker.min.js'), corePath: at('ocr/tesseract-core-simd-lstm.wasm.js'), langPath: at('ocr').replace(/\/$/, ''), workerBlobURL: false, gzip: true, cacheMethod: 'none' }));
  let w; try { w = await ocrP; } catch (e) { ocrP = null; throw e; }
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
  ocrIdle = setTimeout(() => { w.terminate(); ocrP = null; }, 120000);
  return (data.blocks || []).flatMap(b => b.paragraphs).map(p => p.lines.map(l => ({ words: l.words.filter(q => q.confidence > 12).map(q => ({ t: q.text, c: q.confidence, x: q.bbox.x0, y: q.bbox.y0, w: q.bbox.x1 - q.bbox.x0, h: q.bbox.y1 - q.bbox.y0 })) })).filter(l => l.words.length)).filter(p => p.length);
}

export const canSpeak = 'speechSynthesis' in window;
export function speak(t) { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = .88; const v = speechSynthesis.getVoices().filter(v => /^en[-_]US/i.test(v.lang)); u.voice = v.find(x => /samantha|ava|allison/i.test(x.name)) || v.find(x => x.default) || v[0] || null; speechSynthesis.cancel(); speechSynthesis.speak(u); }
