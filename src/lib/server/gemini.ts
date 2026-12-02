// Google AI Studio (Gemini API) client — plain fetch, no SDK, server-side only.
// Key: GEMINI_API_KEY (https://aistudio.google.com/api-keys). Never exposed to the browser.

const BASE = "https://generativelanguage.googleapis.com";
const INTERACTIONS_REVISION = "2026-05-20";

export class GeminiError extends Error {
  httpStatus: number;
  constructor(httpStatus: number, message: string) {
    super(message);
    this.httpStatus = httpStatus;
    this.name = "GeminiError";
  }
}

export const MODELS = {
  fast: () => process.env["GEMINI_MODEL_FAST"] || "gemini-3.8-flash",
  pro: () => process.env["GEMINI_MODEL_PRO"] || "gemini-4-argon",
  image: () => process.env["GEMINI_IMAGE_MODEL"] || "gemini-3-pro-image",
  video: () => process.env["GEMINI_VIDEO_MODEL"] || "gemini-omni-1.1-flash",
};

function key(): string {
  const k = process.env["GEMINI_API_KEY"];
  if (!k) throw new GeminiError(500, "GEMINI_API_KEY is not configured");
  return k;
}

const headers = (extra: Record<string, string> = {}) => ({
  "x-goog-api-key": key(),
  "content-type": "application/json",
  ...extra,
});

async function fail(res: Response): Promise<never> {
  let msg = res.statusText;
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    msg = j.error?.message ?? msg;
  } catch { /* keep statusText */ }
  throw new GeminiError(res.status, msg);
}

export type ChatMsg = { role: "user" | "assistant"; content: string };

/** Streams text deltas from generateContent (SSE). */
export async function* streamChat(opts: { model: string; system: string; messages: ChatMsg[] }): AsyncGenerator<string> {
  const res = await fetch(`${BASE}/v1beta/models/${opts.model}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.system }] },
      contents: opts.messages
        .filter((m) => m.content.trim())
        .map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }] })),
    }),
  });
  if (!res.ok || !res.body) return fail(res);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      yield* extractText(payload);
    }
  }
  const tail = buf.trim();
  if (tail.startsWith("data:")) yield* extractText(tail.slice(5).trim());
}

function* extractText(payload: string): Generator<string> {
  let j: { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  try { j = JSON.parse(payload); } catch { return; }
  for (const p of j.candidates?.[0]?.content?.parts ?? []) if (p.text && !p.thought) yield p.text;
}

/** Text-to-image. Returns raw bytes + mime type. */
export async function generateImage(prompt: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await fetch(`${BASE}/v1beta/models/${MODELS.image()}:generateContent`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    }),
  });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as {
    candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string }; inline_data?: { data?: string; mime_type?: string } }[] } }[];
  };
  for (const p of j.candidates?.[0]?.content?.parts ?? []) {
    const d = p.inlineData?.data ?? p.inline_data?.data;
    if (d) return { bytes: Uint8Array.from(Buffer.from(d, "base64")), mime: p.inlineData?.mimeType ?? p.inline_data?.mime_type ?? "image/png" };
  }
  throw new GeminiError(422, "no image returned");
}

/** Starts a background video job (Interactions API). Returns the interaction id. */
export async function startVideoJob(opts: { prompt: string; aspect: "16:9" | "9:16"; seconds: number }): Promise<string> {
  const res = await fetch(`${BASE}/v1beta/interactions`, {
    method: "POST",
    headers: headers({ "api-revision": INTERACTIONS_REVISION }),
    body: JSON.stringify({
      model: MODELS.video(),
      // The API documents no duration parameter for generation; length is steered through the prompt.
      input: `${opts.prompt}\n\n(Target clip length: about ${opts.seconds} seconds.)`,
      response_format: { type: "video", aspect_ratio: opts.aspect, resolution: "720p" },
      background: true,
      store: true,
    }),
  });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { id?: string };
  if (!j.id) throw new GeminiError(502, "no interaction id");
  return j.id;
}

export type VideoPoll =
  | { status: "pending" }
  | { status: "failed" }
  | { status: "completed"; bytes: Uint8Array; mime: string };

/** Finds the video part anywhere inside an interaction payload. */
export function findVideo(node: unknown): { data?: string; uri?: string } | null {
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  if (o["type"] === "video" && (typeof o["data"] === "string" || typeof o["uri"] === "string"))
    return { ...(typeof o["data"] === "string" ? { data: o["data"] } : {}), ...(typeof o["uri"] === "string" ? { uri: o["uri"] } : {}) };
  for (const v of Object.values(o)) {
    const r = findVideo(v);
    if (r) return r;
  }
  return null;
}

export async function pollVideoJob(id: string): Promise<VideoPoll> {
  const res = await fetch(`${BASE}/v1beta/interactions/${encodeURIComponent(id)}`, {
    headers: headers({ "api-revision": INTERACTIONS_REVISION }),
  });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { status?: string };
  if (j.status === "failed" || j.status === "cancelled") return { status: "failed" };
  if (j.status !== "completed") return { status: "pending" };
  const v = findVideo(j);
  if (!v) return { status: "failed" };
  if (v.data) return { status: "completed", bytes: Uint8Array.from(Buffer.from(v.data, "base64")), mime: "video/mp4" };
  const m = /files\/([^/:?]+)/.exec(v.uri ?? "");
  if (!m) return { status: "failed" };
  const dl = await fetch(`${BASE}/v1beta/files/${m[1]}:download?alt=media`, { headers: { "x-goog-api-key": key() } });
  if (!dl.ok) return fail(dl);
  return { status: "completed", bytes: new Uint8Array(await dl.arrayBuffer()), mime: dl.headers.get("content-type") || "video/mp4" };
}
