import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  upsert: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireApiRole: async () => ({ ok: true, user: { id: "admin-test-user" } }),
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser } },
    from: (table: string) => ({
      upsert: (...args: unknown[]) => mocks.upsert(table, ...args),
      // The eatery insert returns its id: insert(...).select("id").single()
      insert: (...args: unknown[]) => ({ select: () => ({ single: () => mocks.insert(table, ...args) }) }),
      delete: () => ({ eq: (...args: unknown[]) => mocks.remove(table, ...args) }),
      update: (values: unknown) => ({ eq: (...args: unknown[]) => mocks.update(table, values, ...args) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "eatery-1" }, error: null }) }) }),
    }),
  }),
}));

import { POST as createEatery } from "@/app/api/admin/eateries/route";
import { POST as createUser } from "@/app/api/admin/users/route";

function jsonRequest(body: unknown) {
  return new Request("https://app.example.com/api/admin/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const userBody = { email: "new@example.com", password: "password123", role: "student", displayName: "New User" };
const eateryBody = {
  name: "Poi Shack",
  address: "1 Aloha St",
  island: "Oahu",
  ownerEmail: "owner@example.com",
  ownerPassword: "password123",
  ownerDisplayName: "Owner",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.createUser.mockResolvedValue({ data: { user: { id: "auth-user-1" } }, error: null });
  mocks.deleteUser.mockResolvedValue({ error: null });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.insert.mockResolvedValue({ data: { id: "eatery-1" }, error: null });
  mocks.remove.mockResolvedValue({ error: null });
  mocks.update.mockResolvedValue({ error: null });
});

describe("POST /api/admin/users", () => {
  it("creates the user without touching rollback on success", async () => {
    const response = await createUser(jsonRequest(userBody));
    expect(response.status).toBe(200);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("returns a generic error instead of the raw Supabase message", async () => {
    mocks.createUser.mockResolvedValue({
      data: { user: null },
      error: new Error("A user with this email address has already been registered"),
    });
    const response = await createUser(jsonRequest(userBody));
    const text = await response.text();
    expect(response.status).toBe(409);
    expect(text).not.toContain("already been registered");
    expect(JSON.parse(text).error).toBe("Could not create this account.");
  });

  it("deletes the auth user when the profile upsert fails", async () => {
    mocks.upsert.mockResolvedValue({ error: { code: "XX000", message: "db exploded" } });
    const response = await createUser(jsonRequest(userBody));
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain("db exploded");
    expect(mocks.deleteUser).toHaveBeenCalledWith("auth-user-1");
  });

  it("still responds with an error if the rollback itself fails", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "nope" } });
    mocks.deleteUser.mockRejectedValue(new Error("delete failed"));
    const response = await createUser(jsonRequest(userBody));
    expect(response.status).toBe(500);
  });
});

describe("POST /api/admin/users with an eatery role", () => {
  it("requires an eatery for eatery admins and staff, and stores it", async () => {
    expect((await createUser(jsonRequest({ ...userBody, role: "eatery" }))).status).toBe(400);
    expect((await createUser(jsonRequest({ ...userBody, role: "eatery_admin" }))).status).toBe(400);
    const response = await createUser(jsonRequest({ ...userBody, role: "eatery", eateryId: "11111111-1111-4111-8111-111111111111" }));
    expect(response.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith("users", expect.objectContaining({ role: "eatery", eatery_id: "11111111-1111-4111-8111-111111111111" }), expect.anything());
  });

  it("refuses an eatery for owner admins and students", async () => {
    for (const role of ["admin", "student"]) {
      expect((await createUser(jsonRequest({ ...userBody, role, eateryId: "11111111-1111-4111-8111-111111111111" }))).status, role).toBe(400);
    }
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/eateries", () => {
  it("creates the eatery, then its eatery admin attached to it, and returns the slug", async () => {
    const response = await createEatery(jsonRequest(eateryBody));
    expect(response.status).toBe(200);
    expect((await response.json()).slug).toBe("poi-shack");
    expect(mocks.upsert).toHaveBeenCalledWith("users", expect.objectContaining({ id: "auth-user-1", role: "eatery_admin", eatery_id: "eatery-1" }), expect.anything());
    expect(mocks.update).toHaveBeenCalledWith("eateries", { owner_user_id: "auth-user-1" }, "id", "eatery-1");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("returns a generic error and removes the new eatery when the eatery admin account cannot be created", async () => {
    mocks.createUser.mockResolvedValue({ data: { user: null }, error: new Error("email exists") });
    const response = await createEatery(jsonRequest(eateryBody));
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain("email exists");
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledWith("eateries", "id", "eatery-1");
  });

  it("removes both the auth user and the eatery when the eatery admin profile fails", async () => {
    mocks.upsert.mockResolvedValue({ error: { message: "nope" } });
    const response = await createEatery(jsonRequest(eateryBody));
    expect(response.status).toBe(500);
    expect(mocks.deleteUser).toHaveBeenCalledWith("auth-user-1");
    expect(mocks.remove).toHaveBeenCalledWith("eateries", "id", "eatery-1");
  });

  it("creates no account when the eatery insert fails", async () => {
    mocks.insert.mockResolvedValue({ data: null, error: { code: "XX000", message: "nope" } });
    const response = await createEatery(jsonRequest(eateryBody));
    expect(response.status).toBe(500);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("retries on slug collisions and gives up without creating an account", async () => {
    mocks.insert.mockResolvedValue({ data: null, error: { code: "23505", message: "dup" } });
    const response = await createEatery(jsonRequest(eateryBody));
    expect(response.status).toBe(500);
    expect(mocks.insert).toHaveBeenCalledTimes(5);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});
