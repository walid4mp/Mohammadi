import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { myTicketsQuery } from "@/lib/platform-data";
import { sb } from "@/lib/db-client";
import { supabase } from "@/integrations/supabase/client";
import { useI18n, intlLocale } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/chat/support")({ component: SupportPage });

function SupportPage() {
  const { t, err, lang } = useI18n();
  const qc = useQueryClient();
  const { data: tickets = [] } = useQuery(myTicketsQuery);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "medium" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { data: s } = await supabase.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid) return;
    setBusy(true);
    const { error } = await sb.from("support_tickets").insert({ user_id: uid, subject: subject.trim(), message: message.trim() });
    setBusy(false);
    if (error) return toast.error(err(error));
    toast.success(t("support.sent"));
    setSubject(""); setMessage("");
    void qc.invalidateQueries({ queryKey: ["tickets"] });
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-5">
        <h1 className="text-2xl font-bold">{t("support.title")}</h1>
        <form onSubmit={submit} className="space-y-2 rounded-2xl border bg-card p-4">
          <Input required minLength={2} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={t("support.subject")} />
          <Textarea required minLength={2} maxLength={4000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("support.message")} />
          <Button type="submit" disabled={busy}>{t("common.send")}</Button>
        </form>
        <section>
          <h2 className="mb-2 font-semibold">{t("support.mine")}</h2>
          <ul className="space-y-2">
            {tickets.map((k) => (
              <li key={k.id} className="rounded-2xl border bg-card p-4 text-sm">
                <div className="flex justify-between gap-2"><b>{k.subject}</b><span className="text-xs text-muted-foreground">{t(`ticket.${k.status}`)} · {fmt.format(new Date(k.created_at))}</span></div>
                <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{k.message}</p>
                {k.admin_reply && <div className="mt-2 rounded-xl bg-muted p-3"><div className="text-xs text-primary">{t("support.reply")}</div><p className="whitespace-pre-wrap">{k.admin_reply}</p></div>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
