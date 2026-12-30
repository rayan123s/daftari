import * as S from './store.js';
import { icon, $, toast } from './util.js';
import { init, openItem, receive, offer } from './library.js';
import { start } from './sync.js';
import { close } from './editor.js';
import { recover } from './audio.js';
for (const [id, ic] of Object.entries({ back: 'right', pagesbtn: 'grid', undo: 'undo', redo: 'redo', share: 'down', more: 'more', mic: 'mic', findbtn: 'search', nightbtn: 'moon' })) $('#' + id).innerHTML = icon(ic);
$('#addpage').innerHTML = icon('plus') + 'صفحة جديدة';
await S.open(); init();
if (!S.localOK && !window.claude?.use) toast('المتصفح يمنع الحفظ على الجهاز. أوقف التصفح الخاص ثم افتح التطبيق من جديد.');
let last; try { last = S.items.get(sessionStorage.open); } catch {}
// الاختصار يفتح التطبيق بـ #share فتطلع نافذة اختيار المجلد لوحدها
const shared = () => { if (location.hash !== '#share') return false; history.replaceState(null, '', location.pathname); close().then(() => receive()); return true; };
addEventListener('hashchange', shared); addEventListener('pageshow', shared);
if (!shared()) { if (last && last.t === 'note' && !last.tr) openItem(last); offer(); }
document.addEventListener('visibilitychange', () => document.hidden || shared() || offer());
start().catch(console.warn); recover().catch(console.warn);
if (!window.claude?.use) { 
  const sw = navigator.serviceWorker, had = sw?.controller;
  sw?.register(new URL('../sw.js', import.meta.url)).then(r => document.addEventListener('visibilitychange', () => document.hidden || r.update().catch(() => {}))).catch(() => {});
  // التحديث الجديد يفتح لوحده إذا كنت في المكتبة، حتى لا يقطع الكتابة
  sw?.addEventListener('controllerchange', () => { if (had && $('#editor').hidden && !document.querySelector('dialog,#study') && !document.activeElement?.value) location.reload(); });
  navigator.storage?.persist?.().catch(() => {}); }
