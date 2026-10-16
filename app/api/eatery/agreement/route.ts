import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { recordAdminAction } from "@/lib/audit";
import { acceptEateryAgreement } from "@/lib/eatery";
import { describeError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the eatery admin can accept, for their own eatery. The version is the text they were shown.
const bodySchema = z.object({ version: z.number().int().positive() }).strict();

export async function POST(request: Request) {
  const auth = await requireApiRole("eatery_admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`eatery-agreement:${auth.user.id}`, 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }
  const parsed = await parseJsonBody(request, bodySchema);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  let outcome;
  try {
    outcome = await acceptEateryAgreement(auth.user.id, parsed.data.version);
  } catch (error) {
    console.error("eatery/agreement: accept failed", describeError(error));
    return NextResponse.json({ error: "Could not record your acceptance. Please try again." }, { status: 500 });
  }
  if (!outcome.ok) {
    return outcome.errorCode === "stale_version"
      ? NextResponse.json({ error: "The agreement was updated. Reload the page and read the new version." }, { status: 409 })
      : NextResponse.json({ error: "Not permitted." }, { status: 403 });
  }

  await recordAdminAction({
    actorId: auth.user.id,
    action: "eatery.agreement_accepted",
    targetType: "eatery",
    targetId: auth.user.eateryId ?? undefined,
    details: { version: parsed.data.version },
  });
  return NextResponse.json({ message: "Agreement accepted. You can now set up payouts." });
}
