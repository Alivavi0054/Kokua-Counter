import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, CircleSlash } from "lucide-react";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Checkout canceled",
  description: "Your Kōkua Counter checkout was canceled.",
};

export default function DonateCanceledPage() {
  return (
    <div className="mx-auto max-w-lg space-y-5 rounded-3xl border bg-card p-8 text-center shadow-soft sm:p-10">
      <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground" aria-hidden="true">
        <CircleSlash className="size-7" />
      </span>
      <h1 className="font-display text-3xl font-extrabold">Checkout canceled</h1>
      <p className="text-muted-foreground">
        No payment was taken. You can start again whenever you are ready.
      </p>
      <Button asChild>
        <Link href="/donate"><ArrowLeft aria-hidden="true" />Return to donate</Link>
      </Button>
    </div>
  );
}
