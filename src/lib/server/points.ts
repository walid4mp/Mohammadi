// أدوات النقاط (تستدعي دوال SQL الذرية). كل الحساب يتم في قاعدة البيانات بتوقيت الخادم UTC.
export type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

export type PointsErrorCode =
  | "insufficient_points"
  | "feature_unavailable"
  | "account_blocked"
  | "email_not_verified"
  | "rate_limited"
  | "unknown";

export class PointsError extends Error {
  code: PointsErrorCode;
  status: number;
  constructor(code: PointsErrorCode) {
    super(code);
    this.code = code;
    this.status = code === "insufficient_points" ? 402 : code === "rate_limited" ? 429 : code === "account_blocked" || code === "email_not_verified" ? 403 : code === "feature_unavailable" ? 404 : 500;
  }
}

export function mapPgError(message: string): PointsError {
  for (const c of ["insufficient_points", "feature_unavailable", "account_blocked", "email_not_verified"] as const) {
    if (message.includes(c)) return new PointsError(c);
  }
  return new PointsError("unknown");
}

export type SpendResult = { charged: number; balance: number | null; txId: number | null };

export async function spendPoints(admin: RpcClient, userId: string, feature: string, ref?: string): Promise<SpendResult> {
  const { data, error } = await admin.rpc("spend_points_for", { _uid: userId, _feature: feature, _ref: ref ?? null });
  if (error) throw mapPgError(error.message);
  const d = data as { charged: number; balance: number | null; tx_id: number | null };
  return { charged: d.charged, balance: d.balance, txId: d.tx_id };
}

export async function refundPoints(admin: RpcClient, userId: string, txId: number | null): Promise<void> {
  if (txId == null) return;
  const { error } = await admin.rpc("refund_spend", { _uid: userId, _tx_id: txId });
  if (error) console.error("refund failed", error.message);
}

export function videoFeature(seconds: number): "video_5" | "video_10" {
  return seconds >= 10 ? "video_10" : "video_5";
}

/** حدّ الطلبات في الدقيقة يتضاعف مع أولوية الباقة (priority). */
export function rateLimitFor(base: number, priority: number): number {
  return Math.max(1, Math.round(base * (1 + Math.max(0, priority))));
}

export async function checkRate(admin: RpcClient, userId: string, bucket: string, base: number, priority: number, windowSec = 60): Promise<void> {
  const { data, error } = await admin.rpc("rate_limit_hit", { _key: `${bucket}:${userId}`, _max: rateLimitFor(base, priority), _window_seconds: windowSec });
  if (error) return; // لا نمنع المستخدم بسبب عطل في عدّاد المعدل
  if (data === false) throw new PointsError("rate_limited");
}
