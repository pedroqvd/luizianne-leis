-- 029 — Evolução Operacional v2: Fila de Recepção, Histórico de Despachos (demand_updates),
-- Anexos PDF/Foto, Match Editais x Demandas Reais (Bloco A + Bloco B) e PIN Diário de Recepção (/recepcao).

-- ── 1. Evolução de presence_records (Fila da Recepção & Anexos) ────────────────────────────
ALTER TABLE presence_records
  ADD COLUMN IF NOT EXISTS reception_status TEXT NOT NULL DEFAULT 'atendido'
    CHECK (reception_status IN ('na_recepcao', 'em_atendimento', 'atendido'));

ALTER TABLE presence_records
  ADD COLUMN IF NOT EXISTS attachment_urls TEXT[] NOT NULL DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_presence_reception_status
  ON presence_records (reception_status, date DESC);

-- ── 2. Evolução de demands (Responsável nominal rápido & Anexos de Ofício) ────────────────
ALTER TABLE demands
  ADD COLUMN IF NOT EXISTS assignee_label TEXT;

ALTER TABLE demands
  ADD COLUMN IF NOT EXISTS attachment_urls TEXT[] NOT NULL DEFAULT '{}'::text[];

-- Backfill do responsável nominal a partir de quem atendeu a presença de origem
UPDATE demands d
   SET assignee_label = pr.attended_by[1]
  FROM presence_records pr
 WHERE d.presence_id = pr.id
   AND d.assignee_label IS NULL
   AND array_length(pr.attended_by, 1) >= 1;

-- ── 3. Histórico Cronológico de Andamentos / Despachos (demand_updates) ───────────────────
CREATE TABLE IF NOT EXISTS demand_updates (
  id              SERIAL       PRIMARY KEY,
  demand_id       INT          NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  author_id       UUID         REFERENCES app_users(id) ON DELETE SET NULL,
  author_name     TEXT         NOT NULL DEFAULT 'Gabinete',
  body            TEXT         NOT NULL,
  is_confidential BOOLEAN      NOT NULL DEFAULT false,
  attachment_url  TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_demand_updates_demand
  ON demand_updates (demand_id, created_at DESC);

ALTER TABLE demand_updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_demand_updates_read ON demand_updates;
CREATE POLICY policy_demand_updates_read ON demand_updates
  FOR SELECT USING (current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_demand_updates_write ON demand_updates;
CREATE POLICY policy_demand_updates_write ON demand_updates
  FOR ALL USING (has_tab_access('demandas'))
  WITH CHECK (has_tab_access('demandas'));

-- Backfill idempotente do primeiro despacho a partir de demands.notes já existente
INSERT INTO demand_updates (demand_id, author_name, body, is_confidential, created_at)
SELECT
  d.id,
  COALESCE(d.assignee_label, 'Gabinete'),
  d.notes,
  false,
  d.created_at
FROM demands d
WHERE d.notes IS NOT NULL
  AND btrim(d.notes) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM demand_updates du WHERE du.demand_id = d.id
  );

-- ── 4. Configurações Operacionais do Gabinete (PIN Diário da Recepção /recepcao) ──────────
CREATE TABLE IF NOT EXISTS cabinet_settings (
  key         TEXT         PRIMARY KEY,
  value       TEXT         NOT NULL,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO cabinet_settings (key, value)
VALUES ('reception_pin', '1800')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE cabinet_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_cabinet_settings_admin ON cabinet_settings;
CREATE POLICY policy_cabinet_settings_admin ON cabinet_settings
  FOR ALL USING (is_app_admin())
  WITH CHECK (is_app_admin());

-- ── 5. Evolução de edital_authority_tracking para cruzar Demandas Reais & Instituições ────
ALTER TABLE edital_authority_tracking
  ALTER COLUMN authority_id DROP NOT NULL;

ALTER TABLE edital_authority_tracking
  ADD COLUMN IF NOT EXISTS real_demand_id INT REFERENCES demands(id) ON DELETE CASCADE;

ALTER TABLE edital_authority_tracking
  ADD COLUMN IF NOT EXISTS stakeholder_id INT REFERENCES stakeholders(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_edital_stakeholder_track_uniq
  ON edital_authority_tracking (edital_id, stakeholder_id, COALESCE(real_demand_id, 0))
  WHERE stakeholder_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_edital_real_demand
  ON edital_authority_tracking (real_demand_id)
  WHERE real_demand_id IS NOT NULL;

-- ── 6. Blindagem Zero-Anon ────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE demand_updates FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE cabinet_settings FROM anon';
  END IF;
END $$;
