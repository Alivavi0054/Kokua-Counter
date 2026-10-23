import { EmptyState } from "@/components/empty-state";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { StatCard, type StatTone } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableShell } from "@/components/ui/table-shell";
import Link from "next/link";
import { ArrowRight, CircleCheck, HandCoins, Hourglass, PiggyBank, QrCode, Receipt, Store, TrendingDown, Undo2, Users, UtensilsCrossed, Wallet, Sparkles, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { RefundContributionButton } from "@/components/admin-refund-button";
import { AdminEateryOverviewTable } from "@/components/admin-eatery-overview-table";
import { getAgreementStatus, getEateryOverview, sumOverview } from "@/lib/eatery";
import { payoutStatuses } from "@/lib/eatery-payouts";
import { requireRole } from "@/lib/auth/guards";
import { formatUsdFromCents } from "@/lib/utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { expireStaleQrs, getPoolBalanceCents, getTipPoolBalanceCents } from "@/lib/ledger";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Admin overview",
  description: "Current meal pool, staff tip pool and meal activity for Kōkua Counter administrators.",
};

export default async function AdminPage() {
  await requireRole("admin");
  await expireStaleQrs();

  const admin = createAdminClient();
  const [contributionsResult, activeQrsResult, redemptionsResult, eateriesResult, recentResult, recentContributionsResult, balanceCents, tipBalanceCents] =
    await Promise.all([
      admin
        .from("contributions")
        .select("amount_cents, refunded_amount_cents, operational_fee_cents, fee_refunded_cents")
        .in("status", ["completed", "refunded"]),
      admin
        .from("qr_codes")
        .select("id", { count: "exact", head: true })
        .eq("status", "active"),
      admin
        .from("redemptions")
        .select("id", { count: "exact", head: true })
        .eq("status", "completed"),
      admin
        .from("eateries")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),
      admin
        .from("redemptions")
        .select("id, eatery_id, amount_cents, redeemed_at")
        .eq("status", "completed")
        .order("redeemed_at", { ascending: false })
        .limit(8),
      admin
        .from("contributions")
        .select("id, amount_cents, refunded_amount_cents, operational_fee_cents, fee_refunded_cents, tip_cents, tip_refunded_cents, total_charged_cents, status, created_at")
        .in("status", ["completed", "refunded"])
        .order("created_at", { ascending: false })
        .limit(8),
      getPoolBalanceCents(),
      getTipPoolBalanceCents(),
    ]);

  if (
    contributionsResult.error || activeQrsResult.error || redemptionsResult.error ||
    eateriesResult.error || recentResult.error || recentContributionsResult.error
  ) {
    throw new Error("Could not load admin metrics.");
  }

  const recentContributions = recentContributionsResult.data ?? [];

  const [eateryOverview, eateryAccounts, agreements] = await Promise.all([
    getEateryOverview(null),
    admin.from("eateries").select("id, stripe_connect_account_id"),
    getAgreementStatus(null),
  ]);
  const agreed = new Map(agreements.map((row) => [row.eatery_id, row.accepted]));
  if (eateryAccounts.error) throw new Error("Could not load eateries.");
  const statuses = await payoutStatuses((eateryAccounts.data ?? []).map((row) => ({ id: row.id, accountId: row.stripe_connect_account_id })));
  const eateryRows = eateryOverview.map((row) => ({ ...row, payout_status: statuses.get(row.eatery_id) ?? ("unknown" as const), agreement_accepted: agreed.get(row.eatery_id) ?? false }));

  const contributions = contributionsResult.data ?? [];
  const grossCents = contributions.reduce((total, item) => total + item.amount_cents, 0);
  const refundedCents = contributions.reduce((total, item) => total + item.refunded_amount_cents, 0);
  const netCents = grossCents - refundedCents;
  const feesRetainedCents =
    contributions.reduce((total, item) => total + item.operational_fee_cents, 0) -
    contributions.reduce((total, item) => total + item.fee_refunded_cents, 0);
  const activeQrCount = activeQrsResult.count ?? 0;
  const completedMealCount = redemptionsResult.count ?? 0;
  const activeEateryCount = eateriesResult.count ?? 0;
  const recentRedemptions = recentResult.data ?? [];
  const recentEateryIds = Array.from(new Set(recentRedemptions.map((item) => item.eatery_id)));
  const { data: recentEateries, error: recentEateriesError } = recentEateryIds.length
    ? await admin.from("eateries").select("id, name").in("id", recentEateryIds)
    : { data: [], error: null };
  if (recentEateriesError) throw new Error("Could not load recent redemptions.");
  const eateryNames = new Map<string, string>(
    (recentEateries ?? []).map((item) => [item.id, item.name] as const),
  );
  const metricGroups: Array<{ title: string; items: Array<{ label: string; value: string; detail: string; icon: LucideIcon; tone: StatTone }> }> = [
    {
      title: "Donations",
      items: [
        { label: "Gross donations", value: formatUsdFromCents(grossCents), detail: "Donation amounts, excluding the operational fee", icon: HandCoins, tone: "lagoon" },
        { label: "Donations refunded", value: formatUsdFromCents(refundedCents), detail: "Donation portion of confirmed refunds", icon: Undo2, tone: "coral" },
        { label: "Net donations", value: formatUsdFromCents(netCents), detail: "Gross less refunds", icon: PiggyBank, tone: "palm" },
        { label: "Operational fees retained", value: formatUsdFromCents(feesRetainedCents), detail: "Before expenses. See Finance for the full picture", icon: Receipt, tone: "sun" },
      ],
    },
    {
      title: "Pools",
      items: [
        { label: "Meal pool balance", value: formatUsdFromCents(balanceCents), detail: "Append-only ledger sum, funds meals only", icon: Wallet, tone: balanceCents < 0 ? "warning" : "lagoon" },
        { label: "Staff tip pool balance", value: formatUsdFromCents(tipBalanceCents), detail: "Optional donor tips, paid to eatery staff only", icon: Users, tone: "palm" },
        { label: "Funding deficit", value: formatUsdFromCents(Math.max(0, -balanceCents)), detail: "Amount below zero", icon: TrendingDown, tone: balanceCents < 0 ? "warning" : "plum" },
        { label: "Active holds", value: formatUsdFromCents(activeQrCount * 800), detail: `${activeQrCount} active meal passes`, icon: Hourglass, tone: "sky" },
      ],
    },
    {
      title: "Activity",
      items: [
        { label: "Redeemed value", value: formatUsdFromCents(completedMealCount * 800), detail: `${completedMealCount} completed meals`, icon: UtensilsCrossed, tone: "coral" },
        { label: "Active QRs", value: String(activeQrCount), detail: "Unexpired meal passes", icon: QrCode, tone: "sky" },
        { label: "Completed meals", value: String(completedMealCount), detail: "All participating eateries", icon: CircleCheck, tone: "palm" },
        { label: "Active eateries", value: String(activeEateryCount), detail: "Currently participating", icon: Store, tone: "plum" },
      ],
    },
  ];

  const hasData = grossCents > 0 || refundedCents > 0 || activeQrCount > 0 ||
    completedMealCount > 0 || activeEateryCount > 0;

  return (
    <div className="space-y-10">
      <PageHeader
        eyebrow="Program overview"
        title="Kōkua Counter"
        description="Current meal pool, staff tip pool, meal activity and contributions."
      />
      {!hasData ? <EmptyState title="No program activity yet" icon={Sparkles}>Contributions and redeemed meals will show up here.</EmptyState> : null}
      <section aria-label="Key metrics" className="space-y-6">
        {metricGroups.map((group) => (
          <div key={group.title} className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{group.title}</h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {group.items.map((metric) => (
                <StatCard key={metric.label} {...metric} />
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="space-y-4" aria-labelledby="by-eatery">
        <SectionHeading id="by-eatery" title="Meals by eatery" action={<Button asChild variant="outline" size="sm"><Link href="/admin/eateries">Manage eateries<ArrowRight aria-hidden="true" /></Link></Button>} />
        {eateryRows.length === 0 ? (
          <EmptyState title="No eateries yet" />
        ) : (
          <AdminEateryOverviewTable rows={eateryRows} totals={sumOverview(eateryOverview)} />
        )}
      </section>
      <section className="space-y-4">
        <SectionHeading title="Recent redemptions" />
        {!recentRedemptions.length ? (
          <EmptyState title="No completed meals yet" />
        ) : (
          <TableShell>
            <thead>
              <tr><th className="px-4 py-3 font-medium">Time</th><th className="px-4 py-3 font-medium">Eatery</th><th className="px-4 py-3 text-right font-medium">Amount</th></tr>
            </thead>
            <tbody className="divide-y">
              {recentRedemptions.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">{new Date(item.redeemed_at).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                  <td className="px-4 py-3">{eateryNames.get(item.eatery_id) ?? "Participating eatery"}</td>
                  <td className="px-4 py-3 text-right font-medium">{formatUsdFromCents(item.amount_cents)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>
      <section className="space-y-4">
        <SectionHeading title="Recent contributions" action={<Button asChild variant="outline" size="sm"><Link href="/admin/contributions">View all<ArrowRight aria-hidden="true" /></Link></Button>} />
        {!recentContributions.length ? (
          <EmptyState title="No contributions yet" />
        ) : (
          <TableShell minWidth="50rem">
            <thead>
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Donation</th>
                <th className="px-4 py-3 font-medium">Fee</th>
                <th className="px-4 py-3 font-medium">Staff tip</th>
                <th className="px-4 py-3 font-medium">Total charged</th>
                <th className="px-4 py-3 font-medium">Refunded</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {recentContributions.map((item) => {
                const remaining = item.total_charged_cents - item.refunded_amount_cents - item.fee_refunded_cents - item.tip_refunded_cents;
                return (
                  <tr key={item.id}>
                    <td className="px-4 py-3">{new Date(item.created_at).toLocaleString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                    <td className="px-4 py-3 font-medium">{formatUsdFromCents(item.amount_cents)}</td>
                    <td className="px-4 py-3">{formatUsdFromCents(item.operational_fee_cents)}</td>
                    <td className="px-4 py-3">{formatUsdFromCents(item.tip_cents)}</td>
                    <td className="px-4 py-3">{formatUsdFromCents(item.total_charged_cents)}</td>
                    <td className="px-4 py-3">{formatUsdFromCents(item.refunded_amount_cents + item.fee_refunded_cents + item.tip_refunded_cents)}</td>
                    <td className="px-4 py-3 text-right">
                      {remaining > 0 ? (
                        <RefundContributionButton
                          contributionId={item.id}
                          donationCents={item.amount_cents}
                          feeCents={item.operational_fee_cents}
                          refundedDonationCents={item.refunded_amount_cents}
                          refundedFeeCents={item.fee_refunded_cents}
                          tipCents={item.tip_cents}
                          refundedTipCents={item.tip_refunded_cents}
                        />
                      ) : (
                        <Badge variant="outline">Fully refunded</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </section>
    </div>
  );
}
