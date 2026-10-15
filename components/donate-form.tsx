"use client";

import { useState, type FormEvent } from "react";
import { FeeBreakdown } from "@/components/fee-breakdown";
import { calculateFeeBreakdown } from "@/lib/fees";
import {
  MAX_DONATION_CENTS,
  MAX_TIP_CENTS,
  MEAL_VALUE_CENTS,
  PRESET_DONATION_CENTS,
  PRESET_TIP_CENTS,
} from "@/lib/public-constants";
import { formatUsdFromCents, mealsFromCents } from "@/lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DonateForm({ feeRateBps: initialFeeRateBps }: { feeRateBps: number }) {
  const [preset, setPreset] = useState<number | "custom">(PRESET_DONATION_CENTS[0]);
  const [customDollars, setCustomDollars] = useState("8");
  // No tip is pre-selected. A tip is added only if the donor picks one; picking nothing means no tip.
  const [tipChoice, setTipChoice] = useState<number | "custom" | null>(null);
  const [customTipDollars, setCustomTipDollars] = useState("");
  const [email, setEmail] = useState("");
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [feeRateBps, setFeeRateBps] = useState(initialFeeRateBps);
  // One key per attempt: a retry of the same attempt can never charge twice; a new amount or tip gets a new key.
  const [attempt, setAttempt] = useState(() => ({ key: crypto.randomUUID(), signature: "" }));

  const amountCents =
    preset === "custom"
      ? Math.round(Number.parseFloat(customDollars || "0") * 100)
      : preset;
  const customIsWholeDollar = preset !== "custom" ||
    (Number.isFinite(Number(customDollars)) && Number.isInteger(Number(customDollars)));
  const amountIsValid = customIsWholeDollar && Number.isSafeInteger(amountCents) &&
    amountCents >= MEAL_VALUE_CENTS && amountCents <= MAX_DONATION_CENTS;

  const customTipIsWholeDollar = /^\d{1,3}$/.test(customTipDollars.trim());
  const tipCents =
    tipChoice === null ? 0 : tipChoice === "custom" ? (customTipIsWholeDollar ? Number(customTipDollars.trim()) * 100 : -1) : tipChoice;
  const tipIsValid = tipCents >= 0 && tipCents <= MAX_TIP_CENTS;

  // Preview only: the server recalculates everything and is the source of truth.
  const breakdown = amountIsValid && tipIsValid ? calculateFeeBreakdown(amountCents, feeRateBps, tipCents) : null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!breakdown) return;
    setError(null);
    setPending(true);
    const signature = `${amountCents}:${tipCents}`;
    const requestKey = attempt.signature === signature ? attempt.key : crypto.randomUUID();
    if (requestKey !== attempt.key) setAttempt({ key: requestKey, signature });
    try {
      const response = await fetch("/api/donate/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestKey },
        body: JSON.stringify({
          amount_cents: amountCents,
          tip_cents: tipCents > 0 ? tipCents : undefined,
          expected_total_cents: breakdown.totalChargedCents,
          donor_email: email.trim() || undefined,
          is_anonymous: isAnonymous,
        }),
      });
      const payload = (await response.json()) as {
        url?: string;
        error?: string;
        breakdown?: { operational_fee_rate_bps?: number };
      };
      if (!response.ok || !payload.url) {
        // A definitive answer from the server: the next attempt is a fresh one.
        setAttempt({ key: crypto.randomUUID(), signature: "" });
        if (response.status === 409 && typeof payload.breakdown?.operational_fee_rate_bps === "number") {
          setFeeRateBps(payload.breakdown.operational_fee_rate_bps);
        }
        setError(payload.error ?? "Could not start checkout.");
        setPending(false);
        return;
      }
      window.location.assign(payload.url);
    } catch {
      setError("Could not start checkout.");
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fund meal credits</CardTitle>
        <CardDescription>
          Each {formatUsdFromCents(MEAL_VALUE_CENTS)} you donate adds one meal to a shared
          pool used at participating eateries. Donations are anonymous by default.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-6">
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Amount</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRESET_DONATION_CENTS.map((cents) => (
                <Button
                  key={cents}
                  type="button"
                  variant={preset === cents ? "default" : "outline"}
                  aria-pressed={preset === cents}
                  onClick={() => setPreset(cents)}
                >
                  <span className="grid gap-1">
                    <span>{formatUsdFromCents(cents)}</span>
                    <span className="text-xs font-normal">{mealsFromCents(cents)} meal{mealsFromCents(cents) === 1 ? "" : "s"}</span>
                  </span>
                </Button>
              ))}
              <Button
                type="button"
                variant={preset === "custom" ? "default" : "outline"}
                aria-pressed={preset === "custom"}
                onClick={() => setPreset("custom")}
              >
                Custom
              </Button>
            </div>
            {preset === "custom" ? (
              <div className="space-y-2">
                <Label htmlFor="custom-amount">Amount in dollars</Label>
                <Input
                  id="custom-amount"
                  type="number"
                  inputMode="decimal"
                  min={8}
                  max={MAX_DONATION_CENTS / 100}
                  step="1"
                  aria-invalid={!amountIsValid}
                  aria-describedby="amount-help"
                  value={customDollars}
                  onChange={(event) => setCustomDollars(event.target.value)}
                />
              </div>
            ) : null}
            <p id="amount-help" className="text-sm text-muted-foreground" role={amountIsValid ? undefined : "status"}>
              {amountIsValid
                ? `${mealsFromCents(amountCents)} meal${mealsFromCents(amountCents) === 1 ? "" : "s"}`
                : `Enter an amount from ${formatUsdFromCents(MEAL_VALUE_CENTS)} to ${formatUsdFromCents(MAX_DONATION_CENTS)} in whole dollars.`}
            </p>
          </fieldset>

          <fieldset className="space-y-3" aria-describedby="tip-help">
            <legend className="text-sm font-medium">Tip for eatery staff (optional)</legend>
            <p id="tip-help" className="text-sm text-muted-foreground">
              A cashier rings up each meal and a cook makes the plate. A tip goes to a separate staff tip pool and is paid to
              service staff at participating eateries. No fee is taken from it. Leaving this blank is completely fine.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRESET_TIP_CENTS.map((cents) => (
                <Button
                  key={cents}
                  type="button"
                  variant={tipChoice === cents ? "default" : "outline"}
                  aria-pressed={tipChoice === cents}
                  aria-label={`Tip ${formatUsdFromCents(cents)}`}
                  onClick={() => setTipChoice(tipChoice === cents ? null : cents)}
                >
                  {formatUsdFromCents(cents)}
                </Button>
              ))}
              <Button
                type="button"
                variant={tipChoice === "custom" ? "default" : "outline"}
                aria-pressed={tipChoice === "custom"}
                aria-label="Custom tip"
                onClick={() => setTipChoice(tipChoice === "custom" ? null : "custom")}
              >
                Custom
              </Button>
            </div>
            {tipChoice === "custom" ? (
              <div className="space-y-2">
                <Label htmlFor="custom-tip">Tip in dollars</Label>
                <Input
                  id="custom-tip"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_TIP_CENTS / 100}
                  step="1"
                  aria-invalid={!tipIsValid}
                  aria-describedby="custom-tip-help"
                  value={customTipDollars}
                  onChange={(event) => setCustomTipDollars(event.target.value)}
                />
                <p id="custom-tip-help" className="text-sm text-muted-foreground" role={tipIsValid ? undefined : "status"}>
                  {tipIsValid ? "Whole dollars." : `Enter a tip from $0 to ${formatUsdFromCents(MAX_TIP_CENTS)} in whole dollars, or choose another option.`}
                </p>
              </div>
            ) : null}
          </fieldset>

          {breakdown ? (
            <FeeBreakdown
              donationCents={breakdown.principalCents}
              feeCents={breakdown.operationalFeeCents}
              feeRateBps={breakdown.feeRateBps}
              tipCents={breakdown.tipCents}
              totalCents={breakdown.totalChargedCents}
            />
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="donor-email">Email for Stripe receipt (optional)</Label>
            <Input
              id="donor-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[hsl(var(--primary))]"
              checked={isAnonymous}
              onChange={(event) => setIsAnonymous(event.target.checked)}
            />
            Keep this donation anonymous
          </label>

          {error ? (
            <Alert variant="destructive">{error}</Alert>
          ) : null}

          <Button type="submit" size="lg" variant="accent" className="w-full" disabled={pending || !breakdown}>
            {pending ? "Redirecting to checkout…" : breakdown ? `Pay ${formatUsdFromCents(breakdown.totalChargedCents)}` : "Continue to checkout"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
