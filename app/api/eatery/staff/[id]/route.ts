import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { recordAdminAction } from "@/lib/audit";
import { setEateryStaffActive } from "@/lib/eatery";
import { describeError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Strict: only the active flag can change. Role, eatery and name changes are rejected.
const bodySchema = z.object({ is_active: z.boolean() }).strict();
const uuidSchema = z.string().uuid();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("eatery_admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`eatery-staff-update:${auth.user.id}`, 30, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = await parseJsonBody(request, bodySchema);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  let outcome;
  try {
    // The database only matches staff accounts at this eatery admin's own eatery.
    outcome = await setEateryStaffActive(auth.user.id, id, parsed.data.is_active);
  } catch (error) {
    console.error("eatery/staff: update failed", describeError(error));
    return NextResponse.json({ error: "Could not update this staff login." }, { status: 500 });
  }
  if (!outcome.ok) {
    return outcome.errorCode === "forbidden"
      ? NextResponse.json({ error: "Not permitted." }, { status: 403 })
      : NextResponse.json({ error: "Staff login not found." }, { status: 404 });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: parsed.data.is_active ? "eatery.staff_activated" : "eatery.staff_deactivated",
    targetType: "user",
    targetId: id,
    details: auth.user.eateryId ? { eatery_id: auth.user.eateryId } : undefined,
  });
  return NextResponse.json({ message: parsed.data.is_active ? "Staff login reactivated." : "Staff login deactivated." });
}
