import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Google Play Real-time Developer Notifications (Pub/Sub push subscription).
 * Push endpoint:  https://<your-render-domain>/api/play-rtdn?token=<PLAY_RTDN_SECRET>
 * محتوى الإشعار لا يُصدَّق: نستخدمه فقط لمعرفة أي رمز نعيد التحقق منه من Google API.
 */
export const Route = createFileRoute("/api/play-rtdn")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["PLAY_RTDN_SECRET"];
        const given = new URL(request.url).searchParams.get("token") ?? "";
        if (!secret || !safeEqual(given, secret)) return new Response("Unauthorized", { status: 401 });
        const { decodeRtdn } = await import("@/lib/server/play-billing");
        const { adminDb } = await import("@/lib/server/db");
        const { syncKnownToken, logError } = await import("@/lib/server/platform");
        const msg = decodeRtdn(await request.json().catch(() => null));
        if (!msg) return new Response("ok"); // رسالة غير مفهومة: لا نعيد المحاولة
        if (msg.packageName && process.env["GOOGLE_PLAY_PACKAGE_NAME"] && msg.packageName !== process.env["GOOGLE_PLAY_PACKAGE_NAME"]) return new Response("ok");
        const token = msg.subscriptionNotification?.purchaseToken;
        if (!token) return new Response("ok"); // testNotification وغيره
        try {
          await syncKnownToken(await adminDb(), token);
          return new Response("ok");
        } catch (e) {
          await logError("play-rtdn", e, { type: msg.subscriptionNotification?.notificationType });
          return new Response("retry", { status: 500 }); // Pub/Sub يعيد المحاولة
        }
      },
    },
  },
});
