import { createFileRoute } from "@tanstack/react-router";
import { Creator } from "@/components/Creator";

export const Route = createFileRoute("/_authenticated/chat/books")({
  head: () => ({
    meta: [
      { title: "كتب — m.i.h ai" },
      { name: "description", content: "اكتب فكرة كتاب واحصل على عنوان وملخص وفصول كاملة." },
      { property: "og:title", content: "كتب — m.i.h ai" },
      { property: "og:description", content: "ولّد كتابًا كاملًا من فكرة." },
    ],
  }),
  component: () => (
    <Creator
      type="book"
      title="كتب"
      subtitle="اكتب فكرة كتابك، واختر الطول، واحصل على عنوان وملخص وفهرس وفصول كاملة."
      placeholder="مثال: رواية عن شاب جزائري يكتشف سرًا قديمًا في الصحراء…"
      button="اكتب الكتاب"
      fileName="mih-book.md"
      options={[
        { id: "short", label: "قصير" },
        { id: "medium", label: "متوسط" },
        { id: "long", label: "طويل" },
      ]}
    />
  ),
});
