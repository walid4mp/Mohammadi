import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/Logo";
import { PrefsSwitch } from "@/components/PrefsSwitch";
import { useI18n } from "@/lib/i18n";
import { googleSignIn } from "@/lib/native/social-auth";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "m.i.h ai — Sign in" },
      { name: "description", content: "m.i.h ai" },
    ],
  }),
  component: AuthPage,
});


function AuthPage() {
  const { t, err } = useI18n();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up" | "forgot">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) navigate({ to: "/chat", replace: true });
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + "/reset-password" });
        if (error) throw error;
        toast.success(t("auth.resetSent"));
      } else if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          if (/not confirmed/i.test(error.message)) setNeedsConfirm(true);
          throw error;
        }
        navigate({ to: "/chat" });
      } else {
        if (password.length < 8) throw new Error(t("auth.passwordShort"));
        if (password !== confirm) throw new Error(t("auth.passwordMismatch"));
        const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + "/chat" } });
        if (error) throw error;
        setNeedsConfirm(true);
        toast.success(t("auth.checkEmail"));
      }
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : err(e));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: window.location.origin + "/chat" } });
    if (error) toast.error(error.message);
    else toast.success(t("auth.resendDone"));
  }

  async function google() {
    try {
      await googleSignIn(); // الويب: إعادة توجيه OAuth — Android: تسجيل أصلي ثم signInWithIdToken
      const { data } = await supabase.auth.getUser();
      if (data.user) navigate({ to: "/chat" });
    } catch {
      toast.error(t("auth.googleFail"));
    }
  }

  const title = mode === "in" ? t("auth.signIn") : mode === "up" ? t("auth.signUp") : t("auth.forgot");
  return (
    <main className="bg-glow grid min-h-screen place-items-center px-5 py-8">
      <div className="mih-rise w-full max-w-sm">
        <div className="mb-4 flex justify-end"><PrefsSwitch /></div>
        <div className="mb-8 flex justify-center"><Logo size="lg" /></div>
        <div className="space-y-3 rounded-3xl border bg-card p-6">
          <h1 className="text-center text-xl font-bold">{title}</h1>
          {mode !== "forgot" && (
            <>
              <Button variant="secondary" className="w-full" onClick={google}>{t("auth.google")}</Button>
              <div className="py-1 text-center text-xs text-muted-foreground">{t("auth.orEmail")}</div>
            </>
          )}
          <form onSubmit={submit} className="space-y-3">
            <Input type="email" required autoComplete="email" placeholder={t("auth.email")} value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
            {mode !== "forgot" && (
              <Input type="password" required minLength={mode === "up" ? 8 : 6} autoComplete={mode === "in" ? "current-password" : "new-password"} placeholder={t("auth.password")} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
            )}
            {mode === "up" && (
              <Input type="password" required minLength={8} autoComplete="new-password" placeholder={t("auth.confirmPassword")} value={confirm} onChange={(e) => setConfirm(e.target.value)} dir="ltr" />
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {mode === "in" ? t("auth.enter") : mode === "up" ? t("auth.signUp") : t("auth.sendReset")}
            </Button>
          </form>
          {needsConfirm && email && (
            <button type="button" className="w-full text-sm text-banana hover:underline" onClick={resend}>{t("auth.resend")}</button>
          )}
          {mode === "in" && (
            <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => setMode("forgot")}>{t("auth.forgot")}</button>
          )}
          <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => { setMode(mode === "in" ? "up" : "in"); setNeedsConfirm(false); }}>
            {mode === "in" ? t("auth.noAccount") : mode === "up" ? t("auth.haveAccount") : t("auth.backToSignIn")}
          </button>
        </div>
      </div>
    </main>
  );
}
