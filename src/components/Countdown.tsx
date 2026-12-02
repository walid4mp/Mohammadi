import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/platform-data";

/** عدّاد تنازلي يعتمد على توقيت الخادم (server_now) حتى لا يؤثر تغيير ساعة الهاتف. */
export function Countdown({ target, serverNow, onDone }: { target: string; serverNow: string; onDone?: () => void }) {
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const [left, setLeft] = useState(() => new Date(target).getTime() - (Date.now() + offset));
  useEffect(() => {
    const tick = () => {
      const l = new Date(target).getTime() - (Date.now() + offset);
      setLeft(l);
      if (l <= 0) onDone?.();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target, offset, onDone]);
  return <span dir="ltr" className="font-display tabular-nums">{formatCountdown(left)}</span>;
}
