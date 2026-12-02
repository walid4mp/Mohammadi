import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, verify, createPublicKey } from "node:crypto";
import { verifyAdmobSsv, parseSsvQuery } from "../src/lib/server/admob-ssv.ts";
import {
  mapSubscription, grantsAccess, decodeRtdn, parseServiceAccount, signServiceAccountJwt, getAccessToken,
  fetchSubscriptionV2, PlayError, acknowledgeSubscription,
} from "../src/lib/server/play-billing.ts";
import { hasPermission, permissionsFor, parseAdminEmails } from "../src/lib/server/rbac.ts";
import { mapPgError, spendPoints, refundPoints, rateLimitFor, checkRate, PointsError, videoFeature } from "../src/lib/server/points.ts";

const b64url = (b: Buffer) => b.toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/* ---------------- AdMob SSV ---------------- */
const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = ec.publicKey.export({ type: "spki", format: "pem" }).toString();
function signedQuery(content: string, keyId = "3335741209") {
  const sig = sign("sha256", Buffer.from(content), { key: ec.privateKey, dsaEncoding: "der" });
  return `${content}&signature=${b64url(sig)}&key_id=${keyId}`;
}
const keys = async () => [{ keyId: 3335741209, pem }];
const CONTENT = "ad_network=5450213213286189855&ad_unit=123&custom_data=claim-1&reward_amount=25&reward_item=points&timestamp=1700000000000&transaction_id=ABC123&user_id=u-1";

test("SSV: valid signature accepted and params parsed", async () => {
  const r = await verifyAdmobSsv(signedQuery(CONTENT), keys);
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.params.custom_data, "claim-1"); assert.equal(r.params.user_id, "u-1"); assert.equal(r.params.transaction_id, "ABC123"); }
});
test("SSV: tampered reward rejected", async () => {
  const q = signedQuery(CONTENT).replace("reward_amount=25", "reward_amount=2500");
  const r = await verifyAdmobSsv(q, keys);
  assert.deepEqual(r, { ok: false, reason: "bad_signature" });
});
test("SSV: tampered user rejected", async () => {
  const r = await verifyAdmobSsv(signedQuery(CONTENT).replace("user_id=u-1", "user_id=u-2"), keys);
  assert.equal(r.ok, false);
});
test("SSV: signature from another key rejected", async () => {
  const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const sig = sign("sha256", Buffer.from(CONTENT), { key: other.privateKey, dsaEncoding: "der" });
  const r = await verifyAdmobSsv(`${CONTENT}&signature=${b64url(sig)}&key_id=3335741209`, keys);
  assert.deepEqual(r, { ok: false, reason: "bad_signature" });
});
test("SSV: unknown key id / missing signature / missing key id", async () => {
  assert.deepEqual(await verifyAdmobSsv(signedQuery(CONTENT, "999"), keys), { ok: false, reason: "unknown_key" });
  assert.deepEqual(await verifyAdmobSsv(CONTENT, keys), { ok: false, reason: "no_signature" });
  assert.deepEqual(await verifyAdmobSsv(`${CONTENT}&signature=abc`, keys), { ok: false, reason: "no_key_id" });
});
test("SSV: stale notification rejected when maxAge set", async () => {
  const r = await verifyAdmobSsv(signedQuery(CONTENT), keys, { now: 1700000000000 + 3_600_000, maxAgeMs: 600_000 });
  assert.deepEqual(r, { ok: false, reason: "stale" });
  const ok = await verifyAdmobSsv(signedQuery(CONTENT), keys, { now: 1700000000000 + 1000, maxAgeMs: 600_000 });
  assert.equal(ok.ok, true);
});
test("SSV: parse keeps url-encoded values", () => {
  const p = parseSsvQuery("a=1&custom_data=x%20y&signature=s&key_id=1");
  assert.equal(p?.signedContent, "a=1&custom_data=x%20y");
  assert.equal(p?.params.custom_data, "x y");
});

/* ---------------- Google Play ---------------- */
const plans = [
  { id: "basic", tier: 1, google_product_id: "mih_basic", google_base_plan_monthly: "monthly", google_base_plan_yearly: "yearly" },
  { id: "pro", tier: 2, google_product_id: "mih_pro", google_base_plan_monthly: "monthly", google_base_plan_yearly: "yearly" },
];
const future = new Date(Date.now() + 20 * 86400_000).toISOString();
const resp = (over: Record<string, unknown> = {}) => ({
  startTime: "2026-11-01T00:00:00Z", subscriptionState: "SUBSCRIPTION_STATE_ACTIVE", latestOrderId: "GPA.1",
  acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING", externalAccountIdentifiers: { obfuscatedExternalAccountId: "user-1" },
  lineItems: [{ productId: "mih_pro", expiryTime: future, latestSuccessfulOrderId: "GPA.1",
    autoRenewingPlan: { autoRenewEnabled: true, recurringPrice: { currencyCode: "USD", units: "9", nanos: 990000000 } },
    offerDetails: { basePlanId: "yearly" } }], ...over,
});
test("Play: maps product -> plan, period, price", () => {
  const m = mapSubscription(resp(), plans);
  assert.equal(m.planId, "pro"); assert.equal(m.period, "yearly"); assert.equal(m.status, "active");
  assert.equal(m.amount, 9.99); assert.equal(m.currency, "USD"); assert.equal(m.acknowledged, false); assert.equal(m.obfuscatedAccountId, "user-1");
});
test("Play: unknown product rejected (no invented plans)", () => {
  assert.throws(() => mapSubscription(resp({ lineItems: [{ productId: "other" }] }), plans), (e: unknown) => e instanceof PlayError && e.code === "unknown_product");
  assert.throws(() => mapSubscription({}, plans), (e: unknown) => e instanceof PlayError && e.code === "invalid_purchase");
});
test("Play: state mapping and access", () => {
  const st = (s: string) => mapSubscription(resp({ subscriptionState: s }), plans);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_ACTIVE")), true);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_CANCELED")), true, "canceled keeps access until expiry");
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_IN_GRACE_PERIOD")), true);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_ON_HOLD")), false);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_PAUSED")), false);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_EXPIRED")), false);
  assert.equal(grantsAccess(st("SUBSCRIPTION_STATE_PENDING")), false, "pending purchase is NOT access");
  assert.equal(grantsAccess({ status: "active", end: "2000-01-01T00:00:00Z" }), false, "expired time");
});
test("Play: service account parse (json, base64, escaped newlines)", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const json = JSON.stringify({ client_email: "sa@x.iam.gserviceaccount.com", private_key: key });
  assert.equal(parseServiceAccount(json)?.client_email, "sa@x.iam.gserviceaccount.com");
  assert.equal(parseServiceAccount(Buffer.from(json).toString("base64"))?.client_email, "sa@x.iam.gserviceaccount.com");
  assert.equal(parseServiceAccount(JSON.stringify({ client_email: "a", private_key: key.replace(/\n/g, "\\n") }))?.private_key, key);
  assert.equal(parseServiceAccount("not json"), null);
  assert.equal(parseServiceAccount(undefined), null);
});
test("Play: service-account JWT is valid RS256 and token exchange works (mock)", async () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = { client_email: "sa@x", private_key: rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
  const jwt = signServiceAccountJwt(sa, 1_700_000_000);
  const [h, c, s] = jwt.split(".");
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${c}`), rsa.publicKey, Buffer.from(s!, "base64url")));
  const claim = JSON.parse(Buffer.from(c!, "base64url").toString());
  assert.equal(claim.scope, "https://www.googleapis.com/auth/androidpublisher"); assert.equal(claim.exp - claim.iat, 3600);
  let calls = 0;
  const f = (async (_u: string, init: { body: URLSearchParams }) => { calls++; assert.equal(init.body.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer"); return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 })); }) as unknown as typeof fetch;
  assert.equal(await getAccessToken(sa, f), "tok");
  assert.equal(await getAccessToken(sa, f), "tok"); assert.equal(calls, 1, "token cached");
});
test("Play: API errors map to PlayError; acknowledge tolerates already-acknowledged", async () => {
  const f404 = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
  await assert.rejects(fetchSubscriptionV2("pkg", "t", "a", f404), (e: unknown) => e instanceof PlayError && e.code === "invalid_purchase");
  const f500 = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
  await assert.rejects(fetchSubscriptionV2("pkg", "t", "a", f500), (e: unknown) => e instanceof PlayError && e.code === "google_error");
  const f400 = (async () => new Response("", { status: 400 })) as unknown as typeof fetch;
  await acknowledgeSubscription("pkg", "sku", "t", "a", f400);
  await assert.rejects(acknowledgeSubscription("pkg", "sku", "t", "a", f500));
  let url = "";
  const fok = (async (u: string) => { url = u; return new Response(JSON.stringify(resp())); }) as unknown as typeof fetch;
  const r = await fetchSubscriptionV2("com.mih.ai", "tok/with+chars", "a", fok);
  assert.match(url, /applications\/com\.mih\.ai\/purchases\/subscriptionsv2\/tokens\/tok%2Fwith%2Bchars$/); assert.equal(r.latestOrderId, "GPA.1");
});
test("Play: RTDN decode", () => {
  const msg = { packageName: "p", subscriptionNotification: { notificationType: 2, purchaseToken: "tok", subscriptionId: "mih_pro" } };
  const body = { message: { data: Buffer.from(JSON.stringify(msg)).toString("base64") } };
  assert.equal(decodeRtdn(body)?.subscriptionNotification?.purchaseToken, "tok");
  assert.equal(decodeRtdn({}), null); assert.equal(decodeRtdn({ message: { data: "%%%" } }), null);
});

/* ---------------- RBAC ---------------- */
test("RBAC: role matrix", () => {
  assert.ok(hasPermission(["admin"], "settings.manage"));
  assert.ok(!hasPermission(["moderator"], "settings.manage"));
  assert.ok(!hasPermission(["finance"], "users.moderate"));
  assert.ok(hasPermission(["moderator"], "users.moderate"));
  assert.ok(hasPermission(["finance"], "payments.read"));
  assert.ok(!hasPermission(["moderator"], "payments.read"));
  assert.ok(!hasPermission(["user"], "stats.read"));
  assert.ok(!hasPermission([], "stats.read"));
  assert.ok(hasPermission(["user", "finance"], "plans.manage"));
  assert.ok(!hasPermission(["finance", "moderator"], "points.adjust"), "points.adjust is admin only");
  assert.equal(permissionsFor(["user"]).length, 0);
  assert.deepEqual(parseAdminEmails(" A@x.com, b@Y.com ,,"), ["a@x.com", "b@y.com"]);
});

/* ---------------- Points helpers ---------------- */
test("Points: error mapping and spend/refund wrappers", async () => {
  assert.equal(mapPgError("insufficient_points").status, 402);
  assert.equal(mapPgError("xx account_blocked").code, "account_blocked");
  assert.equal(mapPgError("???").code, "unknown");
  const ok = { rpc: async (fn: string, a?: Record<string, unknown>) => { assert.equal(fn, "spend_points_for"); assert.equal(a?._feature, "video_5"); return { data: { charged: 100, balance: 100, tx_id: 7 }, error: null }; } };
  assert.deepEqual(await spendPoints(ok, "u", "video_5"), { charged: 100, balance: 100, txId: 7 });
  const bad = { rpc: async () => ({ data: null, error: { message: "insufficient_points" } }) };
  await assert.rejects(spendPoints(bad, "u", "video_5"), (e: unknown) => e instanceof PointsError && e.code === "insufficient_points");
  let called = 0; const spy = { rpc: async () => { called++; return { data: true, error: null }; } };
  await refundPoints(spy, "u", null); assert.equal(called, 0); await refundPoints(spy, "u", 7); assert.equal(called, 1);
  assert.equal(videoFeature(5), "video_5"); assert.equal(videoFeature(10), "video_10");
});
test("Points: rate limit scales with plan priority", async () => {
  assert.equal(rateLimitFor(20, 0), 20); assert.equal(rateLimitFor(20, 3), 80);
  const blocked = { rpc: async () => ({ data: false, error: null }) };
  await assert.rejects(checkRate(blocked, "u", "chat", 20, 0), (e: unknown) => e instanceof PointsError && e.code === "rate_limited");
  const broken = { rpc: async () => ({ data: null, error: { message: "db down" } }) };
  await checkRate(broken, "u", "chat", 20, 0); // fail-open
});

// ---- Gemini client (mocked fetch) ----
import { findVideo, streamChat, generateImage, GeminiError } from "../src/lib/server/gemini.ts";

test("gemini: findVideo locates nested video parts", () => {
  assert.deepEqual(findVideo({ steps: [{ type: "model_output", content: [{ type: "video", data: "QQ==" }] }] }), { data: "QQ==" });
  assert.deepEqual(findVideo({ steps: [{ content: [{ type: "video", uri: "files/abc" }] }] }), { uri: "files/abc" });
  assert.equal(findVideo({ steps: [] }), null);
});

test("gemini: streamChat parses SSE and sends key header", async () => {
  process.env["GEMINI_API_KEY"] = "k";
  const sse = 'data: {"candidates":[{"content":{"parts":[{"text":"Sal"}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"ut"},{"text":"hid","thought":true}]}}]}\n\n';
  let seen: { url: string; key: string | null; body: any } | null = null;
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: any) => {
    seen = { url, key: new Headers(init.headers).get("x-goog-api-key"), body: JSON.parse(init.body) };
    return new Response(sse, { status: 200 });
  }) as any;
  try {
    let out = "";
    for await (const d of streamChat({ model: "m", system: "S", messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "yo" }] })) out += d;
    assert.equal(out, "Salut");
    assert.equal(seen!.key, "k");
    assert.match(seen!.url, /models\/m:streamGenerateContent\?alt=sse/);
    assert.equal(seen!.body.contents[1].role, "model");
    assert.equal(seen!.body.systemInstruction.parts[0].text, "S");
  } finally { globalThis.fetch = orig; }
});

test("gemini: image decode and error mapping", async () => {
  process.env["GEMINI_API_KEY"] = "k";
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from("PNG").toString("base64"), mimeType: "image/png" } }] } }] }))) as any;
  try { const r = await generateImage("x"); assert.equal(Buffer.from(r.bytes).toString(), "PNG"); } finally { globalThis.fetch = orig; }
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429 })) as any;
  try { await assert.rejects(() => generateImage("x"), (e: any) => e instanceof GeminiError && e.httpStatus === 429); } finally { globalThis.fetch = orig; }
});
