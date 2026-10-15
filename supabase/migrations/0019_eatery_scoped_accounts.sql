-- Eatery-scoped accounts, per-eatery daily meal limits and per-eatery reporting.
--
-- * Every eatery account (eatery_admin or eatery staff) belongs to exactly one eatery through
--   users.eatery_id. Owner admins and students never have one. Once set, an account's eatery can
--   never change: an account cannot be moved to another eatery.
-- * Eatery admins manage staff only through attach_eatery_staff / set_eatery_staff_active. Both
--   derive the eatery from the ACTING eatery admin's own row, never from request input, and only
--   ever create or touch role 'eatery' (staff) accounts. They cannot create admins or eatery admins.
-- * Each eatery has a daily meal limit (0 pauses participation) that its eatery admin sets at or
--   below a ceiling the owner admin sets.
-- * eateries.owner_user_id is kept for history but no longer decides access; it becomes nullable so
--   an eatery can be created before its first eatery admin account.

-- ---------------------------------------------------------------------------
-- Accounts belong to one eatery
-- ---------------------------------------------------------------------------
ALTER TABLE public.users ADD COLUMN eatery_id UUID REFERENCES public.eateries (id);
CREATE INDEX users_eatery_id_idx ON public.users (eatery_id);

-- Existing eatery accounts are the people who set up their eatery and its payouts: they become
-- that eatery's admin.
UPDATE public.users u
SET eatery_id = e.id, role = 'eatery_admin'
FROM public.eateries e
WHERE e.owner_user_id = u.id
  AND u.role = 'eatery';

-- Fails loudly (and the migration rolls back) if an eatery account exists that owns no eatery.
ALTER TABLE public.users
  ADD CONSTRAINT users_eatery_scope_check
  CHECK ((role IN ('eatery', 'eatery_admin')) = (eatery_id IS NOT NULL));

CREATE FUNCTION public.users_eatery_scope_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.eatery_id IS NOT NULL AND NEW.eatery_id IS DISTINCT FROM OLD.eatery_id THEN
    RAISE EXCEPTION 'an account cannot be moved to a different eatery';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_eatery_scope_guard
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_eatery_scope_guard();

ALTER TABLE public.eateries ALTER COLUMN owner_user_id DROP NOT NULL;

-- ---------------------------------------------------------------------------
-- Per-eatery daily meal limit (0 = paused) under an owner-set ceiling
-- ---------------------------------------------------------------------------
ALTER TABLE public.eateries
  ADD COLUMN meal_limit_ceiling INTEGER NOT NULL DEFAULT 200 CHECK (meal_limit_ceiling BETWEEN 0 AND 10000),
  ADD COLUMN daily_meal_limit INTEGER NOT NULL DEFAULT 200,
  ADD CONSTRAINT eateries_daily_meal_limit_check CHECK (daily_meal_limit BETWEEN 0 AND meal_limit_ceiling);

-- Paused eateries are not shown as participating.
CREATE OR REPLACE VIEW public.public_eateries AS
SELECT name, slug, island, address
FROM public.eateries
WHERE is_active = TRUE
  AND daily_meal_limit > 0;

ALTER VIEW public.public_eateries SET (security_invoker = false);
GRANT SELECT ON public.public_eateries TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Which eatery the signed-in account belongs to (for row-level security)
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.current_user_eatery_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT eatery_id FROM public.users
  WHERE id = auth.uid() AND is_active = TRUE AND role IN ('eatery', 'eatery_admin')
$$;

REVOKE ALL ON FUNCTION public.current_user_eatery_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_eatery_id() TO authenticated, service_role;

DROP POLICY eateries_select_own ON public.eateries;
CREATE POLICY eateries_select_own
  ON public.eateries
  FOR SELECT
  TO authenticated
  USING (id = public.current_user_eatery_id());

-- Redemptions stay student-only for clients (0007); eatery pages read them on the server.

DROP POLICY settlements_select_own_eatery ON public.settlements;
CREATE POLICY settlements_select_own_eatery
  ON public.settlements
  FOR SELECT
  TO authenticated
  USING (eatery_id = public.current_user_eatery_id());

-- ---------------------------------------------------------------------------
-- Eatery admin actions. The eatery always comes from the acting eatery admin's own account.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.eatery_admin_scope(p_actor UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.eatery_id
  FROM public.users u
  JOIN public.eateries e ON e.id = u.eatery_id
  WHERE u.id = p_actor AND u.role = 'eatery_admin' AND u.is_active = TRUE
$$;

-- Gives a just-created sign-in account a staff profile at the eatery admin's own eatery.
CREATE FUNCTION public.attach_eatery_staff(
  p_actor UUID,
  p_user_id UUID,
  p_display_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery UUID := public.eatery_admin_scope(p_actor);
BEGIN
  IF v_eatery IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'forbidden');
  END IF;
  IF p_display_name IS NULL OR char_length(btrim(p_display_name)) NOT BETWEEN 2 AND 120 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_name');
  END IF;
  -- Never take over an account that already has a profile.
  IF EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'user_exists');
  END IF;

  INSERT INTO public.users (id, role, display_name, public_alias, eatery_id, is_active)
  VALUES (p_user_id, 'eatery', btrim(p_display_name), btrim(p_display_name), v_eatery, TRUE);

  RETURN jsonb_build_object('ok', TRUE, 'user_id', p_user_id, 'eatery_id', v_eatery);
END;
$$;

-- Activates or deactivates one of the eatery admin's own staff accounts. Anything else, including
-- other eatery admins, the actor themself and accounts at other eateries, reads as not found.
CREATE FUNCTION public.set_eatery_staff_active(
  p_actor UUID,
  p_target UUID,
  p_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery UUID := public.eatery_admin_scope(p_actor);
BEGIN
  IF v_eatery IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'forbidden');
  END IF;
  IF p_active IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_request');
  END IF;

  UPDATE public.users
  SET is_active = p_active, updated_at = now()
  WHERE id = p_target
    AND id <> p_actor
    AND role = 'eatery'
    AND eatery_id = v_eatery;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'not_found');
  END IF;
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- The eatery admin sets their own eatery's daily meal limit, from 0 (paused) up to the ceiling.
CREATE FUNCTION public.set_eatery_daily_limit(p_actor UUID, p_limit INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery UUID := public.eatery_admin_scope(p_actor);
  v_ceiling INTEGER;
BEGIN
  IF v_eatery IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'forbidden');
  END IF;
  SELECT meal_limit_ceiling INTO v_ceiling FROM public.eateries WHERE id = v_eatery FOR UPDATE;
  IF p_limit IS NULL OR p_limit < 0 OR p_limit > v_ceiling THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'out_of_range', 'ceiling', v_ceiling);
  END IF;
  UPDATE public.eateries SET daily_meal_limit = p_limit WHERE id = v_eatery;
  RETURN jsonb_build_object('ok', TRUE, 'daily_meal_limit', p_limit, 'ceiling', v_ceiling);
END;
$$;

-- The owner admin sets an eatery's ceiling. A lower ceiling also lowers a limit above it.
CREATE FUNCTION public.set_eatery_meal_ceiling(p_eatery_id UUID, p_ceiling INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_ceiling IS NULL OR p_ceiling < 0 OR p_ceiling > 10000 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'out_of_range');
  END IF;
  UPDATE public.eateries
  SET meal_limit_ceiling = p_ceiling,
      daily_meal_limit = LEAST(daily_meal_limit, p_ceiling)
  WHERE id = p_eatery_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'not_found');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'meal_limit_ceiling', p_ceiling);
END;
$$;

-- ---------------------------------------------------------------------------
-- Redemption: the scanning account's eatery comes from users.eatery_id; per-eatery limit and pause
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

  -- Eatery admins and eatery staff scan for the one eatery their account belongs to.
  SELECT e.* INTO v_eatery
  FROM public.users u
  JOIN public.eateries e ON e.id = u.eatery_id
  WHERE u.id = p_eatery_user_id
    AND u.is_active = TRUE
    AND u.role IN ('eatery', 'eatery_admin')
    AND e.is_active = TRUE
  FOR UPDATE OF e;

  IF NOT FOUND THEN
    INSERT INTO public.qr_scan_failures (eatery_user_id, attempted_at)
    VALUES (p_eatery_user_id, p_now);
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'unavailable');
  END IF;

  -- Paused by its eatery admin: not a failed scan, the pass stays valid for another eatery.
  IF v_eatery.daily_meal_limit = 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'eatery_paused');
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_daily_redemptions
  FROM public.redemptions
  WHERE eatery_id = v_eatery.id
    AND status = 'completed'
    AND (redeemed_at AT TIME ZONE 'Pacific/Honolulu')::DATE = v_local_day;

  IF v_daily_redemptions >= LEAST(p_eatery_daily_limit, v_eatery.daily_meal_limit) THEN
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
    jsonb_build_object('eatery_name', v_eatery.name, 'scanned_by', p_eatery_user_id),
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
-- Per-eatery overview: one row per eatery (or just one eatery). Used by the owner admin for all
-- eateries and by an eatery admin for their own.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.eatery_overview(
  p_eatery_id UUID DEFAULT NULL,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  eatery_id UUID,
  name TEXT,
  island TEXT,
  is_active BOOLEAN,
  daily_meal_limit INTEGER,
  meal_limit_ceiling INTEGER,
  meals_today INTEGER,
  meals_30d INTEGER,
  meals_total INTEGER,
  meal_value_total_cents BIGINT,
  staff_tips_total_cents BIGINT,
  unsettled_meal_cents BIGINT,
  unsettled_tip_cents BIGINT,
  in_progress_cents BIGINT,
  paid_meal_cents BIGINT,
  paid_tip_cents BIGINT,
  last_redeemed_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id,
    e.name,
    e.island,
    e.is_active,
    e.daily_meal_limit,
    e.meal_limit_ceiling,
    COALESCE(r.meals_today, 0)::INTEGER,
    COALESCE(r.meals_30d, 0)::INTEGER,
    COALESCE(r.meals_total, 0)::INTEGER,
    COALESCE(r.meal_value_total, 0)::BIGINT,
    COALESCE(r.tips_total, 0)::BIGINT,
    COALESCE(r.unsettled_meals, 0)::BIGINT,
    COALESCE(r.unsettled_tips, 0)::BIGINT,
    COALESCE(s.in_progress, 0)::BIGINT,
    COALESCE(s.paid_meals, 0)::BIGINT,
    COALESCE(s.paid_tips, 0)::BIGINT,
    r.last_redeemed_at
  FROM public.eateries e
  LEFT JOIN (
    SELECT
      red.eatery_id,
      COUNT(*) FILTER (WHERE (red.redeemed_at AT TIME ZONE 'Pacific/Honolulu')::DATE = (p_now AT TIME ZONE 'Pacific/Honolulu')::DATE) AS meals_today,
      COUNT(*) FILTER (WHERE red.redeemed_at > p_now - INTERVAL '30 days') AS meals_30d,
      COUNT(*) AS meals_total,
      SUM(red.amount_cents) AS meal_value_total,
      SUM(red.staff_tip_cents) AS tips_total,
      SUM(red.amount_cents) FILTER (WHERE red.settlement_id IS NULL) AS unsettled_meals,
      SUM(red.staff_tip_cents) FILTER (WHERE red.tip_settlement_id IS NULL) AS unsettled_tips,
      MAX(red.redeemed_at) AS last_redeemed_at
    FROM public.redemptions red
    WHERE red.status = 'completed' AND red.redeemed_at <= p_now
    GROUP BY red.eatery_id
  ) r ON r.eatery_id = e.id
  LEFT JOIN (
    SELECT
      st.eatery_id,
      SUM(st.amount_cents) FILTER (WHERE st.status IN ('pending', 'processing')) AS in_progress,
      SUM(st.amount_cents) FILTER (WHERE st.status = 'paid' AND st.kind = 'meals') AS paid_meals,
      SUM(st.amount_cents) FILTER (WHERE st.status = 'paid' AND st.kind = 'staff_tips') AS paid_tips
    FROM public.settlements st
    GROUP BY st.eatery_id
  ) s ON s.eatery_id = e.id
  WHERE p_eatery_id IS NULL OR e.id = p_eatery_id
  ORDER BY e.name
$$;

-- ---------------------------------------------------------------------------
-- Privileges: all of the above run on the server only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.eatery_admin_scope(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_eatery_staff(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_eatery_staff_active(UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_eatery_daily_limit(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_eatery_meal_ceiling(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eatery_overview(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.eatery_admin_scope(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.attach_eatery_staff(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_eatery_staff_active(UUID, UUID, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_eatery_daily_limit(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_eatery_meal_ceiling(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.eatery_overview(UUID, TIMESTAMPTZ) TO service_role;
