export const MEAL_VALUE_CENTS = 800;
export const CURRENCY = "usd" as const;
export const QR_TTL_MINUTES = 30;
export const MAX_DONATION_CENTS = 80_000;
export const HAWAII_EDU_DOMAIN = "hawaii.edu";
export const POOL_LOCK_KEY = 8242026;
export const PRESET_DONATION_CENTS = [800, 2400, 8000] as const;
/** Default operational fee, in basis points (500 = 5%). The live rate lives in the fee_settings table. */
export const DEFAULT_OPERATIONAL_FEE_BPS = 500;
/** Hard ceiling for any configured operational fee (20%). Also enforced by a database CHECK. */
export const MAX_OPERATIONAL_FEE_BPS = 2000;
/** Tip choices offered at checkout. None is pre-selected: a tip is only added if the donor picks one. */
export const PRESET_TIP_CENTS = [0, 100, 200] as const;
/** Largest tip accepted at checkout ($100). Also enforced by a database CHECK. */
export const MAX_TIP_CENTS = 10_000;
/** Default staff tip per redeemed meal: 15% of the meal value, never less than $1.00. Live values live in staff_tip_settings. */
export const DEFAULT_STAFF_TIP_RATE_BPS = 1500;
export const DEFAULT_STAFF_TIP_MIN_CENTS = 100;
