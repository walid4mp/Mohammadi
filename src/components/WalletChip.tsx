import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Coins } from "lucide-react";
import { walletQuery } from "@/lib/platform-data";
import { useI18n } from "@/lib/i18n";

export function WalletChip({ onPick }: { onPick?: () => void }) {
  const { t } = useI18n();
  const { data } = useQuery(walletQuery);
  return (
    <Link to="/chat/wallet" onClick={onPick} activeProps={{ className: "bg-sidebar-accent" }}
      className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-primary/30 px-3 py-2 text-sm hover:bg-sidebar-accent">
      <span className="flex items-center gap-1.5"><Coins className="h-4 w-4 text-primary" /> {t("nav.wallet")}</span>
      <span className="font-display font-bold tabular-nums" dir="ltr">{data ? data.balance : "…"}</span>
    </Link>
  );
}
