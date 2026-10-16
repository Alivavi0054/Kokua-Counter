import type { Metadata } from "next";
import { AdminCreateEateryForm } from "@/components/admin-create-eatery-form";
import { AdminEateryOverviewTable, type AdminEateryRow } from "@/components/admin-eatery-overview-table";
import { EmptyState } from "@/components/empty-state";
import { ListSearch, Pagination } from "@/components/list-controls";
import { PageHeader } from "@/components/page-header";
import { requireRole } from "@/lib/auth/guards";
import { getAgreementStatus, getEateryOverview, sumOverview } from "@/lib/eatery";
import { payoutStatuses } from "@/lib/eatery-payouts";
import { orIlike, PAGE_SIZE, pageRange, parseListParams, totalPages } from "@/lib/pagination";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Eateries",
  description: "Every participating eatery's meals, staff tips and payouts.",
};

export default async function AdminEateriesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  await requireRole("admin");
  const { page, q } = parseListParams(await searchParams);
  const { from, to } = pageRange(page);

  let query = createAdminClient()
    .from("eateries")
    .select("id, name, address, contact_email, stripe_connect_account_id", { count: "exact" });
  if (q) query = query.or(orIlike(["name", "island", "address", "contact_email"], q));
  const [{ data: eateries, error, count }, overview, agreements] = await Promise.all([
    query.order("name").range(from, to),
    getEateryOverview(null),
    getAgreementStatus(null),
  ]);
  const agreed = new Map(agreements.map((row) => [row.eatery_id, row.accepted]));
  if (error) throw new Error("Could not load eateries.");

  const statuses = await payoutStatuses((eateries ?? []).map((eatery) => ({ id: eatery.id, accountId: eatery.stripe_connect_account_id })));
  const byId = new Map(overview.map((row) => [row.eatery_id, row]));
  const rows: AdminEateryRow[] = (eateries ?? []).flatMap((eatery) => {
    const stats = byId.get(eatery.id);
    return stats ? [{ ...stats, address: eatery.address, contact_email: eatery.contact_email, payout_status: statuses.get(eatery.id) ?? "unknown", agreement_accepted: agreed.get(eatery.id) ?? false }] : [];
  });

  const total = count ?? 0;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Owner admin"
        title="Eateries"
        description="Every eatery's meals, staff tips and payouts, with totals. Each eatery admin connects their own payout account with Stripe; you see the status only."
      />

      <div className="space-y-4">
        <ListSearch q={q} placeholder="Search by name, island, address or email" clearHref="/admin/eateries" />
        {!rows.length ? (
          <EmptyState title={q ? "No eateries match your search" : "No eateries yet"}>
            {q ? undefined : "Create the first participating eatery with the form below."}
          </EmptyState>
        ) : (
          <AdminEateryOverviewTable rows={rows} totals={sumOverview(overview)} actions />
        )}
        <p className="text-xs text-muted-foreground">
          Totals cover all {overview.length} eateries. &ldquo;Owed&rdquo; is redeemed meals and drawn staff tips not yet settled. The ceiling is the most meals per day each eatery admin may set; they can go lower, or to 0 to pause.
        </p>
        <Pagination basePath="/admin/eateries" page={page} pages={totalPages(total, PAGE_SIZE)} total={total} params={{ q }} />
      </div>

      <AdminCreateEateryForm />
    </div>
  );
}
