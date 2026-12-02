import { createFileRoute } from "@tanstack/react-router";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/**
 * AdMob Server-Side Verification callback.
 * ضع هذا العنوان في AdMob Console ← وحدة الإعلان المكافئ ← Server-side verification:
 *   https://<your-render-domain>/api/admob-ssv
 * لا تُمنح النقاط إلا هنا بعد التحقق من توقيع Google، ومرة واحدة لكل transaction_id.
 */
export const Route = createFileRoute("/api/admob-ssv")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { verifyAdmobSsv, fetchAdmobKeys } = await import("@/lib/server/admob-ssv");
        const { adminDb } = await import("@/lib/server/db");
        const { logError } = await import("@/lib/server/platform");
        const url = new URL(request.url);
        let result;
        try {
          result = await verifyAdmobSsv(url.search, () => fetchAdmobKeys(), { maxAgeMs: 30 * 60 * 1000 });
        } catch (e) {
          await logError("admob-ssv", e);
          return json({ ok: false, reason: "verifier_unavailable" }, 503); // Google يعيد المحاولة
        }
        if (!result.ok) return json({ ok: false, reason: result.reason }, 403);
        const { custom_data: claimId, user_id: userId, transaction_id: txId } = result.params;
        // توقيع صحيح بلا بيانات مطالبة (مثلاً زر "Verify URL" في لوحة AdMob): نؤكد الاستلام ولا نمنح شيئاً
        if (!claimId || !userId || !txId) return json({ ok: true, granted: false, reason: "no_claim" });
        if (!UUID.test(claimId) || !UUID.test(userId) || txId.length > 128) return json({ ok: false, reason: "bad_params" }, 400);
        try {
          const admin = await adminDb();
          const { data, error } = await admin.rpc("grant_ad_reward", { _claim_id: claimId, _uid: userId, _admob_tx: txId });
          if (error) throw new Error(error.message);
          return json({ ok: true, ...(data as object) });
        } catch (e) {
          await logError("admob-ssv-grant", e, { claimId, userId });
          return json({ ok: false, reason: "server_error" }, 500);
        }
      },
    },
  },
});
