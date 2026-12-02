// كشف بيئة Capacitor دون استيراد الحزمة (تعمل على الويب والـ SSR بأمان).
/* eslint-disable @typescript-eslint/no-explicit-any */
export function isNative(): boolean {
  if (typeof window === "undefined") return false;
  const c = (window as any).Capacitor;
  return !!c?.isNativePlatform?.();
}
export const isAndroid = () => typeof window !== "undefined" && (window as any).Capacitor?.getPlatform?.() === "android";
