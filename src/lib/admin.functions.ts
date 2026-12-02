// دوال لوحة الإدارة. كل دالة: (1) تتحقق من الجلسة، (2) تتحقق من صلاحية الدور على الخادم، (3) تسجّل العملية في admin_activity_logs.
// لا توجد أي مفاتيح سرية في التطبيق: يُستخدم service role على الخادم فقط.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { permissionsFor } from "@/lib/server/rbac";

const PAGE = 25;
const uuid = z.string().uuid();
const page = z.number().int().min(0).max(10_000).default(0);
const clean = (q: string) => q.replace(/[^\p{L}\p{N}@._\- ]/gu, "").slice(0, 64);
const parse = <T extends z.ZodTypeAny>(schema: T) => (d: unknown): z.infer<T> => schema.parse(d);
type Row = Record<string, unknown>;

async function emailsFor(admin: { from: (t: string) => any }, ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return out;
  const { data } = await admin.from("profiles").select("id, email").in("id", uniq);
  for (const r of (data ?? []) as { id: string; email: string | null }[]) out[r.id] = r.email ?? "";
  return out;
}

/* ===== هوية المستخدم الإدارية (لإظهار/إخفاء تبويبات اللوحة فقط) ===== */
export const adminWhoAmI = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDb } = await import("@/lib/server/db");
    const { getRoles } = await import("@/lib/server/platform");
    const { roles } = await getRoles(await adminDb(), context.userId);
    return { roles, permissions: permissionsFor(roles) };
  });

/* ===== الإحصائيات ===== */
export const adminStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "stats.read");
    const { data, error } = await a.admin.rpc("admin_stats");
    if (error) throw new Error(error.message);
    return data as Row;
  });

/* ===== المستخدمون ===== */
export const adminListUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ q: z.string().max(100).default(""), status: z.enum(["all", "active", "banned", "disabled"]).default("all"), page })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "users.read");
    let q = a.admin.from("profiles").select("id, email, username, status, last_seen_at, created_at", { count: "exact" });
    const term = clean(data.q);
    if (term) q = q.or(`email.ilike.%${term}%,username.ilike.%${term}%`);
    if (data.status !== "all") q = q.eq("status", data.status);
    const { data: rows, count, error } = await q.order("created_at", { ascending: false }).range(data.page * PAGE, data.page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const ids = (rows ?? []).map((r: { id: string }) => r.id);
    const [{ data: wallets }, { data: subs }, { data: plans }, { data: roles }] = await Promise.all([
      a.admin.from("wallets").select("user_id, balance").in("user_id", ids),
      a.admin.from("user_subscriptions").select("user_id, plan_id, status, current_period_end").in("user_id", ids).in("status", ["active", "canceled", "grace"]),
      a.admin.from("plans").select("id, tier"),
      a.admin.from("user_roles").select("user_id, role").in("user_id", ids),
    ]);
    const tier = new Map<string, number>((plans ?? []).map((p: { id: string; tier: number }) => [p.id, p.tier]));
    const now = Date.now();
    const users = (rows ?? []).map((r: Row & { id: string }) => {
      const rs = (roles ?? []).filter((x: { user_id: string }) => x.user_id === r.id).map((x: { role: string }) => x.role);
      const best = (subs ?? [])
        .filter((s: { user_id: string; current_period_end: string | null }) => s.user_id === r.id && (!s.current_period_end || new Date(s.current_period_end).getTime() > now))
        .sort((x: { plan_id: string }, y: { plan_id: string }) => (tier.get(y.plan_id) ?? 0) - (tier.get(x.plan_id) ?? 0))[0];
      const w = (wallets ?? []).find((x: { user_id: string }) => x.user_id === r.id);
      return { ...r, balance: w?.balance ?? 0, plan_id: rs.includes("admin") ? "premium" : (best?.plan_id ?? "free"), plan_end: best?.current_period_end ?? null, roles: rs };
    });
    return { users, total: count ?? 0, pageSize: PAGE };
  });

export const adminUserDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ userId: uuid })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "users.read");
    const [profile, wallet, subs, tx, roles, claims, tickets] = await Promise.all([
      a.admin.from("profiles").select("*").eq("id", data.userId).maybeSingle(),
      a.admin.from("wallets").select("*").eq("user_id", data.userId).maybeSingle(),
      a.admin.from("user_subscriptions").select("*").eq("user_id", data.userId).order("created_at", { ascending: false }).limit(20),
      a.admin.from("point_transactions").select("*").eq("user_id", data.userId).order("id", { ascending: false }).limit(30),
      a.admin.from("user_roles").select("role").eq("user_id", data.userId),
      a.admin.from("rewarded_ad_claims").select("*").eq("user_id", data.userId).order("created_at", { ascending: false }).limit(10),
      a.admin.from("support_tickets").select("id, subject, status, created_at").eq("user_id", data.userId).order("created_at", { ascending: false }).limit(10),
    ]);
    return {
      profile: profile.data, wallet: wallet.data, subscriptions: subs.data ?? [], transactions: tx.data ?? [],
      roles: (roles.data ?? []).map((r: { role: string }) => r.role), claims: claims.data ?? [], tickets: tickets.data ?? [],
    };
  });

export const adminUserAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    parse(z.object({
      userId: uuid,
      action: z.enum(["ban", "unban", "disable", "enable", "delete", "add_role", "remove_role"]),
      reason: z.string().max(300).optional(),
      role: z.enum(["admin", "moderator", "finance"]).optional(),
    })),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit, getRoles } = await import("@/lib/server/platform");
    const perm = data.action === "delete" ? "users.delete" : data.action.endsWith("_role") ? "users.roles" : "users.moderate";
    const a = await requireAdmin(context, perm);
    if (data.userId === a.userId && data.action !== "add_role") throw new Error("cannot_target_self");
    const target = await getRoles(a.admin, data.userId);
    if (target.roles.includes("admin") && !a.roles.includes("admin")) throw new Error("forbidden"); // المشرف لا يمس المدراء
    if (data.action === "delete" && target.roles.includes("admin")) throw new Error("cannot_delete_admin");
    const setStatus = async (status: "active" | "banned" | "disabled") => {
      const { error } = await a.admin.from("profiles").update({ status, status_reason: status === "active" ? null : (data.reason ?? null) }).eq("id", data.userId);
      if (error) throw new Error(error.message);
      // منع تسجيل الدخول وإلغاء الجلسات على مستوى Supabase Auth
      const { error: e2 } = await a.admin.auth.admin.updateUserById(data.userId, { ban_duration: status === "active" ? "none" : "876000h" });
      if (e2) throw new Error(e2.message);
    };
    switch (data.action) {
      case "ban": await setStatus("banned"); break;
      case "disable": await setStatus("disabled"); break;
      case "unban":
      case "enable": await setStatus("active"); break;
      case "delete": {
        const { error } = await a.admin.auth.admin.deleteUser(data.userId);
        if (error) throw new Error(error.message);
        break;
      }
      case "add_role": {
        if (!data.role) throw new Error("role_required");
        const { error } = await a.admin.from("user_roles").upsert({ user_id: data.userId, role: data.role }, { onConflict: "user_id,role" });
        if (error) throw new Error(error.message);
        break;
      }
      case "remove_role": {
        if (!data.role) throw new Error("role_required");
        if (data.role === "admin" && data.userId === a.userId) throw new Error("cannot_target_self");
        const { error } = await a.admin.from("user_roles").delete().eq("user_id", data.userId).eq("role", data.role);
        if (error) throw new Error(error.message);
        break;
      }
    }
    await audit(a, `user.${data.action}`, "user", data.userId, { reason: data.reason ?? null, role: data.role ?? null, email: target.email });
    return { ok: true };
  });

/* ===== النقاط ===== */
export const adminAdjustPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ userId: uuid, delta: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0), reason: z.string().min(3).max(200) })))
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "points.adjust");
    const { data: balance, error } = await a.admin.rpc("admin_adjust_points", { _uid: data.userId, _delta: data.delta, _reason: data.reason });
    if (error) throw new Error(error.message.includes("insufficient_points") ? "insufficient_points" : error.message);
    await audit(a, "points.adjust", "user", data.userId, { delta: data.delta, reason: data.reason, balance });
    return { balance: balance as number };
  });

export const adminPointTransactions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ userId: uuid.optional(), kind: z.string().max(30).optional(), page })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "points.read");
    let q = a.admin.from("point_transactions").select("*", { count: "exact" });
    if (data.userId) q = q.eq("user_id", data.userId);
    if (data.kind) q = q.eq("kind", data.kind);
    const { data: rows, count, error } = await q.order("id", { ascending: false }).range(data.page * PAGE, data.page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const emails = await emailsFor(a.admin, (rows ?? []).map((r: { user_id: string }) => r.user_id));
    return { rows: (rows ?? []).map((r: Row & { user_id: string }) => ({ ...r, email: emails[r.user_id] ?? "" })), total: count ?? 0, pageSize: PAGE };
  });

export const adminSuspicious = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "points.read");
    const { data, error } = await a.admin.rpc("admin_suspicious_activity");
    if (error) throw new Error(error.message);
    return (data ?? []) as Row[];
  });

/* ===== الباقات وتكلفة الميزات ===== */
export const adminListPlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "stats.read");
    const [plans, costs] = await Promise.all([a.admin.from("plans").select("*").order("tier"), a.admin.from("feature_costs").select("*").order("feature")]);
    return { plans: (plans.data ?? []) as Row[], costs: (costs.data ?? []) as Row[] };
  });

const nullableText = z.string().trim().max(120).nullable();
export const adminUpdatePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    parse(z.object({
      id: z.string().regex(/^[a-z0-9_]{2,24}$/),
      name: z.string().min(1).max(40),
      daily_points: z.number().int().min(0).max(10_000_000),
      price_monthly: z.number().min(0).max(100_000).nullable(),
      price_yearly: z.number().min(0).max(1_000_000).nullable(),
      currency: z.string().length(3).toUpperCase(),
      ad_free: z.boolean(),
      priority: z.number().int().min(0).max(10),
      max_video_seconds: z.number().int().min(5).max(60),
      features: z.array(z.string().min(1).max(80)).max(20),
      google_product_id: nullableText,
      google_base_plan_monthly: nullableText,
      google_base_plan_yearly: nullableText,
      is_active: z.boolean(),
    })),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "plans.manage");
    const { id, ...fields } = data;
    if (id === "free" && !fields.is_active) throw new Error("free_plan_must_stay_active");
    const { error } = await a.admin.from("plans").update(fields).eq("id", id);
    if (error) throw new Error(error.message);
    await audit(a, "plan.update", "plan", id, fields);
    return { ok: true };
  });

export const adminUpdateCost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ feature: z.string().regex(/^[a-z0-9_]{2,32}$/), cost: z.number().int().min(0).max(1_000_000), is_enabled: z.boolean() })))
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "plans.manage");
    const { error } = await a.admin.from("feature_costs").update({ cost: data.cost, is_enabled: data.is_enabled }).eq("feature", data.feature);
    if (error) throw new Error(error.message);
    await audit(a, "feature_cost.update", "feature", data.feature, data);
    return { ok: true };
  });

/* ===== الاشتراكات والمدفوعات ===== */
export const adminGrantSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ userId: uuid, planId: z.string().regex(/^[a-z0-9_]{2,24}$/), months: z.number().int().min(0).max(120) })))
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "subs.manage");
    if (data.planId === "free") throw new Error("bad_plan");
    const { data: end, error } = await a.admin.rpc("admin_set_subscription", { _uid: data.userId, _plan_id: data.planId, _months: data.months });
    if (error) throw new Error(error.message);
    await audit(a, data.months === 0 ? "subscription.revoke" : "subscription.grant", "user", data.userId, data);
    return { ok: true, end: (end ?? null) as string | null };
  });

export const adminSubscribers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ page })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "payments.read");
    const { data: rows, count, error } = await a.admin
      .from("user_subscriptions").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(data.page * PAGE, data.page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const emails = await emailsFor(a.admin, (rows ?? []).map((r: { user_id: string }) => r.user_id));
    return { rows: (rows ?? []).map((r: Row & { user_id: string }) => ({ ...r, email: emails[r.user_id] ?? "" })), total: count ?? 0, pageSize: PAGE };
  });

export const adminPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ page })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "payments.read");
    const { data: rows, count, error } = await a.admin
      .from("payment_transactions").select("id, user_id, provider, event, product_id, plan_id, order_id, amount, currency, status, created_at", { count: "exact" })
      .order("created_at", { ascending: false }).range(data.page * PAGE, data.page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    const emails = await emailsFor(a.admin, (rows ?? []).map((r: { user_id: string }) => r.user_id));
    return { rows: (rows ?? []).map((r: Row & { user_id: string }) => ({ ...r, email: emails[r.user_id] ?? "" })), total: count ?? 0, pageSize: PAGE };
  });

/* ===== العروض (أكواد ترويجية) ===== */
export const adminListPromos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "promos.manage");
    const { data } = await a.admin.from("promo_codes").select("*").order("created_at", { ascending: false }).limit(100);
    return (data ?? []) as Row[];
  });

export const adminSavePromo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    parse(z.object({
      code: z.string().regex(/^[A-Za-z0-9_-]{3,32}$/).transform((s) => s.toUpperCase()),
      kind: z.enum(["points", "subscription_days"]),
      value: z.number().int().min(1).max(100_000),
      plan_id: z.string().regex(/^[a-z0-9_]{2,24}$/).nullable(),
      max_uses: z.number().int().min(1).max(10_000_000).nullable(),
      expires_at: z.string().datetime().nullable(),
      is_active: z.boolean(),
    })),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "promos.manage");
    if (data.kind === "subscription_days" && !data.plan_id) throw new Error("plan_required");
    const { error } = await a.admin.from("promo_codes").upsert({ ...data, plan_id: data.kind === "points" ? null : data.plan_id }, { onConflict: "code" });
    if (error) throw new Error(error.message);
    await audit(a, "promo.save", "promo", data.code, data);
    return { ok: true };
  });

/* ===== الإعلانات ===== */
export const adminListAds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "ads.manage");
    const { data } = await a.admin.from("ad_settings").select("*").order("ad_type");
    return (data ?? []) as Row[];
  });

export const adminUpdateAd = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    parse(z.object({
      ad_type: z.enum(["banner", "interstitial", "rewarded"]),
      is_enabled: z.boolean(),
      test_mode: z.boolean(),
      // معرّف وحدة AdMob: ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN (أو فارغ = وحدات اختبار Google)
      android_unit_id: z.string().trim().regex(/^ca-app-pub-\d{16}\/\d{10}$/).nullable().or(z.literal("").transform(() => null)),
      placements: z.array(z.string().regex(/^[a-z_]{2,30}$/)).max(20),
      reward_points: z.number().int().min(0).max(100_000),
      daily_cap: z.number().int().min(0).max(1000),
      min_interval_seconds: z.number().int().min(0).max(86_400),
    })),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "ads.manage");
    if (data.is_enabled && !data.test_mode && !data.android_unit_id) throw new Error("ad_unit_required_for_production");
    if (data.ad_type === "rewarded" && data.is_enabled && (data.reward_points <= 0 || data.daily_cap <= 0)) throw new Error("rewarded_needs_points_and_cap");
    const { ad_type, ...fields } = data;
    const { error } = await a.admin.from("ad_settings").update(fields).eq("ad_type", ad_type);
    if (error) throw new Error(error.message);
    await audit(a, "ads.update", "ad", ad_type, fields);
    return { ok: true };
  });

/* ===== إعدادات التطبيق ===== */
export const adminListSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "settings.manage");
    const { data } = await a.admin.from("app_settings").select("*").order("key");
    return (data ?? []) as Row[];
  });

export const adminUpdateSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ key: z.string().regex(/^[a-z0-9_]{2,60}$/), json: z.string().max(20_000) })))
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "settings.manage");
    let value: unknown;
    try { value = JSON.parse(data.json); } catch { throw new Error("invalid_json"); }
    // أرقام/منطقية المفاتيح المعروفة تُتحقق قبل الحفظ
    const numeric = ["refill_interval_hours", "signup_bonus_points"];
    if (numeric.includes(data.key) && !(Number.isInteger(value) && (value as number) >= (data.key === "refill_interval_hours" ? 1 : 0))) throw new Error("invalid_value");
    const bools = ["maintenance_mode", "require_verified_email_to_spend", "rewarded_ad_requires_ssv"];
    if (bools.includes(data.key) && typeof value !== "boolean") throw new Error("invalid_value");
    if (data.key === "blocked_email_domains" && !(Array.isArray(value) && value.every((x) => typeof x === "string"))) throw new Error("invalid_value");
    const { error } = await a.admin.from("app_settings").update({ value, updated_by: a.userId }).eq("key", data.key);
    if (error) throw new Error(error.message);
    await audit(a, "setting.update", "setting", data.key, { value });
    return { ok: true };
  });

/* ===== الإشعارات والدعم والأخطاء والتدقيق ===== */
export const adminSendNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    parse(z.object({
      audience: z.enum(["all", "plan", "user"]),
      planId: z.string().regex(/^[a-z0-9_]{2,24}$/).optional(),
      userId: uuid.optional(),
      title: z.string().trim().min(1).max(120),
      body: z.string().trim().min(1).max(1000),
    })),
  )
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "notifications.send");
    if (data.audience === "plan" && !data.planId) throw new Error("plan_required");
    if (data.audience === "user" && !data.userId) throw new Error("user_required");
    const { error } = await a.admin.from("notifications").insert({
      user_id: data.audience === "user" ? data.userId : null,
      plan_id: data.audience === "plan" ? data.planId : null,
      title: data.title, body: data.body, created_by: a.userId,
    });
    if (error) throw new Error(error.message);
    await audit(a, "notification.send", data.audience, data.userId ?? data.planId ?? "all", { title: data.title });
    return { ok: true };
  });

export const adminListNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "notifications.send");
    const { data } = await a.admin.from("notifications").select("*").order("created_at", { ascending: false }).limit(50);
    return (data ?? []) as Row[];
  });

export const adminListTickets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ status: z.enum(["all", "open", "answered", "closed"]).default("open") })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "support.manage");
    let q = a.admin.from("support_tickets").select("*");
    if (data.status !== "all") q = q.eq("status", data.status);
    const { data: rows } = await q.order("created_at", { ascending: false }).limit(100);
    const emails = await emailsFor(a.admin, (rows ?? []).map((r: { user_id: string }) => r.user_id));
    return (rows ?? []).map((r: Row & { user_id: string }) => ({ ...r, email: emails[r.user_id] ?? "" })) as Row[];
  });

export const adminReplyTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ id: uuid, reply: z.string().trim().max(4000).optional(), status: z.enum(["answered", "closed", "open"]) })))
  .handler(async ({ data, context }) => {
    const { requireAdmin, audit } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "support.manage");
    const patch: Record<string, unknown> = { status: data.status, replied_by: a.userId };
    if (data.reply) patch["admin_reply"] = data.reply;
    const { data: t, error } = await a.admin.from("support_tickets").update(patch).eq("id", data.id).select("user_id, subject").single();
    if (error) throw new Error(error.message);
    if (data.reply) await a.admin.from("notifications").insert({ user_id: t.user_id, title: "ردّ الدعم الفني", body: `${t.subject}\n\n${data.reply}`.slice(0, 1000), created_by: a.userId });
    await audit(a, "ticket.reply", "ticket", data.id, { status: data.status });
    return { ok: true };
  });

export const adminErrors = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "errors.read");
    const { data } = await a.admin.from("error_logs").select("*").order("id", { ascending: false }).limit(100);
    return (data ?? []) as Row[];
  });

export const adminAuditLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(parse(z.object({ page })))
  .handler(async ({ data, context }) => {
    const { requireAdmin } = await import("@/lib/server/platform");
    const a = await requireAdmin(context, "audit.read");
    const { data: rows, count } = await a.admin.from("admin_activity_logs").select("*", { count: "exact" }).order("id", { ascending: false }).range(data.page * PAGE, data.page * PAGE + PAGE - 1);
    return { rows: (rows ?? []) as Row[], total: count ?? 0, pageSize: PAGE };
  });
