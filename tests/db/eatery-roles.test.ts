import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, createDbUpTo, createMigratedDb } from "./harness";

// Owner admin / eatery admin / eatery staff, against real SQL (PGlite). Nothing here is mocked.

const OWNER = "10000000-0000-4000-8000-000000000001";
const STUDENT = "10000000-0000-4000-8000-000000000002";
const EATERY_ADMIN = "10000000-0000-4000-8000-000000000003";
const STAFF = "10000000-0000-4000-8000-000000000004";
const OTHER_ADMIN = "10000000-0000-4000-8000-000000000005";
const OTHER_STAFF = "10000000-0000-4000-8000-000000000006";
const EATERY = "20000000-0000-4000-8000-000000000001";
const OTHER_EATERY = "20000000-0000-4000-8000-000000000002";

let db: PGlite;
let counter = 0;

type Json = Record<string, unknown>;
const rpc = async (sql: string, params: unknown[] = []) => (await db.query<{ res: Json }>(`SELECT ${sql} AS res`, params)).rows[0].res;
const rows = async <T = Json>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Json>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0];

async function newAuthUser(email: string) {
  return (await one<{ id: string }>("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [email])).id;
}

async function fundMeals(meals: number) {
  const c = await rpc("public.create_contribution($1, $2, TRUE, NULL)", [OWNER, meals * 800]);
  counter += 1;
  await db.query("SELECT public.record_credit($1, $2, $3, $4)", [c.contribution_id, `cs_${counter}`, `pi_${counter}`, c.total_charged_cents]);
}

async function hold() {
  counter += 1;
  const hash = (await one<{ h: string }>("SELECT encode(extensions.digest($1, 'sha256'), 'hex') AS h", [`token-${counter}`])).h;
  const res = await rpc("public.create_qr_hold($1, $2, now() + interval '10 minutes', 10, 20, 30, now())", [STUDENT, hash]);
  expect(res.ok, JSON.stringify(res)).toBe(true);
  return hash;
}

const redeem = (hash: string, scanner: string) => rpc("public.redeem_qr($1, $2, 200, now())", [hash, scanner]);

beforeEach(async () => {
  db = await createMigratedDb();
  counter = 0;
}, 60_000);

describe("upgrading an existing database", () => {
  it("turns each existing eatery account into the eatery admin of the eatery it owns", async () => {
    db = await createDbUpTo("0017_staff_tip_pool.sql");
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES ('10000000-0000-4000-8000-000000000003', 'eatery@example.com'),
                                                ('10000000-0000-4000-8000-000000000001', 'admin@example.com');
      INSERT INTO public.users (id, role, display_name, is_active) VALUES
        ('10000000-0000-4000-8000-000000000003', 'eatery', 'Eatery Owner', TRUE),
        ('10000000-0000-4000-8000-000000000001', 'admin', 'Site Admin', TRUE);
      INSERT INTO public.eateries (id, owner_user_id, name, slug, address, island, contact_email, is_active)
      VALUES ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'Test Eatery', 'test-eatery', '1 St', 'Oahu', 'eatery@example.com', TRUE);
    `);
    await applyMigrations(db, (file) => file > "0017_staff_tip_pool.sql");
    expect(await rows("SELECT id, role, eatery_id FROM public.users ORDER BY id")).toEqual([
      { id: OWNER, role: "admin", eatery_id: null },
      { id: EATERY_ADMIN, role: "eatery_admin", eatery_id: EATERY },
    ]);
    expect(await one("SELECT daily_meal_limit, meal_limit_ceiling FROM public.eateries")).toEqual({ daily_meal_limit: 200, meal_limit_ceiling: 200 });
  });

  it("refuses to upgrade if an eatery account owns no eatery, instead of leaving it half-configured", async () => {
    db = await createDbUpTo("0017_staff_tip_pool.sql");
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES ('10000000-0000-4000-8000-000000000009', 'orphan@example.com');
      INSERT INTO public.users (id, role, display_name, is_active) VALUES ('10000000-0000-4000-8000-000000000009', 'eatery', 'Orphan', TRUE);
    `);
    await expect(applyMigrations(db, (file) => file > "0017_staff_tip_pool.sql")).rejects.toThrow(/users_eatery_scope_check/);
  });
});

describe("account scope rules enforced by the database", () => {
  it("eatery accounts must belong to an eatery; owner admins and students never do", async () => {
    const id = await newAuthUser("x@example.com");
    await expect(db.query("INSERT INTO public.users (id, role, display_name) VALUES ($1, 'eatery', 'No Eatery')", [id])).rejects.toThrow(/users_eatery_scope_check/);
    await expect(db.query("INSERT INTO public.users (id, role, display_name) VALUES ($1, 'eatery_admin', 'No Eatery')", [id])).rejects.toThrow(/users_eatery_scope_check/);
    await expect(db.query("INSERT INTO public.users (id, role, display_name, eatery_id) VALUES ($1, 'admin', 'Scoped Admin', $2)", [id, EATERY])).rejects.toThrow(/users_eatery_scope_check/);
    await expect(db.query("INSERT INTO public.users (id, role, display_name, eatery_id) VALUES ($1, 'student', 'Scoped Student', $2)", [id, EATERY])).rejects.toThrow(/users_eatery_scope_check/);
  });

  it("an account can never be moved to another eatery", async () => {
    await expect(db.query("UPDATE public.users SET eatery_id = $1 WHERE id = $2", [OTHER_EATERY, STAFF])).rejects.toThrow(/cannot be moved/);
    await expect(db.query("UPDATE public.users SET eatery_id = $1 WHERE id = $2", [OTHER_EATERY, EATERY_ADMIN])).rejects.toThrow(/cannot be moved/);
  });

  it("an eatery account cannot be turned into an owner admin while it belongs to an eatery", async () => {
    await expect(db.query("UPDATE public.users SET role = 'admin' WHERE id = $1", [STAFF])).rejects.toThrow(/users_eatery_scope_check/);
  });
});

describe("eatery admin: staff accounts", () => {
  it("creates a staff account at the eatery admin's own eatery, always as staff", async () => {
    const id = await newAuthUser("new-cashier@example.com");
    expect(await rpc("public.attach_eatery_staff($1, $2, 'New Cashier')", [EATERY_ADMIN, id])).toMatchObject({ ok: true, eatery_id: EATERY });
    expect(await one("SELECT role, eatery_id, is_active FROM public.users WHERE id = $1", [id])).toEqual({ role: "eatery", eatery_id: EATERY, is_active: true });
  });

  it("only an active eatery admin can create staff: not staff, not the owner admin, not a student, not a deactivated admin", async () => {
    for (const actor of [STAFF, OWNER, STUDENT]) {
      const id = await newAuthUser(`attempt-${actor}@example.com`);
      expect(await rpc("public.attach_eatery_staff($1, $2, 'Someone')", [actor, id]), actor).toMatchObject({ ok: false, error_code: "forbidden" });
    }
    await db.query("UPDATE public.users SET is_active = FALSE WHERE id = $1", [EATERY_ADMIN]);
    const id = await newAuthUser("late@example.com");
    expect(await rpc("public.attach_eatery_staff($1, $2, 'Someone')", [EATERY_ADMIN, id])).toMatchObject({ ok: false, error_code: "forbidden" });
  });

  it("cannot take over an existing account (for example the owner admin's) by attaching it as staff", async () => {
    expect(await rpc("public.attach_eatery_staff($1, $2, 'Hijack')", [EATERY_ADMIN, OWNER])).toMatchObject({ ok: false, error_code: "user_exists" });
    expect(await rpc("public.attach_eatery_staff($1, $2, 'Hijack')", [EATERY_ADMIN, OTHER_STAFF])).toMatchObject({ ok: false, error_code: "user_exists" });
    expect(await one("SELECT role, eatery_id FROM public.users WHERE id = $1", [OWNER])).toEqual({ role: "admin", eatery_id: null });
  });

  it("can deactivate and reactivate their own staff", async () => {
    expect(await rpc("public.set_eatery_staff_active($1, $2, FALSE)", [EATERY_ADMIN, STAFF])).toEqual({ ok: true });
    expect((await one<{ is_active: boolean }>("SELECT is_active FROM public.users WHERE id = $1", [STAFF])).is_active).toBe(false);
    expect(await rpc("public.set_eatery_staff_active($1, $2, TRUE)", [EATERY_ADMIN, STAFF])).toEqual({ ok: true });
  });

  it("cannot touch anyone else: other eateries' staff or admins, the owner admin, students, or themselves", async () => {
    for (const target of [OTHER_STAFF, OTHER_ADMIN, OWNER, STUDENT, EATERY_ADMIN]) {
      expect(await rpc("public.set_eatery_staff_active($1, $2, FALSE)", [EATERY_ADMIN, target]), target).toMatchObject({ ok: false, error_code: "not_found" });
    }
    expect(await rows("SELECT id FROM public.users WHERE is_active = FALSE")).toEqual([]);
  });

  it("a second eatery admin at the same eatery cannot be deactivated by the first", async () => {
    const id = await newAuthUser("co-manager@example.com");
    await db.query("INSERT INTO public.users (id, role, display_name, eatery_id) VALUES ($1, 'eatery_admin', 'Co-manager', $2)", [id, EATERY]);
    expect(await rpc("public.set_eatery_staff_active($1, $2, FALSE)", [EATERY_ADMIN, id])).toMatchObject({ ok: false, error_code: "not_found" });
  });

  it("staff cannot manage staff", async () => {
    const id = await newAuthUser("peer@example.com");
    await rpc("public.attach_eatery_staff($1, $2, 'Peer')", [EATERY_ADMIN, id]);
    expect(await rpc("public.set_eatery_staff_active($1, $2, FALSE)", [STAFF, id])).toMatchObject({ ok: false, error_code: "forbidden" });
  });
});

describe("daily meal limit", () => {
  it("the eatery admin sets anything from 0 up to the owner's ceiling, for their own eatery only", async () => {
    expect(await rpc("public.set_eatery_daily_limit($1, 25)", [EATERY_ADMIN])).toMatchObject({ ok: true, daily_meal_limit: 25 });
    expect(await rpc("public.set_eatery_daily_limit($1, 201)", [EATERY_ADMIN])).toMatchObject({ ok: false, error_code: "out_of_range", ceiling: 200 });
    expect(await rpc("public.set_eatery_daily_limit($1, -1)", [EATERY_ADMIN])).toMatchObject({ ok: false, error_code: "out_of_range" });
    expect(await rpc("public.set_eatery_daily_limit($1, 0)", [EATERY_ADMIN])).toMatchObject({ ok: true, daily_meal_limit: 0 });
    expect(await rows("SELECT slug, daily_meal_limit FROM public.eateries ORDER BY slug")).toEqual([
      { slug: "other-eatery", daily_meal_limit: 200 },
      { slug: "test-eatery", daily_meal_limit: 0 },
    ]);
  });

  it("staff, the owner admin and students cannot set it through the eatery admin path", async () => {
    for (const actor of [STAFF, OWNER, STUDENT]) {
      expect(await rpc("public.set_eatery_daily_limit($1, 5)", [actor]), actor).toMatchObject({ ok: false, error_code: "forbidden" });
    }
  });

  it("lowering the ceiling lowers a limit above it; the database rejects a limit above the ceiling", async () => {
    await rpc("public.set_eatery_daily_limit($1, 150)", [EATERY_ADMIN]);
    expect(await rpc("public.set_eatery_meal_ceiling($1, 40)", [EATERY])).toMatchObject({ ok: true });
    expect(await one("SELECT daily_meal_limit, meal_limit_ceiling FROM public.eateries WHERE id = $1", [EATERY])).toEqual({ daily_meal_limit: 40, meal_limit_ceiling: 40 });
    await expect(db.query("UPDATE public.eateries SET daily_meal_limit = 41 WHERE id = $1", [EATERY])).rejects.toThrow(/eateries_daily_meal_limit_check/);
    expect(await rpc("public.set_eatery_meal_ceiling($1, 10001)", [EATERY])).toMatchObject({ ok: false, error_code: "out_of_range" });
  });

  it("a paused eatery (limit 0) cannot accept a pass, the pass stays usable elsewhere, and it is hidden from the public list", async () => {
    await fundMeals(1);
    const hash = await hold();
    await rpc("public.set_eatery_daily_limit($1, 0)", [EATERY_ADMIN]);
    expect(await redeem(hash, STAFF)).toMatchObject({ ok: false, error_code: "eatery_paused" });
    expect((await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM public.qr_scan_failures")).n).toBe(0);
    expect(await rows("SELECT slug FROM public.public_eateries")).toEqual([{ slug: "other-eatery" }]);
    expect(await redeem(hash, OTHER_STAFF)).toMatchObject({ ok: true });
  });

  it("the daily limit is enforced per eatery", async () => {
    await fundMeals(3);
    await rpc("public.set_eatery_daily_limit($1, 1)", [EATERY_ADMIN]);
    expect(await redeem(await hold(), STAFF)).toMatchObject({ ok: true });
    const blocked = await hold();
    expect(await redeem(blocked, EATERY_ADMIN)).toMatchObject({ ok: false, error_code: "eatery_limit" });
    expect(await redeem(blocked, OTHER_STAFF)).toMatchObject({ ok: true });
  });
});

describe("scanning", () => {
  it("staff and eatery admins scan for their own eatery; the meal is credited to that eatery", async () => {
    await fundMeals(2);
    const byStaff = await redeem(await hold(), STAFF);
    const byOther = await redeem(await hold(), OTHER_STAFF);
    expect(await one("SELECT eatery_id FROM public.redemptions WHERE id = $1", [byStaff.redemption_id])).toEqual({ eatery_id: EATERY });
    expect(await one("SELECT eatery_id FROM public.redemptions WHERE id = $1", [byOther.redemption_id])).toEqual({ eatery_id: OTHER_EATERY });
  });

  it("deactivated staff, owner admins and students cannot scan", async () => {
    await fundMeals(1);
    const hash = await hold();
    await rpc("public.set_eatery_staff_active($1, $2, FALSE)", [EATERY_ADMIN, STAFF]);
    for (const scanner of [STAFF, OWNER, STUDENT]) {
      expect(await redeem(hash, scanner), scanner).toMatchObject({ ok: false, error_code: "unavailable" });
    }
  });
});

describe("eatery overview", () => {
  it("reports each eatery separately, and one eatery on its own", async () => {
    await fundMeals(3);
    await redeem(await hold(), STAFF);
    await redeem(await hold(), EATERY_ADMIN);
    await redeem(await hold(), OTHER_STAFF);
    await db.query("UPDATE public.eateries SET stripe_connect_account_id = 'acct_1'");
    const settled = await rpc("public.create_settlement($1, now())", [EATERY]);
    await db.query("SELECT public.mark_settlement_result($1, 'paid', 'tr_1', NULL)", [settled.settlement_id]);

    const all = await rows<Json>("SELECT * FROM public.eatery_overview(NULL, now()) ORDER BY name");
    expect(all.map((row) => [row.name, row.meals_today, row.meals_total, Number(row.meal_value_total_cents), Number(row.paid_meal_cents), Number(row.unsettled_meal_cents)])).toEqual([
      ["Other Eatery", 1, 1, 800, 0, 800],
      ["Test Eatery", 2, 2, 1600, 1600, 0],
    ]);
    const mine = await rows<Json>("SELECT * FROM public.eatery_overview($1, now())", [EATERY]);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: "Test Eatery", meals_30d: 2 });
  });
});

describe("privileges", () => {
  it("clients cannot call any of the eatery admin functions", async () => {
    const fns = [
      "public.attach_eatery_staff(uuid,uuid,text)",
      "public.set_eatery_staff_active(uuid,uuid,boolean)",
      "public.set_eatery_daily_limit(uuid,integer)",
      "public.set_eatery_meal_ceiling(uuid,integer)",
      "public.eatery_overview(uuid,timestamptz)",
      "public.eatery_admin_scope(uuid)",
    ];
    for (const role of ["anon", "authenticated"]) {
      for (const fn of fns) {
        expect((await one<{ ok: boolean }>("SELECT has_function_privilege($1, $2, 'execute') AS ok", [role, fn])).ok, `${role} ${fn}`).toBe(false);
      }
    }
  });
});
