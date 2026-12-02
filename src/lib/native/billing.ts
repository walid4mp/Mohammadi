// Google Play Billing عبر @capgo/native-purchases (Android فقط). لا يُفعَّل الاشتراك هنا:
// نرسل purchaseToken إلى الخادم (verifyPlayPurchase) الذي يتحقق من Google Play Developer API.
// ⚠ هذه الواجهة تحتاج تجربة على جهاز حقيقي مع حساب مختبِر في Google Play Console (لا يمكن اختبارها في المحاكي بدون Play).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isAndroid } from "./platform";

export type PurchaseRequest = { productId: string; basePlanId: string; userId: string };

async function mod(): Promise<any> {
  if (!isAndroid()) throw new Error("not_android");
  return import("@capgo/native-purchases");
}

export async function billingSupported(): Promise<boolean> {
  if (!isAndroid()) return false;
  try {
    const { NativePurchases } = await mod();
    const r = await NativePurchases.isBillingSupported();
    return !!r?.isBillingSupported;
  } catch { return false; }
}

/** يفتح نافذة Google Play ويعيد purchaseToken بعد نجاح الدفع من جهة المتجر. */
export async function purchaseSubscription(req: PurchaseRequest): Promise<{ purchaseToken: string }> {
  const { NativePurchases, PURCHASE_TYPE } = await mod();
  const tx = await NativePurchases.purchaseProduct({
    productIdentifier: req.productId,
    planIdentifier: req.basePlanId,
    productType: PURCHASE_TYPE.SUBS,
    quantity: 1,
    appAccountToken: req.userId, // يُربط بـ obfuscatedAccountId: الخادم يرفض الرمز إن اختلف المستخدم
  });
  const token: string | undefined = tx?.purchaseToken;
  if (!token) throw new Error("invalid_purchase");
  return { purchaseToken: token };
}

/** رموز الاشتراكات الموجودة على الحساب في Google Play (للاستعادة). */
export async function listPurchaseTokens(): Promise<string[]> {
  const { NativePurchases, PURCHASE_TYPE } = await mod();
  const r = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  const list: any[] = r?.purchases ?? [];
  return list.map((p) => p?.purchaseToken).filter((t: unknown): t is string => typeof t === "string" && t.length >= 20);
}

export const manageSubscriptionsUrl = (productId: string) =>
  `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(productId)}&package=${encodeURIComponent(import.meta.env["VITE_ANDROID_PACKAGE"] ?? "")}`;
