import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { allocateRefund, calculateFeeBreakdown, staffTipTargetCents } from "@/lib/fees";
import { DEFAULT_STAFF_TIP_MIN_CENTS, DEFAULT_STAFF_TIP_RATE_BPS } from "@/lib/public-constants";
import { createMigratedDb } from "./harness";

// The staff tip pool, end to end against real SQL (PGlite). Nothing here is mocked.

const ADMIN = "10000000-0000-4000-8000-000000000001";
const STUDENT = "10000000-0000-4000-8000-000000000002";
const EATERY_USER = "10000000-0000-4000-8000-000000000003";

let db: PGlite;
let eateryId: string;
let counter = 0;

type Json = Record<string, unknown>;
const rpc = async (sql: string, params: unknown[] = []) => (await db.query<{ res: Json }>(`SELECT ${sql} AS res`, params)).rows[0].res;
const rows = async <T = Json>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const num = async (sql: string, params: unknown[] = []) => Number(Object.values((await rows<Json>(sql, params))[0])[0]);

const mealPool = () => num("SELECT public.get_pool_balance()");
const tipPool = () => num("SELECT public.get_tip_pool_balance()");
const opsTotal = () => num("SELECT COALESCE(SUM(amount_cents), 0) FROM public.operations_ledger");

/** A checkout that Stripe confirmed as paid, with an optional tip. */
async function paid(principal: number, tip = 0) {
  const c = await rpc("public.create_contribution($1, $2, TRUE, NULL, $3)", [ADMIN, principal, tip]);
  expect(c.ok, JSON.stringify(c)).toBe(true);
  counter += 1;
  await db.query("SELECT public.record_credit($1, $2, $3, $4)", [c.contribution_id, `cs_${counter}`, `pi_${counter}`, c.total_charged_cents]);
  return c as { contribution_id: string; total_charged_cents: number; operational_fee_cents: number; tip_cents: number };
}

async function hold() {
  counter += 1;
  const hash = (await rows<{ h: string }>("SELECT encode(extensions.digest($1, 'sha256'), 'hex') AS h", [`token-${counter}`]))[0].h;
  const res = await rpc("public.create_qr_hold($1, $2, now() + interval '10 minutes', 10, 20, 30, now())", [STUDENT, hash]);
  return { res, hash };
}

async function redeem() {
  const { res, hash } = await hold();
  expect(res.ok, JSON.stringify(res)).toBe(true);
  const redeemed = await rpc("public.redeem_qr($1, $2, 200, now())", [hash, EATERY_USER]);
  expect(redeemed.ok, JSON.stringify(redeemed)).toBe(true);
  return redeemed as { redemption_id: string; staff_tip_cents: number; staff_tip_target_cents: number };
}

async function refundAll(contributionId: string, amount: number | null = null) {
  counter += 1;
  const r = await rpc("public.reserve_refund($1, $2, 'test', $3, NULL)", [contributionId, amount, ADMIN]);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  const stripeId = `re_${counter}`;
  await db.query("SELECT public.mark_refund_submitted($1, $2)", [r.refund_id, stripeId]);
  await db.query("SELECT public.record_refund($1, $2, $3, $4, 'succeeded')", [contributionId, stripeId, r.amount_cents, r.refund_id]);
  return { ...r, stripeId } as Json & { stripeId: string };
}

const reconciliation = async () => (await rpc("public.finance_reconciliation()")) as { ok: boolean; issues: unknown[] };
const summary = async () => (await rpc("public.finance_summary()")) as Record<string, number>;

beforeEach(async () => {
  db = await createMigratedDb();
  counter = 0;
  eateryId = (await rows<{ id: string }>("SELECT id FROM public.eateries WHERE slug = 'test-eatery'"))[0].id;
}, 60_000);

describe("checkout with a tip", () => {
  it("$8 donation + $2 tip: fee $0.40 on the donation only, total $10.40", async () => {
    const c = await rpc("public.create_contribution($1, 800, TRUE, NULL, 200)", [ADMIN]);
    expect(c).toMatchObject({ ok: true, principal_cents: 800, operational_fee_cents: 40, tip_cents: 200, total_charged_cents: 1040 });
    expect(calculateFeeBreakdown(800, 500, 200)).toMatchObject({ operationalFeeCents: 40, tipCents: 200, totalChargedCents: 1040 });
  });

  it("no tip is the default and leaves the old totals untouched", async () => {
    const c = await rpc("public.create_contribution($1, 800, TRUE, NULL)", [ADMIN]);
    expect(c).toMatchObject({ tip_cents: 0, total_charged_cents: 840 });
  });

  it("the database refuses a fee computed on the tip, and tips are immutable", async () => {
    await expect(
      db.query("INSERT INTO public.contributions (amount_cents, fee_rate_bps, operational_fee_cents, tip_cents) VALUES (800, 500, 50, 200)"),
    ).rejects.toThrow(/contributions_fee_matches_rate_check/);
    const c = await paid(800, 200);
    await expect(db.query("UPDATE public.contributions SET tip_cents = 0 WHERE id = $1", [c.contribution_id])).rejects.toThrow(/immutable/);
  });

  it("rejects negative or oversized tips, and a replayed request key with a different tip", async () => {
    expect((await rpc("public.create_contribution($1, 800, TRUE, NULL, -100)", [ADMIN])).error_code).toBe("invalid_tip");
    expect((await rpc("public.create_contribution($1, 800, TRUE, NULL, 10100)", [ADMIN])).error_code).toBe("invalid_tip");
    await rpc("public.create_contribution($1, 800, TRUE, 'req-tip-1', 200)", [ADMIN]);
    expect((await rpc("public.create_contribution($1, 800, TRUE, 'req-tip-1', 100)", [ADMIN])).error_code).toBe("request_key_reused");
    expect(await rpc("public.create_contribution($1, 800, TRUE, 'req-tip-1', 200)", [ADMIN])).toMatchObject({ replay: true, tip_cents: 200 });
  });

  it("payment books principal to the meal pool, fee to operations and tip to the tip pool, nothing crossing over", async () => {
    await paid(800, 200);
    expect(await mealPool()).toBe(800);
    expect(await opsTotal()).toBe(40);
    expect(await tipPool()).toBe(200);
    expect(await num("SELECT COUNT(*) FROM public.pool_ledger WHERE contribution_id IS NOT NULL AND amount_cents = 200")).toBe(0);
    expect((await reconciliation()).ok).toBe(true);
  });

  it("refuses to book a payment whose charged total does not include the tip", async () => {
    const c = await rpc("public.create_contribution($1, 800, TRUE, NULL, 200)", [ADMIN]);
    await expect(db.query("SELECT public.record_credit($1, 'cs_x', 'pi_x', 840)", [c.contribution_id])).rejects.toThrow(/charged_amount_mismatch/);
  });
});

describe("tip money and meal money never fund each other", () => {
  it("a full tip pool cannot fund a meal when the meal pool is empty", async () => {
    await paid(800, 5000);
    await redeem(); // uses the only meal
    expect(await mealPool()).toBe(0);
    expect(await tipPool()).toBeGreaterThan(0);
    const { res } = await hold();
    expect(res).toMatchObject({ ok: false, error_code: "pool_unavailable" });
  });

  it("a redemption takes exactly one meal value from the meal pool, whatever the tip", async () => {
    await paid(1600, 200);
    await redeem();
    expect(await mealPool()).toBe(800);
  });
});

describe("staff tip draw on redemption", () => {
  it("the launch setting is 15% of the meal value with a $1.00 minimum, matching the app defaults", async () => {
    const setting = (await rows<{ rate_bps: number; min_cents: number }>("SELECT * FROM public.current_staff_tip_setting(now())"))[0];
    expect(setting).toEqual({ rate_bps: DEFAULT_STAFF_TIP_RATE_BPS, min_cents: DEFAULT_STAFF_TIP_MIN_CENTS });
  });

  it("target = max(minimum, round(meal value x rate)); $8 -> $1.20, $15 -> $2.25, rate 0 -> off; SQL agrees with TypeScript", async () => {
    const cases: Array<[number, number, number]> = [[800, 1500, 100], [1500, 1500, 100], [800, 500, 100], [2200, 1500, 100], [800, 0, 100], [833, 1500, 0], [800, 1250, 0]];
    for (const [meal, rate, min] of cases) {
      const sql = await num("SELECT public.staff_tip_target_cents($1, $2, $3)", [meal, rate, min]);
      expect(sql, `${meal}/${rate}/${min}`).toBe(staffTipTargetCents(meal, rate, min));
    }
    expect(staffTipTargetCents(800, 1500, 100)).toBe(120);
    expect(staffTipTargetCents(1500, 1500, 100)).toBe(225);
    expect(staffTipTargetCents(800, 500, 100)).toBe(100); // 5% would be $0.40: the minimum applies
    expect(staffTipTargetCents(800, 0, 100)).toBe(0);
  });

  it("pays the full tip when the pool covers it", async () => {
    await paid(800, 200);
    const r = await redeem();
    expect(r).toMatchObject({ staff_tip_cents: 120, staff_tip_target_cents: 120 });
    expect(await tipPool()).toBe(80);
    const row = (await rows<Json>("SELECT staff_tip_cents, staff_tip_target_cents, staff_tip_status FROM public.redemptions WHERE id = $1", [r.redemption_id]))[0];
    expect(row).toEqual({ staff_tip_cents: 120, staff_tip_target_cents: 120, staff_tip_status: "full" });
    const draw = (await rows<Json>("SELECT amount_cents, metadata FROM public.tip_ledger WHERE redemption_id = $1", [r.redemption_id]))[0];
    expect(Number(draw.amount_cents)).toBe(-120);
    expect(draw.metadata).toMatchObject({ eatery_id: eateryId, target_cents: 120, partial: false });
  });

  it("draw rule: pays what is left and records it as partial, then nothing once empty, and the meal always goes through", async () => {
    await paid(2400, 200); // 3 meals, $2.00 of tips
    const first = await redeem();
    const second = await redeem();
    const third = await redeem();
    expect([first.staff_tip_cents, second.staff_tip_cents, third.staff_tip_cents]).toEqual([120, 80, 0]);
    const statuses = await rows<{ staff_tip_status: string }>("SELECT staff_tip_status FROM public.redemptions ORDER BY redeemed_at, id");
    expect(statuses.map((s) => s.staff_tip_status).sort()).toEqual(["full", "none", "partial"]);
    expect(await tipPool()).toBe(0);
    expect(await mealPool()).toBe(0);
    const partial = (await rows<Json>("SELECT metadata FROM public.tip_ledger WHERE redemption_id = $1", [second.redemption_id]))[0];
    expect(partial.metadata).toMatchObject({ partial: true, target_cents: 120 });
    // no ledger entry for an empty draw
    expect(await num("SELECT COUNT(*) FROM public.tip_ledger WHERE redemption_id = $1", [third.redemption_id])).toBe(0);
  });

  it("an empty tip pool never blocks a meal", async () => {
    await paid(800, 0);
    const r = await redeem();
    expect(r.staff_tip_cents).toBe(0);
    expect(await tipPool()).toBe(0);
  });

  it("a negative tip pool (after refunds) draws nothing", async () => {
    const c = await paid(800, 200);
    await paid(1600, 0); // enough meal money that the refund below cannot empty the meal pool
    await redeem(); // draws 120, pool 80
    await refundAll(c.contribution_id); // refunds the 200 tip, pool -120
    expect(await tipPool()).toBe(-120);
    expect((await redeem()).staff_tip_cents).toBe(0);
  });

  it("an admin setting change applies to later redemptions only; rate 0 turns draws off", async () => {
    await paid(2400, 1000);
    const before = await redeem();
    expect(before.staff_tip_cents).toBe(120);
    expect((await rpc("public.set_staff_tip_setting(2500, 100, NULL, $1, 'raise')", [ADMIN])).ok).toBe(true);
    expect((await redeem()).staff_tip_cents).toBe(200);
    expect((await rpc("public.set_staff_tip_setting(0, 100, NULL, $1, 'pause')", [ADMIN])).ok).toBe(true);
    const off = await redeem();
    expect(off).toMatchObject({ staff_tip_cents: 0, staff_tip_target_cents: 0 });
    expect((await rows<Json>("SELECT staff_tip_status FROM public.redemptions WHERE id = $1", [off.redemption_id]))[0].staff_tip_status).toBe("off");
    expect(await num("SELECT staff_tip_cents FROM public.redemptions WHERE id = $1", [before.redemption_id])).toBe(120);
  });

  it("rejects invalid settings and back-dating", async () => {
    expect((await rpc("public.set_staff_tip_setting(5001, 100, NULL, $1)", [ADMIN])).error_code).toBe("invalid_rate");
    expect((await rpc("public.set_staff_tip_setting(1500, 2001, NULL, $1)", [ADMIN])).error_code).toBe("invalid_minimum");
    expect((await rpc("public.set_staff_tip_setting(1500, 100, now() - interval '1 day', $1)", [ADMIN])).error_code).toBe("effective_in_past");
    await expect(db.query("UPDATE public.staff_tip_settings SET rate_bps = 1")).rejects.toThrow(/append-only/);
  });
});

describe("staff tip settlement", () => {
  beforeEach(async () => {
    await db.query("UPDATE public.eateries SET stripe_connect_account_id = 'acct_test_1'");
    // The eatery admin has accepted the eatery agreement (required before tips are transferred).
    await db.query("SELECT public.accept_eatery_agreement('10000000-0000-4000-8000-000000000003', 1)");
  });

  it("is separate from the meal settlement: meals pay meal value only, tips pay drawn tips only", async () => {
    await paid(1600, 200);
    await redeem();
    await redeem(); // 120 + 80 drawn
    const meals = await rpc("public.create_settlement($1, now())", [eateryId]);
    const tips = await rpc("public.create_staff_tip_settlement($1, now())", [eateryId]);
    expect(meals).toMatchObject({ ok: true, amount_cents: 1600 });
    expect(tips).toMatchObject({ ok: true, amount_cents: 200, meal_count: 2, stripe_connect_account_id: "acct_test_1" });
    const kinds = await rows<{ kind: string; amount_cents: number }>("SELECT kind, amount_cents FROM public.settlements ORDER BY kind");
    expect(kinds).toEqual([{ kind: "meals", amount_cents: 1600 }, { kind: "staff_tips", amount_cents: 200 }]);
  });

  it("cannot pay the same tips twice; a failed tip transfer releases them for the next settlement", async () => {
    await paid(800, 200);
    await redeem();
    const first = await rpc("public.create_staff_tip_settlement($1, now())", [eateryId]);
    expect((await rpc("public.create_staff_tip_settlement($1, now())", [eateryId])).error_code).toBe("nothing_to_settle");
    await db.query("SELECT public.mark_settlement_result($1, 'failed', NULL, NULL)", [first.settlement_id]);
    const retry = await rpc("public.create_staff_tip_settlement($1, now())", [eateryId]);
    expect(retry).toMatchObject({ ok: true, amount_cents: 120 });
    await db.query("SELECT public.mark_settlement_result($1, 'paid', 'tr_tip', NULL)", [retry.settlement_id]);
    await expect(db.query("SELECT public.mark_settlement_result($1, 'failed', NULL, NULL)", [retry.settlement_id])).rejects.toThrow(/already_finalised/);
    expect(await summary()).toMatchObject({ staff_tips_paid_cents: 120, staff_tips_unsettled_cents: 0, settlements_paid_cents: 0 });
  });

  it("a failed meal transfer does not release tips, and vice versa", async () => {
    await paid(800, 200);
    await redeem();
    const meals = await rpc("public.create_settlement($1, now())", [eateryId]);
    const tips = await rpc("public.create_staff_tip_settlement($1, now())", [eateryId]);
    await db.query("SELECT public.mark_settlement_result($1, 'failed', NULL, NULL)", [meals.settlement_id]);
    expect(await num("SELECT COUNT(*) FROM public.redemptions WHERE tip_settlement_id = $1", [tips.settlement_id])).toBe(1);
    expect(await num("SELECT COUNT(*) FROM public.redemptions WHERE settlement_id IS NULL")).toBe(1);
  });

  it("there is nothing to settle when no tips were drawn", async () => {
    await paid(800, 0);
    await redeem();
    expect((await rpc("public.create_staff_tip_settlement($1, now())", [eateryId])).error_code).toBe("nothing_to_settle");
  });
});

describe("refunds and disputes with a tip", () => {
  it("full refund returns donation, fee and tip; the contribution is fully refunded and the ledgers reconcile", async () => {
    const c = await paid(800, 200);
    const r = await refundAll(c.contribution_id);
    expect(r).toMatchObject({ amount_cents: 1040, principal_cents: 800, fee_cents: 40, tip_cents: 200 });
    expect(await tipPool()).toBe(0);
    const row = (await rows<Json>("SELECT status, tip_refunded_cents FROM public.contributions WHERE id = $1", [c.contribution_id]))[0];
    expect(row).toEqual({ status: "refunded", tip_refunded_cents: 200 });
    expect((await reconciliation()).ok).toBe(true);
  });

  it("partial refunds split proportionally across donation, fee and tip ($5.20 of $10.40 -> $4.00 + $0.20 + $1.00)", async () => {
    const c = await paid(800, 200);
    const r = await refundAll(c.contribution_id, 520);
    expect(r).toMatchObject({ principal_cents: 400, fee_cents: 20, tip_cents: 100 });
    const rest = await refundAll(c.contribution_id);
    expect(rest).toMatchObject({ principal_cents: 400, fee_cents: 20, tip_cents: 100 });
    expect((await reconciliation()).ok).toBe(true);
  });

  it("a refunded tip that was already drawn for staff becomes a tip recovery obligation, like meals", async () => {
    const c = await paid(800, 200);
    await redeem(); // meal used, 120 of the tip drawn
    await refundAll(c.contribution_id);
    const refund = (await rows<Json>("SELECT recovery_obligation_cents, tip_recovery_obligation_cents FROM public.refunds"))[0];
    expect(refund).toEqual({ recovery_obligation_cents: 800, tip_recovery_obligation_cents: 120 });
    expect(await summary()).toMatchObject({
      outstanding_meal_recovery_cents: 800,
      outstanding_tip_recovery_cents: 120,
      outstanding_recovery_cents: 920,
      tip_pool_balance_cents: -120,
    });
  });

  it("a reversed refund restores the tip pool", async () => {
    const c = await paid(800, 200);
    const r = await refundAll(c.contribution_id);
    await db.query("SELECT public.record_refund_reversal($1)", [r.stripeId]);
    expect(await tipPool()).toBe(200);
    expect((await rows<Json>("SELECT tip_refunded_cents, status FROM public.contributions WHERE id = $1", [c.contribution_id]))[0]).toEqual({
      tip_refunded_cents: 0,
      status: "completed",
    });
    expect((await reconciliation()).ok).toBe(true);
  });

  it("a lost dispute books the tip chargeback against the tip pool", async () => {
    const c = await paid(800, 200);
    await db.query("SELECT public.record_dispute_opened($1, 'dp_1', 1040, 'fraudulent', 'needs_response', 1500)", [c.contribution_id]);
    expect(await summary()).toMatchObject({ disputes_open_tip_cents: 200 });
    await db.query("SELECT public.record_dispute_closed('dp_1', 'lost', 1500)");
    expect(await tipPool()).toBe(0);
    expect(await summary()).toMatchObject({ chargeback_tip_cents: 200, tips_refunded_cents: 200 });
    expect((await reconciliation()).ok).toBe(true);
  });

  it("SQL and TypeScript agree on the three-way split, and with no tip it matches the original two-way split", async () => {
    const cases = [
      [800, 40, 200, 0, 0, 0, 520], [800, 40, 200, 0, 0, 0, 1], [800, 40, 200, 0, 0, 0, 2], [800, 40, 200, 400, 20, 100, 333],
      [800, 40, 10000, 0, 0, 0, 3], [1000, 50, 100, 0, 0, 0, 999], [800, 40, 0, 0, 0, 0, 420], [800, 40, 0, 267, 13, 0, 280],
    ];
    for (const [p, f, t, pu, fu, tu, amount] of cases) {
      const sql = (await rows<Json>("SELECT * FROM public.allocate_payment_components($1, $2, $3, $4, $5, $6, $7)", [p, f, t, pu, fu, tu, amount]))[0];
      const ts = allocateRefund({ principalCents: p, feeCents: f, tipCents: t, principalAlreadyAllocatedCents: pu, feeAlreadyAllocatedCents: fu, tipAlreadyAllocatedCents: tu, amountCents: amount });
      expect({ principalCents: Number(sql.principal_cents), feeCents: Number(sql.fee_cents), tipCents: Number(sql.tip_cents) }, JSON.stringify([p, f, t, pu, fu, tu, amount])).toEqual(ts);
      expect(ts.principalCents + ts.feeCents + ts.tipCents).toBe(amount);
      if (t === 0) {
        const old = (await rows<Json>("SELECT * FROM public.allocate_refund_components($1, $2, $3, $4, $5)", [p, f, pu, fu, amount]))[0];
        expect({ principalCents: Number(old.principal_cents), feeCents: Number(old.fee_cents), tipCents: 0 }).toEqual(ts);
      }
    }
  });
});

describe("ledger guards, privileges and reporting", () => {
  it("tip_ledger is append-only and enforces entry signs", async () => {
    const c = await paid(800, 200);
    await expect(db.query("UPDATE public.tip_ledger SET amount_cents = 1")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM public.tip_ledger")).rejects.toThrow(/append-only/);
    await expect(db.query("TRUNCATE public.tip_ledger")).rejects.toThrow(/append-only/);
    await expect(
      db.query("INSERT INTO public.tip_ledger (entry_type, amount_cents, contribution_id) VALUES ('tip_credit', -5, $1)", [c.contribution_id]),
    ).rejects.toThrow(/must be positive/);
    await expect(db.query("INSERT INTO public.tip_ledger (entry_type, amount_cents) VALUES ('tip_draw', -5)")).rejects.toThrow(/must reference a redemption/);
  });

  it("reconciliation catches a tip draw that does not match its redemption", async () => {
    await paid(800, 200);
    const r = await redeem();
    await db.query("ALTER TABLE public.redemptions DISABLE TRIGGER USER");
    await db.query("UPDATE public.redemptions SET staff_tip_cents = 100 WHERE id = $1", [r.redemption_id]);
    const report = await reconciliation();
    expect(report.ok).toBe(false);
    expect(report.issues).toContainEqual(expect.objectContaining({ check: "staff_tip_draw", expected_cents: 100, ledger_cents: 120 }));
  });

  it("finance summary reports both pools and the draw outcomes", async () => {
    await paid(2400, 200);
    await redeem();
    await redeem();
    await redeem();
    expect(await summary()).toMatchObject({
      pool_balance_cents: 0,
      tip_pool_balance_cents: 0,
      tips_credited_cents: 200,
      net_tips_cents: 200,
      staff_tips_drawn_cents: 200,
      staff_tip_draws_full_count: 1,
      staff_tip_draws_partial_count: 1,
      staff_tip_draws_none_count: 1,
      staff_tips_unsettled_cents: 200,
      fees_charged_cents: 120,
    });
  });

  it("runway: tip pool balance divided by recent demand at the current setting", async () => {
    await paid(2400, 1200);
    await redeem();
    await redeem();
    await redeem(); // 3 x 120 drawn, 840 left
    const runway = (await rpc("public.staff_tip_runway(800, 30, now())")) as Record<string, number>;
    expect(runway).toMatchObject({
      window_days: 30,
      balance_cents: 840,
      target_per_meal_cents: 120,
      redemptions_in_window: 3,
      daily_demand_cents: 12, // 3 meals x $1.20 / 30 days
      daily_inflow_cents: 40, // $12.00 / 30 days
      daily_drawn_cents: 12,
    });
    expect(Number(runway.runway_days)).toBe(70); // 840 / 12
    const idle = (await rpc("public.staff_tip_runway(800, 30, now() + interval '60 days')")) as Record<string, unknown>;
    expect(idle).toMatchObject({ redemptions_in_window: 0, runway_days: null });
  });
});
