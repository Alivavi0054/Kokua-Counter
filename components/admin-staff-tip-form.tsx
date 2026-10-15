"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFeeRate, staffTipTargetCents } from "@/lib/fees";
import { formatUsdFromCents } from "@/lib/utils";

/** "15" or "12.5" -> basis points, string arithmetic only. Up to 50%. */
function percentToTipBps(input: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
  return bps <= 5000 ? bps : null;
}

/** "1" or "1.25" -> cents. Up to $20. */
function dollarsToCents(input: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0") || "0");
  return cents <= 2000 ? cents : null;
}

export function AdminStaffTipForm({
  currentRateBps,
  currentMinCents,
  mealValueCents,
}: {
  currentRateBps: number;
  currentMinCents: number;
  mealValueCents: number;
}) {
  const [percent, setPercent] = useState((currentRateBps / 100).toString());
  const [minimum, setMinimum] = useState((currentMinCents / 100).toFixed(2));
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const bps = percentToTipBps(percent);
  const minCents = dollarsToCents(minimum);
  const valid = bps !== null && minCents !== null;
  const preview = valid ? staffTipTargetCents(mealValueCents, bps, minCents) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const summary = bps === 0 ? "turn staff tip draws off" : `draw ${formatFeeRate(bps)} of the meal value (minimum ${formatUsdFromCents(minCents)}) per meal`;
    if (!window.confirm(`Set the staff tip to ${summary} for future redemptions? Past draws are not changed.`)) return;
    setPending(true);
    setResult(null);
    const response = await fetch("/api/admin/staff-tip-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rate_bps: bps, min_cents: minCents, note: note.trim() || undefined }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { error?: string; message?: string } | undefined;
    setPending(false);
    if (!response?.ok) {
      setResult({ ok: false, text: payload?.error ?? "Could not update the staff tip setting." });
      return;
    }
    setResult({ ok: true, text: `${payload?.message ?? "Staff tip updated."} Reload to see it in the history.` });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[9rem_9rem_1fr]">
        <div className="space-y-2">
          <Label htmlFor="tip-percent">Share of meal (%)</Label>
          <Input id="tip-percent" inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} aria-invalid={bps === null} aria-describedby="tip-setting-help" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tip-minimum">Minimum ($)</Label>
          <Input id="tip-minimum" inputMode="decimal" value={minimum} onChange={(event) => setMinimum(event.target.value)} aria-invalid={minCents === null} aria-describedby="tip-setting-help" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tip-note">Reason (optional)</Label>
          <Input id="tip-note" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Tip pool is building up" />
        </div>
      </div>
      <p id="tip-setting-help" className="text-xs text-muted-foreground">
        0% to 50% of the meal value, with a minimum of $0 to $20. 0% turns draws off. Applies to meals redeemed after the change.
        {preview !== null ? ` At the current ${formatUsdFromCents(mealValueCents)} meal value, staff would receive up to ${formatUsdFromCents(preview)} per meal.` : null}
      </p>
      {result ? <Alert variant={result.ok ? "success" : "destructive"}>{result.text}</Alert> : null}
      <Button type="submit" disabled={pending || !valid}>
        {pending ? "Saving…" : !valid ? "Enter a valid percentage and minimum" : "Save staff tip setting"}
      </Button>
    </form>
  );
}
