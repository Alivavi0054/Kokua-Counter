import type { ReactNode } from "react";
import { EateryNav } from "@/components/eatery-nav";
import { requireRole } from "@/lib/auth/guards";
import { EATERY_ROLES } from "@/lib/auth/roles";

export default async function EateryLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(EATERY_ROLES);
  if (user.role !== "eatery_admin") return children;
  return (
    <div className="space-y-8">
      <EateryNav />
      {children}
    </div>
  );
}
