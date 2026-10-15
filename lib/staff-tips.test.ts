import { describe, expect, it, vi } from "vitest";
import {
  allocateRefund,
  assessTipRunway,
  calculateFeeBreakdown,
  calculateOperationalFee,
  staffTipDrawCents,
  staffTipTargetCents,
} from "@/lib/fees";
import { settleEateryWithTips, settleStaffTips, type CreateSettlementOutcome, type SettlementDeps } from "@/lib/settlement";

describe("optional staff tip at checkout", () => {
  it("$8.00 donation + $2.00 tip: fee is 5% of the donation only, total $10.40", () => {
    expect(calculateFeeBreakdown(800, 500, 200)).toEqual({
      principalCents: 800,
      feeRateBps: 500,
      operationalFeeCents: 40,
      tipCents: 200,
      totalChargedCents: 1040,
    });
  });

  it("the fee never changes with the tip", () => {
    for (const tip of [0, 100, 200, 500, 10_000]) {
      expect(calculateFeeBreakdown(2400, 500, tip).operationalFeeCents).toBe(120);
    }
  });

  it("rejects negative, fractional or oversized tips", () => {
    for (const tip of [-1, 1.5, 10_001]) {
      expect(() => calculateFeeBreakdown(800, 500, tip)).toThrow(RangeError);
    }
  });
});

describe("staff tip per redeemed meal", () => {
  it("is 15% of the meal value with a $1.00 minimum: $8 -> $1.20, $15 -> $2.25", () => {
    expect(staffTipTargetCents(800, 1500, 100)).toBe(120);
    expect(staffTipTargetCents(1500, 1500, 100)).toBe(225);
    expect(staffTipTargetCents(2200, 1500, 100)).toBe(330);
  });

  it("the minimum applies when the percentage is lower; rate 0 turns draws off", () => {
    expect(staffTipTargetCents(500, 1500, 100)).toBe(100);
    expect(staffTipTargetCents(800, 0, 100)).toBe(0);
  });

  it("draw rule: pay what's left, never below zero", () => {
    expect(staffTipDrawCents(120, 500)).toBe(120);
    expect(staffTipDrawCents(120, 80)).toBe(80);
    expect(staffTipDrawCents(120, 0)).toBe(0);
    expect(staffTipDrawCents(120, -300)).toBe(0);
  });
});

describe("three-way refund allocation (donation, fee, tip)", () => {
  const base = { principalCents: 800, feeCents: 40, tipCents: 200, principalAlreadyAllocatedCents: 0, feeAlreadyAllocatedCents: 0, tipAlreadyAllocatedCents: 0 };

  it("full and half refunds", () => {
    expect(allocateRefund({ ...base, amountCents: 1040 })).toEqual({ principalCents: 800, feeCents: 40, tipCents: 200 });
    expect(allocateRefund({ ...base, amountCents: 520 })).toEqual({ principalCents: 400, feeCents: 20, tipCents: 100 });
  });

  it("random sequences always sum, stay within the originals and exhaust exactly", () => {
    let seed = 777;
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return 1 + (seed % max);
    };
    for (let run = 0; run < 200; run += 1) {
      const principal = 100 * (1 + next(200));
      const fee = calculateOperationalFee(principal);
      const tip = 100 * (next(101) - 1);
      const used = { p: 0, f: 0, t: 0 };
      let remaining = principal + fee + tip;
      while (remaining > 0) {
        const amount = Math.min(remaining, next(Math.max(1, Math.ceil(remaining / 2)) + 1));
        const split = allocateRefund({
          principalCents: principal,
          feeCents: fee,
          tipCents: tip,
          principalAlreadyAllocatedCents: used.p,
          feeAlreadyAllocatedCents: used.f,
          tipAlreadyAllocatedCents: used.t,
          amountCents: amount,
        });
        expect(split.principalCents + split.feeCents + split.tipCents).toBe(amount);
        expect(Math.min(split.principalCents, split.feeCents, split.tipCents)).toBeGreaterThanOrEqual(0);
        used.p += split.principalCents;
        used.f += split.feeCents;
        used.t += split.tipCents;
        remaining -= amount;
      }
      expect(used).toEqual({ p: principal, f: fee, t: tip });
    }
  });
});

describe("tip pool runway", () => {
  const base = { window_days: 30, balance_cents: 10_000, daily_demand_cents: 360, daily_inflow_cents: 360, runway_days: 27.8 };

  it("flags an empty pool, a draining pool, a balanced pool and a pool that is piling up", () => {
    expect(assessTipRunway({ ...base, balance_cents: 0, runway_days: 0 })).toBe("empty");
    expect(assessTipRunway({ ...base, balance_cents: 3_000, runway_days: 8.3 })).toBe("draining");
    expect(assessTipRunway(base)).toBe("balanced");
    expect(assessTipRunway({ ...base, balance_cents: 50_000, runway_days: 138.9, daily_inflow_cents: 500 })).toBe("accumulating");
  });

  it("tips arriving slower than they are drawn with under 45 days left is draining", () => {
    expect(assessTipRunway({ ...base, balance_cents: 4_200, daily_demand_cents: 240, daily_inflow_cents: 200, runway_days: 17.5 })).toBe("draining");
    expect(assessTipRunway({ ...base, balance_cents: 12_000, daily_demand_cents: 240, daily_inflow_cents: 200, runway_days: 50 })).toBe("balanced");
  });

  it("a big balance with tips arriving slower than they are drawn is not 'accumulating'", () => {
    expect(assessTipRunway({ ...base, balance_cents: 50_000, runway_days: 138.9, daily_inflow_cents: 100 })).toBe("balanced");
  });

  it("no recent redemptions: idle with money, empty without", () => {
    expect(assessTipRunway({ ...base, daily_demand_cents: 0, runway_days: null })).toBe("idle");
    expect(assessTipRunway({ ...base, daily_demand_cents: 0, balance_cents: 0, runway_days: null })).toBe("empty");
  });
});

describe("staff tip settlement", () => {
  const mealCreated = { ok: true as const, settlement_id: "11111111-1111-4111-8111-111111111111", amount_cents: 2400, stripe_connect_account_id: "acct_test_123" };
  const tipCreated = { ok: true as const, settlement_id: "22222222-2222-4222-8222-222222222222", amount_cents: 240, stripe_connect_account_id: "acct_test_123" };

  function makeDeps(meals: CreateSettlementOutcome = mealCreated, tips: CreateSettlementOutcome | null = tipCreated) {
    const markSettlementResult = vi.fn<SettlementDeps["markSettlementResult"]>().mockResolvedValue(undefined);
    const transfersCreate = vi.fn<SettlementDeps["stripe"]["transfers"]["create"]>().mockResolvedValue({ id: "tr_test_1" });
    const deps: SettlementDeps = {
      createSettlement: vi.fn<SettlementDeps["createSettlement"]>().mockResolvedValue(meals),
      ...(tips ? { createStaffTipSettlement: vi.fn<NonNullable<SettlementDeps["createStaffTipSettlement"]>>().mockResolvedValue(tips) } : {}),
      markSettlementResult,
      stripe: { transfers: { create: transfersCreate } },
      log: vi.fn(),
    };
    return { deps, markSettlementResult, transfersCreate };
  }

  it("pays tips as their own transfer, flagged as a staff tip in the metadata", async () => {
    const { deps, transfersCreate, markSettlementResult } = makeDeps();
    expect(await settleStaffTips("eatery-1", deps)).toEqual({ status: "paid", settlementId: tipCreated.settlement_id, amountCents: 240 });
    const [params, options] = transfersCreate.mock.calls[0];
    expect(params).toMatchObject({
      amount: 240,
      destination: "acct_test_123",
      metadata: { settlement_id: tipCreated.settlement_id, kind: "staff_tip", staff_tip: "true" },
    });
    expect(params.description).toMatch(/staff tips/i);
    expect(options).toEqual({ idempotencyKey: tipCreated.settlement_id });
    expect(markSettlementResult).toHaveBeenCalledWith({ settlementId: tipCreated.settlement_id, status: "paid", stripeTransferId: "tr_test_1" });
  });

  it("meals and tips are two transfers, meals first", async () => {
    const { deps, transfersCreate } = makeDeps();
    const { meals, tips } = await settleEateryWithTips("eatery-1", deps);
    expect(meals.status).toBe("paid");
    expect(tips.status).toBe("paid");
    expect(transfersCreate.mock.calls.map(([params]) => [params.metadata.kind, params.amount])).toEqual([["meal", 2400], ["staff_tip", 240]]);
  });

  it("tips still settle when there are no new meals", async () => {
    const { deps, transfersCreate } = makeDeps({ ok: false, error_code: "nothing_to_settle" });
    const { meals, tips } = await settleEateryWithTips("eatery-1", deps);
    expect(meals).toEqual({ status: "not_settleable", errorCode: "nothing_to_settle" });
    expect(tips.status).toBe("paid");
    expect(transfersCreate).toHaveBeenCalledTimes(1);
  });

  it("a failed tip transfer leaves the paid meal settlement alone", async () => {
    const { deps, transfersCreate, markSettlementResult } = makeDeps();
    transfersCreate
      .mockResolvedValueOnce({ id: "tr_meal" })
      .mockRejectedValueOnce(Object.assign(new Error("declined"), { type: "StripeInvalidRequestError" }));
    const { meals, tips } = await settleEateryWithTips("eatery-1", deps);
    expect(meals.status).toBe("paid");
    expect(tips).toEqual({ status: "transfer_failed", settlementId: tipCreated.settlement_id });
    expect(markSettlementResult).toHaveBeenCalledWith({ settlementId: mealCreated.settlement_id, status: "paid", stripeTransferId: "tr_meal" });
    expect(markSettlementResult).toHaveBeenCalledWith({ settlementId: tipCreated.settlement_id, status: "failed" });
  });

  it("without a tip settlement dependency there is nothing to settle", async () => {
    const { deps } = makeDeps(mealCreated, null);
    expect(await settleStaffTips("eatery-1", deps)).toEqual({ status: "not_settleable", errorCode: "nothing_to_settle" });
  });
});
