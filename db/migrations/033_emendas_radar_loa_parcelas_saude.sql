-- ============================================================
-- 033_emendas_radar_loa_parcelas_saude.sql
-- Emendas v3 — Etapas M2, M3, M4 e extras E1–E4:
-- 1. Radar anti-perda (M2): checklist de impedimentos técnicos + prazo de regularização
-- 2. Saúde (E3): subclasse (custeio MAC/PAP, equipamento, obra), CNES e Portaria GM/MS
-- 3. Pré-indicação a partir de demanda (M4): reunião de origem + flag de pré-indicação
-- 4. Tabela emenda_repasse_parcelas (M3): parcelas de repasse Estado -> destino (append-only)
-- 5. Tabela emenda_loa_cotas (M4): teto anual das emendas individuais na LOA (piso ASPS 50%)
-- Idempotente (o CI aplica duas vezes). Custo operacional R$ 0: apenas dados internos.
-- ============================================================

-- ── 1/2/3. Evolução de emenda_tracking ─────────────────────────────────────
ALTER TABLE emenda_tracking
  ADD COLUMN IF NOT EXISTS impedimento_checklist JSONB       NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS prazo_regularizacao   DATE,
  ADD COLUMN IF NOT EXISTS checklist_observacao  TEXT,
  ADD COLUMN IF NOT EXISTS checklist_updated_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS saude_subclasse       TEXT,
  ADD COLUMN IF NOT EXISTS cnes                  VARCHAR(10),
  ADD COLUMN IF NOT EXISTS portaria_gm_ms        TEXT,
  ADD COLUMN IF NOT EXISTS origem_presence_id    INT REFERENCES presence_records(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pre_indicacao         BOOLEAN     NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_emenda_tracking_saude_subclasse'
  ) THEN
    ALTER TABLE emenda_tracking
      ADD CONSTRAINT chk_emenda_tracking_saude_subclasse
      CHECK (
        saude_subclasse IS NULL
        OR saude_subclasse IN ('custeio_mac', 'custeio_pap', 'equipamento', 'obra')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_emenda_tracking_prazo_reg
  ON emenda_tracking (prazo_regularizacao)
  WHERE prazo_regularizacao IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emenda_tracking_origin_demand
  ON emenda_tracking (origin_demand_id)
  WHERE origin_demand_id IS NOT NULL;

-- ── 4. Parcelas de repasse (Estado/Fundo -> Município/Entidade) ─────────────
-- Append-only: cada parcela é um registro novo; nunca sobrescreve as anteriores.
-- allocation_id não tem FK porque emenda_allocations é regravada a cada edição do dossiê;
-- por isso destino_nome/municipality_ibge guardam um retrato do destino no momento do registro.
CREATE TABLE IF NOT EXISTS emenda_repasse_parcelas (
  id                BIGSERIAL     PRIMARY KEY,
  emenda_id         INT           NOT NULL REFERENCES emendas_orcamentarias(id) ON DELETE CASCADE,
  allocation_id     INT,
  destino_nome      TEXT,
  municipality_ibge VARCHAR(10)   REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  numero_parcela    INT           NOT NULL CHECK (numero_parcela >= 1),
  valor             NUMERIC(16,2) NOT NULL CHECK (valor > 0),
  data_pagamento    DATE          NOT NULL,
  observacao        TEXT,
  created_by        UUID          REFERENCES app_users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emenda_parcelas_emenda
  ON emenda_repasse_parcelas (emenda_id, numero_parcela);
CREATE INDEX IF NOT EXISTS idx_emenda_parcelas_mun
  ON emenda_repasse_parcelas (municipality_ibge);

ALTER TABLE emenda_repasse_parcelas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_emenda_parcelas_read ON emenda_repasse_parcelas;
CREATE POLICY policy_emenda_parcelas_read ON emenda_repasse_parcelas
  FOR SELECT USING (public.current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_emenda_parcelas_write ON emenda_repasse_parcelas;
CREATE POLICY policy_emenda_parcelas_write ON emenda_repasse_parcelas
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));

-- ── 5. Cota anual da LOA (teto das emendas individuais) ─────────────────────
CREATE TABLE IF NOT EXISTS emenda_loa_cotas (
  ano            INT           PRIMARY KEY CHECK (ano BETWEEN 2015 AND 2040),
  teto_total     NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (teto_total >= 0),
  piso_saude_pct NUMERIC(5,2)  NOT NULL DEFAULT 50 CHECK (piso_saude_pct BETWEEN 0 AND 100),
  observacao     TEXT,
  updated_by     UUID          REFERENCES app_users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);

ALTER TABLE emenda_loa_cotas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_emenda_loa_cotas_read ON emenda_loa_cotas;
CREATE POLICY policy_emenda_loa_cotas_read ON emenda_loa_cotas
  FOR SELECT USING (public.current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_emenda_loa_cotas_write ON emenda_loa_cotas;
CREATE POLICY policy_emenda_loa_cotas_write ON emenda_loa_cotas
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));

-- ── 6. Blindagem Zero-Anon ──────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE emenda_repasse_parcelas FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE emenda_loa_cotas FROM anon';
  END IF;
END $$;
