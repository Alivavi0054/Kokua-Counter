export const USER_ROLES = ["student", "eatery", "eatery_admin", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Accounts that belong to one eatery: its eatery admins and its staff. Both can scan passes. */
export const EATERY_ROLES = ["eatery", "eatery_admin"] as const satisfies readonly UserRole[];

export function isEateryRole(role: string | null | undefined): role is (typeof EATERY_ROLES)[number] {
  return role === "eatery" || role === "eatery_admin";
}

export type RoleArea = "student" | "eatery" | "admin";

/** The section of the site a role lives in. Eatery admins and eatery staff share /eatery. */
export function roleArea(role: string | null | undefined): RoleArea | null {
  if (role === "admin") return "admin";
  if (isEateryRole(role)) return "eatery";
  if (role === "student") return "student";
  return null;
}

export function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}

export function isHawaiiEduEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at < 0) return false;
  return normalized.slice(at + 1) === "hawaii.edu";
}

export function normalizeHawaiiEduEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!isHawaiiEduEmail(normalized)) return normalized;
  const at = normalized.lastIndexOf("@");
  const mailbox = normalized.slice(0, at).split("+", 1)[0] ?? "";
  return `${mailbox}@hawaii.edu`;
}

/** Landing page for each role; unknown or missing roles go to the public home page. */
export function roleHome(role: string | null | undefined): string {
  switch (role) {
    case "student":
      return "/student";
    case "eatery":
    case "eatery_admin":
      return "/eatery";
    case "admin":
      return "/admin";
    default:
      return "/";
  }
}

export const ROLE_LABELS: Record<UserRole, string> = {
  student: "Student",
  eatery: "Eatery staff",
  eatery_admin: "Eatery admin",
  admin: "Owner admin",
};
