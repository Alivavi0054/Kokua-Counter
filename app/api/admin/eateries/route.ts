import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth/guards";
import { rollbackAuthUser } from "@/lib/admin-accounts";
import { describeError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminAction } from "@/lib/audit";

const createEaterySchema = z.object({
  name: z.string().trim().min(2).max(200),
  address: z.string().trim().min(2).max(300),
  island: z.string().trim().min(2).max(100),
  ownerEmail: z.string().trim().email().max(254),
  ownerPassword: z.string().min(8).max(128),
  ownerDisplayName: z.string().trim().min(2).max(120),
}).strict();

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    || "eatery";
}

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await requireApiRole("admin");
  if (!auth.ok) return auth.response;

  const limited = rateLimit(`admin-eatery-create:${auth.user.id}`, 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Too many requests. Please wait." }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = createEaterySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please complete all required fields." }, { status: 400 });
  }

  const { name, address, island, ownerEmail, ownerPassword, ownerDisplayName } = parsed.data;
  const admin = createAdminClient();

  // 1. The eatery itself (its first eatery admin is attached below).
  const baseSlug = slugify(name);
  let eateryId: string | null = null;
  let slug = baseSlug;
  for (let attempt = 0; attempt < 5 && !eateryId; attempt += 1) {
    const { data: inserted, error: eateryError } = await admin
      .from("eateries")
      .insert({ name, slug, address, island, contact_email: ownerEmail, is_active: true })
      .select("id")
      .single();
    if (inserted) {
      eateryId = inserted.id;
    } else if (eateryError?.code === "23505") {
      slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    } else {
      console.error("admin/eateries: eatery insert failed", describeError(eateryError));
      return NextResponse.json({ error: "Could not create the eatery." }, { status: 500 });
    }
  }
  if (!eateryId) {
    console.error("admin/eateries: could not find a unique slug");
    return NextResponse.json({ error: "Could not create a unique eatery slug." }, { status: 500 });
  }

  const removeEatery = async () => {
    const { error } = await admin.from("eateries").delete().eq("id", eateryId);
    if (error) console.error("admin/eateries: rollback of eatery failed", eateryId, describeError(error));
  };

  // 2. Its eatery admin: the person who connects payouts, sets the daily limit and manages staff.
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: ownerEmail,
    password: ownerPassword,
    email_confirm: true,
    user_metadata: { role: "eatery_admin" },
  });
  if (createError || !created.user) {
    console.error("admin/eateries: createUser failed", describeError(createError));
    await removeEatery();
    return NextResponse.json({ error: "Could not create the eatery admin account." }, { status: 409 });
  }

  const { error: profileError } = await admin.from("users").upsert(
    {
      id: created.user.id,
      role: "eatery_admin",
      display_name: ownerDisplayName,
      public_alias: ownerDisplayName,
      eatery_id: eateryId,
      is_active: true,
    },
    { onConflict: "id" },
  );
  if (profileError) {
    console.error("admin/eateries: eatery admin profile failed", describeError(profileError));
    await rollbackAuthUser(admin, created.user.id, "admin/eateries");
    await removeEatery();
    return NextResponse.json({ error: "Could not create the eatery." }, { status: 500 });
  }

  await admin.from("eateries").update({ owner_user_id: created.user.id }).eq("id", eateryId);
  await recordAdminAction({ actorId: auth.user.id, action: "eatery.created", targetType: "eatery", targetId: slug });
  return NextResponse.json({ message: "Eatery and its eatery admin created.", slug });
}
