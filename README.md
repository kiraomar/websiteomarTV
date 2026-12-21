# Omar TV API

نسخة Vercel من واجهة القنوات التي تستخدم نفس بروتوكول المشروع المرجعي `fortestiptv`.

## المسارات

- `GET /channels?topic=all` لجلب القنوات.
- `GET /get-all-topics` لجلب التصنيفات.
- `GET /stream?id_live=CHANNEL_ID` لجلب مصادر القناة.
- `GET /play/CHANNEL_ID.m3u8` لإرجاع قائمة HLS الرئيسية.
- `GET /search?q=كلمة` للبحث.
- `GET /playlist.m3u` لإنشاء قائمة تشغيل M3U.

## النشر على Vercel

المشروع يستخدم `index.js` كـ Express serverless function. شغّل `npm install` ثم انشره على Vercel باستخدام إعدادات `vercel.json`.

> يعتمد تشغيل القنوات على توفر خدمة المصدر الخارجية وصلاحية بياناتها، وقد تتغير روابط البث أو تتوقف من جهة المزود.
