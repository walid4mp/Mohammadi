// حارس موحَّد لكل طلب مدفوع بالنقاط: حد المعدل (يتضاعف حسب أولوية الباقة) + خصم النقاط بشكل ذري من الخادم.
import { adminDb, loose, type LooseDb } from "./db";
import { checkRate, PointsError, spendPoints, type SpendResult } from "./points";

export type WalletSnapshot = {
  balance: number; plan_id: string; plan_name: string; daily_points: number; ad_free: boolean;
  max_video_seconds: number; priority: number; next_refill_at: string;
};

export type Guarded = { admin: LooseDb; wallet: WalletSnapshot; spent: SpendResult };

export async function guard(
  ctx: { supabase: unknown; userId: string },
  feature: string,
  bucket: string,
  baseRatePerMin: number,
  opts: { maxVideoSeconds?: number } = {},
): Promise<Guarded> {
  const admin = await adminDb();
  const { data, error } = await loose(ctx.supabase).rpc("get_my_wallet");
  if (error) throw new PointsError("unknown");
  const wallet = data as WalletSnapshot;
  if (opts.maxVideoSeconds && opts.maxVideoSeconds > wallet.max_video_seconds) throw new Error("video_duration_not_allowed");
  await checkRate(admin, ctx.userId, bucket, baseRatePerMin, wallet.priority);
  const spent = await spendPoints(admin, ctx.userId, feature);
  return { admin, wallet, spent };
}

export function errorResponse(e: unknown): Response | null {
  if (e instanceof PointsError) {
    return new Response(JSON.stringify({ error: e.code }), { status: e.status, headers: { "content-type": "application/json" } });
  }
  return null;
}
