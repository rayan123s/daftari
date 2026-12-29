// التخزين المحلي: كل شيء ينحفظ على الجهاز أولًا (IndexedDB)، والمزامنة تلحقه.
import { emit, uid } from './util.js';
export const items = new Map();       // المجلدات والدفاتر والملفات
const mem = { items: new Map(), inks: new Map(), blobs: new Map(), dirty: new Map(), thumbs: new Map() };
let db = null;
export let localOK = true;
export const durable = () => !!db;           // كل قراءة من التخزين ترجع نسخة جديدة

const connect1 = ms => new Promise((ok, no) => {
  const r = indexedDB.open('daftari', 1); let late = false;
  r.onupgradeneeded = () => { for (const s of Object.keys(mem)) r.result.createObjectStore(s, { keyPath: s === 'dirty' ? 'k' : 'id' }); };
  r.onsuccess = () => { if (late) return r.result.close(); r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error);
  setTimeout(() => { late = true; no(new Error('timeout')); }, ms);
});
// Safari أحيانًا يعلّق أول فتح للتخزين، والمحاولة الثانية تنجح
async function connect() { let err; for (const ms of [2500, 4000, 8000]) { try { indexedDB.databases?.().catch(() => {}); return await connect1(ms); } catch (e) { err = e; if (e?.message !== 'timeout') break; } } throw err; }
const opened = {}; opened.p = new Promise(r => (opened.go = r));      // أي حفظ أو قراءة ينتظر فتح التخزين، حتى ما يضيع شي
export async function open() {
  try { db = await connect(); } catch (e) { console.warn('IndexedDB', e); db = null; localOK = false; }
  opened.go(); for (const it of await all('items')) items.set(it.id, it);
}
// الآيباد أحيانًا يقطع الاتصال بالتخزين بعد الخروج من التطبيق (مثل فتح نافذة اختيار الملفات)، فنعيد الاتصال ونكرر العملية
let again = null;
async function op(s, mode, f, once) {
  const go = () => new Promise((ok, no) => {
    const t = db.transaction(s, mode), r = f(t.objectStore(s)); let v;
    r.onsuccess = () => { v = r.result; if (mode === 'readonly') ok(v); };
    t.oncomplete = () => ok(v); t.onabort = t.onerror = () => no(r.error || t.error || new Error('abort'));
  });
  try { return await go(); }
  catch (e) {
    if (e?.name === 'QuotaExceededError') { emit('full'); throw e; }
    if (once || e?.name === 'DataCloneError' || e?.name === 'DataError') throw e;
    console.warn('retry', e); const old = db;
    again ||= (async () => { try { old.close(); } catch {} db = await connect(); })().finally(() => (again = null));
    await again; return go();
  }
}
export async function put(s, v) { await opened.p; if (!db) { mem[s].set(v.id ?? v.k, v); return; } await op(s, 'readwrite', o => o.put(v)); }
export const get = async (s, id) => (await opened.p, db) ? op(s, 'readonly', o => o.get(id)) : mem[s].get(id);
export const keys = async s => (await opened.p, db) ? op(s, 'readonly', o => o.getAllKeys()) : [...mem[s].keys()];
export const del = async (s, id) => (await opened.p, db) ? op(s, 'readwrite', o => o.delete(id)) : mem[s].delete(id);
export const all = async s => (await opened.p, db) ? op(s, 'readonly', o => o.getAll()) : [...mem[s].values()];

let markN = 0;
export async function mark(k) { await put('dirty', { k, u: Date.now() + '.' + ++markN }); emit('dirty'); }

export async function saveItem(it, touch = true) {
  if (touch) it.u = Date.now();
  items.set(it.id, it);
  await put('items', it);
  if (touch) await mark('i:' + it.id);
  emit('items');
}
export function newItem(t, name, parent, extra = {}) {
  return { id: uid(), t, name, parent: parent || null, created: Date.now(), u: Date.now(), o: Date.now(), ...extra };
}
export async function saveInk(note, pid, objs) {
  const u = Date.now();
  await put('inks', { id: pid, u, o: objs });
  (note.pr ||= {})[pid] = u;
  note.o = u;
  await mark('p:' + pid + ':' + note.id);
  await saveItem(note);
}
export const loadInk = async pid => (await get('inks', pid))?.o || [];

// Safari يفشل أحيانًا في قراءة الملف، خصوصًا «الملفات» اللي هي بالأصل مجلدات، فنجرب أكثر من طريقة
export async function read(f) {
  const reader = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsArrayBuffer(b); }); let err;
  for (const go of [() => f.arrayBuffer(), () => reader(f), () => new Promise(r => setTimeout(r, 700)).then(() => new Response(f).arrayBuffer()), () => reader(f.slice(0, f.size, f.type))])
    try { const d = await go(); if (d.byteLength || !/\.zip$/i.test(f.name || '')) return d; err = new Error('empty'); } catch (e) { console.warn('read', e); err = e; }
  throw Object.assign(new Error('read: ' + (err?.message || err)), { name: 'FileReadError' });
}
export async function putBlob(blob, name = '', data) {
  const id = uid(); data ||= await read(blob);
  await put('blobs', { id, data, type: blob.type, name, size: data.byteLength });
  await mark('b:' + id);
  return id;
}
// الملف الكبير ينحفظ كما هو على القرص بدون ما يمر بالذاكرة، ونتأكد إنه ينقرأ
export async function putFile(file, name, type) {
  const id = uid(), data = new Blob([file], { type }); await op('blobs', 'readwrite', o => o.put({ id, data, type, name, size: data.size }), true);
  try { const r = (await get('blobs', id)).data; if (r.size !== file.size || !(await r.slice(-64).arrayBuffer()).byteLength) throw new Error('short'); } catch (e) { await del('blobs', id).catch(() => {}); throw e; }
  await mark('b:' + id); return id;
}
let remoteBlob = null;
export const setRemoteBlob = f => (remoteBlob = f);
const pend = new Map();
export function getBlob(id) {
  if (pend.has(id)) return pend.get(id);
  const p = (async () => {
    let b = await get('blobs', id);
    if (!b && remoteBlob) { b = await remoteBlob(id); if (b) await put('blobs', b).catch(() => {}); }
    return b || null;
  })().finally(() => pend.delete(id));
  pend.set(id, p);
  return p;
}

export const blobsOf = async it => {
  const s = new Set(); if (it.b) s.add(it.b);
  for (const r of it.rec || []) s.add(r.i); for (const c of it.cards || []) for (const b of [c.qb, c.ab]) if (b) s.add(b); for (const o of it.objs || []) { if (o.b) s.add(o.b); if (o.pb) s.add(o.pb); }
  for (const p of it.pages || []) { if (p.b) s.add(p.b); if (it.pr?.[p.i]) for (const o of await loadInk(p.i)) { if (o.b) s.add(o.b); if (o.pb) s.add(o.pb); } }
  return s;
};
export const children = id => [...items.values()].filter(i => i.parent === id);
// يحذف الملفات التي ما عاد يستخدمها أي عنصر
export async function dropBlobs(ids) {
  const mine = new Set(ids); if (!mine.size) return;
  for (const o of items.values()) for (const b of await blobsOf(o)) mine.delete(b);
  for (const b of mine) { await del('blobs', b); await del('dirty', 'b:' + b); await mark('x:b:' + b); }
}
export async function destroy(it) {
  for (const c of children(it.id)) await destroy(c);
  const mine = await blobsOf(it);
  items.delete(it.id);
  await del('items', it.id);
  await dropBlobs(mine);
  for (const p of it.pages || []) { await del('inks', p.i); await del('thumbs', p.i); await del('thumbs', 'ar:' + p.i); await del('dirty', 'p:' + p.i + ':' + it.id); if (it.pr?.[p.i]) await mark('x:p:' + p.i); }
  await del('dirty', 'i:' + it.id);
  await mark('x:i:' + it.id);
  emit('items');
}
