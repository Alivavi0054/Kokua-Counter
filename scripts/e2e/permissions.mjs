// Permission checks against a running Kōkua Counter server whose Supabase URL points at
// ./mock-supabase.mjs. Started by scripts/e2e/run-permissions.mjs; no real Supabase or Stripe.
import { accounts, EATERY_IDS, startMock } from "./mock-supabase.mjs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3999";
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT ?? 54399);
const mock = await startMock(MOCK_PORT);
let ipn = 0;
let failures = 0;
const results = [];

function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
}

async function req(path, { method = "GET", cookie = "", json, headers = {} } = {}) {
  ipn += 1;
  const res = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: {
      "x-real-ip": `203.0.113.${ipn}`,
      ...(cookie ? { cookie } : {}),
      ...(method !== "GET" ? { origin: BASE } : {}),
      ...(json ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: json ? JSON.stringify(json) : undefined,
  });
  const text = await res.text();
  const setCookies = res.headers.getSetCookie?.() ?? [];
  return { status: res.status, location: res.headers.get("location"), text, setCookies, headers: res.headers };
}

function jarFrom(setCookies) {
  const jar = new Map();
  for (const line of setCookies) {
    const [pair] = line.split(";");
    const idx = pair.indexOf("=");
    const name = pair.slice(0, idx);
    const value = pair.slice(idx + 1);
    if (/max-age=0|expires=thu, 01 jan 1970/i.test(line) || value === "") jar.delete(name);
    else jar.set(name, value);
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function login(email, password = "pw", next) {
  const r = await req("/api/auth/login", { method: "POST", json: { email, password, ...(next ? { next } : {}) } });
  let body = {};
  try { body = JSON.parse(r.text); } catch {}
  return { ...r, body, cookie: jarFrom(r.setCookies) };
}

const path = (loc) => (loc ? new URL(loc, BASE).pathname + new URL(loc, BASE).search : null);

// ---- 0. public pages whose names start like a private area must stay public
{
  const r = await req("/eatery-terms");
  check("anon GET /eatery-terms is public (not caught by the /eatery guard)", r.status === 200, `${r.status} ${r.location ?? ""}`);
}

// ---- 1. anonymous access
for (const p of ["/student", "/student/history", "/eatery", "/eatery/scan", "/eatery/agreement", "/admin", "/admin/users"]) {
  const r = await req(p);
  check(`anon GET ${p} redirects to login`, r.status === 307 && path(r.location).startsWith("/auth/login"), `${r.status} ${r.location}`);
}
for (const [p, method] of [["/api/admin/users", "POST"], ["/api/qr/generate", "POST"], ["/api/qr/redeem", "POST"], ["/api/eatery/connect/onboard", "POST"], ["/api/admin/organizations/export", "GET"]]) {
  const r = await req(p, { method, json: method === "POST" ? {} : undefined });
  check(`anon ${method} ${p} is 401`, r.status === 401, String(r.status));
}
check("cross-origin POST is rejected by the proxy", (await req("/api/auth/login", { method: "POST", json: { email: "a@b.co", password: "x" }, headers: { origin: "https://evil.example.com" } })).status === 403);

// ---- 2. login outcomes
const sessions = {};
for (const [email, expectedStatus, expectedRedirect] of [
  ["admin@example.com", 200, "/admin"],
  ["eatery@example.com", 200, "/eatery"],
  ["staff@example.com", 200, "/eatery"],
  ["student@hawaii.edu", 200, "/student"],
  ["outsider@gmail.com", 403, null],
  ["inactive@example.com", 403, null],
  ["unconfirmed@hawaii.edu", 403, null],
  ["noprofile@example.com", 403, null],
]) {
  const r = await login(email);
  check(`login ${email} -> ${expectedStatus}${expectedRedirect ? " " + expectedRedirect : ""}`, r.status === expectedStatus && (!expectedRedirect || r.body.redirect === expectedRedirect), `${r.status} ${r.text}`);
  if (r.status === 200) sessions[email] = r.cookie;
}
check("wrong password -> generic 400", (await login("admin@example.com", "nope")).status === 400);
check("open-redirect next is ignored", (await login("student@hawaii.edu", "pw", "/\\evil.com")).body.redirect === "/student");
check("safe next is honored", (await login("student@hawaii.edu", "pw", "/student/history")).body.redirect === "/student/history");

// ---- 3. role x area matrix (pages)
const roles = {
  admin: sessions["admin@example.com"],
  eatery_admin: sessions["eatery@example.com"],
  eatery: sessions["staff@example.com"],
  student: sessions["student@hawaii.edu"],
};
const home = { admin: "/admin", eatery_admin: "/eatery", eatery: "/eatery", student: "/student" };
const pages = [
  ...["/admin", "/admin/finance", "/admin/contributions", "/admin/users", "/admin/eateries", "/admin/organizations", "/admin/registrations", "/admin/audit"].map((p) => [p, ["admin"]]),
  ["/eatery", ["eatery_admin", "eatery"]],
  ["/eatery/scan", ["eatery_admin", "eatery"]],
  // Staff logins page: eatery admins only. Staff are sent back to their counter.
  ["/eatery/staff", ["eatery_admin"]],
  // Agreement: accepted by the eatery admin, never by a scanner staff account.
  ["/eatery/agreement", ["eatery_admin"]],
  ...["/student", "/student/history", "/student/meal"].map((p) => [p, ["student"]]),
];
for (const [role, cookie] of Object.entries(roles)) {
  for (const [p, allowed] of pages) {
    const r = await req(p, { cookie });
    if (allowed.includes(role)) check(`${role} can open ${p}`, r.status === 200, `${r.status} ${r.location ?? ""}`);
    else check(`${role} is bounced from ${p} to ${home[role]}`, r.status === 307 && path(r.location) === home[role], `${r.status} ${r.location}`);
  }
  const lp = await req("/auth/login", { cookie });
  check(`${role} visiting /auth/login is sent to ${home[role]}`, lp.status === 307 && path(lp.location) === home[role], `${lp.status} ${lp.location}`);
}

// ---- 4. role x API matrix
const apiCases = [
  ["POST", "/api/admin/users", "admin"],
  ["POST", "/api/admin/eateries", "admin"],
  ["POST", "/api/admin/organizations", "admin"],
  ["GET", "/api/admin/organizations/export", "admin"],
  ["GET", "/api/admin/registrations/export", "admin"],
  ["GET", "/api/admin/fee-settings", "admin"],
  ["GET", "/api/admin/finance/export?month=2026-10&view=summary", "admin"],
  ["POST", "/api/admin/fee-settings", "admin"],
  ["GET", "/api/admin/staff-tip-settings", "admin"],
  ["POST", "/api/admin/staff-tip-settings", "admin"],
  ["POST", "/api/admin/contributions/22222222-2222-4222-8222-222222222222/refund", "admin"],
  ["POST", "/api/admin/refunds/22222222-2222-4222-8222-222222222222/reconcile", "admin", { denyOnly: true }],
  // Deny-only: letting an admin through would call the real Stripe API.
  ["POST", "/api/admin/finance/reconcile", "admin", { denyOnly: true }],
  ["POST", "/api/qr/generate", "student"],
  ["GET", "/api/qr/status?id=00000000-0000-4000-8000-000000000000", "student"],
  ["POST", "/api/qr/redeem", ["eatery_admin", "eatery"]],
  // Deny-only: letting an eatery admin through would make the app call the real Stripe API.
  ["POST", "/api/eatery/connect/onboard", "eatery_admin", { denyOnly: true }],
  ["POST", "/api/eatery/staff", "eatery_admin"],
  ["PATCH", `/api/eatery/staff/${accounts["staff@example.com"].id}`, "eatery_admin"],
  ["PATCH", "/api/eatery/settings", "eatery_admin"],
  ["POST", "/api/eatery/agreement", "eatery_admin"],
  ["PATCH", `/api/admin/eateries/${EATERY_IDS.kais}`, "admin"],
];
for (const [method, p, owner, options] of apiCases) {
  const owners = Array.isArray(owner) ? owner : [owner];
  for (const [role, cookie] of Object.entries(roles)) {
    if (owners.includes(role) && options?.denyOnly) continue;
    const r = await req(p, { method, cookie, json: method === "GET" ? undefined : {} });
    if (owners.includes(role)) check(`${role} ${method} ${p} is allowed through the guard`, r.status !== 401 && r.status !== 403, String(r.status));
    else check(`${role} ${method} ${p} is 403`, r.status === 403, String(r.status));
  }
}

// ---- 4c. eatery admin scope (hard constraints)
// An eatery admin can only create or change STAFF accounts at their OWN eatery. They can never grant
// admin rights, create another eatery admin, or move an account to a different eatery.
const ea = roles.eatery_admin;
const staffBody = { email: "new-cashier@example.com", password: "a-long-password", displayName: "New Cashier" };
const ownStaff = accounts["staff@example.com"].id;
const otherStaff = accounts["other-staff@example.com"].id;
const scope = async (label, method, p, json, expected, cookie = ea) => {
  const r = await req(p, { method, cookie, json });
  check(`scope: ${label} -> ${expected}`, r.status === expected, `${r.status} ${r.text.slice(0, 120)}`);
};
await scope("eatery admin creates a staff login at their eatery", "POST", "/api/eatery/staff", staffBody, 200);
await scope("eatery admin cannot create an owner admin (role field)", "POST", "/api/eatery/staff", { ...staffBody, role: "admin" }, 400);
await scope("eatery admin cannot create another eatery admin", "POST", "/api/eatery/staff", { ...staffBody, role: "eatery_admin" }, 400);
await scope("eatery admin cannot create staff at another eatery (eatery_id)", "POST", "/api/eatery/staff", { ...staffBody, eatery_id: EATERY_IDS.aloha }, 400);
await scope("eatery admin cannot create staff at another eatery (eateryId)", "POST", "/api/eatery/staff", { ...staffBody, eateryId: EATERY_IDS.aloha }, 400);
await scope("eatery admin cannot use the owner's user route to create an admin", "POST", "/api/admin/users", { email: "x@example.com", password: "a-long-password", role: "admin", displayName: "Sneaky" }, 403);
await scope("eatery admin cannot use the owner's user route to create an eatery admin", "POST", "/api/admin/users", { email: "x@example.com", password: "a-long-password", role: "eatery_admin", displayName: "Sneaky", eateryId: EATERY_IDS.kais }, 403);
await scope("eatery admin can disable their own staff", "PATCH", `/api/eatery/staff/${ownStaff}`, { is_active: false }, 200);
await scope("eatery admin cannot disable another eatery's staff", "PATCH", `/api/eatery/staff/${otherStaff}`, { is_active: false }, 404);
await scope("eatery admin cannot disable the owner admin", "PATCH", `/api/eatery/staff/${accounts["admin@example.com"].id}`, { is_active: false }, 404);
await scope("eatery admin cannot disable a student", "PATCH", `/api/eatery/staff/${accounts["student@hawaii.edu"].id}`, { is_active: false }, 404);
await scope("eatery admin cannot disable themselves through the staff route", "PATCH", `/api/eatery/staff/${accounts["eatery@example.com"].id}`, { is_active: false }, 404);
await scope("eatery admin cannot move staff to another eatery", "PATCH", `/api/eatery/staff/${ownStaff}`, { is_active: true, eatery_id: EATERY_IDS.aloha }, 400);
await scope("eatery admin cannot promote staff to eatery admin", "PATCH", `/api/eatery/staff/${ownStaff}`, { role: "eatery_admin" }, 400);
await scope("eatery admin cannot promote staff to owner admin", "PATCH", `/api/eatery/staff/${ownStaff}`, { is_active: true, role: "admin" }, 400);
await scope("eatery admin cannot use the owner's route to change any account", "PATCH", `/api/admin/users/${otherStaff}`, { is_active: false }, 403);
await scope("eatery admin cannot change another eatery's ceiling", "PATCH", `/api/admin/eateries/${EATERY_IDS.aloha}`, { meal_limit_ceiling: 500 }, 403);
await scope("eatery admin sets their daily limit within the ceiling", "PATCH", "/api/eatery/settings", { daily_meal_limit: 25 }, 200);
await scope("eatery admin can pause (limit 0)", "PATCH", "/api/eatery/settings", { daily_meal_limit: 0 }, 200);
await scope("eatery admin cannot exceed the ceiling", "PATCH", "/api/eatery/settings", { daily_meal_limit: 500 }, 400);
await scope("eatery admin cannot set another eatery's limit", "PATCH", "/api/eatery/settings", { daily_meal_limit: 10, eatery_id: EATERY_IDS.aloha }, 400);
await scope("staff cannot create staff logins", "POST", "/api/eatery/staff", staffBody, 403, roles.eatery);
await scope("staff cannot change staff logins", "PATCH", `/api/eatery/staff/${ownStaff}`, { is_active: false }, 403, roles.eatery);
await scope("staff cannot change the daily limit", "PATCH", "/api/eatery/settings", { daily_meal_limit: 5 }, 403, roles.eatery);
await scope("staff cannot open payout setup", "POST", "/api/eatery/connect/onboard", {}, 403, roles.eatery);
await scope("staff cannot accept the eatery agreement", "POST", "/api/eatery/agreement", { version: 1 }, 403, roles.eatery);
await scope("owner admin cannot accept it for an eatery", "POST", "/api/eatery/agreement", { version: 1 }, 403, roles.admin);
await scope("student cannot accept it", "POST", "/api/eatery/agreement", { version: 1 }, 403, roles.student);
await scope("eatery admin cannot accept for another eatery (eatery_id in body)", "POST", "/api/eatery/agreement", { version: 1, eatery_id: EATERY_IDS.aloha }, 400);
await scope("eatery admin cannot accept a version that is not current", "POST", "/api/eatery/agreement", { version: 2 }, 409);
await scope("payout setup is refused until the agreement is accepted", "POST", "/api/eatery/connect/onboard", {}, 403);
await scope("eatery admin accepts the agreement for their own eatery", "POST", "/api/eatery/agreement", { version: 1 }, 200);
await scope("owner admin can disable any eatery's staff", "PATCH", `/api/admin/users/${otherStaff}`, { is_active: false }, 200, roles.admin);
await scope("owner admin sets an eatery's ceiling", "PATCH", `/api/admin/eateries/${EATERY_IDS.aloha}`, { meal_limit_ceiling: 50 }, 200, roles.admin);
await scope("owner admin must name an eatery for an eatery account", "POST", "/api/admin/users", { email: "x@example.com", password: "a-long-password", role: "eatery", displayName: "No Eatery" }, 400, roles.admin);
await scope("owner admin cannot give an owner admin an eatery", "POST", "/api/admin/users", { email: "x@example.com", password: "a-long-password", role: "admin", displayName: "Scoped", eateryId: EATERY_IDS.kais }, 400, roles.admin);

// ---- 4b. cron endpoints
for (const p of ["/api/cron/expire-qrs", "/api/cron/finance-health"]) {
  check(`cron ${p} rejects a missing token`, (await req(p)).status === 401);
  check(`cron ${p} rejects a wrong token`, (await req(p, { headers: { authorization: "Bearer nope" } })).status === 401);
  check(`cron ${p} rejects a signed-in admin without the cron secret`, (await req(p, { cookie: roles.admin })).status === 401);
  const ok = await req(p, { headers: { authorization: "Bearer e2e-cron-secret" } });
  check(`cron ${p} runs with the correct token`, ok.status === 200, String(ok.status));
}

// ---- 5. sign out and deactivation
const out = await req("/auth/signout", { method: "POST", cookie: roles.admin });
check("sign out redirects home", out.status === 302 || out.status === 307 || out.status === 303, String(out.status));

console.log(`\n${results.length - failures}/${results.length} checks passed`);
mock.close();
process.exit(failures ? 1 : 0);
