# دفتري
تطبيق ويب لكتابة الملاحظات والتعليق على PDF بقلم Apple Pencil. ملفات ثابتة بدون خطوة بناء: ارفع المجلد على أي استضافة HTTPS وافتحه.
- `js/ink.js` محرك الحبر، `js/editor.js` المحرّر، `js/library.js` المكتبة، `js/store.js` التخزين المحلي، `js/sync.js` المزامنة داخل Claude، `js/io.js` الاستيراد والتصدير.
- عند أي تحديث غيّر رقم `V` في `sw.js`.
- المكتبات: perfect-freehand (MIT)، pdf-lib (MIT)، fflate (MIT)، PDF.js (Apache-2.0)، Lucide (ISC)، الخطوط (OFL).

## المزايا المضافة
- تسجيل صوتي مربوط بالكتابة (`js/audio.js`)
- بطاقات مراجعة متباعدة (`js/cards.js`)
- مهام بمواعيد (`js/tasks.js`)
- ملصقات وعناصر محفوظة (`js/stickers.js`)
- شريط إخفاء، وعناوين للصفحات، وبحث داخل الدفتر (`js/editor.js`)
- صوت ومقاطع فيديو على الصفحة (`js/audio.js`، `js/editor.js`)
- ترجمة من الإنجليزية إلى العربية داخل الجهاز وبدون إنترنت: `js/translate.js` المحرك، `js/reader.js` قراءة النص من PDF والصور، `js/terms.js` المصطلحات، `js/trans.js` الواجهة. المكتبات والتراخيص في `vendor/tr/README.md` و`vendor/ocr/README.md`.
