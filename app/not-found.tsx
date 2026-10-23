import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-xl space-y-5 py-16 text-center">
      <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-secondary text-primary" aria-hidden="true">
        <Compass className="size-8" />
      </span>
      <p className="font-display text-7xl font-extrabold text-primary">404</p>
      <h1 className="font-display text-3xl font-extrabold">Page not found</h1>
      <p className="text-muted-foreground">That page may have moved or is not available.</p>
      <Button asChild><Link href="/">Return home</Link></Button>
    </section>
  );
}
