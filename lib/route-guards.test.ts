import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const API_DIR = path.join(process.cwd(), "app", "api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return entry === "route.ts" ? [full] : [];
  });
}

// Routes that are intentionally reachable without a session, with what protects them instead.
const PUBLIC_ROUTES: Record<string, string> = {
  "auth/login": "credentials + origin check + rate limit",
  "auth/dev-login": "disabled outside local development",
  "donate/checkout": "origin check + rate limit",
  "donate/webhook": "Stripe signature",
  "cron/expire-qrs": "CRON_SECRET bearer token",
  "cron/finance-health": "CRON_SECRET bearer token",
  "health": "no sensitive data",
  "schools/register": "rate limit + validation",
};

// The exact guard each route must call. Eatery routes (staff logins, settings, payouts) are for the
// eatery admin only; scanning is for eatery admins and eatery staff (EATERY_ROLES).
const GUARDS = ['requireApiRole("admin")', 'requireApiRole("eatery_admin")', 'requireApiRole("eatery")', "requireApiRole(EATERY_ROLES)", 'requireApiRole("student")'];

function expectedGuard(route: string): string | null {
  if (route.startsWith("admin/")) return 'requireApiRole("admin")';
  if (route.startsWith("eatery/")) return 'requireApiRole("eatery_admin")';
  if (route === "qr/redeem") return "requireApiRole(EATERY_ROLES)";
  if (route.startsWith("qr/")) return 'requireApiRole("student")';
  return null;
}

describe("API route permissions", () => {
  const routes = routeFiles(API_DIR).map((file) => ({
    name: path.relative(API_DIR, path.dirname(file)).split(path.sep).join("/"),
    source: readFileSync(file, "utf8"),
  }));

  it("finds the API routes", () => {
    expect(routes.length).toBeGreaterThan(15);
  });

  it("every route is either public-by-design or guarded with the right role", () => {
    for (const { name, source } of routes) {
      const guard = expectedGuard(name);
      if (guard) {
        expect(source, `${name} must call ${guard}`).toContain(guard);
        // A route for one role must not be satisfied by a different role's guard.
        for (const other of GUARDS.filter((g) => g !== guard)) {
          expect(source, `${name} must not use ${other}`).not.toContain(other);
        }
      } else {
        expect(Object.keys(PUBLIC_ROUTES), `${name} has no role guard and is not in the public allowlist`).toContain(name);
      }
    }
  });

  it("the public allowlist has no stale entries", () => {
    const names = routes.map((route) => route.name);
    for (const publicRoute of Object.keys(PUBLIC_ROUTES)) {
      expect(names).toContain(publicRoute);
    }
  });
});

describe("page permissions", () => {
  it("each role area is wrapped in a layout that requires that role", () => {
    const required = { admin: 'requireRole("admin")', student: 'requireRole("student")', eatery: "requireRole(EATERY_ROLES)" };
    for (const [area, guard] of Object.entries(required)) {
      const layout = readFileSync(path.join(process.cwd(), "app", area, "layout.tsx"), "utf8");
      expect(layout).toContain(guard);
    }
    // Staff logins management is eatery-admin only, on top of the eatery layout.
    expect(readFileSync(path.join(process.cwd(), "app", "eatery", "staff", "page.tsx"), "utf8")).toContain('requireRole("eatery_admin")');
  });
});
