import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { EATERY_AGREEMENT_VERSION } from "@/lib/eatery-agreement";
import { createMigratedDb } from "./harness";

// The eatery agreement, against real SQL. Nothing here is mocked.

const OWNER = "10000000-0000-4000-8000-000000000001";
const STUDENT = "10000000-0000-4000-8000-000000000002";
const EATERY_ADMIN = "10000000-0000-4000-8000-000000000003";
const STAFF = "10000000-0000-4000-8000-000000000004";
const OTHER_ADMIN = "10000000-0000-4000-8000-000000000005";
const EATERY = "20000000-0000-4000-8000-000000000001";
const OTHER_EATERY = "20000000-0000-4000-8000-000000000002";

let db: PGlite;
let counter = 0;
type Json = Record<string, unknown>;
const rpc = async (sql: string, params: unknown[] = []) => (await db.query<{ res: Json }>(`SELECT ${sql} AS res`, params)).rows[0].res;
const rows = async <T = Json>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const accepted = async (eatery: string) => (await db.query<{ ok: boolean }>("SELECT public.eatery_agreement_accepted($1) AS ok", [eatery])).rows[0].ok;

async function drawTipForEatery() {
  const c = await rpc("public.create_contribution($1, 800, TRUE, NULL, 200)", [OWNER]);
  counter += 1;
  await db.query("SELECT public.record_credit($1, $2, $3, $4)", [c.contribution_id, `cs_${counter}`, `pi_${counter}`, c.total_charged_cents]);
  const hash = (await rows<{ h: string }>("SELECT encode(extensions.digest($1, 'sha256'), 'hex') AS h", [`t-${counter}`]))[0].h;
  expect((await rpc("public.create_qr_hold($1, $2, now() + interval '10 minutes', 10, 20, 30, now())", [STUDENT, hash])).ok).toBe(true);
  expect((await rpc("public.redeem_qr($1, $2, 200, now())", [hash, STAFF])).ok).toBe(true);
}

beforeEach(async () => {
  db = await createMigratedDb();
  counter = 0;
}, 60_000);

describe("eatery agreement", () => {
  it("the app's agreement version is the one the database publishes", async () => {
    expect((await rows<{ v: number }>("SELECT public.current_eatery_agreement_version() AS v"))[0].v).toBe(EATERY_AGREEMENT_VERSION);
  });

  it("starts unaccepted; the eatery admin accepts for their own eatery only", async () => {
    expect(await accepted(EATERY)).toBe(false);
    expect(await rpc("public.accept_eatery_agreement($1, $2)", [EATERY_ADMIN, EATERY_AGREEMENT_VERSION])).toMatchObject({ ok: true, eatery_id: EATERY });
    expect(await accepted(EATERY)).toBe(true);
    expect(await accepted(OTHER_EATERY)).toBe(false);
    const row = (await rows("SELECT eatery_id, version, accepted_by, accepted_by_name FROM public.eatery_agreement_acceptances"))[0];
    expect(row).toEqual({ eatery_id: EATERY, version: 1, accepted_by: EATERY_ADMIN, accepted_by_name: "Eatery Owner" });
  });

  it("a scanner staff account, the owner admin and a student can never accept for an eatery", async () => {
    for (const actor of [STAFF, OWNER, STUDENT]) {
      expect(await rpc("public.accept_eatery_agreement($1, $2)", [actor, EATERY_AGREEMENT_VERSION]), actor).toMatchObject({ ok: false, error_code: "forbidden" });
    }
    expect(await accepted(EATERY)).toBe(false);
  });

  it("a deactivated eatery admin cannot accept", async () => {
    await db.query("UPDATE public.users SET is_active = FALSE WHERE id = $1", [EATERY_ADMIN]);
    expect(await rpc("public.accept_eatery_agreement($1, $2)", [EATERY_ADMIN, 1])).toMatchObject({ ok: false, error_code: "forbidden" });
  });

  it("an eatery admin's acceptance never counts for another eatery", async () => {
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    expect(await accepted(OTHER_EATERY)).toBe(false);
    await rpc("public.accept_eatery_agreement($1, 1)", [OTHER_ADMIN]);
    expect(await accepted(OTHER_EATERY)).toBe(true);
  });

  it("only the current version can be accepted, and accepting twice is harmless", async () => {
    expect(await rpc("public.accept_eatery_agreement($1, 2)", [EATERY_ADMIN])).toMatchObject({ ok: false, error_code: "stale_version", current_version: 1 });
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    expect(await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN])).toMatchObject({ ok: true });
    expect((await rows("SELECT id FROM public.eatery_agreement_acceptances")).length).toBe(1);
  });

  it("a new agreement version has to be accepted again", async () => {
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    await db.query("INSERT INTO public.eatery_agreement_versions (version, summary) VALUES (2, 'revised')");
    expect(await accepted(EATERY)).toBe(false);
    expect(await rpc("public.accept_eatery_agreement($1, 2)", [EATERY_ADMIN])).toMatchObject({ ok: true });
    expect(await accepted(EATERY)).toBe(true);
  });

  it("acceptances and versions are append-only", async () => {
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    await expect(db.query("UPDATE public.eatery_agreement_acceptances SET version = 1")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM public.eatery_agreement_acceptances")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM public.eatery_agreement_versions")).rejects.toThrow(/append-only/);
  });

  it("the status report lists who accepted, for every eatery", async () => {
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    const status = await rows<Json>("SELECT eatery_id, accepted, accepted_by_name FROM public.eatery_agreement_status(NULL) ORDER BY accepted DESC");
    expect(status).toEqual([
      { eatery_id: EATERY, accepted: true, accepted_by_name: "Eatery Owner" },
      { eatery_id: OTHER_EATERY, accepted: false, accepted_by_name: null },
    ]);
  });
});

describe("staff tips wait for the agreement", () => {
  beforeEach(async () => {
    await db.query("UPDATE public.eateries SET stripe_connect_account_id = 'acct_test_1' WHERE id = $1", [EATERY]);
  });

  it("without the agreement tips are not transferred, stay queued, and meals still settle", async () => {
    await drawTipForEatery();
    expect(await rpc("public.create_staff_tip_settlement($1, now())", [EATERY])).toMatchObject({ ok: false, error_code: "agreement_not_accepted" });
    expect(await rpc("public.create_settlement($1, now())", [EATERY])).toMatchObject({ ok: true, amount_cents: 800 });
    const queued = await rows<{ n: number }>("SELECT COALESCE(SUM(staff_tip_cents), 0)::int AS n FROM public.redemptions WHERE tip_settlement_id IS NULL");
    expect(queued[0].n).toBe(120);
  });

  it("after the eatery admin accepts, the queued tips are transferred in full", async () => {
    await drawTipForEatery();
    await rpc("public.create_staff_tip_settlement($1, now())", [EATERY]);
    await rpc("public.accept_eatery_agreement($1, 1)", [EATERY_ADMIN]);
    expect(await rpc("public.create_staff_tip_settlement($1, now())", [EATERY])).toMatchObject({ ok: true, amount_cents: 120 });
  });

  it("acceptance by one eatery does not unlock tips for another", async () => {
    await rpc("public.accept_eatery_agreement($1, 1)", [OTHER_ADMIN]);
    await drawTipForEatery();
    expect(await rpc("public.create_staff_tip_settlement($1, now())", [EATERY])).toMatchObject({ ok: false, error_code: "agreement_not_accepted" });
  });
});

describe("privileges", () => {
  it("clients cannot call the agreement functions or read the tables", async () => {
    for (const role of ["anon", "authenticated"]) {
      for (const fn of ["public.accept_eatery_agreement(uuid,integer)", "public.eatery_agreement_status(uuid)", "public.eatery_agreement_accepted(uuid)"]) {
        expect((await rows<{ ok: boolean }>("SELECT has_function_privilege($1, $2, 'execute') AS ok", [role, fn]))[0].ok, `${role} ${fn}`).toBe(false);
      }
      for (const table of ["eatery_agreement_acceptances", "eatery_agreement_versions"]) {
        expect((await rows<{ ok: boolean }>("SELECT has_table_privilege($1, $2, 'SELECT') AS ok", [role, `public.${table}`]))[0].ok, `${role} ${table}`).toBe(false);
      }
    }
  });
});
