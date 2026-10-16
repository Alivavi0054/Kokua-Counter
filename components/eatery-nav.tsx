"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const items = [
  { href: "/eatery", label: "Overview" },
  { href: "/eatery/scan", label: "Scan" },
  { href: "/eatery/staff", label: "Staff logins" },
  { href: "/eatery/agreement", label: "Agreement" },
];

/** Section links for eatery admins. Staff accounts only ever see the counter and the scanner. */
export function EateryNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Eatery sections" className="-mx-1 flex gap-1 overflow-x-auto border-b pb-3">
      {items.map((item) => {
        const active = item.href === "/eatery" ? pathname === "/eatery" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-foreground/75 hover:bg-secondary hover:text-primary",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
