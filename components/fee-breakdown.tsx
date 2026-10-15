import { formatFeeRate } from "@/lib/fees";
import { cn, formatUsdFromCents } from "@/lib/utils";

/**
 * The one place a payment breakdown is rendered (checkout, confirmation, admin). Amounts always come
 * from the same calculation the server uses: donation + optional staff tip + operational fee (charged
 * on the donation only) = total charged.
 */
export function FeeBreakdown({
  donationCents,
  feeCents,
  feeRateBps,
  tipCents = 0,
  totalCents,
  showExplanation = true,
  className,
}: {
  donationCents: number;
  feeCents: number;
  feeRateBps: number;
  tipCents?: number;
  totalCents: number;
  showExplanation?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl border bg-secondary/40 p-4", className)} aria-label="Payment breakdown">
      <dl className="space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-4">
          <dt>Donation to the meal pool</dt>
          <dd className="font-medium tabular-nums">{formatUsdFromCents(donationCents)}</dd>
        </div>
        {tipCents > 0 ? (
          <div className="flex items-baseline justify-between gap-4">
            <dt>Tip for eatery staff</dt>
            <dd className="font-medium tabular-nums">{formatUsdFromCents(tipCents)}</dd>
          </div>
        ) : null}
        {feeRateBps > 0 || feeCents > 0 ? (
          <div className="flex items-baseline justify-between gap-4">
            <dt>
              Operational fee ({formatFeeRate(feeRateBps)})
              <span className="block text-xs text-muted-foreground">on the donation only</span>
            </dt>
            <dd className="font-medium tabular-nums">{formatUsdFromCents(feeCents)}</dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-4 border-t pt-2 text-base">
          <dt className="font-semibold">Total</dt>
          <dd className="font-serif text-lg font-semibold tabular-nums text-primary">{formatUsdFromCents(totalCents)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm font-medium text-primary">
        The meal pool receives the full {formatUsdFromCents(donationCents)}.
        {tipCents > 0 ? ` Eatery staff receive the full ${formatUsdFromCents(tipCents)} tip.` : null}
      </p>
      {showExplanation && feeCents > 0 ? (
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          The operational fee is added on top of your donation to help cover platform operating costs such as software, hosting and staff. It is not a
          donation, it does not go to the meal pool, and it is not a tip.
          {tipCents > 0 ? " No fee is taken from your tip: it goes to a separate staff tip pool and is paid to service staff at participating eateries." : null}
        </p>
      ) : null}
    </div>
  );
}
