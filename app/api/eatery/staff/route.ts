import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { rollbackAuthUser } from "@/lib/admin-accounts";
import { recordAdminAction } from "@/lib/audit";
import { attachEateryStaff } from "@/lib/eatery";
import { describeError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/security";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Strict: an eatery admin can only ever create a staff (scanner) account at their own eatery. There
// is deliberately no role or eatery field; sending one is rejected, and the database decides both.
const bodySchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(2).max(120),
}).strict();

export async function POST(request: Request) {
  const auth = await requireApiRole("eatery_admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`eatery-staff-create:${auth.user.id}`, 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  const parsed = await parseJsonBody(request, bodySchema);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { role: "eatery" },
  });
  if (createError || !created.user) {
    console.error("eatery/staff: createUser failed", describeError(createError));
    return NextResponse.json({ error: "Could not create this login. The email may already be in use." }, { status: 409 });
  }

  let attached;
  try {
    attached = await attachEateryStaff(auth.user.id, created.user.id, parsed.data.displayName);
  } catch (error) {
    console.error("eatery/staff: attach failed", describeError(error));
    attached = { ok: false as const, errorCode: "error", data: {} };
  }
  if (!attached.ok) {
    await rollbackAuthUser(admin, created.user.id, "eatery/staff");
    const status = attached.errorCode === "forbidden" ? 403 : attached.errorCode === "invalid_name" ? 400 : 500;
    return NextResponse.json({ error: "Could not create this staff login." }, { status });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: "eatery.staff_created",
    targetType: "user",
    targetId: created.user.id,
    details: { eatery_id: String(attached.data.eatery_id) },
  });
  return NextResponse.json({ message: "Staff login created.", id: created.user.id });
}
