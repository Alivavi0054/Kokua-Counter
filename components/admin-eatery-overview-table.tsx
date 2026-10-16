import { AdminEateryCeilingForm } from "@/components/admin-eatery-ceiling-form";
import { EateryActiveToggle } from "@/components/admin-eatery-toggle";
import { SettleEateryButton } from "@/components/admin-settle-eatery-button";
import { PayoutStatusBadge } from "@/components/payout-status-badge";
import { Badge } from "@/components/ui/badge";
import { TableShell } from "@/components/ui/table-shell";
import type { EateryOverviewRow, sumOverview } from "@/lib/eatery";
import type { PayoutStatus } from "@/lib/stripe/connect";
import { formatUsdFromCents } from "@/lib/utils";

export type AdminEateryRow = EateryOverviewRow & {
  address?: string;
  contact_email?: string;
  payout_status: PayoutStatus;
  /** Has the eatery admin accepted the current eatery agreement (needed before staff tips are sent)? */
  agreement_accepted?: boolean;
};

/**
 * Owner admin: every eatery's meals, staff tips and payouts, with a total row. With `actions`, also
 * the controls (on/off, daily meal ceiling, settle). Payout status only: never bank details.
 */
export function AdminEateryOverviewTable({
  rows,
  totals,
  actions = false,
}: {
  rows: AdminEateryRow[];
  totals: ReturnType<typeof sumOverview>;
  actions?: boolean;
}) {
  const usd = formatUsdFromCents;
  return (
    <TableShell minWidth={actions ? "64rem" : "56rem"}>
      <thead className="bg-muted/70 text-muted-foreground">
        <tr>
          <th className="px-4 py-3 font-medium">Eatery</th>
          <th className="px-4 py-3 text-right font-medium">Today</th>
          <th className="px-4 py-3 text-right font-medium">30 days</th>
          <th className="px-4 py-3 text-right font-medium">All time</th>
          <th className="px-4 py-3 text-right font-medium">Staff tips</th>
          <th className="px-4 py-3 text-right font-medium">Owed</th>
          <th className="px-4 py-3 text-right font-medium">Paid out</th>
          <th className="px-4 py-3 font-medium">Payouts</th>
          <th className="px-4 py-3 font-medium">Agreement</th>
          <th className="px-4 py-3 text-right font-medium">{actions ? "Daily limit / ceiling" : "Daily limit"}</th>
          {actions ? <th className="px-4 py-3 text-right font-medium">Action</th> : null}
        </tr>
      </thead>
      <tbody className="divide-y">
        {rows.map((row) => (
          <tr key={row.eatery_id}>
            <td className="px-4 py-3">
              <p className="font-medium text-foreground">{row.name}</p>
              <p className="text-xs text-muted-foreground">
                {row.island}
                {row.is_active ? "" : " · inactive"}
                {row.daily_meal_limit === 0 ? " · paused" : ""}
              </p>
            </td>
            <td className="px-4 py-3 text-right tabular-nums">{row.meals_today}</td>
            <td className="px-4 py-3 text-right tabular-nums">{row.meals_30d}</td>
            <td className="px-4 py-3 text-right tabular-nums">
              {row.meals_total}
              <span className="block text-xs text-muted-foreground">{usd(row.meal_value_total_cents)}</span>
            </td>
            <td className="px-4 py-3 text-right tabular-nums">{usd(row.staff_tips_total_cents)}</td>
            <td className="px-4 py-3 text-right tabular-nums">{usd(row.unsettled_meal_cents + row.unsettled_tip_cents)}</td>
            <td className="px-4 py-3 text-right tabular-nums">{usd(row.paid_meal_cents + row.paid_tip_cents)}</td>
            <td className="px-4 py-3"><PayoutStatusBadge status={row.payout_status} /></td>
            <td className="px-4 py-3">
              <Badge variant={row.agreement_accepted ? "success" : "warning"} className="whitespace-nowrap">{row.agreement_accepted ? "Accepted" : "Not accepted"}</Badge>
            </td>
            <td className="px-4 py-3 text-right tabular-nums">
              {row.daily_meal_limit === 0 ? <Badge variant="warning">Paused</Badge> : row.daily_meal_limit}
              {actions ? (
                <div className="mt-2">
                  <AdminEateryCeilingForm eateryId={row.eatery_id} ceiling={row.meal_limit_ceiling} eateryName={row.name} />
                </div>
              ) : null}
            </td>
            {actions ? (
              <td className="px-4 py-3 text-right">
                <div className="flex flex-col items-end gap-2">
                  <EateryActiveToggle eateryId={row.eatery_id} isActive={row.is_active} />
                  <SettleEateryButton eateryId={row.eatery_id} isConnected={row.payout_status !== "not_connected"} />
                </div>
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t-2 bg-muted/40 font-semibold">
        <tr>
          <td className="px-4 py-3">All eateries</td>
          <td className="px-4 py-3 text-right tabular-nums">{totals.meals_today}</td>
          <td className="px-4 py-3 text-right tabular-nums">{totals.meals_30d}</td>
          <td className="px-4 py-3 text-right tabular-nums">
            {totals.meals_total}
            <span className="block text-xs font-normal text-muted-foreground">{usd(totals.meal_value_total_cents)}</span>
          </td>
          <td className="px-4 py-3 text-right tabular-nums">{usd(totals.staff_tips_total_cents)}</td>
          <td className="px-4 py-3 text-right tabular-nums">{usd(totals.unsettled_meal_cents + totals.unsettled_tip_cents)}</td>
          <td className="px-4 py-3 text-right tabular-nums">{usd(totals.paid_meal_cents + totals.paid_tip_cents)}</td>
          <td className="px-4 py-3" colSpan={actions ? 4 : 3} />
        </tr>
      </tfoot>
    </TableShell>
  );
}
