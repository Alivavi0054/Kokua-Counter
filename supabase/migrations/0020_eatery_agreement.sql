-- Eatery agreement: a business agreement an eatery accepts before it can set up payouts or receive
-- staff tips. It is accepted by the EATERY ADMIN (the manager who speaks for the business), never by
-- a scanner staff account. The text lives in the app (lib/eatery-agreement.ts); the database keeps
-- which version is current and who accepted which version for which eatery.
--
-- Staff tips: money drawn for an eatery's staff is only transferred once that eatery has accepted the
-- current agreement (create_staff_tip_settlement). Until then the drawn tips stay queued, nothing is
-- lost, and meals are paid as usual.

CREATE TABLE public.eatery_agreement_versions (
  version INTEGER PRIMARY KEY CHECK (version > 0),
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary TEXT
);

-- Version 1 includes the staff tip clause.
INSERT INTO public.eatery_agreement_versions (version, summary)
VALUES (1, 'Staff tips are the property of service staff and must be distributed to them');

CREATE TRIGGER eatery_agreement_versions_append_only
  BEFORE UPDATE OR DELETE ON public.eatery_agreement_versions
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

CREATE TABLE public.eatery_agreement_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eatery_id UUID NOT NULL REFERENCES public.eateries (id) ON DELETE RESTRICT,
  version INTEGER NOT NULL REFERENCES public.eatery_agreement_versions (version),
  accepted_by UUID NOT NULL REFERENCES public.users (id),
  accepted_by_name TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (eatery_id, version)
);

CREATE INDEX eatery_agreement_acceptances_eatery_idx ON public.eatery_agreement_acceptances (eatery_id);

CREATE TRIGGER eatery_agreement_acceptances_append_only
  BEFORE UPDATE OR DELETE ON public.eatery_agreement_acceptances
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();

CREATE FUNCTION public.current_eatery_agreement_version()
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT MAX(version) FROM public.eatery_agreement_versions
$$;

-- Has this eatery accepted the current version?
CREATE FUNCTION public.eatery_agreement_accepted(p_eatery_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.eatery_agreement_acceptances
    WHERE eatery_id = p_eatery_id AND version = public.current_eatery_agreement_version()
  )
$$;

-- The eatery admin accepts the current agreement for their own eatery. The eatery comes from the
-- acting account; the version must be the current one so a stale page cannot accept an old text.
CREATE FUNCTION public.accept_eatery_agreement(p_actor UUID, p_version INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eatery UUID := public.eatery_admin_scope(p_actor);
  v_name TEXT;
BEGIN
  IF v_eatery IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'forbidden');
  END IF;
  IF p_version IS DISTINCT FROM public.current_eatery_agreement_version() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'stale_version', 'current_version', public.current_eatery_agreement_version());
  END IF;

  SELECT display_name INTO v_name FROM public.users WHERE id = p_actor;
  INSERT INTO public.eatery_agreement_acceptances (eatery_id, version, accepted_by, accepted_by_name)
  VALUES (v_eatery, p_version, p_actor, v_name)
  ON CONFLICT (eatery_id, version) DO NOTHING;

  RETURN jsonb_build_object('ok', TRUE, 'version', p_version, 'eatery_id', v_eatery);
END;
$$;

-- Staff tip settlement now requires the agreement. Everything else is as in 0017.
CREATE OR REPLACE FUNCTION public.create_staff_tip_settlement(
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

  -- Tips belong to service staff: the business must have agreed to pass them on first.
  IF NOT public.eatery_agreement_accepted(p_eatery_id) THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'agreement_not_accepted');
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

-- Reporting: whether each eatery has accepted, for the owner admin's table.
CREATE FUNCTION public.eatery_agreement_status(p_eatery_id UUID DEFAULT NULL)
RETURNS TABLE (eatery_id UUID, accepted BOOLEAN, accepted_version INTEGER, accepted_by_name TEXT, accepted_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id,
         public.eatery_agreement_accepted(e.id),
         a.version,
         a.accepted_by_name,
         a.accepted_at
  FROM public.eateries e
  LEFT JOIN LATERAL (
    SELECT version, accepted_by_name, accepted_at
    FROM public.eatery_agreement_acceptances
    WHERE eatery_id = e.id
    ORDER BY version DESC
    LIMIT 1
  ) a ON TRUE
  WHERE p_eatery_id IS NULL OR e.id = p_eatery_id
$$;

ALTER TABLE public.eatery_agreement_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eatery_agreement_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.eatery_agreement_versions, public.eatery_agreement_acceptances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.eatery_agreement_versions, public.eatery_agreement_acceptances TO service_role;

REVOKE ALL ON FUNCTION public.current_eatery_agreement_version() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eatery_agreement_accepted(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_eatery_agreement(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.eatery_agreement_status(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_eatery_agreement_version() TO service_role;
GRANT EXECUTE ON FUNCTION public.eatery_agreement_accepted(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_eatery_agreement(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.eatery_agreement_status(UUID) TO service_role;
