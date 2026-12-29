import * as S from './store.js';
import { icon, $, toast } from './util.js';
import { init, openItem } from './library.js';
import { start } from './sync.js';
import './editor.js';
for (const [id, ic] of Object.entries({ back: 'right', pagesbtn: 'grid', undo: 'undo', redo: 'redo', share: 'down', more: 'more' })) $('#' + id).innerHTML = icon(ic);
$('#addpage').innerHTML = icon('plus') + 'صفحة جديدة';
await S.open(); init();
if (!S.localOK && !window.claude?.use) toast('المتصفح يمنع الحفظ على الجهاز. أوقف التصفح الخاص ثم افتح التطبيق من جديد.');
let last; try { last = S.items.get(sessionStorage.open); } catch {}
if (last && last.t === 'note' && !last.tr) openItem(last);
start().catch(console.warn);
if (!window.claude?.use) { navigator.serviceWorker?.register(new URL('../sw.js', import.meta.url)).catch(() => {}); navigator.storage?.persist?.().catch(() => {}); }
