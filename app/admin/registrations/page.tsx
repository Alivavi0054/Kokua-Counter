import type { Metadata } from "next";
import { Download, School } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { ListSearch, Pagination } from "@/components/list-controls";
import { PAGE_SIZE, parseListParams, totalPages } from "@/lib/pagination";
import { searchSchoolRegistrations } from "@/lib/organization-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "School registrations",
  description: "School partnership requests submitted through Kōkua Counter.",
};

export default async function AdminRegistrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  await requireRole("admin");
  const { page, q } = parseListParams(await searchParams);
  const { items: registrations, total } = await searchSchoolRegistrations({ page, q });

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Admin"
        title="School registrations"
        description="Partnership requests submitted through the school registration form."
        actions={<Button asChild variant="outline"><a href="/api/admin/registrations/export"><Download aria-hidden="true" />Export CSV</a></Button>}
      />

      <ListSearch q={q} placeholder="Search by school, contact, email or city" clearHref="/admin/registrations" />

      {registrations.length === 0 ? (
        <EmptyState title={q ? "No registrations match your search" : "No school registration requests yet"}>{q ? undefined : "New submissions from the public form will appear here."}</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {registrations.map((registration) => (
            <article key={registration.id} className="rounded-2xl border bg-card p-5 shadow-soft transition-shadow hover:shadow-lift">
              <div className="mb-2 flex items-center justify-between gap-4">
                <h3 className="flex items-center gap-3 font-display text-lg font-bold">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground" aria-hidden="true"><School className="size-5" /></span>
                  {registration.schoolName}
                </h3>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {new Date(registration.createdAt).toLocaleDateString()}
                </span>
              </div>
              <dl className="space-y-1 text-sm text-muted-foreground">
                <div><dt className="inline font-medium text-foreground">Contact:</dt> <dd className="inline"> {registration.contactName}</dd></div>
                <div><dt className="inline font-medium text-foreground">Email:</dt> <dd className="inline"> {registration.email}</dd></div>
                {registration.phone ? <div><dt className="inline font-medium text-foreground">Phone:</dt> <dd className="inline"> {registration.phone}</dd></div> : null}
                {registration.schoolType ? <div><dt className="inline font-medium text-foreground">Type:</dt> <dd className="inline"> {registration.schoolType}</dd></div> : null}
                {registration.students ? <div><dt className="inline font-medium text-foreground">Students:</dt> <dd className="inline"> {registration.students}</dd></div> : null}
                {registration.city || registration.state ? (
                  <div><dt className="inline font-medium text-foreground">Location:</dt> <dd className="inline"> {registration.city || ""}{registration.city && registration.state ? ", " : ""}{registration.state || ""}</dd></div>
                ) : null}
                {registration.message ? (
                  <p className="mt-3 rounded-xl bg-muted p-3 text-sm text-foreground">{registration.message}</p>
                ) : null}
              </dl>
            </article>
          ))}
        </div>
      )}

      <Pagination basePath="/admin/registrations" page={page} pages={totalPages(total, PAGE_SIZE)} total={total} params={{ q }} />
    </div>
  );
}
