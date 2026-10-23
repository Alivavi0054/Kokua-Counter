"use client";

import { useState, type FormEvent } from "react";
import { Lock, UtensilsCrossed } from "lucide-react";
import { FeeBreakdown } from "@/components/fee-breakdown";
import { calculateFeeBreakdown } from "@/lib/fees";
import {
  MAX_DONATION_CENTS,
  MAX_TIP_CENTS,
  MEAL_VALUE_CENTS,
  PRESET_DONATION_CENTS,
  PRESET_TIP_CENTS,
} from "@/lib/public-constants";
import { cn, formatUsdFromCents, mealsFromCents } from "@/lib/utils";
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

  const meals = amountIsValid ? mealsFromCents(amountCents) : 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b bg-lagoon-wash">
        <CardTitle className="text-xl">Fund meal credits</CardTitle>
        <CardDescription>
          Each {formatUsdFromCents(MEAL_VALUE_CENTS)} you donate adds one meal to a shared
          pool used at participating eateries. Donations are anonymous by default.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={onSubmit} className="space-y-8">
          <fieldset className="space-y-4">
            <legend className="flex items-center gap-2.5 text-base font-bold">
              <StepNumber n={1} />
              Choose an amount
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PRESET_DONATION_CENTS.map((cents) => (
                <button
                  key={cents}
                  type="button"
                  className={tileClass(preset === cents)}
                  aria-pressed={preset === cents}
                  onClick={() => setPreset(cents)}
                >
                  <span className="font-display text-xl font-extrabold">{formatUsdFromCents(cents)}</span>
                  <span className="text-xs font-medium opacity-85">{mealsFromCents(cents)} meal{mealsFromCents(cents) === 1 ? "" : "s"}</span>
                </button>
              ))}
              <button
                type="button"
                className={tileClass(preset === "custom")}
                aria-pressed={preset === "custom"}
                onClick={() => setPreset("custom")}
              >
                <span className="font-display text-base font-bold">Custom</span>
              </button>
            </div>
            {preset === "custom" ? (
              <div className="space-y-2">
                <Label htmlFor="custom-amount">Amount in dollars</Label>
                <div className="relative max-w-xs">
                  <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-semibold text-muted-foreground" aria-hidden="true">$</span>
                  <Input
                    id="custom-amount"
                    type="number"
                    inputMode="decimal"
                    min={8}
                    max={MAX_DONATION_CENTS / 100}
                    step="1"
                    className="pl-8"
                    aria-invalid={!amountIsValid}
                    aria-describedby="amount-help"
                    value={customDollars}
                    onChange={(event) => setCustomDollars(event.target.value)}
                  />
                </div>
              </div>
            ) : null}
            <p
              id="amount-help"
              className={amountIsValid ? "flex flex-wrap items-center gap-2 text-sm font-medium text-secondary-foreground" : "text-sm font-medium text-destructive"}
              role={amountIsValid ? undefined : "status"}
            >
              {amountIsValid ? (
                <>
                  <span className="flex" aria-hidden="true">
                    {Array.from({ length: Math.min(meals, 10) }, (_, index) => (
                      <span key={index} className="-ml-1 flex size-6 items-center justify-center rounded-full border-2 border-card bg-secondary text-primary first:ml-0">
                        <UtensilsCrossed className="size-3" />
                      </span>
                    ))}
                  </span>
                  {`${meals} meal${meals === 1 ? "" : "s"}`} for students
                </>
              ) : (
                `Enter an amount from ${formatUsdFromCents(MEAL_VALUE_CENTS)} to ${formatUsdFromCents(MAX_DONATION_CENTS)} in whole dollars.`
              )}
            </p>
          </fieldset>

          <fieldset className="space-y-4" aria-describedby="tip-help">
            <legend className="flex items-center gap-2.5 text-base font-bold">
              <StepNumber n={2} />
              Tip for eatery staff (optional)
            </legend>
            <p id="tip-help" className="text-sm leading-relaxed text-muted-foreground">
              A cashier rings up each meal and a cook makes the plate. A tip goes to a separate staff tip pool and is paid to
              service staff at participating eateries. No fee is taken from it. Leaving this blank is completely fine.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PRESET_TIP_CENTS.map((cents) => (
                <button
                  key={cents}
                  type="button"
                  className={tileClass(tipChoice === cents, "success")}
                  aria-pressed={tipChoice === cents}
                  aria-label={`Tip ${formatUsdFromCents(cents)}`}
                  onClick={() => setTipChoice(tipChoice === cents ? null : cents)}
                >
                  <span className="font-display text-lg font-bold">{formatUsdFromCents(cents)}</span>
                </button>
              ))}
              <button
                type="button"
                className={tileClass(tipChoice === "custom", "success")}
                aria-pressed={tipChoice === "custom"}
                aria-label="Custom tip"
                onClick={() => setTipChoice(tipChoice === "custom" ? null : "custom")}
              >
                <span className="font-display text-base font-bold">Custom</span>
              </button>
            </div>
            {tipChoice === "custom" ? (
              <div className="space-y-2">
                <Label htmlFor="custom-tip">Tip in dollars</Label>
                <div className="relative max-w-xs">
                  <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-semibold text-muted-foreground" aria-hidden="true">$</span>
                  <Input
                    id="custom-tip"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_TIP_CENTS / 100}
                    step="1"
                    className="pl-8"
                    aria-invalid={!tipIsValid}
                    aria-describedby="custom-tip-help"
                    value={customTipDollars}
                    onChange={(event) => setCustomTipDollars(event.target.value)}
                  />
                </div>
                <p id="custom-tip-help" className={tipIsValid ? "text-sm text-muted-foreground" : "text-sm font-medium text-destructive"} role={tipIsValid ? undefined : "status"}>
                  {tipIsValid ? "Whole dollars." : `Enter a tip from $0 to ${formatUsdFromCents(MAX_TIP_CENTS)} in whole dollars, or choose another option.`}
                </p>
              </div>
            ) : null}
          </fieldset>

          <section className="space-y-4" aria-labelledby="review-heading">
            <h3 id="review-heading" className="flex items-center gap-2.5 text-base font-bold">
              <StepNumber n={3} />
              Review and pay
            </h3>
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
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-muted/50 p-3.5 text-sm transition-colors hover:bg-muted">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[hsl(var(--primary))]"
                checked={isAnonymous}
                onChange={(event) => setIsAnonymous(event.target.checked)}
              />
              <span>
                <span className="font-semibold">Keep this donation anonymous</span>
                <span className="block text-xs text-muted-foreground">Your name is never shown to students or eateries.</span>
              </span>
            </label>
          </section>

          {error ? (
            <Alert variant="destructive">{error}</Alert>
          ) : null}

          <div className="space-y-2">
            <Button type="submit" size="lg" variant="accent" className="h-14 w-full text-base" disabled={pending || !breakdown}>
              <Lock aria-hidden="true" />
              {pending ? "Redirecting to checkout…" : breakdown ? `Pay ${formatUsdFromCents(breakdown.totalChargedCents)}` : "Continue to checkout"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">You’ll finish on Stripe’s secure checkout page.</p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function StepNumber({ n }: { n: number }) {
  return (
    <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
      {n}
    </span>
  );
}

/** Amount and tip choices: big, tappable tiles that fill with colour when picked. */
function tileClass(selected: boolean, tone: "primary" | "success" = "primary") {
  return cn(
    "flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-3 py-2.5 transition-all active:scale-[0.98]",
    selected
      ? tone === "primary"
        ? "border-primary bg-primary text-primary-foreground shadow-glow"
        : "border-success bg-success text-success-foreground"
      : "border-border bg-card text-foreground hover:-translate-y-px hover:border-primary/50 hover:bg-secondary/50",
  );
}
