import Link from "next/link";
import type { Metadata } from "next";
import { Check, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { EATERY_ROLES } from "@/lib/auth/roles";

export const metadata: Metadata = {
  title: "Pass result",
  description: "Meal pass scan result.",
};

const resultMessages: Record<string, string> = {
  invalid: "This code is not recognized.",
  already_used: "This meal pass has already been used.",
  expired: "This meal pass has expired.",
  unavailable: "Redemption is unavailable for this eatery right now.",
  eatery_limit: "This eatery has reached its daily meal limit. The pass is still valid at another participating eatery.",
  eatery_paused: "This eatery has paused Kōkua Counter meals. The pass is still valid at another participating eatery.",
  try_later: "There have been too many unsuccessful scans. Please wait before trying again.",
};

export default async function EateryConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ redemption_id?: string; result?: string }>;
}) {
  const params = await searchParams;
  await requireRole(EATERY_ROLES);
  if (params.redemption_id) {
    return (
      <div className="mx-auto max-w-lg overflow-hidden rounded-3xl bg-card shadow-lift">
        <div className="bg-linear-to-br from-success to-[hsl(160_80%_22%)] px-6 py-12 text-center text-white">
          <span className="mx-auto flex size-24 items-center justify-center rounded-full bg-white text-success shadow-xl" aria-hidden="true">
            <Check className="size-14" strokeWidth={3} />
          </span>
          <h1 className="mt-6 font-display text-3xl font-extrabold">Meal pass accepted</h1>
          <p className="mt-2 text-lg text-white/90">Go ahead and serve the meal.</p>
        </div>
        <div className="p-6">
          <Button asChild size="lg" className="h-14 w-full text-base"><Link href="/eatery/scan"><ScanLine aria-hidden="true" />Scan next pass</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg overflow-hidden rounded-3xl bg-card shadow-lift">
      <div className="bg-linear-to-br from-destructive to-[hsl(350_75%_35%)] px-6 py-12 text-center text-white">
        <span className="mx-auto flex size-24 items-center justify-center rounded-full bg-white text-destructive shadow-xl" aria-hidden="true">
          <X className="size-14" strokeWidth={3} />
        </span>
        <h1 className="mt-6 font-display text-3xl font-extrabold">Meal pass not accepted</h1>
        <p role="status" className="mx-auto mt-2 max-w-sm text-lg text-white/95">{resultMessages[params.result ?? ""] ?? resultMessages.unavailable}</p>
      </div>
      <div className="p-6">
        <Button asChild size="lg" variant="outline" className="h-14 w-full text-base"><Link href="/eatery/scan"><ScanLine aria-hidden="true" />Scan another pass</Link></Button>
      </div>
    </div>
  );
}
