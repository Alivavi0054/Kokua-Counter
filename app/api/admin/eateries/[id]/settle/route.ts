import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { createSettlement, createStaffTipSettlement, markSettlementResult } from "@/lib/ledger";
import { rateLimit } from "@/lib/rate-limit";
import { settleEateryWithTips, type SettleEateryResult } from "@/lib/settlement";
import { getStripe } from "@/lib/stripe/client";
import { recordAdminAction } from "@/lib/audit";

const uuidSchema = z.string().uuid();

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const errorMessages = {
  eatery_not_found: "This eatery could not be found.",
  payouts_not_connected: "This eatery has not connected a payout account yet.",
  nothing_to_settle: "There is nothing to settle for this eatery right now.",
  agreement_not_accepted: "Staff tips are waiting: this eatery's admin has not accepted the eatery agreement yet.",
} as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`admin-settle:${auth.user.id}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Please wait before trying again." }, { status: 429 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  let stripe: ReturnType<typeof getStripe>;
  try {
    stripe = getStripe();
  } catch (error) {
    console.error("settle: Stripe is not configured", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Payouts are unavailable right now." }, { status: 503 });
  }

  const { meals, tips } = await settleEateryWithTips(id, {
    createSettlement,
    createStaffTipSettlement,
    markSettlementResult,
    stripe,
    log: (message, detail) => console.error(`settle: ${message}`, detail),
  });

  for (const [kind, result] of [["meals", meals], ["staff_tips", tips]] as const) {
    if (result.status === "not_settleable") continue;
    const prefix = kind === "meals" ? "settlement" : "staff_tip_settlement";
    await recordAdminAction({
      actorId: auth.user.id,
      action: result.status === "paid" ? `${prefix}.paid` : result.status === "transfer_failed" ? `${prefix}.failed` : `${prefix}.needs_reconciliation`,
      targetType: "eatery",
      targetId: id,
      details: { settlement_id: result.settlementId, ...(result.status === "paid" ? { amount_cents: result.amountCents } : {}) },
    });
  }

  const paidCents = (result: SettleEateryResult) => (result.status === "paid" ? result.amountCents : 0);
  const summary = {
    meal_settlement_id: "settlementId" in meals ? meals.settlementId : null,
    amount_cents: paidCents(meals),
    staff_tip_settlement_id: "settlementId" in tips ? tips.settlementId : null,
    staff_tip_cents: paidCents(tips),
    // Drawn tips stay queued (nothing is lost) until the eatery admin accepts the agreement.
    staff_tips_waiting_for_agreement: tips.status === "not_settleable" && tips.errorCode === "agreement_not_accepted",
  };

  if (meals.status === "not_settleable" && tips.status === "not_settleable") {
    // Prefer the tip reason when tips are the blocked part, so the admin sees why money is waiting.
    const reason = tips.errorCode === "agreement_not_accepted" ? tips.errorCode : meals.errorCode;
    return NextResponse.json({ error: errorMessages[reason] }, { status: 409 });
  }
  const unconfirmed = [meals, tips].filter((result) => result.status === "needs_reconciliation");
  if (unconfirmed.length > 0) {
    return NextResponse.json(
      {
        error:
          "A payout may have been sent, but it could not be confirmed in the ledger. Do not retry. Check Stripe and reconcile this settlement manually.",
        ...summary,
        settlement_ids: unconfirmed.map((result) => ("settlementId" in result ? result.settlementId : null)),
        transfer_ids: unconfirmed.map((result) => (result.status === "needs_reconciliation" ? result.transferId : null)),
      },
      { status: 500 },
    );
  }
  if (meals.status === "transfer_failed" || tips.status === "transfer_failed") {
    const which = meals.status === "transfer_failed" && tips.status === "transfer_failed"
      ? "the meal and staff tip transfers"
      : meals.status === "transfer_failed" ? "the meal transfer" : "the staff tip transfer";
    return NextResponse.json({ error: `Could not complete ${which}.`, ...summary }, { status: 502 });
  }

  return NextResponse.json({ message: "Settlement completed.", ...summary });
}
