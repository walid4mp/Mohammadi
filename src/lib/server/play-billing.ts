// التحقق من اشتراكات Google Play عبر Google Play Developer API (subscriptionsv2) من الخادم.
// لا يُعتبر الاشتراك مفعّلاً بمجرد ضغط الزر: الخادم يسأل Google عن حالة الـ purchaseToken ثم يحدّث قاعدة البيانات.
import { createSign } from "node:crypto";

export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

const SCOPE = "https://www.googleapis.com/auth/androidpublisher";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const j = JSON.parse(text) as ServiceAccount;
    if (!j.client_email || !j.private_key) return null;
    return { ...j, private_key: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function signServiceAccountJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri ?? "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3600 }),
  );
  const sig = createSign("RSA-SHA256").update(`${header}.${claim}`).sign(sa.private_key);
  return `${header}.${claim}.${b64url(sig)}`;
}

let tokenCache: { token: string; exp: number } | null = null;
export async function getAccessToken(sa: ServiceAccount, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (tokenCache && tokenCache.exp - 60_000 > Date.now()) return tokenCache.token;
  const res = await fetchImpl(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signServiceAccountJwt(sa) }),
  });
  if (!res.ok) throw new Error(`google oauth failed: ${res.status}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

export type PlaySubscriptionV2 = {
  kind?: string;
  startTime?: string;
  regionCode?: string;
  subscriptionState?: string;
  latestOrderId?: string;
  linkedPurchaseToken?: string;
  acknowledgementState?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: Array<{
    productId?: string;
    expiryTime?: string;
    latestSuccessfulOrderId?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean; recurringPrice?: { currencyCode?: string; units?: string; nanos?: number } };
    offerDetails?: { basePlanId?: string; offerId?: string };
  }>;
};

export async function fetchSubscriptionV2(
  pkg: string,
  purchaseToken: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PlaySubscriptionV2> {
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(pkg)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetchImpl(url, { headers: { authorization: `Bearer ${accessToken}` } });
  if (res.status === 404 || res.status === 410) throw new PlayError("invalid_purchase", `google ${res.status}`);
  if (!res.ok) throw new PlayError("google_error", `google ${res.status}`);
  return (await res.json()) as PlaySubscriptionV2;
}

export async function acknowledgeSubscription(
  pkg: string,
  productId: string,
  purchaseToken: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(pkg)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  const res = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: "{}" });
  // 400 عند "already acknowledged" مقبول
  if (!res.ok && res.status !== 400) throw new PlayError("google_error", `acknowledge ${res.status}`);
}

export class PlayError extends Error {
  code: "invalid_purchase" | "google_error" | "not_configured" | "unknown_product" | "wrong_account" | "not_active";
  constructor(code: PlayError["code"], message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

export type PlanRow = {
  id: string;
  tier: number;
  google_product_id: string | null;
  google_base_plan_monthly: string | null;
  google_base_plan_yearly: string | null;
};

export type MappedSubscription = {
  planId: string;
  period: "monthly" | "yearly";
  status: "active" | "canceled" | "grace" | "on_hold" | "paused" | "expired" | "pending";
  start: string | null;
  end: string | null;
  autoRenew: boolean;
  acknowledged: boolean;
  productId: string;
  orderId: string | null;
  amount: number | null;
  currency: string | null;
  linkedPurchaseToken: string | null;
  obfuscatedAccountId: string | null;
};

const STATE_MAP: Record<string, MappedSubscription["status"]> = {
  SUBSCRIPTION_STATE_ACTIVE: "active",
  SUBSCRIPTION_STATE_CANCELED: "canceled", // تم إيقاف التجديد لكن الوصول قائم حتى expiryTime
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "grace",
  SUBSCRIPTION_STATE_ON_HOLD: "on_hold",
  SUBSCRIPTION_STATE_PAUSED: "paused",
  SUBSCRIPTION_STATE_EXPIRED: "expired",
  SUBSCRIPTION_STATE_PENDING: "pending",
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: "expired",
};

/** يحوّل رد Google إلى حالة داخلية ويطابق المنتج مع الباقات المخزنة في قاعدة البيانات (لا أسعار ولا معرفات مخترعة). */
export function mapSubscription(resp: PlaySubscriptionV2, plans: PlanRow[]): MappedSubscription {
  const item = resp.lineItems?.[0];
  if (!item?.productId) throw new PlayError("invalid_purchase", "no line items");
  const plan = plans.find((p) => p.google_product_id === item.productId);
  if (!plan) throw new PlayError("unknown_product", item.productId);
  const base = item.offerDetails?.basePlanId;
  const period: "monthly" | "yearly" =
    base && base === plan.google_base_plan_yearly ? "yearly" : base && base === plan.google_base_plan_monthly ? "monthly" : "monthly";
  const state = STATE_MAP[resp.subscriptionState ?? ""] ?? "expired";
  const price = item.autoRenewingPlan?.recurringPrice;
  const amount = price ? Number(price.units ?? 0) + (price.nanos ?? 0) / 1e9 : null;
  return {
    planId: plan.id,
    period,
    status: state,
    start: resp.startTime ?? null,
    end: item.expiryTime ?? null,
    autoRenew: item.autoRenewingPlan?.autoRenewEnabled ?? false,
    acknowledged: resp.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
    productId: item.productId,
    orderId: item.latestSuccessfulOrderId ?? resp.latestOrderId ?? null,
    amount: amount !== null ? Math.round(amount * 100) / 100 : null,
    currency: price?.currencyCode ?? null,
    linkedPurchaseToken: resp.linkedPurchaseToken ?? null,
    obfuscatedAccountId: resp.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
  };
}

/** هل الحالة تمنح وصولاً؟ (يطابق منطق effective_plan في SQL) */
export function grantsAccess(m: Pick<MappedSubscription, "status" | "end">, now = Date.now()): boolean {
  if (!["active", "canceled", "grace"].includes(m.status)) return false;
  return !m.end || new Date(m.end).getTime() > now;
}

export type RtdnMessage = {
  packageName?: string;
  eventTimeMillis?: string;
  subscriptionNotification?: { notificationType?: number; purchaseToken?: string; subscriptionId?: string };
  testNotification?: { version?: string };
};

/** يفك رسالة Pub/Sub push الخاصة بـ Real-time developer notifications. */
export function decodeRtdn(body: unknown): RtdnMessage | null {
  try {
    const data = (body as { message?: { data?: string } })?.message?.data;
    if (!data) return null;
    return JSON.parse(Buffer.from(data, "base64").toString("utf8")) as RtdnMessage;
  } catch {
    return null;
  }
}
