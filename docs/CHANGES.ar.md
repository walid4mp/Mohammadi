# ما تغيّر
- **جديد**: هجرات المنصة (محافظ، نقاط، خطط، اشتراكات، إعلانات، إشعارات، دعم، سجل تدقيق، أخطاء، برومو، حدود معدل)، مكتبات الخادم (RBAC, SSV, Play Billing), مسارات `/api/health|admob-ssv|play-rtdn|client-error`, i18n ثلاثي اللغات + وضع ليلي/نهاري, Splash, صفحات المحفظة/الخطط/الملف/الإشعارات/الدعم, لوحة إدارة كاملة, Capacitor + CI + Render.
- **عُدِّل**: `chat.ts`, `create.ts`, `media.functions.ts` (خصم/استرداد نقاط)، `server.ts` (CORS/ترويسات)، `__root.tsx`, `styles.css`, `Creator`, صفحة المحادثة.
- **استُبدل**: `listUsers`/`setSubscription` القديمة في `admin.functions.ts` بدوال لوحة الإدارة الجديدة (الوظيفة محفوظة في الواجهة الجديدة). جدول `subscriptions` القديم لم يُحذف؛ نُقلت بياناته إلى `user_subscriptions`.
- لا توجد قاعدة git في هذه البيئة، لذا لا يوجد سجل commits؛ ارفع المشروع كأول commit.
