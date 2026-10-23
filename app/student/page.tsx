import Link from "next/link";
import type { Metadata } from "next";
import { CalendarDays, ChevronRight } from "lucide-react";
import { StudentMealPass } from "@/components/student-meal-pass";
import { PageHeader } from "@/components/page-header";
import { requireRole } from "@/lib/auth/guards";

export const metadata: Metadata = {
  title: "Student meals",
  description: "View or create a single-use Kōkua Counter meal pass.",
};

export default async function StudentPage() {
  const user = await requireRole("student");

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        eyebrow={`Welcome, ${user.displayName}`}
        title="Ready for a meal?"
        description="Use your single-use meal pass at any participating eatery."
      />
      <StudentMealPass />
      <Link
        href="/student/history"
        className="group flex items-center justify-between gap-4 rounded-2xl border bg-card p-4 shadow-soft transition-all hover:-translate-y-px hover:shadow-lift"
      >
        <span className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-plum/10 text-plum" aria-hidden="true"><CalendarDays className="size-5" /></span>
          <span>
            <span className="block font-semibold">View history</span>
            <span className="block text-sm text-muted-foreground">Every pass you have requested and used</span>
          </span>
        </span>
        <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </div>
  );
}
