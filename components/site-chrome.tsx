import Link from "next/link";
import { Heart, LogOut, Menu, X } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { BrandMark } from "@/components/brand-mark";
import { SiteNavLinks, type NavItem } from "@/components/site-nav";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS, isUserRole, roleHome } from "@/lib/auth/roles";

function initials(name: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0]?.slice(0, 2) ?? "?").toUpperCase();
}

function SignOutButton({ full = false }: { full?: boolean }) {
  return (
    <form action="/auth/signout" method="post">
      <Button variant="outline" size="sm" type="submit" className={full ? "w-full" : undefined}>
        <LogOut aria-hidden="true" />
        Sign out
      </Button>
    </form>
  );
}

export async function SiteHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: string | null = null;
  let displayName: string | null = null;
  if (user) {
    const { data } = await supabase
      .from("users")
      .select("role, display_name, is_active")
      .eq("id", user.id)
      .maybeSingle();
    if (data?.is_active) {
      role = data.role;
      displayName = data.display_name;
    }
  }

  const home = roleHome(role);
  const roleLabel = role && isUserRole(role) ? ROLE_LABELS[role] : null;
  const dashboardLabel = role === "admin" ? "Admin" : role === "eatery_admin" ? "My eatery" : role === "eatery" ? "Eatery counter" : "My meals";

  const links: NavItem[] = [
    { href: "/about", label: "About" },
    { href: "/donate", label: "Donate" },
    { href: "/school/register", label: "For schools" },
    ...(role ? [{ href: home, label: dashboardLabel }] : []),
  ];

  const identity = role ? (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-primary to-ocean text-xs font-bold text-white" aria-hidden="true">
        {initials(displayName)}
      </span>
      <div className="min-w-0 leading-tight">
        <p className="max-w-40 truncate text-sm font-semibold text-foreground">{displayName}</p>
        {roleLabel ? <p className="text-xs font-medium text-muted-foreground">{roleLabel}</p> : null}
      </div>
    </div>
  ) : null;

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-card/85 backdrop-blur-md supports-[backdrop-filter]:bg-card/75">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href={home} className="flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-foreground">
          <BrandMark />
          <span>Kōkua Counter</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
          <SiteNavLinks items={links} layout="bar" />
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-3 md:flex">
            {role ? (
              <>
                <div className="hidden lg:block">{identity}</div>
                <SignOutButton />
              </>
            ) : user ? (
              <SignOutButton />
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/auth/login">Sign in</Link>
                </Button>
                <Button asChild variant="accent" size="sm">
                  <Link href="/donate"><Heart aria-hidden="true" />Give a meal</Link>
                </Button>
              </>
            )}
          </div>

          <details className="group relative md:hidden">
            <summary
              className="flex size-10 cursor-pointer list-none items-center justify-center rounded-xl border bg-card text-foreground shadow-sm [&::-webkit-details-marker]:hidden"
              aria-label="Open menu"
            >
              <Menu className="size-5 group-open:hidden" aria-hidden="true" />
              <X className="hidden size-5 group-open:block" aria-hidden="true" />
            </summary>
            <div className="absolute right-0 top-12 w-72 rounded-2xl border bg-card p-3 shadow-lift">
              <nav className="flex flex-col gap-0.5" aria-label="Mobile navigation">
                <SiteNavLinks items={links} layout="menu" />
              </nav>
              <div className="mt-3 space-y-3 border-t pt-3">
                {identity}
                {role || user ? (
                  <SignOutButton full />
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Button asChild variant="outline" size="sm"><Link href="/auth/login">Sign in</Link></Button>
                    <Button asChild variant="accent" size="sm"><Link href="/donate">Give a meal</Link></Button>
                  </div>
                )}
              </div>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}

const footerLink = "text-white/75 transition-colors hover:text-white";

export function SiteFooter() {
  return (
    <footer className="mt-16">
      <svg viewBox="0 0 1440 48" preserveAspectRatio="none" className="block h-8 w-full text-ocean sm:h-12" aria-hidden="true">
        <path fill="currentColor" d="M0 48h1440V18c-120 16-240 24-360 18S840 8 720 8 480 30 360 34 120 28 0 16Z" />
      </svg>
      <div className="bg-ocean-gradient text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr]">
          <div className="space-y-4">
            <Link href="/" className="flex items-center gap-2.5 font-display text-lg font-extrabold">
              <BrandMark />
              Kōkua Counter
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-white/75">
              A shared pool of meal credits that helps students across Hawaiʻi, from high schools to colleges and universities, eat at participating local eateries.
            </p>
            <Button asChild variant="accent" size="sm">
              <Link href="/donate"><Heart aria-hidden="true" />Fund a meal</Link>
            </Button>
          </div>
          <nav aria-label="Explore" className="space-y-3 text-sm">
            <p className="font-semibold text-sun">Explore</p>
            <ul className="space-y-2">
              <li><Link href="/about" className={footerLink}>About the program</Link></li>
              <li><Link href="/donate" className={footerLink}>Donate a meal</Link></li>
              <li><Link href="/school/register" className={footerLink}>Register a school</Link></li>
              <li><Link href="/auth/login" className={footerLink}>Sign in</Link></li>
            </ul>
          </nav>
          <nav aria-label="Legal" className="space-y-3 text-sm">
            <p className="font-semibold text-sun">Legal</p>
            <ul className="space-y-2">
              <li><Link href="/privacy" className={footerLink}>Privacy</Link></li>
              <li><Link href="/terms" className={footerLink}>Terms</Link></li>
              <li><Link href="/eatery-terms" className={footerLink}>Eatery terms</Link></li>
            </ul>
          </nav>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-white/70 sm:px-6">
            <p>© {new Date().getFullYear()} Kōkua Counter. Meal credits are shared across participating eateries in Hawaiʻi.</p>
            <p className="flex items-center gap-1.5">
              Made with
              <svg viewBox="0 0 20 20" className="size-3.5 fill-[hsl(6_90%_70%)]" aria-label="love" role="img">
                <path d="M10 17.5s-6.5-4.1-6.5-8.6A3.6 3.6 0 0 1 10 6.6a3.6 3.6 0 0 1 6.5 2.3c0 4.5-6.5 8.6-6.5 8.6Z" />
              </svg>
              and aloha by <span className="font-semibold text-white">Ali Abdulla</span>
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
