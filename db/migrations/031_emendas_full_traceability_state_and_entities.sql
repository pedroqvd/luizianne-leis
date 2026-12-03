-- ============================================================
-- 031_emendas_full_traceability_state_and_entities.sql
-- Reestruturação e Rastreamento Ponta a Ponta de Emendas Parlamentares:
-- 1. Correção dos campos reais da API CGU + Restos a Pagar (RAP) + backfill de payload
-- 2. Tabela emenda_documentos (Notas de Empenho, Liquidação, Ordens Bancárias e CNPJ Favorecido)
-- 3. Evolução de emenda_tracking (Objeto claro, Rota do Recurso e Órgão/Instrumento Estadual)
-- 4. Tabela emenda_allocations (1 Emenda -> N Destinações: Município, Entidade e Saldo no Governo do Estado)
-- 5. Atualização da view v_stakeholder_relationship_summary somando fatias reais por Entidade/Prefeitura
-- ============================================================

-- ── 0. Função auxiliar determinística para converter valores BR ("1.234,56") do payload JSONB ──
CREATE OR REPLACE FUNCTION public.parse_ptbr_numeric(p_val TEXT)
RETURNS NUMERIC(16,2)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN 0;
  END IF;
  v_clean := btrim(p_val);
  IF v_clean ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
    RETURN v_clean::NUMERIC(16,2);
  END IF;
  v_clean := replace(replace(v_clean, '.', ''), ',', '.');
  v_clean := regexp_replace(v_clean, '[^0-9.\-]', '', 'g');
  IF v_clean = '' OR v_clean = '-' OR v_clean = '.' THEN
    RETURN 0;
  END IF;
  RETURN v_clean::NUMERIC(16,2);
EXCEPTION WHEN OTHERS THEN
  RETURN 0;
END;
$$;

-- ── 1. Evolução de emendas_orcamentarias (Dados Oficiais + RAP + Origem Manual/Planilha) ──
ALTER TABLE emendas_orcamentarias
  ADD COLUMN IF NOT EXISTS source_origin             TEXT          NOT NULL DEFAULT 'portal_transparencia',
  ADD COLUMN IF NOT EXISTS nome_autor                TEXT,
  ADD COLUMN IF NOT EXISTS codigo_autor              TEXT,
  ADD COLUMN IF NOT EXISTS localidade_gasto          TEXT,
  ADD COLUMN IF NOT EXISTS esfera_destino_oficial    TEXT          NOT NULL DEFAULT 'indefinido',
  ADD COLUMN IF NOT EXISTS valor_resto_inscrito      NUMERIC(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_resto_cancelado     NUMERIC(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_resto_pago          NUMERIC(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_pago_total          NUMERIC(16,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS acao_orcamentaria         TEXT,
  ADD COLUMN IF NOT EXISTS unidade_gestora           TEXT,
  ADD COLUMN IF NOT EXISTS favorecido_principal_nome TEXT,
  ADD COLUMN IF NOT EXISTS favorecido_principal_cnpj VARCHAR(20),
  ADD COLUMN IF NOT EXISTS docs_synced_at            TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_emendas_source_origin'
  ) THEN
    ALTER TABLE emendas_orcamentarias
      ADD CONSTRAINT chk_emendas_source_origin
      CHECK (source_origin IN ('portal_transparencia', 'gabinete_manual', 'planilha_gabinete'));
  END IF;
END $$;

-- Backfill inteligente a partir do payload JSONB já salvo das emendas ingeridas anteriormente
UPDATE emendas_orcamentarias
   SET numero_emenda = COALESCE(
         NULLIF(btrim(numero_emenda), ''),
         NULLIF(btrim(payload->>'numeroEmenda'), ''),
         NULLIF(btrim(payload->>'localizador'), '')
       ),
       descricao_funcao = COALESCE(
         NULLIF(btrim(descricao_funcao), ''),
         NULLIF(btrim(payload->>'funcao'), ''),
         NULLIF(btrim(payload->>'descricaoFuncao'), '')
       ),
       descricao_subfuncao = COALESCE(
         NULLIF(btrim(descricao_subfuncao), ''),
         NULLIF(btrim(payload->>'subfuncao'), ''),
         NULLIF(btrim(payload->>'descricaoSubfuncao'), '')
       ),
       localidade_gasto = COALESCE(
         NULLIF(btrim(localidade_gasto), ''),
         NULLIF(btrim(payload->>'localidadeDoGasto'), ''),
         NULLIF(btrim(payload->>'localidadeGasto'), ''),
         NULLIF(btrim(municipio), '')
       ),
       nome_autor = COALESCE(
         NULLIF(btrim(nome_autor), ''),
         NULLIF(btrim(payload->>'nomeAutor'), '')
       ),
       valor_resto_inscrito = GREATEST(
         COALESCE(valor_resto_inscrito, 0),
         public.parse_ptbr_numeric(payload->>'valorRestoInscrito')
       ),
       valor_resto_cancelado = GREATEST(
         COALESCE(valor_resto_cancelado, 0),
         public.parse_ptbr_numeric(payload->>'valorRestoCancelado')
       ),
       valor_resto_pago = GREATEST(
         COALESCE(valor_resto_pago, 0),
         public.parse_ptbr_numeric(payload->>'valorRestoPago')
       )
 WHERE payload IS NOT NULL;

-- Preenche municipio/uf e esfera_destino_oficial a partir de localidade_gasto quando ausentes
UPDATE emendas_orcamentarias
   SET municipio = CASE
         WHEN (municipio IS NULL OR btrim(municipio) = '')
              AND localidade_gasto ~ ' - [A-Z]{2}$'
         THEN btrim(regexp_replace(localidade_gasto, ' - [A-Z]{2}$', ''))
         ELSE COALESCE(municipio, localidade_gasto)
       END,
       uf = CASE
         WHEN (uf IS NULL OR btrim(uf) = '')
              AND localidade_gasto ~ ' - ([A-Z]{2})$'
         THEN substring(localidade_gasto FROM ' - ([A-Z]{2})$')
         WHEN (uf IS NULL OR btrim(uf) = '')
              AND upper(COALESCE(localidade_gasto, '')) LIKE '%CEAR%'
         THEN 'CE'
         ELSE uf
       END,
       esfera_destino_oficial = CASE
         WHEN upper(COALESCE(localidade_gasto, '')) LIKE '%(UF)%'
              OR upper(btrim(COALESCE(localidade_gasto, ''))) IN ('CEARÁ', 'CEARA', 'ESTADO DO CEARÁ', 'ESTADO DO CEARA')
         THEN 'estadual'
         WHEN localidade_gasto ~ ' - [A-Z]{2}$'
         THEN 'municipal'
         WHEN upper(COALESCE(localidade_gasto, '')) LIKE '%NACIONAL%'
              OR upper(COALESCE(localidade_gasto, '')) LIKE '%MÚLTIPLO%'
         THEN 'nacional'
         ELSE esfera_destino_oficial
       END,
       valor_dotacao = CASE
         WHEN COALESCE(valor_dotacao, 0) = 0 AND COALESCE(valor_empenhado, 0) > 0
         THEN valor_empenhado
         ELSE valor_dotacao
       END,
       valor_pago_total = COALESCE(valor_pago, 0) + COALESCE(valor_resto_pago, 0),
       descricao = COALESCE(
         NULLIF(btrim(descricao), ''),
         NULLIF(
           concat_ws(' — ', NULLIF(btrim(descricao_funcao), ''), NULLIF(btrim(descricao_subfuncao), '')),
           ''
         )
       );

-- ── 2. Tabela emenda_documentos (Nível 2: NE / Liquidação / OB + CNPJ Favorecido) ──
CREATE TABLE IF NOT EXISTS emenda_documentos (
  id                BIGSERIAL     PRIMARY KEY,
  emenda_id         INT           NOT NULL REFERENCES emendas_orcamentarias(id) ON DELETE CASCADE,
  codigo_emenda     TEXT,
  codigo_documento  TEXT          NOT NULL,
  fase              TEXT          NOT NULL DEFAULT 'outro',
  especie_tipo      TEXT,
  data_documento    DATE,
  valor             NUMERIC(16,2),
  cnpj_favorecido   VARCHAR(20),
  nome_favorecido   TEXT,
  tipo_favorecido   TEXT          NOT NULL DEFAULT 'outro' CHECK (
                      tipo_favorecido IN (
                        'governo_estado',
                        'fundo_municipal_prefeitura',
                        'instituicao_entidade',
                        'orgao_federal',
                        'outro'
                      )
                    ),
  orgao_superior    TEXT,
  unidade_gestora   TEXT,
  acao_orcamentaria TEXT,
  observacao        TEXT,
  payload           JSONB         NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  UNIQUE (emenda_id, codigo_documento, fase)
);

CREATE INDEX IF NOT EXISTS idx_emenda_docs_emenda ON emenda_documentos (emenda_id, data_documento DESC);
CREATE INDEX IF NOT EXISTS idx_emenda_docs_cnpj   ON emenda_documentos (cnpj_favorecido);
CREATE INDEX IF NOT EXISTS idx_emenda_docs_tipo   ON emenda_documentos (tipo_favorecido);

ALTER TABLE emenda_documentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_emenda_docs_read ON emenda_documentos;
CREATE POLICY policy_emenda_docs_read ON emenda_documentos
  FOR SELECT USING (public.current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_emenda_docs_write ON emenda_documentos;
CREATE POLICY policy_emenda_docs_write ON emenda_documentos
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));

-- ── 3. Evolução de emenda_tracking (Origem Luizianne + Objeto Claro + Rota via Estado/Direto) ──
ALTER TABLE emenda_tracking
  ADD COLUMN IF NOT EXISTS autoria_vinculo         TEXT NOT NULL DEFAULT 'individual_luizianne',
  ADD COLUMN IF NOT EXISTS valor_cota_luizianne    NUMERIC(16,2),
  ADD COLUMN IF NOT EXISTS objeto_titulo           TEXT,
  ADD COLUMN IF NOT EXISTS objeto_detalhado        TEXT,
  ADD COLUMN IF NOT EXISTS rota_recurso            TEXT NOT NULL DEFAULT 'a_definir',
  ADD COLUMN IF NOT EXISTS orgao_estadual          TEXT,
  ADD COLUMN IF NOT EXISTS instrumento_estadual    TEXT,
  ADD COLUMN IF NOT EXISTS valor_recebido_estado   NUMERIC(16,2),
  ADD COLUMN IF NOT EXISTS numero_oficio_indicacao TEXT;

-- Atualiza constraint de execution_stage em emenda_tracking para suportar 'indicada' e 'no_estado_aguardando_repasse'
ALTER TABLE emenda_tracking
  DROP CONSTRAINT IF EXISTS emenda_tracking_execution_stage_check;

ALTER TABLE emenda_tracking
  ADD CONSTRAINT emenda_tracking_execution_stage_check
  CHECK (
    execution_stage IN (
      'indicada',
      'no_estado_aguardando_repasse',
      'aguardando_plano',
      'em_licitacao',
      'em_execucao',
      'entregue_inaugurado',
      'travado_pendencia'
    )
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_emenda_tracking_autoria_vinculo'
  ) THEN
    ALTER TABLE emenda_tracking
      ADD CONSTRAINT chk_emenda_tracking_autoria_vinculo
      CHECK (
        autoria_vinculo IN (
          'individual_luizianne',
          'bancada_apoiada_luizianne',
          'comissao_apoiada_luizianne',
          'articulacao_apoiada_luizianne'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_emenda_tracking_rota'
  ) THEN
    ALTER TABLE emenda_tracking
      ADD CONSTRAINT chk_emenda_tracking_rota
      CHECK (
        rota_recurso IN (
          'a_definir',
          'direto_municipio',
          'direto_entidade',
          'via_governo_estado',
          'pix_transferencia_especial',
          'execucao_federal_direta'
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_emenda_tracking_rota    ON emenda_tracking (rota_recurso);
CREATE INDEX IF NOT EXISTS idx_emenda_tracking_autoria ON emenda_tracking (autoria_vinculo);

-- ── 4. Tabela emenda_allocations (1 Emenda -> N Destinações: Município, Entidade e Saldo no Estado) ──
CREATE TABLE IF NOT EXISTS emenda_allocations (
  id                   SERIAL        PRIMARY KEY,
  emenda_id            INT           NOT NULL REFERENCES emendas_orcamentarias(id) ON DELETE CASCADE,
  position_order       INT           NOT NULL DEFAULT 1,
  tipo_destinacao      TEXT          NOT NULL DEFAULT 'repasse_entidade' CHECK (
                         tipo_destinacao IN (
                           'repasse_municipio',
                           'repasse_entidade',
                           'obra_estadual_no_municipio',
                           'ficou_governo_estado_uso_estadual',
                           'ficou_governo_estado_pendente'
                         )
                       ),
  municipality_id      INT           REFERENCES ceara_municipalities(id) ON DELETE SET NULL,
  municipality_ibge    VARCHAR(10)   REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  municipality_name    TEXT,
  stakeholder_id       INT           REFERENCES stakeholders(id) ON DELETE SET NULL,
  entidade_nome        TEXT,
  entidade_cnpj        VARCHAR(20),
  entidade_tipo        TEXT          NOT NULL DEFAULT 'outro' CHECK (
                         entidade_tipo IN (
                           'prefeitura',
                           'fundo_municipal',
                           'hospital_santa_casa',
                           'osc_associacao',
                           'universidade_ifce',
                           'sindicato_cooperativa',
                           'secretaria_estadual',
                           'orgao_federal',
                           'outro'
                         )
                       ),
  objeto_especifico    TEXT,
  sector               TEXT,
  valor_indicado       NUMERIC(16,2),
  valor_empenhado      NUMERIC(16,2),
  valor_repassado_pago NUMERIC(16,2),
  data_repasse         DATE,
  documento_repasse    TEXT,
  execution_stage      TEXT          NOT NULL DEFAULT 'aguardando_plano' CHECK (
                         execution_stage IN (
                           'indicada',
                           'no_estado_aguardando_repasse',
                           'aguardando_plano',
                           'em_licitacao',
                           'em_execucao',
                           'entregue_inaugurado',
                           'travado_pendencia'
                         )
                       ),
  bottleneck_reason    TEXT,
  delivery_description TEXT,
  delivered_at         DATE,
  origin_demand_id     INT           REFERENCES demands(id) ON DELETE SET NULL,
  evidence_urls        TEXT[]        NOT NULL DEFAULT '{}'::text[],
  notes                TEXT,
  updated_by           UUID,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emenda_alloc_emenda      ON emenda_allocations (emenda_id, position_order);
CREATE INDEX IF NOT EXISTS idx_emenda_alloc_mun         ON emenda_allocations (municipality_id);
CREATE INDEX IF NOT EXISTS idx_emenda_alloc_mun_ibge    ON emenda_allocations (municipality_ibge);
CREATE INDEX IF NOT EXISTS idx_emenda_alloc_stakeholder ON emenda_allocations (stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_emenda_alloc_tipo        ON emenda_allocations (tipo_destinacao);

ALTER TABLE emenda_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_emenda_alloc_read ON emenda_allocations;
CREATE POLICY policy_emenda_alloc_read ON emenda_allocations
  FOR SELECT USING (public.current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_emenda_alloc_write ON emenda_allocations;
CREATE POLICY policy_emenda_alloc_write ON emenda_allocations
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));

-- Backfill idempotente: converte registros existentes de emenda_tracking com município/stakeholder na 1ª alocação
INSERT INTO emenda_allocations (
  emenda_id,
  position_order,
  tipo_destinacao,
  municipality_id,
  municipality_ibge,
  municipality_name,
  stakeholder_id,
  entidade_nome,
  entidade_cnpj,
  entidade_tipo,
  objeto_especifico,
  sector,
  valor_indicado,
  valor_empenhado,
  valor_repassado_pago,
  execution_stage,
  bottleneck_reason,
  delivery_description,
  delivered_at,
  origin_demand_id,
  evidence_urls,
  notes,
  updated_by,
  created_at,
  updated_at
)
SELECT
  et.emenda_id,
  1,
  CASE WHEN s.type = 'prefeitura' THEN 'repasse_municipio' ELSE 'repasse_entidade' END,
  et.real_municipality_id,
  et.real_municipality_ibge,
  et.real_municipality_name,
  et.stakeholder_id,
  s.name,
  s.cnpj,
  CASE
    WHEN s.type = 'prefeitura' THEN 'prefeitura'
    WHEN s.type = 'osc_movimento' THEN 'osc_associacao'
    WHEN s.type = 'instituicao_publica' THEN 'universidade_ifce'
    ELSE 'outro'
  END,
  et.delivery_description,
  et.sector,
  eo.valor_dotacao,
  eo.valor_empenhado,
  COALESCE(eo.valor_pago_total, eo.valor_pago),
  et.execution_stage,
  et.bottleneck_reason,
  et.delivery_description,
  et.delivered_at,
  et.origin_demand_id,
  et.evidence_urls,
  et.tracking_notes,
  et.updated_by,
  et.created_at,
  et.updated_at
FROM emenda_tracking et
JOIN emendas_orcamentarias eo ON eo.id = et.emenda_id
LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
WHERE (et.stakeholder_id IS NOT NULL OR et.real_municipality_id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM emenda_allocations ea WHERE ea.emenda_id = et.emenda_id
  );

-- ── 5. Atualização de v_stakeholder_relationship_summary somando fatias de emenda_allocations ──
CREATE OR REPLACE VIEW v_stakeholder_relationship_summary AS
WITH pres_links AS (
  SELECT id AS presence_id, stakeholder_id, date
    FROM presence_records
   WHERE stakeholder_id IS NOT NULL
  UNION
  SELECT pr.id AS presence_id, pa.stakeholder_id, pr.date
    FROM presence_attendees pa
    JOIN presence_records pr ON pr.id = pa.presence_id
   WHERE pa.stakeholder_id IS NOT NULL
),
pres AS (
  SELECT
    stakeholder_id,
    COUNT(DISTINCT presence_id)::int AS meetings_count,
    MAX(date)                        AS latest_presence_date
  FROM pres_links
  GROUP BY stakeholder_id
),
dem AS (
  SELECT
    stakeholder_id,
    COUNT(*)::int                                                                 AS demands_count,
    COUNT(*) FILTER (WHERE status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado'))::int AS demands_open_count,
    COUNT(*) FILTER (WHERE urgency = 'urgente' AND status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado'))::int AS demands_urgent_count,
    COALESCE(SUM(estimated_value), 0)::numeric(14,2)                              AS demands_requested_total,
    COUNT(*) FILTER (WHERE proposition_id IS NOT NULL OR senado_materia_id IS NOT NULL)::int AS legislative_links_count
  FROM demands
  WHERE stakeholder_id IS NOT NULL
  GROUP BY stakeholder_id
),
em_unified AS (
  -- Prioriza fatias granulares em emenda_allocations
  SELECT
    ea.stakeholder_id,
    ea.emenda_id,
    COALESCE(ea.valor_indicado, et.valor_cota_luizianne, eo.valor_dotacao, 0)::numeric(14,2) AS dotacao,
    COALESCE(ea.valor_empenhado, eo.valor_empenhado, 0)::numeric(14,2) AS empenhado,
    COALESCE(ea.valor_repassado_pago, eo.valor_pago_total, eo.valor_pago, 0)::numeric(14,2) AS pago,
    ea.execution_stage
  FROM emenda_allocations ea
  JOIN emendas_orcamentarias eo ON eo.id = ea.emenda_id
  LEFT JOIN emenda_tracking et ON et.emenda_id = ea.emenda_id
  WHERE ea.stakeholder_id IS NOT NULL

  UNION ALL

  -- Fallback para emenda_tracking sem linhas em emenda_allocations
  SELECT
    et.stakeholder_id,
    et.emenda_id,
    COALESCE(et.valor_cota_luizianne, eo.valor_dotacao, 0)::numeric(14,2) AS dotacao,
    COALESCE(eo.valor_empenhado, 0)::numeric(14,2) AS empenhado,
    COALESCE(eo.valor_pago_total, eo.valor_pago, 0)::numeric(14,2) AS pago,
    et.execution_stage
  FROM emenda_tracking et
  JOIN emendas_orcamentarias eo ON eo.id = et.emenda_id
  WHERE et.stakeholder_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM emenda_allocations ea WHERE ea.emenda_id = et.emenda_id
    )
),
em AS (
  SELECT
    stakeholder_id,
    COUNT(DISTINCT emenda_id)::int                                         AS emendas_count,
    COALESCE(SUM(dotacao), 0)::numeric(14,2)                               AS emendas_dotacao_total,
    COALESCE(SUM(empenhado), 0)::numeric(14,2)                             AS emendas_empenhado_total,
    COALESCE(SUM(pago), 0)::numeric(14,2)                                  AS emendas_pago_total,
    COUNT(*) FILTER (WHERE execution_stage = 'entregue_inaugurado')::int   AS deliveries_completed_count,
    COUNT(*) FILTER (WHERE execution_stage = 'em_execucao')::int           AS deliveries_in_execution_count,
    COUNT(*) FILTER (WHERE execution_stage = 'travado_pendencia')::int     AS deliveries_bottleneck_count
  FROM em_unified
  GROUP BY stakeholder_id
)
SELECT
  s.id,
  s.stakeholder_slug,
  s.type,
  s.sub_type,
  s.name,
  s.short_name,
  s.leader_name,
  s.leader_role,
  s.vice_leader_name,
  s.party,
  s.relationship_status,
  s.mandate_period,
  s.municipality_id,
  s.municipality_ibge,
  s.municipality_name,
  s.macro_region,
  s.sectors,
  s.phone,
  s.whatsapp,
  s.email,
  s.focal_contact_name,
  s.focal_contact_phone,
  GREATEST(s.last_meeting_at, pres.latest_presence_date) AS last_meeting_at,
  COALESCE(pres.meetings_count, 0)                       AS meetings_count,
  COALESCE(dem.demands_count, 0)                         AS demands_count,
  COALESCE(dem.demands_open_count, 0)                    AS demands_open_count,
  COALESCE(dem.demands_urgent_count, 0)                  AS demands_urgent_count,
  COALESCE(dem.demands_requested_total, 0)::numeric(14,2) AS demands_requested_total,
  COALESCE(dem.legislative_links_count, 0)               AS legislative_links_count,
  COALESCE(em.emendas_count, 0)                          AS emendas_count,
  COALESCE(em.emendas_dotacao_total, 0)::numeric(14,2)   AS emendas_dotacao_total,
  COALESCE(em.emendas_empenhado_total, 0)::numeric(14,2) AS emendas_empenhado_total,
  COALESCE(em.emendas_pago_total, 0)::numeric(14,2)      AS emendas_pago_total,
  COALESCE(em.deliveries_completed_count, 0)             AS deliveries_completed_count,
  COALESCE(em.deliveries_in_execution_count, 0)          AS deliveries_in_execution_count,
  COALESCE(em.deliveries_bottleneck_count, 0)            AS deliveries_bottleneck_count,
  s.legacy_authority_id,
  s.active
FROM stakeholders s
LEFT JOIN pres ON pres.stakeholder_id = s.id
LEFT JOIN dem  ON dem.stakeholder_id  = s.id
LEFT JOIN em   ON em.stakeholder_id   = s.id;

-- ── 6. Blindagem Zero-Anon ──────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE emenda_documentos FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE emenda_allocations FROM anon';
    EXECUTE 'REVOKE ALL ON v_stakeholder_relationship_summary FROM anon';
  END IF;
END $$;
