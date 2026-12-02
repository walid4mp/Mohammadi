export function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-14 w-14 text-2xl" : "h-8 w-8 text-sm";
  return (
    <div className="flex items-center gap-2" dir="ltr">
      <div
        className={`${box} grid place-items-center rounded-xl bg-primary font-display font-bold text-primary-foreground`}
      >
        m
      </div>
      <span className={`font-display font-bold tracking-tight ${size === "lg" ? "text-4xl" : "text-lg"}`}>
        m.i.h <span className="text-primary">ai</span>
      </span>
    </div>
  );
}
