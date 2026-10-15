import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { recordAdminAction } from "@/lib/audit";
import { setEateryDailyLimit } from "@/lib/eatery";
import { describeError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ daily_meal_limit: z.number().int().min(0).max(10_000) }).strict();

/** The eatery admin sets their eatery's daily meal limit: 0 pauses, the owner's ceiling is the maximum. */
export async function PATCH(request: Request) {
  const auth = await requireApiRole("eatery_admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`eatery-settings:${auth.user.id}`, 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  const parsed = await parseJsonBody(request, bodySchema);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  let outcome;
  try {
    outcome = await setEateryDailyLimit(auth.user.id, parsed.data.daily_meal_limit);
  } catch (error) {
    console.error("eatery/settings: update failed", describeError(error));
    return NextResponse.json({ error: "Could not save the daily limit." }, { status: 500 });
  }
  if (!outcome.ok) {
    if (outcome.errorCode === "out_of_range") {
      return NextResponse.json({ error: `Choose a number from 0 to ${String(outcome.data.ceiling)}.` }, { status: 400 });
    }
    return NextResponse.json({ error: "Not permitted." }, { status: 403 });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: "eatery.daily_limit_changed",
    targetType: "eatery",
    targetId: auth.user.eateryId ?? undefined,
    details: { daily_meal_limit: parsed.data.daily_meal_limit },
  });
  return NextResponse.json({
    message: parsed.data.daily_meal_limit === 0 ? "Paused. Students can't use passes here until you raise the limit." : "Daily limit saved.",
  });
}
