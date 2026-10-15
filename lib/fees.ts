import { DEFAULT_OPERATIONAL_FEE_BPS, MAX_OPERATIONAL_FEE_BPS, MAX_TIP_CENTS } from "@/lib/public-constants";

/**
 * Operational fee arithmetic. All amounts are integer cents and the rate is an integer number
 * of basis points (1 bp = 0.01%), so no binary floating point is ever involved.
 *
 * ROUNDING RULE (permanent, mirrored by public.calculate_operational_fee in SQL):
 *   fee = round-half-up(principal * rateBps / 10_000) to the nearest cent,
 *   computed as floor((principal * rateBps + 5_000) / 10_000).
 *
 * The database is authoritative: contributions snapshot the rate and fee when they are created
 * (public.create_contribution). These helpers exist for previews and tests, and must agree with SQL.
 */

export type FeeBreakdown = {
  principalCents: number;
  feeRateBps: number;
  operationalFeeCents: number;
  /** Optional, donor-chosen tip for eatery staff. Never subject to the operational fee. */
  tipCents: number;
  totalChargedCents: number;
};

export function isValidFeeRateBps(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_OPERATIONAL_FEE_BPS;
}

function assertCents(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer number of cents`);
  }
}

export function calculateOperationalFee(principalCents: number, feeRateBps: number = DEFAULT_OPERATIONAL_FEE_BPS): number {
  assertCents(principalCents, "principalCents");
  if (!isValidFeeRateBps(feeRateBps)) {
    throw new RangeError(`feeRateBps must be an integer between 0 and ${MAX_OPERATIONAL_FEE_BPS}`);
  }
  return Math.floor((principalCents * feeRateBps + 5_000) / 10_000);
}

export function isValidTipCents(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_TIP_CENTS;
}

/**
 * Donation + operational fee + optional tip. The fee is calculated on the donation only: the tip
 * reaches eatery staff in full. Mirrors public.create_contribution.
 */
export function calculateFeeBreakdown(
  principalCents: number,
  feeRateBps: number = DEFAULT_OPERATIONAL_FEE_BPS,
  tipCents = 0,
): FeeBreakdown {
  if (!isValidTipCents(tipCents)) {
    throw new RangeError(`tipCents must be an integer between 0 and ${MAX_TIP_CENTS}`);
  }
  const operationalFeeCents = calculateOperationalFee(principalCents, feeRateBps);
  return {
    principalCents,
    feeRateBps,
    operationalFeeCents,
    tipCents,
    totalChargedCents: principalCents + operationalFeeCents + tipCents,
  };
}

/**
 * Staff tip drawn from the tip pool per redeemed meal, before the pool balance is applied.
 * Mirrors public.staff_tip_target_cents: max(minimum, round-half-up(meal value * rate)); a rate of 0
 * turns draws off. Expressed as a share of the meal value so it keeps pace when the meal value rises.
 */
export function staffTipTargetCents(mealValueCents: number, rateBps: number, minCents: number): number {
  assertCents(mealValueCents, "mealValueCents");
  assertCents(minCents, "minCents");
  if (!Number.isInteger(rateBps) || rateBps < 0) throw new RangeError("rateBps must be a non-negative integer");
  if (rateBps === 0) return 0;
  return Math.max(minCents, Math.floor((mealValueCents * rateBps + 5_000) / 10_000));
}

/** Pay what's left: the full target if the tip pool covers it, otherwise whatever remains, never below zero. */
export function staffTipDrawCents(targetCents: number, tipPoolBalanceCents: number): number {
  return Math.min(targetCents, Math.max(0, tipPoolBalanceCents));
}

/** "5%" or "2.5%": exact for any whole basis-point rate. */
export function formatFeeRate(feeRateBps: number): string {
  const percent = feeRateBps / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

export type TipRunwayInput = {
  window_days: number;
  balance_cents: number;
  daily_demand_cents: number;
  daily_inflow_cents: number;
  runway_days: number | null;
};

export type TipRunwayStatus = "empty" | "draining" | "balanced" | "accumulating" | "idle";

/** Below this many days of tips left, the pool is draining. */
export const TIP_RUNWAY_DRAINING_DAYS = 14;
/** Below this many days left, tips arriving slower than they are drawn also counts as draining. */
export const TIP_RUNWAY_NET_OUTFLOW_DAYS = 45;
/** Above this many days banked, with tips arriving at least as fast as they are drawn, money is piling up. */
export const TIP_RUNWAY_ACCUMULATING_DAYS = 90;

/**
 * Reads the tip pool runway (balance / recent demand) as a direction, so an admin can adjust the tip
 * percentage before tips run dry or money sits unspent in the pool.
 */
export function assessTipRunway(r: TipRunwayInput): TipRunwayStatus {
  if (r.daily_demand_cents <= 0) return r.balance_cents > 0 ? "idle" : "empty";
  if (r.balance_cents <= 0) return "empty";
  const days = r.runway_days ?? Number.POSITIVE_INFINITY;
  if (days < TIP_RUNWAY_DRAINING_DAYS) return "draining";
  if (days < TIP_RUNWAY_NET_OUTFLOW_DAYS && r.daily_inflow_cents < r.daily_demand_cents) return "draining";
  if (days > TIP_RUNWAY_ACCUMULATING_DAYS && r.daily_inflow_cents >= r.daily_demand_cents) return "accumulating";
  return "balanced";
}

export type RefundAllocation = { principalCents: number; feeCents: number; tipCents: number };

/**
 * Split a refund (or reversal) amount between donation principal, operational fee and staff tip.
 * Mirrors public.allocate_payment_components in SQL (and, with no tip, allocate_refund_components).
 *
 * - The amount is allocated proportionally to the ORIGINAL principal/fee/tip split of the payment
 *   (fee share = round-half-up(amount * fee / total), likewise for the tip), never to current settings.
 * - principalCents + feeCents + tipCents always equals the refund amount.
 * - A refund that consumes everything still refundable takes exactly the remaining principal and
 *   remaining fee, so rounding remainders always land on the final refund.
 * - Component totals can never exceed the original principal or fee.
 */
export function allocateRefund(params: {
  principalCents: number;
  feeCents: number;
  tipCents?: number;
  principalAlreadyAllocatedCents: number;
  feeAlreadyAllocatedCents: number;
  tipAlreadyAllocatedCents?: number;
  amountCents: number;
}): RefundAllocation {
  const { principalCents, feeCents, principalAlreadyAllocatedCents, feeAlreadyAllocatedCents, amountCents } = params;
  const tipCents = params.tipCents ?? 0;
  const tipAlreadyAllocatedCents = params.tipAlreadyAllocatedCents ?? 0;
  const remainingPrincipal = principalCents - principalAlreadyAllocatedCents;
  const remainingFee = feeCents - feeAlreadyAllocatedCents;
  const remainingTip = tipCents - tipAlreadyAllocatedCents;
  const remainingTotal = remainingPrincipal + remainingFee + remainingTip;

  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new RangeError("refund_amount_must_be_positive");
  if (remainingPrincipal < 0 || remainingFee < 0 || remainingTip < 0) throw new RangeError("allocation_state_invalid");
  if (amountCents > remainingTotal) throw new RangeError("refund_exceeds_remaining");

  if (amountCents === remainingTotal) {
    return { principalCents: remainingPrincipal, feeCents: remainingFee, tipCents: remainingTip };
  }

  const total = principalCents + feeCents + tipCents;
  let fee = Math.min(Math.floor((2 * amountCents * feeCents + total) / (2 * total)), remainingFee);
  let tip = Math.min(Math.floor((2 * amountCents * tipCents + total) / (2 * total)), remainingTip);
  if (fee + tip > amountCents) tip = amountCents - fee;
  let principal = amountCents - fee - tip;
  if (principal > remainingPrincipal) {
    const excess = principal - remainingPrincipal;
    principal = remainingPrincipal;
    const toFee = Math.min(excess, remainingFee - fee);
    fee += toFee;
    tip += excess - toFee;
  }
  return { principalCents: principal, feeCents: fee, tipCents: tip };
}

/**
 * Parses an administrator-entered percentage such as "5", "5.25" or "0" into basis points using
 * string arithmetic only (never floating point). Returns null for anything invalid or above the cap.
 */
export function percentToBps(input: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0") || "0");
  const bps = whole * 100 + fraction;
  return isValidFeeRateBps(bps) ? bps : null;
}
