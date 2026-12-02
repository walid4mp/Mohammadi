import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminWhoAmI } from "@/lib/admin.functions";
import { useI18n } from "@/lib/i18n";
import { Overview, PointsPanel, Users } from "@/components/admin/Panels1";
import {
  AdsPanel, AppSettingsPanel, AuditPanel, ErrorsPanel, NotifyPanel, PaymentsPanel, PlansPanel, PromosPanel, SubscribersPanel, SupportPanel,
} from "@/components/admin/Panels2";

export const Route = createFileRoute("/_authenticated/chat/admin")({
  head: () => ({ meta: [{ title: "Admin — m.i.h ai" }] }),
  component: AdminPage,
});

function AdminPage() {
  const { t } = useI18n();
  const { data: who, isLoading } = useQuery({ queryKey: ["admin-whoami"], staleTime: 300_000, retry: false, queryFn: () => adminWhoAmI() });
  const perms = new Set<string>(who?.permissions ?? []);
  const can = (p: string) => perms.has(p);
  // التبويبات تُخفى حسب الدور؛ كل دالة خادم تتحقق من الصلاحية مرة أخرى
  const tabs = [
    { id: "overview", label: t("admin.overview"), perm: "stats.read", el: <Overview /> },
    { id: "users", label: t("admin.users"), perm: "users.read", el: <Users can={can} /> },
    { id: "points", label: t("admin.points"), perm: "points.read", el: <PointsPanel /> },
    { id: "plans", label: t("admin.plans"), perm: "plans.manage", el: <PlansPanel /> },
    { id: "subs", label: t("admin.subscribers"), perm: "payments.read", el: <SubscribersPanel /> },
    { id: "pay", label: t("admin.payments"), perm: "payments.read", el: <PaymentsPanel /> },
    { id: "promos", label: t("admin.promos"), perm: "promos.manage", el: <PromosPanel /> },
    { id: "ads", label: t("admin.ads"), perm: "ads.manage", el: <AdsPanel /> },
    { id: "app", label: t("admin.app"), perm: "settings.manage", el: <AppSettingsPanel /> },
    { id: "notify", label: t("admin.notify"), perm: "notifications.send", el: <NotifyPanel /> },
    { id: "support", label: t("admin.support"), perm: "support.manage", el: <SupportPanel /> },
    { id: "errors", label: t("admin.errors"), perm: "errors.read", el: <ErrorsPanel /> },
    { id: "audit", label: t("admin.audit"), perm: "audit.read", el: <AuditPanel /> },
  ].filter((x) => can(x.perm));
  const [tab, setTab] = useState<string | null>(null);

  if (isLoading) return <div className="p-6 text-muted-foreground">{t("common.loading")}</div>;
  if (!tabs.length) return <div className="p-6 text-center text-muted-foreground">{t("admin.noAccess")}</div>;
  const current = tabs.find((x) => x.id === tab) ?? tabs[0]!;
  return (
    <div className="flex-1 overflow-y-auto px-3 py-4">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-xl font-bold">{t("admin.title")}</h1>
          <span className="text-xs text-muted-foreground">{(who?.roles ?? []).join(" · ")}</span>
        </div>
        <div className="flex gap-1 overflow-x-auto pb-1">
          {tabs.map((x) => (
            <button key={x.id} type="button" onClick={() => setTab(x.id)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${current.id === x.id ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{x.label}</button>
          ))}
        </div>
        <div key={current.id}>{current.el}</div>
      </div>
    </div>
  );
}
