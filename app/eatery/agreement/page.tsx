import type { Metadata } from "next";
import { EateryAgreementForm } from "@/components/eatery-agreement-form";
import { EateryAgreementText } from "@/components/eatery-agreement-text";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { requireRole } from "@/lib/auth/guards";
import { getAgreementStatus } from "@/lib/eatery";
import { EATERY_AGREEMENT_ACCEPT_STATEMENT, EATERY_AGREEMENT_VERSION } from "@/lib/eatery-agreement";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Eatery agreement",
  description: "The agreement your eatery accepts before setting up payouts and receiving staff tips.",
};

// Eatery admins only: the person who speaks for the business accepts, never a scanner staff login.
export default async function EateryAgreementPage() {
  const user = await requireRole("eatery_admin");
  const [status] = user.eateryId ? await getAgreementStatus(user.eateryId) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader eyebrow="Eatery admin" title="Eatery agreement" description="Please read this before setting up payouts. It covers how meals, payouts and staff tips work." />
      <Alert variant="info">This is a plain-language summary, and it is being reviewed by the operating organization.</Alert>
      <div className="rounded-3xl border bg-card p-6 leading-relaxed shadow-soft sm:p-10">
        <EateryAgreementText />
      </div>
      {status?.accepted ? (
        <Alert variant="success">
          Accepted by {status.accepted_by_name} on {status.accepted_at ? new Date(status.accepted_at).toLocaleDateString("en-US", { timeZone: "Pacific/Honolulu", dateStyle: "long" }) : "an earlier date"}.
        </Alert>
      ) : (
        <EateryAgreementForm version={EATERY_AGREEMENT_VERSION} statement={EATERY_AGREEMENT_ACCEPT_STATEMENT} />
      )}
    </div>
  );
}
