import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";

/**
 * Server-side access to one eatery's data, and the eatery admin actions. Every eatery admin action
 * goes through a database function that works out the eatery from the acting account itself, so a
 * request can never name (or reach) another eatery.
 */

function asObject(value: Json | null): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new Error("unexpected_rpc_payload");
}

export type EateryOverviewRow = {
  eatery_id: string;
  name: string;
  island: string;
  is_active: boolean;
  daily_meal_limit: number;
  meal_limit_ceiling: number;
  meals_today: number;
  meals_30d: number;
  meals_total: number;
  meal_value_total_cents: number;
  staff_tips_total_cents: number;
  unsettled_meal_cents: number;
  unsettled_tip_cents: number;
  in_progress_cents: number;
  paid_meal_cents: number;
  paid_tip_cents: number;
  last_redeemed_at: string | null;
};

const NUMERIC_KEYS = [
  "daily_meal_limit",
  "meal_limit_ceiling",
  "meals_today",
  "meals_30d",
  "meals_total",
  "meal_value_total_cents",
  "staff_tips_total_cents",
  "unsettled_meal_cents",
  "unsettled_tip_cents",
  "in_progress_cents",
  "paid_meal_cents",
  "paid_tip_cents",
] as const;

/** Meals, tips and payouts per eatery: every eatery (owner admin) or just one (eatery admin). */
export async function getEateryOverview(eateryId: string | null): Promise<EateryOverviewRow[]> {
  const { data, error } = await createAdminClient().rpc("eatery_overview", { p_eatery_id: eateryId });
  if (error) throw error;
  return (data ?? []).map((row) => {
    const normalized = { ...row } as Record<string, unknown>;
    for (const key of NUMERIC_KEYS) normalized[key] = Number(normalized[key] ?? 0);
    return normalized as EateryOverviewRow;
  });
}

export function sumOverview(rows: EateryOverviewRow[]) {
  const total = (key: (typeof NUMERIC_KEYS)[number]) => rows.reduce((sum, row) => sum + row[key], 0);
  return {
    meals_today: total("meals_today"),
    meals_30d: total("meals_30d"),
    meals_total: total("meals_total"),
    meal_value_total_cents: total("meal_value_total_cents"),
    staff_tips_total_cents: total("staff_tips_total_cents"),
    unsettled_meal_cents: total("unsettled_meal_cents"),
    unsettled_tip_cents: total("unsettled_tip_cents"),
    in_progress_cents: total("in_progress_cents"),
    paid_meal_cents: total("paid_meal_cents"),
    paid_tip_cents: total("paid_tip_cents"),
  };
}

export async function getEatery(eateryId: string) {
  const { data, error } = await createAdminClient()
    .from("eateries")
    .select("id, name, island, address, contact_email, is_active, stripe_connect_account_id, daily_meal_limit, meal_limit_ceiling")
    .eq("id", eateryId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function listEaterySettlements(eateryId: string, limit = 25) {
  const { data, error } = await createAdminClient()
    .from("settlements")
    .select("id, kind, amount_cents, status, period_start, period_end, created_at")
    .eq("eatery_id", eateryId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function listEateryAccounts(eateryId: string) {
  const { data, error } = await createAdminClient()
    .from("users")
    .select("id, role, display_name, is_active, created_at")
    .eq("eatery_id", eateryId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export type EateryActionResult = { ok: true; data: Record<string, unknown> } | { ok: false; errorCode: string; data: Record<string, unknown> };

function result(payload: Record<string, unknown>): EateryActionResult {
  return payload.ok === true ? { ok: true, data: payload } : { ok: false, errorCode: String(payload.error_code), data: payload };
}

/** Gives a new sign-in account a staff profile at the acting eatery admin's own eatery. */
export async function attachEateryStaff(actorId: string, userId: string, displayName: string): Promise<EateryActionResult> {
  const { data, error } = await createAdminClient().rpc("attach_eatery_staff", {
    p_actor: actorId,
    p_user_id: userId,
    p_display_name: displayName,
  });
  if (error) throw error;
  return result(asObject(data));
}

export async function setEateryStaffActive(actorId: string, targetId: string, active: boolean): Promise<EateryActionResult> {
  const { data, error } = await createAdminClient().rpc("set_eatery_staff_active", {
    p_actor: actorId,
    p_target: targetId,
    p_active: active,
  });
  if (error) throw error;
  return result(asObject(data));
}

export async function setEateryDailyLimit(actorId: string, limit: number): Promise<EateryActionResult> {
  const { data, error } = await createAdminClient().rpc("set_eatery_daily_limit", { p_actor: actorId, p_limit: limit });
  if (error) throw error;
  return result(asObject(data));
}

/** Owner admin only: the ceiling an eatery admin's daily limit must stay under. */
export async function setEateryMealCeiling(eateryId: string, ceiling: number): Promise<EateryActionResult> {
  const { data, error } = await createAdminClient().rpc("set_eatery_meal_ceiling", { p_eatery_id: eateryId, p_ceiling: ceiling });
  if (error) throw error;
  return result(asObject(data));
}

export type AgreementStatus = {
  eatery_id: string;
  accepted: boolean;
  accepted_version: number | null;
  accepted_by_name: string | null;
  accepted_at: string | null;
};

/** Whether eateries have accepted the current agreement: one eatery, or all of them. */
export async function getAgreementStatus(eateryId: string | null): Promise<AgreementStatus[]> {
  const { data, error } = await createAdminClient().rpc("eatery_agreement_status", { p_eatery_id: eateryId });
  if (error) throw error;
  return (data ?? []) as AgreementStatus[];
}

/** The eatery admin accepts the current agreement for their own eatery. */
export async function acceptEateryAgreement(actorId: string, version: number): Promise<EateryActionResult> {
  const { data, error } = await createAdminClient().rpc("accept_eatery_agreement", { p_actor: actorId, p_version: version });
  if (error) throw error;
  return result(asObject(data));
}
