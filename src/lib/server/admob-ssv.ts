// التحقق من إشعارات AdMob Server-Side Verification (SSV).
// المرجع: Google يرسل GET إلى عنوانك مع المعاملات، وآخر معاملين هما signature ثم key_id.
// التوقيع ECDSA-SHA256 (DER) مرمّز base64 آمن للروابط، والمحتوى الموقّع هو سلسلة الاستعلام قبل "&signature=".
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

export const ADMOB_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";

export type AdmobKey = { keyId: number | string; pem: string };
export type SsvParams = {
  ad_network?: string;
  ad_unit?: string;
  custom_data?: string;
  key_id?: string;
  reward_amount?: string;
  reward_item?: string;
  signature?: string;
  timestamp?: string;
  transaction_id?: string;
  user_id?: string;
};

export type SsvResult =
  | { ok: true; params: SsvParams }
  | { ok: false; reason: "no_signature" | "no_key_id" | "unknown_key" | "bad_signature" | "stale" | "malformed" };

function b64urlToBuf(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function parseSsvQuery(rawQuery: string): { signedContent: string; params: SsvParams } | null {
  const q = rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery;
  const idx = q.indexOf("&signature=");
  if (idx < 0) return null;
  const params: Record<string, string> = {};
  for (const part of q.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = decodeURIComponent(part.slice(0, eq));
    const v = decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " "));
    params[k] = v;
  }
  return { signedContent: q.slice(0, idx), params: params as SsvParams };
}

/**
 * يتحقق من التوقيع باستخدام مفاتيح Google العامة (تُمرَّر دالة لجلبها لتسهيل الاختبار والتخزين المؤقت).
 * maxAgeMs: يرفض الإشعارات الأقدم من هذه المدة (حماية إضافية ضد إعادة الإرسال؛ التكرار يُمنع أيضاً بقيد transaction_id في قاعدة البيانات).
 */
export async function verifyAdmobSsv(
  rawQuery: string,
  getKeys: () => Promise<AdmobKey[]>,
  opts: { now?: number; maxAgeMs?: number } = {},
): Promise<SsvResult> {
  let parsed: ReturnType<typeof parseSsvQuery>;
  try {
    parsed = parseSsvQuery(rawQuery);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!parsed) return { ok: false, reason: "no_signature" };
  const { signedContent, params } = parsed;
  if (!params.signature) return { ok: false, reason: "no_signature" };
  if (!params.key_id) return { ok: false, reason: "no_key_id" };
  const keys = await getKeys();
  const key = keys.find((k) => String(k.keyId) === String(params.key_id));
  if (!key) return { ok: false, reason: "unknown_key" };
  let valid = false;
  try {
    valid = cryptoVerify(
      "sha256",
      Buffer.from(signedContent, "utf8"),
      { key: createPublicKey(key.pem), dsaEncoding: "der" },
      b64urlToBuf(params.signature),
    );
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: "bad_signature" };
  if (opts.maxAgeMs && params.timestamp) {
    const ts = Number(params.timestamp);
    const now = opts.now ?? Date.now();
    if (!Number.isFinite(ts) || now - ts > opts.maxAgeMs) return { ok: false, reason: "stale" };
  }
  return { ok: true, params };
}

let cache: { at: number; keys: AdmobKey[] } | null = null;
/** جلب مفاتيح Google العامة مع تخزين مؤقت لساعة (Google توصي بعدم الجلب لكل طلب). */
export async function fetchAdmobKeys(fetchImpl: typeof fetch = fetch): Promise<AdmobKey[]> {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.keys;
  const res = await fetchImpl(ADMOB_KEYS_URL);
  if (!res.ok) throw new Error(`admob keys fetch failed: ${res.status}`);
  const json = (await res.json()) as { keys?: AdmobKey[] };
  const keys = json.keys ?? [];
  cache = { at: Date.now(), keys };
  return keys;
}
