import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { translate, type Lang } from "./i18n-dict";
import { supabase } from "@/integrations/supabase/client";

export type Theme = "dark" | "light" | "system";
type Ctx = {
  lang: Lang; setLang: (l: Lang) => void; dir: "rtl" | "ltr";
  theme: Theme; setTheme: (t: Theme) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  err: (e: unknown) => string;
};

const I18nCtx = createContext<Ctx | null>(null);
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* التخزين قد يكون محجوباً */ } };

function detectLang(): Lang {
  const saved = safeGet("mih-lang");
  if (saved === "ar" || saved === "fr" || saved === "en") return saved;
  const n = typeof navigator !== "undefined" ? navigator.language.slice(0, 2) : "ar";
  return n === "fr" ? "fr" : n === "en" ? "en" : "ar";
}

export function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const el = document.documentElement;
  el.classList.toggle("dark", dark);
  el.classList.toggle("light", !dark);
}

/** سكربت يُحقن في <head> لضبط اللغة/الاتجاه/المظهر قبل أول رسم (يمنع الوميض). */
export const BOOT_SCRIPT = `(function(){try{var l=localStorage.getItem('mih-lang');if(l!=='fr'&&l!=='en'&&l!=='ar'){var n=(navigator.language||'ar').slice(0,2);l=n==='fr'?'fr':n==='en'?'en':'ar'}var e=document.documentElement;e.lang=l;e.dir=l==='ar'?'rtl':'ltr';var t=localStorage.getItem('mih-theme')||'dark';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);e.classList.toggle('dark',d);e.classList.toggle('light',!d)}catch(_){}})();`;

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");
  const [theme, setThemeState] = useState<Theme>("dark");
  const [overrides, setOverrides] = useState<Partial<Record<Lang, Record<string, string>>>>({});

  useEffect(() => {
    setLangState(detectLang());
    const th = safeGet("mih-theme");
    if (th === "dark" || th === "light" || th === "system") setThemeState(th);
    // نصوص معدّلة من لوحة الإدارة (قراءة عامة، بدون تسجيل دخول)
    void (async () => {
      try {
        const { data } = await (supabase as unknown as { from: (t: string) => any }).from("app_settings").select("value").eq("key", "i18n_overrides").maybeSingle();
        if (data?.value) setOverrides(data.value);
      } catch { /* تجاهل */ }
    })();
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const h = () => applyTheme("system");
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [theme]);

  const syncProfile = useCallback(async (patch: { locale?: Lang; theme?: Theme }) => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) await (supabase as unknown as { from: (t: string) => any }).from("profiles").update(patch).eq("id", data.session.user.id);
    } catch { /* المزامنة اختيارية */ }
  }, []);
  const setLang = useCallback((l: Lang) => { setLangState(l); safeSet("mih-lang", l); void syncProfile({ locale: l }); }, [syncProfile]);
  const setTheme = useCallback((t: Theme) => { setThemeState(t); safeSet("mih-theme", t); void syncProfile({ theme: t }); }, [syncProfile]);

  const value = useMemo<Ctx>(() => {
    const t = (key: string, vars?: Record<string, string | number>) => translate(key, lang, overrides, vars);
    const err = (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e ?? "");
      const code = msg.replace(/^.*?([a-z_]+)$/, "$1");
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return t("err.network");
      for (const c of [msg, code]) { if (translate(`err.${c}`, "en") !== `err.${c}`) return t(`err.${c}`); }
      return t("err.unknown");
    };
    return { lang, setLang, dir: lang === "ar" ? "rtl" : "ltr", theme, setTheme, t, err };
  }, [lang, theme, overrides, setLang, setTheme]);

  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18nCtx);
  if (!c) throw new Error("useI18n must be used inside I18nProvider");
  return c;
}

export const intlLocale = (l: Lang) => (l === "ar" ? "ar" : l === "fr" ? "fr-FR" : "en-US");
