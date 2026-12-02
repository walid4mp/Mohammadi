import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { memo, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Loader2, Download, Volume2, Square } from "lucide-react";
import { speak, stopSpeak } from "@/lib/voice";
import { downloadUrl } from "@/lib/download";
import { readTextStream } from "@/lib/stream-text";
import { supabase } from "@/integrations/supabase/client";
import { Composer } from "@/components/Composer";
import { messagesQuery, PENDING_KEY, type Engine, type Mode, type Pending, type VideoOpts } from "@/lib/chat-data";
import { createImage, startVideo, checkVideo } from "@/lib/media.functions";
import { useI18n } from "@/lib/i18n";
import { maybeShowInterstitial } from "@/lib/native/ads";
import { walletQuery } from "@/lib/platform-data";
import { AdBanner } from "@/components/AdBanner";

export const Route = createFileRoute("/_authenticated/chat/$threadId")({
  component: ThreadPage,
});

const REMARK_PLUGINS = [remarkGfm];

function ThreadPage() {
  const { threadId } = Route.useParams();
  return <Thread key={threadId} threadId={threadId} />;
}

function Thread({ threadId }: { threadId: string }) {
  const qc = useQueryClient();
  const { err } = useI18n();
  const { data: wallet } = useQuery(walletQuery);
  const { data: messages = [] } = useQuery(messagesQuery(threadId));
  const [busy, setBusy] = useState<null | Mode>(null);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const started = useRef(false);

  const refresh = () => qc.invalidateQueries({ queryKey: ["messages", threadId] });

  // Never keep reading a reply after leaving its conversation.
  useEffect(() => () => stopSpeak(), [threadId]);

  async function send(text: string, mode: Mode, engine: Engine, video?: VideoOpts) {
    setBusy(mode);
    setOptimistic(text);
    followOutput.current = true;
    const { data: saved, error } = await supabase
      .from("messages")
      .insert({ thread_id: threadId, role: "user", kind: "text", content: text })
      .select()
      .single();
    if (error) {
      toast.error("تعذّر حفظ الرسالة");
      setBusy(null);
      setOptimistic(null);
      return;
    }

    // Put the saved message in the cache immediately instead of waiting for a refetch.
    qc.setQueryData(messagesQuery(threadId).queryKey, (old: typeof messages | undefined) => [
      ...(old ?? []),
      saved,
    ]);
    setOptimistic(null);

    try {
      if (mode === "chat") {
        const { data: s } = await supabase.auth.getSession();
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${s.session?.access_token}`,
          },
          body: JSON.stringify({ threadId, engine }),
        });
        if (!res.ok) {
          const code = (await res.json().catch(() => ({ error: "unknown" }))).error as string;
          throw new Error(code);
        }
        if (!res.body) throw new Error("chat failed");
        setStreaming("");
        await readTextStream(res.body, setStreaming);
      } else if (mode === "image") {
        await createImage({ data: { threadId, prompt: text } });
      } else {
        await startVideo({
          data: {
            threadId,
            prompt: text,
            duration: video?.duration ?? 5,
            aspect: video?.aspect ?? "16:9",
          },
        });
      }
    } catch (e) {
      console.error(e);
      toast.error(err(e));
    }
    void qc.invalidateQueries({ queryKey: ["wallet"] });
    if (mode !== "chat") void maybeShowInterstitial("after_creation", wallet?.ad_free ?? true);
    await refresh();
    setStreaming(null);
    setBusy(null);
    void qc.invalidateQueries({ queryKey: ["threads"] });
  }

  // Pick up the first message from the new-chat screen.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Pending;
    if (p.threadId !== threadId) return;
    sessionStorage.removeItem(PENDING_KEY);
    void send(p.text, p.mode, p.engine, p.video);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  // Poll pending videos in parallel and check immediately after one appears.
  const pendingVideos = messages.filter((m) => m.kind === "video" && m.status === "pending");
  const pendingKey = pendingVideos.map((m) => m.id).join(",");
  useEffect(() => {
    if (!pendingVideos.length) return;
    let disposed = false;
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const statuses = await Promise.all(
          pendingVideos.map(async (m) => {
            try {
              return (await checkVideo({ data: { messageId: m.id } })).status;
            } catch (e) {
              console.error(e);
              return null;
            }
          }),
        );
        if (!disposed && statuses.some((status) => status && status !== "pending")) await refresh();
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), 6000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey, threadId]);

  useEffect(() => {
    if (!followOutput.current) return;
    endRef.current?.scrollIntoView({ behavior: streaming === null ? "smooth" : "auto", block: "end" });
  }, [messages.length, streaming, optimistic]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AdBanner placement="chat" />
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          followOutput.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="flex-1 overflow-y-auto overscroll-contain px-4 py-6"
      >
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.map((m) =>
            m.role === "user" ? (
              <UserBubble key={m.id} text={m.content} />
            ) : (
              <div key={m.id} className="flex gap-3">
                <Avatar />
                <div className="min-w-0 flex-1">
                  {m.kind === "text" && (
                    <>
                      <Md text={m.content} />
                      <SpeakBtn text={m.content} />
                    </>
                  )}
                  {m.kind === "image" && m.media_url && (
                    <a href={m.media_url} target="_blank" rel="noreferrer">
                      <img
                        src={m.media_url}
                        alt={m.content}
                        loading="lazy"
                        decoding="async"
                        className="max-h-[480px] rounded-2xl border"
                      />
                    </a>
                  )}
                  {m.kind === "video" &&
                    (m.status === "pending" ? (
                      <Working label="جارٍ توليد الفيديو… قد يستغرق دقيقة أو اثنتين" />
                    ) : m.status === "failed" ? (
                      <p className="text-destructive">تعذّر توليد الفيديو.</p>
                    ) : (
                      m.media_url && (
                        <div className="space-y-2">
                          <video
                            src={m.media_url}
                            controls
                            playsInline
                            preload="metadata"
                            className="max-h-[560px] max-w-full rounded-2xl border"
                          />
                          <DownloadBtn url={m.media_url} name="mih-video.mp4" />
                        </div>
                      )
                    ))}
                </div>
              </div>
            ),
          )}
          {optimistic && <UserBubble text={optimistic} />}
          {busy && (
            <div className="flex gap-3">
              <Avatar />
              <div className="min-w-0 flex-1">
                {streaming ? (
                  <Md text={streaming} />
                ) : (
                  <Working
                    label={busy === "image" ? "جارٍ رسم الصورة…" : busy === "video" ? "جارٍ إرسال طلب الفيديو…" : "يفكّر…"}
                  />
                )}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>
      <div className="px-3 pb-4">
        <div className="mx-auto max-w-3xl">
          <Composer onSend={send} busy={!!busy} />
        </div>
      </div>
    </div>
  );
}

const UserBubble = memo(function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-ss-md bg-bubble px-4 py-2.5 text-bubble-foreground">
        {text}
      </div>
    </div>
  );
});

function Avatar() {
  return (
    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border bg-card font-display text-sm font-bold text-primary">
      m
    </div>
  );
}

function Working({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 pt-1 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-primary" /> {label}
    </div>
  );
}

const Md = memo(function Md({ text }: { text: string }) {
  return (
    <div className="space-y-3 leading-7 [&_a]:text-primary [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:ps-5 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS}>{text}</ReactMarkdown>
    </div>
  );
});

function DownloadBtn({ url, name }: { url: string; name: string }) {
  return (
    <button
      type="button"
      onClick={() => downloadUrl(url, name).catch(() => toast.error("تعذّر التحميل"))}
      className="flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-accent"
    >
      <Download className="h-3.5 w-3.5" /> تحميل
    </button>
  );
}

const SpeakBtn = memo(function SpeakBtn({ text }: { text: string }) {
  const [on, setOn] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <button
      type="button"
      aria-label={on ? "إيقاف" : "استمع"}
      onClick={() => {
        if (on) {
          stopSpeak();
          setOn(false);
          return;
        }
        if (!speak(text, () => {
          if (mounted.current) setOn(false);
        })) {
          toast.error("المتصفح لا يدعم الصوت");
          return;
        }
        setOn(true);
      }}
      className="mt-2 flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-accent"
    >
      {on ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-banana" />}
      {on ? "إيقاف" : "استمع للمساعدة"}
    </button>
  );
});
