import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isDevLoginEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Developer sign in",
  description: "Local-only developer sign-in for Kōkua Counter.",
};

export default function DevLoginPage() {
  if (!isDevLoginEnabled()) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <h1 className="font-display text-3xl font-extrabold">Developer login</h1>
      <form action="/api/auth/dev-login" method="post" className="space-y-4 rounded-2xl border bg-card p-6 shadow-soft">
        <label className="block text-sm font-medium">
          Email
          <input name="email" type="email" defaultValue="student@hawaii.edu" className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3.5" required />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input name="password" type="password" className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3.5" required />
        </label>
        <button type="submit" className="h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">
          Sign in
        </button>
      </form>
    </div>
  );
}
