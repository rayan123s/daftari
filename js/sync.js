// النسخة السحابية: تعمل فقط عندما يُفتح التطبيق داخل Claude. الجهاز أولًا، والسحابة تلحقه.
import * as S from './store.js';
import { emit, on } from './util.js';
export const state = { mode: 'local', note: '' };   // local | sync | ok | wait | full
const set = (mode, note = '') => { if (state.mode !== mode || state.note !== note) { Object.assign(state, { mode, note }); emit('sync'); } };
let db, assets, ready = false, running = false, again = false, timer, wait = 0;
const CHUNK = 200000;
const OKTYPES = /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|application\/(pdf|json)|text\/(csv|markdown|plain))$/;
const clean = it => Object.fromEntries(Object.entries(it).filter(([k]) => k[0] !== '_'));

export async function start() {
  const use = window.claude?.use; if (!use) return;
  [db, assets] = await Promise.all([use('db').catch(() => null), use('assets').catch(() => null)]);
  if (!db) return;
  set('sync');
  S.setRemoteBlob(fetchBlob);
  db.collection('items').onSnapshot(async snap => {
    if (snap.metadata.fromCache) return;
    for (const c of snap.docChanges()) if (c.type !== 'removed' && !c.doc.metadata.hasPendingWrites) await merge(c.doc.data()).catch(console.warn);
    if (!ready) { ready = true; await pushMissing(new Set(snap.docs.map(d => d.id))); }
    kick(50); pullAll();
  }, e => { console.warn('sync', e.code); ready = false; set('wait', 'السحابة غير متاحة الآن. شغلك محفوظ على هذا الجهاز.'); });
  on('dirty', () => kick(2500));
  addEventListener('online', () => kick(500));
  document.addEventListener('visibilitychange', () => document.hidden && kick(0));
}
async function pushMissing(remote) {
  for (const it of S.items.values()) if (!remote.has(it.id)) {
    await S.mark('i:' + it.id);
    for (const p of it.pages || []) if (it.pr?.[p.i]) await S.mark('p:' + p.i + ':' + it.id);
    for (const b of await S.blobsOf(it)) await S.mark('b:' + b);
  }
}
async function dirtyKeys() { return new Map((await S.all('dirty')).map(d => [d.k, d.u])); }

// دمج: الأحدث يفوز في البيانات، والصفحات تتجمع من الجهتين فلا يضيع شيء
async function merge(r) {
  const l = S.items.get(r.id), dirty = await dirtyKeys();
  if (dirty.has('x:i:' + r.id)) return;
  if (r.dead) {
    if (l) { S.items.delete(r.id); await S.del('items', r.id); await S.del('dirty', 'i:' + r.id); for (const p of l.pages || []) { await S.del('inks', p.i); await S.del('dirty', 'p:' + p.i + ':' + r.id); } emit('items'); emit('gone', r.id); }
    return;
  }
  if (!l) { const it = { ...r, pr: {}, _want: { ...r.pr } }; await S.saveItem(it, false); return; }
  const [win, lose] = r.u > l.u ? [r, l] : [l, r];
  const m = { ...win, ...Object.fromEntries(Object.entries(l).filter(([k]) => k[0] === '_')), pr: { ...l.pr } };
  if (m.pages) {
    m.dp = [...new Set([...(r.dp || []), ...(l.dp || [])])];
    const have = new Set([...m.pages.map(p => p.i), ...m.dp]);
    m.pages = [...m.pages.filter(p => !m.dp.includes(p.i)), ...(lose.pages || []).filter(p => !have.has(p.i))];
    m._want = { ...m._want };
    for (const [pid, u] of Object.entries(r.pr || {})) if (u !== l._b?.[pid] && u !== l.pr?.[pid]) m._want[pid] = u;
  }
  const changed = JSON.stringify(m.pages) !== JSON.stringify(l.pages);
  Object.assign(l, m); await S.saveItem(l, false);
  if (changed) emit('pages', l.id);
}
let pulling = false;
async function pullAll() {
  if (pulling) return; pulling = true;
  try { for (const it of [...S.items.values()].sort((a, b) => (b.o || 0) - (a.o || 0))) for (const pid of Object.keys(it._want || {})) await pull(it, pid); }
  catch (e) { console.warn('pull', e.code || e); setTimeout(pullAll, 20000); }
  pulling = false;
}
const inflight = new Map();
export function pull(it, pid) {
  if (!db || !it._want?.[pid]) return Promise.resolve();
  if (inflight.has(pid)) return inflight.get(pid);
  const p = (async () => {
    const d = (await db.doc('pages/' + pid).get()).data();
    if (d) {
      let s = d.s;
      for (let i = 1; i < d.n; i++) { const c = (await db.doc(`pages/${pid}/c/${i}`).get()).data(); if (!c || c.u !== d.u) throw new Error('chunk'); s += c.s; }
      const key = 'p:' + pid + ':' + it.id, isDirty = (await dirtyKeys()).has(key), mine = await S.get('inks', pid);
      if (d.u !== it._b?.[pid]) {
        let o = JSON.parse(s);
        if (isDirty && mine) { const ids = new Set(o.map(x => x.i)); o = [...o, ...mine.o.filter(x => !ids.has(x.i))]; }
        const u = isDirty ? Date.now() : d.u;
        await S.put('inks', { id: pid, u, o });
        (it.pr ||= {})[pid] = u; if (isDirty) await S.mark(key);
        (it._b ||= {})[pid] = d.u;
        emit('ink', { pid, note: it.id });
      }
    }
    delete it._want[pid]; await S.saveItem(it, false);
  })().finally(() => inflight.delete(pid));
  inflight.set(pid, p); return p;
}
async function fetchBlob(id) {
  const d = (await db.doc('blobs/' + id).get()).data(); if (!d?.a) return null;
  const r = await fetch('/_blob/' + d.a); if (!r.ok) return null;
  return { id, data: await r.arrayBuffer(), type: d.t, name: d.n, size: d.z };
}

function kick(ms) { if (!db || !ready) return; clearTimeout(timer); timer = setTimeout(run, Math.max(ms, wait)); }
async function run() {
  if (running) { again = true; return; }
  running = true; again = false; let skipped = 0;
  try {
    const rank = k => k[0] === 'b' ? 0 : k[0] === 'p' ? 1 : k[0] === 'i' ? 2 : 3;
    const todo = (await S.all('dirty')).sort((a, b) => rank(a.k) - rank(b.k));
    if (todo.length) set('sync');
    for (const d of todo) {
      const r = await push(d.k);
      if (r === 'later') { skipped++; continue; }
      if ((await S.get('dirty', d.k))?.u === d.u) await S.del('dirty', d.k);
    }
    wait = 0; set('ok');
  } catch (e) {
    console.warn('push', e.code || e);
    if (e.code === 'quota_exceeded' || e.code === 'quota_or_state') set('full', 'امتلأت مساحة السحابة. شغلك محفوظ على الجهاز، وننصحك بعمل نسخة احتياطية.');
    else { set('wait', 'بانتظار الاتصال. شغلك محفوظ على هذا الجهاز.'); wait = Math.min(120000, (wait || 7500) * 2); running = false; kick(wait); return; }
  }
  running = false; if (again) kick(1500);
}
async function push(k) {
  const [t, id, note] = k.split(':');
  if (t === 'i') { const it = S.items.get(id); if (!it) return;
    // لا نعلن عن نسخة صفحة قبل أن تُرفع فعلًا
    const c = clean(it), dirty = await dirtyKeys(); c.pr = { ...c.pr };
    for (const pid of Object.keys(c.pr)) if (dirty.has('p:' + pid + ':' + id)) { if (it._b?.[pid]) c.pr[pid] = it._b[pid]; else delete c.pr[pid]; }
    await db.doc('items/' + id).set(c);
  }
  if (t === 'p') {
    const it = S.items.get(note), ink = await S.get('inks', id); if (!it || !ink) return;
    if (it._want?.[id]) { await pull(it, id); return 'later'; }
    // لو كتب جهاز ثاني على نفس الصفحة بعد آخر مزامنة: ندمج قبل الرفع
    const now = (await db.doc('pages/' + id).get()).data();
    if (now && now.u !== it._b?.[id] && now.u !== ink.u) { (it._want ||= {})[id] = now.u; await pull(it, id); return 'later'; }
    const s = JSON.stringify(ink.o), n = Math.max(1, Math.ceil(s.length / CHUNK));
    for (let i = 1; i < n; i++) await db.doc(`pages/${id}/c/${i}`).set({ u: ink.u, s: s.slice(i * CHUNK, (i + 1) * CHUNK) });
    await db.doc('pages/' + id).set({ u: ink.u, n, s: s.slice(0, CHUNK) });
    (it._b ||= {})[id] = ink.u; await S.saveItem(it, false);
    if (!(await S.get('dirty', 'i:' + note))) await S.mark('i:' + note);
  }
  if (t === 'b') {
    const b = await S.get('blobs', id); if (!b || b.a) return;
    if (!assets || !OKTYPES.test(b.type) || b.size > 32 * 1048576) { if (!b.lo) await S.put('blobs', { ...b, lo: 1 }); emit('items'); return; }
    const r = await assets.upload(new Blob([b.data], { type: b.type }), { type: b.type });
    await db.doc('blobs/' + id).set({ a: r.id, t: b.type, n: b.name, z: b.size });
    await S.put('blobs', { ...b, a: r.id });
  }
  if (t === 'x') {
    const kind = id, xid = note;
    if (kind === 'i') await db.doc('items/' + xid).set({ id: xid, dead: 1, u: Date.now() });
    if (kind === 'p') { const d = (await db.doc('pages/' + xid).get()).data(); for (let i = 1; i < (d?.n || 0); i++) await db.doc(`pages/${xid}/c/${i}`).delete(); await db.doc('pages/' + xid).delete(); }
    if (kind === 'b') { const d = (await db.doc('blobs/' + xid).get()).data(); if (d?.a && assets) await assets.delete(d.a).catch(() => {}); await db.doc('blobs/' + xid).delete(); }
  }
}
// ملفات بقيت على الجهاز فقط (حجم أو نوع غير مدعوم سحابيًا)
export async function localOnly(it) { if (!db) return false; for (const b of await S.blobsOf(it)) if ((await S.get('blobs', b))?.lo) return true; return false; }
