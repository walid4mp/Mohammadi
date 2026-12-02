-- =====================================================================
-- 20261123000002: منصة الحسابات والنقاط والاشتراكات والإعلانات والإدارة
-- كل الأرقام الافتراضية هنا قابلة للتعديل من لوحة الإدارة (جداول plans / feature_costs / ad_settings / app_settings)
-- كل عمليات النقاط والاشتراكات تتم داخل دوال SECURITY DEFINER لا يستطيع المستخدم استدعاءها مباشرة (إلا القراءة).
-- =====================================================================

-- ---------- أدوات مساعدة ----------
CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'السجل غير قابل للتعديل أو الحذف (%.%)', TG_TABLE_SCHEMA, TG_TABLE_NAME USING ERRCODE = '42501'; END $$;

-- ---------- إعدادات التطبيق ----------
CREATE TABLE public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  description text,
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.app_settings TO anon, authenticated;
GRANT ALL ON public.app_settings TO service_role;
CREATE POLICY "public settings readable" ON public.app_settings FOR SELECT TO anon, authenticated USING (is_public);
CREATE TRIGGER app_settings_touch BEFORE UPDATE ON public.app_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.app_settings(key, value, description, is_public) VALUES
 ('refill_interval_hours', '24', 'مدة تجديد النقاط بالساعات', true),
 ('signup_bonus_points', '200', 'نقاط المستخدم الجديد (تُمنح مرة واحدة عند إنشاء الحساب)', false),
 ('require_verified_email_to_spend', 'true', 'منع صرف النقاط قبل تأكيد البريد (يحدّ من الحسابات المتعددة)', false),
 ('blocked_email_domains', '["mailinator.com","guerrillamail.com","10minutemail.com","yopmail.com","trashmail.com","tempmail.com"]', 'نطاقات بريد مؤقتة ممنوعة عند التسجيل', false),
 ('maintenance_mode', 'false', 'وضع الصيانة', true),
 ('support_email', '""', 'بريد الدعم الفني', true),
 ('i18n_overrides', '{"ar":{},"fr":{},"en":{}}', 'تعديل نصوص الواجهة لكل لغة بدون تحديث التطبيق', true),
 ('rewarded_ad_requires_ssv', 'true', 'منح نقاط الإعلان فقط بعد تحقق AdMob SSV من الخادم', false);

-- ---------- الملفات الشخصية ----------
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  username text,
  avatar_url text,
  locale text NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar','fr','en')),
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark','light','system')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','banned','disabled')),
  status_reason text,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT username_format CHECK (username IS NULL OR username ~ '^[A-Za-z0-9_؀-ۿ\.\- ]{2,32}$')
);
CREATE UNIQUE INDEX profiles_username_lower_idx ON public.profiles (lower(username)) WHERE username IS NOT NULL;
CREATE INDEX profiles_email_idx ON public.profiles (lower(email));
CREATE INDEX profiles_status_idx ON public.profiles (status);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (username, avatar_url, locale, theme, last_seen_at) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
CREATE POLICY "own profile read" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- الباقات ----------
CREATE TABLE public.plans (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{2,24}$'),
  name text NOT NULL,
  tier int NOT NULL UNIQUE,                 -- 0=free 1=basic 2=pro 3=premium
  daily_points int NOT NULL CHECK (daily_points >= 0),
  price_monthly numeric(10,2) CHECK (price_monthly IS NULL OR price_monthly >= 0),
  price_yearly numeric(10,2) CHECK (price_yearly IS NULL OR price_yearly >= 0),
  currency text NOT NULL DEFAULT 'USD',
  ad_free boolean NOT NULL DEFAULT false,
  priority int NOT NULL DEFAULT 0,          -- أولوية المعالجة: تضاعف حدّ الطلبات في الدقيقة (0 = عادي)
  max_video_seconds int NOT NULL DEFAULT 10,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,   -- نقاط عرض في صفحة الاشتراكات
  google_product_id text,                    -- معرّف الاشتراك في Google Play Console
  google_base_plan_monthly text,
  google_base_plan_yearly text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.plans TO anon, authenticated;
GRANT ALL ON public.plans TO service_role;
CREATE POLICY "active plans readable" ON public.plans FOR SELECT TO anon, authenticated USING (is_active OR id = 'free');
CREATE TRIGGER plans_touch BEFORE UPDATE ON public.plans FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- قيم ابتدائية فقط: عدّلها من لوحة الإدارة. الأسعار null = لم تُحدَّد بعد فلا يمكن شراء الباقة.
INSERT INTO public.plans(id, name, tier, daily_points, price_monthly, price_yearly, ad_free, priority, max_video_seconds, features) VALUES
 ('free',    'Free',    0, 200,  0,    0,    false, 0, 10, '["daily_points","ads"]'),
 ('basic',   'Basic',   1, 600,  NULL, NULL, false, 1, 10, '["daily_points","faster","fewer_limits"]'),
 ('pro',     'Pro',     2, 1500, NULL, NULL, true,  2, 10, '["daily_points","no_ads","priority","usage_history"]'),
 ('premium', 'Premium', 3, 5000, NULL, NULL, true,  3, 10, '["daily_points","no_ads","top_priority","exclusive_tools","vip_support"]');
UPDATE public.plans SET is_active = true;

-- ---------- تكلفة الميزات بالنقاط ----------
CREATE TABLE public.feature_costs (
  feature text PRIMARY KEY CHECK (feature ~ '^[a-z0-9_]{2,32}$'),
  label text NOT NULL,
  cost int NOT NULL CHECK (cost >= 0),
  is_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_costs ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.feature_costs TO anon, authenticated;
GRANT ALL ON public.feature_costs TO service_role;
CREATE POLICY "costs readable" ON public.feature_costs FOR SELECT TO anon, authenticated USING (true);
CREATE TRIGGER feature_costs_touch BEFORE UPDATE ON public.feature_costs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
-- الدردشة والصور كانتا مجانيتين دائماً في المشروع الأصلي فتبقيان بتكلفة 0 (تعدّل من الإدارة)
INSERT INTO public.feature_costs(feature, label, cost) VALUES
 ('chat','الدردشة',0), ('image','توليد صورة',0), ('video_5','فيديو 5 ثوانٍ',100),
 ('video_10','فيديو 10 ثوانٍ',150), ('app','Build App',40), ('book','كتاب',40);

-- ---------- المحافظ وسجل النقاط ----------
CREATE TABLE public.wallets (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance int NOT NULL DEFAULT 0 CHECK (balance >= 0),
  last_refill_at timestamptz NOT NULL DEFAULT now(),
  lifetime_earned bigint NOT NULL DEFAULT 0,
  lifetime_spent bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.wallets TO authenticated;
GRANT ALL ON public.wallets TO service_role;
CREATE POLICY "own wallet read" ON public.wallets FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.point_transactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delta int NOT NULL CHECK (delta <> 0),
  balance_after int NOT NULL CHECK (balance_after >= 0),
  kind text NOT NULL CHECK (kind IN ('signup','daily_refill','spend','refund','ad_reward','promo','admin_grant','admin_deduct','subscription_bonus')),
  feature text,
  ref text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX point_tx_user_idx ON public.point_transactions (user_id, id DESC);
CREATE INDEX point_tx_kind_idx ON public.point_transactions (kind, created_at DESC);
-- منع تكرار منح نفس المرجع (إعلان / كود ترويجي / استرداد) لنفس المستخدم
CREATE UNIQUE INDEX point_tx_idempotent_idx ON public.point_transactions (user_id, kind, ref) WHERE ref IS NOT NULL AND kind IN ('ad_reward','promo','refund','signup');
ALTER TABLE public.point_transactions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.point_transactions TO authenticated;
GRANT ALL ON public.point_transactions TO service_role;
CREATE POLICY "own point tx read" ON public.point_transactions FOR SELECT TO authenticated USING (user_id = auth.uid());
-- سجل غير قابل للتعديل (حتى من service_role عبر الواجهة؛ الحذف يحدث فقط بحذف المستخدم عبر CASCADE)
CREATE TRIGGER point_tx_immutable BEFORE UPDATE ON public.point_transactions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

CREATE TABLE public.daily_rewards (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id text NOT NULL,
  points_granted int NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  next_refill_at timestamptz NOT NULL
);
CREATE INDEX daily_rewards_user_idx ON public.daily_rewards (user_id, granted_at DESC);
ALTER TABLE public.daily_rewards ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.daily_rewards TO authenticated;
GRANT ALL ON public.daily_rewards TO service_role;
CREATE POLICY "own daily rewards read" ON public.daily_rewards FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ---------- الاشتراكات والمدفوعات ----------
CREATE TABLE public.user_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES public.plans(id),
  billing_period text NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly','yearly','manual')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','canceled','grace','on_hold','paused','expired','revoked','pending')),
  source text NOT NULL CHECK (source IN ('google_play','manual','migrated','promo')),
  purchase_token text UNIQUE,
  google_order_id text,
  auto_renewing boolean NOT NULL DEFAULT false,
  current_period_start timestamptz,
  current_period_end timestamptz,
  acknowledged boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_subs_user_idx ON public.user_subscriptions (user_id, status);
CREATE INDEX user_subs_end_idx ON public.user_subscriptions (current_period_end);
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.user_subscriptions TO authenticated;
GRANT ALL ON public.user_subscriptions TO service_role;
CREATE POLICY "own subs read" ON public.user_subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE TRIGGER user_subs_touch BEFORE UPDATE ON public.user_subscriptions FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('google_play','manual')),
  event text NOT NULL DEFAULT 'purchase',       -- purchase / renewal / cancel / revoke / expire / manual
  product_id text,
  plan_id text,
  order_id text,
  purchase_token text,
  amount numeric(12,2),
  currency text,
  status text NOT NULL DEFAULT 'succeeded',
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_tx_order_idx ON public.payment_transactions (provider, order_id, event) WHERE order_id IS NOT NULL;
CREATE INDEX payment_tx_user_idx ON public.payment_transactions (user_id, created_at DESC);
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, user_id, subscription_id, provider, event, product_id, plan_id, order_id, amount, currency, status, created_at) ON public.payment_transactions TO authenticated;
GRANT ALL ON public.payment_transactions TO service_role;
CREATE POLICY "own payments read" ON public.payment_transactions FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ترحيل المشتركين القدامى (جدول subscriptions القديم يبقى كما هو كنسخة احتياطية)
INSERT INTO public.user_subscriptions(user_id, plan_id, billing_period, status, source, current_period_end)
SELECT s.user_id, 'premium', 'manual', 'active', 'migrated', s.current_period_end
FROM public.subscriptions s
WHERE s.status = 'active' AND (s.current_period_end IS NULL OR s.current_period_end > now())
  AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = s.user_id);

-- ---------- الإعلانات ----------
CREATE TABLE public.ad_settings (
  ad_type text PRIMARY KEY CHECK (ad_type IN ('banner','interstitial','rewarded')),
  is_enabled boolean NOT NULL DEFAULT false,
  android_unit_id text,                        -- يترك فارغاً = وحدة اختبار Google
  test_mode boolean NOT NULL DEFAULT true,
  placements jsonb NOT NULL DEFAULT '[]'::jsonb,   -- أسماء الشاشات: chat, wallet, plans ...
  reward_points int NOT NULL DEFAULT 0 CHECK (reward_points >= 0),
  daily_cap int NOT NULL DEFAULT 0 CHECK (daily_cap >= 0),          -- أقصى مكافآت/مستخدم/يوم (0=بلا مكافأة)
  min_interval_seconds int NOT NULL DEFAULT 0 CHECK (min_interval_seconds >= 0),   -- أدنى فاصل بين إعلانين
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ad_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.ad_settings TO anon, authenticated;
GRANT ALL ON public.ad_settings TO service_role;
CREATE POLICY "ad settings readable" ON public.ad_settings FOR SELECT TO anon, authenticated USING (true);
CREATE TRIGGER ad_settings_touch BEFORE UPDATE ON public.ad_settings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
-- كل الإعلانات متوقفة افتراضياً حتى تُدخل معرّفات AdMob الحقيقية وتفعّلها
INSERT INTO public.ad_settings(ad_type, is_enabled, placements, reward_points, daily_cap, min_interval_seconds) VALUES
 ('banner', false, '["chat","wallet"]', 0, 0, 0),
 ('interstitial', false, '["after_creation"]', 0, 0, 180),
 ('rewarded', false, '["wallet"]', 0, 0, 60);

CREATE TABLE public.rewarded_ad_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','granted','rejected','expired')),
  points int NOT NULL DEFAULT 0,
  admob_transaction_id text UNIQUE,            -- يمنع إعادة استعمال نفس إشعار SSV
  reject_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz
);
CREATE INDEX ad_claims_user_idx ON public.rewarded_ad_claims (user_id, created_at DESC);
ALTER TABLE public.rewarded_ad_claims ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.rewarded_ad_claims TO authenticated;
GRANT ALL ON public.rewarded_ad_claims TO service_role;
CREATE POLICY "own claims read" ON public.rewarded_ad_claims FOR SELECT TO authenticated USING (user_id = auth.uid());

-- ---------- الإشعارات ----------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,   -- NULL = بث عام
  plan_id text REFERENCES public.plans(id) ON DELETE CASCADE, -- NULL = كل الباقات (مع user_id NULL)
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON public.notifications (user_id, created_at DESC);
CREATE INDEX notifications_plan_idx ON public.notifications (plan_id, created_at DESC);
CREATE TABLE public.notification_reads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notification_id)
);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.notifications TO authenticated;
GRANT SELECT, INSERT ON public.notification_reads TO authenticated;
GRANT ALL ON public.notifications, public.notification_reads TO service_role;
-- الإشعارات تُقرأ فقط عبر my_notifications() (تحترم الاستهداف)؛ القراءة المباشرة للجدول مغلقة
REVOKE SELECT ON public.notifications FROM authenticated;
CREATE POLICY "own reads select" ON public.notification_reads FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "own reads insert" ON public.notification_reads FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- ---------- سجل نشاط الإدارة / الأخطاء / الدعم / الأكواد ----------
CREATE TABLE public.admin_activity_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  actor_email text,
  action text NOT NULL,
  target_type text,
  target_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_logs_idx ON public.admin_activity_logs (created_at DESC);
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.admin_activity_logs TO service_role;
CREATE TRIGGER admin_logs_immutable BEFORE UPDATE OR DELETE ON public.admin_activity_logs FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

CREATE TABLE public.error_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid,
  source text NOT NULL,
  message text NOT NULL,
  stack text,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX error_logs_idx ON public.error_logs (created_at DESC);
ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.error_logs TO service_role;

CREATE TABLE public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 2 AND 150),
  message text NOT NULL CHECK (char_length(message) BETWEEN 2 AND 4000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  admin_reply text,
  replied_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_tickets_idx ON public.support_tickets (status, created_at DESC);
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.support_tickets TO authenticated;
GRANT ALL ON public.support_tickets TO service_role;
CREATE POLICY "own tickets read" ON public.support_tickets FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "own tickets insert" ON public.support_tickets FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'open' AND admin_reply IS NULL);
CREATE TRIGGER support_touch BEFORE UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.promo_codes (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  kind text NOT NULL CHECK (kind IN ('points','subscription_days')),
  value int NOT NULL CHECK (value > 0),
  plan_id text REFERENCES public.plans(id),     -- مطلوب عند kind = subscription_days
  max_uses int,
  used_count int NOT NULL DEFAULT 0,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'subscription_days' OR plan_id IS NOT NULL)
);
CREATE TABLE public.promo_redemptions (
  code text NOT NULL REFERENCES public.promo_codes(code) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, user_id)
);
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.promo_codes, public.promo_redemptions TO service_role;

-- حدّ معدّل بسيط على الخادم (مفتاح + نافذة زمنية)
CREATE TABLE public.rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits int NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.rate_limits TO service_role;

-- =====================================================================
-- الدوال
-- =====================================================================
CREATE OR REPLACE FUNCTION public.setting_int(_key text, _default int) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (value #>> '{}')::int FROM public.app_settings WHERE key = _key), _default)
$$;
CREATE OR REPLACE FUNCTION public.setting_bool(_key text, _default boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (value #>> '{}')::boolean FROM public.app_settings WHERE key = _key), _default)
$$;

-- الباقة الفعلية: أعلى باقة نشطة؛ المدير يُعامل كـ premium (يحافظ على سلوك is_premium القديم)
CREATE OR REPLACE FUNCTION public.effective_plan(_user_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT 'premium' WHERE public.has_role(_user_id, 'admin')),
    (SELECT p.id FROM public.user_subscriptions s JOIN public.plans p ON p.id = s.plan_id
      WHERE s.user_id = _user_id
        AND s.status IN ('active','canceled','grace')
        AND (s.current_period_end IS NULL OR s.current_period_end > now())
      ORDER BY p.tier DESC LIMIT 1),
    'free')
$$;

CREATE OR REPLACE FUNCTION public.is_premium(_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.effective_plan(_user_id) <> 'free'
$$;

-- منح/خصم داخلي (ليس للعميل). يُقفل المحفظة ويكتب السجل بشكل ذري.
CREATE OR REPLACE FUNCTION public._wallet_apply(_uid uuid, _delta int, _kind text, _feature text, _ref text, _meta jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.wallets%ROWTYPE; nb int;
BEGIN
  SELECT * INTO w FROM public.wallets WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'wallet_not_found' USING ERRCODE = 'P0002'; END IF;
  nb := w.balance + _delta;
  IF nb < 0 THEN RAISE EXCEPTION 'insufficient_points' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.wallets SET balance = nb, updated_at = now(),
    lifetime_earned = lifetime_earned + GREATEST(_delta, 0),
    lifetime_spent  = lifetime_spent  + GREATEST(-_delta, 0)
  WHERE user_id = _uid;
  INSERT INTO public.point_transactions(user_id, delta, balance_after, kind, feature, ref, meta)
  VALUES (_uid, _delta, nb, _kind, _feature, _ref, COALESCE(_meta, '{}'::jsonb));
  RETURN nb;
END $$;

-- تجديد كسول بتوقيت الخادم UTC: لا تراكم — الرصيد يصبح max(الرصيد الحالي، حصة الباقة)
CREATE OR REPLACE FUNCTION public._refill_if_due(_uid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.wallets%ROWTYPE; hrs int; allowance int; pid text; inc int;
BEGIN
  SELECT * INTO w FROM public.wallets WHERE user_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  hrs := GREATEST(public.setting_int('refill_interval_hours', 24), 1);
  IF now() < w.last_refill_at + make_interval(hours => hrs) THEN RETURN; END IF;
  pid := public.effective_plan(_uid);
  SELECT daily_points INTO allowance FROM public.plans WHERE id = pid;
  inc := GREATEST(allowance - w.balance, 0);
  UPDATE public.wallets SET last_refill_at = now() WHERE user_id = _uid;
  INSERT INTO public.daily_rewards(user_id, plan_id, points_granted, granted_at, next_refill_at)
  VALUES (_uid, pid, inc, now(), now() + make_interval(hours => hrs));
  IF inc > 0 THEN
    PERFORM public._wallet_apply(_uid, inc, 'daily_refill', NULL, NULL, jsonb_build_object('plan', pid, 'allowance', allowance));
  END IF;
END $$;

-- المستخدم يقرأ محفظته (مع تجديد تلقائي إن حان الوقت)
CREATE OR REPLACE FUNCTION public.get_my_wallet() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); w public.wallets%ROWTYPE; pid text; pl public.plans%ROWTYPE; hrs int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.wallets WHERE user_id = uid) THEN
    -- احتياط: إن لم يعمل trigger إنشاء المستخدم في بيئة الاستضافة، تُنشأ المحفظة عند أول طلب
    PERFORM public._bootstrap_user(uid, (SELECT email FROM auth.users WHERE id = uid), NULL);
  END IF;
  PERFORM public._refill_if_due(uid);
  SELECT * INTO w FROM public.wallets WHERE user_id = uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'wallet_not_found' USING ERRCODE = 'P0002'; END IF;
  pid := public.effective_plan(uid);
  SELECT * INTO pl FROM public.plans WHERE id = pid;
  hrs := GREATEST(public.setting_int('refill_interval_hours', 24), 1);
  RETURN jsonb_build_object(
    'balance', w.balance,
    'plan_id', pid, 'plan_name', pl.name, 'daily_points', pl.daily_points, 'ad_free', pl.ad_free,
    'max_video_seconds', pl.max_video_seconds, 'priority', pl.priority,
    'last_refill_at', w.last_refill_at,
    'next_refill_at', w.last_refill_at + make_interval(hours => hrs),
    'server_now', now());
END $$;

-- صرف نقاط (للخادم فقط). يرجع معرّف عملية الخصم لاستخدامه في الاسترداد عند الفشل.
CREATE OR REPLACE FUNCTION public.spend_points_for(_uid uuid, _feature text, _ref text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fc public.feature_costs%ROWTYPE; p public.profiles%ROWTYPE; confirmed timestamptz; nb int; txid bigint;
BEGIN
  SELECT * INTO fc FROM public.feature_costs WHERE feature = _feature;
  IF NOT FOUND OR NOT fc.is_enabled THEN RAISE EXCEPTION 'feature_unavailable' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _uid;
  IF NOT FOUND OR p.status <> 'active' THEN RAISE EXCEPTION 'account_blocked' USING ERRCODE = '42501'; END IF;
  IF fc.cost = 0 THEN
    RETURN jsonb_build_object('charged', 0, 'balance', (SELECT balance FROM public.wallets WHERE user_id = _uid), 'tx_id', NULL);
  END IF;
  IF public.setting_bool('require_verified_email_to_spend', true) THEN
    SELECT email_confirmed_at INTO confirmed FROM auth.users WHERE id = _uid;
    IF confirmed IS NULL THEN RAISE EXCEPTION 'email_not_verified' USING ERRCODE = 'P0001'; END IF;
  END IF;
  PERFORM public._refill_if_due(_uid);
  nb := public._wallet_apply(_uid, -fc.cost, 'spend', _feature, _ref, '{}'::jsonb);
  SELECT max(id) INTO txid FROM public.point_transactions WHERE user_id = _uid AND kind = 'spend';
  RETURN jsonb_build_object('charged', fc.cost, 'balance', nb, 'tx_id', txid);
END $$;

-- استرداد خصم فشلت الخدمة بعده (مرة واحدة لكل عملية)
CREATE OR REPLACE FUNCTION public.refund_spend(_uid uuid, _tx_id bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.point_transactions%ROWTYPE;
BEGIN
  SELECT * INTO t FROM public.point_transactions WHERE id = _tx_id AND user_id = _uid AND kind = 'spend';
  IF NOT FOUND THEN RETURN false; END IF;
  BEGIN
    PERFORM public._wallet_apply(_uid, -t.delta, 'refund', t.feature, 'tx:' || _tx_id, jsonb_build_object('original_tx', _tx_id));
  EXCEPTION WHEN unique_violation THEN RETURN false;
  END;
  RETURN true;
END $$;

-- تعديل إداري
CREATE OR REPLACE FUNCTION public.admin_adjust_points(_uid uuid, _delta int, _reason text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _delta = 0 THEN RAISE EXCEPTION 'zero_delta' USING ERRCODE = 'P0001'; END IF;
  RETURN public._wallet_apply(_uid, _delta, CASE WHEN _delta > 0 THEN 'admin_grant' ELSE 'admin_deduct' END, NULL, NULL, jsonb_build_object('reason', _reason));
END $$;

-- مكافأة إعلان (تُستدعى فقط بعد تحقق SSV من الخادم). تتحقق من الحد اليومي وتمنع التكرار.
CREATE OR REPLACE FUNCTION public.grant_ad_reward(_claim_id uuid, _uid uuid, _admob_tx text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.rewarded_ad_claims%ROWTYPE; s public.ad_settings%ROWTYPE; todays int; pts int; nb int;
BEGIN
  SELECT * INTO c FROM public.rewarded_ad_claims WHERE id = _claim_id FOR UPDATE;
  IF NOT FOUND OR c.user_id <> _uid THEN RETURN jsonb_build_object('ok', false, 'reason', 'claim_not_found'); END IF;
  IF c.status <> 'pending' THEN RETURN jsonb_build_object('ok', false, 'reason', 'claim_already_' || c.status); END IF;
  IF c.created_at < now() - interval '30 minutes' THEN
    UPDATE public.rewarded_ad_claims SET status='expired', verified_at = now(), reject_reason='expired' WHERE id = _claim_id;
    RETURN jsonb_build_object('ok', false, 'reason', 'claim_expired');
  END IF;
  SELECT * INTO s FROM public.ad_settings WHERE ad_type = 'rewarded';
  IF NOT FOUND OR NOT s.is_enabled OR s.reward_points <= 0 THEN
    UPDATE public.rewarded_ad_claims SET status='rejected', verified_at = now(), reject_reason='disabled' WHERE id = _claim_id;
    RETURN jsonb_build_object('ok', false, 'reason', 'rewarded_disabled');
  END IF;
  SELECT count(*) INTO todays FROM public.rewarded_ad_claims
   WHERE user_id = _uid AND status = 'granted' AND verified_at >= (date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc');
  IF todays >= s.daily_cap THEN
    UPDATE public.rewarded_ad_claims SET status='rejected', verified_at = now(), reject_reason='daily_cap' WHERE id = _claim_id;
    RETURN jsonb_build_object('ok', false, 'reason', 'daily_cap');
  END IF;
  pts := s.reward_points;
  BEGIN
    UPDATE public.rewarded_ad_claims SET status='granted', points = pts, verified_at = now(), admob_transaction_id = _admob_tx WHERE id = _claim_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'replay');
  END;
  nb := public._wallet_apply(_uid, pts, 'ad_reward', NULL, 'claim:' || _claim_id, jsonb_build_object('admob_tx', _admob_tx));
  RETURN jsonb_build_object('ok', true, 'points', pts, 'balance', nb);
END $$;

-- طلب مكافأة إعلان: ينشئ claim معلّقاً (يمرَّر كـ custom_data في AdMob SSV)
CREATE OR REPLACE FUNCTION public.request_ad_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); s public.ad_settings%ROWTYPE; last_at timestamptz; cid uuid; todays int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
  IF public.effective_plan(uid) <> 'free' AND (SELECT ad_free FROM public.plans WHERE id = public.effective_plan(uid)) THEN
    RAISE EXCEPTION 'ads_not_for_subscribers' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO s FROM public.ad_settings WHERE ad_type = 'rewarded';
  IF NOT FOUND OR NOT s.is_enabled OR s.reward_points <= 0 THEN RAISE EXCEPTION 'rewarded_disabled' USING ERRCODE = 'P0001'; END IF;
  SELECT count(*) INTO todays FROM public.rewarded_ad_claims
   WHERE user_id = uid AND status = 'granted' AND verified_at >= (date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc');
  IF todays >= s.daily_cap THEN RAISE EXCEPTION 'daily_cap' USING ERRCODE = 'P0001'; END IF;
  SELECT max(created_at) INTO last_at FROM public.rewarded_ad_claims WHERE user_id = uid;
  IF last_at IS NOT NULL AND now() < last_at + make_interval(secs => s.min_interval_seconds) THEN
    RAISE EXCEPTION 'too_soon' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.rewarded_ad_claims(user_id) VALUES (uid) RETURNING id INTO cid;
  RETURN jsonb_build_object('claim_id', cid, 'user_id', uid, 'reward_points', s.reward_points);
END $$;

-- كود ترويجي
CREATE OR REPLACE FUNCTION public.redeem_promo(_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); p public.promo_codes%ROWTYPE; nb int; endat timestamptz;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.promo_codes WHERE code = upper(trim(_code)) FOR UPDATE;
  IF NOT FOUND OR NOT p.is_active OR (p.expires_at IS NOT NULL AND p.expires_at < now()) OR (p.max_uses IS NOT NULL AND p.used_count >= p.max_uses) THEN
    RAISE EXCEPTION 'invalid_code' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.promo_redemptions(code, user_id) VALUES (p.code, uid);
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'already_redeemed' USING ERRCODE = 'P0001';
  END;
  UPDATE public.promo_codes SET used_count = used_count + 1 WHERE code = p.code;
  IF p.kind = 'points' THEN
    nb := public._wallet_apply(uid, p.value, 'promo', NULL, 'promo:' || p.code, jsonb_build_object('code', p.code));
    RETURN jsonb_build_object('kind', 'points', 'points', p.value, 'balance', nb);
  END IF;
  SELECT GREATEST(COALESCE(max(current_period_end), now()), now()) + make_interval(days => p.value) INTO endat
    FROM public.user_subscriptions WHERE user_id = uid AND plan_id = p.plan_id AND source = 'promo' AND status = 'active';
  INSERT INTO public.user_subscriptions(user_id, plan_id, billing_period, status, source, current_period_start, current_period_end)
  VALUES (uid, p.plan_id, 'manual', 'active', 'promo', now(), endat);
  RETURN jsonb_build_object('kind', 'subscription_days', 'plan_id', p.plan_id, 'days', p.value, 'until', endat);
END $$;

-- إشعاراتي (فردية + عامة + حسب الباقة) مع حالة القراءة
CREATE OR REPLACE FUNCTION public.my_notifications(_limit int DEFAULT 50) RETURNS TABLE(id uuid, title text, body text, created_at timestamptz, is_read boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT n.id, n.title, n.body, n.created_at, (r.user_id IS NOT NULL)
  FROM public.notifications n
  LEFT JOIN public.notification_reads r ON r.notification_id = n.id AND r.user_id = auth.uid()
  WHERE auth.uid() IS NOT NULL
    AND (n.user_id = auth.uid() OR (n.user_id IS NULL AND (n.plan_id IS NULL OR n.plan_id = public.effective_plan(auth.uid()))))
  ORDER BY n.created_at DESC LIMIT LEAST(GREATEST(_limit, 1), 200)
$$;

-- حدّ المعدّل (يرجع false عند تجاوز الحد)
CREATE OR REPLACE FUNCTION public.rate_limit_hit(_key text, _max int, _window_seconds int) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ws timestamptz := to_timestamp(floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds); h int;
BEGIN
  DELETE FROM public.rate_limits WHERE window_start < now() - interval '1 day';
  INSERT INTO public.rate_limits(key, window_start, hits) VALUES (_key, ws, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET hits = public.rate_limits.hits + 1 RETURNING hits INTO h;
  RETURN h <= _max;
END $$;

-- تطبيق حالة اشتراك Google Play بعد التحقق من الخادم
CREATE OR REPLACE FUNCTION public.apply_play_subscription(
  _uid uuid, _plan_id text, _period text, _status text, _token text, _order_id text, _product_id text,
  _start timestamptz, _end timestamptz, _auto_renew boolean, _acknowledged boolean, _amount numeric, _currency text, _event text, _raw jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE sid uuid; owner uuid;
BEGIN
  SELECT user_id INTO owner FROM public.user_subscriptions WHERE purchase_token = _token;
  IF owner IS NOT NULL AND owner <> _uid THEN RAISE EXCEPTION 'token_belongs_to_other_user' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.user_subscriptions(user_id, plan_id, billing_period, status, source, purchase_token, google_order_id, auto_renewing, current_period_start, current_period_end, acknowledged)
  VALUES (_uid, _plan_id, _period, _status, 'google_play', _token, _order_id, _auto_renew, _start, _end, _acknowledged)
  ON CONFLICT (purchase_token) DO UPDATE SET plan_id = EXCLUDED.plan_id, billing_period = EXCLUDED.billing_period, status = EXCLUDED.status,
    google_order_id = EXCLUDED.google_order_id, auto_renewing = EXCLUDED.auto_renewing, current_period_start = EXCLUDED.current_period_start,
    current_period_end = EXCLUDED.current_period_end, acknowledged = EXCLUDED.acknowledged
  RETURNING id INTO sid;
  INSERT INTO public.payment_transactions(user_id, subscription_id, provider, event, product_id, plan_id, order_id, purchase_token, amount, currency, raw)
  VALUES (_uid, sid, 'google_play', _event, _product_id, _plan_id, _order_id, _token, _amount, _currency, COALESCE(_raw, '{}'::jsonb))
  ON CONFLICT DO NOTHING;
  RETURN sid;
END $$;

-- تفعيل يدوي من الإدارة (يحافظ على سلوك الإدارة القديم setSubscription)
CREATE OR REPLACE FUNCTION public.admin_set_subscription(_uid uuid, _plan_id text, _months int) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE base timestamptz; endat timestamptz;
BEGIN
  IF _months = 0 THEN
    UPDATE public.user_subscriptions SET status = 'revoked', current_period_end = now()
     WHERE user_id = _uid AND source IN ('manual','migrated','promo') AND status IN ('active','canceled','grace');
    RETURN NULL;
  END IF;
  SELECT COALESCE(max(current_period_end), now()) INTO base FROM public.user_subscriptions
   WHERE user_id = _uid AND plan_id = _plan_id AND source = 'manual' AND status = 'active' AND current_period_end > now();
  endat := base + make_interval(months => _months);
  INSERT INTO public.user_subscriptions(user_id, plan_id, billing_period, status, source, current_period_start, current_period_end)
  VALUES (_uid, _plan_id, 'manual', 'active', 'manual', now(), endat);
  INSERT INTO public.payment_transactions(user_id, provider, event, plan_id, status, raw)
  VALUES (_uid, 'manual', 'manual', _plan_id, 'succeeded', jsonb_build_object('months', _months));
  RETURN endat;
END $$;

-- =====================================================================
-- إنشاء المستخدم: ملف شخصي + محفظة بـ 200 نقطة (قابلة للتعديل) + منع نطاقات البريد المؤقتة
-- =====================================================================
CREATE OR REPLACE FUNCTION public._bootstrap_user(_uid uuid, _email text, _avatar text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE dom text; bonus int; blocked jsonb; n int;
BEGIN
  dom := lower(split_part(COALESCE(_email, ''), '@', 2));
  SELECT value INTO blocked FROM public.app_settings WHERE key = 'blocked_email_domains';
  IF dom <> '' AND blocked IS NOT NULL AND blocked ? dom THEN
    RAISE EXCEPTION 'البريد المؤقت غير مسموح به' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.profiles(id, email, avatar_url) VALUES (_uid, _email, _avatar) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles(user_id, role) VALUES (_uid, 'user') ON CONFLICT DO NOTHING;
  INSERT INTO public.wallets(user_id, balance, last_refill_at, lifetime_earned) VALUES (_uid, 0, now(), 0) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 1 THEN
    bonus := public.setting_int('signup_bonus_points', 200);
    IF bonus > 0 THEN PERFORM public._wallet_apply(_uid, bonus, 'signup', NULL, 'signup', '{}'::jsonb); END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public._bootstrap_user(NEW.id, NEW.email, NEW.raw_user_meta_data ->> 'avatar_url');
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- مستخدمون موجودون مسبقاً: ملف + محفظة (200 نقطة) + دور user
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, email, raw_user_meta_data ->> 'avatar_url' AS av FROM auth.users LOOP
    BEGIN PERFORM public._bootstrap_user(r.id, r.email, r.av);
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'skip user % : %', r.id, SQLERRM; END;
  END LOOP;
END $$;

-- =====================================================================
-- الصلاحيات على الدوال: الحساسة للخادم (service_role) فقط
-- =====================================================================
REVOKE ALL ON FUNCTION public._wallet_apply(uuid,int,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._refill_if_due(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.spend_points_for(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refund_spend(uuid,bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_adjust_points(uuid,int,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_ad_reward(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_play_subscription(uuid,text,text,text,text,text,text,timestamptz,timestamptz,boolean,boolean,numeric,text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_subscription(uuid,text,int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rate_limit_hit(text,int,int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._bootstrap_user(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._bootstrap_user(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public._wallet_apply(uuid,int,text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public._refill_if_due(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.spend_points_for(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.refund_spend(uuid,bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_adjust_points(uuid,int,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.grant_ad_reward(uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_play_subscription(uuid,text,text,text,text,text,text,timestamptz,timestamptz,boolean,boolean,numeric,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_subscription(uuid,text,int) TO service_role;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text,int,int) TO service_role;
-- للمستخدم المسجّل فقط
REVOKE ALL ON FUNCTION public.get_my_wallet() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_ad_claim() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.redeem_promo(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_notifications(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_wallet() TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_ad_claim() TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_promo(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_notifications(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.effective_plan(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.setting_int(text,int), public.setting_bool(text,boolean) TO service_role;

-- consume_quota القديمة: تُبقى كما هي للتوافق لكنها لم تعد مستخدمة (النقاط هي البديل)
-- bucket التخزين للصور الشخصية
INSERT INTO storage.buckets(id, name, public) VALUES ('avatars', 'avatars', true) ON CONFLICT (id) DO NOTHING;


-- ربط خصم النقاط بمهمة فيديو غير متزامنة (لاسترداد النقاط إذا فشل التوليد لاحقاً). للخادم فقط.
CREATE TABLE public.job_charges (
  job_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tx_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.job_charges ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.job_charges TO service_role;

-- إحصائيات لوحة الإدارة
CREATE OR REPLACE FUNCTION public.admin_stats() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'users_total', (SELECT count(*) FROM public.profiles),
    'users_active_24h', (SELECT count(*) FROM public.profiles WHERE last_seen_at > now() - interval '24 hours'),
    'users_active_7d', (SELECT count(*) FROM public.profiles WHERE last_seen_at > now() - interval '7 days'),
    'users_new_7d', (SELECT count(*) FROM public.profiles WHERE created_at > now() - interval '7 days'),
    'users_banned', (SELECT count(*) FROM public.profiles WHERE status <> 'active'),
    'subscribers_by_plan', COALESCE((SELECT jsonb_object_agg(plan_id, c) FROM (
        SELECT public.effective_plan(user_id) AS plan_id, count(*) AS c FROM (SELECT DISTINCT user_id FROM public.user_subscriptions WHERE status IN ('active','canceled','grace') AND (current_period_end IS NULL OR current_period_end > now())) q GROUP BY 1) z), '{}'::jsonb),
    'revenue_30d', COALESCE((SELECT jsonb_object_agg(currency, total) FROM (
        SELECT COALESCE(currency,'?') AS currency, sum(amount) AS total FROM public.payment_transactions
        WHERE status = 'succeeded' AND provider = 'google_play' AND event IN ('purchase','renewal') AND created_at > now() - interval '30 days' GROUP BY 1) r), '{}'::jsonb),
    'points_spent_7d', COALESCE((SELECT jsonb_object_agg(feature, total) FROM (
        SELECT COALESCE(feature,'other') AS feature, sum(-delta) AS total FROM public.point_transactions WHERE kind = 'spend' AND created_at > now() - interval '7 days' GROUP BY 1) p), '{}'::jsonb),
    'points_granted_7d', COALESCE((SELECT jsonb_object_agg(kind, total) FROM (
        SELECT kind, sum(delta) AS total FROM public.point_transactions WHERE delta > 0 AND created_at > now() - interval '7 days' GROUP BY 1) g), '{}'::jsonb),
    'ad_rewards_7d', (SELECT count(*) FROM public.rewarded_ad_claims WHERE status = 'granted' AND verified_at > now() - interval '7 days'),
    'errors_24h', (SELECT count(*) FROM public.error_logs WHERE created_at > now() - interval '24 hours'),
    'open_tickets', (SELECT count(*) FROM public.support_tickets WHERE status = 'open')
  )
$$;

-- اكتشاف عمليات مشبوهة (قواعد بسيطة وشفافة؛ للمراجعة اليدوية لا للحظر التلقائي)
CREATE OR REPLACE FUNCTION public.admin_suspicious_activity() RETURNS TABLE(user_id uuid, email text, reason text, count bigint, last_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.user_id, p.email, x.reason, x.count, x.last_at FROM (
    SELECT c.user_id, 'rejected_ad_claims_24h'::text AS reason, count(*) AS count, max(c.created_at) AS last_at
      FROM public.rewarded_ad_claims c WHERE c.status IN ('rejected','expired') AND c.created_at > now() - interval '24 hours' GROUP BY c.user_id HAVING count(*) >= 5
    UNION ALL
    SELECT t.user_id, 'many_spends_1h', count(*), max(t.created_at)
      FROM public.point_transactions t WHERE t.kind = 'spend' AND t.created_at > now() - interval '1 hour' GROUP BY t.user_id HAVING count(*) >= 60
    UNION ALL
    SELECT t.user_id, 'large_admin_adjustment_7d', count(*), max(t.created_at)
      FROM public.point_transactions t WHERE t.kind IN ('admin_grant','admin_deduct') AND abs(t.delta) >= 10000 AND t.created_at > now() - interval '7 days' GROUP BY t.user_id
    UNION ALL
    SELECT t.user_id, 'many_refunds_24h', count(*), max(t.created_at)
      FROM public.point_transactions t WHERE t.kind = 'refund' AND t.created_at > now() - interval '24 hours' GROUP BY t.user_id HAVING count(*) >= 10
    UNION ALL
    SELECT w.user_id, 'balance_far_above_allowance', 1, w.updated_at
      FROM public.wallets w JOIN public.plans pl ON pl.id = public.effective_plan(w.user_id) WHERE w.balance > GREATEST(pl.daily_points, 100) * 20
  ) x LEFT JOIN public.profiles p ON p.id = x.user_id
  ORDER BY x.last_at DESC
$$;
REVOKE ALL ON FUNCTION public.admin_stats() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_suspicious_activity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_stats() TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_suspicious_activity() TO service_role;

-- سياسات الصور الشخصية: كل مستخدم يكتب فقط داخل مجلده avatars/<user_id>/...
CREATE POLICY "avatar insert own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "avatar update own" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "avatar delete own" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
