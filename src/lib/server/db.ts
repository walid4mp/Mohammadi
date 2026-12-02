// واجهة قاعدة بيانات «مرنة» للجداول الجديدة (الملف المولَّد types.ts لا يعرفها بعد).
// بعد تطبيق الهجرات يمكنك توليد الأنواع الكاملة: npx supabase gen types typescript --project-id <id> > src/integrations/supabase/types.ts
/* eslint-disable @typescript-eslint/no-explicit-any */
export type LooseDb = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => any;
  auth: any;
  storage: any;
};

export async function adminDb(): Promise<LooseDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as LooseDb;
}

export const loose = (client: unknown): LooseDb => client as LooseDb;
