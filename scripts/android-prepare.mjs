#!/usr/bin/env node
// Patches the Capacitor-generated android/ project for release:
// manifest permissions + AdMob app id, applicationId, version, release signing.
import fs from "node:fs";
import path from "node:path";

const root = process.argv[2] ?? "android";
const env = process.env;
const pkg = env.ANDROID_PACKAGE_NAME ?? "com.mih.ai";
const admob = env.ADMOB_APP_ID || "ca-app-pub-3940256099942544~3347511713"; // Google TEST app id
const versionCode = env.ANDROID_VERSION_CODE ?? env.GITHUB_RUN_NUMBER ?? "1";
const versionName = env.ANDROID_VERSION_NAME ?? "1.0." + versionCode;

const manifestPath = path.join(root, "app/src/main/AndroidManifest.xml");
const gradlePath = path.join(root, "app/build.gradle");

export function patchManifest(xml, admobId) {
  const perms = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "com.google.android.gms.permission.AD_ID",
  ];
  for (const p of perms) {
    if (!xml.includes(`"${p}"`)) xml = xml.replace(/<\/manifest>/, `    <uses-permission android:name="${p}" />\n</manifest>`);
  }
  xml = xml.replace(/\s*<meta-data[^>]*com\.google\.android\.gms\.ads\.APPLICATION_ID[^>]*\/>/g, "");
  xml = xml.replace(/<\/application>/, `    <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="${admobId}" />\n    </application>`);
  return xml;
}

export function patchGradle(g, o) {
  g = g.replace(/applicationId\s+"[^"]*"/, `applicationId "${o.pkg}"`);
  g = g.replace(/versionCode\s+\d+/, `versionCode ${o.versionCode}`);
  g = g.replace(/versionName\s+"[^"]*"/, `versionName "${o.versionName}"`);
  if (o.signing && !g.includes("mihRelease")) {
    g = g.replace(/android\s*\{/, `android {\n    signingConfigs {\n        mihRelease {\n            storeFile file(System.getenv("MIH_KEYSTORE_PATH"))\n            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")\n            keyAlias System.getenv("ANDROID_KEY_ALIAS")\n            keyPassword System.getenv("ANDROID_KEY_PASSWORD")\n        }\n    }`);
    g = g.replace(/buildTypes\s*\{\s*release\s*\{/, `buildTypes {\n        release {\n            signingConfig signingConfigs.mihRelease`);
  }
  return g;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(manifestPath, patchManifest(fs.readFileSync(manifestPath, "utf8"), admob));
  const signing = !!(env.MIH_KEYSTORE_PATH && env.ANDROID_KEYSTORE_PASSWORD && env.ANDROID_KEY_ALIAS);
  fs.writeFileSync(gradlePath, patchGradle(fs.readFileSync(gradlePath, "utf8"), { pkg, versionCode, versionName, signing }));
  console.log(`prepared: ${pkg} v${versionName}(${versionCode}) signing=${signing} admob=${env.ADMOB_APP_ID ? "custom" : "TEST"}`);
}
