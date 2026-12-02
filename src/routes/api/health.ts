import { createFileRoute } from "@tanstack/react-router";

// Health Check لـ Render (healthCheckPath). لا يكشف تفاصيل داخلية.
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        let db = false;
        try {
          const { adminDb } = await import("@/lib/server/db");
          const admin = await adminDb();
          const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000));
          const q = Promise.resolve(admin.from("app_settings").select("key").limit(1));
          const { error } = (await Promise.race([q, timeout])) as { error: unknown };
          db = !error;
        } catch {
          db = false;
        }
        return new Response(JSON.stringify({ status: db ? "ok" : "degraded", db, time: new Date().toISOString() }), {
          status: db ? 200 : 503,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      },
    },
  },
});
