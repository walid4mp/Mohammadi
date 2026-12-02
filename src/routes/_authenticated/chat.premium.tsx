import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Crown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { activeSubscription, paymentsQuery, plansQuery, subscriptionsQuery, walletQuery, type Plan } from "@/lib/platform-data";
import { useI18n, intlLocale } from "@/lib/i18n";
import { isAndroid } from "@/lib/native/platform";
import { listPurchaseTokens, manageSubscriptionsUrl, purchaseSubscription } from "@/lib/native/billing";
import { restorePlayPurchases, verifyPlayPurchase } from "@/lib/platform.functions";
import { supabase } from "@/integrations/supabase/client";
import { AdBanner } from "@/components/AdBanner";

export const Route = createFileRoute("/_authenticated/chat/premium")({
  head: () => ({ meta: [{ title: "m.i.h ai — Plans" }] }),
  component: PlansPage,
});

function PlansPage() {
  const { t, err, lang } = useI18n();
  const qc = useQueryClient();
  const { data: plans = [] } = useQuery(plansQuery);
  const { data: subs = [] } = useQuery(subscriptionsQuery);
  const { data: payments = [] } = useQuery(paymentsQuery);
  const { data: wallet } = useQuery(walletQuery);
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const loc = intlLocale(lang);
  const date = (d: string) => new Intl.DateTimeFormat(loc, { dateStyle: "medium" }).format(new Date(d));
  const money = (n: number, cur: string) => new Intl.NumberFormat(loc, { style: "currency", currency: cur }).format(n);
  const active = activeSubscription(subs, plans);
  const currentId = wallet?.plan_id ?? "free";
  const paid = plans.filter((p) => p.tier > 0);

  const reload = () => { for (const k of ["subscriptions", "payments", "wallet", "plans"]) void qc.invalidateQueries({ queryKey: [k] }); };

  const productFor = (p: Plan) => ({ product: p.google_product_id, base: period === "monthly" ? p.google_base_plan_monthly : p.google_base_plan_yearly });
  const price = (p: Plan) => (period === "monthly" ? p.price_monthly : p.price_yearly);
  const canBuy = (p: Plan) => { const x = productFor(p); return isAndroid() && !!x.product && !!x.base && price(p) != null; };

  async function buy(p: Plan) {
    const x = productFor(p);
    if (!x.product || !x.base || busy) return;
    setBusy(p.id);
    try {
      const { data: s } = await supabase.auth.getSession();
      const uid = s.session?.user.id;
      if (!uid) return;
      toast.message(t("plans.purchasing"));
      const { purchaseToken } = await purchaseSubscription({ productId: x.product, basePlanId: x.base, userId: uid });
      toast.message(t("plans.verifying"));
      // لا يُفعَّل الاشتراك إلا بعد أن يتحقق الخادم من Google Play
      const r = await verifyPlayPurchase({ data: { purchaseToken } });
      toast[r.status === "pending" ? "message" : "success"](r.status === "pending" ? t("plans.purchasePending") : t("plans.purchaseOk"));
      reload();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (/cancel/i.test(msg)) return; // المستخدم أغلق نافذة الدفع
      toast.error(`${t("plans.purchaseFail")} ${err(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    setBusy("restore");
    try {
      const tokens = await listPurchaseTokens();
      if (!tokens.length) return void toast.message(t("plans.nothingToRestore"));
      const r = await restorePlayPurchases({ data: { purchaseTokens: tokens.slice(0, 10) } });
      toast[r.restored ? "success" : "message"](r.restored ? t("plans.restored", { n: r.restored }) : t("plans.nothingToRestore"));
      reload();
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(null);
    }
  }

  const featureText = (f: string) => { const k = `feat.${f}`; const v = t(k); return v === k ? f : v; };
  const activePlan = active ? plans.find((p) => p.id === active.plan_id) : undefined;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <AdBanner placement="plans" />
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="text-center">
          <Crown className="mx-auto h-8 w-8 text-banana" />
          <h1 className="mt-2 text-2xl font-bold">{t("plans.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("plans.subtitle")}</p>
        </div>

        {active && activePlan && (
          <div className="rounded-2xl border border-primary/40 bg-card p-4 text-sm">
            <div className="font-semibold">{t("plans.current")}: {activePlan.name} · {t(`status.${active.status}`)}</div>
            {active.current_period_end && (
              <div className="mt-1 text-muted-foreground">
                {active.auto_renewing ? t("plans.renewsOn", { d: date(active.current_period_end) }) : `${t("plans.autoRenewOff")} · ${t("plans.expiresOn", { d: date(active.current_period_end) })}`}
              </div>
            )}
            {active.source === "google_play" && activePlan.google_product_id && (
              <a className="mt-2 inline-block text-banana hover:underline" href={manageSubscriptionsUrl(activePlan.google_product_id)} target="_blank" rel="noreferrer">{t("plans.manage")}</a>
            )}
          </div>
        )}

        <div className="flex justify-center gap-1 rounded-full border bg-card p-1 text-sm w-fit mx-auto">
          {(["monthly", "yearly"] as const).map((p) => (
            <button key={p} type="button" onClick={() => setPeriod(p)} className={`rounded-full px-5 py-1.5 ${period === p ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
              {t(`plans.${p}`)}
            </button>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {paid.map((p) => {
            const pr = price(p);
            const isCurrent = currentId === p.id;
            const lower = (plans.find((x) => x.id === currentId)?.tier ?? 0) > p.tier;
            return (
              <div key={p.id} className={`mih-rise flex flex-col rounded-3xl border bg-card p-5 ${p.tier === 2 ? "border-primary/60 shadow-lg" : ""}`}>
                <h2 className="text-lg font-bold">{p.name}</h2>
                <div className="mt-2 min-h-[2.5rem]">
                  {pr != null ? (
                    <><span className="font-display text-3xl font-bold">{money(pr, p.currency)}</span> <span className="text-sm text-muted-foreground">{period === "monthly" ? t("plans.perMonth") : t("plans.perYear")}</span></>
                  ) : <span className="text-sm text-muted-foreground">{t("plans.priceNotSet")}</span>}
                </div>
                <div className="mt-1 text-sm"><b>{p.daily_points}</b> {t("plans.dailyPoints")}</div>
                <ul className="my-4 flex-1 space-y-1.5 text-sm">
                  {p.features.map((f) => (<li key={f} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{featureText(f)}</li>))}
                </ul>
                <Button disabled={!canBuy(p) || !!busy || isCurrent && active?.source === "google_play" && active.auto_renewing} onClick={() => buy(p)} variant={p.tier === 2 ? "default" : "secondary"}>
                  {busy === p.id ? "…" : isCurrent ? t("plans.renew") : lower ? t("plans.subscribe") : (currentId === "free" ? t("plans.subscribe") : t("plans.upgrade"))}
                </Button>
                {!canBuy(p) && <p className="mt-2 text-center text-xs text-muted-foreground">{isAndroid() ? t("plans.notAvailable") : t("plans.onlyApp")}</p>}
              </div>
            );
          })}
        </div>

        {isAndroid() && (
          <div className="text-center">
            <Button variant="outline" onClick={restore} disabled={!!busy} className="gap-2"><RotateCcw className="h-4 w-4" />{t("plans.restore")}</Button>
          </div>
        )}

        <section className="overflow-x-auto rounded-2xl border bg-card">
          <h2 className="border-b px-4 py-3 font-semibold">{t("plans.compare")}</h2>
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-start text-muted-foreground"><th className="p-3 text-start"></th>{plans.map((p) => <th key={p.id} className="p-3 text-center">{p.id === "free" ? t("plans.free") : p.name}</th>)}</tr></thead>
            <tbody className="divide-y">
              <tr><td className="p-3">{t("plans.dailyPoints")}</td>{plans.map((p) => <td key={p.id} className="p-3 text-center font-display">{p.daily_points}</td>)}</tr>
              <tr><td className="p-3">{t("plans.ads")}</td>{plans.map((p) => <td key={p.id} className="p-3 text-center">{p.ad_free ? t("plans.adsNo") : t("plans.adsYes")}</td>)}</tr>
              <tr><td className="p-3">{t("plans.speed")}</td>{plans.map((p) => <td key={p.id} className="p-3 text-center">{t(`plans.speed.${Math.min(p.priority, 3)}`)}</td>)}</tr>
              <tr><td className="p-3">{t("plans.maxVideo")}</td>{plans.map((p) => <td key={p.id} className="p-3 text-center">{p.max_video_seconds}s</td>)}</tr>
            </tbody>
          </table>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">{t("plans.payments")}</h2>
          {payments.length === 0 ? <p className="text-sm text-muted-foreground">{t("plans.noPayments")}</p> : (
            <ul className="divide-y rounded-2xl border bg-card text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div><div>{p.plan_id} · {p.event}</div><div className="text-xs text-muted-foreground" dir="ltr">{date(p.created_at)} {p.order_id ? `· ${p.order_id}` : ""}</div></div>
                  <div className="font-display" dir="ltr">{p.amount != null && p.currency ? money(Number(p.amount), p.currency) : "—"}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
