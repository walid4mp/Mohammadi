import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/Logo";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "m.i.h ai — Reset password" }] }),
  component: ResetPassword,
});

function ResetPassword() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [bad, setBad] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  // رابط الاستعادة يضع جلسة "recovery" مؤقتة؛ نسمح بتغيير كلمة المرور فقط عند وجودها
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") setReady(true);
    });
    supabase.auth.getSession().then(({ data: s }) => {
      if (s.session) setReady(true);
      else setTimeout(() => setReady((r) => { if (!r) setBad(true); return r; }), 2500);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error(t("auth.passwordShort"));
    if (pw !== pw2) return toast.error(t("auth.passwordMismatch"));
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("auth.passwordUpdated"));
    navigate({ to: "/chat", replace: true });
  }

  return (
    <main className="bg-glow grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Logo size="lg" /></div>
        <div className="space-y-3 rounded-3xl border bg-card p-6">
          <h1 className="text-center text-xl font-bold">{t("auth.setNewPassword")}</h1>
          {bad && !ready ? (
            <p className="text-center text-sm text-destructive">{t("auth.invalidLink")}</p>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <Input type="password" required minLength={8} autoComplete="new-password" placeholder={t("auth.newPassword")} value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" disabled={!ready} />
              <Input type="password" required minLength={8} autoComplete="new-password" placeholder={t("auth.confirmPassword")} value={pw2} onChange={(e) => setPw2(e.target.value)} dir="ltr" disabled={!ready} />
              <Button type="submit" className="w-full" disabled={busy || !ready}>{t("common.save")}</Button>
            </form>
          )}
          <a href="/auth" className="block text-center text-sm text-muted-foreground hover:text-foreground">{t("auth.backToSignIn")}</a>
        </div>
      </div>
    </main>
  );
}
