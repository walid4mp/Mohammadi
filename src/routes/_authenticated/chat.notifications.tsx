import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { notificationsQuery } from "@/lib/platform-data";
import { sb } from "@/lib/db-client";
import { supabase } from "@/integrations/supabase/client";
import { useI18n, intlLocale } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/chat/notifications")({ component: NotificationsPage });

function NotificationsPage() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const { data: list = [] } = useQuery(notificationsQuery);
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "medium", timeStyle: "short" });
  const unread = list.filter((n) => !n.is_read);

  async function markAll() {
    const { data: s } = await supabase.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid || !unread.length) return;
    await sb.from("notification_reads").upsert(unread.map((n) => ({ user_id: uid, notification_id: n.id })), { onConflict: "user_id,notification_id", ignoreDuplicates: true });
    void qc.invalidateQueries({ queryKey: ["notifications"] });
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">{t("notif.title")}</h1>
          {unread.length > 0 && <Button variant="outline" size="sm" onClick={markAll}>{t("notif.markAll")}</Button>}
        </div>
        {list.length === 0 ? <p className="text-muted-foreground">{t("notif.empty")}</p> : (
          <ul className="space-y-2">
            {list.map((n) => (
              <li key={n.id} className={`rounded-2xl border bg-card p-4 ${n.is_read ? "opacity-70" : "border-primary/40"}`}>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold">{n.title}</h2>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmt.format(new Date(n.created_at))}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
