import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { micFixSteps, type MicState } from "@/lib/mic-permission";

export function MicHelpDialog({
  open,
  state,
  onClose,
  onRetry,
}: {
  open: boolean;
  state: MicState;
  onClose: () => void;
  onRetry: () => void;
}) {
  const denied = state === "denied";
  const steps = denied ? micFixSteps() : [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md text-right" dir="rtl">
        <DialogHeader className="items-end">
          <DialogTitle>{denied ? "الميكروفون محظور — فعّله باش نهضر معاك" : "نحتاج الميكروفون باش نكتبلك"}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {denied
              ? "المتصفح منع الميكروفون على هذا الموقع. فعّله بالسويعات التالية، من بعد ارجع جرّب."
              : "m.i.h ai يحوّل اللي تهدر بيه لكلام مكتوب في خانة الرسالة. الصوت ما يتسجلش وما يتبعتش لحتى ما تضغط إرسال."}
          </DialogDescription>
        </DialogHeader>

        {denied ? (
          <ol className="m-0 list-decimal space-y-2 rounded-2xl border bg-secondary/50 p-4 pe-8 text-sm leading-relaxed">
            {steps.map((s) => (
              <li key={s} className="text-foreground">
                {s}
              </li>
            ))}
          </ol>
        ) : (
          <ul className="m-0 space-y-2 rounded-2xl border bg-secondary/50 p-4 text-sm leading-relaxed">
            <li>متصفحك غادي يسألك: «السماح باستخدام الميكروفون؟» — اضغط «السماح».</li>
            <li>من بعد اضغط الميكروفون الأحمر وهدر، الكلام يتكتب وحدو.</li>
            <li>إذا ضغطت «حظر» بالغلط، غادي نوريك هنا طريقة ترجّع الإذن.</li>
          </ul>
        )}

        <div className="flex gap-2 pt-1">
          <Button className="flex-1" onClick={onRetry}>
            {denied ? "جرّب مرة أخرى" : "يلا، فعّل الميكروفون"}
          </Button>
          <Button variant="outline" className="flex-1" onClick={onClose}>
            لاحقًا
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
