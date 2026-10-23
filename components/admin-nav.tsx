"use client";

import { Banknote, HandCoins, Landmark, LayoutDashboard, School, ScrollText, Store, Users } from "lucide-react";
import { SectionNav } from "@/components/section-nav";

const items = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/finance", label: "Finance", icon: Banknote },
  { href: "/admin/contributions", label: "Contributions", icon: HandCoins },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/eateries", label: "Eateries", icon: Store },
  { href: "/admin/organizations", label: "Organizations", icon: Landmark },
  { href: "/admin/registrations", label: "School registrations", icon: School },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
];

export function AdminNav() {
  return <SectionNav items={items} label="Admin sections" />;
}
