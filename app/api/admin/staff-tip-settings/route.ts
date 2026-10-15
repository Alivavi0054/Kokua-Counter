import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { describeError } from "@/lib/errors";
import { getCurrentStaffTipSetting, listStaffTipSettings, setStaffTipSetting } from "@/lib/finance";
import { rateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/security";
import { recordAdminAction } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  rate_bps: z.number().int().min(0).max(5000),
  min_cents: z.number().int().min(0).max(2000),
  effective_at: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
}).strict();

export async function GET() {
  const auth = await requireApiRole("admin");
  if (!auth.ok) return auth.response;
  try {
    const [current, history] = await Promise.all([getCurrentStaffTipSetting(), listStaffTipSettings()]);
    return NextResponse.json({ current_rate_bps: current.rateBps, current_min_cents: current.minCents, history });
  } catch (error) {
    console.error("admin/staff-tip-settings: read failed", describeError(error));
    return NextResponse.json({ error: "Could not load staff tip settings." }, { status: 500 });
  }
}

/**
 * Sets the staff tip drawn per redeemed meal (a share of the meal value, with a minimum) for FUTURE
 * redemptions. Past draws keep the amount they were made with. This changes how the tip pool is
 * spent, never what any donor is charged.
 */
export async function POST(request: Request) {
  const auth = await requireApiRole("admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`admin-staff-tip-settings:${auth.user.id}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  const parsed = await parseJsonBody(request, bodySchema);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  try {
    const result = await setStaffTipSetting({
      rateBps: parsed.data.rate_bps,
      minCents: parsed.data.min_cents,
      effectiveAt: parsed.data.effective_at ?? null,
      createdBy: auth.user.id,
      note: parsed.data.note || null,
    });
    if (!result.ok) {
      const message =
        result.errorCode === "effective_in_past"
          ? "The effective time cannot be in the past. Changes only apply to future redemptions."
          : "That staff tip setting is not allowed.";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  } catch (error) {
    console.error("admin/staff-tip-settings: update failed", describeError(error));
    return NextResponse.json({ error: "Could not update the staff tip setting." }, { status: 500 });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: "staff_tip.setting_changed",
    targetType: "staff_tip_settings",
    details: { rate_bps: parsed.data.rate_bps, min_cents: parsed.data.min_cents, effective_at: parsed.data.effective_at ?? "now" },
  });
  return NextResponse.json({ message: "Staff tip setting updated for future redemptions." });
}
