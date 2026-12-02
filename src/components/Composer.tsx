import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageSquare, Image as ImageIcon, Clapperboard, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { dictationSupported, startDictation } from "@/lib/voice";
import { MicHelpDialog } from "@/components/MicHelpDialog";
import {
  markMicExplained,
  shouldExplainMic,
  type MicState,
} from "@/lib/mic-permission";
import type { Engine, Mode, VideoOpts } from "@/lib/chat-data";

const modes: { id: Mode; label: string; icon: typeof ImageIcon; on: string }[] = [
  { id: "chat", label: "دردشة", icon: MessageSquare, on: "bg-primary text-primary-foreground" },
  { id: "image", label: "صورة Banana", icon: ImageIcon, on: "bg-banana text-banana-foreground" },
  { id: "video", label: "فيديو", icon: Clapperboard, on: "bg-reel text-primary-foreground" },
];

const placeholders: Record<Mode, string> = {
  chat: "اسأل m.i.h ai أي شيء…",
  image: "صف الصورة التي تريدها…",
  video: "صف مشهد الفيديو…",
};

export function Composer({
  onSend,
  busy,
}: {
  onSend: (text: string, mode: Mode, engine: Engine, video: VideoOpts) => void;
  busy: boolean;
}) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("chat");
  const [engine, setEngine] = useState<Engine>("gpt");
  const [video, setVideo] = useState<VideoOpts>({ duration: 5, aspect: "16:9" });
  const ref = useRef<HTMLTextAreaElement>(null);
  const [listening, setListening] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const baseRef = useRef("");
  const canDictate = useRef(typeof window !== "undefined" && dictationSupported());

  useEffect(() => {
    if (!busy) ref.current?.focus();
  }, [busy, mode]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => () => stopRef.current?.(), []);

  const [micHelp, setMicHelp] = useState<{ open: boolean; state: MicState }>({
    open: false,
    state: "prompt",
  });

  function beginDictation() {
    baseRef.current = text ? text.replace(/\s+$/, "") + " " : "";
    const stop = startDictation({
      onText: (finalText, interimText) =>
        setText(baseRef.current + finalText + interimText),
      onError: (m, code) => {
        if (code === "not-allowed" || code === "service-not-allowed") {
          setMicHelp({ open: true, state: "denied" });
        } else {
          toast.error(m);
        }
      },
      onEnd: () => {
        setListening(false);
        stopRef.current = null;
        setText((t) => t.replace(/\s+$/, ""));
      },
    });
    if (!stop) {
      toast.error("تعذر تشغيل الميكروفون");
      return;
    }
    stopRef.current = stop;
    setListening(true);
  }

  function toggleMic() {
    if (listening) {
      stopRef.current?.();
      return;
    }
    if (!canDictate.current) {
      toast.error("متصفحك لا يدعم الإدخال الصوتي، جرّب Chrome");
      return;
    }
    if (shouldExplainMic()) {
      markMicExplained();
      setMicHelp({ open: true, state: "prompt" });
      return;
    }
    // Start now; recognition errors still open the blocked-mic help when needed.
    beginDictation();
  }

  function send() {
    const t = text.trim();
    if (!t || busy) return;
    stopRef.current?.();
    onSend(t, mode, engine, video);
    setText("");
  }

  return (
    <div className="rounded-3xl border bg-card p-2 shadow-2xl">
      <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2">
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
              mode === m.id ? m.on : "bg-secondary text-muted-foreground hover:text-foreground"
            }`}
          >
            <m.icon className="h-3.5 w-3.5" />
            {m.label}
          </button>
        ))}
        {mode === "chat" && (
          <div className="ms-auto flex rounded-full bg-secondary p-0.5 text-xs" dir="ltr">
            {(["gpt", "gemini", "grok", "claude"] as Engine[]).map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setEngine(e)}
                className={`rounded-full px-2.5 py-1 font-medium ${
                  engine === e ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {e === "gpt" ? "GPT" : e === "gemini" ? "Gemini" : e === "grok" ? "Grok" : "Claude"}
              </button>
            ))}
          </div>
        )}
        {mode === "video" && (
          <div className="ms-auto flex gap-1.5 text-xs" dir="ltr">
            <div className="flex rounded-full bg-secondary p-0.5">
              {([5, 10] as const).map((d) => (
                <button key={d} type="button" onClick={() => setVideo((v) => ({ ...v, duration: d }))}
                  className={`rounded-full px-2.5 py-1 font-medium ${video.duration === d ? "bg-accent text-foreground" : "text-muted-foreground"}`}>
                  {d}s
                </button>
              ))}
            </div>
            <div className="flex rounded-full bg-secondary p-0.5">
              {(["16:9", "9:16"] as const).map((a) => (
                <button key={a} type="button" onClick={() => setVideo((v) => ({ ...v, aspect: a }))}
                  className={`rounded-full px-2.5 py-1 font-medium ${video.aspect === a ? "bg-accent text-foreground" : "text-muted-foreground"}`}>
                  {a}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={placeholders[mode]}
          className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-base outline-none placeholder:text-muted-foreground"
        />
        <button
          type="button"
          onClick={toggleMic}
          aria-label={listening ? "إيقاف الصوت" : "تحدث بصوتك"}
          title={listening ? "إيقاف الصوت" : "تحدث بصوتك"}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border transition ${
            listening
              ? "animate-pulse border-destructive bg-destructive text-destructive-foreground"
              : "border-border bg-secondary text-muted-foreground hover:text-foreground"
          }`}
        >
          {listening ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={send}
          disabled={busy || !text.trim()}
          aria-label="إرسال"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-40"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      </div>
      {listening && (
        <p className="px-3 pt-2 text-center text-xs text-muted-foreground">
          أستمع إليك… تحدث الآن، واضغط المربع للإيقاف
        </p>
      )}
      <MicHelpDialog
        open={micHelp.open}
        state={micHelp.state}
        onClose={() => setMicHelp((h) => ({ ...h, open: false }))}
        onRetry={() => {
          setMicHelp((h) => ({ ...h, open: false }));
          beginDictation();
        }}
      />
    </div>
  );
}
