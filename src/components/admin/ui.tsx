import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useI18n, intlLocale } from "@/lib/i18n";

export type Col<T> = { key: string; label: string; render?: (r: T) => ReactNode; className?: string };

export function DataTable<T extends Record<string, unknown>>({ rows, cols, onRow }: { rows: T[]; cols: Col<T>[]; onRow?: (r: T) => void }) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-muted-foreground"><tr>{cols.map((c) => <th key={c.key} className="p-2.5 text-start font-medium">{c.label}</th>)}</tr></thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr key={String(r["id"] ?? i)} onClick={() => onRow?.(r)} className={onRow ? "cursor-pointer hover:bg-accent/50" : ""}>
              {cols.map((c) => <td key={c.key} className={`p-2.5 align-top ${c.className ?? ""}`}>{c.render ? c.render(r) : String(r[c.key] ?? "—")}</td>)}
            </tr>
          ))}
          {rows.length === 0 && <tr><td className="p-4 text-center text-muted-foreground" colSpan={cols.length}>—</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const { t } = useI18n();
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="flex items-center justify-between py-2 text-sm text-muted-foreground">
      <span>{total}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={page <= 0} onClick={() => onPage(page - 1)}>{t("common.prev")}</Button>
        <span dir="ltr">{page + 1} / {pages}</span>
        <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>{t("common.next")}</Button>
      </div>
    </div>
  );
}

export function useFmt() {
  const { lang } = useI18n();
  const f = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "short", timeStyle: "short" });
  return (d: unknown) => (d ? f.format(new Date(String(d))) : "—");
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-sm"><span className="text-muted-foreground">{label}</span>{children}</label>;
}

export const inputCls = "w-full rounded-md border bg-background px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring";
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`rounded-2xl border bg-card p-4 ${className}`}>{children}</div>;
