"use client";

import { FileText, LayoutDashboard, ScanLine, Users } from "lucide-react";
import { SectionNav } from "@/components/section-nav";

const items = [
  { href: "/eatery", label: "Overview", icon: LayoutDashboard },
  { href: "/eatery/scan", label: "Scan", icon: ScanLine },
  { href: "/eatery/staff", label: "Staff logins", icon: Users },
  { href: "/eatery/agreement", label: "Agreement", icon: FileText },
];

/** Section links for eatery admins. Staff accounts only ever see the counter and the scanner. */
export function EateryNav() {
  return <SectionNav items={items} label="Eatery sections" />;
}
