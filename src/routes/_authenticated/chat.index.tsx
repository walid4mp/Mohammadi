import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Composer } from "@/components/Composer";
import { PENDING_KEY, type Engine, type Mode, type VideoOpts } from "@/lib/chat-data";

export const Route = createFileRoute("/_authenticated/chat/")({
  component: NewChat,
});

function NewChat() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function start(text: string, mode: Mode, engine: Engine, video: VideoOpts) {
    setBusy(true);
    const { data, error } = await supabase
      .from("threads")
      .insert({ title: text.slice(0, 60) })
      .select("id")
      .single();
    if (error || !data) {
      setBusy(false);
      toast.error("تعذّر إنشاء المحادثة");
      return;
    }
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ threadId: data.id, text, mode, engine, video }));
    qc.invalidateQueries({ queryKey: ["threads"] });
    navigate({ to: "/chat/$threadId", params: { threadId: data.id } });
  }

  return (
    <div className="bg-glow flex flex-1 flex-col items-center justify-center px-4 pb-6">
      <h1 className="mb-8 text-center text-2xl font-bold sm:text-3xl">
        بماذا أساعدك <span className="text-primary">اليوم؟</span>
      </h1>
      <div className="w-full max-w-2xl">
        <Composer onSend={start} busy={busy} />
      </div>
    </div>
  );
}
