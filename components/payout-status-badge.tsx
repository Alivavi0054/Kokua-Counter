import { Badge } from "@/components/ui/badge";
import type { PayoutStatus } from "@/lib/stripe/connect";

export const PAYOUT_STATUS_COPY: Record<PayoutStatus, { label: string; tone: "success" | "warning" | "destructive" | "outline" }> = {
  connected: { label: "Connected", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  restricted: { label: "Restricted", tone: "destructive" },
  not_connected: { label: "Not connected", tone: "outline" },
  unknown: { label: "Status unavailable", tone: "outline" },
};

/** Payout status only. Bank details and identity data stay with Stripe and are never shown here. */
export function PayoutStatusBadge({ status }: { status: PayoutStatus }) {
  const copy = PAYOUT_STATUS_COPY[status];
  return <Badge variant={copy.tone} className="whitespace-nowrap">{copy.label}</Badge>;
}
