import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function checkToken(t: unknown): string {
  if (typeof t !== "string" || t.length < 20 || t.length > 4096) throw new Error("invalid_purchase");
  return t;
}

async function playFailure(e: unknown, userId: string): Promise<never> {
  const { PlayError } = await import("@/lib/server/play-billing");
  const { logError } = await import("@/lib/server/platform");
  if (e instanceof PlayError) {
    if (e.code === "google_error" || e.code === "not_configured") await logError("play-billing", e, {}, userId);
    throw new Error(e.code);
  }
  await logError("play-billing", e, {}, userId);
  throw new Error("google_error");
}

/** يتحقق الخادم من الشراء لدى Google ثم يفعّل الاشتراك. لا يوجد أي تفعيل من جهة التطبيق. */
export const verifyPlayPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { purchaseToken: string }) => ({ purchaseToken: checkToken(d?.purchaseToken) }))
  .handler(async ({ data, context }) => {
    const { adminDb } = await import("@/lib/server/db");
    const { checkRate } = await import("@/lib/server/points");
    const { verifyAndApplyPlayPurchase } = await import("@/lib/server/platform");
    const admin = await adminDb();
    await checkRate(admin, context.userId, "verify-purchase", 10, 0);
    try {
      return await verifyAndApplyPlayPurchase(admin, context.userId, data.purchaseToken);
    } catch (e) {
      return playFailure(e, context.userId);
    }
  });

/** استعادة المشتريات: التطبيق يرسل الرموز التي يعرفها Play على الجهاز ويتحقق الخادم من كلٍّ منها. */
export const restorePlayPurchases = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { purchaseTokens: string[] }) => {
    if (!Array.isArray(d?.purchaseTokens) || d.purchaseTokens.length > 10) throw new Error("invalid_purchase");
    return { purchaseTokens: d.purchaseTokens.map(checkToken) };
  })
  .handler(async ({ data, context }) => {
    const { adminDb } = await import("@/lib/server/db");
    const { checkRate } = await import("@/lib/server/points");
    const { verifyAndApplyPlayPurchase } = await import("@/lib/server/platform");
    const admin = await adminDb();
    await checkRate(admin, context.userId, "restore-purchases", 3, 0);
    let restored = 0;
    for (const t of data.purchaseTokens) {
      try {
        await verifyAndApplyPlayPurchase(admin, context.userId, t);
        restored++;
      } catch {
        /* رمز لا يخص هذا التطبيق/الحساب: يُتجاهل */
      }
    }
    return { restored };
  });

/** حذف الحساب نهائياً (مطلب Google Play للتطبيقات التي تتيح إنشاء حساب). يحذف الصفوف المرتبطة بالـ CASCADE. */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { confirm: string }) => {
    if (d?.confirm !== "DELETE") throw new Error("confirm_required");
    return d;
  })
  .handler(async ({ context }) => {
    const { adminDb } = await import("@/lib/server/db");
    const { getRoles } = await import("@/lib/server/platform");
    const admin = await adminDb();
    const { roles } = await getRoles(admin, context.userId);
    if (roles.includes("admin")) throw new Error("admin_cannot_self_delete");
    try {
      const { data: files } = await admin.storage.from("avatars").list(context.userId);
      if (files?.length) await admin.storage.from("avatars").remove(files.map((f: { name: string }) => `${context.userId}/${f.name}`));
    } catch {
      /* best-effort */
    }
    const { error } = await admin.auth.admin.deleteUser(context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
