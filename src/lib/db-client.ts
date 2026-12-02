// عميل Supabase مرن للجداول/الدوال الجديدة (الملف المولَّد types.ts لا يعرفها). RLS يحمي كل شيء على الخادم.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from "@/integrations/supabase/client";
export const sb = supabase as unknown as {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => any;
};
