// التسجيل الصوتي المربوط بالكتابة: كل ضربة قلم تحفظ وقتها، وعند التشغيل تظهر مع الصوت.
import * as S from './store.js';
import { $, el, btn, icon, menu, sure, toast, ask, uid } from './util.js';
let rec = null, pl = null, host = { refresh() {}, crossed: () => false }, tick = 0;
const bar = $('#audio'), mic = $('#mic');
export const setHost = h => (host = h);
const now = () => rec.acc + (rec.on ? performance.now() - rec.t0 : 0);
export const stamp = () => rec?.on ? { r: rec.id, a: Math.round(now()) } : null;
export const ghost = o => !!pl && o.r === pl.r.i && o.a > pl.t;
const time = ms => { const s = Math.max(0, Math.round(ms / 1000)), h = s / 3600 | 0; return (h ? h + ':' : '') + String((s / 60 | 0) % 60).padStart(h ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0'); };
const nameOf = (r, i) => r.n || `تسجيل ${i + 1}`;

export function press(note) {
  if (rec) return stop();
  const L = note.rec || []; if (!L.length) return start(note);
  menu(mic, [{ icon: 'mic', label: 'تسجيل جديد', run: () => start(note) }, '-', ...L.map((r, i) => ({ icon: 'play', label: `${nameOf(r, i)}، ${time(r.d)}`, run: () => play(note, r) }))]);
}
async function start(note) {
  closePlayer();
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('التسجيل غير متاح في هذا المتصفح.');
  let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('اسمح للتطبيق باستخدام الميكروفون من إعدادات Safari، ثم جرّب مرة ثانية.'); }
  const type = ['audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '', mr = new MediaRecorder(st, { ...(type && { mimeType: type }), audioBitsPerSecond: 64000 });
  const r = rec = { note, id: uid(), mr, st, type: type || 'audio/mp4', parts: [], n: 0, acc: 0, t0: performance.now(), on: true, saves: [] };
  // كل عشر ثوانٍ ينحفظ جزء على الجهاز، فلو انقفل التطبيق فجأة ما يضيع التسجيل
  mr.ondataavailable = e => { if (!e.data.size) return; r.parts.push(e.data); const id = `~${r.id}~${String(r.n++).padStart(5, '0')}`, d = now0(r); r.saves.push(e.data.arrayBuffer().then(b => S.put('blobs', { id, data: b, type: r.type, note: note.id, d })).catch(() => {})); };
  mr.onstop = () => finish(r); mr.onerror = () => stop();
  st.getAudioTracks()[0].onended = () => stop();
  mr.start(10000); navigator.wakeLock?.request('screen').then(w => (rec === r ? r.wake = w : w.release())).catch(() => {});
  drawRec();
}
const now0 = r => r.acc + (r.on ? performance.now() - r.t0 : 0);
export function stop() { if (!rec) return Promise.resolve(); const r = rec; r.acc = now0(r); r.on = false; rec = null; clearInterval(tick); bar.hidden = true; mic.classList.remove('rec'); const p = new Promise(ok => (r.done = ok)); if (r.mr.state !== 'inactive') r.mr.stop(); else finish(r); return p; }
async function finish(r) {
  if (r.fin) return; r.fin = 1; if (rec === r) { r.acc = now0(r); r.on = false; rec = null; clearInterval(tick); bar.hidden = true; mic.classList.remove('rec'); }
  r.st.getTracks().forEach(t => t.stop()); r.wake?.release().catch(() => {});
  try { await Promise.all(r.saves); if (r.parts.length) { await keep(r.note, r.id, new Blob(r.parts, { type: r.type }), r.acc); toast('انحفظ التسجيل', { label: 'تشغيل', run: () => play(r.note, r.note.rec.at(-1)) }); } }
  catch (e) { console.warn(e); toast('تعذر حفظ التسجيل. افحص مساحة الجهاز.'); }
  r.done?.();
}
async function keep(note, id, blob, d) {
  await S.put('blobs', { id, data: await blob.arrayBuffer(), type: blob.type, name: 'تسجيل', size: blob.size }); await S.mark('b:' + id);
  note.rec = [...(note.rec || []), { i: id, d: Math.round(d), at: Date.now() }]; await S.saveItem(note);
  for (const k of await S.keys('blobs')) if (k.startsWith(`~${id}~`)) await S.del('blobs', k);
}
export async function recover() {
  const g = {}; for (const k of await S.keys('blobs')) if (k[0] === '~') (g[k.split('~')[1]] ||= []).push(k);
  for (const [id, ks] of Object.entries(g)) {
    const L = []; for (const k of ks.sort()) L.push(await S.get('blobs', k)); const n = S.items.get(L[0].note);
    if (!n) { for (const k of ks) await S.del('blobs', k); continue; }
    await keep(n, id, new Blob(L.map(x => x.data), { type: L[0].type }), L.at(-1).d); toast(`رجّعنا تسجيلًا ما اكتمل في «${n.name}»`);
  }
}
function drawRec() {
  mic.classList.add('rec'); bar.hidden = false; const t = el('b', { class: 'tm' }, '0:00'), p = btn('pause', 'إيقاف مؤقت', () => { const r = rec; if (!r) return; if (r.on) { r.acc = now0(r); r.on = false; r.mr.pause(); } else { r.t0 = performance.now(); r.on = true; r.mr.resume(); } p.innerHTML = icon(r.on ? 'pause' : 'mic'); p.setAttribute('aria-label', r.on ? 'إيقاف مؤقت' : 'متابعة التسجيل'); d.classList.toggle('off', !r.on); }), d = el('i', { class: 'live' });
  bar.replaceChildren(d, t, el('span', { class: 'hintx' }, 'اكتب عادي، وكتابتك تنربط بالصوت'), p, el('button', { class: 'main', type: 'button', icon: 'stop', onclick: stop }, 'إنهاء وحفظ'));
  clearInterval(tick); tick = setInterval(() => rec && (t.textContent = time(now())), 300);
}

// ——— التشغيل ———
export async function play(note, r) {
  closePlayer(); const b = await S.getBlob(r.i).catch(() => null); if (!b) return toast('هذا التسجيل محفوظ على جهاز ثاني فقط.');
  const url = URL.createObjectURL(new Blob([b.data], { type: b.type })), au = new Audio(url); pl = { r, au, url, t: 0, note };
  const me = pl, s = el('input', { type: 'range', min: 0, max: r.d, value: 0, id: 'seek', oninput: () => seek(+s.value) }), t = el('b', { class: 'tm' }); s.setAttribute('aria-label', 'موضع التسجيل');
  const pb = btn('play', 'تشغيل', () => au.paused ? au.play() : au.pause()), sp = el('button', { type: 'button', class: 'soft spd', dir: 'ltr', onclick() { const S = [1, 1.25, 1.5, 2], v = S[(S.indexOf(au.playbackRate) + 1) % 4]; au.playbackRate = v; sp.textContent = v + '×'; } }, '1×');
  sp.setAttribute('aria-label', 'السرعة');
  const paint = () => { const old = me.t; me.t = me.want ?? au.currentTime * 1000; s.value = me.t; t.textContent = `${time(me.t)} / ${time(r.d)}`; if (host.crossed(r.i, old, me.t)) host.refresh(); };
  me.paint = paint; au.onseeked = () => { me.want = null; }; au.onplay = au.onpause = () => { pb.innerHTML = icon(au.paused ? 'play' : 'pause'); pb.setAttribute('aria-label', au.paused ? 'تشغيل' : 'إيقاف'); };
  au.onended = () => { me.t = 1e12; host.refresh(); }; au.onerror = () => toast('تعذر تشغيل التسجيل.');
  bar.hidden = false; bar.replaceChildren(pb, t, s, sp, btn('more', 'خيارات التسجيل', e => menu(e.currentTarget, [{ icon: 'edit', label: 'تسمية', run: async () => { const n = await ask('اسم التسجيل', r.n || ''); if (n) { r.n = n; S.saveItem(note); } } }, { icon: 'trash', label: 'حذف التسجيل', danger: true, run: async () => { if (!await sure('تحذف التسجيل؟', 'ينحذف الصوت فقط، وكتابتك تبقى مكانها.')) return; closePlayer(); note.rec = note.rec.filter(x => x.i !== r.i); await S.saveItem(note); await S.dropBlobs([r.i]); } }])), btn('x', 'إغلاق التسجيل', closePlayer));
  clearInterval(tick); tick = setInterval(() => pl === me && !au.ended && paint(), 120); paint(); host.refresh(); au.play().catch(() => {});
}
function seek(ms) { if (!pl) return; pl.want = ms; pl.au.currentTime = ms / 1000; pl.paint(); host.refresh(); }
// لمس كلمة أثناء فتح التسجيل ينقل الصوت للحظة كتابتها
export function tap(o) { if (!pl || o?.r !== pl.r.i) return false; seek(Math.max(0, o.a - 1500)); pl.au.play().catch(() => {}); return true; }
export const playing = () => !!pl;
export function closePlayer() { if (!pl) return; pl.au.pause(); URL.revokeObjectURL(pl.url); pl = null; clearInterval(tick); bar.hidden = true; host.refresh(); }
