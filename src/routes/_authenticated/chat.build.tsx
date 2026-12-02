import { createFileRoute } from "@tanstack/react-router";
import { Creator } from "@/components/Creator";

export const Route = createFileRoute("/_authenticated/chat/build")({
  head: () => ({
    meta: [
      { title: "Build App — m.i.h ai" },
      { name: "description", content: "حوّل فكرتك إلى هيكل تطبيق كامل مع الصفحات والميزات والكود." },
      { property: "og:title", content: "Build App — m.i.h ai" },
      { property: "og:description", content: "حوّل فكرتك إلى هيكل تطبيق كامل." },
    ],
  }),
  component: () => (
    <Creator
      type="app"
      title="Build App"
      subtitle="اكتب فكرة تطبيقك، وسيبنيه m.i.h ai كتطبيق حقيقي تجربه وتحمّله."
      placeholder="مثال: تطبيق لحجز مواعيد الحلاقة مع تذكيرات ودفع إلكتروني…"
      button="إنشاء التطبيق"
      fileName="mih-app-plan.md"
    />
  ),
});
