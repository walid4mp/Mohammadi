// تسجيل الدخول بـ Google داخل تطبيق Android: جوجل تمنع OAuth داخل WebView، لذا نستخدم تسجيلاً أصلياً ثم signInWithIdToken.
// يتطلب VITE_GOOGLE_WEB_CLIENT_ID (OAuth Web client) + تفعيل Google provider في Supabase مع نفس العميل.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
import { isNative } from "./platform";

let ready = false;
export async function nativeGoogleSignIn(): Promise<void> {
  const clientId = import.meta.env["VITE_GOOGLE_WEB_CLIENT_ID"] as string | undefined;
  if (!clientId) throw new Error("google_not_configured");
  const { SocialLogin }: any = await import("@capgo/capacitor-social-login");
  if (!ready) {
    await SocialLogin.initialize({ google: { webClientId: clientId } });
    ready = true;
  }
  const res = await SocialLogin.login({ provider: "google", options: { scopes: ["email", "profile"] } });
  const idToken: string | undefined = res?.result?.idToken;
  if (!idToken) throw new Error("google_no_token");
  const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: idToken });
  if (error) throw error;
}

export async function webGoogleSignIn(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + "/chat" } });
  if (error) throw error;
}

export const googleSignIn = () => (isNative() ? nativeGoogleSignIn() : webGoogleSignIn());
