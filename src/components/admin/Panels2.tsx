// لوحات: الباقات، المشتركون، المدفوعات، العروض، الإعلانات، إعدادات التطبيق، الإشعارات، الدعم، الأخطاء، سجل الإدارة
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  adminAuditLog, adminErrors, adminListAds, adminListNotifications, adminListPlans, adminListPromos, adminListSettings, adminListTickets,
  adminPayments, adminReplyTicket, adminSavePromo, adminSendNotification, adminSubscribers, adminUpdateAd, adminUpdateCost, adminUpdatePlan, adminUpdateSetting,
} from "@/lib/admin.functions";
import { useI18n } from "@/lib/i18n";
import { Card, DataTable, Field, Pager, inputCls, useFmt } from "./ui";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const txtOrNull = (s: string) => (s.trim() === "" ? null : s.trim());

function useSave<V>(fn: (v: V) => Promise<unknown>, invalidate: string[]) {
  const { t, err } = useI18n();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { toast.success(t("common.saved")); for (const k of invalidate) void qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e) => toast.error(err(e)),
  });
}

/* ---------------- الباقات + تكلفة الميزات ---------------- */
export function PlansPanel() {
  const { data } = useQuery({ queryKey: ["a-plans"], queryFn: () => adminListPlans() });
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">كل الأسعار والحدود تُحفظ في قاعدة البيانات وتظهر في التطبيق فوراً دون تحديثه. السعر الفعلي للمستخدم يأتي من Google Play؛ ما تكتبه هنا هو المعروض في صفحة الاشتراكات ويجب أن يطابق Play Console.</p>
      {(data?.plans ?? []).map((p) => <PlanForm key={`${p["id"]}-${p["updated_at"]}`} plan={p as Obj} />)}
      <h3 className="font-semibold">Feature costs (points)</h3>
      <div className="grid gap-2 md:grid-cols-2">{(data?.costs ?? []).map((c) => <CostRow key={`${c["feature"]}-${c["updated_at"]}`} cost={c as Obj} />)}</div>
    </div>
  );
}

function PlanForm({ plan }: { plan: Obj }) {
  const { t } = useI18n();
  const [f, setF] = useState({
    name: String(plan["name"]), daily_points: String(plan["daily_points"]), price_monthly: plan["price_monthly"] == null ? "" : String(plan["price_monthly"]),
    price_yearly: plan["price_yearly"] == null ? "" : String(plan["price_yearly"]), currency: String(plan["currency"]), ad_free: !!plan["ad_free"],
    priority: String(plan["priority"]), max_video_seconds: String(plan["max_video_seconds"]), features: (plan["features"] as string[]).join(", "),
    google_product_id: String(plan["google_product_id"] ?? ""), google_base_plan_monthly: String(plan["google_base_plan_monthly"] ?? ""),
    google_base_plan_yearly: String(plan["google_base_plan_yearly"] ?? ""), is_active: !!plan["is_active"],
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = useSave(() => adminUpdatePlan({ data: {
    id: String(plan["id"]), name: f.name, daily_points: Number(f.daily_points), price_monthly: numOrNull(f.price_monthly), price_yearly: numOrNull(f.price_yearly),
    currency: f.currency.toUpperCase(), ad_free: f.ad_free, priority: Number(f.priority), max_video_seconds: Number(f.max_video_seconds),
    features: f.features.split(",").map((s) => s.trim()).filter(Boolean), google_product_id: txtOrNull(f.google_product_id),
    google_base_plan_monthly: txtOrNull(f.google_base_plan_monthly), google_base_plan_yearly: txtOrNull(f.google_base_plan_yearly), is_active: f.is_active,
  } }), ["a-plans", "plans"]);
  const free = plan["id"] === "free";
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold">{String(plan["id"])} <span className="text-xs text-muted-foreground">tier {String(plan["tier"])}</span></h3>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="name"><input className={inputCls} value={f.name} onChange={set("name")} /></Field>
        <Field label="daily points"><input className={inputCls} type="number" dir="ltr" value={f.daily_points} onChange={set("daily_points")} /></Field>
        <Field label="priority (rate multiplier)"><input className={inputCls} type="number" dir="ltr" value={f.priority} onChange={set("priority")} /></Field>
        <Field label="max video seconds"><input className={inputCls} type="number" dir="ltr" value={f.max_video_seconds} onChange={set("max_video_seconds")} /></Field>
        {!free && (<>
          <Field label="price monthly"><input className={inputCls} type="number" step="0.01" dir="ltr" value={f.price_monthly} onChange={set("price_monthly")} /></Field>
          <Field label="price yearly"><input className={inputCls} type="number" step="0.01" dir="ltr" value={f.price_yearly} onChange={set("price_yearly")} /></Field>
          <Field label="currency"><input className={inputCls} maxLength={3} dir="ltr" value={f.currency} onChange={set("currency")} /></Field>
          <Field label="Play product id"><input className={inputCls} dir="ltr" value={f.google_product_id} onChange={set("google_product_id")} /></Field>
          <Field label="Play base plan (monthly)"><input className={inputCls} dir="ltr" value={f.google_base_plan_monthly} onChange={set("google_base_plan_monthly")} /></Field>
          <Field label="Play base plan (yearly)"><input className={inputCls} dir="ltr" value={f.google_base_plan_yearly} onChange={set("google_base_plan_yearly")} /></Field>
        </>)}
        <div className="md:col-span-4"><Field label="features (keys, comma separated)"><input className={inputCls} dir="ltr" value={f.features} onChange={set("features")} /></Field></div>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.ad_free} onChange={set("ad_free")} /> ad-free</label>
        {!free && <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_active} onChange={set("is_active")} /> active (visible)</label>}
        <Button size="sm" onClick={() => save.mutate(undefined as never)} disabled={save.isPending}>{t("common.save")}</Button>
      </div>
    </Card>
  );
}

function CostRow({ cost }: { cost: Obj }) {
  const { t } = useI18n();
  const [c, setC] = useState(String(cost["cost"]));
  const [on, setOn] = useState(!!cost["is_enabled"]);
  const save = useSave(() => adminUpdateCost({ data: { feature: String(cost["feature"]), cost: Number(c), is_enabled: on } }), ["a-plans"]);
  return (
    <Card className="flex items-center gap-3">
      <div className="min-w-0 flex-1"><div className="font-medium">{String(cost["feature"])}</div><div className="text-xs text-muted-foreground">{String(cost["label"])}</div></div>
      <input className={inputCls + " !w-24"} type="number" dir="ltr" value={c} onChange={(e) => setC(e.target.value)} />
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />on</label>
      <Button size="sm" onClick={() => save.mutate(undefined as never)}>{t("common.save")}</Button>
    </Card>
  );
}

/* ---------------- المشتركون / المدفوعات ---------------- */
export function SubscribersPanel() {
  const fmt = useFmt(); const [page, setPage] = useState(0);
  const { data } = useQuery({ queryKey: ["a-subs", page], queryFn: () => adminSubscribers({ data: { page } }) });
  return (<div><DataTable rows={(data?.rows ?? []) as Obj[]} cols={[
    { key: "email", label: "email", className: "break-all" }, { key: "plan_id", label: "plan" }, { key: "status", label: "status" }, { key: "source", label: "source" },
    { key: "billing_period", label: "period" }, { key: "current_period_end", label: "ends", render: (r) => fmt(r["current_period_end"]) }, { key: "auto_renewing", label: "auto", render: (r) => String(r["auto_renewing"]) },
  ]} /><Pager page={page} total={data?.total ?? 0} size={data?.pageSize ?? 25} onPage={setPage} /></div>);
}

export function PaymentsPanel() {
  const fmt = useFmt(); const [page, setPage] = useState(0);
  const { data } = useQuery({ queryKey: ["a-pay", page], queryFn: () => adminPayments({ data: { page } }) });
  return (<div><DataTable rows={(data?.rows ?? []) as Obj[]} cols={[
    { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "email", label: "email", className: "break-all" }, { key: "plan_id", label: "plan" },
    { key: "event", label: "event" }, { key: "amount", label: "amount", render: (r) => (r["amount"] != null ? `${r["amount"]} ${r["currency"] ?? ""}` : "—") }, { key: "order_id", label: "order", className: "break-all" }, { key: "status", label: "status" },
  ]} /><Pager page={page} total={data?.total ?? 0} size={data?.pageSize ?? 25} onPage={setPage} /></div>);
}

/* ---------------- العروض (أكواد ترويجية) ---------------- */
export function PromosPanel() {
  const fmt = useFmt();
  const { data } = useQuery({ queryKey: ["a-promos"], queryFn: () => adminListPromos() });
  const [f, setF] = useState({ code: "", kind: "points", value: "100", plan_id: "pro", max_uses: "", expires: "" });
  const save = useSave((v: { is_active: boolean } & Obj) => adminSavePromo({ data: {
    code: v["code"] ?? f.code, kind: (v["kind"] ?? f.kind) as "points" | "subscription_days", value: Number(v["value"] ?? f.value),
    plan_id: (v["kind"] ?? f.kind) === "points" ? null : (v["plan_id"] ?? f.plan_id), max_uses: v["max_uses"] !== undefined ? v["max_uses"] : numOrNull(f.max_uses),
    expires_at: v["expires_at"] !== undefined ? v["expires_at"] : f.expires ? new Date(f.expires).toISOString() : null, is_active: v.is_active,
  } }), ["a-promos"]);
  return (
    <div className="space-y-4">
      <Card className="grid gap-3 md:grid-cols-6">
        <Field label="code"><input className={inputCls} dir="ltr" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="kind"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="points">points</option><option value="subscription_days">subscription_days</option></select></Field>
        <Field label="value"><input className={inputCls} type="number" dir="ltr" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="plan"><select className={inputCls} disabled={f.kind === "points"} value={f.plan_id} onChange={(e) => setF({ ...f, plan_id: e.target.value })}>{["basic", "pro", "premium"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="max uses"><input className={inputCls} type="number" dir="ltr" value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: e.target.value })} /></Field>
        <Field label="expires"><input className={inputCls} type="date" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></Field>
        <div className="md:col-span-6"><Button disabled={!f.code} onClick={() => save.mutate({ is_active: true })}>Create / update</Button></div>
      </Card>
      <DataTable rows={(data ?? []) as Obj[]} cols={[
        { key: "code", label: "code" }, { key: "kind", label: "kind" }, { key: "value", label: "value" }, { key: "plan_id", label: "plan" },
        { key: "used", label: "used", render: (r) => `${r["used_count"]}/${r["max_uses"] ?? "∞"}` }, { key: "expires_at", label: "expires", render: (r) => fmt(r["expires_at"]) },
        { key: "is_active", label: "active", render: (r) => (
          <Button size="sm" variant="outline" onClick={() => save.mutate({ ...r, is_active: !r["is_active"], max_uses: r["max_uses"] ?? null, expires_at: r["expires_at"] ?? null } as never)}>{r["is_active"] ? "on" : "off"}</Button>) },
      ]} />
    </div>
  );
}

/* ---------------- الإعلانات ---------------- */
export function AdsPanel() {
  const { data } = useQuery({ queryKey: ["a-ads"], queryFn: () => adminListAds() });
  return (
    <div className="space-y-4">
      <Card className="text-sm text-muted-foreground">
        اترك «Unit ID» فارغاً مع Test mode = تشغيل لاستخدام وحدات اختبار Google الرسمية. للإنتاج: ألصق معرّف الوحدة الحقيقي <code dir="ltr">ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN</code> وأوقف Test mode. لا تنقر على إعلاناتك الحقيقية أثناء التطوير. أضف عنوان SSV في AdMob: <code dir="ltr">https://&lt;your-domain&gt;/api/admob-ssv</code>.
      </Card>
      {(data ?? []).map((a) => <AdForm key={`${a["ad_type"]}-${a["updated_at"]}`} ad={a as Obj} />)}
    </div>
  );
}

function AdForm({ ad }: { ad: Obj }) {
  const { t } = useI18n();
  const [f, setF] = useState({
    is_enabled: !!ad["is_enabled"], test_mode: !!ad["test_mode"], android_unit_id: String(ad["android_unit_id"] ?? ""), placements: (ad["placements"] as string[]).join(", "),
    reward_points: String(ad["reward_points"]), daily_cap: String(ad["daily_cap"]), min_interval_seconds: String(ad["min_interval_seconds"]),
  });
  const type = ad["ad_type"] as "banner" | "interstitial" | "rewarded";
  const save = useSave(() => adminUpdateAd({ data: {
    ad_type: type, is_enabled: f.is_enabled, test_mode: f.test_mode, android_unit_id: f.android_unit_id.trim() || null,
    placements: f.placements.split(",").map((s) => s.trim()).filter(Boolean), reward_points: Number(f.reward_points), daily_cap: Number(f.daily_cap), min_interval_seconds: Number(f.min_interval_seconds),
  } }), ["a-ads"]);
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold capitalize">{type}</h3>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.is_enabled} onChange={(e) => setF({ ...f, is_enabled: e.target.checked })} /> enabled</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.test_mode} onChange={(e) => setF({ ...f, test_mode: e.target.checked })} /> test mode</label>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-2"><Field label="Android unit ID"><input className={inputCls} dir="ltr" value={f.android_unit_id} onChange={(e) => setF({ ...f, android_unit_id: e.target.value })} placeholder="ca-app-pub-…/…" /></Field></div>
        <div className="md:col-span-2"><Field label="placements (chat, wallet, plans, after_creation)"><input className={inputCls} dir="ltr" value={f.placements} onChange={(e) => setF({ ...f, placements: e.target.value })} /></Field></div>
        {type === "rewarded" && <Field label="reward points"><input className={inputCls} type="number" dir="ltr" value={f.reward_points} onChange={(e) => setF({ ...f, reward_points: e.target.value })} /></Field>}
        {type === "rewarded" && <Field label="daily cap / user"><input className={inputCls} type="number" dir="ltr" value={f.daily_cap} onChange={(e) => setF({ ...f, daily_cap: e.target.value })} /></Field>}
        {type !== "banner" && <Field label="min interval (s)"><input className={inputCls} type="number" dir="ltr" value={f.min_interval_seconds} onChange={(e) => setF({ ...f, min_interval_seconds: e.target.value })} /></Field>}
      </div>
      <Button size="sm" onClick={() => save.mutate(undefined as never)}>{t("common.save")}</Button>
    </Card>
  );
}

/* ---------------- إعدادات التطبيق ---------------- */
export function AppSettingsPanel() {
  const { data } = useQuery({ queryKey: ["a-settings"], queryFn: () => adminListSettings() });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">القيم بصيغة JSON. تعديل <code>i18n_overrides</code> يغيّر نصوص الواجهة لكل لغة دون تحديث التطبيق، مثال: <code dir="ltr">{'{"ar":{"nav.wallet":"رصيدي"},"fr":{},"en":{}}'}</code></p>
      {(data ?? []).map((s) => <SettingRow key={`${s["key"]}-${s["updated_at"]}`} s={s as Obj} />)}
    </div>
  );
}

function SettingRow({ s }: { s: Obj }) {
  const { t } = useI18n();
  const [v, setV] = useState(JSON.stringify(s["value"], null, 2));
  const save = useSave(() => adminUpdateSetting({ data: { key: String(s["key"]), json: v } }), ["a-settings"]);
  return (
    <Card className="space-y-2">
      <div className="flex items-baseline justify-between gap-2"><b dir="ltr">{String(s["key"])}</b><span className="text-xs text-muted-foreground">{String(s["description"] ?? "")}</span></div>
      <Textarea dir="ltr" className="font-mono text-xs" rows={Math.min(8, v.split("\n").length + 1)} value={v} onChange={(e) => setV(e.target.value)} />
      <Button size="sm" onClick={() => save.mutate(undefined as never)}>{t("common.save")}</Button>
    </Card>
  );
}

/* ---------------- الإشعارات ---------------- */
export function NotifyPanel() {
  const { t } = useI18n(); const fmt = useFmt();
  const { data } = useQuery({ queryKey: ["a-notes"], queryFn: () => adminListNotifications() });
  const [f, setF] = useState({ audience: "all" as "all" | "plan" | "user", planId: "pro", userId: "", title: "", body: "" });
  const send = useSave(() => adminSendNotification({ data: {
    audience: f.audience, planId: f.audience === "plan" ? f.planId : undefined, userId: f.audience === "user" ? f.userId.trim() : undefined, title: f.title, body: f.body,
  } }), ["a-notes"]);
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <select className={inputCls + " !w-auto"} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as typeof f.audience })}>
            <option value="all">All users</option><option value="plan">Specific plan subscribers</option><option value="user">Single user (id)</option>
          </select>
          {f.audience === "plan" && <select className={inputCls + " !w-auto"} value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>{["free", "basic", "pro", "premium"].map((p) => <option key={p}>{p}</option>)}</select>}
          {f.audience === "user" && <Input className="max-w-sm" dir="ltr" placeholder="user uuid" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })} />}
        </div>
        <Input maxLength={120} placeholder="title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <Textarea maxLength={1000} rows={4} placeholder="body" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <Button disabled={!f.title.trim() || !f.body.trim() || send.isPending} onClick={() => send.mutate(undefined as never, { onSuccess: () => setF({ ...f, title: "", body: "" }) })}>{t("common.send")}</Button>
        <p className="text-xs text-muted-foreground">إشعارات داخل التطبيق. الإشعارات الفورية خارج التطبيق (Push/FCM) غير مفعّلة في هذا الإصدار.</p>
      </Card>
      <DataTable rows={(data ?? []) as Obj[]} cols={[
        { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "to", label: "to", render: (r) => (r["user_id"] ? `user ${String(r["user_id"]).slice(0, 8)}` : r["plan_id"] ? `plan:${r["plan_id"]}` : "all") },
        { key: "title", label: "title" }, { key: "body", label: "body", className: "max-w-md whitespace-pre-wrap" },
      ]} />
    </div>
  );
}

/* ---------------- الدعم ---------------- */
export function SupportPanel() {
  const { t } = useI18n(); const fmt = useFmt();
  const [status, setStatus] = useState<"open" | "answered" | "closed" | "all">("open");
  const { data } = useQuery({ queryKey: ["a-tickets", status], queryFn: () => adminListTickets({ data: { status } }) });
  const [reply, setReply] = useState<Record<string, string>>({});
  const save = useSave((v: { id: string; status: "answered" | "closed" | "open" }) => adminReplyTicket({ data: { id: v.id, status: v.status, reply: reply[v.id] || undefined } }), ["a-tickets", "a-stats"]);
  return (
    <div className="space-y-3">
      <select className={inputCls + " !w-auto"} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>{["open", "answered", "closed", "all"].map((s) => <option key={s}>{s}</option>)}</select>
      {(data ?? []).map((k) => (
        <Card key={String(k["id"])} className="space-y-2 text-sm">
          <div className="flex justify-between gap-2"><b>{String(k["subject"])}</b><span className="text-xs text-muted-foreground">{String(k["status"])} · {fmt(k["created_at"])}</span></div>
          <div className="text-xs text-muted-foreground break-all">{String(k["email"])}</div>
          <p className="whitespace-pre-wrap">{String(k["message"])}</p>
          {k["admin_reply"] ? <p className="rounded-xl bg-muted p-2">{String(k["admin_reply"])}</p> : null}
          <Textarea rows={2} placeholder="reply…" value={reply[String(k["id"])] ?? ""} onChange={(e) => setReply({ ...reply, [String(k["id"])]: e.target.value })} />
          <div className="flex gap-2">
            <Button size="sm" disabled={!reply[String(k["id"])]} onClick={() => save.mutate({ id: String(k["id"]), status: "answered" })}>{t("common.send")}</Button>
            <Button size="sm" variant="outline" onClick={() => save.mutate({ id: String(k["id"]), status: "closed" })}>Close</Button>
          </div>
        </Card>
      ))}
    </div>
  );
}

/* ---------------- الأخطاء / التدقيق ---------------- */
export function ErrorsPanel() {
  const fmt = useFmt();
  const { data } = useQuery({ queryKey: ["a-errors"], queryFn: () => adminErrors(), refetchInterval: 30_000 });
  return <DataTable rows={(data ?? []) as Obj[]} cols={[
    { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "source", label: "source" }, { key: "message", label: "message", className: "max-w-md break-words" },
    { key: "context", label: "context", render: (r) => <span className="text-xs text-muted-foreground">{JSON.stringify(r["context"])}</span> },
  ]} />;
}

export function AuditPanel() {
  const fmt = useFmt(); const [page, setPage] = useState(0);
  const { data } = useQuery({ queryKey: ["a-audit", page], queryFn: () => adminAuditLog({ data: { page } }) });
  return (<div><DataTable rows={(data?.rows ?? []) as Obj[]} cols={[
    { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "actor_email", label: "actor", className: "break-all" }, { key: "action", label: "action" },
    { key: "target", label: "target", render: (r) => `${r["target_type"] ?? ""} ${r["target_id"] ?? ""}` },
    { key: "details", label: "details", render: (r) => <span className="text-xs text-muted-foreground break-all">{JSON.stringify(r["details"])}</span> },
  ]} /><Pager page={page} total={data?.total ?? 0} size={data?.pageSize ?? 25} onPage={setPage} /></div>);
}
