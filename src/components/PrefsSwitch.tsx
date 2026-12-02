import { Moon, Sun, Languages } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n-dict";

const LANGS: { id: Lang; label: string }[] = [{ id: "ar", label: "العربية" }, { id: "fr", label: "Français" }, { id: "en", label: "English" }];

/** مبدّل اللغة والمظهر (ليلي/نهاري). */
export function PrefsSwitch({ className = "" }: { className?: string }) {
  const { lang, setLang, theme, setTheme, t } = useI18n();
  const dark = theme === "dark";
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <label className="flex items-center gap-1 rounded-full border px-2 py-1 text-xs">
        <Languages className="h-3.5 w-3.5" aria-hidden />
        <select aria-label={t("profile.language")} value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="bg-transparent outline-none">
          {LANGS.map((l) => <option key={l.id} value={l.id} className="bg-card text-foreground">{l.label}</option>)}
        </select>
      </label>
      <button type="button" aria-label={t("profile.theme")} onClick={() => setTheme(dark ? "light" : "dark")} className="rounded-full border p-1.5 hover:bg-accent">
        {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
    </div>
  );
}
