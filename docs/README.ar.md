# M.I.H AI — دليل المشروع (عربي)

تطبيق ذكاء اصطناعي (محادثة، صور، فيديو، تطبيقات، كتب) بواجهة عربية RTL + فرنسية + إنجليزية، مع نظام نقاط، اشتراكات Google Play، إعلانات AdMob، ولوحة إدارة كاملة.

## البنية
- **الواجهة والخادم**: TanStack Start (SSR) + React 19 + Tailwind 4 — يُنشر على Render كخدمة Node.
- **قاعدة البيانات**: Supabase (Auth, Postgres+RLS, Storage). الهجرات في `supabase/migrations/` وكل منطق النقاط داخل دوال SECURITY DEFINER ذرّية.
- **أندرويد**: غلاف Capacitor 8 يحمّل موقع Render (`CAP_SERVER_URL`) مع صفحة احتياطية في `www/`.
- **CI**: `.github/workflows/ci.yml` (اختبارات + بناء) و`android.yml` (APK/AAB + إصدار GitHub عند وسم `v*`).

## التشغيل محلياً
```bash
cp .env.example .env     # املأ القيم
npm install --legacy-peer-deps
npm run dev
```
قاعدة البيانات: طبّق ملفات `drizzle/migrations/*` ثم `supabase/migrations/*` بالترتيب (SQL Editor في Supabase أو `supabase db push`).

## النشر على Render
1. ادفع المشروع إلى GitHub.
2. في Render: New → Blueprint → اختر المستودع (يقرأ `render.yaml`).
3. أدخل المتغيرات السرّية (قائمتها أدناه). نقطة الفحص: `/api/health`. النشر التلقائي مفعّل.
4. ضع رابط الخدمة في `CORS_ORIGINS` (مع `https://localhost,capacitor://localhost` للتطبيق) وفي سر GitHub `CAP_SERVER_URL`.

## بناء APK/AAB
أضف أسرار GitHub: `CAP_SERVER_URL`, `ANDROID_PACKAGE_NAME`, `ADMOB_APP_ID`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. ثم:
```bash
git tag v1.0.0 && git push origin v1.0.0
```
يُرفق APK و AAB بالإصدار. بدون مفتاح التوقيع يُنتج APK غير موقّع (لا يصلح للنشر). إنشاء المفتاح: `keytool -genkey -v -keystore release.jks -alias mih -keyalg RSA -keysize 2048 -validity 10000` ثم `base64 -w0 release.jks`.

## المتغيرات السرّية
انظر `.env.example`. لا تُرفع أبداً إلى GitHub. أهمها: `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `PLAY_RTDN_SECRET`, `ADMIN_EMAILS`.

## الإعدادات الخارجية المطلوبة
- **المدير الرئيسي**: ضع بريدك في `ADMIN_EMAILS` — يحصل على دور admin عند أول دخول.
- **Google Play**: أنشئ اشتراكاً لكل خطة في Play Console، ثم ضع معرّفه في حقل `google_product_id` للخطة من لوحة الإدارة → الخطط، حساب خدمة بصلاحية قراءة الاشتراكات، وأنشئ Pub/Sub push إلى `https://<render>/api/play-rtdn?token=PLAY_RTDN_SECRET`.
- **AdMob**: أدخل معرّفات الوحدات في لوحة الإدارة → الإعلانات، وفعّل SSV بالرابط `https://<render>/api/admob-ssv`. الإعلانات التجريبية تُستخدم تلقائياً عند وضع الاختبار.
- **Google Login**: أنشئ Web client ID وضعه في `VITE_GOOGLE_WEB_CLIENT_ID` وفعّل Google في Supabase Auth.
- الأسعار والحدود والميزات لكل خطة تُعدَّل من لوحة الإدارة → الخطط (الأسعار فارغة حتى تحددها).

## الذكاء الاصطناعي (Google AI Studio)
احصل على مفتاح من https://aistudio.google.com/api-keys وضعه في `GEMINI_API_KEY` على الخادم فقط (Render). كل شيء يعمل عبر Gemini API:
- المحادثة والكتب والتطبيقات: `gemini-3.8-flash` (سريع) و`gemini-4-argon` (أقوى).
- الصور: `gemini-3-pro-image`. الفيديو: `gemini-omni-1.1-flash` (مهمة خلفية + استطلاع).
- يمكن تغيير أي نموذج بمتغيرات `GEMINI_MODEL_FAST/PRO` و`GEMINI_IMAGE_MODEL` و`GEMINI_VIDEO_MODEL`.
- أنماط GPT/Gemini/Grok/Claude في الواجهة بقيت كأنماط اختيار، لكنها كلها تعمل الآن على نماذج Gemini (لا توجد بوابة Lovable).
- مدة الفيديو: واجهة Gemini لا توثّق معامل مدة، فتُمرَّر المدة كتوجيه في النص فقط.

## النقاط
200 عند التسجيل، وتُجدَّد 200 كل 24 ساعة (لا تتراكم) بوقت الخادم UTC. السجل غير قابل للتعديل (trigger)، وكل عملية لها مفتاح فريد يمنع التكرار. مكافأة الإعلان لا تُمنح إلا بعد تحقق SSV.

## الأمان
RLS على كل الجداول، مفاتيح الخدمة على الخادم فقط، تحديد معدل الطلبات حسب الخطة، CORS بقائمة بيضاء، ترويسات أمان، سجل تدقيق لكل تعديل إداري. لا يُفعَّل أي اشتراك بضغطة زر: التحقق من Google Play في الخادم.
