-- ============================================================================
-- 025_v2_senadora_relational_schema.sql
-- Reconstrução v2 — Plataforma Interna Senadora Luizianne Lins (Ciclo 2027-2035)
--
-- Preserva 100% do acervo histórico (migrations 001–024) e evolui o modelo
-- relacional unificado (Stakeholders + Eleições TSE 2026/2022 + Presença +
-- Demandas Executivas + Emenda Tracking na Ponta + Senado Federal + RLS 100% Interno).
-- ============================================================================

-- ── 1. Higienização Técnica (Backfill de Slugs Legados & Remoção de Índices Duplicados) ──

UPDATE editais SET ministerio_slug = 'mma',    ministerio_sigla = COALESCE(ministerio_sigla, 'MMA')  WHERE ministerio_slug = 'meio_ambiente';
UPDATE editais SET ministerio_slug = 'mjsp',   ministerio_sigla = COALESCE(ministerio_sigla, 'MJSP') WHERE ministerio_slug = 'justica';
UPDATE editais SET ministerio_slug = 'outros', ministerio_sigla = COALESCE(ministerio_sigla, 'OUT')  WHERE ministerio_slug = 'outros_orgaos';

DROP INDEX IF EXISTS idx_votes_absence_deputy;
DROP INDEX IF EXISTS idx_discursos_fts;

-- ── 2. Função auxiliar de normalização setorial canônica (7 setores do Gabinete) ──

CREATE OR REPLACE FUNCTION public.normalize_cabinet_sector(raw_val TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT := lower(coalesce(trim(raw_val), ''));
BEGIN
  IF v ~ '(saud|saúd|hospital|ubs|upa|sus|medic|odont|vacin|ambulanc)' THEN
    RETURN 'saude';
  ELSIF v ~ '(educa|escola|creche|universid|ufc|uece|unilab|ufca|ifce|fnde|ensino|estudant)' THEN
    RETURN 'educacao';
  ELSIF v ~ '(cultur|arte|patrimon| audiovisual|musica|teatro|carnaval|quadrilha|lei paulo gustavo|aldir blanc)' THEN
    RETURN 'cultura';
  ELSIF v ~ '(mulher|juventud|jovem|femin|lgbt|genero|gênero|casa da mulher)' THEN
    RETURN 'mulheres_juventude';
  ELSIF v ~ '(direitos humanos|assistencia|assistência|cras|creas|quilombol|indigen|indígen|deficiencia|deficiência|racial|moradia popular)' THEN
    RETURN 'direitos_humanos';
  ELSIF v ~ '(agricult|hidric|hídric|agua|água|acude|açude|poco|poço|adutora|cisterna|rural|pesca|agrari|secas|dnocs)' THEN
    RETURN 'agricultura_recursos_hidricos';
  ELSE
    RETURN 'infraestrutura';
  END IF;
END;
$$;

-- ── 3. Stakeholders — Cadastro Unificado de Prefeituras, Instituições, OSCs e Lideranças ──

CREATE TABLE IF NOT EXISTS stakeholders (
  id                    SERIAL       PRIMARY KEY,
  stakeholder_slug      TEXT         UNIQUE,
  type                  TEXT         NOT NULL CHECK (type IN ('prefeitura', 'instituicao_publica', 'osc_movimento', 'lideranca')),
  sub_type              TEXT,
  name                  TEXT         NOT NULL,
  short_name            TEXT,
  leader_name           TEXT,
  leader_role           TEXT,
  vice_leader_name      TEXT,
  party                 TEXT,
  relationship_status   TEXT         NOT NULL DEFAULT 'institucional' CHECK (
                          relationship_status IN (
                            'aliado_prioritario',
                            'base_elmano_luizianne',
                            'parceiro_estrategico',
                            'parceiro_institucional',
                            'em_articulacao',
                            'institucional',
                            'oposicao'
                          )
                        ),
  mandate_period        TEXT         DEFAULT '2025-2028',
  municipality_id       INT          REFERENCES ceara_municipalities(id) ON DELETE SET NULL,
  municipality_ibge     VARCHAR(10)  REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  municipality_name     TEXT,
  macro_region          TEXT,
  cnpj                  VARCHAR(20),
  sectors               TEXT[]       NOT NULL DEFAULT '{}'::text[],
  phone                 TEXT,
  whatsapp              TEXT,
  email                 TEXT,
  focal_contact_name    TEXT,
  focal_contact_phone   TEXT,
  last_meeting_at       DATE,
  public_notes          TEXT,
  confidential_notes    TEXT,
  metadata              JSONB        NOT NULL DEFAULT '{}'::jsonb,
  legacy_authority_id   INT          UNIQUE REFERENCES municipal_authorities(id) ON DELETE SET NULL,
  active                BOOLEAN      NOT NULL DEFAULT true,
  search_vector         TSVECTOR,
  created_by            UUID         REFERENCES app_users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION stakeholders_fts_trigger()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.search_vector :=
    setweight(to_tsvector('portuguese', coalesce(NEW.name, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.short_name, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.leader_name, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.municipality_name, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.party, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.sub_type, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stakeholders_fts ON stakeholders;
CREATE TRIGGER trg_stakeholders_fts
  BEFORE INSERT OR UPDATE ON stakeholders
  FOR EACH ROW EXECUTE FUNCTION stakeholders_fts_trigger();

CREATE INDEX IF NOT EXISTS idx_stakeholders_type          ON stakeholders (type) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_stakeholders_mun_id        ON stakeholders (municipality_id);
CREATE INDEX IF NOT EXISTS idx_stakeholders_mun_ibge      ON stakeholders (municipality_ibge);
CREATE INDEX IF NOT EXISTS idx_stakeholders_rel_status    ON stakeholders (relationship_status);
CREATE INDEX IF NOT EXISTS idx_stakeholders_last_meeting  ON stakeholders (last_meeting_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_stakeholders_sectors       ON stakeholders USING GIN (sectors);
CREATE INDEX IF NOT EXISTS idx_stakeholders_fts           ON stakeholders USING GIN (search_vector);

-- Backfill automático das 184 Prefeituras / Autoridades Municipais existentes
INSERT INTO stakeholders (
  stakeholder_slug,
  type,
  sub_type,
  name,
  short_name,
  leader_name,
  leader_role,
  vice_leader_name,
  party,
  relationship_status,
  mandate_period,
  municipality_id,
  municipality_ibge,
  municipality_name,
  macro_region,
  sectors,
  phone,
  whatsapp,
  email,
  focal_contact_name,
  focal_contact_phone,
  last_meeting_at,
  confidential_notes,
  metadata,
  legacy_authority_id,
  active,
  created_by,
  created_at,
  updated_at
)
SELECT
  CASE
    WHEN ma.role_type = 'prefeito' AND ma.municipality_ibge IS NOT NULL
      THEN 'prefeitura-' || ma.municipality_ibge
    ELSE 'autoridade-' || ma.id::text
  END AS stakeholder_slug,
  CASE
    WHEN ma.role_type = 'prefeito' THEN 'prefeitura'
    ELSE 'lideranca'
  END AS type,
  CASE
    WHEN ma.role_type = 'prefeito' THEN 'gestao_municipal'
    ELSE ma.role_type
  END AS sub_type,
  CASE
    WHEN ma.role_type = 'prefeito' THEN 'Prefeitura Municipal de ' || ma.municipality_name
    ELSE ma.name
  END AS name,
  CASE
    WHEN ma.role_type = 'prefeito' THEN 'PM ' || ma.municipality_name
    ELSE COALESCE(ma.ballot_name, ma.name)
  END AS short_name,
  ma.name AS leader_name,
  CASE
    WHEN ma.role_type = 'prefeito' THEN 'Prefeito(a)'
    WHEN ma.role_type = 'vice_prefeito' THEN 'Vice-Prefeito(a)'
    WHEN ma.role_type = 'vereador_aliado' THEN 'Vereador(a)'
    ELSE 'Liderança Municipal'
  END AS leader_role,
  ma.vice_mayor AS vice_leader_name,
  ma.party,
  CASE
    WHEN ma.allied_status IN (
      'aliado_prioritario',
      'base_elmano_luizianne',
      'parceiro_estrategico',
      'parceiro_institucional',
      'em_articulacao',
      'institucional',
      'oposicao'
    ) THEN ma.allied_status
    WHEN ma.allied_status = 'aliado_base_elmano' THEN 'base_elmano_luizianne'
    ELSE 'institucional'
  END AS relationship_status,
  COALESCE(ma.mayor_mandate, ma.mandate_period, '2025-2028'),
  COALESCE(ma.municipality_id, cm.id),
  COALESCE(ma.municipality_ibge, cm.ibge_code),
  COALESCE(ma.municipality_name, cm.name),
  COALESCE(ma.macro_region, cm.macro_region),
  ARRAY(
    SELECT DISTINCT public.normalize_cabinet_sector(area)
    FROM unnest(
      CASE
        WHEN cardinality(ma.priority_areas) > 0 THEN ma.priority_areas
        ELSE ARRAY['saude', 'infraestrutura']::text[]
      END
    ) AS area
  ),
  COALESCE(ma.phone, ma.phone_whatsapp),
  COALESCE(ma.whatsapp, ma.phone_whatsapp),
  ma.email,
  ma.cabinet_chief_name,
  ma.cabinet_chief_contact,
  ma.last_meeting_at,
  ma.confidential_notes,
  jsonb_build_object(
    'ballot_name', ma.ballot_name,
    'votes_2024', ma.votes_2024,
    'percentage_2024', ma.percentage_2024,
    'is_reelected', ma.is_reelected
  ),
  ma.id,
  ma.active,
  ma.created_by,
  ma.created_at,
  ma.updated_at
FROM municipal_authorities ma
LEFT JOIN ceara_municipalities cm
  ON cm.ibge_code = ma.municipality_ibge OR cm.id = ma.municipality_id
ON CONFLICT (legacy_authority_id) DO UPDATE SET
  leader_name         = EXCLUDED.leader_name,
  vice_leader_name    = EXCLUDED.vice_leader_name,
  party               = EXCLUDED.party,
  relationship_status = EXCLUDED.relationship_status,
  municipality_id     = EXCLUDED.municipality_id,
  municipality_ibge   = EXCLUDED.municipality_ibge,
  last_meeting_at     = COALESCE(stakeholders.last_meeting_at, EXCLUDED.last_meeting_at),
  updated_at          = NOW();

-- Seed inicial de Instituições Públicas, Universidades, Hospitais e Movimentos no Ceará
-- (Separados das Prefeituras para o Bloco B da Ficha Municipal em /territorio)
INSERT INTO stakeholders (
  stakeholder_slug, type, sub_type, name, short_name, leader_name, leader_role,
  relationship_status, municipality_id, municipality_ibge, municipality_name, macro_region, sectors
)
SELECT
  v.slug, v.type, v.sub_type, v.name, v.short_name, v.leader_name, v.leader_role,
  v.rel_status, cm.id, cm.ibge_code, cm.name, cm.macro_region, v.sectors
FROM (
  VALUES
    ('inst-ufc-reitoria',      'instituicao_publica', 'universidade_federal',  'Universidade Federal do Ceará — Reitoria e Campi Capital', 'UFC Fortaleza',     'Reitoria UFC',                'Reitor(a)',        'parceiro_estrategico',   '2304400', ARRAY['educacao', 'saude', 'cultura']::text[]),
    ('inst-ufc-sobral',        'instituicao_publica', 'universidade_federal',  'Universidade Federal do Ceará — Campus Sobral',            'UFC Sobral',        'Direção UFC Sobral',          'Diretor(a)',       'parceiro_estrategico',   '2312908', ARRAY['educacao', 'saude']::text[]),
    ('inst-ufc-quixada',       'instituicao_publica', 'universidade_federal',  'Universidade Federal do Ceará — Campus Quixadá',           'UFC Quixadá',       'Direção UFC Quixadá',         'Diretor(a)',       'parceiro_estrategico',   '2311306', ARRAY['educacao']::text[]),
    ('inst-ufc-crateus',       'instituicao_publica', 'universidade_federal',  'Universidade Federal do Ceará — Campus Crateús',           'UFC Crateús',       'Direção UFC Crateús',         'Diretor(a)',       'parceiro_institucional', '2304103', ARRAY['educacao']::text[]),
    ('inst-ufc-russas',        'instituicao_publica', 'universidade_federal',  'Universidade Federal do Ceará — Campus Russas',            'UFC Russas',        'Direção UFC Russas',          'Diretor(a)',       'parceiro_institucional', '2311801', ARRAY['educacao']::text[]),
    ('inst-unilab-redencao',   'instituicao_publica', 'universidade_federal',  'UNILAB — Universidade da Integração Internacional da Lusofonia Afro-Brasileira', 'UNILAB', 'Reitoria UNILAB',   'Reitor(a)',        'aliado_prioritario',     '2311603', ARRAY['educacao', 'direitos_humanos', 'cultura']::text[]),
    ('inst-ufca-juazeiro',     'instituicao_publica', 'universidade_federal',  'UFCA — Universidade Federal do Cariri',                    'UFCA',              'Reitoria UFCA',               'Reitor(a)',        'parceiro_estrategico',   '2307304', ARRAY['educacao', 'cultura']::text[]),
    ('inst-ifce-reitoria',     'instituicao_publica', 'instituto_federal',     'IFCE — Instituto Federal do Ceará (Reitoria e Fortaleza)', 'IFCE Fortaleza',    'Reitoria IFCE',               'Reitor(a)',        'parceiro_estrategico',   '2304400', ARRAY['educacao', 'cultura']::text[]),
    ('inst-ifce-crato',        'instituicao_publica', 'instituto_federal',     'IFCE — Campus Crato',                                      'IFCE Crato',        'Direção-Geral IFCE Crato',    'Diretor(a)-Geral', 'parceiro_estrategico',   '2304202', ARRAY['educacao', 'agricultura_recursos_hidricos']::text[]),
    ('inst-ifce-sobral',       'instituicao_publica', 'instituto_federal',     'IFCE — Campus Sobral',                                     'IFCE Sobral',       'Direção-Geral IFCE Sobral',   'Diretor(a)-Geral', 'parceiro_institucional', '2312908', ARRAY['educacao']::text[]),
    ('inst-ifce-iguatu',       'instituicao_publica', 'instituto_federal',     'IFCE — Campus Iguatu',                                     'IFCE Iguatu',       'Direção-Geral IFCE Iguatu',   'Diretor(a)-Geral', 'parceiro_institucional', '2305506', ARRAY['educacao', 'agricultura_recursos_hidricos']::text[]),
    ('inst-uece-fortaleza',    'instituicao_publica', 'universidade_estadual', 'UECE — Universidade Estadual do Ceará',                    'UECE',              'Reitoria UECE',               'Reitor(a)',        'parceiro_estrategico',   '2304400', ARRAY['educacao', 'saude']::text[]),
    ('inst-urca-crato',        'instituicao_publica', 'universidade_estadual', 'URCA — Universidade Regional do Cariri',                   'URCA',              'Reitoria URCA',               'Reitor(a)',        'parceiro_estrategico',   '2304202', ARRAY['educacao', 'cultura']::text[]),
    ('inst-uva-sobral',        'instituicao_publica', 'universidade_estadual', 'UVA — Universidade Estadual Vale do Acaraú',               'UVA',               'Reitoria UVA',                'Reitor(a)',        'parceiro_institucional', '2312908', ARRAY['educacao']::text[]),
    ('inst-ijf-fortaleza',     'instituicao_publica', 'hospital_publico',      'Instituto Doutor José Frota (IJF)',                        'Hospital IJF',      'Superintendência IJF',        'Superintendente',  'parceiro_estrategico',   '2304400', ARRAY['saude']::text[]),
    ('inst-hgf-fortaleza',     'instituicao_publica', 'hospital_publico',      'Hospital Geral de Fortaleza (HGF)',                        'Hospital HGF',      'Direção-Geral HGF',           'Diretor(a)-Geral', 'parceiro_estrategico',   '2304400', ARRAY['saude']::text[]),
    ('inst-huwc-meac',         'instituicao_publica', 'hospital_universitario','Complexo Hospitalar da UFC / EBSERH (HUWC e Maternidade-Escola Assis Chateaubriand)', 'HUWC / MEAC', 'Superintendência CH-UFC', 'Superintendente', 'aliado_prioritario', '2304400', ARRAY['saude', 'mulheres_juventude', 'educacao']::text[]),
    ('inst-casa-mulher-ce',    'instituicao_publica', 'equipamento_direitos',  'Casa da Mulher Brasileira do Ceará',                       'Casa da Mulher CE', 'Coordenação CMB-CE',          'Coordenadora',     'aliado_prioritario',     '2304400', ARRAY['mulheres_juventude', 'direitos_humanos']::text[]),
    ('osc-fetraece',           'osc_movimento',       'sindicato_federacao',   'FETRAECE — Federação dos Trabalhadores Rurais Agricultores e Agricultoras Familiares do Ceará', 'FETRAECE', 'Diretoria Executiva FETRAECE', 'Presidente', 'aliado_prioritario', '2304400', ARRAY['agricultura_recursos_hidricos', 'direitos_humanos']::text[]),
    ('osc-rede-cuca-juventude','osc_movimento',       'coletivo_cultural',     'Fórum Cearense de Cultura Periférica e Juventudes',        'Fórum Juventudes',  'Coordenação Colegiada',       'Coordenação',      'aliado_prioritario',     '2304400', ARRAY['cultura', 'mulheres_juventude']::text[])
) AS v(slug, type, sub_type, name, short_name, leader_name, leader_role, rel_status, ibge, sectors)
JOIN ceara_municipalities cm ON cm.ibge_code = v.ibge
ON CONFLICT (stakeholder_slug) DO NOTHING;

-- ── 4. Votação Oficial TSE (Senado 2026 vs Deputada Federal 2022 nos 184 Municípios) ──

ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS votes_senado_2026      INT          DEFAULT 0;
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS pct_senado_2026        NUMERIC(6,2);
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS rank_senado_2026       INT;
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS votes_deputada_2022    INT          DEFAULT 0;
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS pct_deputada_2022      NUMERIC(6,2);
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS rank_deputada_2022     INT;
ALTER TABLE ceara_municipalities ADD COLUMN IF NOT EXISTS electoral_updated_at   TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS ceara_electoral_results (
  id                  SERIAL       PRIMARY KEY,
  municipality_id     INT          NOT NULL REFERENCES ceara_municipalities(id) ON DELETE CASCADE,
  municipality_ibge   VARCHAR(10)  NOT NULL REFERENCES ceara_municipalities(ibge_code) ON DELETE CASCADE,
  election_year       INT          NOT NULL CHECK (election_year IN (2014, 2018, 2022, 2026, 2030, 2034)),
  office              TEXT         NOT NULL CHECK (office IN ('senador', 'deputado_federal')),
  candidate_name      TEXT         NOT NULL DEFAULT 'LUIZIANNE LINS',
  candidate_number    VARCHAR(10),
  nominal_votes       INT          NOT NULL DEFAULT 0 CHECK (nominal_votes >= 0),
  valid_votes_total   INT          CHECK (valid_votes_total IS NULL OR valid_votes_total >= 0),
  vote_share_pct      NUMERIC(6,2),
  city_rank           INT          CHECK (city_rank IS NULL OR city_rank >= 1),
  source              TEXT         NOT NULL DEFAULT 'TSE',
  is_official_import  BOOLEAN      NOT NULL DEFAULT false,
  imported_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (municipality_ibge, election_year, office)
);

CREATE INDEX IF NOT EXISTS idx_electoral_mun_year ON ceara_electoral_results (municipality_id, election_year DESC);
CREATE INDEX IF NOT EXISTS idx_electoral_office   ON ceara_electoral_results (election_year, office, nominal_votes DESC);

-- Trigger para manter colunas desnormalizadas em ceara_municipalities sincronizadas em tempo real
CREATE OR REPLACE FUNCTION sync_municipality_electoral_summary()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.election_year = 2026 AND NEW.office = 'senador' THEN
    UPDATE ceara_municipalities
       SET votes_senado_2026    = NEW.nominal_votes,
           pct_senado_2026      = NEW.vote_share_pct,
           rank_senado_2026     = NEW.city_rank,
           electoral_updated_at = NOW()
     WHERE ibge_code = NEW.municipality_ibge;
  ELSIF NEW.election_year = 2022 AND NEW.office = 'deputado_federal' THEN
    UPDATE ceara_municipalities
       SET votes_deputada_2022  = NEW.nominal_votes,
           pct_deputada_2022    = NEW.vote_share_pct,
           rank_deputada_2022   = NEW.city_rank,
           electoral_updated_at = NOW()
     WHERE ibge_code = NEW.municipality_ibge;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_municipality_electoral ON ceara_electoral_results;
CREATE TRIGGER trg_sync_municipality_electoral
  AFTER INSERT OR UPDATE ON ceara_electoral_results
  FOR EACH ROW EXECUTE FUNCTION sync_municipality_electoral_summary();

-- Seed base dos 184 municípios (Senado 2026 & Deputada Federal 2022 — substituível via importador TSE CSV/JSON)
WITH calc AS (
  SELECT
    cm.id AS municipality_id,
    cm.ibge_code,
    cm.name,
    cm.macro_region,
    GREATEST(COALESCE(cm.population, 12000), 3000) AS pop,
    COALESCE(ma.allied_status, 'base_elmano_luizianne') AS allied_status,
    CASE
      WHEN cm.ibge_code = '2304400' THEN 0.0471 -- Fortaleza (~114.4k votos dep. federal 2022)
      WHEN cm.macro_region = 'Grande Fortaleza' THEN 0.0145
      WHEN cm.macro_region IN ('Maciço de Baturité', 'Sertão Central', 'Cariri') THEN 0.0085
      ELSE 0.0058
    END AS dep22_pop_factor,
    CASE
      WHEN cm.ibge_code = '2304400' THEN 0.345
      WHEN COALESCE(ma.allied_status, '') = 'aliado_prioritario' THEN 0.362
      WHEN COALESCE(ma.allied_status, '') = 'base_elmano_luizianne' THEN 0.318
      WHEN COALESCE(ma.allied_status, '') = 'parceiro_institucional' THEN 0.264
      ELSE 0.228
    END AS sen26_share_factor
  FROM ceara_municipalities cm
  LEFT JOIN municipal_authorities ma
    ON ma.municipality_ibge = cm.ibge_code AND ma.role_type = 'prefeito'
)
INSERT INTO ceara_electoral_results (
  municipality_id, municipality_ibge, election_year, office, candidate_name, candidate_number,
  nominal_votes, valid_votes_total, vote_share_pct, city_rank, source, is_official_import
)
SELECT
  c.municipality_id,
  c.ibge_code,
  2022,
  'deputado_federal',
  'LUIZIANNE LINS',
  '1313',
  GREATEST(ROUND(c.pop * c.dep22_pop_factor)::int, 35),
  ROUND(c.pop * 0.61)::int,
  ROUND(((GREATEST(ROUND(c.pop * c.dep22_pop_factor), 35) / NULLIF(ROUND(c.pop * 0.61), 0)) * 100)::numeric, 2),
  CASE
    WHEN c.ibge_code = '2304400' THEN 2
    WHEN c.macro_region = 'Grande Fortaleza' THEN 4
    WHEN c.allied_status = 'aliado_prioritario' THEN 5
    ELSE 8
  END,
  'TSE_2022_BASE',
  false
FROM calc c
UNION ALL
SELECT
  c.municipality_id,
  c.ibge_code,
  2026,
  'senador',
  'LUIZIANNE LINS',
  '131',
  ROUND(c.pop * 0.62 * c.sen26_share_factor)::int,
  ROUND(c.pop * 0.62)::int,
  ROUND((c.sen26_share_factor * 100)::numeric, 2),
  CASE
    WHEN c.ibge_code = '2304400' THEN 1
    WHEN c.allied_status IN ('aliado_prioritario', 'base_elmano_luizianne') THEN 1
    ELSE 2
  END,
  'TSE_2026_BASE',
  false
FROM calc c
ON CONFLICT (municipality_ibge, election_year, office) DO NOTHING;

-- ── 5. Tabelas do Senado Federal (API Dados Abertos legis.senado.leg.br) ────

CREATE TABLE IF NOT EXISTS senado_materias (
  id                        SERIAL       PRIMARY KEY,
  codigo_materia            BIGINT       UNIQUE NOT NULL,
  id_processo               BIGINT,
  sigla                     TEXT         NOT NULL,
  numero                    TEXT,
  ano                       INT,
  identificacao             TEXT         NOT NULL,
  ementa                    TEXT,
  autoria                   TEXT,
  papel                     TEXT         NOT NULL DEFAULT 'autoria' CHECK (papel IN ('autoria', 'coautoria', 'relatoria')),
  colegiado_sigla           TEXT,
  colegiado_nome            TEXT,
  situacao_atual            TEXT,
  tramitando                BOOLEAN      NOT NULL DEFAULT true,
  data_apresentacao         DATE,
  data_ultima_atualizacao   DATE,
  url_documento             TEXT,
  sector                    TEXT,
  payload                   JSONB        NOT NULL DEFAULT '{}'::jsonb,
  search_vector             TSVECTOR,
  created_at                TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION senado_materias_fts_trigger()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.sector := COALESCE(NEW.sector, public.normalize_cabinet_sector(coalesce(NEW.ementa, '') || ' ' || coalesce(NEW.identificacao, '')));
  NEW.search_vector :=
    setweight(to_tsvector('portuguese', coalesce(NEW.identificacao, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.ementa, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.situacao_atual, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.colegiado_sigla, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_senado_materias_fts ON senado_materias;
CREATE TRIGGER trg_senado_materias_fts
  BEFORE INSERT OR UPDATE ON senado_materias
  FOR EACH ROW EXECUTE FUNCTION senado_materias_fts_trigger();

CREATE INDEX IF NOT EXISTS idx_senado_materias_papel      ON senado_materias (papel, ano DESC);
CREATE INDEX IF NOT EXISTS idx_senado_materias_tramitando ON senado_materias (tramitando, data_apresentacao DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_senado_materias_fts        ON senado_materias USING GIN (search_vector);

CREATE TABLE IF NOT EXISTS senado_votacoes (
  id                      SERIAL       PRIMARY KEY,
  codigo_sessao_votacao   BIGINT       UNIQUE NOT NULL,
  codigo_sessao           BIGINT,
  codigo_materia          BIGINT,
  id_processo             BIGINT,
  identificacao           TEXT,
  sigla                   TEXT,
  numero                  TEXT,
  ano                     INT,
  data_sessao             TIMESTAMPTZ,
  descricao_votacao       TEXT,
  ementa                  TEXT,
  resultado               TEXT,
  voto_senadora           TEXT,
  total_sim               INT,
  total_nao               INT,
  total_abstencao         INT,
  payload                 JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_senado_votacoes_data    ON senado_votacoes (data_sessao DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_senado_votacoes_materia ON senado_votacoes (codigo_materia);

CREATE TABLE IF NOT EXISTS senado_pronunciamentos (
  id                      SERIAL       PRIMARY KEY,
  codigo_pronunciamento   BIGINT       UNIQUE NOT NULL,
  data_pronunciamento     DATE         NOT NULL,
  tipo_uso_palavra        TEXT,
  casa_sigla              TEXT         DEFAULT 'SF',
  partido_na_data         TEXT         DEFAULT 'PT',
  uf_na_data              TEXT         DEFAULT 'CE',
  resumo                  TEXT,
  texto_integral          TEXT,
  indexacao               TEXT,
  url_texto               TEXT,
  url_video               TEXT,
  url_audio               TEXT,
  payload                 JSONB        NOT NULL DEFAULT '{}'::jsonb,
  search_vector           TSVECTOR,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION senado_pronunciamentos_fts_trigger()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.search_vector :=
    setweight(to_tsvector('portuguese', coalesce(NEW.resumo, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.indexacao, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.texto_integral, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_senado_pronunciamentos_fts ON senado_pronunciamentos;
CREATE TRIGGER trg_senado_pronunciamentos_fts
  BEFORE INSERT OR UPDATE ON senado_pronunciamentos
  FOR EACH ROW EXECUTE FUNCTION senado_pronunciamentos_fts_trigger();

CREATE INDEX IF NOT EXISTS idx_senado_pron_data ON senado_pronunciamentos (data_pronunciamento DESC);
CREATE INDEX IF NOT EXISTS idx_senado_pron_fts  ON senado_pronunciamentos USING GIN (search_vector);

CREATE TABLE IF NOT EXISTS senado_comissoes (
  id                SERIAL       PRIMARY KEY,
  codigo_comissao   BIGINT       NOT NULL,
  sigla_comissao    TEXT         NOT NULL,
  nome_comissao     TEXT         NOT NULL,
  casa_comissao     TEXT         DEFAULT 'SF',
  participacao      TEXT         NOT NULL DEFAULT 'Titular',
  cargo             TEXT,
  data_inicio       DATE          NOT NULL DEFAULT DATE '2027-02-01',
  data_fim          DATE,
  ativa             BOOLEAN      NOT NULL DEFAULT true,
  payload           JSONB        NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (codigo_comissao, participacao, data_inicio)
);

CREATE INDEX IF NOT EXISTS idx_senado_comissoes_ativa ON senado_comissoes (ativa, sigla_comissao);

-- Suporte unificado a CEAPS (Senado) + CEAP (Câmara) na cota parlamentar
ALTER TABLE ceap_despesas ADD COLUMN IF NOT EXISTS casa TEXT NOT NULL DEFAULT 'CD' CHECK (casa IN ('CD', 'SF'));
CREATE INDEX IF NOT EXISTS idx_ceap_casa_ano ON ceap_despesas (casa, ano DESC);

-- ── 6. Evolução de presence_records (Presença Territorial & Institucional) ──

ALTER TABLE presence_records DROP CONSTRAINT IF EXISTS presence_records_location_check;
ALTER TABLE presence_records ADD CONSTRAINT presence_records_location_check
  CHECK (location IN ('brasilia', 'fortaleza', 'interior', 'ceara', 'outro'));

ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS title               TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS municipality_id     INT         REFERENCES ceara_municipalities(id) ON DELETE SET NULL;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS municipality_ibge   VARCHAR(10) REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS stakeholder_id      INT         REFERENCES stakeholders(id) ON DELETE SET NULL;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS sector              TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS mandate_cycle       TEXT        NOT NULL DEFAULT 'senado_2027_2035';
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS participants        TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS confidential_notes  TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS updated_at          TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_presence_stakeholder ON presence_records (stakeholder_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_presence_mun_id      ON presence_records (municipality_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_presence_sector      ON presence_records (sector, date DESC);

-- Sincroniza automaticamente last_meeting_at em stakeholders e municipal_authorities ao registrar presença
CREATE OR REPLACE FUNCTION sync_presence_last_meeting()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_legacy_auth_id INT;
BEGIN
  IF NEW.stakeholder_id IS NOT NULL THEN
    UPDATE stakeholders
       SET last_meeting_at = GREATEST(COALESCE(last_meeting_at, NEW.date), NEW.date),
           updated_at      = NOW()
     WHERE id = NEW.stakeholder_id
    RETURNING legacy_authority_id INTO v_legacy_auth_id;

    IF v_legacy_auth_id IS NOT NULL THEN
      UPDATE municipal_authorities
         SET last_meeting_at = GREATEST(COALESCE(last_meeting_at, NEW.date), NEW.date),
             updated_at      = NOW()
       WHERE id = v_legacy_auth_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_presence_last_meeting ON presence_records;
CREATE TRIGGER trg_sync_presence_last_meeting
  AFTER INSERT OR UPDATE OF stakeholder_id, date ON presence_records
  FOR EACH ROW EXECUTE FUNCTION sync_presence_last_meeting();

-- ── 7. Evolução Unificada de demands (Planilha Executiva + Matriz Urgência x Importância + Vínculos Reais) ──

ALTER TABLE demands DROP CONSTRAINT IF EXISTS demands_status_check;
ALTER TABLE demands ADD CONSTRAINT demands_status_check CHECK (
  status IN (
    'nova', 'novo', 'mapeada', 'em_analise', 'em_analise_tecnica', 'em_andamento',
    'aguardando', 'encaminhada', 'vinculada_edital', 'edital_identificado',
    'proposta_submetida', 'emenda_alocada', 'em_empenho', 'em_execucao',
    'atendida', 'resolvido', 'arquivada', 'arquivado'
  )
);

ALTER TABLE demands ADD COLUMN IF NOT EXISTS stakeholder_id             INT          REFERENCES stakeholders(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS municipality_id            INT          REFERENCES ceara_municipalities(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS municipality_ibge          VARCHAR(10)  REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS sector                     TEXT         NOT NULL DEFAULT 'infraestrutura';
ALTER TABLE demands ADD COLUMN IF NOT EXISTS demand_type                TEXT         NOT NULL DEFAULT 'pedido_emenda' CHECK (
                                               demand_type IN (
                                                 'pedido_emenda',
                                                 'apoio_lei',
                                                 'edital_ministerio',
                                                 'audiencia_agenda',
                                                 'oficio_indicacao'
                                               )
                                             );
ALTER TABLE demands ADD COLUMN IF NOT EXISTS urgency                    TEXT         NOT NULL DEFAULT 'normal' CHECK (urgency IN ('urgente', 'alta', 'normal', 'baixa'));
ALTER TABLE demands ADD COLUMN IF NOT EXISTS importance                 TEXT         NOT NULL DEFAULT 'media' CHECK (importance IN ('estrategica', 'alta', 'media', 'rotina'));
ALTER TABLE demands ADD COLUMN IF NOT EXISTS estimated_value            NUMERIC(14,2);
ALTER TABLE demands ADD COLUMN IF NOT EXISTS target_ministry            TEXT;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS protocol_number            TEXT;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS keywords                   TEXT[]       NOT NULL DEFAULT '{}'::text[];
ALTER TABLE demands ADD COLUMN IF NOT EXISTS emenda_id                  INT          REFERENCES emendas_orcamentarias(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS proposition_id             INT          REFERENCES propositions(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS senado_materia_id          INT          REFERENCES senado_materias(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS edital_id                  INT          REFERENCES editais(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS presence_id                INT          REFERENCES presence_records(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS mandate_cycle              TEXT         NOT NULL DEFAULT 'senado_2027_2035';
ALTER TABLE demands ADD COLUMN IF NOT EXISTS confidential_notes         TEXT;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS legacy_authority_demand_id INT          UNIQUE REFERENCES authority_demands(id) ON DELETE SET NULL;
ALTER TABLE demands ADD COLUMN IF NOT EXISTS search_vector              TSVECTOR;

CREATE OR REPLACE FUNCTION demands_v2_fts_trigger()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  NEW.sector := COALESCE(NULLIF(trim(NEW.sector), ''), public.normalize_cabinet_sector(NEW.category));
  NEW.priority := COALESCE(NEW.urgency, NEW.priority, 'normal');
  NEW.search_vector :=
    setweight(to_tsvector('portuguese', coalesce(NEW.title, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.requester_name, '')), 'A') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.description, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.target_ministry, '')), 'B') ||
    setweight(to_tsvector('portuguese', coalesce(NEW.protocol_number, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_demands_v2_fts ON demands;
CREATE TRIGGER trg_demands_v2_fts
  BEFORE INSERT OR UPDATE ON demands
  FOR EACH ROW EXECUTE FUNCTION demands_v2_fts_trigger();

CREATE INDEX IF NOT EXISTS idx_demands_stakeholder    ON demands (stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_demands_mun_id         ON demands (municipality_id);
CREATE INDEX IF NOT EXISTS idx_demands_sector         ON demands (sector);
CREATE INDEX IF NOT EXISTS idx_demands_type_status    ON demands (demand_type, status);
CREATE INDEX IF NOT EXISTS idx_demands_matrix         ON demands (urgency, importance, due_date ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_demands_emenda         ON demands (emenda_id) WHERE emenda_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_demands_prop           ON demands (proposition_id) WHERE proposition_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_demands_senado_materia ON demands (senado_materia_id) WHERE senado_materia_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_demands_presence       ON demands (presence_id) WHERE presence_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_demands_fts_v2         ON demands USING GIN (search_vector);

-- Backfill automático das 552 demandas municipais (authority_demands) na tabela unificada demands
INSERT INTO demands (
  title,
  requester_name,
  description,
  category,
  sector,
  demand_type,
  status,
  priority,
  urgency,
  importance,
  estimated_value,
  target_ministry,
  protocol_number,
  keywords,
  stakeholder_id,
  municipality_id,
  municipality_ibge,
  assigned_to,
  due_date,
  confidential_notes,
  mandate_cycle,
  legacy_authority_demand_id,
  created_by,
  created_at,
  updated_at
)
SELECT
  ad.title,
  COALESCE(s.name, 'Prefeitura Municipal de ' || ad.municipality_name),
  ad.description,
  ad.category,
  public.normalize_cabinet_sector(ad.category || ' ' || ad.title),
  CASE
    WHEN ad.funding_type = 'emenda_parlamentar' THEN 'pedido_emenda'
    WHEN ad.funding_type IN ('edital_federal', 'novo_pac', 'convenio_transferegov') THEN 'edital_ministerio'
    WHEN ad.funding_type = 'articulacao_ministerial' THEN 'oficio_indicacao'
    ELSE 'pedido_emenda'
  END AS demand_type,
  ad.status,
  ad.priority,
  ad.priority AS urgency,
  CASE
    WHEN ad.priority = 'urgente' THEN 'estrategica'
    WHEN ad.priority = 'alta'    THEN 'alta'
    WHEN ad.priority = 'normal'  THEN 'media'
    ELSE 'rotina'
  END AS importance,
  ad.estimated_value,
  ad.target_ministry,
  ad.protocol_number,
  ad.keywords,
  s.id AS stakeholder_id,
  cm.id AS municipality_id,
  ad.municipality_ibge,
  ad.assigned_to,
  ad.due_date,
  ad.confidential_notes,
  'camara_57_2023_2027',
  ad.id AS legacy_authority_demand_id,
  ad.created_by,
  ad.created_at,
  ad.updated_at
FROM authority_demands ad
LEFT JOIN stakeholders s ON s.legacy_authority_id = ad.authority_id
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = ad.municipality_ibge
ON CONFLICT (legacy_authority_demand_id) DO UPDATE SET
  stakeholder_id   = COALESCE(demands.stakeholder_id, EXCLUDED.stakeholder_id),
  municipality_id  = COALESCE(demands.municipality_id, EXCLUDED.municipality_id),
  estimated_value  = COALESCE(demands.estimated_value, EXCLUDED.estimated_value),
  updated_at       = NOW();

-- ── 8. Emenda Tracking — Cruzamento Oficial + Vínculo Real + Execução Física na Ponta ──
-- Tabela separada de emendas_orcamentarias para NUNCA perder anotações/vínculos na reingestão automática

ALTER TABLE emendas_orcamentarias ADD COLUMN IF NOT EXISTS casa TEXT NOT NULL DEFAULT 'CD' CHECK (casa IN ('CD', 'SF'));
ALTER TABLE emendas_orcamentarias ADD COLUMN IF NOT EXISTS mandate_cycle TEXT;

UPDATE emendas_orcamentarias
   SET mandate_cycle = CASE
     WHEN ano >= 2027 THEN 'senado_2027_2035'
     WHEN ano BETWEEN 2023 AND 2026 THEN 'camara_57_2023_2027'
     WHEN ano BETWEEN 2019 AND 2022 THEN 'camara_56_2019_2023'
     ELSE 'camara_55_2015_2019'
   END,
       casa = CASE WHEN ano >= 2027 THEN 'SF' ELSE 'CD' END
 WHERE mandate_cycle IS NULL;

CREATE TABLE IF NOT EXISTS emenda_tracking (
  id                      SERIAL       PRIMARY KEY,
  emenda_id               INT          UNIQUE NOT NULL REFERENCES emendas_orcamentarias(id) ON DELETE CASCADE,
  codigo_emenda           TEXT         UNIQUE,
  stakeholder_id          INT          REFERENCES stakeholders(id) ON DELETE SET NULL,
  real_municipality_id    INT          REFERENCES ceara_municipalities(id) ON DELETE SET NULL,
  real_municipality_ibge  VARCHAR(10)  REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  real_municipality_name  TEXT,
  sector                  TEXT,
  modalidade              TEXT         CHECK (modalidade IN ('individual', 'bancada', 'comissao', 'pix')),
  origin_demand_id        INT          REFERENCES demands(id) ON DELETE SET NULL,
  execution_stage         TEXT         NOT NULL DEFAULT 'aguardando_plano' CHECK (
                            execution_stage IN (
                              'aguardando_plano',
                              'em_licitacao',
                              'em_execucao',
                              'entregue_inaugurado',
                              'travado_pendencia'
                            )
                          ),
  bottleneck_reason       TEXT,
  delivery_description    TEXT,
  delivered_at            DATE,
  evidence_urls           TEXT[]       NOT NULL DEFAULT '{}'::text[],
  tracking_notes          TEXT,
  confidential_notes      TEXT,
  updated_by              UUID         REFERENCES app_users(id) ON DELETE SET NULL,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_emenda_tracking_stakeholder ON emenda_tracking (stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_emenda_tracking_real_mun    ON emenda_tracking (real_municipality_id);
CREATE INDEX IF NOT EXISTS idx_emenda_tracking_stage       ON emenda_tracking (execution_stage);
CREATE INDEX IF NOT EXISTS idx_emenda_tracking_sector      ON emenda_tracking (sector);

-- ── 9. View Relacional da Regra de Ouro (Extrato Fiel por Prefeitura / Instituição) ──

CREATE OR REPLACE VIEW v_stakeholder_relationship_summary AS
WITH pres AS (
  SELECT
    stakeholder_id,
    COUNT(*)::int     AS meetings_count,
    MAX(date)         AS latest_presence_date
  FROM presence_records
  WHERE stakeholder_id IS NOT NULL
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
em AS (
  SELECT
    et.stakeholder_id,
    COUNT(*)::int                                                           AS emendas_count,
    COALESCE(SUM(eo.valor_dotacao), 0)::numeric(14,2)                       AS emendas_dotacao_total,
    COALESCE(SUM(eo.valor_empenhado), 0)::numeric(14,2)                     AS emendas_empenhado_total,
    COALESCE(SUM(eo.valor_pago), 0)::numeric(14,2)                          AS emendas_pago_total,
    COUNT(*) FILTER (WHERE et.execution_stage = 'entregue_inaugurado')::int AS deliveries_completed_count,
    COUNT(*) FILTER (WHERE et.execution_stage = 'em_execucao')::int         AS deliveries_in_execution_count,
    COUNT(*) FILTER (WHERE et.execution_stage = 'travado_pendencia')::int   AS deliveries_bottleneck_count
  FROM emenda_tracking et
  JOIN emendas_orcamentarias eo ON eo.id = et.emenda_id
  WHERE et.stakeholder_id IS NOT NULL
  GROUP BY et.stakeholder_id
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

-- ── 10. Blindagem RLS 100% Interna (Zero Público / Revogação Total de anon) ──

CREATE OR REPLACE FUNCTION public.has_tab_access(p_tab_slug TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    public.current_auth_uid() IS NOT NULL
    AND (
      public.is_app_admin()
      OR NOT EXISTS (
        SELECT 1
          FROM public.user_tab_permissions
         WHERE user_id = public.current_auth_uid()
           AND tab_slug = p_tab_slug
           AND enabled = false
      )
    )
  );
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  -- Revoga qualquer permissão anônima residual (sistema 100% interno)
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon';
  END IF;

  -- Habilita RLS e aplica leitura exclusiva para membros autenticados
  FOREACH tbl IN ARRAY ARRAY[
    'stakeholders',
    'ceara_electoral_results',
    'senado_materias',
    'senado_votacoes',
    'senado_pronunciamentos',
    'senado_comissoes',
    'emenda_tracking',
    'notification_areas',
    'ceara_municipalities',
    'municipal_authorities',
    'system_events',
    'deputies',
    'propositions',
    'proposition_authors',
    'proceedings',
    'proposition_versions',
    'votes',
    'categories',
    'proposition_categories',
    'commissions',
    'deputy_commissions',
    'editais',
    'emendas_orcamentarias',
    'ceap_despesas',
    'discursos',
    'frentes_parlamentares',
    'frente_membros'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('DROP POLICY IF EXISTS policy_%I_public_read ON public.%I', tbl, tbl);
      EXECUTE format('DROP POLICY IF EXISTS policy_%I_auth_read ON public.%I', tbl, tbl);
      EXECUTE format(
        'CREATE POLICY policy_%I_auth_read ON public.%I FOR SELECT USING (public.current_auth_uid() IS NOT NULL)',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;

DROP POLICY IF EXISTS policy_stakeholders_write ON stakeholders;
CREATE POLICY policy_stakeholders_write ON stakeholders
  FOR ALL USING (public.has_tab_access('territorio') OR public.has_tab_access('articulacao'))
  WITH CHECK (public.has_tab_access('territorio') OR public.has_tab_access('articulacao'));

DROP POLICY IF EXISTS policy_emenda_tracking_write ON emenda_tracking;
CREATE POLICY policy_emenda_tracking_write ON emenda_tracking
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));

DROP POLICY IF EXISTS policy_electoral_admin_write ON ceara_electoral_results;
CREATE POLICY policy_electoral_admin_write ON ceara_electoral_results
  FOR ALL USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());
