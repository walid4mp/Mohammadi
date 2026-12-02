import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Download, Loader2, Sparkles, Copy, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { downloadBlob } from "@/lib/download";
import { readTextStream } from "@/lib/stream-text";
import { useI18n } from "@/lib/i18n";
import { maybeShowInterstitial } from "@/lib/native/ads";
import { walletQuery } from "@/lib/platform-data";
import { useQuery, useQueryClient } from "@tanstack/react-query";

type Opt = { id: string; label: string };

export function Creator({
  type, title, subtitle, placeholder, button, fileName, options,
}: {
  type: "app" | "book"; title: string; subtitle: string; placeholder: string;
  button: string; fileName: string; options?: Opt[];
}) {
  const { t, err } = useI18n();
  const qc = useQueryClient();
  const { data: wallet } = useQuery(walletQuery);
  const [idea, setIdea] = useState("");
  const [opt, setOpt] = useState(options?.[1]?.id ?? "");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const bookRef = useRef<HTMLDivElement>(null);
  const html = useMemo(
    () => (type === "app" ? (out.match(/```html\s*([\s\S]*?)(```|$)/)?.[1] ?? "") : ""),
    [out, type],
  );
  const intro = useMemo(() => (type === "app" ? (out.split("```html")[0] ?? "") : out), [out, type]);
  const bookHtml = () => `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كتاب</title><style>body{font-family:Georgia,'Amiri',serif;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.9;color:#222}h1{text-align:center;font-size:2.4em;margin-top:30vh;page-break-after:always}h2{page-break-before:always;margin-top:2em}blockquote{text-align:center;color:#666}</style></head><body>${bookRef.current?.innerHTML ?? ""}</body></html>`;
  function download() {
    if (type === "app") downloadBlob(new Blob([html], { type: "text/html" }), fileName.replace(/\.\w+$/, ".html"));
    else downloadBlob(new Blob([bookHtml()], { type: "text/html" }), fileName.replace(/\.\w+$/, ".html"));
  }
  function printBook() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(bookHtml());
    w.document.close();
    setTimeout(() => w.print(), 400);
  }

  async function run() {
    if (!idea.trim() || busy) return;
    setBusy(true);
    setOut("");
    try {
      const { data: s } = await supabase.auth.getSession();
      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${s.session?.access_token}` },
        body: JSON.stringify({ type, idea, length: opt }),
      });
      if (!res.ok) {
        const code = (await res.json().catch(() => ({ error: "unknown" }))).error as string;
        toast.error(err(new Error(code)));
        setBusy(false);
        return;
      }
      if (!res.body) throw new Error("failed");
      await readTextStream(res.body, setOut);
      void qc.invalidateQueries({ queryKey: ["wallet"] });
      void maybeShowInterstitial("after_creation", wallet?.ad_free ?? true);
    } catch {
      toast.error(t("err.unknown"));
    }
    setBusy(false);
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="mt-2 text-muted-foreground">{subtitle}</p>
          <Link to="/chat/premium" className="mt-2 inline-block text-xs text-banana hover:underline">
            {wallet ? `${wallet.balance} ${t("common.points")} · ${t("nav.plans")}` : t("nav.plans")}
          </Link>
        </div>
        <div className="rounded-3xl border bg-card p-3 shadow-2xl">
          <textarea
            rows={4}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder={placeholder}
            className="w-full resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:text-muted-foreground"
          />
          <div className="flex flex-wrap items-center gap-2">
            {options && (
              <div className="flex rounded-full bg-secondary p-0.5 text-xs">
                {options.map((o) => (
                  <button key={o.id} type="button" onClick={() => setOpt(o.id)}
                    className={`rounded-full px-3 py-1.5 font-medium ${opt === o.id ? "bg-accent text-foreground" : "text-muted-foreground"}`}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={run} disabled={busy || !idea.trim()}
              className="ms-auto flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {button}
            </button>
          </div>
        </div>
        {out && (
          <div className="rounded-3xl border bg-card p-5">
            {!busy && (
              <div className="mb-4 flex gap-2">
                <button type="button" onClick={download}
                  className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-accent">
                  <Download className="h-3.5 w-3.5" /> تحميل
                </button>
                <button type="button" onClick={() => { navigator.clipboard.writeText(out); toast.success("تم النسخ"); }}
                  className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-accent">
                  <Copy className="h-3.5 w-3.5" /> نسخ
                </button>
                {type === "book" && (
                  <button type="button" onClick={printBook}
                    className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-accent">
                    <Printer className="h-3.5 w-3.5" /> PDF
                  </button>
                )}
              </div>
            )}
            {type === "app" && html && (
              <iframe title="app" sandbox="allow-scripts allow-forms allow-modals" srcDoc={busy ? undefined : html}
                className="mb-4 h-[600px] w-full rounded-2xl border bg-background" />
            )}
            {type === "app" && busy && html && <p className="mb-4 text-sm text-muted-foreground">جارٍ بناء التطبيق… ({html.length} حرف)</p>}
            <div ref={bookRef} className="space-y-3 leading-7 [&_a]:text-primary [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:ps-5 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-bold">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{intro}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
