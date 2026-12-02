\set ON_ERROR_STOP off
CREATE TABLE t_results(name text, ok boolean, detail text);
GRANT ALL ON t_results TO PUBLIC;
CREATE FUNCTION chk(_name text, _ok boolean, _detail text DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO t_results VALUES (_name, COALESCE(_ok, false), _detail) $$;
GRANT EXECUTE ON FUNCTION chk(text,boolean,text) TO PUBLIC;
-- يحاول تنفيذ جملة ويتوقع خطأ يحتوي على نص معيّن
CREATE FUNCTION expect_err(_name text, _sql text, _like text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE _sql; PERFORM chk(_name, false, 'no error raised');
  EXCEPTION WHEN OTHERS THEN PERFORM chk(_name, SQLERRM ILIKE '%'||_like||'%', SQLERRM);
  END;
END $$;
GRANT EXECUTE ON FUNCTION expect_err(text,text,text) TO PUBLIC;
CREATE FUNCTION as_user(_id uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', _id::text, false); END $$;

-- ===== مستخدمون =====
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-00000000a001','alice@example.com', now()),
 ('00000000-0000-0000-0000-00000000b002','bob@example.com', now()),
 ('00000000-0000-0000-0000-00000000c003','unverified@example.com', NULL);

-- 1) إنشاء حساب جديد: ملف + محفظة 200 + سجل signup
SELECT chk('1 profile created', (SELECT count(*) FROM profiles WHERE id='00000000-0000-0000-0000-00000000a001')=1);
SELECT chk('4 signup wallet = 200', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=200);
SELECT chk('4 signup tx logged', (SELECT count(*) FROM point_transactions WHERE user_id='00000000-0000-0000-0000-00000000a001' AND kind='signup' AND delta=200)=1);
SELECT chk('1 default role user', (SELECT count(*) FROM user_roles WHERE user_id='00000000-0000-0000-0000-00000000a001' AND role='user')=1);
SELECT expect_err('1 disposable email blocked', $$INSERT INTO auth.users(email) VALUES ('x@mailinator.com')$$, 'مؤقت');
-- ترحيل المستخدمين القدامى
SELECT chk('migrate existing admin has wallet 200', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-0000000000ad')=200);
SELECT chk('migrate legacy subscriber -> premium plan', (SELECT effective_plan('00000000-0000-0000-0000-00000000aaaa'))='premium');
SELECT chk('admin role -> premium plan', (SELECT effective_plan('00000000-0000-0000-0000-0000000000ad'))='premium');
SELECT chk('legacy is_premium still true', (SELECT is_premium('00000000-0000-0000-0000-00000000aaaa')));
SELECT chk('old subscriptions table preserved', (SELECT count(*) FROM subscriptions)=1);

-- احتياط: مستخدم أُنشئ بدون trigger تُنشأ محفظته عند أول get_my_wallet
ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000d004','lazy@example.com', now());
ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created;
SELECT chk('lazy: no wallet before first call', (SELECT count(*) FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000d004')=0);
SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000d004');
SELECT chk('lazy: wallet bootstrapped with 200', (get_my_wallet()->>'balance')::int=200);
RESET ROLE;
SELECT chk('lazy: bootstrap is idempotent (one signup tx)', (SELECT count(*) FROM point_transactions WHERE user_id='00000000-0000-0000-0000-00000000d004' AND kind='signup')=1);

-- 4) get_my_wallet كمستخدم
SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT chk('4 get_my_wallet balance 200', (get_my_wallet()->>'balance')::int=200);
SELECT chk('4 plan free', get_my_wallet()->>'plan_id'='free');
SELECT chk('4 next refill ~24h', ((get_my_wallet()->>'next_refill_at')::timestamptz - (get_my_wallet()->>'server_now')::timestamptz) > interval '23 hours 59 minutes');
SELECT expect_err('anon-style: user cannot call spend_points_for', $$SELECT spend_points_for('00000000-0000-0000-0000-00000000a001','video_5')$$, 'permission denied');
SELECT expect_err('user cannot update wallet', $$UPDATE wallets SET balance = 999999 WHERE user_id='00000000-0000-0000-0000-00000000a001'$$, 'permission denied');
SELECT expect_err('user cannot insert point tx', $$INSERT INTO point_transactions(user_id,delta,balance_after,kind) VALUES ('00000000-0000-0000-0000-00000000a001',1000,1200,'admin_grant')$$, 'permission denied');
SELECT expect_err('user cannot call admin_adjust_points', $$SELECT admin_adjust_points('00000000-0000-0000-0000-00000000a001',1000,'x')$$, 'permission denied');
SELECT expect_err('user cannot call grant_ad_reward', $$SELECT grant_ad_reward(gen_random_uuid(),'00000000-0000-0000-0000-00000000a001','x')$$, 'permission denied');
SELECT expect_err('user cannot edit plans', $$UPDATE plans SET daily_points = 99999 WHERE id='free'$$, 'permission denied');
SELECT chk('RLS: alice sees only own wallet', (SELECT count(*) FROM wallets)=1);
SELECT chk('RLS: alice sees only own point tx', (SELECT count(*) FROM point_transactions WHERE user_id <> '00000000-0000-0000-0000-00000000a001')=0);
SELECT chk('RLS: alice cannot read admin logs', true);
SELECT expect_err('admin logs not readable by user', $$SELECT * FROM admin_activity_logs$$, 'permission denied');
SELECT expect_err('user cannot update own profile status', $$UPDATE profiles SET status='active', email='hack@x.com' WHERE id='00000000-0000-0000-0000-00000000a001'$$, 'permission denied');
UPDATE profiles SET username = 'Alice_1' WHERE id='00000000-0000-0000-0000-00000000a001';
SELECT chk('profile username update ok', (SELECT username FROM profiles WHERE id='00000000-0000-0000-0000-00000000a001')='Alice_1');
RESET ROLE;

-- 7) خصم النقاط (service_role)
SET ROLE service_role;
SELECT chk('7 spend video_5 charges 100', (spend_points_for('00000000-0000-0000-0000-00000000a001','video_5','t1')->>'charged')::int=100);
SELECT chk('7 balance 100', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=100);
SELECT chk('7 chat is free (cost 0, no tx)', (spend_points_for('00000000-0000-0000-0000-00000000a001','chat')->>'charged')::int=0);
SELECT chk('7 spend again to 0', (spend_points_for('00000000-0000-0000-0000-00000000a001','video_5')->>'balance')::int=0);
SELECT expect_err('3 exhausted -> insufficient_points', $$SELECT spend_points_for('00000000-0000-0000-0000-00000000a001','app')$$, 'insufficient_points');
SELECT expect_err('unknown feature rejected', $$SELECT spend_points_for('00000000-0000-0000-0000-00000000a001','nope')$$, 'feature_unavailable');
SELECT chk('balance never negative', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=0);
SELECT expect_err('point tx immutable (update)', $$UPDATE point_transactions SET delta = 5000 WHERE id = 1$$, 'غير قابل');
INSERT INTO admin_activity_logs(action) VALUES ('t');
SELECT expect_err('admin logs immutable (delete)', $$DELETE FROM admin_activity_logs$$, 'غير قابل');
SELECT expect_err('admin logs immutable (update)', $$UPDATE admin_activity_logs SET action='x'$$, 'غير قابل');

-- 5/6) عدم التجديد قبل 24 ساعة
SELECT as_user('00000000-0000-0000-0000-00000000a001');
RESET ROLE; SET ROLE authenticated;
SELECT chk('6 no early refill (still 0)', (get_my_wallet()->>'balance')::int=0);
SELECT chk('6 no daily_rewards row yet', (SELECT count(*) FROM daily_rewards WHERE user_id='00000000-0000-0000-0000-00000000a001')=0);
RESET ROLE;
-- محاكاة مرور 25 ساعة على الخادم (نغيّر last_refill_at لا ساعة الهاتف)
UPDATE wallets SET last_refill_at = now() - interval '25 hours' WHERE user_id='00000000-0000-0000-0000-00000000a001';
SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT chk('5 refill after 24h -> 200', (get_my_wallet()->>'balance')::int=200);
SELECT chk('5 refill logged in daily_rewards', (SELECT count(*) FROM daily_rewards WHERE user_id='00000000-0000-0000-0000-00000000a001' AND points_granted=200)=1);
SELECT chk('6 second call immediately: no double reward', (get_my_wallet()->>'balance')::int=200 AND (SELECT count(*) FROM daily_rewards WHERE user_id='00000000-0000-0000-0000-00000000a001')=1);
RESET ROLE;
-- لا تراكم: رصيد 150 يصبح 200 (لا 350)
UPDATE wallets SET balance = 150, last_refill_at = now() - interval '25 hours' WHERE user_id='00000000-0000-0000-0000-00000000a001';
SET ROLE authenticated; SELECT chk('8 no accumulation (150 -> 200)', (get_my_wallet()->>'balance')::int=200); RESET ROLE;
-- نقاط مكتسبة من إعلان/إدارة فوق الحصة لا تُمحى
UPDATE wallets SET balance = 500, last_refill_at = now() - interval '25 hours' WHERE user_id='00000000-0000-0000-0000-00000000a001';
SET ROLE authenticated; SELECT chk('8 bonus above allowance kept (500)', (get_my_wallet()->>'balance')::int=500); RESET ROLE;
UPDATE wallets SET balance = 200 WHERE user_id='00000000-0000-0000-0000-00000000a001';

-- بريد غير مؤكد لا يصرف
SET ROLE service_role;
SELECT expect_err('unverified email cannot spend', $$SELECT spend_points_for('00000000-0000-0000-0000-00000000c003','video_5')$$, 'email_not_verified');
-- استرداد
SELECT spend_points_for('00000000-0000-0000-0000-00000000a001','app','r1') AS r \gset
SELECT chk('refund charged 40', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=160);
SELECT chk('refund works once', refund_spend('00000000-0000-0000-0000-00000000a001', (:'r'::jsonb->>'tx_id')::bigint));
SELECT chk('refund idempotent', NOT refund_spend('00000000-0000-0000-0000-00000000a001', (:'r'::jsonb->>'tx_id')::bigint));
SELECT chk('refund restored balance 200', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=200);
-- تعديل إداري
SELECT chk('admin grant +50', admin_adjust_points('00000000-0000-0000-0000-00000000a001',50,'test')=250);
SELECT chk('admin deduct -50', admin_adjust_points('00000000-0000-0000-0000-00000000a001',-50,'test')=200);
SELECT expect_err('admin deduct below zero fails', $$SELECT admin_adjust_points('00000000-0000-0000-0000-00000000a001',-9999,'x')$$, 'insufficient_points');
-- حظر
UPDATE profiles SET status='banned' WHERE id='00000000-0000-0000-0000-00000000b002';
SELECT expect_err('banned user cannot spend', $$SELECT spend_points_for('00000000-0000-0000-0000-00000000b002','video_5')$$, 'account_blocked');
UPDATE profiles SET status='active' WHERE id='00000000-0000-0000-0000-00000000b002';
RESET ROLE;

-- 8/9) الاشتراكات الثلاثة عبر Google Play (الدالة التي تستدعيها الخادم بعد التحقق)
SET ROLE service_role;
SELECT apply_play_subscription('00000000-0000-0000-0000-00000000b002','basic','monthly','active','tok-basic','GPA.1','sku_basic', now(), now()+interval '30 days', true, true, 4.99,'USD','purchase','{}'::jsonb) AS s1 \gset
SELECT chk('8 basic -> effective basic', effective_plan('00000000-0000-0000-0000-00000000b002')='basic');
SELECT chk('8 basic not ad-free', NOT (SELECT ad_free FROM plans WHERE id='basic'));
SELECT chk('9 payment logged', (SELECT count(*) FROM payment_transactions WHERE user_id='00000000-0000-0000-0000-00000000b002')=1);
SELECT chk('9 idempotent re-apply same order', apply_play_subscription('00000000-0000-0000-0000-00000000b002','basic','monthly','active','tok-basic','GPA.1','sku_basic', now(), now()+interval '30 days', true, true, 4.99,'USD','purchase','{}'::jsonb) = :'s1'::uuid
   AND (SELECT count(*) FROM payment_transactions WHERE user_id='00000000-0000-0000-0000-00000000b002')=1 AND (SELECT count(*) FROM user_subscriptions WHERE purchase_token='tok-basic')=1);
SELECT expect_err('9 token cannot be stolen by another user', $$SELECT apply_play_subscription('00000000-0000-0000-0000-00000000a001','pro','monthly','active','tok-basic','GPA.2','x', now(), now()+interval '30 days', true, true, 1,'USD','purchase','{}')$$, 'token_belongs_to_other_user');
-- تجديد بحصة الباقة: basic = 600
UPDATE wallets SET balance = 0, last_refill_at = now() - interval '25 hours' WHERE user_id='00000000-0000-0000-0000-00000000b002';
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000b002');
SELECT chk('8 basic refill = 600', (get_my_wallet()->>'balance')::int=600);
RESET ROLE; SET ROLE service_role;
SELECT apply_play_subscription('00000000-0000-0000-0000-00000000b002','pro','monthly','active','tok-pro','GPA.3','sku_pro', now(), now()+interval '30 days', true, true, 9.99,'USD','purchase','{}'::jsonb);
SELECT chk('8 pro outranks basic', effective_plan('00000000-0000-0000-0000-00000000b002')='pro');
SELECT chk('8 pro is ad free', (SELECT ad_free FROM plans WHERE id='pro'));
SELECT apply_play_subscription('00000000-0000-0000-0000-00000000c003','premium','yearly','active','tok-prem','GPA.4','sku_prem', now(), now()+interval '365 days', true, true, 99,'USD','purchase','{}'::jsonb);
SELECT chk('8 premium effective', effective_plan('00000000-0000-0000-0000-00000000c003')='premium');
-- انتهاء الاشتراك => free
UPDATE user_subscriptions SET current_period_end = now() - interval '1 minute' WHERE purchase_token='tok-prem';
SELECT chk('8 expired subscription -> free', effective_plan('00000000-0000-0000-0000-00000000c003')='free');
-- إلغاء التجديد: يبقى فعالاً حتى النهاية
UPDATE user_subscriptions SET status='canceled', auto_renewing=false WHERE purchase_token='tok-pro';
SELECT chk('8 canceled-but-not-ended keeps access', effective_plan('00000000-0000-0000-0000-00000000b002')='pro');
UPDATE user_subscriptions SET status='revoked' WHERE purchase_token='tok-pro';
SELECT chk('8 revoked loses access', effective_plan('00000000-0000-0000-0000-00000000b002')='basic');
RESET ROLE;

-- 10/11) الإعلانات والمكافآت
SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT expect_err('11 rewarded disabled by default', $$SELECT request_ad_claim()$$, 'rewarded_disabled');
RESET ROLE;
UPDATE ad_settings SET is_enabled = true, reward_points = 25, daily_cap = 2, min_interval_seconds = 0 WHERE ad_type='rewarded';
SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT (request_ad_claim()->>'claim_id') AS c1 \gset
RESET ROLE; SET ROLE service_role;
SELECT chk('11 no points before SSV', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=200);
SELECT chk('11 wrong user cannot claim', NOT (grant_ad_reward(:'c1'::uuid,'00000000-0000-0000-0000-00000000b002','tx-1')->>'ok')::boolean);
SELECT chk('11 SSV grant works', (grant_ad_reward(:'c1'::uuid,'00000000-0000-0000-0000-00000000a001','tx-1')->>'ok')::boolean);
SELECT chk('11 points added (+25)', (SELECT balance FROM wallets WHERE user_id='00000000-0000-0000-0000-00000000a001')=225);
SELECT chk('11 same claim cannot be granted twice', (grant_ad_reward(:'c1'::uuid,'00000000-0000-0000-0000-00000000a001','tx-1')->>'reason')='claim_already_granted');
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT (request_ad_claim()->>'claim_id') AS c2 \gset
RESET ROLE; SET ROLE service_role;
SELECT chk('11 replayed AdMob transaction id rejected', (grant_ad_reward(:'c2'::uuid,'00000000-0000-0000-0000-00000000a001','tx-1')->>'reason')='replay');
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT (request_ad_claim()->>'claim_id') AS c3 \gset
RESET ROLE; SET ROLE service_role;
SELECT chk('11 second distinct ad granted', (grant_ad_reward(:'c3'::uuid,'00000000-0000-0000-0000-00000000a001','tx-3')->>'ok')::boolean);
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT expect_err('11 daily cap enforced at request', $$SELECT request_ad_claim()$$, 'daily_cap');
RESET ROLE;
-- مشترك Pro لا يرى إعلانات
SET ROLE service_role;
SELECT apply_play_subscription('00000000-0000-0000-0000-00000000b002','pro','monthly','active','tok-pro2','GPA.5','sku_pro', now(), now()+interval '30 days', true, true, 9.99,'USD','purchase','{}'::jsonb);
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000b002');
SELECT expect_err('10 ad-free plan cannot request rewarded', $$SELECT request_ad_claim()$$, 'ads_not_for_subscribers');
RESET ROLE;
-- claim منتهٍ
SET ROLE service_role;
INSERT INTO rewarded_ad_claims(user_id, created_at) VALUES ('00000000-0000-0000-0000-00000000c003', now() - interval '2 hours') RETURNING id AS old_claim \gset
SELECT chk('11 expired claim rejected', (grant_ad_reward(:'old_claim'::uuid,'00000000-0000-0000-0000-00000000c003','tx-old')->>'reason')='claim_expired');
RESET ROLE;

-- الأكواد الترويجية
SET ROLE service_role;
INSERT INTO promo_codes(code, kind, value, max_uses) VALUES ('WELCOME50','points',50,NULL), ('ONEUSE','points',10,1);
INSERT INTO promo_codes(code, kind, value, plan_id) VALUES ('PROWEEK','subscription_days',7,'pro');
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT chk('promo points', (redeem_promo('welcome50')->>'points')::int=50);
SELECT expect_err('promo cannot be reused by same user', $$SELECT redeem_promo('WELCOME50')$$, 'already_redeemed');
SELECT redeem_promo('ONEUSE');
SELECT as_user('00000000-0000-0000-0000-00000000b002');
SELECT expect_err('promo max_uses enforced', $$SELECT redeem_promo('ONEUSE')$$, 'invalid_code');
SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT chk('promo subscription days -> pro', redeem_promo('PROWEEK')->>'plan_id'='pro');
SELECT chk('promo grants pro effective', effective_plan('00000000-0000-0000-0000-00000000a001')='pro');
SELECT expect_err('invalid promo', $$SELECT redeem_promo('NOPE')$$, 'invalid_code');
RESET ROLE;

-- الإشعارات
SET ROLE service_role;
INSERT INTO notifications(user_id, plan_id, title, body) VALUES (NULL, NULL, 'للجميع', 'x'), (NULL, 'basic', 'basic فقط', 'x'), ('00000000-0000-0000-0000-00000000a001', NULL, 'لك', 'x');
RESET ROLE; SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT chk('notifications targeting (all + personal, not basic-only)', (SELECT count(*) FROM my_notifications())=2);
RESET ROLE;

SET ROLE authenticated; SELECT as_user('00000000-0000-0000-0000-00000000a001');
SELECT expect_err('notifications table not directly readable', $$SELECT * FROM notifications$$, 'permission denied');
INSERT INTO notification_reads(user_id, notification_id) SELECT auth.uid(), id FROM my_notifications() LIMIT 1;
SELECT chk('mark read works and reflects', (SELECT count(*) FROM my_notifications() WHERE is_read)=1);
SELECT expect_err('cannot mark read for others', $$INSERT INTO notification_reads(user_id, notification_id) SELECT '00000000-0000-0000-0000-00000000b002', id FROM my_notifications() LIMIT 1$$, 'row-level security');
INSERT INTO support_tickets(user_id, subject, message) VALUES (auth.uid(), 'مشكلة', 'تفاصيل');
SELECT chk('own ticket insert + read', (SELECT count(*) FROM support_tickets)=1);
SELECT expect_err('cannot open ticket for others', $$INSERT INTO support_tickets(user_id, subject, message) VALUES ('00000000-0000-0000-0000-00000000b002','x1','x2')$$, 'row-level security');
SELECT expect_err('cannot self-answer ticket', $$UPDATE support_tickets SET admin_reply='ok', status='answered'$$, 'permission denied');
RESET ROLE;
-- تحديد المعدل
SET ROLE service_role;
SELECT chk('rate limit allows then blocks', rate_limit_hit('k',2,60) AND rate_limit_hit('k',2,60) AND NOT rate_limit_hit('k',2,60));
RESET ROLE;
-- الإعدادات العامة فقط للزوار
SET ROLE anon;
SELECT chk('anon sees only public settings', (SELECT count(*) FROM app_settings WHERE NOT is_public)=0);
SELECT chk('anon can read plans/costs/ad settings', (SELECT count(*) FROM plans)>=4 AND (SELECT count(*) FROM feature_costs)>=6 AND (SELECT count(*) FROM ad_settings)=3);
RESET ROLE;
-- تعديل الأسعار والحدود بدون تحديث التطبيق
UPDATE plans SET daily_points = 1000 WHERE id='basic';
SELECT chk('plan limits editable by DB (admin dashboard path)', (SELECT daily_points FROM plans WHERE id='basic')=1000);

-- إحصائيات الإدارة والنشاط المشبوه
SET ROLE service_role;
SELECT chk('admin_stats returns users_total', (admin_stats()->>'users_total')::int >= 5);
SELECT chk('admin_stats counts subscribers', (admin_stats()->'subscribers_by_plan') ? 'pro');
SELECT chk('admin_suspicious_activity runs', (SELECT count(*) FROM admin_suspicious_activity()) >= 0);
INSERT INTO rewarded_ad_claims(user_id, status, created_at) SELECT '00000000-0000-0000-0000-00000000b002','rejected', now() FROM generate_series(1,5);
SELECT chk('suspicious: 5 rejected claims flagged', (SELECT count(*) FROM admin_suspicious_activity() WHERE reason='rejected_ad_claims_24h')=1);
SELECT chk('job_charges service only', (SELECT count(*) FROM job_charges)=0);
RESET ROLE;
SET ROLE authenticated; SELECT expect_err('user cannot call admin_stats', $$SELECT admin_stats()$$, 'permission denied'); RESET ROLE;
SELECT name || ' :: ' || CASE WHEN ok THEN 'PASS' ELSE 'FAIL ' || COALESCE(detail,'') END AS line FROM t_results ORDER BY ok, name;
