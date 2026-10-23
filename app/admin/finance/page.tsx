import type { Metadata } from "next";
import { Banknote, Clock, CreditCard, HandCoins, Hourglass, PiggyBank, Receipt, Scale, Store, TrendingUp, TriangleAlert, Undo2, Users, UtensilsCrossed, Wallet, Download, type LucideIcon } from "lucide-react";
import { StatCard, type StatTone } from "@/components/stat-card";
import { AdminFeeSettingsForm } from "@/components/admin-fee-settings-form";
import { AdminStaffTipForm } from "@/components/admin-staff-tip-form";
import { BackfillProcessorFeesButton, ReconcileRefundButton } from "@/components/admin-reconcile-buttons";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableShell } from "@/components/ui/table-shell";
import { requireRole } from "@/lib/auth/guards";
import { MEAL_VALUE_CENTS } from "@/lib/constants";
import {
  assessTipRunway,
  formatFeeRate,
  TIP_RUNWAY_ACCUMULATING_DAYS,
  TIP_RUNWAY_DRAINING_DAYS,
  TIP_RUNWAY_NET_OUTFLOW_DAYS,
  type TipRunwayStatus,
} from "@/lib/fees";
import {
  getCurrentFeeRateBps,
  getCurrentStaffTipSetting,
  getFinanceSummary,
  getReconciliation,
  getStaffTipRunway,
  listFeeSettings,
  listRecentRefunds,
  listStaffTipSettings,
} from "@/lib/finance";
import { formatUsdFromCents } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Finance",
  description: "Operational fees, staff tips, refunds, disputes and reconciliation.",
};

const runwayCopy: Record<TipRunwayStatus, { badge: string; tone: "success" | "warning" | "info" | "outline" | "destructive"; text: string }> = {
  empty: {
    badge: "Empty",
    tone: "destructive",
    text: "The tip pool has nothing left, so meals are being redeemed with no staff tip. Meals are not affected.",
  },
  draining: {
    badge: "Draining",
    tone: "warning",
    text: `Fewer than ${TIP_RUNWAY_DRAINING_DAYS} days of tips left, or tips arriving slower than they are drawn with under ${TIP_RUNWAY_NET_OUTFLOW_DAYS} days left. Lowering the percentage spreads the pool further; more tips at checkout refill it.`,
  },
  balanced: { badge: "Balanced", tone: "success", text: "Tips are being drawn at a sustainable pace." },
  accumulating: {
    badge: "Building up",
    tone: "info",
    text: `More than ${TIP_RUNWAY_ACCUMULATING_DAYS} days of tips are banked and tips are arriving at least as fast as they are drawn. Consider raising the percentage so the money reaches staff instead of sitting in the pool.`,
  },
  idle: { badge: "Idle", tone: "outline", text: "No meals were redeemed in this window, so the tip pool is not being drawn." },
};

const refundBadge = { succeeded: "success", pending: "info", requested: "warning", failed: "destructive", canceled: "outline" } as const;

function Metric({ label, value, detail, tone, icon, color = "lagoon" }: { label: string; value: string; detail?: string; tone?: "warning"; icon: LucideIcon; color?: StatTone }) {
  return <StatCard label={label} value={value} detail={detail} icon={icon} tone={tone === "warning" ? "warning" : color} />;
}

export default async function AdminFinancePage() {
  await requireRole("admin");
  const [summary, reconciliation, rateBps, history, refunds, tipSetting, tipHistory, runway] = await Promise.all([
    getFinanceSummary(),
    getReconciliation(),
    getCurrentFeeRateBps(),
    listFeeSettings(10),
    listRecentRefunds(25),
    getCurrentStaffTipSetting(),
    listStaffTipSettings(10),
    getStaffTipRunway(MEAL_VALUE_CENTS, 30),
  ]);
  const runwayState = runwayCopy[assessTipRunway(runway)];
  const usd = formatUsdFromCents;
  const currentMonth = new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Honolulu", year: "numeric", month: "2-digit" }).slice(0, 7);

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Admin"
        title="Finance"
        description="Donations, operational fees and staff tips are tracked in separate ledgers. Every figure below is derived from the ledgers, not from running totals."
      />

      {reconciliation.ok ? (
        <Alert variant="success">Ledgers reconcile: every contribution matches its ledger entries.</Alert>
      ) : (
        <Alert variant="destructive">
          {reconciliation.issues.length} reconciliation issue(s) found. Do not issue refunds until these are reviewed:{" "}
          {reconciliation.issues.slice(0, 3).map((issue) => `${String(issue.check)} (${String(issue.contribution_id).slice(0, 8)})`).join(", ")}
        </Alert>
      )}

      <section className="space-y-4" aria-labelledby="ops">
        <h2 id="ops" className="font-display text-xl font-bold text-foreground sm:text-2xl">Operational revenue</h2>
        <p className="text-sm text-muted-foreground">
          The operational fee funds platform costs. It is never counted as a donation, and gross fees are not profit: Stripe&apos;s processing fees and dispute costs are
          deducted below.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Operational fees charged" icon={Receipt} color="sun" value={usd(summary.fees_charged_cents)} detail="From confirmed payments" />
          <Metric label="Operational fees refunded" icon={Undo2} color="coral" value={usd(summary.fees_refunded_cents)} detail="Refunds and lost disputes" />
          <Metric label="Net fees retained" icon={PiggyBank} color="palm" value={usd(summary.net_fees_retained_cents)} detail="Before expenses" />
          <Metric label="Payment processor fees" icon={CreditCard} color="sky" value={usd(summary.processor_fees_cents)} detail="Kept by Stripe, even after refunds" />
          <Metric label="Dispute costs" icon={Scale} color="plum" value={usd(summary.dispute_fees_cents)} detail="Dispute fees charged by Stripe" />
          <Metric label="Net operational revenue" icon={TrendingUp} color="lagoon" value={usd(summary.net_operational_revenue_cents)} detail="After recorded expenses" />
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="pool">
        <h2 id="pool" className="font-display text-xl font-bold text-foreground sm:text-2xl">Meal pool (donations)</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Donations received" icon={HandCoins} color="lagoon" value={usd(summary.principal_credited_cents)} detail="Principal only, excludes fees" />
          <Metric label="Donations refunded" icon={Undo2} color="coral" value={usd(summary.principal_refunded_cents)} detail={`Includes ${usd(summary.chargeback_principal_cents)} lost to chargebacks`} />
          <Metric label="Net donations" icon={PiggyBank} color="palm" value={usd(summary.net_principal_cents)} />
          <Metric label="Meal pool balance" icon={Wallet} color="lagoon" value={usd(summary.pool_balance_cents)} detail="Available for meals only" tone={summary.pool_balance_cents < 0 ? "warning" : undefined} />
          <Metric label="Redeemed meal value" icon={UtensilsCrossed} color="coral" value={usd(summary.redeemed_value_cents)} />
          <Metric label="Eatery payouts" icon={Store} color="plum" value={usd(summary.settlements_paid_cents)} detail={`${usd(summary.settlements_pending_cents)} pending`} />
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="tips">
        <h2 id="tips" className="font-display text-xl font-bold text-foreground sm:text-2xl">Staff tip pool</h2>
        <p className="text-sm text-muted-foreground">
          Optional tips donors chose to add for eatery service staff. Kept apart from the meal pool and never subject to the operational fee. Each redeemed
          meal draws a staff tip from this pool; when the pool holds less than a full tip, what is left is paid and the draw is marked partial.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Tip pool balance" icon={Wallet} color="palm" value={usd(summary.tip_pool_balance_cents)} detail="Available for staff tips" tone={summary.tip_pool_balance_cents < 0 ? "warning" : undefined} />
          <Metric label="Tips received" icon={HandCoins} color="sun" value={usd(summary.tips_credited_cents)} detail={`${usd(summary.tips_refunded_cents)} refunded, ${usd(summary.chargeback_tip_cents)} of it to chargebacks`} />
          <Metric
            label="Staff tips drawn" icon={Users} color="sky"
            value={usd(summary.staff_tips_drawn_cents)}
            detail={`${summary.staff_tip_draws_full_count} full, ${summary.staff_tip_draws_partial_count} partial, ${summary.staff_tip_draws_none_count} with an empty pool`}
          />
          <Metric label="Staff tips paid to eateries" icon={Banknote} color="plum" value={usd(summary.staff_tips_paid_cents)} detail={`${usd(summary.staff_tips_pending_cents)} in progress, ${usd(summary.staff_tips_unsettled_cents)} not yet settled`} />
        </div>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Tip pool runway</CardTitle>
              <Badge variant={runwayState.tone}>{runwayState.badge}</Badge>
            </div>
            <CardDescription>
              Tip pool balance divided by what the current setting would draw at the last {runway.window_days} days&apos; redemption rate.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 rounded-2xl bg-muted/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Runway</p>
                <p className="font-display text-2xl font-extrabold tabular-nums text-foreground">
                  {runway.runway_days === null ? "—" : `${runway.runway_days.toLocaleString("en-US")} days`}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Meals per day</p>
                <p className="font-display text-2xl font-extrabold tabular-nums text-foreground">{runway.redemptions_per_day}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Tips in per day</p>
                <p className="font-display text-2xl font-extrabold tabular-nums text-foreground">{usd(runway.daily_inflow_cents)}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Tips wanted per day</p>
                <p className="font-display text-2xl font-extrabold tabular-nums text-foreground">{usd(runway.daily_demand_cents)}</p>
                <p className="text-xs text-muted-foreground">
                  {usd(runway.daily_drawn_cents)} actually drawn · net {runway.daily_inflow_cents - runway.daily_demand_cents < 0 ? "−" : "+"}
                  {usd(Math.abs(runway.daily_inflow_cents - runway.daily_demand_cents))}/day
                </p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {runwayState.text}
              {runway.partial_draws_in_window + runway.empty_draws_in_window > 0
                ? ` In this window ${runway.partial_draws_in_window} meal(s) got a partial tip and ${runway.empty_draws_in_window} got none.`
                : ""}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              Staff tip per meal: {tipSetting.rateBps === 0 ? "off" : `${formatFeeRate(tipSetting.rateBps)} of meal value, minimum ${usd(tipSetting.minCents)}`}
            </CardTitle>
            <CardDescription>
              A share of the meal value, so the tip keeps pace if the meal value changes. Currently up to {usd(runway.target_per_meal_cents)} per{" "}
              {usd(MEAL_VALUE_CENTS)} meal. This only changes how the tip pool is spent, never what a donor is charged.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <AdminStaffTipForm currentRateBps={tipSetting.rateBps} currentMinCents={tipSetting.minCents} mealValueCents={MEAL_VALUE_CENTS} />
            <TableShell minWidth="32rem">
              <thead>
                <tr><th className="px-4 py-3 font-medium">Effective</th><th className="px-4 py-3 font-medium">Share</th><th className="px-4 py-3 font-medium">Minimum</th><th className="px-4 py-3 font-medium">Reason</th></tr>
              </thead>
              <tbody className="divide-y">
                {tipHistory.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-3">{row.effective_at.startsWith("1970") ? "Launch default" : new Date(row.effective_at).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                    <td className="px-4 py-3 font-medium">{row.rate_bps === 0 ? "Off" : formatFeeRate(row.rate_bps)}</td>
                    <td className="px-4 py-3">{usd(row.min_cents)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{row.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4" aria-labelledby="attention">
        <h2 id="attention" className="font-display text-xl font-bold text-foreground sm:text-2xl">Needs attention</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Metric
            label="Outstanding recovery obligations" icon={TriangleAlert} color="coral"
            value={usd(summary.outstanding_recovery_cents)}
            detail={`Refunded or charged-back money that had already been used: ${usd(summary.outstanding_meal_recovery_cents)} for meals, ${usd(summary.outstanding_tip_recovery_cents)} for staff tips. Not recovered automatically.`}
            tone={summary.outstanding_recovery_cents > 0 ? "warning" : undefined}
          />
          <Metric
            label="Open disputes" icon={Scale} color="plum"
            value={String(summary.disputes_open_count)}
            detail={`${usd(summary.disputes_open_principal_cents)} donation + ${usd(summary.disputes_open_fee_cents)} fee + ${usd(summary.disputes_open_tip_cents)} tip at risk`}
            tone={summary.disputes_open_count > 0 ? "warning" : undefined}
          />
          <Metric
            label="Refunds in progress" icon={Hourglass} color="sky"
            value={String(summary.refunds_requested_count + summary.refunds_pending_count)}
            detail={`${summary.refunds_requested_count} awaiting Stripe, ${summary.refunds_pending_count} pending`}
            tone={summary.refunds_requested_count > 0 ? "warning" : undefined}
          />
          <Metric label="Unpaid checkouts" icon={Clock} color="sun" value={String(summary.pending_contributions_count)} detail={`${usd(summary.pending_contributions_total_cents)} not yet recognised`} />
        </div>
        <BackfillProcessorFeesButton />
      </section>

      <section className="space-y-4" aria-labelledby="fee">
        <h2 id="fee" className="font-display text-xl font-bold text-foreground sm:text-2xl">Operational fee setting</h2>
        <Card>
          <CardHeader>
            <CardTitle>Current fee: {formatFeeRate(rateBps)}</CardTitle>
            <CardDescription>Added on top of each donation. The donor sees it before paying, and the meal pool always receives the full donation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <AdminFeeSettingsForm currentRateBps={rateBps} />
            <TableShell minWidth="28rem">
              <thead>
                <tr><th className="px-4 py-3 font-medium">Effective</th><th className="px-4 py-3 font-medium">Rate</th><th className="px-4 py-3 font-medium">Reason</th></tr>
              </thead>
              <tbody className="divide-y">
                {history.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-3">{row.effective_at.startsWith("1970") ? "Launch default" : new Date(row.effective_at).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                    <td className="px-4 py-3 font-medium">{formatFeeRate(row.rate_bps)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{row.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4" aria-labelledby="statements">
        <h2 id="statements" className="font-display text-xl font-bold text-foreground sm:text-2xl">Monthly statements</h2>
        <Card>
          <CardHeader>
            <CardTitle>Download for your accountant</CardTitle>
            <CardDescription>CSV built from the ledgers in Hawaiʻi time: every entry, or a one-page summary of donations, fees, refunds, processing fees and dispute costs.</CardDescription>
          </CardHeader>
          <CardContent>
            <form method="get" action="/api/admin/finance/export" className="flex flex-wrap items-end gap-3">
              <div className="space-y-2">
                <Label htmlFor="statement-month">Month</Label>
                <Input id="statement-month" type="month" name="month" required defaultValue={currentMonth} max={currentMonth} className="w-48" />
              </div>
              <Button type="submit" name="view" value="summary"><Download aria-hidden="true" />Summary CSV</Button>
              <Button type="submit" name="view" value="entries" variant="outline"><Download aria-hidden="true" />All entries CSV</Button>
            </form>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4" aria-labelledby="refunds">
        <h2 id="refunds" className="font-display text-xl font-bold text-foreground sm:text-2xl">Refunds</h2>
        {refunds.length === 0 ? (
          <EmptyState title="No refunds yet" />
        ) : (
          <TableShell minWidth="58rem">
            <thead>
              <tr>
                <th className="px-4 py-3 font-medium">Requested</th>
                <th className="px-4 py-3 font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Donation</th>
                <th className="px-4 py-3 font-medium">Fee</th>
                <th className="px-4 py-3 font-medium">Tip</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {refunds.map((refund) => (
                <tr key={refund.id}>
                  <td className="px-4 py-3">{new Date(refund.requested_at).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                  <td className="px-4 py-3 font-medium tabular-nums">{usd(refund.amount_cents)}</td>
                  <td className="px-4 py-3 tabular-nums">{usd(refund.principal_cents)}</td>
                  <td className="px-4 py-3 tabular-nums">{usd(refund.fee_cents)}</td>
                  <td className="px-4 py-3 tabular-nums">{usd(refund.tip_cents)}</td>
                  <td className="px-4 py-3"><Badge variant={refundBadge[refund.status]} className="capitalize">{refund.status}</Badge></td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {refund.source === "external" ? "Created in Stripe · " : ""}
                    {refund.reason ?? "No reason given"}
                    {refund.failure_code ? ` · ${refund.failure_code}` : ""}
                    {refund.recovery_obligation_cents > 0 ? ` · recovery owed ${usd(refund.recovery_obligation_cents)}` : ""}
                    {refund.tip_recovery_obligation_cents > 0 ? ` · tip recovery owed ${usd(refund.tip_recovery_obligation_cents)}` : ""}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {refund.status === "requested" || refund.status === "pending" ? <ReconcileRefundButton refundId={refund.id} /> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>
    </div>
  );
}
