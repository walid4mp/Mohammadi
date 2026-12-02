import { createFileRoute } from "@tanstack/react-router";
import { userClientFromRequest } from "@/lib/server-auth";

// استقبال أخطاء الواجهة (للمستخدمين المسجّلين فقط) لعرضها في لوحة الإدارة ← مراقبة الأخطاء.
export const Route = createFileRoute("/api/client-error")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await userClientFromRequest(request);
        if (!ctx) return new Response("Unauthorized", { status: 401 });
        const { adminDb } = await import("@/lib/server/db");
        const { checkRate } = await import("@/lib/server/points");
        const { logError } = await import("@/lib/server/platform");
        try {
          await checkRate(await adminDb(), ctx.userId, "client-error", 10, 0);
        } catch {
          return new Response("slow down", { status: 429 });
        }
        const b = (await request.json().catch(() => ({}))) as { message?: string; stack?: string; url?: string };
        const err = new Error(String(b.message ?? "client error").slice(0, 500));
        if (b.stack) err.stack = String(b.stack).slice(0, 3000);
        await logError("client", err, { url: String(b.url ?? "").slice(0, 300) }, ctx.userId);
        return new Response(null, { status: 204 });
      },
    },
  },
});
