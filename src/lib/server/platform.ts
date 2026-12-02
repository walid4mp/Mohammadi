// منطق الخادم المشترك: التحقق من اشتراكات Google Play، صلاحيات الإدارة، سجل التدقيق والأخطاء.
// يُستورد ديناميكياً داخل handlers فقط (لا يدخل حزمة المتصفح).
import {
  acknowledgeSubscription, fetchSubscriptionV2, getAccessToken, grantsAccess, mapSubscription,
  parseServiceAccount, PlayError, type PlanRow,
} from "./play-billing";
import { hasPermission, parseAdminEmails, type Permission } from "./rbac";

import { adminDb, type LooseDb } from "./db";

type AdminClient = LooseDb;

export const getAdminClient = adminDb;

/* ---------------- Google Play ---------------- */
export type PlayResult = { planId: string; status: string; end: string | null; autoRenew: boolean; period: string };

function playEnv() {
  const pkg = process.env["GOOGLE_PLAY_PACKAGE_NAME"];
  const sa = parseServiceAccount(process.env["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]);
  if (!pkg || !sa) throw new PlayError("not_configured");
  return { pkg, sa };
}

async function loadPlans(admin: AdminClient): Promise<PlanRow[]> {
  const { data } = await admin.from("plans").select("id, tier, google_product_id, google_base_plan_monthly, google_base_plan_yearly");
  return (data ?? []) as PlanRow[];
}

/**
 * يتحقق من purchaseToken لدى Google ثم يكتب الحالة في قاعدة البيانات.
 * expectedUserId: المستخدم الذي ادّعى الشراء (null عند المزامنة من إشعار RTDN: يُستخرج المالك من القاعدة).
 */
export async function verifyAndApplyPlayPurchase(admin: AdminClient, userId: string, purchaseToken: string): Promise<PlayResult> {
  const { pkg, sa } = playEnv();
  const access = await getAccessToken(sa);
  const resp = await fetchSubscriptionV2(pkg, purchaseToken, access);
  const m = mapSubscription(resp, await loadPlans(admin));
  if (m.obfuscatedAccountId && m.obfuscatedAccountId !== userId) throw new PlayError("wrong_account");
  const access_ok = grantsAccess(m);
  if (access_ok && !m.acknowledged) await acknowledgeSubscription(pkg, m.productId, purchaseToken, access); // Google تلغي الشراء تلقائياً بعد 3 أيام إن لم يُؤكَّد
  const isRenewal = !!m.orderId && /\.\.\d+$/.test(m.orderId);
  const event = m.status === "expired" ? "expire" : m.status === "canceled" ? "cancel" : isRenewal ? "renewal" : "purchase";
  const money = event === "purchase" || event === "renewal";
  const { error } = await admin.rpc("apply_play_subscription", {
    _uid: userId, _plan_id: m.planId, _period: m.period, _status: m.status, _token: purchaseToken,
    _order_id: m.orderId, _product_id: m.productId, _start: m.start, _end: m.end, _auto_renew: m.autoRenew,
    _acknowledged: m.acknowledged || access_ok, _amount: money ? m.amount : null, _currency: m.currency, _event: event,
    _raw: { state: resp.subscriptionState, region: resp.regionCode },
  });
  if (error) throw new Error(error.message);
  // ترقية/تخفيض: الرمز القديم المرتبط يُزامَن أيضاً ليُغلق (best-effort)
  if (m.linkedPurchaseToken) {
    try { await syncKnownToken(admin, m.linkedPurchaseToken); } catch (e) { console.error("linked token sync failed", e); }
  }
  return { planId: m.planId, status: m.status, end: m.end, autoRenew: m.autoRenew, period: m.period };
}

/** مزامنة رمز معروف في قاعدة البيانات (من إشعارات RTDN أو إعادة المحاولة). */
export async function syncKnownToken(admin: AdminClient, purchaseToken: string): Promise<boolean> {
  const { data } = await admin.from("user_subscriptions").select("user_id").eq("purchase_token", purchaseToken).maybeSingle();
  if (!data) return false; // رمز غير معروف: يُسجَّل عند أول تحقق من التطبيق
  await verifyAndApplyPlayPurchase(admin, data.user_id, purchaseToken);
  return true;
}

/* ---------------- الإدارة ---------------- */
export type AdminCtx = {
  admin: AdminClient;
  userId: string;
  email: string | null;
  roles: string[];
};

export async function getRoles(admin: AdminClient, userId: string): Promise<{ roles: string[]; email: string | null }> {
  const [{ data: rows }, { data: u }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", userId),
    admin.auth.admin.getUserById(userId),
  ]);
  const email = u?.user?.email?.toLowerCase() ?? null;
  const roles = (rows ?? []).map((r: { role: string }) => r.role);
  // حساب Admin الرئيسي: عنوان بريد مؤكَّد مدرج في ADMIN_EMAILS يُرقّى تلقائياً (لا مفاتيح سرية داخل التطبيق)
  if (!roles.includes("admin") && email && u?.user?.email_confirmed_at && parseAdminEmails(process.env["ADMIN_EMAILS"]).includes(email)) {
    await admin.from("user_roles").upsert({ user_id: userId, role: "admin" }, { onConflict: "user_id,role" });
    roles.push("admin");
  }
  return { roles, email };
}

export async function requireAdmin(context: { userId: string }, perm: Permission): Promise<AdminCtx> {
  const admin = await getAdminClient();
  const { roles, email } = await getRoles(admin, context.userId);
  if (!hasPermission(roles, perm)) throw new Error("forbidden");
  const { data: p } = await admin.from("profiles").select("status").eq("id", context.userId).maybeSingle();
  if (p && p.status !== "active") throw new Error("forbidden");
  return { admin, userId: context.userId, email, roles };
}

export async function audit(a: AdminCtx, action: string, targetType: string | null, targetId: string | null, details: Record<string, unknown> = {}) {
  const { error } = await a.admin.from("admin_activity_logs").insert({
    actor_id: a.userId, actor_email: a.email, action, target_type: targetType, target_id: targetId, details,
  });
  if (error) console.error("audit log failed", error.message);
}

/* ---------------- سجل الأخطاء ---------------- */
export async function logError(source: string, err: unknown, context: Record<string, unknown> = {}, userId?: string | null) {
  try {
    const admin = await getAdminClient();
    const e = err instanceof Error ? err : new Error(String(err));
    await admin.from("error_logs").insert({
      source, message: e.message.slice(0, 1000), stack: e.stack?.slice(0, 4000) ?? null, context, user_id: userId ?? null,
    });
  } catch (inner) {
    console.error("logError failed", inner);
  }
}
