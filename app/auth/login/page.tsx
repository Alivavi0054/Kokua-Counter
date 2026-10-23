import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { GraduationCap, Store } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LoginForm } from "@/components/login-form";
import { loadUser } from "@/lib/auth/guards";
import { roleHome } from "@/lib/auth/roles";
import { isAllowedRedirect } from "@/lib/security";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Sign in",
  description: "Student, eatery, and administrator sign-in for Kōkua Counter.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  // Already signed in: skip the form and go to the right place.
  const user = await loadUser();
  if (user) {
    const { next } = await searchParams;
    redirect((next ? isAllowedRedirect(next) : null) ?? roleHome(user.role));
  }

  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden rounded-[2rem] border bg-card shadow-lift md:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden min-h-[36rem] flex-col justify-end overflow-hidden bg-ocean-gradient p-8 text-white md:flex">
        <Image src="/images/student.jpg" alt="" fill sizes="40vw" className="object-cover opacity-60" priority />
        <span className="absolute inset-0 bg-linear-to-t from-ocean via-ocean/70 to-transparent" aria-hidden="true" />
        <div className="relative space-y-4">
          <BrandMark className="size-12" />
          <h1 className="font-display text-3xl font-extrabold leading-tight">Welcome back to the counter.</h1>
          <p className="text-sm leading-relaxed text-white/85">
            Students create a single-use meal pass, eateries scan passes and see today’s meals, and administrators manage the program.
          </p>
          <ul className="space-y-2.5 text-sm text-white/90">
            <li className="flex gap-2.5"><GraduationCap className="size-5 shrink-0 text-sun" aria-hidden="true" />Students sign in with the school email of a participating school.</li>
            <li className="flex gap-2.5"><Store className="size-5 shrink-0 text-sun" aria-hidden="true" />Eatery and admin accounts are created by the program team.</li>
          </ul>
        </div>
      </div>
      <div className="flex flex-col justify-center gap-6 p-6 sm:p-10">
        <div className="space-y-2 md:hidden">
          <BrandMark className="size-11" />
          <h1 className="font-display text-3xl font-extrabold">Sign in</h1>
        </div>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <LoginForm />
        </Suspense>
        <p className="rounded-xl bg-muted/70 px-4 py-3 text-center text-sm text-muted-foreground">
          Representing a school?{" "}
          <Link href="/school/register" className="font-semibold text-primary underline underline-offset-4">
            Register it here
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
