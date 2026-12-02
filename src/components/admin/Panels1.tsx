// لوحات: نظرة عامة، المستخدمون، النقاط
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  adminAdjustPoints, adminGrantSubscription, adminListUsers, adminPointTransactions, adminStats, adminSuspicious, adminUserAction, adminUserDetail,
} from "@/lib/admin.functions";
import { useI18n } from "@/lib/i18n";
import { Card, DataTable, Field, Pager, inputCls, useFmt } from "./ui";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function Overview() {
  const { err } = useI18n();
  const { data: s, error } = useQuery({ queryKey: ["a-stats"], queryFn: () => adminStats(), refetchInterval: 60_000 });
  const { data: sus = [] } = useQuery({ queryKey: ["a-sus"], queryFn: () => adminSuspicious(), retry: false });
  const fmt = useFmt();
  if (error) return <p className="text-destructive">{err(error)}</p>;
  if (!s) return null;
  const cards: [string, unknown][] = [
    ["Users", s["users_total"]], ["Active 24h", s["users_active_24h"]], ["Active 7d", s["users_active_7d"]], ["New 7d", s["users_new_7d"]],
    ["Blocked", s["users_banned"]], ["Ad rewards 7d", s["ad_rewards_7d"]], ["Errors 24h", s["errors_24h"]], ["Open tickets", s["open_tickets"]],
  ];
  const kv = (o: unknown) => Object.entries((o ?? {}) as Obj).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([l, v]) => <Card key={l}><div className="text-xs text-muted-foreground">{l}</div><div className="font-display text-3xl font-bold">{String(v)}</div></Card>)}
      </div>
      <Card><div className="text-xs text-muted-foreground">Subscribers by plan</div><div>{kv(s["subscribers_by_plan"])}</div></Card>
      <Card><div className="text-xs text-muted-foreground">Revenue (30d, Google Play)</div><div>{kv(s["revenue_30d"])}</div></Card>
      <Card><div className="text-xs text-muted-foreground">Points spent 7d by feature</div><div>{kv(s["points_spent_7d"])}</div></Card>
      <Card><div className="text-xs text-muted-foreground">Points granted 7d by kind</div><div>{kv(s["points_granted_7d"])}</div></Card>
      <section>
        <h3 className="mb-2 font-semibold">Suspicious activity</h3>
        <DataTable rows={sus as Obj[]} cols={[
          { key: "email", label: "email" }, { key: "reason", label: "reason" }, { key: "count", label: "count" },
          { key: "last_at", label: "last", render: (r) => fmt(r["last_at"]) },
        ]} />
      </section>
    </div>
  );
}

export function Users({ can }: { can: (p: string) => boolean }) {
  const { t, err } = useI18n();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "banned" | "disabled">("all");
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const fmt = useFmt();
  const { data, error } = useQuery({ queryKey: ["a-users", q, status, page], queryFn: () => adminListUsers({ data: { q, status, page } }) });
  if (sel) return <UserDetail id={sel} can={can} onBack={() => setSel(null)} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder={t("common.search")} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <select className={inputCls + " !w-auto"} value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }}>
          {["all", "active", "banned", "disabled"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {error && <p className="text-destructive">{err(error)}</p>}
      <DataTable rows={(data?.users ?? []) as Obj[]} onRow={(r) => setSel(String(r["id"]))} cols={[
        { key: "email", label: "email", className: "break-all" }, { key: "username", label: "username" },
        { key: "plan_id", label: "plan" }, { key: "balance", label: "points" }, { key: "status", label: "status" },
        { key: "roles", label: "roles", render: (r) => (r["roles"] as string[]).filter((x) => x !== "user").join(",") || "—" },
        { key: "last_seen_at", label: "last seen", render: (r) => fmt(r["last_seen_at"]) },
      ]} />
      <Pager page={page} total={data?.total ?? 0} size={data?.pageSize ?? 25} onPage={setPage} />
    </div>
  );
}

function UserDetail({ id, can, onBack }: { id: string; can: (p: string) => boolean; onBack: () => void }) {
  const { t, err } = useI18n();
  const qc = useQueryClient();
  const fmt = useFmt();
  const { data } = useQuery({ queryKey: ["a-user", id], queryFn: () => adminUserDetail({ data: { userId: id } }) });
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState("pro");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["a-user", id] }); void qc.invalidateQueries({ queryKey: ["a-users"] }); };
  const act = useMutation({
    mutationFn: (v: Parameters<typeof adminUserAction>[0]["data"]) => adminUserAction({ data: v }),
    onSuccess: () => { toast.success(t("common.saved")); refresh(); }, onError: (e) => toast.error(err(e)),
  });
  const adjust = useMutation({
    mutationFn: () => adminAdjustPoints({ data: { userId: id, delta: parseInt(delta, 10), reason } }),
    onSuccess: () => { toast.success(t("common.saved")); setDelta(""); setReason(""); refresh(); }, onError: (e) => toast.error(err(e)),
  });
  const grant = useMutation({
    mutationFn: (months: number) => adminGrantSubscription({ data: { userId: id, planId: plan, months } }),
    onSuccess: () => { toast.success(t("common.saved")); refresh(); }, onError: (e) => toast.error(err(e)),
  });
  if (!data?.profile) return <Button variant="outline" onClick={onBack}>{t("common.back")}</Button>;
  const p = data.profile as Obj;
  const confirmed = (fn: () => void) => { if (window.confirm(t("admin.confirmAction"))) fn(); };
  return (
    <div className="space-y-4">
      <Button variant="outline" size="sm" onClick={onBack}>← {t("common.back")}</Button>
      <Card>
        <div className="break-all font-semibold">{p["email"]}</div>
        <div className="text-sm text-muted-foreground">{p["username"] ?? "—"} · {p["status"]} · roles: {data.roles.join(", ")} · created {fmt(p["created_at"])} · last seen {fmt(p["last_seen_at"])}</div>
        <div className="mt-2 font-display text-2xl">{(data.wallet as Obj | null)?.["balance"] ?? 0} {t("common.points")}</div>
        {can("users.moderate") && (
          <div className="mt-3 flex flex-wrap gap-2">
            {p["status"] === "active" ? (<>
              <Button size="sm" variant="destructive" onClick={() => confirmed(() => act.mutate({ userId: id, action: "ban" }))}>Ban</Button>
              <Button size="sm" variant="outline" onClick={() => confirmed(() => act.mutate({ userId: id, action: "disable" }))}>Disable</Button>
            </>) : (<Button size="sm" onClick={() => act.mutate({ userId: id, action: p["status"] === "banned" ? "unban" : "enable" })}>Re-enable</Button>)}
            {can("users.delete") && <Button size="sm" variant="destructive" onClick={() => confirmed(() => act.mutate({ userId: id, action: "delete" }, { onSuccess: onBack }))}>Delete account</Button>}
          </div>
        )}
      </Card>

      {can("points.adjust") && (
        <Card className="space-y-2">
          <h3 className="font-semibold">Adjust points (+/−)</h3>
          <div className="flex flex-wrap gap-2">
            <Input className="w-28" type="number" dir="ltr" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+100 / -50" />
            <Input className="min-w-48 flex-1" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="reason (required)" />
            <Button disabled={!delta || Number.isNaN(parseInt(delta, 10)) || reason.length < 3 || adjust.isPending} onClick={() => adjust.mutate()}>{t("common.confirm")}</Button>
          </div>
        </Card>
      )}

      {can("subs.manage") && (
        <Card className="space-y-2">
          <h3 className="font-semibold">Manual subscription</h3>
          <div className="flex flex-wrap items-center gap-2">
            <select className={inputCls + " !w-auto"} value={plan} onChange={(e) => setPlan(e.target.value)}>{["basic", "pro", "premium"].map((x) => <option key={x}>{x}</option>)}</select>
            {[1, 3, 12].map((m) => <Button key={m} size="sm" variant="secondary" onClick={() => grant.mutate(m)}>+{m}m</Button>)}
            <Button size="sm" variant="destructive" onClick={() => confirmed(() => grant.mutate(0))}>Revoke manual</Button>
          </div>
        </Card>
      )}

      {can("users.roles") && (
        <Card className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Roles</span>
          {(["admin", "moderator", "finance"] as const).map((r) => data.roles.includes(r)
            ? <Button key={r} size="sm" variant="outline" onClick={() => confirmed(() => act.mutate({ userId: id, action: "remove_role", role: r }))}>− {r}</Button>
            : <Button key={r} size="sm" variant="secondary" onClick={() => act.mutate({ userId: id, action: "add_role", role: r })}>+ {r}</Button>)}
        </Card>
      )}

      <h3 className="font-semibold">Subscriptions</h3>
      <DataTable rows={data.subscriptions as Obj[]} cols={[
        { key: "plan_id", label: "plan" }, { key: "status", label: "status" }, { key: "source", label: "source" },
        { key: "current_period_end", label: "ends", render: (r) => fmt(r["current_period_end"]) }, { key: "auto_renewing", label: "auto", render: (r) => String(r["auto_renewing"]) },
      ]} />
      <h3 className="font-semibold">Last transactions</h3>
      <DataTable rows={data.transactions as Obj[]} cols={[
        { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "kind", label: "kind" }, { key: "feature", label: "feature" },
        { key: "delta", label: "Δ" }, { key: "balance_after", label: "balance" },
      ]} />
    </div>
  );
}

export function PointsPanel() {
  const { err } = useI18n();
  const fmt = useFmt();
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const { data, error } = useQuery({ queryKey: ["a-points", kind, page], queryFn: () => adminPointTransactions({ data: { kind: kind || undefined, page } }) });
  const kinds = ["signup", "daily_refill", "spend", "refund", "ad_reward", "promo", "admin_grant", "admin_deduct"];
  return (
    <div className="space-y-3">
      <select className={inputCls + " !w-auto"} value={kind} onChange={(e) => { setKind(e.target.value); setPage(0); }}>
        <option value="">all kinds</option>{kinds.map((k) => <option key={k}>{k}</option>)}
      </select>
      {error && <p className="text-destructive">{err(error)}</p>}
      <DataTable rows={(data?.rows ?? []) as Obj[]} cols={[
        { key: "created_at", label: "date", render: (r) => fmt(r["created_at"]) }, { key: "email", label: "email", className: "break-all" },
        { key: "kind", label: "kind" }, { key: "feature", label: "feature" }, { key: "delta", label: "Δ" }, { key: "balance_after", label: "balance" },
        { key: "meta", label: "meta", render: (r) => <span className="text-xs text-muted-foreground">{JSON.stringify(r["meta"])}</span> },
      ]} />
      <Pager page={page} total={data?.total ?? 0} size={data?.pageSize ?? 25} onPage={setPage} />
    </div>
  );
}
