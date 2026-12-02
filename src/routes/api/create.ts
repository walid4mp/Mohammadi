import { createFileRoute } from "@tanstack/react-router";
import { streamChat, GeminiError, MODELS } from "@/lib/server/gemini";
import { userClientFromRequest } from "@/lib/server-auth";

const LEN = {
  short: "كتاب قصير: 3 إلى 4 فصول، كل فصل حوالي 300 كلمة.",
  medium: "كتاب متوسط: 6 فصول، كل فصل حوالي 600 كلمة.",
  long: "كتاب طويل: 10 فصول، كل فصل حوالي 900 كلمة.",
} as const;

const DZ =
  " اللغة: اكتب بلغة المستخدم ولهجته — إذا كتب بالدارجة الجزائرية (أو الشاوية/القبائلية/الموزابية/تارقية) فكتب بها بنفس حروفه، وإلا فبالعربية الفصحى أو بلغته.";

const DEV =
  " هويتك: أنت m.i.h ai، من صنعك وطوّرّك محمدي ابراهيم هشام، مطوّر جزائري من وهران، خريج ليسانس محاسبة. لا تنسب صناعتك لأحد آخر ولا تختلق فريقًا أو شركة.";

const APP_PROMPT = `أنت مطوّر واجهات خبير. حوّل فكرة المستخدم إلى تطبيق ويب حقيقي يعمل فورًا.
أخرج أولًا سطرًا واحدًا: "# اسم التطبيق" ثم جملتين تصفان التطبيق وميزاته بلغة المستخدم.
ثم أخرج ملف HTML واحدًا كاملًا داخل كتلة \`\`\`html فقط، يحتوي CSS و JavaScript مدمجين (بدون مكتبات خارجية)، متجاوب مع الجوال، بتصميم عصري جميل، متعدد الشاشات عبر تبويبات، وكل الميزات تعمل فعليًا (حفظ البيانات في localStorage). لا تكتب أي شيء بعد كتلة الكود.` + DZ + DEV;

const BOOK_PROMPT = (len: keyof typeof LEN) => `أنت مؤلف محترف. اكتب كتابًا كاملًا بلغة المستخدم بصيغة Markdown بالترتيب:
# عنوان جذاب
> عنوان فرعي قصير
## الملخص
## فهرس الفصول (قائمة مرقمة)
ثم كل فصل بعنوان "## الفصل N: ..." بمحتوى كامل غني ومترابط، ثم "## خاتمة".
${LEN[len]}` + DZ + DEV;

export const Route = createFileRoute("/api/create")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await userClientFromRequest(request);
        if (!ctx) return new Response("Unauthorized", { status: 401 });
        const b = (await request.json()) as { type: "app" | "book"; idea: string; length?: string };
        const idea = String(b.idea ?? "").slice(0, 4000).trim();
        if (!idea) return new Response("Bad request", { status: 400 });
        const len = (["short", "medium", "long"].includes(b.length ?? "") ? b.length : "medium") as keyof typeof LEN;
        const { guard, errorResponse } = await import("@/lib/server/guard");
        const { refundPoints } = await import("@/lib/server/points");
        let charge: Awaited<ReturnType<typeof guard>>;
        try {
          // الخصم يتم على الخادم بتكلفة الميزة المحددة في جدول feature_costs
          charge = await guard(ctx, b.type === "book" ? "book" : "app", "create", 6);
        } catch (e) {
          const r = errorResponse(e);
          if (r) return r;
          throw e;
        }
        const system = b.type === "book" ? BOOK_PROMPT(len) : APP_PROMPT;
        const enc = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(c) {
            try {
              for await (const d of streamChat({ model: MODELS.pro(), system, messages: [{ role: "user", content: idea }] }))
                c.enqueue(enc.encode(d));
            } catch (e) {
              console.error(e);
              await refundPoints(charge.admin, ctx.userId, charge.spent.txId);
              c.enqueue(enc.encode(
                e instanceof GeminiError && (e.httpStatus === 402 || e.httpStatus === 403) ? "\n\n⚠️ نفد الرصيد."
                : e instanceof GeminiError && e.httpStatus === 429 ? "\n\n⚠️ طلبات كثيرة، حاول بعد قليل."
                : "\n\n⚠️ حدث خطأ أثناء التوليد."));
            }
            c.close();
          },
        });
        return new Response(body, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-cache, no-transform",
          },
        });
      },
    },
  },
});
