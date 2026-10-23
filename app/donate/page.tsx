import type { Metadata } from "next";
import { HandCoins, Lock, ShieldCheck, UtensilsCrossed, Users } from "lucide-react";
import { DonateForm } from "@/components/donate-form";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/ui/alert";
import { DEFAULT_OPERATIONAL_FEE_BPS } from "@/lib/public-constants";
import { formatFeeRate } from "@/lib/fees";
import { getCurrentFeeRateBps } from "@/lib/finance";
import { getSiteContact, isStripeTestMode } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Donate",
  description: "Contribute to the shared Kōkua Counter meal pool.",
};

export default async function DonatePage() {
  const { organization } = getSiteContact();
  const testMode = isStripeTestMode();
  // Display only: checkout recalculates with the live rate and refuses to charge a different total.
  const feeRateBps = await getCurrentFeeRateBps().catch(() => DEFAULT_OPERATIONAL_FEE_BPS);

  const where = [
    {
      icon: UtensilsCrossed,
      chip: "bg-primary/10 text-primary",
      title: "Your full donation buys meals",
      body: "Every $8 is one meal credit in a shared pool that students use at any participating eatery.",
    },
    {
      icon: HandCoins,
      chip: "bg-sun/30 text-warning",
      title: `A ${formatFeeRate(feeRateBps)} operational fee on top`,
      body: "It covers software, hosting and staff, and is shown before you pay. It never comes out of the meal pool.",
    },
    {
      icon: Users,
      chip: "bg-success/10 text-success",
      title: "Optional tips go to staff",
      body: "Tips go to a separate staff tip pool for service staff at participating eateries. No fee is taken from them.",
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Give a meal"
        title="Fund a meal for a student"
        description="Your payment adds meal credits to one shared pool. Students redeem those credits at participating eateries. Credits are added only after Stripe confirms the payment."
      />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          {testMode ? (
            <Alert variant="warning">
              <p>
                <strong>Test mode.</strong> Payments run through the Stripe sandbox, so no real money is charged. Use card
                number 4242 4242 4242 4242 with any future expiry date and any CVC.
              </p>
            </Alert>
          ) : null}
          <DonateForm feeRateBps={feeRateBps} />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24" aria-label="Where your gift goes">
          <div className="rounded-3xl border bg-card p-6 shadow-soft">
            <h2 className="font-display text-lg font-bold">Where your gift goes</h2>
            <ul className="mt-5 space-y-5">
              {where.map((item) => (
                <li key={item.title} className="flex gap-3.5">
                  <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${item.chip}`} aria-hidden="true">
                    <item.icon className="size-5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-3 rounded-3xl bg-ocean-gradient p-6 text-sm text-white">
            <p className="flex items-center gap-2.5 font-semibold"><Lock className="size-4 text-sun" aria-hidden="true" />Secure checkout with Stripe</p>
            <p className="flex items-center gap-2.5 font-semibold"><ShieldCheck className="size-4 text-sun" aria-hidden="true" />Anonymous by default</p>
            <p className="leading-relaxed text-white/80">
              Donations fund the shared pool and are not tax-deductible unless the operating organization is a registered nonprofit.
              {organization ? ` Operating organization: ${organization}.` : ""}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
