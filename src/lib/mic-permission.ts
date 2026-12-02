// Microphone permission helpers (browser-only, safe to import during SSR).

export type MicState = "granted" | "denied" | "prompt" | "unknown";

const SEEN_KEY = "mih_mic_explained";

export async function micPermission(): Promise<MicState> {
  if (typeof window === "undefined") return "unknown";
  try {
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
      return status.state;
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** True the first time the user asks for the mic (so we can explain before prompting). */
export function shouldExplainMic() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SEEN_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markMicExplained() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* ignore */
  }
}

type Browser = "chrome" | "edge" | "firefox" | "safari" | "other";

export function detectBrowser(): { browser: Browser; mobile: boolean } {
  if (typeof window === "undefined") return { browser: "other", mobile: false };
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua);
  let browser: Browser = "other";
  if (/Edg\//i.test(ua)) browser = "edge";
  else if (/Firefox\//i.test(ua)) browser = "firefox";
  else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) browser = "chrome";
  else if (/Safari\//i.test(ua)) browser = "safari";
  return { browser, mobile };
}

/** Step-by-step instructions for re-enabling a blocked microphone. */
export function micFixSteps(): string[] {
  const { browser, mobile } = detectBrowser();
  if (mobile) {
    if (browser === "safari") {
      return [
        "اضغط «أ» أو aA في شريط العنوان فوق.",
        'اختر «إذن كاميرا الميكروفون» أو "Microphone".',
        'اجعله «سؤال» أو «السماح»، ثم أعد تحميل الصفحة.',
      ];
    }
    return [
      "اضغط علامة القفل أو الضبط يسار شريط العنوان.",
      "اختر «الإذن» أو «Permission» ثم «الميكروفون».",
      "فعّل «السماح» وأعد تحميل الصفحة.",
    ];
  }
  if (browser === "firefox") {
    return [
      "اضغط أيقونة الدرع أو القفل يسار شريط العنوان.",
      'اضغط «مُهيّأ» (Connected / Settings).',
      'ضع الميكروفون على «سؤال» أو «السماح»، ثم أعد تحميل الصفحة.',
    ];
  }
  if (browser === "safari") {
    return [
      'من قائمة Safari ‹ ‹التفضيلات› ثم «المواقع».',
      'اختر «الميكروفون» من القائمة اليسرى.',
      'ضع هذا الموقع على «سؤال» أو «السماح» وأعد تحميل الصفحة.',
    ];
  }
  return [
    "اضغط أيقونة القفل أو الإعدادات يسار شريط العنوان.",
    "اختر «إذن الموقع» ثم «الميكروفون».",
    "اجعله «سؤال» أو «السماح» وأعد تحميل الصفحة.",
  ];
}
