-- ============================================================
-- 030_security_hardening_audit_and_ratelimit.sql
-- Blindagem Avançada de Segurança:
-- 1. Auditoria Imutável (append-only) com cadeia criptográfica SHA-256
-- 2. Rate Limit atômico persistente no Postgres (compatível com Serverless)
-- 3. RLS estrito para despachos sigilosos em demand_updates
-- ============================================================

-- ── 1. Evolução e Imutabilidade de security_audit_logs ─────────────────────

-- Remove trigger de imutabilidade temporariamente apenas durante migração/backfill idempotente
DROP TRIGGER IF EXISTS trg_sec_audit_immutable ON security_audit_logs;

-- Preserva actor_id histórico mesmo se o usuário for removido de app_users no futuro
ALTER TABLE security_audit_logs
  DROP CONSTRAINT IF EXISTS security_audit_logs_actor_id_fkey;

ALTER TABLE security_audit_logs
  ADD COLUMN IF NOT EXISTS severity   TEXT NOT NULL DEFAULT 'info',
  ADD COLUMN IF NOT EXISTS ip_hash    TEXT,
  ADD COLUMN IF NOT EXISTS user_agent TEXT,
  ADD COLUMN IF NOT EXISTS prev_hash  TEXT,
  ADD COLUMN IF NOT EXISTS row_hash   TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_sec_audit_severity'
  ) THEN
    ALTER TABLE security_audit_logs
      ADD CONSTRAINT chk_sec_audit_severity
      CHECK (severity IN ('info', 'warning', 'critical'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_sec_audit_severity
  ON security_audit_logs (severity, created_at DESC);

-- Backfill determinístico de hashes para registros anteriores à migração 030
DO $$
DECLARE
  rec RECORD;
  v_prev TEXT := 'GENESIS';
  v_hash TEXT;
BEGIN
  FOR rec IN
    SELECT id, actor_id, actor_email, action, resource_type, resource_id, severity, created_at, row_hash
      FROM security_audit_logs
     ORDER BY id ASC
  LOOP
    IF rec.row_hash IS NULL THEN
      v_hash := encode(
        sha256(
          convert_to(
            v_prev || '|' ||
            COALESCE(rec.actor_id::text, '') || '|' ||
            COALESCE(rec.actor_email, '') || '|' ||
            rec.action || '|' ||
            rec.resource_type || '|' ||
            COALESCE(rec.resource_id, '') || '|' ||
            COALESCE(rec.severity, 'info') || '|' ||
            to_char(rec.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'UTF8'
          )
        ),
        'hex'
      );
      UPDATE security_audit_logs
         SET prev_hash = v_prev,
             row_hash  = v_hash
       WHERE id = rec.id;
      v_prev := v_hash;
    ELSE
      v_prev := rec.row_hash;
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.compute_security_audit_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev TEXT;
BEGIN
  -- Serializa inserções concorrentes de auditoria na transação para manter a cadeia linear
  PERFORM pg_advisory_xact_lock(903018);

  SELECT row_hash
    INTO v_prev
    FROM security_audit_logs
   WHERE row_hash IS NOT NULL
   ORDER BY id DESC
   LIMIT 1;

  NEW.prev_hash  := COALESCE(v_prev, 'GENESIS');
  NEW.created_at := COALESCE(NEW.created_at, now());
  NEW.severity   := COALESCE(NEW.severity, 'info');

  NEW.row_hash := encode(
    sha256(
      convert_to(
        NEW.prev_hash || '|' ||
        COALESCE(NEW.actor_id::text, '') || '|' ||
        COALESCE(NEW.actor_email, '') || '|' ||
        NEW.action || '|' ||
        NEW.resource_type || '|' ||
        COALESCE(NEW.resource_id, '') || '|' ||
        NEW.severity || '|' ||
        to_char(NEW.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'UTF8'
      )
    ),
    'hex'
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sec_audit_compute_hash ON security_audit_logs;
CREATE TRIGGER trg_sec_audit_compute_hash
  BEFORE INSERT ON security_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.compute_security_audit_hash();

CREATE OR REPLACE FUNCTION public.prevent_security_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'security_audit_logs é imutável (append-only): alterações e exclusões são bloqueadas.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_sec_audit_immutable
  BEFORE UPDATE OR DELETE ON security_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_security_audit_mutation();

-- ── 2. Rate Limit Persistente Atômico (Serverless-Safe) ────────────────────

CREATE TABLE IF NOT EXISTS security_rate_limits (
  bucket_key        TEXT        PRIMARY KEY,
  attempts          INT         NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  blocked_until     TIMESTAMPTZ,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sec_rate_limits_updated
  ON security_rate_limits (updated_at);

ALTER TABLE security_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_sec_rate_limits_admin ON security_rate_limits;
CREATE POLICY policy_sec_rate_limits_admin ON security_rate_limits
  FOR ALL USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

CREATE OR REPLACE FUNCTION public.check_security_rate_limit(
  p_bucket_key     TEXT,
  p_max_attempts   INT,
  p_window_seconds INT,
  p_block_seconds  INT
)
RETURNS TABLE (
  allowed             BOOLEAN,
  remaining           INT,
  retry_after_seconds INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now      TIMESTAMPTZ := now();
  v_row      security_rate_limits%ROWTYPE;
  v_attempts INT;
  v_block_to TIMESTAMPTZ;
BEGIN
  -- Limpeza oportunista leve de chaves expiradas há mais de 24h
  IF random() < 0.05 THEN
    DELETE FROM security_rate_limits
     WHERE updated_at < v_now - INTERVAL '24 hours';
  END IF;

  SELECT *
    INTO v_row
    FROM security_rate_limits
   WHERE bucket_key = p_bucket_key
   FOR UPDATE;

  IF FOUND THEN
    IF v_row.blocked_until IS NOT NULL AND v_row.blocked_until > v_now THEN
      RETURN QUERY SELECT
        false,
        0,
        GREATEST(CEIL(EXTRACT(EPOCH FROM (v_row.blocked_until - v_now)))::INT, 1);
      RETURN;
    END IF;

    IF v_row.window_started_at + make_interval(secs => p_window_seconds) <= v_now THEN
      UPDATE security_rate_limits
         SET attempts          = 1,
             window_started_at = v_now,
             blocked_until     = NULL,
             updated_at        = v_now
       WHERE bucket_key = p_bucket_key;

      RETURN QUERY SELECT true, GREATEST(p_max_attempts - 1, 0), 0;
      RETURN;
    END IF;

    v_attempts := v_row.attempts + 1;
    IF v_attempts > p_max_attempts THEN
      v_block_to := v_now + make_interval(secs => p_block_seconds);
      UPDATE security_rate_limits
         SET attempts      = v_attempts,
             blocked_until = v_block_to,
             updated_at    = v_now
       WHERE bucket_key = p_bucket_key;

      RETURN QUERY SELECT false, 0, p_block_seconds;
      RETURN;
    ELSE
      UPDATE security_rate_limits
         SET attempts   = v_attempts,
             updated_at = v_now
       WHERE bucket_key = p_bucket_key;

      RETURN QUERY SELECT true, GREATEST(p_max_attempts - v_attempts, 0), 0;
      RETURN;
    END IF;
  ELSE
    INSERT INTO security_rate_limits (bucket_key, attempts, window_started_at, blocked_until, updated_at)
    VALUES (p_bucket_key, 1, v_now, NULL, v_now)
    ON CONFLICT (bucket_key) DO UPDATE
      SET attempts          = 1,
          window_started_at = v_now,
          blocked_until     = NULL,
          updated_at        = v_now;

    RETURN QUERY SELECT true, GREATEST(p_max_attempts - 1, 0), 0;
    RETURN;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_security_rate_limit(p_bucket_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM security_rate_limits WHERE bucket_key = p_bucket_key;
END;
$$;

-- ── 3. RLS Estrito para Despachos Sigilosos (demand_updates) ───────────────

DROP POLICY IF EXISTS policy_demand_updates_read ON demand_updates;
CREATE POLICY policy_demand_updates_read ON demand_updates
  FOR SELECT USING (
    public.has_tab_access('demandas')
    AND (
      NOT COALESCE(is_confidential, false)
      OR public.is_app_admin()
      OR author_id = public.current_auth_uid()
    )
  );

-- ── 4. Blindagem Zero-Anon para objetos e funções de segurança ─────────────

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE security_rate_limits FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_security_rate_limit(TEXT, INT, INT, INT) FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.reset_security_rate_limit(TEXT) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_security_rate_limit(TEXT, INT, INT, INT) FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.reset_security_rate_limit(TEXT) FROM authenticated';
  END IF;
END $$;
