import Link from "next/link";
import type { Metadata } from "next";
import { PartyPopper } from "lucide-react";
import { FeeBreakdown } from "@/components/fee-breakdown";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Thank you",
  description: "Your Kōkua Counter contribution.",
};

async function loadReceipt(sessionId: string | undefined) {
  if (!sessionId || !/^cs_[A-Za-z0-9_]{10,200}$/.test(sessionId)) return null;
  const { data } = await createAdminClient()
    .from("contributions")
    .select("amount_cents, operational_fee_cents, fee_rate_bps, tip_cents, total_charged_cents, status, refunded_amount_cents, fee_refunded_cents, tip_refunded_cents")
    .eq("stripe_checkout_session_id", sessionId)
    .maybeSingle();
  return data;
}

export default async function DonateSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id: sessionId } = await searchParams;
  const receipt = await loadReceipt(sessionId).catch(() => null);
  const confirmed = receipt?.status === "completed" || receipt?.status === "refunded";

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-ocean-gradient px-6 py-10 text-center text-white sm:px-10">
        <span className="absolute inset-0 bg-dots opacity-30" aria-hidden="true" />
        <div className="relative space-y-4">
          <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-sun text-foreground shadow-lg" aria-hidden="true">
            <PartyPopper className="size-8" />
          </span>
          <p className="text-sm font-bold uppercase tracking-wider text-sun">Mahalo nui loa</p>
          <h1 className="font-display text-3xl font-extrabold sm:text-4xl">Thank you for giving</h1>
          <p className="mx-auto max-w-md text-white/85">You just helped a student in Hawaiʻi sit down to a good meal.</p>
        </div>
      </div>
      {receipt ? (
        <>
          {confirmed ? (
            <Alert variant="success">Your payment is confirmed and your donation has been added to the shared meal pool.</Alert>
          ) : (
            <Alert variant="info">
              We are waiting for Stripe to confirm your payment. Your donation is added to the meal pool only after it is confirmed, which usually takes a few seconds.
              Refresh this page to check.
            </Alert>
          )}
          <FeeBreakdown
            donationCents={receipt.amount_cents}
            feeCents={receipt.operational_fee_cents}
            feeRateBps={receipt.fee_rate_bps}
            tipCents={receipt.tip_cents}
            totalCents={receipt.total_charged_cents}
          />
          {receipt.refunded_amount_cents + receipt.fee_refunded_cents + receipt.tip_refunded_cents > 0 ? (
            <Alert variant="warning">Part or all of this payment has been refunded.</Alert>
          ) : null}
        </>
      ) : (
        <p className="rounded-2xl border bg-card p-5 leading-relaxed text-muted-foreground shadow-soft">
          If your payment completed, your donation will be added to the shared pool once Stripe confirms it. You will find an itemized receipt in the email from Stripe. You can close this page.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/">Back home</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/about">How meals reach students</Link>
        </Button>
      </div>
    </div>
  );
}
