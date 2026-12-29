// التخزين المحلي: كل شيء ينحفظ على الجهاز أولًا (IndexedDB)، والمزامنة تلحقه.
import { emit, uid } from './util.js';
export const items = new Map();       // المجلدات والدفاتر والملفات
const mem = { items: new Map(), inks: new Map(), blobs: new Map(), dirty: new Map(), thumbs: new Map() };
let db = null;
export let localOK = true;

const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open() {
  try {
    db = await new Promise((ok, no) => {
      const r = indexedDB.open('daftari', 1);
      r.onupgradeneeded = () => { for (const s of Object.keys(mem)) r.result.createObjectStore(s, { keyPath: s === 'dirty' ? 'k' : 'id' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      setTimeout(() => no(new Error('timeout')), 6000);
    });
    db.onversionchange = () => db.close();
  } catch (e) { console.warn('IndexedDB', e); db = null; localOK = false; }
  for (const it of await all('items')) items.set(it.id, it);
}
export async function put(s, v) {
  if (!db) { mem[s].set(v.id ?? v.k, v); return; }
  try { await req(db.transaction(s, 'readwrite').objectStore(s).put(v)); }
  catch (e) {
    if (e?.name === 'QuotaExceededError') emit('full');
    else if (e?.name === 'InvalidStateError') { db = await req(indexedDB.open('daftari', 1)); return req(db.transaction(s, 'readwrite').objectStore(s).put(v)); }
    throw e;
  }
}
export const get = async (s, id) => db ? req(db.transaction(s).objectStore(s).get(id)) : mem[s].get(id);
export const keys = async s => db ? req(db.transaction(s).objectStore(s).getAllKeys()) : [...mem[s].keys()];
export const del = async (s, id) => db ? req(db.transaction(s, 'readwrite').objectStore(s).delete(id)) : mem[s].delete(id);
export const all = async s => db ? req(db.transaction(s).objectStore(s).getAll()) : [...mem[s].values()];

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

export async function putBlob(blob, name = '') {
  const id = uid();
  await put('blobs', { id, data: await blob.arrayBuffer(), type: blob.type, name, size: blob.size });
  await mark('b:' + id);
  return id;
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
  for (const r of it.rec || []) s.add(r.i); for (const c of it.cards || []) for (const b of [c.qb, c.ab]) if (b) s.add(b); for (const o of it.objs || []) if (o.b) s.add(o.b);
  for (const p of it.pages || []) { if (p.b) s.add(p.b); if (it.pr?.[p.i]) for (const o of await loadInk(p.i)) if (o.b) s.add(o.b); }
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
  for (const p of it.pages || []) { await del('inks', p.i); await del('thumbs', p.i); await del('dirty', 'p:' + p.i + ':' + it.id); if (it.pr?.[p.i]) await mark('x:p:' + p.i); }
  await del('dirty', 'i:' + it.id);
  await mark('x:i:' + it.id);
  emit('items');
}
