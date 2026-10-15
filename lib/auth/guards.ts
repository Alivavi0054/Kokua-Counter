import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isUserRole, roleHome, type UserRole } from "@/lib/auth/roles";

export type AppUser = {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  isActive: boolean;
  /** The eatery an eatery admin or eatery staff account belongs to; null for everyone else. */
  eateryId: string | null;
};

export type ApiRoleResult =
  | { ok: true; user: AppUser }
  | { ok: false; response: NextResponse };

export async function loadUser(): Promise<AppUser | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return null;
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, role, display_name, is_active, eatery_id")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !isUserRole(profile.role) || !profile.is_active) {
    return null;
  }
  if (profile.role === "student" && !user.email_confirmed_at) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    role: profile.role,
    displayName: profile.display_name,
    isActive: profile.is_active,
    eateryId: profile.eatery_id ?? null,
  };
}

export async function requireUser(): Promise<AppUser> {
  const user = await loadUser();
  if (!user) {
    redirect("/auth/login");
  }
  return user;
}

function hasRole(user: AppUser, role: UserRole | readonly UserRole[]): boolean {
  return typeof role === "string" ? user.role === role : role.includes(user.role);
}

/** Pages: one role or any of several (e.g. EATERY_ROLES). */
export async function requireRole(role: UserRole | readonly UserRole[]): Promise<AppUser> {
  const user = await requireUser();
  if (!hasRole(user, role)) {
    // Signed in with the wrong role: send them to their own dashboard rather than a login form.
    redirect(roleHome(user.role));
  }
  return user;
}

export async function requireApiRole(role: UserRole | readonly UserRole[]): Promise<ApiRoleResult> {
  const user = await loadUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    };
  }
  if (!hasRole(user, role)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not permitted." }, { status: 403 }),
    };
  }
  return { ok: true, user };
}
