import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Mode = "chat" | "image" | "video";
export type Engine = "gpt" | "gemini" | "grok" | "claude";
export type VideoOpts = { duration: 5 | 10; aspect: "16:9" | "9:16" };

export const threadsQuery = queryOptions({
  queryKey: ["threads"],
  staleTime: 30_000,
  queryFn: async () => {
    const { data, error } = await supabase
      .from("threads")
      .select("id, title, updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const messagesQuery = (threadId: string) =>
  queryOptions({
    queryKey: ["messages", threadId],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("thread_id", threadId)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

export const PENDING_KEY = "mih-pending";
export type Pending = { threadId: string; text: string; mode: Mode; engine: Engine; video?: VideoOpts };
