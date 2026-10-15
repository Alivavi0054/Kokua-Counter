import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminAction } from "@/lib/audit";
import { setEateryMealCeiling } from "@/lib/eatery";

// Either switch the eatery on/off, or set the ceiling for its eatery admin's daily meal limit.
const updateSchema = z.union([
  z.object({ is_active: z.boolean() }).strict(),
  z.object({ meal_limit_ceiling: z.number().int().min(0).max(10_000) }).strict(),
]);

const uuidSchema = z.string().uuid();

export const runtime = "nodejs";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiRole("admin");
  if (!auth.ok) {
    return auth.response;
  }

  const limited = rateLimit(`admin-eatery-update:${auth.user.id}`, 30, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  if ("meal_limit_ceiling" in parsed.data) {
    const ceiling = parsed.data.meal_limit_ceiling;
    const outcome = await setEateryMealCeiling(id, ceiling).catch(() => null);
    if (!outcome?.ok) {
      return NextResponse.json({ error: outcome?.errorCode === "not_found" ? "Eatery not found." : "Could not update the ceiling." }, { status: outcome?.errorCode === "not_found" ? 404 : 500 });
    }
    await recordAdminAction({
      actorId: auth.user.id,
      action: "eatery.meal_ceiling_changed",
      targetType: "eatery",
      targetId: id,
      details: { meal_limit_ceiling: ceiling },
    });
    return NextResponse.json({ message: "Daily meal ceiling updated." });
  }

  const isActive = parsed.data.is_active;
  const admin = createAdminClient();
  const { error } = await admin
    .from("eateries")
    .update({ is_active: isActive })
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: "Could not update eatery." }, { status: 500 });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: isActive ? "eatery.activated" : "eatery.deactivated",
    targetType: "eatery",
    targetId: id,
  });
  return NextResponse.json({ message: "Eatery updated." });
}
