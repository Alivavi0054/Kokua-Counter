// Minimal in-memory stand-in for Supabase Auth + PostgREST, for local end-to-end checks only.
import http from "node:http";

export const accounts = {
  "admin@example.com": { id: "11111111-1111-4111-8111-111111111111", role: "admin", name: "Program Admin", active: true, confirmed: true },
  "eatery@example.com": { id: "22222222-2222-4222-8222-222222222222", role: "eatery_admin", name: "Kai's Poi Shack", active: true, confirmed: true, eatery: "11111111-eeee-4eee-8eee-111111111111" },
  "staff@example.com": { id: "88888888-8888-4888-8888-888888888888", role: "eatery", name: "Kai's Cashier", active: true, confirmed: true, eatery: "11111111-eeee-4eee-8eee-111111111111" },
  "other-staff@example.com": { id: "99999999-9999-4999-8999-999999999999", role: "eatery", name: "Aloha Cashier", active: true, confirmed: true, eatery: "22222222-eeee-4eee-8eee-222222222222" },
  "student@hawaii.edu": { id: "33333333-3333-4333-8333-333333333333", role: "student", name: "Student 4821", active: true, confirmed: true },
  "outsider@gmail.com": { id: "44444444-4444-4444-8444-444444444444", role: "student", name: "Outsider", active: true, confirmed: true },
  "inactive@example.com": { id: "55555555-5555-4555-8555-555555555555", role: "eatery", name: "Inactive", active: false, confirmed: true, eatery: "11111111-eeee-4eee-8eee-111111111111" },
  "unconfirmed@hawaii.edu": { id: "66666666-6666-4666-8666-666666666666", role: "student", name: "New Student", active: true, confirmed: false },
  "noprofile@example.com": { id: "77777777-7777-4777-8777-777777777777", role: null, name: null, active: true, confirmed: true },
};
const byId = Object.fromEntries(Object.entries(accounts).map(([email, a]) => [a.id, { ...a, email }]));
const userJson = (a) => ({ id: a.id, aud: "authenticated", role: "authenticated", email: a.email, email_confirmed_at: a.confirmed ? "2026-10-01T00:00:00Z" : null, app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" });
const profile = (a) => ({ id: a.id, role: a.role, display_name: a.name, is_active: a.active, eatery_id: a.eatery ?? null, created_at: "2026-10-02T10:00:00Z" });
const sampleUsers = Object.values(byId).filter((a) => a.role).map(profile);
export const EATERY_IDS = { kais: "11111111-eeee-4eee-8eee-111111111111", aloha: "22222222-eeee-4eee-8eee-222222222222" };
const eateryRows = [
  { id: EATERY_IDS.kais, name: "Kai's Poi Shack", slug: "kais-poi-shack", island: "Oʻahu", address: "123 Kapiʻolani Blvd", contact_email: "eatery@example.com", is_active: true, stripe_connect_account_id: null, daily_meal_limit: 40, meal_limit_ceiling: 200, created_at: "2026-10-02T10:00:00Z" },
  { id: EATERY_IDS.aloha, name: "Aloha Plate Lunch", slug: "aloha-plate-lunch", island: "Maui", address: "45 Front St", contact_email: "aloha@example.com", is_active: true, stripe_connect_account_id: "acct_test_123", daily_meal_limit: 200, meal_limit_ceiling: 200, created_at: "2026-10-02T10:00:00Z" },
];
const overviewRow = (e, meals) => ({
  eatery_id: e.id, name: e.name, island: e.island, is_active: e.is_active, daily_meal_limit: e.daily_meal_limit, meal_limit_ceiling: e.meal_limit_ceiling,
  meals_today: meals, meals_30d: meals * 12, meals_total: meals * 40, meal_value_total_cents: meals * 40 * 800, staff_tips_total_cents: meals * 40 * 120,
  unsettled_meal_cents: meals * 800, unsettled_tip_cents: meals * 120, in_progress_cents: 0, paid_meal_cents: meals * 39 * 800, paid_tip_cents: meals * 39 * 120,
  last_redeemed_at: "2026-10-14T20:00:00Z",
});

// Eatery agreement state: Kai's has not accepted yet (so the blocking card shows); Aloha has.
const agreement = { [EATERY_IDS.kais]: null, [EATERY_IDS.aloha]: { by: "Aloha Admin", at: "2026-10-03T10:00:00Z" } };

// One in-memory student pass, so the browser tests can request a pass and then "redeem" it.
const qr = { id: null, expiresAt: null, status: "active", redeemedAt: null };

function rows(table, url) {
  const q = url.searchParams;
  if (table === "users") {
    const id = (q.get("id") || "").replace("eq.", "");
    if (id) { const a = byId[id]; return a && a.role ? [profile(a)] : []; }
    const eateryId = (q.get("eatery_id") || "").replace("eq.", "");
    if (eateryId) return sampleUsers.filter((u) => u.eatery_id === eateryId);
    return sampleUsers;
  }
  if (table === "eateries") {
    const id = (q.get("id") || "").replace("eq.", "");
    if (id) return eateryRows.filter((e) => e.id === id);
    return eateryRows;
  }
  if (table === "public_eateries") return [{ name: "Kai's Poi Shack", slug: "kais-poi-shack", island: "Oʻahu", address: "123 Kapiʻolani Blvd" }, { name: "Aloha Plate Lunch", slug: "aloha-plate-lunch", island: "Maui", address: "45 Front St" }];
  if (table === "qr_codes" && (url.searchParams.get("id") || "").startsWith("eq.") && qr.id) {
    return [{ id: qr.id, status: qr.status, expires_at: qr.expiresAt, redeemed_at: qr.redeemedAt, created_at: new Date().toISOString() }];
  }
  if (table === "qr_codes") return [{ id: "q1", status: "redeemed", created_at: "2026-10-07T18:00:00Z", expires_at: "2026-10-07T18:10:00Z", redeemed_at: "2026-10-07T18:04:00Z" }, { id: "q2", status: "expired", created_at: "2026-10-06T18:00:00Z", expires_at: "2026-10-06T18:10:00Z", redeemed_at: null }];
  if (table === "contributions") return [
    { id: "c1", amount_cents: 800, operational_fee_cents: 40, tip_cents: 0, total_charged_cents: 840, fee_rate_bps: 500, refunded_amount_cents: 0, fee_refunded_cents: 0, tip_refunded_cents: 0, status: "completed", failure_reason: null, created_at: "2026-10-07T12:00:00Z" },
    { id: "c2", amount_cents: 800, operational_fee_cents: 40, tip_cents: 0, total_charged_cents: 840, fee_rate_bps: 500, refunded_amount_cents: 800, fee_refunded_cents: 40, tip_refunded_cents: 0, status: "refunded", failure_reason: null, created_at: "2026-10-06T12:00:00Z" },
  ];
  if (table === "redemptions") return [{ id: "r1", eatery_id: "e1", amount_cents: 800, redeemed_at: "2026-10-07T18:04:00Z" }];
  if (table === "staff_tip_settings") return [{ id: "t1", rate_bps: 1500, min_cents: 100, effective_at: "1970-01-01T00:00:00Z", note: "Default: 15% of meal value, minimum $1.00", created_at: "2026-10-01T00:00:00Z" }];
  if (table === "settlements") return [
    { id: "s1", kind: "meals", amount_cents: 31200, status: "paid", period_start: "2026-10-01T18:00:00Z", period_end: "2026-10-07T20:00:00Z", created_at: "2026-10-08T01:00:00Z" },
    { id: "s2", kind: "staff_tips", amount_cents: 4680, status: "paid", period_start: "2026-10-01T18:00:00Z", period_end: "2026-10-07T20:00:00Z", created_at: "2026-10-08T01:00:05Z" },
  ];
  if (table === "fee_settings") return [{ id: "f1", rate_bps: 500, effective_at: "1970-01-01T00:00:00Z", note: "Default 5% operational fee", created_at: "2026-10-01T00:00:00Z" }];
  if (table === "organizations" || table === "school_registrations") return [];
  return [];
}

export function startMock(port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (status, obj, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(obj === undefined ? "" : JSON.stringify(obj)); };
      // Test-only controls (never reachable from the app itself).
      if (url.pathname === "/__mock/redeem") {
        qr.status = "redeemed";
        qr.redeemedAt = new Date().toISOString();
        return send(200, { ok: true });
      }
      if (url.pathname === "/__mock/reset") {
        Object.assign(qr, { id: null, expiresAt: null, status: "active", redeemedAt: null });
        agreement[EATERY_IDS.kais] = null;
        return send(200, { ok: true });
      }
      if (url.pathname === "/auth/v1/user") {
        const token = (req.headers.authorization || "").replace("Bearer ", "");
        const a = byId[token.replace("tok-", "")];
        return a ? send(200, userJson(a)) : send(401, { code: 401, error_code: "bad_jwt", msg: "invalid" });
      }
      if (url.pathname === "/auth/v1/token") {
        const { email, password } = JSON.parse(body || "{}");
        const a = accounts[email];
        if (!a || password !== "pw") return send(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
        const u = userJson({ ...a, email });
        return send(200, { access_token: `tok-${a.id}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `ref-${a.id}`, user: u });
      }
      if (url.pathname === "/auth/v1/logout") return send(204);
      // Supabase admin API (service role): creating and deleting sign-in accounts.
      if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
        const { email } = JSON.parse(body || "{}");
        return send(200, userJson({ id: "aaaaaaaa-0000-4000-8000-00000000000a", email, confirmed: true }));
      }
      if (url.pathname.startsWith("/auth/v1/admin/users/") && req.method === "DELETE") return send(200, {});
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = url.pathname.split("/").pop();
        if (fn === "current_fee_rate_bps") return send(200, 500);
        if (fn === "eatery_overview") {
          const args = JSON.parse(body || "{}");
          const all = [overviewRow(eateryRows[0], 3), overviewRow(eateryRows[1], 5)];
          return send(200, args.p_eatery_id ? all.filter((r) => r.eatery_id === args.p_eatery_id) : all);
        }
        // Eatery admin actions: the real database derives the eatery from the acting account. The
        // mock mirrors the outcome: only staff at the actor's own eatery can be touched.
        if (fn === "attach_eatery_staff" || fn === "set_eatery_staff_active" || fn === "set_eatery_daily_limit") {
          const args = JSON.parse(body || "{}");
          const actor = byId[args.p_actor];
          if (!actor || actor.role !== "eatery_admin" || !actor.active) return send(200, { ok: false, error_code: "forbidden" });
          if (fn === "attach_eatery_staff") return send(200, { ok: true, user_id: args.p_user_id, eatery_id: actor.eatery });
          if (fn === "set_eatery_daily_limit") {
            return args.p_limit > 200 ? send(200, { ok: false, error_code: "out_of_range", ceiling: 200 }) : send(200, { ok: true, daily_meal_limit: args.p_limit, ceiling: 200 });
          }
          const target = byId[args.p_target];
          const ok = target && target.id !== actor.id && target.role === "eatery" && target.eatery === actor.eatery;
          return send(200, ok ? { ok: true } : { ok: false, error_code: "not_found" });
        }
        if (fn === "set_eatery_meal_ceiling") return send(200, { ok: true });
        if (fn === "eatery_agreement_status") {
          const args = JSON.parse(body || "{}");
          const all = Object.entries(agreement).map(([id, a]) => ({ eatery_id: id, accepted: Boolean(a), accepted_version: a ? 1 : null, accepted_by_name: a?.by ?? null, accepted_at: a?.at ?? null }));
          return send(200, args.p_eatery_id ? all.filter((r) => r.eatery_id === args.p_eatery_id) : all);
        }
        if (fn === "accept_eatery_agreement") {
          const args = JSON.parse(body || "{}");
          const actor = byId[args.p_actor];
          if (!actor || actor.role !== "eatery_admin" || !actor.active) return send(200, { ok: false, error_code: "forbidden" });
          if (args.p_version !== 1) return send(200, { ok: false, error_code: "stale_version", current_version: 1 });
          agreement[actor.eatery] = { by: actor.name, at: new Date().toISOString() };
          return send(200, { ok: true, version: 1, eatery_id: actor.eatery });
        }
        if (fn === "current_staff_tip_setting") return send(200, [{ rate_bps: 1500, min_cents: 100 }]);
        if (fn === "get_tip_pool_balance") return send(200, 4200);
        if (fn === "staff_tip_runway") {
          return send(200, {
            window_days: 30, balance_cents: 4200, target_per_meal_cents: 120, rate_bps: 1500, min_cents: 100,
            redemptions_in_window: 60, partial_draws_in_window: 0, empty_draws_in_window: 0, redemptions_per_day: 2,
            daily_demand_cents: 240, daily_inflow_cents: 200, daily_drawn_cents: 240, runway_days: 17.5,
          });
        }
        if (fn === "rate_limit_hit") return send(200, { ok: true, retry_after_ms: 0 });
        if (fn === "create_qr_hold") {
          if (qr.id && qr.status === "active") return send(200, { ok: false, error_code: "active_pass_exists" });
          qr.id = "44444444-aaaa-4aaa-8aaa-444444444444";
          qr.expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
          qr.status = "active";
          qr.redeemedAt = null;
          return send(200, { ok: true, qr_id: qr.id, expires_at: qr.expiresAt });
        }
        if (fn === "redeem_qr") return send(200, { ok: true, redemption_id: "55555555-aaaa-4aaa-8aaa-555555555555", eatery_name: "Kai's Poi Shack", redeemed_at: new Date().toISOString() });
        if (fn === "finance_reconciliation") return send(200, { ok: true, issues: [] });
        if (fn === "contributions_missing_processor_fee") return send(200, []);
        if (fn === "finance_summary") {
          const zero = ["principal_credited_cents", "principal_refunded_cents", "net_principal_cents", "chargeback_principal_cents", "fees_charged_cents", "fees_refunded_cents", "net_fees_retained_cents", "processor_fees_cents", "dispute_fees_cents", "net_operational_revenue_cents", "pool_balance_cents", "redeemed_value_cents", "settlements_paid_cents", "settlements_pending_cents", "pending_contributions_count", "pending_contributions_total_cents", "refunds_requested_count", "refunds_pending_count", "refunds_succeeded_count", "refunds_failed_count", "outstanding_recovery_cents", "disputes_open_count", "disputes_open_principal_cents", "disputes_open_fee_cents",
            "tips_refunded_cents", "chargeback_tip_cents", "staff_tip_draws_partial_count", "staff_tip_draws_none_count", "staff_tips_pending_cents",
            "outstanding_meal_recovery_cents", "outstanding_tip_recovery_cents", "disputes_open_tip_cents"];
          return send(200, {
            ...Object.fromEntries(zero.map((k) => [k, 0])),
            tips_credited_cents: 6000, net_tips_cents: 6000, tip_pool_balance_cents: 4200, staff_tips_drawn_cents: 1800,
            staff_tip_draws_full_count: 15, staff_tips_paid_cents: 1200, staff_tips_unsettled_cents: 600,
          });
        }
        return send(200, 0);
      }
      if (url.pathname.startsWith("/rest/v1/")) {
        const table = url.pathname.split("/").pop();
        const data = rows(table, url);
        const range = { "content-range": `0-${Math.max(data.length - 1, 0)}/${data.length}` };
        if (req.method === "HEAD") { res.writeHead(200, range); return res.end(); }
        if ((req.headers.accept || "").includes("vnd.pgrst.object")) return data.length ? send(200, data[0], range) : send(406, { code: "PGRST116", message: "no rows" });
        return send(200, data, range);
      }
      send(404, { error: "not found" });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
