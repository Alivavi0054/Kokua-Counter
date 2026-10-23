"use client";

import Link from "next/link";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="mx-auto max-w-xl space-y-5 py-16 text-center" role="alert">
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-sun/30 text-warning" aria-hidden="true">
        <TriangleAlert className="size-8" />
      </span>
      <p className="text-sm font-bold uppercase tracking-wider text-accent">Something went wrong</p>
      <h1 className="font-display text-4xl font-extrabold">We hit a snag</h1>
      <p className="text-muted-foreground">Your information is safe. Please try again, or head back home.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={reset}><RefreshCw aria-hidden="true" />Try again</Button>
        <Button variant="outline" asChild><Link href="/">Back home</Link></Button>
      </div>
    </section>
  );
}
