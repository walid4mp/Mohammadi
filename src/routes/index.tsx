import { createFileRoute, Link } from "@tanstack/react-router";
import { MessageSquare, Image as ImageIcon, Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "m.i.h ai — دردشة، صور وفيديو بالذكاء الاصطناعي" },
      { name: "description", content: "قوة ChatGPT و Gemini في تطبيق واحد: دردشة ذكية، توليد صور Banana وتوليد فيديو." },
      { property: "og:title", content: "m.i.h ai" },
      { property: "og:description", content: "دردشة، صور وفيديو بالذكاء الاصطناعي في مكان واحد." },
    ],
  }),
  component: Index,
});

const features = [
  { icon: MessageSquare, t: "دردشة GPT و Gemini", d: "بدّل بين المحرّكين في نفس المحادثة", c: "text-primary" },
  { icon: ImageIcon, t: "صور Banana", d: "اكتب برومبت واحصل على صورة فوراً", c: "text-banana" },
  { icon: Clapperboard, t: "توليد فيديو", d: "حوّل وصفك إلى مقطع فيديو قصير", c: "text-reel" },
];

function Index() {
  return (
    <main className="bg-glow min-h-screen px-5 py-10">
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <Logo size="lg" />
        <h1 className="mt-10 text-3xl font-bold leading-snug sm:text-4xl">
          ذكاء واحد. <span className="text-primary">كل شيء.</span>
        </h1>
        <p className="mt-3 text-muted-foreground">اسأل، ارسم، وصوّر — في محادثة واحدة.</p>
        <Button asChild size="lg" className="mt-8 rounded-full px-10">
          <Link to="/chat">ابدأ الآن</Link>
        </Button>
        <div className="mt-12 grid w-full gap-3">
          {features.map((f) => (
            <div key={f.t} className="flex items-center gap-4 rounded-2xl border bg-card p-4 text-start">
              <f.icon className={`h-6 w-6 shrink-0 ${f.c}`} />
              <div>
                <div className="font-semibold">{f.t}</div>
                <div className="text-sm text-muted-foreground">{f.d}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
