import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Coins, Gift, PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Countdown } from "@/components/Countdown";
import { AdBanner } from "@/components/AdBanner";
import { pointHistoryQuery, walletQuery } from "@/lib/platform-data";
import { sb } from "@/lib/db-client";
import { useI18n, intlLocale } from "@/lib/i18n";
import { isAndroid } from "@/lib/native/platform";
import { showRewarded } from "@/lib/native/ads";

export const Route = createFileRoute("/_authenticated/chat/wallet")({ component: WalletPage });

function WalletPage() {
  const { t, err, lang } = useI18n();
  const qc = useQueryClient();
  const { data: w, refetch } = useQuery(walletQuery);
  const { data: history = [] } = useQuery(pointHistoryQuery(50));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"ad" | "promo" | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["wallet"] }); void qc.invalidateQueries({ queryKey: ["point-history"] }); };

  async function watchAd() {
    if (!w || busy) return;
    setBusy("ad");
    try {
      // 1) الخادم ينشئ مطالبة معلّقة (claim) بعد التحقق من الحدود 2) الإعلان يحمل claim_id كـ custom_data 3) Google ترسل SSV للخادم 4) الخادم يمنح النقاط
      const { data, error } = await sb.rpc("request_ad_claim");
      if (error) throw new Error(String(error.message).replace(/^.*?([a-z_]+)$/, "$1"));
      const claim = data as { claim_id: string; user_id: string; reward_points: number };
      const watched = await showRewarded(claim);
      if (!watched) { toast.error(t("wallet.adNotConfirmed")); return; }
      toast.message(t("wallet.adWaiting"));
      for (let i = 0; i < 12; i++) { // ننتظر تأكيد الخادم (SSV) حتى ~24 ثانية
        await new Promise((r) => setTimeout(r, 2000));
        const { data: c } = await sb.from("rewarded_ad_claims").select("status, points").eq("id", claim.claim_id).maybeSingle();
        if (c?.status === "granted") { toast.success(t("wallet.adGranted", { n: c.points })); refresh(); return; }
        if (c && c.status !== "pending") break;
      }
      toast.error(t("wallet.adNotConfirmed"));
    } catch (e) {
      toast.error(err(e));
    } finally {
      setBusy(null);
    }
  }

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy("promo");
    const { data, error } = await sb.rpc("redeem_promo", { _code: code });
    setBusy(null);
    if (error) return toast.error(err(new Error(String(error.message).replace(/^.*?([a-z_]+)$/, "$1"))));
    const r = data as { kind: string; points?: number; plan_id?: string; days?: number };
    toast.success(r.kind === "points" ? t("wallet.promoPoints", { n: r.points ?? 0 }) : t("wallet.promoDays", { plan: r.plan_id ?? "", n: r.days ?? 0 }));
    setCode("");
    refresh();
    void qc.invalidateQueries({ queryKey: ["subscriptions"] });
  }

  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <AdBanner placement="wallet" />
      <div className="mx-auto max-w-2xl space-y-5">
        <h1 className="text-2xl font-bold">{t("wallet.title")}</h1>
        <div className="bg-glow rounded-3xl border bg-card p-6 text-center">
          <Coins className="mx-auto h-8 w-8 text-primary" />
          <div className="mt-2 text-sm text-muted-foreground">{t("wallet.balance")}</div>
          <div className="font-display text-6xl font-bold tabular-nums" dir="ltr">{w ? w.balance : "…"}</div>
          {w && (
            <>
              <div className="mt-3 text-sm">{t("wallet.plan")}: <b>{w.plan_name}</b> · {w.daily_points} {t("common.points")}/24h</div>
              <div className="mt-2 text-sm text-muted-foreground">
                {t("wallet.refillIn")} <Countdown key={w.next_refill_at} target={w.next_refill_at} serverNow={w.server_now} onDone={() => void refetch()} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t("wallet.refillNote")}</p>
            </>
          )}
        </div>

        {w && !w.ad_free && (
          <div className="rounded-2xl border bg-card p-4">
            <Button className="w-full gap-2" onClick={watchAd} disabled={!!busy || !isAndroid()}>
              <PlayCircle className="h-4 w-4" /> {busy === "ad" ? t("wallet.adWaiting") : t("wallet.watchAd")}
            </Button>
            {!isAndroid() && <p className="mt-2 text-center text-xs text-muted-foreground">{t("wallet.adOnlyApp")}</p>}
          </div>
        )}

        <form onSubmit={redeem} className="flex gap-2 rounded-2xl border bg-card p-4">
          <Gift className="mt-2 h-5 w-5 shrink-0 text-banana" />
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("wallet.promo")} dir="ltr" maxLength={32} />
          <Button type="submit" disabled={busy === "promo"}>{t("wallet.redeem")}</Button>
        </form>

        <section>
          <h2 className="mb-2 font-semibold">{t("wallet.history")}</h2>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("wallet.noHistory")}</p>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card">
              {history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <div>
                    <div>{t(`kind.${h.kind}`)}{h.feature ? ` · ${t(`feature.${h.feature}`)}` : ""}</div>
                    <div className="text-xs text-muted-foreground">{fmt.format(new Date(h.created_at))}</div>
                  </div>
                  <div className="text-end" dir="ltr">
                    <div className={`font-display font-bold ${h.delta > 0 ? "text-primary" : "text-destructive"}`}>{h.delta > 0 ? "+" : ""}{h.delta}</div>
                    <div className="text-xs text-muted-foreground">= {h.balance_after}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
