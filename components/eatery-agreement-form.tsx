"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** The eatery admin accepts for their eatery. Disabled until the box is ticked. */
export function EateryAgreementForm({ version, statement }: { version: number; statement: string }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    const response = await fetch("/api/eatery/agreement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
    setPending(false);
    if (!response?.ok) {
      setError(payload?.error ?? "Could not record your acceptance. Please try again.");
      return;
    }
    router.push("/eatery");
    router.refresh();
  }

  return (
    <div className="space-y-4 rounded-2xl border-2 border-primary/30 bg-secondary/40 p-5 shadow-soft">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-card p-4 text-sm leading-relaxed shadow-sm">
        <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[hsl(var(--primary))]" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
        <span className="font-medium">{statement}</span>
      </label>
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      <Button size="lg" onClick={() => void accept()} disabled={!checked || pending}>{pending ? "Saving…" : "Accept the eatery agreement"}</Button>
    </div>
  );
}
