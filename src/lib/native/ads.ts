// إعلانات AdMob عبر @capacitor-community/admob (Android فقط). تُقرأ الإعدادات من جدول ad_settings (تُدار من لوحة الإدارة).
// بدون معرّف وحدة (أو test_mode=true) تُستخدم وحدات الاختبار الرسمية من Google فقط.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isAndroid } from "./platform";
import { sb } from "../db-client";

export type AdType = "banner" | "interstitial" | "rewarded";
export type AdConfig = { ad_type: AdType; is_enabled: boolean; android_unit_id: string | null; test_mode: boolean; placements: string[]; reward_points: number; daily_cap: number; min_interval_seconds: number };

// وحدات الاختبار الرسمية المنشورة من Google (https://developers.google.com/admob/android/test-ads)
const TEST_UNITS: Record<AdType, string> = {
  banner: "ca-app-pub-3940256099942544/9214589741",
  interstitial: "ca-app-pub-3940256099942544/1033173712",
  rewarded: "ca-app-pub-3940256099942544/5224354917",
};

let initialized = false;
let configCache: { at: number; rows: AdConfig[] } | null = null;
let lastInterstitial = 0;

export async function loadAdConfig(force = false): Promise<AdConfig[]> {
  if (!force && configCache && Date.now() - configCache.at < 60_000) return configCache.rows;
  const { data } = await sb.from("ad_settings").select("*");
  configCache = { at: Date.now(), rows: (data ?? []) as AdConfig[] };
  return configCache.rows;
}

const unitFor = (c: AdConfig) => (c.test_mode || !c.android_unit_id ? TEST_UNITS[c.ad_type] : c.android_unit_id);
const testing = (c: AdConfig) => c.test_mode || !c.android_unit_id;

async function plugin(): Promise<any | null> {
  if (!isAndroid()) return null;
  const mod: any = await import("@capacitor-community/admob");
  if (!initialized) {
    await mod.AdMob.initialize({ initializeForTesting: false });
    initialized = true;
  }
  return mod;
}

/** المشتركون في باقة بلا إعلانات لا يرون أي إعلان. */
export async function adsAllowed(adFree: boolean): Promise<boolean> {
  return isAndroid() && !adFree;
}

export async function showBanner(placement: string, adFree: boolean): Promise<void> {
  if (!(await adsAllowed(adFree))) return;
  const cfg = (await loadAdConfig()).find((c) => c.ad_type === "banner");
  if (!cfg?.is_enabled || !cfg.placements.includes(placement)) return hideBanner();
  const m = await plugin();
  if (!m) return;
  try {
    await m.AdMob.showBanner({ adId: unitFor(cfg), adSize: m.BannerAdSize.ADAPTIVE_BANNER, position: m.BannerAdPosition.BOTTOM_CENTER, margin: 0, isTesting: testing(cfg) });
  } catch (e) { console.warn("banner failed", e); }
}

export async function hideBanner(): Promise<void> {
  const m = await plugin();
  try { await m?.AdMob.removeBanner(); } catch { /* لا يوجد بانر */ }
}

/** إعلان بيني غير مزعج: يحترم الفاصل الأدنى min_interval_seconds ويظهر فقط في الأماكن المحددة. */
export async function maybeShowInterstitial(placement: string, adFree: boolean): Promise<void> {
  if (!(await adsAllowed(adFree))) return;
  const cfg = (await loadAdConfig()).find((c) => c.ad_type === "interstitial");
  if (!cfg?.is_enabled || !cfg.placements.includes(placement)) return;
  if (Date.now() - lastInterstitial < cfg.min_interval_seconds * 1000) return;
  const m = await plugin();
  if (!m) return;
  try {
    await m.AdMob.prepareInterstitial({ adId: unitFor(cfg), isTesting: testing(cfg) });
    await m.AdMob.showInterstitial();
    lastInterstitial = Date.now();
  } catch (e) { console.warn("interstitial failed", e); }
}

/**
 * إعلان مكافئ مع SSV: يمرَّر user_id و custom_data(=claim id) إلى AdMob فيرسلها Google إلى الخادم (/api/admob-ssv).
 * لا تُضاف النقاط هنا أبداً — الواجهة فقط تنتظر تأكيد الخادم.
 * يعيد true إذا شاهد المستخدم الإعلان حتى المكافأة (التأكيد النهائي من الخادم).
 */
export async function showRewarded(claim: { claim_id: string; user_id: string }): Promise<boolean> {
  const cfg = (await loadAdConfig(true)).find((c) => c.ad_type === "rewarded");
  if (!cfg?.is_enabled) return false;
  const m = await plugin();
  if (!m) return false;
  let rewarded = false;
  const handle = await m.AdMob.addListener(m.RewardAdPluginEvents.Rewarded, () => { rewarded = true; });
  try {
    await m.AdMob.prepareRewardVideoAd({ adId: unitFor(cfg), isTesting: testing(cfg), ssv: { userId: claim.user_id, customData: claim.claim_id } });
    await m.AdMob.showRewardVideoAd();
  } finally {
    try { await handle.remove(); } catch { /* ignore */ }
  }
  return rewarded;
}
