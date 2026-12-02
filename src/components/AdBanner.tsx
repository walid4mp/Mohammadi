import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { walletQuery } from "@/lib/platform-data";
import { hideBanner, showBanner } from "@/lib/native/ads";

/** يعرض بانر AdMob (Android فقط) في المكان المحدد من لوحة الإدارة، ويختفي للمشتركين في باقات بلا إعلانات. */
export function AdBanner({ placement }: { placement: string }) {
  const { data: wallet } = useQuery(walletQuery);
  const adFree = wallet?.ad_free ?? true; // حتى يُعرف الرصيد لا نُظهر إعلاناً
  useEffect(() => {
    void showBanner(placement, adFree);
    return () => { void hideBanner(); };
  }, [placement, adFree]);
  return null;
}
