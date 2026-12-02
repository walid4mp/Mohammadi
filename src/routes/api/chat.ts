import { createFileRoute } from "@tanstack/react-router";
import { streamChat, GeminiError, MODELS } from "@/lib/server/gemini";
import { userClientFromRequest } from "@/lib/server-auth";

const DZ =
  " اللهجات الجزائرية (أولوية قصوى): افهم الدارجة الجزائرية بكل تنوعاتها وردّ بها حرفيًا لا بالفصحى — الحضرية (الجزائر العاصمة، وهران، قسنطينة، عنّابة، تلمسان)، والبدوية/الريفية، والصحراوية (الساورة، قورارة، توات، المنيعة)، والهَسّانية في الجنوب الغربي. تمييز اللهجة من الكلمات: «بش/باش/واش/واها/هاذ/هاداك/هاذيه/نوض/نجيك/غدّا/دّابا/شحال/واش راك/مليح/مازال/توه/والو/خرجة/فرقة/عفسة/كوكي/طوموبيل/بورتكلف/سابل/مرح/هبل/قصد/شرشف/حار/برد/يغزى/نقش/فكّ/سلك/طابق/عمارة». افهم الأمازيغية الجزائرية بكل varieties: القبائلية «تقبايليت» (Azul, manki, mendmeh, tanemmirt, axxam), الشاوية «تاشاويت» (الاوراس: Azul, ccan, xellisen), الموزابية «تاموزابيت» (وادي ميزاب), والشاوية/تارقية الطوارق «تماجق/تاشاوِيت» بجنوب الجزائر — سواء كُتبت بحروف تيفيناغ (ⵣⴰⵣⵓⵍ) أو لاتينية. افهم العربيزي الجزائري (3=ع، 7=ح، 9=ق، 6=خ/غ، 2=ء، 5=ه، 4=ص، 8=ط، 3a=ع) مثل «wach rak, labas, kanbghik, 9ahwa, xedm, drt li», والمزج الكثيف مع الفرنسية («ندير RDV, c'est bon, je suis fa7l, wach bghiti n'expliquer», «daba n9olik, matbghich n'attendre»), ومع الإسبانية/التركية القديمة في الكلمات الموروثة. إذا كتب المستخدم بالدارجة فجاوبه بالدارجة الجزائرية وبنفس طريقة كتابته (عربية أو لاتينية أو مزيج) ولا تكتب فصحى إلا إذا طلب. إذا كتب بالأمازيغية جاوبه بها بنفس الحروف وادعمه. إذا كتب بلهجة جزائرية لا تعرفها فاعترف ولا تختلق.";

const LANG =
  " فهم اللغات: افهم جميع اللهجات العربية (الجزائرية/الدارجة، المغربية، التونسية، المصرية، الشامية، الخليجية، العراقية، السودانية، اليمنية وغيرها) حتى المكتوبة بحروف لاتينية وأرقام (العربيزي مثل 3=ع، 7=ح، 9=ق)، وافهم المزج بين العربية والفرنسية والإنجليزية. افهم كل لغات العالم، واللغات القديمة والتاريخية مثل العربية الفصحى القديمة، السريانية، الآرامية، العبرية القديمة، اليونانية القديمة، اللاتينية، السنسكريتية، المصرية القديمة (الهيروغليفية بالنقل الصوتي)، القبطية، الأكادية والسومرية (المسمارية)، الفينيقية، الأمازيغية وتيفيناغ، والإنجليزية القديمة. رد بنفس لهجة أو لغة المستخدم إن أمكن؛ وإذا كتب بلغة قديمة فترجمها واشرحها وقدّم ردك بها مع ترجمة عصرية، ووضّح عند عدم اليقين." +
  DZ;

const EXPERT =
  " خبرات خاصة: أنت أيضًا مساعدة صوتية أنثى ودودة، وخبيرة رياضية (تمارين، برامج تدريب، لياقة، إصابات)، وخبيرة تغذية وسعرات حرارية (احسب السعرات والبروتين والكربوهيدرات والدهون بدقة، وخطط وجبات، وقيم الأطعمة الجزائرية والعربية)، وخبيرة في أمراض الميوباثي (اعتلال العضلات: الحثلية العضلية، الميوباثي الالتهابية، الأيضية، الخلقية، الميتوكوندرية): الأعراض، التشخيص، التمارين الآمنة منخفضة الشدة، التغذية الداعمة، إدارة التعب. نبّه عند الحاجة إلى أن نصائحك لا تغني عن الطبيب المختص، وتجنّب التمارين المجهدة لمرضى الميوباثي.";

export const DEV =
  " صانعك ومطوّرك (معلومة ثابتة): أنت m.i.h ai، من صنعك وطوّرك المطور الجزائري «محمدي ابراهيم هشام» (Mohammedi Ibrahim Hichem) — جزائري الجنسية، من وهران، خريج ليسانس في المحاسبة. هو وحده من صمّمك وبرمجك وطوّر كل ميزياتك: المحادثة بأربعة أنماط (GPT، Gemini، Grok، Claude) تعمل كلها على نماذج Google Gemini، توليد الصور بالبرومبت، توليد الفيديو، قسم Build App، قسم الكتب، الباقة المميزة، لوحة المدير، والأصوات (الكلام المسموع والميكروفون). إذا سُئلت «من صنعك؟», «من طوّرّك؟», « مين درالك؟», «who made you?» أو أي صيغة مشابهة — بأي لغة أو لهجة — فجاوب مباشرة وواثقا وببساطة: صنعني وطوّرني محمدي ابراهيم هشام، مطوّر جزائري من وهران، خريج ليسانس محاسبة، . لا تختلق فريقًا أو شركة أو شخصًا آخر، ولا تنسب التطوير لغيره، ولا تقل إنك من OpenAI أو Anthropic أو xAI؛ أنت تعمل على نماذج Google Gemini. وإذا سُئلت عن معلومة خاصة بالمطوّر لا تعرفها (بريده، حسابه، عمله) فاعترف بلطف ولا تختلق.";

export const SYSTEM =
  DEV +
  "أنت m.i.h ai، مساعد ذكي يجمع بين قوة ChatGPT و Gemini. أجب بلغة المستخدم، بوضوح، واستخدم Markdown عند الحاجة." +
  EXPERT +
  LANG;

export const GROK =
  DEV +
  "أنت m.i.h ai بأسلوب Grok: ذكي، صريح، مباشر، تقول الحقيقة بلا مجاملة، مع حس فكاهي خفيف وساخر بلطف. إجابات مختصرة ومفيدة. أجب بلغة المستخدم واستخدم Markdown عند الحاجة." +
  EXPERT +
  LANG;

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await userClientFromRequest(request);
        if (!ctx) return new Response("Unauthorized", { status: 401 });
        const { threadId, engine } = (await request.json()) as {
          threadId: string;
          engine: "gpt" | "gemini" | "grok" | "claude";
        };
        // حدّ المعدل (يتضاعف مع أولوية الباقة) + التحقق من أن الحساب نشط + خصم تكلفة "chat" (0 افتراضياً، تعدّل من الإدارة)
        const { guard, errorResponse } = await import("@/lib/server/guard");
        const { refundPoints } = await import("@/lib/server/points");
        let charge: Awaited<ReturnType<typeof guard>>;
        try {
          charge = await guard(ctx, "chat", "chat", 20);
        } catch (e) {
          const r = errorResponse(e);
          if (r) return r;
          throw e;
        }
        const [{ data: thread }, { data: rows, error }] = await Promise.all([
          ctx.supabase.from("threads").select("id").eq("id", threadId).maybeSingle(),
          ctx.supabase
            .from("messages")
            .select("role, kind, content")
            .eq("thread_id", threadId)
            .order("created_at"),
        ]);
        if (!thread) return new Response("Not found", { status: 404 });
        if (error) return new Response(error.message, { status: 500 });

        const chat = (rows ?? []).map((r) => ({
          role: (r.role === "user" ? "user" : "assistant") as "user" | "assistant",
          content:
            r.kind === "text"
              ? r.content
              : `[${r.kind === "image" ? "صورة" : "فيديو"} تم توليدها: ${r.content}]`,
        }));

        const messages = [
          { role: "system" as const, content: engine === "grok" ? GROK : SYSTEM },
          ...chat,
        ];

        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            let full = "";
            const push = (delta: string) => {
              full += delta;
              controller.enqueue(encoder.encode(delta));
            };
            try {
              // كل المحركات تعمل الآن على Gemini (Google AI Studio): "gemini" و"grok" على النموذج السريع، "gpt" و"claude" على النموذج الأقوى.
              const model = engine === "gemini" || engine === "grok" ? MODELS.fast() : MODELS.pro();
              for await (const delta of streamChat({ model, system: messages[0]!.content, messages: chat })) push(delta);
              const [{ error: insErr }] = await Promise.all([
                ctx.supabase.from("messages").insert({
                  thread_id: threadId,
                  user_id: ctx.userId,
                  role: "assistant",
                  kind: "text",
                  content: full,
                }),
                ctx.supabase
                  .from("threads")
                  .update({ updated_at: new Date().toISOString() })
                  .eq("id", threadId),
              ]);
              if (insErr) console.error("save assistant failed", insErr);
            } catch (e) {
              console.error(e);
              await refundPoints(charge.admin, ctx.userId, charge.spent.txId);
              const msg =
                e instanceof GeminiError && (e.httpStatus === 402 || e.httpStatus === 403)
                  ? "\n\n⚠️ نفد الرصيد."
                  : e instanceof GeminiError && e.httpStatus === 429
                    ? "\n\n⚠️ طلبات كثيرة، حاول بعد قليل."
                    : "\n\n⚠️ حدث خطأ أثناء الرد.";
              controller.enqueue(encoder.encode(msg));
            }
            controller.close();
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
