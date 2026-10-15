-- Staff tip pool: a second pool, parallel to the meal pool, funded only by optional donor tips.
--
-- Model (see docs/FINANCE.md, "Staff tips"):
--   * A donor may add an optional tip (contributions.tip_cents, default 0). The operational fee is
--     charged on the donation principal only; contributions_fee_matches_rate_check (0012) already
--     pins fee = round(principal * rate), so the database itself guarantees no fee is taken from a tip.
--   * Tips are booked to tip_ledger, never to pool_ledger. Meal money cannot fund tips and tip
--     money cannot fund meals: they are different tables with different balances.
--   * On each redemption, redeem_qr draws a staff tip from the tip pool:
--       target = max(minimum, round-half-up(meal value * rate))   (rate 0 turns draws off)
--       draw   = min(target, tip pool balance)
--     When the pool holds less than the target, whatever is left is paid and the draw is recorded
--     as partial. An empty pool draws nothing. A meal never waits on, or fails because of, a tip.
--   * Drawn tips are paid to the eatery in their own settlement (kind 'staff_tips') and their own
--     Stripe transfer, separate from the meal settlement.
--   * Refunds and disputes split proportionally across principal, fee and tip. A refunded tip that
--     was already drawn for staff becomes a tip recovery obligation, exactly like meals.

-- ---------------------------------------------------------------------------
-- Tip settings (append-only; the newest row whose effective_at has passed applies)
-- ---------------------------------------------------------------------------
CREATE TABLE public.staff_tip_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rate_bps INTEGER NOT NULL CHECK (rate_bps >= 0 AND rate_bps <= 5000),
  min_cents INTEGER NOT NULL CHECK (min_cents >= 0 AND min_cents <= 2000),
  effective_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT,
  created_by UUID REFERENCES public.users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX staff_tip_settings_effective_at_idx ON public.staff_tip_settings (effective_at DESC, created_at DESC);

CREATE TRIGGER staff_tip_settings_append_only
  BEFORE UPDATE OR DELETE ON public.staff_tip_settings
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

-- Launch setting: 15% of the meal value, never less than $1.00 per meal.
INSERT INTO public.staff_tip_settings (rate_bps, min_cents, effective_at, note)
VALUES (1500, 100, 'epoch', 'Default: 15% of meal value, minimum $1.00');

CREATE FUNCTION public.current_staff_tip_setting(p_at TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (rate_bps INTEGER, min_cents INTEGER)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT s.rate_bps, s.min_cents
  FROM public.staff_tip_settings s
  WHERE s.effective_at <= p_at
  ORDER BY s.effective_at DESC, s.created_at DESC
  LIMIT 1
$$;

-- Per-meal tip target. Mirrors staffTipTargetCents() in lib/fees.ts. Same rounding as the fee.
CREATE FUNCTION public.staff_tip_target_cents(p_meal_value_cents BIGINT, p_rate_bps INTEGER, p_min_cents INTEGER)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN COALESCE(p_rate_bps, 0) <= 0 THEN 0
    ELSE GREATEST(COALESCE(p_min_cents, 0), (p_meal_value_cents * p_rate_bps + 5000) / 10000)::INTEGER
  END
$$;

CREATE FUNCTION public.set_staff_tip_setting(
  p_rate_bps INTEGER,
  p_min_cents INTEGER,
  p_effective_at TIMESTAMPTZ,
  p_created_by UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective TIMESTAMPTZ := COALESCE(p_effective_at, now());
  v_id UUID;
BEGIN
  IF p_rate_bps IS NULL OR p_rate_bps < 0 OR p_rate_bps > 5000 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_rate');
  END IF;
  IF p_min_cents IS NULL OR p_min_cents < 0 OR p_min_cents > 2000 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_minimum');
  END IF;
  -- Only future redemptions are affected: past draws keep the target they were made with.
  IF v_effective < now() - INTERVAL '1 minute' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'effective_in_past');
  END IF;

  INSERT INTO public.staff_tip_settings (rate_bps, min_cents, effective_at, note, created_by)
  VALUES (p_rate_bps, p_min_cents, GREATEST(v_effective, now()), p_note, p_created_by)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', TRUE, 'id', v_id, 'rate_bps', p_rate_bps, 'min_cents', p_min_cents);
END;
$$;

-- ---------------------------------------------------------------------------
-- Contribution tip columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.contributions
  ADD COLUMN tip_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_cents >= 0 AND tip_cents <= 10000),
  ADD COLUMN tip_refunded_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_refunded_cents >= 0),
  ADD CONSTRAINT contributions_tip_refunded_check CHECK (tip_refunded_cents <= tip_cents);

-- The total charged now includes the tip. A generated column cannot change its expression in place
-- on every supported Postgres version, so it is recreated; nothing else depends on it.
ALTER TABLE public.contributions DROP COLUMN total_charged_cents;
ALTER TABLE public.contributions
  ADD COLUMN total_charged_cents INTEGER
    GENERATED ALWAYS AS (amount_cents + operational_fee_cents + tip_cents) STORED;

CREATE OR REPLACE FUNCTION public.contributions_snapshot_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
     OR NEW.fee_rate_bps IS DISTINCT FROM OLD.fee_rate_bps
     OR NEW.operational_fee_cents IS DISTINCT FROM OLD.operational_fee_cents
     OR NEW.tip_cents IS DISTINCT FROM OLD.tip_cents THEN
    RAISE EXCEPTION 'contribution amount, fee rate, operational fee and tip are immutable';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Tip ledger (append-only). Balance = SUM(amount_cents).
-- ---------------------------------------------------------------------------
CREATE TYPE public.tip_entry_type AS ENUM (
  'tip_credit',
  'tip_refund',
  'tip_refund_reversal',
  'tip_draw'
);

CREATE TABLE public.tip_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_type public.tip_entry_type NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents <> 0),
  contribution_id UUID REFERENCES public.contributions (id) ON DELETE RESTRICT,
  refund_id UUID REFERENCES public.refunds (id) ON DELETE RESTRICT,
  dispute_id UUID REFERENCES public.disputes (id) ON DELETE RESTRICT,
  redemption_id UUID REFERENCES public.redemptions (id) ON DELETE RESTRICT,
  reference_key TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX tip_ledger_reference_key_uidx
  ON public.tip_ledger (reference_key)
  WHERE reference_key IS NOT NULL;
CREATE INDEX tip_ledger_contribution_id_idx ON public.tip_ledger (contribution_id);
CREATE INDEX tip_ledger_redemption_id_idx ON public.tip_ledger (redemption_id);
CREATE INDEX tip_ledger_entry_type_created_at_idx ON public.tip_ledger (entry_type, created_at);

CREATE FUNCTION public.tip_ledger_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'tip_ledger is append-only';
  END IF;

  IF NEW.entry_type IN ('tip_credit', 'tip_refund_reversal') AND NEW.amount_cents <= 0 THEN
    RAISE EXCEPTION '% entries must be positive', NEW.entry_type;
  ELSIF NEW.entry_type IN ('tip_refund', 'tip_draw') AND NEW.amount_cents >= 0 THEN
    RAISE EXCEPTION '% entries must be negative', NEW.entry_type;
  END IF;

  IF NEW.entry_type = 'tip_draw' AND NEW.redemption_id IS NULL THEN
    RAISE EXCEPTION 'tip_draw entries must reference a redemption';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER tip_ledger_before_change
  BEFORE INSERT OR UPDATE OR DELETE ON public.tip_ledger
  FOR EACH ROW EXECUTE FUNCTION public.tip_ledger_guard();

CREATE TRIGGER tip_ledger_no_truncate
  BEFORE TRUNCATE ON public.tip_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();

CREATE FUNCTION public.get_tip_pool_balance()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);
  RETURN COALESCE((SELECT SUM(amount_cents) FROM public.tip_ledger), 0)::BIGINT;
END;
$$;

-- ---------------------------------------------------------------------------
-- Redemptions record the staff tip drawn for them; settlements gain a kind
-- ---------------------------------------------------------------------------
ALTER TABLE public.settlements
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'meals' CHECK (kind IN ('meals', 'staff_tips'));

CREATE INDEX settlements_kind_status_idx ON public.settlements (kind, status);

ALTER TABLE public.redemptions
  ADD COLUMN staff_tip_cents INTEGER NOT NULL DEFAULT 0 CHECK (staff_tip_cents >= 0),
  ADD COLUMN staff_tip_target_cents INTEGER NOT NULL DEFAULT 0 CHECK (staff_tip_target_cents >= 0),
  ADD COLUMN tip_settlement_id UUID REFERENCES public.settlements (id),
  ADD CONSTRAINT redemptions_staff_tip_within_target_check CHECK (staff_tip_cents <= staff_tip_target_cents);

-- 'full' paid the whole target, 'partial' paid what the pool had left, 'none' found the pool empty,
-- 'off' means tip draws were turned off (rate 0) when the meal was redeemed.
ALTER TABLE public.redemptions
  ADD COLUMN staff_tip_status TEXT GENERATED ALWAYS AS (
    CASE
      WHEN staff_tip_target_cents = 0 THEN 'off'
      WHEN staff_tip_cents = staff_tip_target_cents THEN 'full'
      WHEN staff_tip_cents > 0 THEN 'partial'
      ELSE 'none'
    END
  ) STORED;

CREATE INDEX redemptions_tip_settlement_id_idx ON public.redemptions (tip_settlement_id);

-- ---------------------------------------------------------------------------
-- Refund and dispute tip components
-- ---------------------------------------------------------------------------
ALTER TABLE public.refunds
  ADD COLUMN tip_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_cents >= 0),
  ADD COLUMN tip_recovery_obligation_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_recovery_obligation_cents >= 0);
ALTER TABLE public.refunds DROP CONSTRAINT refunds_components_sum_check;
ALTER TABLE public.refunds
  ADD CONSTRAINT refunds_components_sum_check CHECK (principal_cents + fee_cents + tip_cents = amount_cents);

ALTER TABLE public.disputes
  ADD COLUMN tip_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_cents >= 0),
  ADD COLUMN tip_recovery_obligation_cents INTEGER NOT NULL DEFAULT 0 CHECK (tip_recovery_obligation_cents >= 0);
ALTER TABLE public.disputes DROP CONSTRAINT disputes_components_sum_check;
ALTER TABLE public.disputes
  ADD CONSTRAINT disputes_components_sum_check CHECK (principal_cents + fee_cents + tip_cents <= amount_cents);

-- Splits an amount across principal, fee and tip in proportion to the ORIGINAL payment split.
-- Mirrors allocateRefund() in lib/fees.ts. With a zero tip it returns exactly what
-- allocate_refund_components (0012) returns. The final amount that exhausts what remains takes
-- exactly the remaining components, so rounding remainders always land on the last one.
CREATE FUNCTION public.allocate_payment_components(
  p_principal BIGINT,
  p_fee BIGINT,
  p_tip BIGINT,
  p_principal_used BIGINT,
  p_fee_used BIGINT,
  p_tip_used BIGINT,
  p_amount BIGINT
)
RETURNS TABLE (principal_cents BIGINT, fee_cents BIGINT, tip_cents BIGINT)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_rem_principal BIGINT := p_principal - p_principal_used;
  v_rem_fee BIGINT := p_fee - p_fee_used;
  v_rem_tip BIGINT := p_tip - p_tip_used;
  v_total BIGINT := p_principal + p_fee + p_tip;
  v_fee BIGINT;
  v_tip BIGINT;
  v_principal BIGINT;
  v_excess BIGINT;
  v_add BIGINT;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'refund_amount_must_be_positive';
  END IF;
  IF v_rem_principal < 0 OR v_rem_fee < 0 OR v_rem_tip < 0 THEN
    RAISE EXCEPTION 'allocation_state_invalid';
  END IF;
  IF p_amount > v_rem_principal + v_rem_fee + v_rem_tip THEN
    RAISE EXCEPTION 'refund_exceeds_remaining';
  END IF;

  IF p_amount = v_rem_principal + v_rem_fee + v_rem_tip THEN
    RETURN QUERY SELECT v_rem_principal, v_rem_fee, v_rem_tip;
    RETURN;
  END IF;

  v_fee := LEAST((2 * p_amount * p_fee + v_total) / (2 * v_total), v_rem_fee);
  v_tip := LEAST((2 * p_amount * p_tip + v_total) / (2 * v_total), v_rem_tip);
  IF v_fee + v_tip > p_amount THEN
    v_tip := p_amount - v_fee;
  END IF;
  v_principal := p_amount - v_fee - v_tip;

  IF v_principal > v_rem_principal THEN
    v_excess := v_principal - v_rem_principal;
    v_principal := v_rem_principal;
    v_add := LEAST(v_excess, v_rem_fee - v_fee);
    v_fee := v_fee + v_add;
    v_tip := v_tip + (v_excess - v_add);
  END IF;

  RETURN QUERY SELECT v_principal, v_fee, v_tip;
END;
$$;

-- Principal/fee/tip already spoken for on a contribution (see 0012 for the two-component original).
DROP FUNCTION public.contribution_allocated(UUID);

CREATE FUNCTION public.contribution_allocated(p_contribution_id UUID)
RETURNS TABLE (principal_cents BIGINT, fee_cents BIGINT, tip_cents BIGINT)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    c.refunded_amount_cents::BIGINT
      + COALESCE((SELECT SUM(r.principal_cents) FROM public.refunds r
                  WHERE r.contribution_id = c.id AND r.status IN ('requested', 'pending')), 0)
      + COALESCE((SELECT SUM(d.principal_cents) FROM public.disputes d
                  WHERE d.contribution_id = c.id AND d.status = 'open'), 0),
    c.fee_refunded_cents::BIGINT
      + COALESCE((SELECT SUM(r.fee_cents) FROM public.refunds r
                  WHERE r.contribution_id = c.id AND r.status IN ('requested', 'pending')), 0)
      + COALESCE((SELECT SUM(d.fee_cents) FROM public.disputes d
                  WHERE d.contribution_id = c.id AND d.status = 'open'), 0),
    c.tip_refunded_cents::BIGINT
      + COALESCE((SELECT SUM(r.tip_cents) FROM public.refunds r
                  WHERE r.contribution_id = c.id AND r.status IN ('requested', 'pending')), 0)
      + COALESCE((SELECT SUM(d.tip_cents) FROM public.disputes d
                  WHERE d.contribution_id = c.id AND d.status = 'open'), 0)
  FROM public.contributions c
  WHERE c.id = p_contribution_id
$$;

-- ---------------------------------------------------------------------------
-- Checkout: principal, fee (on the principal only) and the donor's optional tip
-- ---------------------------------------------------------------------------
DROP FUNCTION public.create_contribution(UUID, INTEGER, BOOLEAN, TEXT);

CREATE FUNCTION public.create_contribution(
  p_donor_user_id UUID,
  p_principal_cents INTEGER,
  p_is_anonymous BOOLEAN,
  p_client_request_key TEXT DEFAULT NULL,
  p_tip_cents INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate INTEGER;
  v_fee INTEGER;
  v_tip INTEGER := COALESCE(p_tip_cents, 0);
  v_existing public.contributions%ROWTYPE;
  v_id UUID;
BEGIN
  IF p_principal_cents IS NULL OR p_principal_cents <= 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_amount');
  END IF;
  IF v_tip < 0 OR v_tip > 10000 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_tip');
  END IF;

  IF p_client_request_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.contributions WHERE client_request_key = p_client_request_key;
    IF FOUND THEN
      IF v_existing.amount_cents <> p_principal_cents OR v_existing.tip_cents <> v_tip THEN
        RETURN jsonb_build_object('ok', FALSE, 'error_code', 'request_key_reused');
      END IF;
      RETURN jsonb_build_object(
        'ok', TRUE, 'replay', TRUE,
        'contribution_id', v_existing.id,
        'principal_cents', v_existing.amount_cents,
        'operational_fee_cents', v_existing.operational_fee_cents,
        'tip_cents', v_existing.tip_cents,
        'total_charged_cents', v_existing.total_charged_cents,
        'fee_rate_bps', v_existing.fee_rate_bps,
        'status', v_existing.status,
        'stripe_checkout_session_id', v_existing.stripe_checkout_session_id
      );
    END IF;
  END IF;

  v_rate := public.current_fee_rate_bps(now());
  IF v_rate IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'fee_not_configured');
  END IF;
  -- The fee is calculated on the donation principal only, never on the tip.
  v_fee := public.calculate_operational_fee(p_principal_cents, v_rate);

  INSERT INTO public.contributions (
    donor_user_id, amount_cents, currency, status, is_anonymous,
    fee_rate_bps, operational_fee_cents, tip_cents, client_request_key
  ) VALUES (
    CASE WHEN p_is_anonymous THEN NULL ELSE p_donor_user_id END,
    p_principal_cents, 'usd', 'pending', p_is_anonymous,
    v_rate, v_fee, v_tip, p_client_request_key
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'ok', TRUE, 'replay', FALSE,
    'contribution_id', v_id,
    'principal_cents', p_principal_cents,
    'operational_fee_cents', v_fee,
    'tip_cents', v_tip,
    'total_charged_cents', p_principal_cents + v_fee + v_tip,
    'fee_rate_bps', v_rate,
    'status', 'pending',
    'stripe_checkout_session_id', NULL
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Payment confirmation: principal to the meal pool, fee to operations, tip to the tip pool
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_credit(
  p_contribution_id UUID,
  p_checkout_session_id TEXT,
  p_payment_intent_id TEXT,
  p_amount_total_cents BIGINT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_principal BIGINT;
  v_fee BIGINT;
  v_tip BIGINT;
  v_total BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  SELECT amount_cents, operational_fee_cents, tip_cents, total_charged_cents
  INTO v_principal, v_fee, v_tip, v_total
  FROM public.contributions
  WHERE id = p_contribution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'contribution_not_found';
  END IF;

  IF p_amount_total_cents IS NOT NULL AND p_amount_total_cents <> v_total THEN
    RAISE EXCEPTION 'charged_amount_mismatch';
  END IF;

  UPDATE public.contributions
  SET
    status = 'completed',
    stripe_checkout_session_id = COALESCE(p_checkout_session_id, stripe_checkout_session_id),
    stripe_payment_intent_id = COALESCE(p_payment_intent_id, stripe_payment_intent_id),
    failure_reason = NULL
  WHERE id = p_contribution_id
    AND status IN ('pending', 'failed');

  -- Principal goes to the shared meal pool; the fee and the tip never touch it.
  INSERT INTO public.pool_ledger (
    entry_type, amount_cents, contribution_id, reference_key, metadata
  ) VALUES (
    'credit', v_principal, p_contribution_id,
    'stripe-credit:' || p_checkout_session_id,
    jsonb_build_object(
      'checkout_session_id', p_checkout_session_id,
      'payment_intent_id', p_payment_intent_id
    )
  )
  ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;

  IF v_fee > 0 THEN
    INSERT INTO public.operations_ledger (
      entry_type, amount_cents, contribution_id, reference_key, metadata
    ) VALUES (
      'fee_charge', v_fee, p_contribution_id,
      'stripe-fee-charge:' || p_checkout_session_id,
      jsonb_build_object('checkout_session_id', p_checkout_session_id, 'payment_intent_id', p_payment_intent_id)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_tip > 0 THEN
    INSERT INTO public.tip_ledger (
      entry_type, amount_cents, contribution_id, reference_key, metadata
    ) VALUES (
      'tip_credit', v_tip, p_contribution_id,
      'stripe-tip-credit:' || p_checkout_session_id,
      jsonb_build_object('checkout_session_id', p_checkout_session_id, 'payment_intent_id', p_payment_intent_id)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Redemption: the meal as before, plus a staff tip drawn from the tip pool
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_qr(
  p_token_hash TEXT,
  p_eatery_user_id UUID,
  p_eatery_daily_limit INTEGER,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery public.eateries%ROWTYPE;
  v_qr public.qr_codes%ROWTYPE;
  v_redemption_id UUID;
  v_redeemed_at TIMESTAMPTZ := p_now;
  v_local_day DATE := (p_now AT TIME ZONE 'Pacific/Honolulu')::DATE;
  v_failures INTEGER;
  v_daily_redemptions INTEGER;
  v_tip_rate INTEGER;
  v_tip_min INTEGER;
  v_tip_target INTEGER;
  v_tip_draw INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  IF p_eatery_daily_limit NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'invalid eatery daily limit';
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_failures
  FROM public.qr_scan_failures
  WHERE eatery_user_id = p_eatery_user_id
    AND attempted_at > p_now - INTERVAL '10 minutes';

  IF v_failures >= 20 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'try_later');
  END IF;

  DELETE FROM public.qr_scan_failures
  WHERE attempted_at < p_now - INTERVAL '10 minutes';

  SELECT * INTO v_eatery
  FROM public.eateries
  WHERE owner_user_id = p_eatery_user_id
    AND is_active = TRUE
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'unavailable');
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_daily_redemptions
  FROM public.redemptions
  WHERE eatery_id = v_eatery.id
    AND status = 'completed'
    AND (redeemed_at AT TIME ZONE 'Pacific/Honolulu')::DATE = v_local_day;

  IF v_daily_redemptions >= p_eatery_daily_limit THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'eatery_limit');
  END IF;

  SELECT * INTO v_qr
  FROM public.qr_codes
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid');
  END IF;

  IF v_qr.status = 'redeemed' THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'already_used');
  END IF;

  IF v_qr.status = 'cancelled' THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid');
  END IF;

  IF v_qr.status = 'expired' OR v_qr.expires_at <= p_now THEN
    PERFORM public.release_expired_qr(v_qr.id);
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'expired');
  END IF;

  IF v_qr.status <> 'active' THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid');
  END IF;

  v_redeemed_at := p_now;

  -- Staff tip: pay the target if the tip pool covers it, otherwise whatever is left (recorded as
  -- partial), otherwise nothing. Never blocks the meal.
  SELECT s.rate_bps, s.min_cents INTO v_tip_rate, v_tip_min FROM public.current_staff_tip_setting(p_now) s;
  v_tip_target := COALESCE(public.staff_tip_target_cents(v_qr.meal_value_cents, v_tip_rate, v_tip_min), 0);
  v_tip_draw := LEAST(v_tip_target::BIGINT, GREATEST(public.get_tip_pool_balance(), 0))::INTEGER;

  INSERT INTO public.redemptions (
    qr_code_id, student_user_id, eatery_id, amount_cents, status, redeemed_at, metadata,
    staff_tip_cents, staff_tip_target_cents
  ) VALUES (
    v_qr.id, v_qr.student_user_id, v_eatery.id, 800, 'completed', v_redeemed_at,
    jsonb_build_object('eatery_name', v_eatery.name),
    v_tip_draw, v_tip_target
  )
  RETURNING id INTO v_redemption_id;

  UPDATE public.qr_codes
  SET status = 'redeemed', redeemed_at = v_redeemed_at
  WHERE id = v_qr.id;

  INSERT INTO public.pool_ledger (
    entry_type, amount_cents, qr_code_id, redemption_id, reference_key, metadata
  ) VALUES (
    'release', 800, v_qr.id, v_redemption_id, 'release:' || v_qr.id::TEXT,
    jsonb_build_object('reason', 'redeemed')
  )
  ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;

  INSERT INTO public.pool_ledger (
    entry_type, amount_cents, qr_code_id, redemption_id, reference_key, metadata
  ) VALUES (
    'redemption', -800, v_qr.id, v_redemption_id, 'redemption:' || v_redemption_id::TEXT,
    jsonb_build_object('eatery_id', v_eatery.id)
  )
  ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;

  IF v_tip_draw > 0 THEN
    INSERT INTO public.tip_ledger (
      entry_type, amount_cents, redemption_id, reference_key, metadata
    ) VALUES (
      'tip_draw', -v_tip_draw, v_redemption_id, 'tip-draw:' || v_redemption_id::TEXT,
      jsonb_build_object('eatery_id', v_eatery.id, 'target_cents', v_tip_target,
                         'partial', v_tip_draw < v_tip_target)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'redemption_id', v_redemption_id,
    'eatery_name', v_eatery.name,
    'redeemed_at', v_redeemed_at,
    'staff_tip_cents', v_tip_draw,
    'staff_tip_target_cents', v_tip_target
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Staff tip settlements (kind 'staff_tips'), paid by their own Stripe transfer
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.create_staff_tip_settlement(
  p_eatery_id UUID,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery public.eateries%ROWTYPE;
  v_amount INTEGER;
  v_count INTEGER;
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
  v_settlement_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(8242027);

  SELECT * INTO v_eatery FROM public.eateries WHERE id = p_eatery_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'eatery_not_found');
  END IF;

  IF v_eatery.stripe_connect_account_id IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'payouts_not_connected');
  END IF;

  SELECT COALESCE(SUM(staff_tip_cents), 0)::INTEGER, COUNT(*)::INTEGER, MIN(redeemed_at), MAX(redeemed_at)
  INTO v_amount, v_count, v_period_start, v_period_end
  FROM public.redemptions
  WHERE eatery_id = p_eatery_id
    AND status = 'completed'
    AND staff_tip_cents > 0
    AND tip_settlement_id IS NULL
    AND redeemed_at <= p_now;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'nothing_to_settle');
  END IF;

  INSERT INTO public.settlements (eatery_id, amount_cents, period_start, period_end, status, kind)
  VALUES (p_eatery_id, v_amount, v_period_start, v_period_end, 'processing', 'staff_tips')
  RETURNING id INTO v_settlement_id;

  UPDATE public.redemptions
  SET tip_settlement_id = v_settlement_id
  WHERE eatery_id = p_eatery_id
    AND status = 'completed'
    AND staff_tip_cents > 0
    AND tip_settlement_id IS NULL
    AND redeemed_at <= p_now;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'settlement_id', v_settlement_id,
    'amount_cents', v_amount,
    'meal_count', v_count,
    'stripe_connect_account_id', v_eatery.stripe_connect_account_id
  );
END;
$$;

-- Same rules as 0014; a failed staff-tip settlement releases its tips for the next settlement.
CREATE OR REPLACE FUNCTION public.mark_settlement_result(
  p_settlement_id UUID,
  p_status public.settlement_status,
  p_stripe_transfer_id TEXT DEFAULT NULL,
  p_stripe_payout_id TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current public.settlement_status;
BEGIN
  PERFORM pg_advisory_xact_lock(8242027);

  SELECT status INTO v_current FROM public.settlements WHERE id = p_settlement_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'settlement_not_found';
  END IF;

  IF v_current IN ('paid', 'failed') THEN
    IF v_current <> p_status THEN
      RAISE EXCEPTION 'settlement_already_finalised';
    END IF;
    UPDATE public.settlements
    SET stripe_transfer_id = COALESCE(stripe_transfer_id, p_stripe_transfer_id),
        stripe_payout_id = COALESCE(stripe_payout_id, p_stripe_payout_id)
    WHERE id = p_settlement_id;
    RETURN;
  END IF;

  UPDATE public.settlements
  SET
    status = p_status,
    stripe_transfer_id = COALESCE(p_stripe_transfer_id, stripe_transfer_id),
    stripe_payout_id = COALESCE(p_stripe_payout_id, stripe_payout_id)
  WHERE id = p_settlement_id;

  IF p_status = 'failed' THEN
    UPDATE public.redemptions SET settlement_id = NULL WHERE settlement_id = p_settlement_id;
    UPDATE public.redemptions SET tip_settlement_id = NULL WHERE tip_settlement_id = p_settlement_id;
  END IF;
END;
$$;

-- The meal settlement is unchanged except that it now names its kind explicitly.
CREATE OR REPLACE FUNCTION public.create_settlement(
  p_eatery_id UUID,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery public.eateries%ROWTYPE;
  v_amount INTEGER;
  v_period_start TIMESTAMPTZ;
  v_period_end TIMESTAMPTZ;
  v_settlement_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(8242027);

  SELECT * INTO v_eatery FROM public.eateries WHERE id = p_eatery_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'eatery_not_found');
  END IF;

  IF v_eatery.stripe_connect_account_id IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'payouts_not_connected');
  END IF;

  SELECT COALESCE(SUM(amount_cents), 0)::INTEGER, MIN(redeemed_at), MAX(redeemed_at)
  INTO v_amount, v_period_start, v_period_end
  FROM public.redemptions
  WHERE eatery_id = p_eatery_id
    AND status = 'completed'
    AND settlement_id IS NULL
    AND redeemed_at <= p_now;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'nothing_to_settle');
  END IF;

  INSERT INTO public.settlements (eatery_id, amount_cents, period_start, period_end, status, kind)
  VALUES (p_eatery_id, v_amount, v_period_start, v_period_end, 'processing', 'meals')
  RETURNING id INTO v_settlement_id;

  UPDATE public.redemptions
  SET settlement_id = v_settlement_id
  WHERE eatery_id = p_eatery_id
    AND status = 'completed'
    AND settlement_id IS NULL
    AND redeemed_at <= p_now;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'settlement_id', v_settlement_id,
    'amount_cents', v_amount,
    'stripe_connect_account_id', v_eatery.stripe_connect_account_id
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Refunds with a tip component
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_refund(
  p_contribution_id UUID,
  p_amount_cents BIGINT,
  p_reason TEXT,
  p_requested_by UUID,
  p_idempotency_ref TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_c public.contributions%ROWTYPE;
  v_existing public.refunds%ROWTYPE;
  v_used_principal BIGINT;
  v_used_fee BIGINT;
  v_used_tip BIGINT;
  v_remaining BIGINT;
  v_amount BIGINT;
  v_principal BIGINT;
  v_fee BIGINT;
  v_tip BIGINT;
  v_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  IF p_idempotency_ref IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.refunds WHERE idempotency_ref = p_idempotency_ref;
    IF FOUND THEN
      IF v_existing.contribution_id <> p_contribution_id
         OR (p_amount_cents IS NOT NULL AND v_existing.amount_cents <> p_amount_cents) THEN
        RETURN jsonb_build_object('ok', FALSE, 'error_code', 'idempotency_key_reused');
      END IF;
      RETURN jsonb_build_object(
        'ok', TRUE, 'replay', TRUE, 'refund_id', v_existing.id, 'status', v_existing.status,
        'amount_cents', v_existing.amount_cents, 'principal_cents', v_existing.principal_cents,
        'fee_cents', v_existing.fee_cents, 'tip_cents', v_existing.tip_cents,
        'stripe_refund_id', v_existing.stripe_refund_id,
        'payment_intent_id', (SELECT stripe_payment_intent_id FROM public.contributions WHERE id = v_existing.contribution_id)
      );
    END IF;
  END IF;

  SELECT * INTO v_c FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'not_found');
  END IF;
  IF v_c.stripe_payment_intent_id IS NULL OR v_c.status NOT IN ('completed', 'refunded') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'not_refundable');
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes WHERE contribution_id = p_contribution_id AND status = 'open') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'disputed');
  END IF;

  SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_used_principal, v_used_fee, v_used_tip
  FROM public.contribution_allocated(p_contribution_id) a;

  v_remaining := (v_c.amount_cents - v_used_principal) + (v_c.operational_fee_cents - v_used_fee)
                 + (v_c.tip_cents - v_used_tip);
  IF v_remaining <= 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'nothing_to_refund');
  END IF;

  v_amount := COALESCE(p_amount_cents, v_remaining);
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_amount');
  END IF;
  IF v_amount > v_remaining THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'exceeds_remaining', 'remaining_cents', v_remaining);
  END IF;

  SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_principal, v_fee, v_tip
  FROM public.allocate_payment_components(
    v_c.amount_cents, v_c.operational_fee_cents, v_c.tip_cents, v_used_principal, v_used_fee, v_used_tip, v_amount
  ) a;

  INSERT INTO public.refunds (
    contribution_id, source, status, amount_cents, principal_cents, fee_cents, tip_cents,
    reason, requested_by, idempotency_ref
  ) VALUES (
    p_contribution_id, 'admin', 'requested', v_amount, v_principal, v_fee, v_tip,
    p_reason, p_requested_by, p_idempotency_ref
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'ok', TRUE, 'replay', FALSE, 'refund_id', v_id, 'status', 'requested',
    'amount_cents', v_amount, 'principal_cents', v_principal, 'fee_cents', v_fee, 'tip_cents', v_tip,
    'stripe_refund_id', NULL, 'payment_intent_id', v_c.stripe_payment_intent_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_refund(
  p_contribution_id UUID,
  p_stripe_refund_id TEXT,
  p_amount_cents BIGINT,
  p_internal_refund_id UUID DEFAULT NULL,
  p_provider_status TEXT DEFAULT 'succeeded'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_c public.contributions%ROWTYPE;
  v_refund public.refunds%ROWTYPE;
  v_used_principal BIGINT;
  v_used_fee BIGINT;
  v_used_tip BIGINT;
  v_principal BIGINT;
  v_fee BIGINT;
  v_tip BIGINT;
  v_pool_before BIGINT;
  v_tip_pool_before BIGINT;
  v_recovery BIGINT;
  v_tip_recovery BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'refund_amount_must_be_positive';
  END IF;
  IF p_provider_status NOT IN ('pending', 'succeeded') THEN
    RAISE EXCEPTION 'unsupported_provider_status';
  END IF;

  SELECT * INTO v_c FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contribution_not_found';
  END IF;
  IF v_c.status NOT IN ('completed', 'refunded') THEN
    RAISE EXCEPTION 'contribution_not_completed';
  END IF;

  SELECT * INTO v_refund FROM public.refunds
  WHERE stripe_refund_id = p_stripe_refund_id
     OR (p_internal_refund_id IS NOT NULL AND id = p_internal_refund_id)
  ORDER BY (stripe_refund_id = p_stripe_refund_id) DESC NULLS LAST
  LIMIT 1;

  IF FOUND THEN
    IF v_refund.contribution_id <> p_contribution_id OR v_refund.amount_cents <> p_amount_cents THEN
      RAISE EXCEPTION 'refund_record_mismatch';
    END IF;
    IF v_refund.status = 'succeeded' THEN
      RETURN;
    END IF;
    IF v_refund.status IN ('failed', 'canceled') AND p_provider_status = 'pending' THEN
      RETURN;
    END IF;
    UPDATE public.refunds
    SET stripe_refund_id = COALESCE(stripe_refund_id, p_stripe_refund_id)
    WHERE id = v_refund.id
    RETURNING * INTO v_refund;
  ELSE
    -- A refund created outside this app (e.g. in the Stripe dashboard): allocate it now.
    SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_used_principal, v_used_fee, v_used_tip
    FROM public.contribution_allocated(p_contribution_id) a;

    IF p_amount_cents > (v_c.amount_cents - v_used_principal) + (v_c.operational_fee_cents - v_used_fee)
                       + (v_c.tip_cents - v_used_tip) THEN
      RAISE EXCEPTION 'refund_exceeds_unrefunded_amount';
    END IF;

    SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_principal, v_fee, v_tip
    FROM public.allocate_payment_components(
      v_c.amount_cents, v_c.operational_fee_cents, v_c.tip_cents, v_used_principal, v_used_fee, v_used_tip, p_amount_cents
    ) a;

    INSERT INTO public.refunds (
      contribution_id, source, status, amount_cents, principal_cents, fee_cents, tip_cents,
      reason, stripe_refund_id
    ) VALUES (
      p_contribution_id, 'external', 'pending', p_amount_cents, v_principal, v_fee, v_tip,
      'created outside the app', p_stripe_refund_id
    )
    RETURNING * INTO v_refund;
  END IF;

  IF p_provider_status = 'pending' THEN
    UPDATE public.refunds
    SET status = 'pending'
    WHERE id = v_refund.id AND status IN ('requested', 'pending');
    RETURN;
  END IF;

  -- Succeeded: this is the only place a refund hits the ledgers.
  v_pool_before := public.get_pool_balance();
  v_recovery := GREATEST(0, v_refund.principal_cents - GREATEST(v_pool_before, 0));
  v_tip_pool_before := public.get_tip_pool_balance();
  v_tip_recovery := GREATEST(0, v_refund.tip_cents - GREATEST(v_tip_pool_before, 0));

  IF v_refund.principal_cents > 0 THEN
    INSERT INTO public.pool_ledger (
      entry_type, amount_cents, contribution_id, reference_key, metadata
    ) VALUES (
      'refund', -v_refund.principal_cents, p_contribution_id,
      'stripe-refund:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id, 'refund_id', v_refund.id,
                         'component', 'principal', 'total_refund_cents', v_refund.amount_cents)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_refund.fee_cents > 0 THEN
    INSERT INTO public.operations_ledger (
      entry_type, amount_cents, contribution_id, refund_id, reference_key, metadata
    ) VALUES (
      'fee_refund', -v_refund.fee_cents, p_contribution_id, v_refund.id,
      'stripe-refund-fee:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id, 'component', 'operational_fee')
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_refund.tip_cents > 0 THEN
    INSERT INTO public.tip_ledger (
      entry_type, amount_cents, contribution_id, refund_id, reference_key, metadata
    ) VALUES (
      'tip_refund', -v_refund.tip_cents, p_contribution_id, v_refund.id,
      'stripe-refund-tip:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id, 'component', 'tip')
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  UPDATE public.contributions
  SET
    refunded_amount_cents = refunded_amount_cents + v_refund.principal_cents,
    fee_refunded_cents = fee_refunded_cents + v_refund.fee_cents,
    tip_refunded_cents = tip_refunded_cents + v_refund.tip_cents,
    status = CASE
      WHEN refunded_amount_cents + v_refund.principal_cents >= amount_cents
       AND fee_refunded_cents + v_refund.fee_cents >= operational_fee_cents
       AND tip_refunded_cents + v_refund.tip_cents >= tip_cents
        THEN 'refunded'::public.contribution_status
      ELSE 'completed'::public.contribution_status
    END
  WHERE id = p_contribution_id;

  UPDATE public.refunds
  SET status = 'succeeded',
      completed_at = now(),
      recovery_obligation_cents = v_recovery,
      tip_recovery_obligation_cents = v_tip_recovery,
      failure_code = NULL,
      failure_detail = NULL
  WHERE id = v_refund.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_refund_reversal(
  p_stripe_refund_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  SELECT * INTO v_refund FROM public.refunds WHERE stripe_refund_id = p_stripe_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_refund.status IN ('requested', 'pending') THEN
    UPDATE public.refunds SET status = 'failed', failure_code = 'provider_failed' WHERE id = v_refund.id;
    RETURN;
  END IF;

  IF v_refund.status <> 'succeeded' OR v_refund.reversed_at IS NOT NULL THEN
    RETURN;
  END IF;

  IF v_refund.principal_cents > 0 THEN
    INSERT INTO public.pool_ledger (
      entry_type, amount_cents, contribution_id, reference_key, metadata
    ) VALUES (
      'refund_reversal', v_refund.principal_cents, v_refund.contribution_id,
      'stripe-refund-reversal:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id, 'refund_id', v_refund.id)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_refund.fee_cents > 0 THEN
    INSERT INTO public.operations_ledger (
      entry_type, amount_cents, contribution_id, refund_id, reference_key, metadata
    ) VALUES (
      'fee_refund_reversal', v_refund.fee_cents, v_refund.contribution_id, v_refund.id,
      'stripe-refund-fee-reversal:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_refund.tip_cents > 0 THEN
    INSERT INTO public.tip_ledger (
      entry_type, amount_cents, contribution_id, refund_id, reference_key, metadata
    ) VALUES (
      'tip_refund_reversal', v_refund.tip_cents, v_refund.contribution_id, v_refund.id,
      'stripe-refund-tip-reversal:' || p_stripe_refund_id,
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id)
    )
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  UPDATE public.contributions
  SET refunded_amount_cents = GREATEST(0, refunded_amount_cents - v_refund.principal_cents),
      fee_refunded_cents = GREATEST(0, fee_refunded_cents - v_refund.fee_cents),
      tip_refunded_cents = GREATEST(0, tip_refunded_cents - v_refund.tip_cents),
      status = 'completed'
  WHERE id = v_refund.contribution_id;

  UPDATE public.refunds
  SET status = 'failed', reversed_at = now(), failure_code = 'provider_reversed'
  WHERE id = v_refund.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Disputes with a tip component
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_dispute_opened(
  p_contribution_id UUID,
  p_stripe_dispute_id TEXT,
  p_amount_cents BIGINT,
  p_reason TEXT,
  p_stripe_status TEXT,
  p_dispute_fee_cents INTEGER DEFAULT 0
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_c public.contributions%ROWTYPE;
  v_dispute public.disputes%ROWTYPE;
  v_used_principal BIGINT;
  v_used_fee BIGINT;
  v_used_tip BIGINT;
  v_remaining BIGINT;
  v_allocated BIGINT;
  v_principal BIGINT;
  v_fee BIGINT;
  v_tip BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'dispute_amount_invalid';
  END IF;

  SELECT * INTO v_c FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'contribution_not_found';
  END IF;
  IF v_c.status NOT IN ('completed', 'refunded') THEN
    RAISE EXCEPTION 'contribution_not_completed';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE stripe_dispute_id = p_stripe_dispute_id;
  IF NOT FOUND THEN
    SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_used_principal, v_used_fee, v_used_tip
    FROM public.contribution_allocated(p_contribution_id) a;
    v_remaining := (v_c.amount_cents - v_used_principal) + (v_c.operational_fee_cents - v_used_fee)
                   + (v_c.tip_cents - v_used_tip);
    v_allocated := LEAST(p_amount_cents, v_remaining);

    IF v_allocated > 0 THEN
      SELECT a.principal_cents, a.fee_cents, a.tip_cents INTO v_principal, v_fee, v_tip
      FROM public.allocate_payment_components(
        v_c.amount_cents, v_c.operational_fee_cents, v_c.tip_cents, v_used_principal, v_used_fee, v_used_tip, v_allocated
      ) a;
    ELSE
      v_principal := 0;
      v_fee := 0;
      v_tip := 0;
    END IF;

    INSERT INTO public.disputes (
      contribution_id, stripe_dispute_id, status, amount_cents, principal_cents, fee_cents, tip_cents, reason, stripe_status
    ) VALUES (
      p_contribution_id, p_stripe_dispute_id, 'open', p_amount_cents, v_principal, v_fee, v_tip, p_reason, p_stripe_status
    )
    RETURNING * INTO v_dispute;
  ELSE
    UPDATE public.disputes SET stripe_status = p_stripe_status
    WHERE id = v_dispute.id AND status = 'open';
  END IF;

  PERFORM public.record_dispute_fee(v_dispute, p_dispute_fee_cents);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_dispute_closed(
  p_stripe_dispute_id TEXT,
  p_outcome TEXT,
  p_dispute_fee_cents INTEGER DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dispute public.disputes%ROWTYPE;
  v_pool_before BIGINT;
  v_tip_pool_before BIGINT;
  v_recovery BIGINT;
  v_tip_recovery BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8242026);

  IF p_outcome NOT IN ('won', 'lost') THEN
    RAISE EXCEPTION 'unsupported_dispute_outcome';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE stripe_dispute_id = p_stripe_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dispute_not_found';
  END IF;

  PERFORM 1 FROM public.contributions WHERE id = v_dispute.contribution_id FOR UPDATE;

  IF p_dispute_fee_cents IS NOT NULL THEN
    PERFORM public.record_dispute_fee(v_dispute, p_dispute_fee_cents);
  END IF;

  IF v_dispute.status <> 'open' THEN
    RETURN;
  END IF;

  IF p_outcome = 'won' THEN
    UPDATE public.disputes SET status = 'won', closed_at = now() WHERE id = v_dispute.id;
    RETURN;
  END IF;

  -- Lost: the bank took the money back. Book it like a forced refund, but tagged as a chargeback.
  v_pool_before := public.get_pool_balance();
  v_recovery := GREATEST(0, v_dispute.principal_cents - GREATEST(v_pool_before, 0));
  v_tip_pool_before := public.get_tip_pool_balance();
  v_tip_recovery := GREATEST(0, v_dispute.tip_cents - GREATEST(v_tip_pool_before, 0));

  IF v_dispute.principal_cents > 0 THEN
    INSERT INTO public.pool_ledger (entry_type, amount_cents, contribution_id, reference_key, metadata)
    VALUES ('refund', -v_dispute.principal_cents, v_dispute.contribution_id,
            'stripe-dispute-loss:' || p_stripe_dispute_id,
            jsonb_build_object('kind', 'chargeback', 'stripe_dispute_id', p_stripe_dispute_id, 'dispute_id', v_dispute.id))
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_dispute.fee_cents > 0 THEN
    INSERT INTO public.operations_ledger (entry_type, amount_cents, contribution_id, dispute_id, reference_key, metadata)
    VALUES ('fee_refund', -v_dispute.fee_cents, v_dispute.contribution_id, v_dispute.id,
            'stripe-dispute-loss-fee:' || p_stripe_dispute_id,
            jsonb_build_object('kind', 'chargeback', 'stripe_dispute_id', p_stripe_dispute_id))
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  IF v_dispute.tip_cents > 0 THEN
    INSERT INTO public.tip_ledger (entry_type, amount_cents, contribution_id, dispute_id, reference_key, metadata)
    VALUES ('tip_refund', -v_dispute.tip_cents, v_dispute.contribution_id, v_dispute.id,
            'stripe-dispute-loss-tip:' || p_stripe_dispute_id,
            jsonb_build_object('kind', 'chargeback', 'stripe_dispute_id', p_stripe_dispute_id))
    ON CONFLICT (reference_key) WHERE reference_key IS NOT NULL DO NOTHING;
  END IF;

  UPDATE public.contributions
  SET refunded_amount_cents = refunded_amount_cents + v_dispute.principal_cents,
      fee_refunded_cents = fee_refunded_cents + v_dispute.fee_cents,
      tip_refunded_cents = tip_refunded_cents + v_dispute.tip_cents,
      status = CASE
        WHEN refunded_amount_cents + v_dispute.principal_cents >= amount_cents
         AND fee_refunded_cents + v_dispute.fee_cents >= operational_fee_cents
         AND tip_refunded_cents + v_dispute.tip_cents >= tip_cents
          THEN 'refunded'::public.contribution_status
        ELSE 'completed'::public.contribution_status
      END
  WHERE id = v_dispute.contribution_id;

  UPDATE public.disputes
  SET status = 'lost', closed_at = now(), recovery_obligation_cents = v_recovery,
      tip_recovery_obligation_cents = v_tip_recovery
  WHERE id = v_dispute.id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Reporting and reconciliation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_principal_credited BIGINT;
  v_principal_refunded BIGINT;
  v_fees_charged BIGINT;
  v_fees_refunded BIGINT;
  v_processor BIGINT;
  v_dispute_fees BIGINT;
  v_net BIGINT;
  v_tips_credited BIGINT;
  v_tips_refunded BIGINT;
  v_tips_drawn BIGINT;
  v_meal_recovery BIGINT;
  v_tip_recovery BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'credit'), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type = 'refund'), 0)
         - COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'refund_reversal'), 0)
  INTO v_principal_credited, v_principal_refunded
  FROM public.pool_ledger;

  SELECT COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'fee_charge'), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type = 'fee_refund'), 0)
         - COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'fee_refund_reversal'), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type IN ('processor_fee', 'processor_fee_reversal')), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type IN ('dispute_fee', 'dispute_fee_reversal')), 0),
         COALESCE(SUM(amount_cents), 0)
  INTO v_fees_charged, v_fees_refunded, v_processor, v_dispute_fees, v_net
  FROM public.operations_ledger;

  SELECT COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'tip_credit'), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type = 'tip_refund'), 0)
         - COALESCE(SUM(amount_cents) FILTER (WHERE entry_type = 'tip_refund_reversal'), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type = 'tip_draw'), 0)
  INTO v_tips_credited, v_tips_refunded, v_tips_drawn
  FROM public.tip_ledger;

  v_meal_recovery := COALESCE((SELECT SUM(recovery_obligation_cents) FROM public.refunds WHERE status = 'succeeded'), 0)
                     + COALESCE((SELECT SUM(recovery_obligation_cents) FROM public.disputes WHERE status = 'lost'), 0);
  v_tip_recovery := COALESCE((SELECT SUM(tip_recovery_obligation_cents) FROM public.refunds WHERE status = 'succeeded'), 0)
                    + COALESCE((SELECT SUM(tip_recovery_obligation_cents) FROM public.disputes WHERE status = 'lost'), 0);

  RETURN jsonb_build_object(
    'principal_credited_cents', v_principal_credited,
    'principal_refunded_cents', v_principal_refunded,
    'net_principal_cents', v_principal_credited - v_principal_refunded,
    'chargeback_principal_cents', COALESCE((SELECT SUM(principal_cents) FROM public.disputes WHERE status = 'lost'), 0),
    'fees_charged_cents', v_fees_charged,
    'fees_refunded_cents', v_fees_refunded,
    'net_fees_retained_cents', v_fees_charged - v_fees_refunded,
    'processor_fees_cents', v_processor,
    'dispute_fees_cents', v_dispute_fees,
    'net_operational_revenue_cents', v_net,
    'pool_balance_cents', public.get_pool_balance(),
    'redeemed_value_cents', COALESCE((SELECT SUM(amount_cents) FROM public.redemptions WHERE status = 'completed'), 0),
    'settlements_paid_cents', COALESCE((SELECT SUM(amount_cents) FROM public.settlements WHERE kind = 'meals' AND status = 'paid'), 0),
    'settlements_pending_cents', COALESCE((SELECT SUM(amount_cents) FROM public.settlements WHERE kind = 'meals' AND status IN ('pending', 'processing')), 0),
    'tips_credited_cents', v_tips_credited,
    'tips_refunded_cents', v_tips_refunded,
    'net_tips_cents', v_tips_credited - v_tips_refunded,
    'chargeback_tip_cents', COALESCE((SELECT SUM(tip_cents) FROM public.disputes WHERE status = 'lost'), 0),
    'tip_pool_balance_cents', public.get_tip_pool_balance(),
    'staff_tips_drawn_cents', v_tips_drawn,
    'staff_tip_draws_full_count', (SELECT COUNT(*) FROM public.redemptions WHERE status = 'completed' AND staff_tip_status = 'full'),
    'staff_tip_draws_partial_count', (SELECT COUNT(*) FROM public.redemptions WHERE status = 'completed' AND staff_tip_status = 'partial'),
    'staff_tip_draws_none_count', (SELECT COUNT(*) FROM public.redemptions WHERE status = 'completed' AND staff_tip_status = 'none'),
    'staff_tips_paid_cents', COALESCE((SELECT SUM(amount_cents) FROM public.settlements WHERE kind = 'staff_tips' AND status = 'paid'), 0),
    'staff_tips_pending_cents', COALESCE((SELECT SUM(amount_cents) FROM public.settlements WHERE kind = 'staff_tips' AND status IN ('pending', 'processing')), 0),
    'staff_tips_unsettled_cents', COALESCE((SELECT SUM(staff_tip_cents) FROM public.redemptions WHERE status = 'completed' AND tip_settlement_id IS NULL), 0),
    'pending_contributions_count', (SELECT COUNT(*) FROM public.contributions WHERE status = 'pending'),
    'pending_contributions_total_cents', COALESCE((SELECT SUM(total_charged_cents) FROM public.contributions WHERE status = 'pending'), 0),
    'refunds_requested_count', (SELECT COUNT(*) FROM public.refunds WHERE status = 'requested'),
    'refunds_pending_count', (SELECT COUNT(*) FROM public.refunds WHERE status = 'pending'),
    'refunds_succeeded_count', (SELECT COUNT(*) FROM public.refunds WHERE status = 'succeeded'),
    'refunds_failed_count', (SELECT COUNT(*) FROM public.refunds WHERE status = 'failed'),
    'outstanding_recovery_cents', v_meal_recovery + v_tip_recovery,
    'outstanding_meal_recovery_cents', v_meal_recovery,
    'outstanding_tip_recovery_cents', v_tip_recovery,
    'disputes_open_count', (SELECT COUNT(*) FROM public.disputes WHERE status = 'open'),
    'disputes_open_principal_cents', COALESCE((SELECT SUM(principal_cents) FROM public.disputes WHERE status = 'open'), 0),
    'disputes_open_fee_cents', COALESCE((SELECT SUM(fee_cents) FROM public.disputes WHERE status = 'open'), 0),
    'disputes_open_tip_cents', COALESCE((SELECT SUM(tip_cents) FROM public.disputes WHERE status = 'open'), 0)
  );
END;
$$;

-- Whether the tip pool is draining or piling up, so the tip rate can be adjusted before money is
-- stranded. Demand is what the current setting would draw for the recent redemption rate.
-- p_meal_value_cents is the current meal value (passed in by the app).
CREATE FUNCTION public.staff_tip_runway(
  p_meal_value_cents INTEGER,
  p_window_days INTEGER DEFAULT 30,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days INTEGER := GREATEST(7, LEAST(COALESCE(p_window_days, 30), 365));
  v_since TIMESTAMPTZ := p_now - make_interval(days => GREATEST(7, LEAST(COALESCE(p_window_days, 30), 365)));
  v_rate INTEGER;
  v_min INTEGER;
  v_target INTEGER;
  v_redemptions BIGINT;
  v_partial BIGINT;
  v_none BIGINT;
  v_inflow BIGINT;
  v_drawn BIGINT;
  v_balance BIGINT;
  v_daily_demand NUMERIC;
BEGIN
  SELECT s.rate_bps, s.min_cents INTO v_rate, v_min FROM public.current_staff_tip_setting(p_now) s;
  v_target := COALESCE(public.staff_tip_target_cents(p_meal_value_cents, v_rate, v_min), 0);

  SELECT COUNT(*),
         COUNT(*) FILTER (WHERE staff_tip_status = 'partial'),
         COUNT(*) FILTER (WHERE staff_tip_status = 'none')
  INTO v_redemptions, v_partial, v_none
  FROM public.redemptions
  WHERE status = 'completed' AND redeemed_at > v_since AND redeemed_at <= p_now;

  SELECT COALESCE(SUM(amount_cents) FILTER (WHERE entry_type IN ('tip_credit', 'tip_refund', 'tip_refund_reversal')), 0),
         COALESCE(-SUM(amount_cents) FILTER (WHERE entry_type = 'tip_draw'), 0)
  INTO v_inflow, v_drawn
  FROM public.tip_ledger
  WHERE created_at > v_since AND created_at <= p_now;

  v_balance := COALESCE((SELECT SUM(amount_cents) FROM public.tip_ledger), 0);
  v_daily_demand := (v_redemptions::NUMERIC * v_target) / v_days;

  RETURN jsonb_build_object(
    'window_days', v_days,
    'balance_cents', v_balance,
    'target_per_meal_cents', v_target,
    'rate_bps', COALESCE(v_rate, 0),
    'min_cents', COALESCE(v_min, 0),
    'redemptions_in_window', v_redemptions,
    'partial_draws_in_window', v_partial,
    'empty_draws_in_window', v_none,
    'redemptions_per_day', ROUND(v_redemptions::NUMERIC / v_days, 2),
    'daily_demand_cents', ROUND(v_daily_demand),
    'daily_inflow_cents', ROUND(v_inflow::NUMERIC / v_days),
    'daily_drawn_cents', ROUND(v_drawn::NUMERIC / v_days),
    'runway_days', CASE WHEN v_daily_demand > 0 THEN ROUND(GREATEST(v_balance, 0) / v_daily_demand, 1) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_reconciliation()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issues JSONB := '[]'::JSONB;
  v_row RECORD;
BEGIN
  FOR v_row IN
    SELECT c.id, c.amount_cents, COALESCE(l.credited, 0) AS credited
    FROM public.contributions c
    LEFT JOIN (
      SELECT contribution_id, SUM(amount_cents) AS credited FROM public.pool_ledger
      WHERE entry_type = 'credit' GROUP BY contribution_id
    ) l ON l.contribution_id = c.id
    WHERE (c.status IN ('completed', 'refunded') AND COALESCE(l.credited, 0) <> c.amount_cents)
       OR (c.status IN ('pending', 'failed') AND COALESCE(l.credited, 0) <> 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'principal_credit', 'contribution_id', v_row.id,
      'expected_cents', v_row.amount_cents, 'ledger_cents', v_row.credited);
  END LOOP;

  FOR v_row IN
    SELECT c.id, c.operational_fee_cents, COALESCE(l.charged, 0) AS charged
    FROM public.contributions c
    LEFT JOIN (
      SELECT contribution_id, SUM(amount_cents) AS charged FROM public.operations_ledger
      WHERE entry_type = 'fee_charge' GROUP BY contribution_id
    ) l ON l.contribution_id = c.id
    WHERE (c.status IN ('completed', 'refunded') AND COALESCE(l.charged, 0) <> c.operational_fee_cents)
       OR (c.status IN ('pending', 'failed') AND COALESCE(l.charged, 0) <> 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'fee_charge', 'contribution_id', v_row.id,
      'expected_cents', v_row.operational_fee_cents, 'ledger_cents', v_row.charged);
  END LOOP;

  FOR v_row IN
    SELECT c.id, c.tip_cents, COALESCE(l.credited, 0) AS credited
    FROM public.contributions c
    LEFT JOIN (
      SELECT contribution_id, SUM(amount_cents) AS credited FROM public.tip_ledger
      WHERE entry_type = 'tip_credit' GROUP BY contribution_id
    ) l ON l.contribution_id = c.id
    WHERE (c.status IN ('completed', 'refunded') AND COALESCE(l.credited, 0) <> c.tip_cents)
       OR (c.status IN ('pending', 'failed') AND COALESCE(l.credited, 0) <> 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'tip_credit', 'contribution_id', v_row.id,
      'expected_cents', v_row.tip_cents, 'ledger_cents', v_row.credited);
  END LOOP;

  FOR v_row IN
    SELECT c.id, c.refunded_amount_cents,
           COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'refund_reversal'), 0) AS ledger_refunded
    FROM public.contributions c
    LEFT JOIN public.pool_ledger l ON l.contribution_id = c.id
    GROUP BY c.id, c.refunded_amount_cents
    HAVING c.refunded_amount_cents <> COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'refund_reversal'), 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'principal_refunded', 'contribution_id', v_row.id,
      'expected_cents', v_row.refunded_amount_cents, 'ledger_cents', v_row.ledger_refunded);
  END LOOP;

  FOR v_row IN
    SELECT c.id, c.fee_refunded_cents,
           COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'fee_refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'fee_refund_reversal'), 0) AS ledger_refunded
    FROM public.contributions c
    LEFT JOIN public.operations_ledger l ON l.contribution_id = c.id
    GROUP BY c.id, c.fee_refunded_cents
    HAVING c.fee_refunded_cents <> COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'fee_refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'fee_refund_reversal'), 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'fee_refunded', 'contribution_id', v_row.id,
      'expected_cents', v_row.fee_refunded_cents, 'ledger_cents', v_row.ledger_refunded);
  END LOOP;

  FOR v_row IN
    SELECT c.id, c.tip_refunded_cents,
           COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'tip_refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'tip_refund_reversal'), 0) AS ledger_refunded
    FROM public.contributions c
    LEFT JOIN public.tip_ledger l ON l.contribution_id = c.id
    GROUP BY c.id, c.tip_refunded_cents
    HAVING c.tip_refunded_cents <> COALESCE(-SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'tip_refund'), 0)
             - COALESCE(SUM(l.amount_cents) FILTER (WHERE l.entry_type = 'tip_refund_reversal'), 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'tip_refunded', 'contribution_id', v_row.id,
      'expected_cents', v_row.tip_refunded_cents, 'ledger_cents', v_row.ledger_refunded);
  END LOOP;

  FOR v_row IN
    SELECT r.id, r.staff_tip_cents, COALESCE(-SUM(l.amount_cents), 0) AS drawn
    FROM public.redemptions r
    LEFT JOIN public.tip_ledger l ON l.redemption_id = r.id AND l.entry_type = 'tip_draw'
    GROUP BY r.id, r.staff_tip_cents
    HAVING r.staff_tip_cents <> COALESCE(-SUM(l.amount_cents), 0)
  LOOP
    v_issues := v_issues || jsonb_build_object('check', 'staff_tip_draw', 'redemption_id', v_row.id,
      'expected_cents', v_row.staff_tip_cents, 'ledger_cents', v_row.drawn);
  END LOOP;

  RETURN jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues);
END;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service role only, like the rest of the money functions
-- ---------------------------------------------------------------------------
ALTER TABLE public.staff_tip_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tip_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_tip_settings, public.tip_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_tip_settings, public.tip_ledger TO service_role;

GRANT EXECUTE ON FUNCTION public.staff_tip_target_cents(BIGINT, INTEGER, INTEGER) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_staff_tip_setting(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_staff_tip_setting(INTEGER, INTEGER, TIMESTAMPTZ, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_tip_pool_balance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.allocate_payment_components(BIGINT, BIGINT, BIGINT, BIGINT, BIGINT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.contribution_allocated(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_contribution(UUID, INTEGER, BOOLEAN, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_staff_tip_settlement(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_tip_runway(INTEGER, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.current_staff_tip_setting(TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_staff_tip_setting(INTEGER, INTEGER, TIMESTAMPTZ, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_tip_pool_balance() TO service_role;
GRANT EXECUTE ON FUNCTION public.allocate_payment_components(BIGINT, BIGINT, BIGINT, BIGINT, BIGINT, BIGINT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.contribution_allocated(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_contribution(UUID, INTEGER, BOOLEAN, TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_staff_tip_settlement(UUID, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_tip_runway(INTEGER, INTEGER, TIMESTAMPTZ) TO service_role;
