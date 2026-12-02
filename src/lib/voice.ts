export function chunkSpeech(text: string, maxLength = 180): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!؟?]+[.!؟?]?/g) ?? [clean];
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    let piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > maxLength && current) {
      chunks.push(current);
      current = "";
    }
    while (piece.length > maxLength) {
      const space = piece.lastIndexOf(" ", maxLength);
      const cut = space > maxLength / 2 ? space : maxLength;
      chunks.push(piece.slice(0, cut).trim());
      piece = piece.slice(cut).trim();
    }
    const candidate = current ? `${current} ${piece}` : piece;
    if (current && candidate.length > maxLength) {
      chunks.push(current);
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

let speechVersion = 0;
let activeSpeechEnd: (() => void) | null = null;

function finishActiveSpeech() {
  const callback = activeSpeechEnd;
  activeSpeechEnd = null;
  callback?.();
}

export function speak(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  const s = window.speechSynthesis;
  // Stop the previous reply and reset its button before starting another one.
  stopSpeak();
  const clean = text.replace(/```[\s\S]*?```/g, "").replace(/[#*_`>|-]/g, " ");
  const chunks = chunkSpeech(clean);
  if (!chunks.length) return false;
  const ar = /[\u0600-\u06FF]/.test(clean);
  const voices = s.getVoices().filter((v) => v.lang.startsWith(ar ? "ar" : "en"));
  const female = voices.find((v) => /female|woman|zira|salma|laila|hoda|zeina|samantha/i.test(v.name)) ?? voices[0];
  const version = ++speechVersion;
  activeSpeechEnd = onEnd ?? null;
  const complete = () => {
    if (version !== speechVersion) return;
    activeSpeechEnd = null;
    onEnd?.();
  };

  chunks.forEach((chunk, index) => {
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = ar ? "ar-SA" : "en-US";
    if (female) u.voice = female;
    u.pitch = 1.15;
    u.rate = 1.05;
    if (index === chunks.length - 1) {
      u.onend = complete;
      u.onerror = complete;
    }
    s.speak(u);
  });
  return true;
}
export function stopSpeak() {
  speechVersion++;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  finishActiveSpeech();
}

// ---- Dictation (speech -> text) ----

type AnyRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
};

function getRecognitionCtor(): (new () => AnyRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w["SpeechRecognition"] ?? w["webkitSpeechRecognition"] ?? null) as
    | (new () => AnyRecognition)
    | null;
}

export function dictationSupported() {
  return getRecognitionCtor() !== null;
}

/**
 * Start dictation immediately, keep finalized text across browser restarts, and
 * return a stop function. Silence/network endings restart automatically.
 */
export function startDictation(opts: {
  onText: (finalText: string, interimText: string) => void;
  onError?: (message: string, code: string) => void;
  onEnd?: () => void;
}): (() => void) | null {
  const Ctor = getRecognitionCtor();
  if (!Ctor) return null;

  let recognition: AnyRecognition | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let finalText = "";
  let stopped = false;
  let fatal = false;
  let finished = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    opts.onEnd?.();
  };

  const start = (): boolean => {
    const rec = new Ctor();
    recognition = rec;
    rec.lang = "ar-DZ";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e: any) => {
      let interim = "";
      const results = e?.results;
      const firstChanged = typeof e?.resultIndex === "number" ? e.resultIndex : 0;
      for (let i = firstChanged; i < (results?.length ?? 0); i++) {
        const result = results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalText += transcript;
        else interim += transcript;
      }
      opts.onText(finalText, interim);
    };

    rec.onerror = (e: any) => {
      const code = String(e?.error ?? "unknown");
      // These are recoverable; onend will open a fresh recognition session.
      if (code === "no-speech" || code === "aborted" || code === "network") return;
      fatal = true;
      const denied = code === "not-allowed" || code === "service-not-allowed";
      opts.onError?.(denied ? "أذن للمتصفح باستخدام الميكروفون" : "تعذر تشغيل الميكروفون", code);
      finish();
    };

    rec.onend = () => {
      if (stopped || fatal) {
        finish();
        return;
      }
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (stopped || fatal) return;
        if (!start()) {
          fatal = true;
          opts.onError?.("تعذر تشغيل الميكروفون", "restart-failed");
          finish();
        }
      }, 120);
    };

    try {
      rec.start();
      return true;
    } catch {
      return false;
    }
  };

  if (!start()) return null;

  return () => {
    stopped = true;
    if (restartTimer !== null) clearTimeout(restartTimer);
    try {
      recognition?.stop();
    } catch {
      /* ignore */
    }
    finish();
  };
}
