import { queryOptions } from "@tanstack/react-query";
import { sb } from "./db-client";
import { supabase } from "@/integrations/supabase/client";

export type Wallet = {
  balance: number; plan_id: string; plan_name: string; daily_points: number; ad_free: boolean; max_video_seconds: number;
  priority: number; last_refill_at: string; next_refill_at: string; server_now: string;
};
export type Plan = {
  id: string; name: string; tier: number; daily_points: number; price_monthly: number | null; price_yearly: number | null; currency: string;
  ad_free: boolean; priority: number; max_video_seconds: number; features: string[]; google_product_id: string | null;
  google_base_plan_monthly: string | null; google_base_plan_yearly: string | null; is_active: boolean;
};
export type Subscription = {
  id: string; plan_id: string; billing_period: string; status: string; source: string; auto_renewing: boolean;
  current_period_end: string | null; purchase_token?: string | null; created_at: string;
};
export type PointTx = { id: number; delta: number; balance_after: number; kind: string; feature: string | null; created_at: string };
export type Payment = { id: string; event: string; plan_id: string | null; amount: number | null; currency: string | null; status: string; provider: string; order_id: string | null; created_at: string };
export type AppNotification = { id: string; title: string; body: string; created_at: string; is_read: boolean };

async function must<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

// الرصيد يُحسب على الخادم؛ استدعاء get_my_wallet يجدّد النقاط تلقائياً عند حلول الموعد (توقيت الخادم UTC).
export const walletQuery = queryOptions({ queryKey: ["wallet"], queryFn: () => must<Wallet>(sb.rpc("get_my_wallet")), refetchInterval: 60_000 });
export const plansQuery = queryOptions({
  queryKey: ["plans"], staleTime: 60_000,
  queryFn: async () => (await must<Plan[]>(sb.from("plans").select("*").order("tier"))).map((p) => ({ ...p, features: Array.isArray(p.features) ? p.features : [] })),
});
export const subscriptionsQuery = queryOptions({
  queryKey: ["subscriptions"],
  queryFn: () => must<Subscription[]>(sb.from("user_subscriptions").select("id, plan_id, billing_period, status, source, auto_renewing, current_period_end, created_at").order("created_at", { ascending: false }).limit(20)),
});
export const paymentsQuery = queryOptions({
  queryKey: ["payments"],
  queryFn: () => must<Payment[]>(sb.from("payment_transactions").select("id, event, plan_id, amount, currency, status, provider, order_id, created_at").order("created_at", { ascending: false }).limit(50)),
});
export const pointHistoryQuery = (limit = 50) => queryOptions({
  queryKey: ["point-history", limit],
  queryFn: () => must<PointTx[]>(sb.from("point_transactions").select("id, delta, balance_after, kind, feature, created_at").order("id", { ascending: false }).limit(limit)),
});
export const notificationsQuery = queryOptions({
  queryKey: ["notifications"], refetchInterval: 120_000,
  queryFn: () => must<AppNotification[]>(sb.rpc("my_notifications", { _limit: 50 })),
});
export const profileQuery = queryOptions({
  queryKey: ["profile"],
  queryFn: async () => {
    const { data: s } = await supabase.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid) return null;
    const { data } = await sb.from("profiles").select("id, email, username, avatar_url, locale, theme, status").eq("id", uid).maybeSingle();
    return { ...(data ?? {}), id: uid, email: s.session?.user.email ?? data?.email, verified: !!s.session?.user.email_confirmed_at } as {
      id: string; email: string; username: string | null; avatar_url: string | null; verified: boolean; status?: string;
    };
  },
});
export const myTicketsQuery = queryOptions({
  queryKey: ["tickets"],
  queryFn: () => must<{ id: string; subject: string; message: string; status: string; admin_reply: string | null; created_at: string }[]>(sb.from("support_tickets").select("*").order("created_at", { ascending: false }).limit(30)),
});
export const whoAmIQuery = (fn: () => Promise<{ roles: string[]; permissions: string[] }>) => queryOptions({ queryKey: ["admin-whoami"], staleTime: 300_000, queryFn: fn, retry: false });

/** الباقة الفعّالة لعرض "باقتك الحالية": أعلى اشتراك ساري (يطابق effective_plan في SQL). */
export function activeSubscription(subs: Subscription[], plans: Plan[]): Subscription | undefined {
  const tier = new Map(plans.map((p) => [p.id, p.tier]));
  return subs
    .filter((s) => ["active", "canceled", "grace"].includes(s.status) && (!s.current_period_end || new Date(s.current_period_end).getTime() > Date.now()))
    .sort((a, b) => (tier.get(b.plan_id) ?? 0) - (tier.get(a.plan_id) ?? 0))[0];
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [h, m, sec].map((n) => String(n).padStart(2, "0")).join(":");
}
