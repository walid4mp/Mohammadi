import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GeminiError, generateImage, startVideoJob, pollVideoJob } from "@/lib/server/gemini";

function friendly(e: unknown): never {
  if (e instanceof GeminiError && (e.httpStatus === 402 || e.httpStatus === 403)) throw new Error("ai_credit_exhausted");
  if (e instanceof GeminiError && e.httpStatus === 429) throw new Error("rate_limited");
  throw e;
}

// أخطاء النقاط تُرمى كرموز (insufficient_points …) وتترجمها الواجهة حسب اللغة.
async function charged<T>(
  context: { supabase: unknown; userId: string },
  feature: string,
  bucket: string,
  rate: number,
  work: (g: import("@/lib/server/guard").Guarded) => Promise<T>,
  opts?: { maxVideoSeconds?: number },
): Promise<T> {
  const { guard } = await import("@/lib/server/guard");
  const { refundPoints, PointsError } = await import("@/lib/server/points");
  let g: Awaited<ReturnType<typeof guard>>;
  try {
    g = await guard(context, feature, bucket, rate, opts);
  } catch (e) {
    if (e instanceof PointsError) throw new Error(e.code);
    throw e;
  }
  try {
    return await work(g);
  } catch (e) {
    await refundPoints(g.admin, context.userId, g.spent.txId);
    throw e;
  }
}

const TEN_YEARS = 60 * 60 * 24 * 365 * 10;

async function storeMedia(userId: string, bytes: Uint8Array, ext: string, type: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const up = await supabaseAdmin.storage.from("media").upload(path, bytes, { contentType: type });
  if (up.error) throw new Error(up.error.message);
  const s = await supabaseAdmin.storage.from("media").createSignedUrl(path, TEN_YEARS);
  if (s.error) throw new Error(s.error.message);
  return s.data.signedUrl;
}

export const createImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { threadId: string; prompt: string }) => d)
  .handler(async ({ data, context }) => charged(context, "image", "image", 6, async () => {
    const img = await generateImage(data.prompt).catch(friendly);
    const url = await storeMedia(context.userId, img.bytes, img.mime.includes("jpeg") ? "jpg" : "png", img.mime);
    const { error } = await context.supabase.from("messages").insert({
      thread_id: data.threadId,
      user_id: context.userId,
      role: "assistant",
      kind: "image",
      content: data.prompt,
      media_url: url,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  }));

export const startVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { threadId: string; prompt: string; duration: 5 | 10; aspect: "16:9" | "9:16" }) => ({
    ...d,
    duration: d.duration === 10 ? 10 : 5,
    aspect: d.aspect === "9:16" ? ("9:16" as const) : ("16:9" as const),
  }))
  .handler(async ({ data, context }) => {
    const { videoFeature } = await import("@/lib/server/points");
    return charged(context, videoFeature(data.duration), "video", 4, async (g) => {
    const jobId = await startVideoJob({ prompt: data.prompt, aspect: data.aspect, seconds: data.duration }).catch(friendly);
    const job = { id: jobId };
    const { error } = await context.supabase.from("messages").insert({
      thread_id: data.threadId,
      user_id: context.userId,
      role: "assistant",
      kind: "video",
      content: data.prompt,
      job_id: job.id,
      status: "pending",
    });
    if (error) throw new Error(error.message);
    // نربط الخصم بالمهمة لاسترداد النقاط تلقائياً إن فشل التوليد لاحقاً
    if (g.spent.txId != null) await g.admin.from("job_charges").insert({ job_id: job.id, user_id: context.userId, tx_id: g.spent.txId });
    return { ok: true };
    }, { maxVideoSeconds: data.duration });
  });

export const checkVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { messageId: string }) => d)
  .handler(async ({ data, context }) => {
    const { data: msg } = await context.supabase
      .from("messages")
      .select("id, job_id, status")
      .eq("id", data.messageId)
      .maybeSingle();
    if (!msg?.job_id || msg.status !== "pending") return { status: msg?.status ?? "missing" };
    const v = await pollVideoJob(msg.job_id).catch((e) => {
      console.error("video poll", e);
      return { status: "pending" } as const;
    });
    if (v.status === "completed") {
      const url = await storeMedia(context.userId, v.bytes, "mp4", v.mime);
      await context.supabase
        .from("messages")
        .update({ status: "done", media_url: url })
        .eq("id", msg.id);
      return { status: "done" };
    }
    if (v.status === "failed") {
      await context.supabase.from("messages").update({ status: "failed" }).eq("id", msg.id);
      try {
        const { adminDb } = await import("@/lib/server/db");
        const { refundPoints } = await import("@/lib/server/points");
        const admin = await adminDb();
        const { data: ch } = await admin.from("job_charges").select("tx_id").eq("job_id", msg.job_id).eq("user_id", context.userId).maybeSingle();
        if (ch) await refundPoints(admin, context.userId, Number(ch.tx_id));
      } catch (e) {
        console.error("video refund failed", e);
      }
      return { status: "failed" };
    }
    return { status: "pending" };
  });
