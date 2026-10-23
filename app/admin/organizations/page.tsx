import type { Metadata } from "next";
import { Download, Landmark } from "lucide-react";
import { AdminOrganizationForm } from "@/components/admin-organization-form";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { ListSearch, Pagination } from "@/components/list-controls";
import { PAGE_SIZE, parseListParams, totalPages } from "@/lib/pagination";
import { searchOrganizations } from "@/lib/organization-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Organizations",
  description: "Create and manage Kōkua Counter organizations.",
};

export default async function AdminOrganizationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  await requireRole("admin");
  const { page, q } = parseListParams(await searchParams);
  const { items: organizations, total } = await searchOrganizations({ page, q });

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Admin"
        title="Organizations"
        description="Partner organizations and their contacts."
        actions={<Button asChild variant="outline"><a href="/api/admin/organizations/export"><Download aria-hidden="true" />Export CSV</a></Button>}
      />

      <AdminOrganizationForm />

      <section className="space-y-4">
        <SectionHeading title="All organizations" />
        <ListSearch q={q} placeholder="Search by name, contact, email or city" clearHref="/admin/organizations" />
        {organizations.length === 0 ? (
          <EmptyState title={q ? "No organizations match your search" : "No organizations yet"}>{q ? undefined : "Add the first one with the form above."}</EmptyState>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {organizations.map((organization) => (
              <article key={organization.id} className="rounded-2xl border bg-card p-5 shadow-soft transition-shadow hover:shadow-lift">
                <div className="mb-2 flex items-center justify-between gap-4">
                  <h3 className="flex items-center gap-3 font-display text-lg font-bold">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground" aria-hidden="true"><Landmark className="size-5" /></span>
                  {organization.name}
                </h3>
                  {organization.createdAt ? (
                    <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{new Date(organization.createdAt).toLocaleDateString()}</span>
                  ) : null}
                </div>
                {organization.mission ? <p className="text-sm text-muted-foreground">{organization.mission}</p> : null}
                <dl className="mt-3 space-y-1 text-sm text-muted-foreground">
                  {organization.contactName ? <div><dt className="inline font-medium text-foreground">Contact:</dt> <dd className="inline"> {organization.contactName}</dd></div> : null}
                  {organization.email ? <div><dt className="inline font-medium text-foreground">Email:</dt> <dd className="inline"> {organization.email}</dd></div> : null}
                  {organization.city || organization.state ? <div><dt className="inline font-medium text-foreground">Location:</dt> <dd className="inline"> {organization.city || ""}{organization.city && organization.state ? ", " : ""}{organization.state || ""}</dd></div> : null}
                </dl>
              </article>
            ))}
          </div>
        )}
        <Pagination basePath="/admin/organizations" page={page} pages={totalPages(total, PAGE_SIZE)} total={total} params={{ q }} />
      </section>
    </div>
  );
}
