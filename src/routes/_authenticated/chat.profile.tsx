import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { sb } from "@/lib/db-client";
import { profileQuery } from "@/lib/platform-data";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n-dict";
import { deleteMyAccount } from "@/lib/platform.functions";

export const Route = createFileRoute("/_authenticated/chat/profile")({ component: ProfilePage });

const USERNAME_RE = /^[A-Za-z0-9_؀-ۿ.\- ]{2,32}$/;

function ProfilePage() {
  const { t, err, lang, setLang, theme, setTheme } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useQuery(profileQuery);
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (me) setUsername(me.username ?? ""); }, [me]);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    if (username && !USERNAME_RE.test(username)) return toast.error(t("profile.usernameInvalid"));
    const { error } = await sb.from("profiles").update({ username: username || null }).eq("id", me.id);
    if (error) return toast.error(/duplicate|unique/i.test(error.message) ? t("profile.usernameTaken") : error.message);
    toast.success(t("common.saved"));
    void qc.invalidateQueries({ queryKey: ["profile"] });
  }

  async function uploadAvatar(f: File) {
    if (!me) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type)) return toast.error(t("profile.avatarType"));
    if (f.size > 2 * 1024 * 1024) return toast.error(t("profile.avatarTooBig"));
    setBusy(true);
    const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
    const path = `${me.id}/avatar-${Date.now()}.${ext}`; // المجلد = معرّف المستخدم (سياسة Storage تسمح بالكتابة داخله فقط)
    const { error } = await supabase.storage.from("avatars").upload(path, f, { contentType: f.type, upsert: true });
    if (error) { setBusy(false); return toast.error(error.message); }
    const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
    await sb.from("profiles").update({ avatar_url: url }).eq("id", me.id);
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ["profile"] });
    toast.success(t("common.saved"));
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error(t("auth.passwordShort"));
    if (pw !== pw2) return toast.error(t("auth.passwordMismatch"));
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return toast.error(error.message);
    setPw(""); setPw2("");
    toast.success(t("auth.passwordUpdated"));
  }

  async function removeAccount() {
    try {
      await deleteMyAccount({ data: { confirm } });
      qc.clear();
      await supabase.auth.signOut();
      navigate({ to: "/auth", replace: true });
    } catch (e) { toast.error(err(e)); }
  }

  if (!me) return <div className="p-6 text-muted-foreground">{t("common.loading")}</div>;
  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-lg space-y-5">
        <h1 className="text-2xl font-bold">{t("profile.title")}</h1>

        <div className="flex items-center gap-4 rounded-2xl border bg-card p-4">
          <button type="button" onClick={() => file.current?.click()} disabled={busy} aria-label={t("profile.changeAvatar")} className="relative grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border bg-muted">
            {me.avatar_url ? <img src={me.avatar_url} alt="" className="h-full w-full object-cover" /> : <span className="font-display text-2xl">{(me.username ?? me.email ?? "?").slice(0, 1).toUpperCase()}</span>}
            <span className="absolute inset-x-0 bottom-0 grid place-items-center bg-black/50 py-0.5"><Camera className="h-3.5 w-3.5 text-white" /></span>
          </button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); e.target.value = ""; }} />
          <div className="min-w-0 text-sm">
            <div className="truncate" dir="ltr">{me.email}</div>
            <div className={me.verified ? "text-primary" : "text-destructive"}>{me.verified ? t("profile.verified") : t("auth.emailNotConfirmed")}</div>
          </div>
        </div>

        <form onSubmit={saveName} className="flex gap-2 rounded-2xl border bg-card p-4">
          <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t("profile.username")} maxLength={32} />
          <Button type="submit">{t("common.save")}</Button>
        </form>

        <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 text-sm">
          <label className="space-y-1"><span className="text-muted-foreground">{t("profile.language")}</span>
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="w-full rounded-md border bg-background p-2">
              <option value="ar">العربية</option><option value="fr">Français</option><option value="en">English</option>
            </select></label>
          <label className="space-y-1"><span className="text-muted-foreground">{t("profile.theme")}</span>
            <select value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light" | "system")} className="w-full rounded-md border bg-background p-2">
              <option value="dark">{t("profile.dark")}</option><option value="light">{t("profile.light")}</option><option value="system">{t("profile.system")}</option>
            </select></label>
        </div>

        <form onSubmit={changePassword} className="space-y-2 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">{t("profile.changePassword")}</h2>
          <Input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={t("auth.newPassword")} dir="ltr" />
          <Input type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder={t("auth.confirmPassword")} dir="ltr" />
          <Button type="submit" variant="secondary">{t("common.save")}</Button>
        </form>

        <div className="space-y-2 rounded-2xl border border-destructive/40 bg-card p-4">
          <h2 className="flex items-center gap-2 font-semibold text-destructive"><Trash2 className="h-4 w-4" />{t("profile.deleteAccount")}</h2>
          <p className="text-sm text-muted-foreground">{t("profile.deleteWarn")}</p>
          <div className="flex gap-2">
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" dir="ltr" />
            <Button variant="destructive" disabled={confirm !== "DELETE"} onClick={removeAccount}>{t("common.delete")}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
