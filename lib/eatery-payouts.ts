import "server-only";
import { getStripe } from "@/lib/stripe/client";
import { getPayoutStatus, type ConnectStripe, type PayoutStatus } from "@/lib/stripe/connect";

/** Payout status for several eateries at once (status only). A Stripe outage reads as "unknown". */
export async function payoutStatuses(accounts: Array<{ id: string; accountId: string | null }>): Promise<Map<string, PayoutStatus>> {
  let stripe: ConnectStripe | null = null;
  try {
    stripe = getStripe() as unknown as ConnectStripe;
  } catch {
    stripe = null;
  }
  const entries = await Promise.all(
    accounts.map(async ({ id, accountId }) => {
      if (!accountId) return [id, "not_connected"] as const;
      if (!stripe) return [id, "unknown"] as const;
      return [id, await getPayoutStatus(stripe, accountId)] as const;
    }),
  );
  return new Map(entries);
}
