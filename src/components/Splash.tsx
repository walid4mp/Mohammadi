import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import { isNative } from "@/lib/native/platform";

/** شاشة ترحيب متحركة: على Android تُخفي شاشة Splash الأصلية بعد جاهزية الواجهة، وعلى الويب تظهر مرة لكل جلسة. */
export function Splash() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let seen = false;
    try { seen = sessionStorage.getItem("mih-splash") === "1"; } catch { /* ignore */ }
    if (!seen) {
      setShow(true);
      try { sessionStorage.setItem("mih-splash", "1"); } catch { /* ignore */ }
      const id = setTimeout(() => setShow(false), 1400);
      void hideNative();
      return () => clearTimeout(id);
    }
    void hideNative();
  }, []);
  if (!show) return null;
  return (
    <div className="bg-glow fixed inset-0 z-[100] grid place-items-center bg-background" style={{ animation: "mih-fade 1.4s ease forwards" }} aria-hidden>
      <div style={{ animation: "mih-pop 0.9s cubic-bezier(.2,.9,.3,1.2) both" }}><Logo size="lg" /></div>
    </div>
  );
}

async function hideNative() {
  if (!isNative()) return;
  try {
    const { SplashScreen } = await import("@capacitor/splash-screen");
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch { /* الإضافة غير متوفرة */ }
}
