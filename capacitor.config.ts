import type { CapacitorConfig } from "@capacitor/cli";

// CAP_SERVER_URL = the deployed backend (Render) URL, e.g. https://mih-ai.onrender.com
const url = process.env.CAP_SERVER_URL;
if (!url && process.env.CI) throw new Error("CAP_SERVER_URL is required for release builds");

const config: CapacitorConfig = {
  appId: process.env.ANDROID_PACKAGE_NAME ?? "com.mih.ai",
  appName: "M.I.H AI",
  webDir: "www",
  ...(url ? { server: { url, androidScheme: "https", cleartext: false } } : {}),
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: "#0b0b12", showSpinner: false },
  },
};
export default config;
