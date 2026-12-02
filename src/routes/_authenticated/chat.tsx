import { createFileRoute, Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Menu, Plus, Trash2, LogOut, Blocks, BookOpen, Crown, Shield, Bell, User, LifeBuoy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { threadsQuery } from "@/lib/chat-data";
import { Logo } from "@/components/Logo";
import { WalletChip } from "@/components/WalletChip";
import { PrefsSwitch } from "@/components/PrefsSwitch";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";
import { adminWhoAmI } from "@/lib/admin.functions";
import { notificationsQuery } from "@/lib/platform-data";

export const Route = createFileRoute("/_authenticated/chat")({
  head: () => ({
    meta: [
      { title: "m.i.h ai" },
      { name: "description", content: "m.i.h ai" },
    ],
  }),
  component: ChatLayout,
});

function Sidebar({ onPick }: { onPick?: () => void }) {
  const { t } = useI18n();
  const { data: threads = [] } = useQuery(threadsQuery);
  const params = useParams({ strict: false }) as { threadId?: string };
  const qc = useQueryClient();
  // الصلاحيات تُحسب على الخادم؛ هنا نخفي/نظهر الرابط فقط (الحماية الحقيقية في كل دالة إدارية)
  const { data: who } = useQuery({ queryKey: ["admin-whoami"], staleTime: 300_000, retry: false, queryFn: () => adminWhoAmI() });
  const isStaff = (who?.permissions?.length ?? 0) > 0;
  const { data: notes = [] } = useQuery(notificationsQuery);
  const unread = notes.filter((n) => !n.is_read).length;
  const navigate = useNavigate();

  async function remove(id: string) {
    await supabase.from("threads").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["threads"] });
    if (params.threadId === id) navigate({ to: "/chat" });
  }
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }
  const item = "flex items-center justify-center gap-1.5 rounded-xl border border-sidebar-border px-2 py-2 text-sm hover:bg-sidebar-accent";

  return (
    <div className="flex h-full flex-col bg-sidebar p-3 text-sidebar-foreground">
      <div className="px-2 py-2"><Logo /></div>
      <Link to="/chat" onClick={onPick} className="mt-3 flex items-center gap-2 rounded-xl border border-sidebar-border px-3 py-2.5 text-sm font-medium hover:bg-sidebar-accent">
        <Plus className="h-4 w-4" /> {t("nav.newChat")}
      </Link>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Link to="/chat/build" onClick={onPick} activeProps={{ className: "bg-sidebar-accent" }} className={item}>
          <Blocks className="h-4 w-4 text-primary" /> Build App
        </Link>
        <Link to="/chat/books" onClick={onPick} activeProps={{ className: "bg-sidebar-accent" }} className={item}>
          <BookOpen className="h-4 w-4 text-banana" /> {t("nav.books")}
        </Link>
      </div>
      <WalletChip onPick={onPick} />
      <Link to="/chat/premium" onClick={onPick} activeProps={{ className: "bg-sidebar-accent" }} className="mt-2 flex items-center justify-center gap-1.5 rounded-xl border border-banana/40 px-2 py-2 text-sm hover:bg-sidebar-accent">
        <Crown className="h-4 w-4 text-banana" /> {t("nav.plans")}
      </Link>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Link to="/chat/notifications" onClick={onPick} aria-label={t("nav.notifications")} activeProps={{ className: "bg-sidebar-accent" }} className={`${item} relative`}>
          <Bell className="h-4 w-4" />
          {unread > 0 && <span className="absolute -top-1 -end-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] text-destructive-foreground">{unread}</span>}
        </Link>
        <Link to="/chat/profile" onClick={onPick} aria-label={t("nav.profile")} activeProps={{ className: "bg-sidebar-accent" }} className={item}><User className="h-4 w-4" /></Link>
        <Link to="/chat/support" onClick={onPick} aria-label={t("nav.support")} activeProps={{ className: "bg-sidebar-accent" }} className={item}><LifeBuoy className="h-4 w-4" /></Link>
      </div>
      {isStaff && (
        <Link to="/chat/admin" onClick={onPick} activeProps={{ className: "bg-sidebar-accent" }} className={`mt-2 ${item}`}>
          <Shield className="h-4 w-4 text-primary" /> {t("nav.admin")}
        </Link>
      )}
      <div className="mt-4 flex-1 space-y-0.5 overflow-y-auto">
        {threads.map((th) => (
          <div key={th.id} className={`group flex items-center rounded-lg ${params.threadId === th.id ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60"}`}>
            <Link to="/chat/$threadId" params={{ threadId: th.id }} onClick={onPick} className="flex-1 truncate px-3 py-2 text-sm">{th.title}</Link>
            <button type="button" aria-label={t("nav.delete")} onClick={() => remove(th.id)} className="p-2 text-muted-foreground opacity-60 hover:text-destructive group-hover:opacity-100">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <PrefsSwitch className="my-2 justify-center" />
      <button type="button" onClick={signOut} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground">
        <LogOut className="h-4 w-4" /> {t("nav.logout")}
      </button>
    </div>
  );
}

function ChatLayout() {
  const { t, dir } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex h-dvh">
      <aside className="hidden w-72 shrink-0 border-e border-sidebar-border md:block">
        <Sidebar />
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === "rtl" ? "right" : "left"} className="w-72 border-sidebar-border p-0">
          <SheetTitle className="sr-only">{t("nav.chats")}</SheetTitle>
          <Sidebar onPick={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b px-3 py-2 md:hidden">
          <button type="button" aria-label={t("nav.menu")} onClick={() => setOpen(true)} className="p-2"><Menu className="h-5 w-5" /></button>
          <Logo />
        </header>
        <nav className="flex items-center justify-center gap-2 border-b px-3 py-2">
          <Link to="/chat/build" activeProps={{ className: "bg-accent" }} className="flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium hover:bg-accent">
            <Blocks className="h-4 w-4 text-primary" /> Build App
          </Link>
          <Link to="/chat/books" activeProps={{ className: "bg-accent" }} className="flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-medium hover:bg-accent">
            <BookOpen className="h-4 w-4 text-banana" /> {t("nav.books")}
          </Link>
        </nav>
        <Outlet />
      </div>
    </div>
  );
}
