import Link from "next/link";
import type { Metadata } from "next";
import { ConnectPayoutsButton } from "@/components/connect-payouts-button";
import { EateryLimitForm } from "@/components/eatery-limit-form";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { PayoutStatusBadge } from "@/components/payout-status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableShell } from "@/components/ui/table-shell";
import { requireRole } from "@/lib/auth/guards";
import { EATERY_ROLES } from "@/lib/auth/roles";
import { getAgreementStatus, getEatery, getEateryOverview, listEaterySettlements } from "@/lib/eatery";
import { getStripe } from "@/lib/stripe/client";
import { getPayoutStatus, type ConnectStripe, type PayoutStatus } from "@/lib/stripe/connect";
import { formatUsdFromCents } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Eatery counter",
  description: "Meal pass activity, payouts and settings for your participating eatery.",
};

const payoutCopy: Record<PayoutStatus, string> = {
  connected: "Your payout account is set up. When the program team settles, meal money and staff tips are sent there as separate transfers.",
  pending: "Stripe is still reviewing your details or waiting for you to finish. Finish the setup to receive payouts.",
  restricted: "Stripe needs more information before payouts can be sent. Open the setup to see what is missing.",
  not_connected: "Connect a payout account to receive money for the meals you serve. Stripe collects your bank and identity details directly; Kōkua Counter never sees them.",
  unknown: "We couldn't check your payout status right now. Please try again later.",
};

const readinessFor: Record<PayoutStatus, "ready" | "incomplete" | "not_started" | "unknown"> = {
  connected: "ready",
  pending: "incomplete",
  restricted: "incomplete",
  not_connected: "not_started",
  unknown: "unknown",
};

const settlementBadge = { paid: "success", processing: "info", pending: "info", failed: "destructive" } as const;

async function payoutStatus(accountId: string | null): Promise<PayoutStatus> {
  if (!accountId) return "not_connected";
  try {
    return await getPayoutStatus(getStripe() as unknown as ConnectStripe, accountId);
  } catch {
    return "unknown";
  }
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent>
        <p className="font-serif text-3xl font-semibold tabular-nums text-primary">{value}</p>
        {detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}
      </CardContent>
    </Card>
  );
}

export default async function EateryPage() {
  const user = await requireRole(EATERY_ROLES);
  const eatery = user.eateryId ? await getEatery(user.eateryId) : null;

  if (!eatery || !eatery.is_active) {
    return (
      <div className="mx-auto max-w-2xl space-y-8">
        <PageHeader eyebrow="Eatery counter" title={eatery?.name ?? "Eatery account"} />
        <Alert variant="warning">This account does not have an active eatery yet. Contact the program team to get set up.</Alert>
      </div>
    );
  }

  const [overview] = await getEateryOverview(eatery.id);
  const paused = eatery.daily_meal_limit === 0;

  // Staff: the counter and the scanner, nothing else.
  if (user.role === "eatery") {
    return (
      <div className="mx-auto max-w-2xl space-y-8">
        <PageHeader eyebrow="Eatery counter" title={eatery.name} />
        {paused ? <Alert variant="warning">Kōkua Counter meals are paused here today. Students&apos; passes still work at other eateries.</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <Metric label="Meals accepted today" value={String(overview?.meals_today ?? 0)} />
          <Button asChild size="lg" variant="accent" className="h-auto min-h-24 px-10 text-lg">
            <Link href="/eatery/scan">Scan meal pass</Link>
          </Button>
        </div>
      </div>
    );
  }

  // Eatery admin: this eatery's numbers, settings, payouts and settlement history.
  const [status, settlements, [agreement]] = await Promise.all([
    payoutStatus(eatery.stripe_connect_account_id),
    listEaterySettlements(eatery.id, 25),
    getAgreementStatus(eatery.id),
  ]);
  const agreed = agreement?.accepted === true;
  const usd = formatUsdFromCents;
  const owed = (overview?.unsettled_meal_cents ?? 0) + (overview?.unsettled_tip_cents ?? 0);
  const paid = (overview?.paid_meal_cents ?? 0) + (overview?.paid_tip_cents ?? 0);

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Eatery admin" title={eatery.name} description="Your eatery only: meals accepted, staff tips earned, payouts and settings." />
      {!agreed ? (
        <Card className="border-warning/60 bg-warning/5" role="region" aria-label="Eatery agreement required">
          <CardHeader>
            <CardTitle>Read and accept the eatery agreement</CardTitle>
            <CardDescription>
              Before you set up payouts, please read and accept the eatery agreement. It includes this: tip amounts transferred by Kōkua Counter are the
              property of your eatery&apos;s service staff and must be distributed to them. Until it is accepted, staff tips are held for your eatery, not lost.
            </CardDescription>
          </CardHeader>
          <CardContent><Button asChild><Link href="/eatery/agreement">Read and accept the agreement</Link></Button></CardContent>
        </Card>
      ) : null}
      {paused ? <Alert variant="warning">Kōkua Counter meals are paused at your eatery. Raise the daily limit below to accept passes again.</Alert> : null}

      <section aria-label="Meals and money" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Metric label="Meals accepted today" value={String(overview?.meals_today ?? 0)} detail={paused ? "Paused" : `Daily limit ${eatery.daily_meal_limit}`} />
        <Metric label="Meals in the last 30 days" value={String(overview?.meals_30d ?? 0)} />
        <Metric label="Meals all time" value={String(overview?.meals_total ?? 0)} detail={`${usd(overview?.meal_value_total_cents ?? 0)} in meal value`} />
        <Metric label="Staff tips earned" value={usd(overview?.staff_tips_total_cents ?? 0)} detail="For your service staff, from the staff tip pool" />
        <Metric label="Owed, not yet paid" value={usd(owed)} detail={`${usd(overview?.unsettled_meal_cents ?? 0)} meals + ${usd(overview?.unsettled_tip_cents ?? 0)} tips${(overview?.in_progress_cents ?? 0) > 0 ? ` · ${usd(overview?.in_progress_cents ?? 0)} on its way` : ""}`} />
        <Metric label="Paid out" value={usd(paid)} detail={`${usd(overview?.paid_meal_cents ?? 0)} meals + ${usd(overview?.paid_tip_cents ?? 0)} tips`} />
      </section>

      <Button asChild size="lg" variant="accent"><Link href="/eatery/scan">Scan meal pass</Link></Button>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Daily meal limit</CardTitle>
            <CardDescription>How many Kōkua Counter meals your counter accepts each day (Hawaiʻi time).</CardDescription>
          </CardHeader>
          <CardContent><EateryLimitForm current={eatery.daily_meal_limit} ceiling={eatery.meal_limit_ceiling} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Payouts</CardTitle>
              <PayoutStatusBadge status={status} />
            </div>
            <CardDescription>{payoutCopy[status]}</CardDescription>
          </CardHeader>
          <CardContent>
            {agreed ? (
              <ConnectPayoutsButton readiness={readinessFor[status]} />
            ) : (
              <p className="text-sm text-muted-foreground">Accept the eatery agreement above to set up payouts.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3" aria-labelledby="settlements">
        <h2 id="settlements" className="font-serif text-2xl font-semibold text-primary">Settlement history</h2>
        {settlements.length === 0 ? (
          <EmptyState title="No payouts yet">Payouts appear here once the program team settles your meals and staff tips.</EmptyState>
        ) : (
          <TableShell minWidth="36rem">
            <thead className="bg-muted/70 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Meals from – to</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {settlements.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">{new Date(row.created_at).toLocaleDateString("en-US", { timeZone: "Pacific/Honolulu" })}</td>
                  <td className="px-4 py-3">{row.kind === "staff_tips" ? "Staff tips" : "Meals"}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {new Date(row.period_start).toLocaleDateString("en-US", { timeZone: "Pacific/Honolulu" })} – {new Date(row.period_end).toLocaleDateString("en-US", { timeZone: "Pacific/Honolulu" })}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{usd(row.amount_cents)}</td>
                  <td className="px-4 py-3"><Badge variant={settlementBadge[row.status]} className="capitalize">{row.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>
    </div>
  );
}
