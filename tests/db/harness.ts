import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");

// Minimal stand-in for the parts of Supabase the migrations depend on.
const SUPABASE_SHIM = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    instance_id UUID, id UUID PRIMARY KEY DEFAULT gen_random_uuid(), aud TEXT, role TEXT, email TEXT,
    encrypted_password TEXT, email_confirmed_at TIMESTAMPTZ DEFAULT now(),
    raw_app_meta_data JSONB, raw_user_meta_data JSONB, created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(), confirmation_token TEXT, email_change TEXT,
    email_change_token_new TEXT, recovery_token TEXT
  );
  CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULL::UUID $$;
  CREATE SCHEMA IF NOT EXISTS extensions;
  GRANT USAGE ON SCHEMA public, extensions TO anon, authenticated, service_role;
`;

/** Fresh in-memory Postgres with every repo migration applied, for testing real SQL. */
export async function createMigratedDb(): Promise<PGlite> {
  const db = await createDbUpTo(null);
  await seedUsers(db);
  return db;
}

/** Applies migrations in order, stopping after `lastFile` (inclusive) when given. No seed data. */
export async function createDbUpTo(lastFile: string | null): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec("CREATE SCHEMA IF NOT EXISTS extensions;");
  await db.exec(SUPABASE_SHIM);
  await applyMigrations(db, (file) => lastFile === null || file <= lastFile);
  return db;
}

/** Applies the migrations whose file names pass `include`, in order. */
export async function applyMigrations(db: PGlite, include: (file: string) => boolean) {
  const files = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).sort().filter(include);
  for (const file of files) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/**
 * Mirrors scripts/seed-users.ts: an owner admin, a student, and an eatery ("Test Eatery") whose
 * eatery admin owns it. A second eatery with its own admin and one staff account at each eatery
 * exist so cross-eatery isolation can be tested.
 */
async function seedUsers(db: PGlite) {
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('10000000-0000-4000-8000-000000000001', 'admin@example.com'),
      ('10000000-0000-4000-8000-000000000002', 'student@hawaii.edu'),
      ('10000000-0000-4000-8000-000000000003', 'eatery@example.com'),
      ('10000000-0000-4000-8000-000000000004', 'staff@example.com'),
      ('10000000-0000-4000-8000-000000000005', 'other-admin@example.com'),
      ('10000000-0000-4000-8000-000000000006', 'other-staff@example.com');
    INSERT INTO public.users (id, role, display_name, is_active) VALUES
      ('10000000-0000-4000-8000-000000000001', 'admin', 'Site Admin', TRUE),
      ('10000000-0000-4000-8000-000000000002', 'student', 'Student Test', TRUE);
    INSERT INTO public.eateries (id, name, slug, address, island, contact_email, is_active) VALUES
      ('20000000-0000-4000-8000-000000000001', 'Test Eatery', 'test-eatery', '123 Main St', 'Oahu', 'eatery@example.com', TRUE),
      ('20000000-0000-4000-8000-000000000002', 'Other Eatery', 'other-eatery', '9 Side St', 'Maui', 'other-admin@example.com', TRUE);
    INSERT INTO public.users (id, role, display_name, eatery_id, is_active) VALUES
      ('10000000-0000-4000-8000-000000000003', 'eatery_admin', 'Eatery Owner', '20000000-0000-4000-8000-000000000001', TRUE),
      ('10000000-0000-4000-8000-000000000004', 'eatery', 'Cashier', '20000000-0000-4000-8000-000000000001', TRUE),
      ('10000000-0000-4000-8000-000000000005', 'eatery_admin', 'Other Owner', '20000000-0000-4000-8000-000000000002', TRUE),
      ('10000000-0000-4000-8000-000000000006', 'eatery', 'Other Cashier', '20000000-0000-4000-8000-000000000002', TRUE);
    UPDATE public.eateries SET owner_user_id = '10000000-0000-4000-8000-000000000003' WHERE id = '20000000-0000-4000-8000-000000000001';
    UPDATE public.eateries SET owner_user_id = '10000000-0000-4000-8000-000000000005' WHERE id = '20000000-0000-4000-8000-000000000002';
  `);
}
