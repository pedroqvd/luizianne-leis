-- 028 — Livro de Presença do Gabinete (Reuniões 1:N Presentes, Diretório de Visitantes e Dados Reais 2025–2026)
-- Modela fielmente a Folha Oficial de Presença física do Gabinete (Data + Pauta + Encaminhamento + Presentes)
-- e importa integralmente os atendimentos presenciais reais de 2025 e 2026 (excluindo ligações telefônicas).

-- ── 1. Evolução da tabela presence_records (Cabeçalho da Reunião / Atendimento) ──────────
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS external_sheet_key TEXT UNIQUE;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS date_is_approx     BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS pauta              TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS encaminhamento     TEXT;
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS attended_by        TEXT[]  NOT NULL DEFAULT '{}'::text[];
ALTER TABLE presence_records ADD COLUMN IF NOT EXISTS attendees_count    INT     NOT NULL DEFAULT 1;

-- Permite UPDATE por quem tem acesso à aba presenca
DROP POLICY IF EXISTS policy_presence_update ON presence_records;
CREATE POLICY policy_presence_update ON presence_records
  FOR UPDATE USING (has_tab_access('presenca'));

-- ── 2. Diretório Único de Visitantes / Contatos Individuais (cabinet_contacts) ───────────
CREATE TABLE IF NOT EXISTS cabinet_contacts (
  id                 SERIAL       PRIMARY KEY,
  contact_key        TEXT         UNIQUE NOT NULL,
  full_name          TEXT         NOT NULL,
  normalized_name    TEXT         NOT NULL,
  organization_name  TEXT,
  role_title         TEXT,
  phone              TEXT,
  phone_digits       TEXT,
  email              TEXT,
  social_handle      TEXT,
  locality_raw       TEXT,
  stakeholder_id     INT          REFERENCES stakeholders(id) ON DELETE SET NULL,
  municipality_id    INT          REFERENCES ceara_municipalities(id) ON DELETE SET NULL,
  municipality_ibge  VARCHAR(10)  REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  visits_count       INT          NOT NULL DEFAULT 0,
  first_visit_at     DATE,
  last_visit_at      DATE,
  notes              TEXT,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cabinet_contacts_name  ON cabinet_contacts (normalized_name);
CREATE INDEX IF NOT EXISTS idx_cabinet_contacts_phone ON cabinet_contacts (phone_digits) WHERE phone_digits IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cabinet_contacts_stk   ON cabinet_contacts (stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_cabinet_contacts_mun   ON cabinet_contacts (municipality_id);

-- ── 3. Presentes por Reunião — Linhas da Folha de Presença (presence_attendees) ──────────
CREATE TABLE IF NOT EXISTS presence_attendees (
  id                 SERIAL       PRIMARY KEY,
  presence_id        INT          NOT NULL REFERENCES presence_records(id) ON DELETE CASCADE,
  contact_id         INT          REFERENCES cabinet_contacts(id) ON DELETE SET NULL,
  stakeholder_id     INT          REFERENCES stakeholders(id) ON DELETE SET NULL,
  municipality_id    INT          REFERENCES ceara_municipalities(id) ON DELETE SET NULL,
  municipality_ibge  VARCHAR(10)  REFERENCES ceara_municipalities(ibge_code) ON DELETE SET NULL,
  position_order     INT          NOT NULL DEFAULT 1,
  attendee_name      TEXT         NOT NULL,
  organization_name  TEXT,
  role_title         TEXT,
  phone              TEXT,
  email              TEXT,
  social_handle      TEXT,
  locality_raw       TEXT,
  observations       TEXT,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE (presence_id, position_order)
);

CREATE INDEX IF NOT EXISTS idx_presence_attendees_pres ON presence_attendees (presence_id);
CREATE INDEX IF NOT EXISTS idx_presence_attendees_cont ON presence_attendees (contact_id);
CREATE INDEX IF NOT EXISTS idx_presence_attendees_stk  ON presence_attendees (stakeholder_id);
CREATE INDEX IF NOT EXISTS idx_presence_attendees_mun  ON presence_attendees (municipality_id);

-- Chave idempotente para demandas reais extraídas de reuniões
ALTER TABLE demands ADD COLUMN IF NOT EXISTS external_demand_key TEXT UNIQUE;

-- ── 4. Segurança RLS (100% Interno — Zero Anon) ──────────────────────────────────────────
ALTER TABLE cabinet_contacts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE presence_attendees ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE cabinet_contacts FROM anon';
    EXECUTE 'REVOKE ALL ON TABLE presence_attendees FROM anon';
  END IF;
END $$;

DROP POLICY IF EXISTS policy_cabinet_contacts_read  ON cabinet_contacts;
CREATE POLICY policy_cabinet_contacts_read  ON cabinet_contacts FOR SELECT USING (current_auth_uid() IS NOT NULL);
DROP POLICY IF EXISTS policy_cabinet_contacts_write ON cabinet_contacts;
CREATE POLICY policy_cabinet_contacts_write ON cabinet_contacts FOR ALL USING (has_tab_access('presenca')) WITH CHECK (has_tab_access('presenca'));

DROP POLICY IF EXISTS policy_presence_attendees_read  ON presence_attendees;
CREATE POLICY policy_presence_attendees_read  ON presence_attendees FOR SELECT USING (current_auth_uid() IS NOT NULL);
DROP POLICY IF EXISTS policy_presence_attendees_write ON presence_attendees;
CREATE POLICY policy_presence_attendees_write ON presence_attendees FOR ALL USING (has_tab_access('presenca')) WITH CHECK (has_tab_access('presenca'));

-- ── 5. Cadastro das Instituições, Hospitais, Sindicatos e OSCs Reais das Planilhas ───────

INSERT INTO stakeholders (
  stakeholder_slug, type, sub_type, name, short_name,
  municipality_id, municipality_ibge, municipality_name, macro_region,
  relationship_status, mandate_period, sectors, active
)
SELECT
  v.slug, v.stype, v.sub, v.name, v.short,
  cm.id, cm.ibge_code, cm.name, cm.macro_region,
  'parceiro_institucional', 'permanente', v.secs, true
FROM (VALUES
  ('inst-ufc-reitoria', 'instituicao_publica', 'universidade_federal', 'Universidade Federal do Ceará — Reitoria e Campi Capital', 'UFC Fortaleza', '2304400', '{"educacao", "saude"}'::text[]),
  ('inst-ifce-reitoria', 'instituicao_publica', 'instituto_federal', 'IFCE — Instituto Federal do Ceará (Reitoria e Fortaleza)', 'IFCE Fortaleza', '2304400', '{"educacao"}'::text[]),
  ('inst-ifce-crato', 'instituicao_publica', 'instituto_federal', 'IFCE — Campus Crato', 'IFCE Crato', '2304202', '{"educacao"}'::text[]),
  ('inst-ifce-cedro', 'instituicao_publica', 'instituto_federal', 'IFCE — Campus Cedro', 'IFCE Cedro', '2303808', '{"educacao"}'::text[]),
  ('inst-ifce-juazeiro', 'instituicao_publica', 'instituto_federal', 'IFCE — Campus Juazeiro do Norte', 'IFCE Juazeiro', '2307304', '{"educacao"}'::text[]),
  ('inst-ifce-umirim', 'instituicao_publica', 'instituto_federal', 'IFCE — Campus Umirim', 'IFCE Umirim', '2313757', '{"educacao"}'::text[]),
  ('inst-ufca-juazeiro', 'instituicao_publica', 'universidade_federal', 'UFCA — Universidade Federal do Cariri', 'UFCA', '2307304', '{"educacao"}'::text[]),
  ('inst-unilab-redencao', 'instituicao_publica', 'universidade_federal', 'UNILAB — Universidade da Integração Internacional da Lusofonia Afro-Brasileira', 'UNILAB', '2311603', '{"educacao", "direitos_humanos"}'::text[]),
  ('inst-embrapa-sobral', 'instituicao_publica', 'pesquisa_agropecuaria', 'Embrapa Caprinos e Ovinos — Sobral', 'Embrapa Sobral', '2312908', '{"agricultura_recursos_hidricos"}'::text[]),
  ('inst-santa-casa-sobral', 'instituicao_publica', 'hospital_filantropico', 'Santa Casa de Misericórdia de Sobral', 'Santa Casa de Sobral', '2312908', '{"saude"}'::text[]),
  ('inst-santa-casa-fortaleza', 'instituicao_publica', 'hospital_filantropico', 'Santa Casa de Misericórdia de Fortaleza', 'Santa Casa Fortaleza', '2304400', '{"saude"}'::text[]),
  ('inst-hosp-santa-luzia-aracati', 'instituicao_publica', 'hospital_maternidade', 'Hospital e Maternidade Santa Luzia de Marillac — Aracati', 'Maternidade Santa Luzia', '2301109', '{"saude", "mulheres_juventude"}'::text[]),
  ('inst-hosp-sao-vicente-barbalha', 'instituicao_publica', 'hospital_maternidade', 'Hospital Maternidade São Vicente de Paulo — Barbalha', 'Hosp. São Vicente Barbalha', '2301901', '{"saude"}'::text[]),
  ('inst-cbmce', 'instituicao_publica', 'seguranca_defesa_civil', 'Corpo de Bombeiros Militar do Estado do Ceará (CBMCE)', 'CBMCE', '2304400', '{"infraestrutura", "direitos_humanos"}'::text[]),
  ('inst-dpge-ce', 'instituicao_publica', 'justica_defensoria', 'Defensoria Pública Geral do Estado do Ceará (DPGE-CE)', 'Defensoria Pública CE', '2304400', '{"direitos_humanos"}'::text[]),
  ('inst-oab-ce', 'instituicao_publica', 'conselho_ordem', 'Ordem dos Advogados do Brasil — Secção Ceará (OAB/CE)', 'OAB/CE', '2304400', '{"direitos_humanos"}'::text[]),
  ('inst-cau-ce', 'instituicao_publica', 'conselho_ordem', 'Conselho de Arquitetura e Urbanismo do Ceará (CAU/CE)', 'CAU/CE', '2304400', '{"infraestrutura"}'::text[]),
  ('inst-coren-ce', 'instituicao_publica', 'conselho_ordem', 'Conselho Regional de Enfermagem do Ceará (COREN-CE)', 'COREN-CE', '2304400', '{"saude"}'::text[]),
  ('osc-casa-menor-fortaleza', 'osc_movimento', 'osc_infancia_juventude', 'Casa do Menor São Miguel Arcanjo', 'Casa do Menor', '2304400', '{"direitos_humanos", "mulheres_juventude"}'::text[]),
  ('osc-apeoc', 'osc_movimento', 'sindicato_educacao', 'Sindicato APEOC — Professores e Servidores da Educação do Ceará', 'Sindicato APEOC', '2304400', '{"educacao"}'::text[]),
  ('osc-sindsifce', 'osc_movimento', 'sindicato_educacao', 'SINDSIFCE — Sindicato dos Servidores do IFCE', 'SINDSIFCE', '2304400', '{"educacao"}'::text[]),
  ('osc-conacs-ce', 'osc_movimento', 'sindicato_saude', 'CONACS / SINDACSE — Agentes Comunitários de Saúde e Combate às Endemias', 'CONACS / ACE-ACS', '2304400', '{"saude"}'::text[]),
  ('osc-sindiodonto-ce', 'osc_movimento', 'sindicato_saude', 'Sindiodonto-CE — Sindicato dos Odontologistas do Ceará', 'Sindiodonto-CE', '2304400', '{"saude"}'::text[]),
  ('osc-sindfarmaceuticos-ce', 'osc_movimento', 'sindicato_saude', 'Sindicato dos Farmacêuticos do Estado do Ceará (Sinfarce)', 'Sinfarce', '2304400', '{"saude"}'::text[]),
  ('osc-sindsaude-ce', 'osc_movimento', 'sindicato_saude', 'Sindsaúde Ceará — Sindicato dos Empregados em Estabelecimentos de Serviços de Saúde', 'Sindsaúde-CE', '2304400', '{"saude"}'::text[]),
  ('osc-fetrace-sintratel', 'osc_movimento', 'sindicato_trabalhadores', 'FETRACE / SINTRATEL — Trabalhadores do Comércio, Serviços e Telemarketing do Ceará', 'FETRACE / SINTRATEL', '2304400', '{"direitos_humanos"}'::text[]),
  ('osc-mova-se', 'osc_movimento', 'sindicato_servidores', 'Sindicato Mova-se — Trabalhadores no Serviço Público Estadual do Ceará', 'Sindicato Mova-se', '2304400', '{"direitos_humanos", "mulheres_juventude"}'::text[]),
  ('osc-cotralp', 'osc_movimento', 'cooperativa_transporte', 'COTRALP — Cooperativa de Transporte Alternativo de Passageiros', 'COTRALP', '2309607', '{"infraestrutura"}'::text[]),
  ('osc-unizika', 'osc_movimento', 'associacao_saude', 'UNIZIKA — Associação das Famílias Vítimas da Síndrome Congênita do Zika Vírus', 'UNIZIKA', '2304400', '{"saude", "direitos_humanos"}'::text[]),
  ('osc-ami-iguatu', 'osc_movimento', 'associacao_mulheres', 'Associação das Mulheres Mastectomizadas de Iguatu (AMI — Toque de Vida)', 'AMI Iguatu', '2305506', '{"saude", "mulheres_juventude"}'::text[]),
  ('osc-desafio-nova-vida', 'osc_movimento', 'osc_assistencia', 'ONG Desafio Nova Vida', 'Desafio Nova Vida', '2304400', '{"direitos_humanos", "saude"}'::text[]),
  ('osc-nhr-brasil', 'osc_movimento', 'osc_saude', 'Fundação NHR Brasil', 'NHR Brasil', '2304400', '{"saude", "direitos_humanos"}'::text[]),
  ('osc-aface-cultura', 'osc_movimento', 'coletivo_cultural', 'AFACE / Rede de Festivais de Arte e Cultura do Ceará', 'AFACE Cultura', '2304400', '{"cultura"}'::text[]),
  ('osc-pacto-contra-fome', 'osc_movimento', 'osc_nacional', 'Instituto Pacto Contra a Fome', 'Pacto Contra a Fome', NULL, '{"direitos_humanos", "agricultura_recursos_hidricos"}'::text[]),
  ('osc-andes-sn', 'osc_movimento', 'sindicato_nacional', 'ANDES-SN — Sindicato Nacional dos Docentes das Instituições de Ensino Superior', 'ANDES-SN', '2304400', '{"educacao"}'::text[])
) AS v(slug, stype, sub, name, short, ibge, secs)
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = v.ibge
ON CONFLICT (stakeholder_slug) DO UPDATE SET
  name = EXCLUDED.name,
  short_name = EXCLUDED.short_name,
  sectors = EXCLUDED.sectors,
  updated_at = now();


-- ── 6. Importação dos Indivíduos / Visitantes Únicos (cabinet_contacts) ──────────────────
INSERT INTO cabinet_contacts (
  contact_key, full_name, normalized_name, organization_name, role_title,
  phone, phone_digits, email, social_handle, locality_raw,
  stakeholder_id, municipality_id, municipality_ibge
)
SELECT
  v.ckey, v.fname, v.nname, v.org, v.role_t,
  v.phone, v.digits, v.email, v.social, v.loc_raw,
  s.id, cm.id, cm.ibge_code
FROM (VALUES
  ('tel-85996683402-fran', 'Francisco Xavier', 'FRANCISCO XAVIER', 'AACEMB - SINDRA CSE', 'ACE', '85 99668-3402', '85996683402', NULL, 'faxb_7', 'Baturitè', 'osc-conacs-ce', '2302107'),
  ('tel-85989099312-paul', 'Paula Veneza', 'PAULA VENEZA', 'CONACS', 'ACS', '85 989099312', '85989099312', NULL, 'paula_veneza', 'Eusébio', 'osc-conacs-ce', '2304285'),
  ('tel-88992270619-osca', 'Oscar Alves', 'OSCAR ALVES', 'CONACS', 'ACS', '88 992270619', '88992270619', NULL, NULL, 'Quixerambim', 'osc-conacs-ce', '2311405'),
  ('tel-85999834842-past', 'Pastor Costa Neto', 'PASTOR COSTA NETO', 'CCVIDEIRA', 'Pastor', '85 999834842', '85999834842', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85999102888-fran', 'Francisco Alves', 'FRANCISCO ALVES', 'SINSFUPECE', 'Coord. Geral', '85 999102888', '85999102888', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85981286561-mano', 'Manoel Deodato', 'MANOEL DEODATO', 'Prefeitura de Canidé', 'Asistente de Prefeito', '85 98128-6561', '85981286561', NULL, NULL, 'Canindé', 'prefeitura-2302800', '2302800'),
  ('tel-85981585758-dani', 'Daniel Bie', 'DANIEL BIE', 'prefeitura Itatira', 'Secertário de Articulação', '85 981585758', '85981585758', NULL, NULL, 'Itatira', 'prefeitura-2306603', '2306603'),
  ('tel-85996104215-wlad', 'Wladia Medeiros', 'WLADIA MEDEIROS', 'COREN Ceará', 'Enfermeira', '85 996104215', '85996104215', NULL, 'wladiapontes@hotmail', 'Fortaleza', 'inst-coren-ce', '2304400'),
  ('tel-88996250016-fran', 'Francisca Saraiva', 'FRANCISCA SARAIVA', 'Associação das Mulheres AMI', 'Presidente', '88 996250016', '88996250016', NULL, NULL, 'Iguatu/CE', 'osc-ami-iguatu', '2305506'),
  ('tel-88992117376-luma', 'Luma Andrade', 'LUMA ANDRADE', 'UNILAB', 'Professora', '88 992117376', '88992117376', NULL, NULL, 'Redenção/Fortaleza', 'inst-unilab-redencao', '2304400'),
  ('tel-85996942708-luca', 'Lucas Arruda', 'LUCAS ARRUDA', 'Prefeito de Mulungu', 'Prefeito', '85 996942708', '85996942708', NULL, NULL, 'Mulungu', 'prefeitura-2309102', '2309102'),
  ('tel-88997012527-marc', 'Marcel Mendonça', 'MARCEL MENDONCA', 'IFCE - Reitoria', 'Pró Reitor de Gestão e Pessoas', '88 997012527', '88997012527', NULL, NULL, 'Fortaleza', 'inst-ifce-reitoria', '2304400'),
  ('tel-85996696621-adri', 'Adriana Costa', 'ADRIANA COSTA', 'IFCE- Fortaleza', 'Diretora Geral da Creche', '85 996696621', '85996696621', NULL, NULL, 'Fortaleza', 'inst-ifce-reitoria', '2304400'),
  ('tel-85984237821-mari', 'Maria Michele', 'MARIA MICHELE', 'IFCE- UMIRIM', 'Diretora Geral', '85 984237821', '85984237821', NULL, NULL, 'Fortaleza', 'inst-ifce-umirim', '2304400'),
  ('tel-85992926612-luci', 'Luciana Arrais', 'LUCIANA ARRAIS', 'UNIZIKA', 'Presidente', '85 992926612', '85992926612', NULL, NULL, 'Fortaleza', 'osc-unizika', '2304400'),
  ('tel-88992155314-palo', 'Paloma Timbó', 'PALOMA TIMBO', NULL, 'Vereadora', '88 992155314', '88992155314', NULL, NULL, 'Tamboril/CE', NULL, '2313203'),
  ('tel-85988148284-nilm', 'Nilmar', 'NILMAR', 'Mov. De Pessoas com Deficiência', NULL, '85 988148284', '85988148284', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85986045555-mari', 'Maria Elizandra', 'MARIA ELIZANDRA', 'ONG Desafio Nova Vida', 'Administrativo', '85 986045555', '85986045555', NULL, NULL, 'Fortaleza', 'osc-desafio-nova-vida', '2304400'),
  ('tel-85985466782-mari', 'Maria do Carmo', 'MARIA DO CARMO', 'ONG Desafio Nova Vida', 'Presidente', '85 985466782', '85985466782', NULL, NULL, 'Maracaú/CE', 'osc-desafio-nova-vida', '2307650'),
  ('tel-85996249996-alri', 'Alrineide Pereira', 'ALRINEIDE PEREIRA', 'UFC (SINTUFCE)', 'Servidora pública', '85 996249996', '85996249996', NULL, NULL, 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-85988153637-rita', 'Rita de Cássia', 'RITA DE CASSIA', 'UFC', 'Servidor pùblico', '85 988153637', '85988153637', NULL, NULL, 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-88997709457-yago', 'Yago Rodrigues', 'YAGO RODRIGUES', 'UFCA', 'servidor público', '88 997709457', '88997709457', NULL, NULL, NULL, 'inst-ufca-juazeiro', NULL),
  ('tel-88981194500-joan', 'Joanes Sampaio', 'JOANES SAMPAIO', NULL, 'Vereador', '88 981194500', '88981194500', NULL, NULL, 'Barbalho/CE', 'inst-hosp-sao-vicente-barbalha', '2301901'),
  ('tel-8588777096-rene', 'Renezito', 'RENEZITO', NULL, NULL, '85 88777096', '8588777096', NULL, NULL, NULL, NULL, NULL),
  ('tel-85991696367-anto', 'Antônio Claudio', 'ANTONIO CLAUDIO', 'COTRALP', 'Presidente', '85 991696367', '85991696367', NULL, NULL, 'Pacajus/CE', 'osc-cotralp', '2309607'),
  ('tel-85992314420-jose', 'José Ivan', 'JOSE IVAN', 'COTRALP', 'Presidente', '85 992314420', '85992314420', NULL, NULL, 'Fortaleza', 'osc-cotralp', '2304400'),
  ('tel-8899150799-fran', 'Francisco Sousa', 'FRANCISCO SOUSA', 'COTRALP', NULL, '88 99150799', '8899150799', NULL, NULL, 'Iguatu/CE', 'osc-cotralp', '2305506'),
  ('tel-85992031143-dani', 'Daniel Assunção', 'DANIEL ASSUNCAO', 'COTRALP', 'Diretor Financeiro', '85 992031143', '85992031143', NULL, NULL, 'Pacajus/CE', 'osc-cotralp', '2309607'),
  ('tel-88998623700-kenn', 'Kennedy Vasconcelos', 'KENNEDY VASCONCELOS', 'UFC/ ENGARQUIFE', 'Engenheiro Civil', '88 998623700', '88998623700', NULL, NULL, 'Ceará', 'inst-ufc-reitoria', NULL),
  ('tel-88999215898-ana', 'Ana Clara R. Cavalcante', 'ANA CLARA R CAVALCANTE', 'Embrapa', 'Pesquisadora/ Chefe Geral', '88 999215898', '88999215898', NULL, 'anaclara_cavalcant', 'Sobral/CE', 'inst-embrapa-sobral', '2312908'),
  ('tel-85997123828-irma', 'Irmã Patricia', 'IRMA PATRICIA', NULL, 'Irmã/Freira', '85 997123828', '85997123828', NULL, NULL, 'Aracati', 'inst-hosp-santa-luzia-aracati', '2301109'),
  ('tel-85988500001-irma', 'Irmã Maria da Graça', 'IRMA MARIA DA GRACA', 'Hospita Maternidade Santa Luzia', 'Irmã/Freira', '85 988500001', '85988500001', NULL, NULL, 'Aracati', 'inst-hosp-santa-luzia-aracati', '2301109'),
  ('tel-88999991920-juni', 'Júnior Porto', 'JUNIOR PORTO', 'Hospita Maternidade Santa Luzia', NULL, '88 999991920', '88999991920', NULL, NULL, 'Aracati', 'inst-hosp-santa-luzia-aracati', '2301109'),
  ('tel-88998056000-alex', 'Alex Nunes', 'ALEX NUNES', NULL, 'Prefeito', '88 998056000', '88998056000', NULL, NULL, 'Tianguá', 'prefeitura-2313401', '2313401'),
  ('tel-85985051845-jose', 'Jose Maria Castro', 'JOSE MARIA CASTRO', 'UFC', NULL, '85 985051845', '85985051845', NULL, NULL, 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-21997136906-luci', 'Lúcia Cardoso', 'LUCIA CARDOSO', 'Casa do Menor', NULL, '21 997136906', '21997136906', NULL, NULL, 'Fortaleza', 'osc-casa-menor-fortaleza', '2304400'),
  ('tel-85981573410-marc', 'Marcelo Nascimento', 'MARCELO NASCIMENTO', 'Sindigás', NULL, '85 981573410', '85981573410', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85987083167-jose', 'José Eudo da Silva', 'JOSE EUDO DA SILVA', 'Povos Ciganos', NULL, '85 987083167', '85987083167', NULL, 'povocigano.ceara - ASPRECEC', 'Caucaia', NULL, '2303709'),
  ('tel-85999179856-capi', 'Capitã Samara Dantas', 'CAPITA SAMARA DANTAS', 'Corpo de Bombeiros Militar', 'Assessora Institucional', '85 99917-9856', '85999179856', NULL, 'samara.cap', 'Fortaleza', 'inst-cbmce', '2304400'),
  ('tel-85997679310-mari', 'Mário', 'MARIO', 'Secretaria governo', 'PM', '85 997679310', '85997679310', NULL, NULL, 'Pindoretama', 'inst-cbmce', '2310852'),
  ('tel-85988427724-marc', 'Marcio', 'MARCIO', 'Secretaria governo', 'PM', '85 988427724', '85988427724', NULL, 'marciofreires', 'Pindoretama', 'inst-cbmce', '2310852'),
  ('tel-85986874118-dede', 'Dédé Soldado', 'DEDE SOLDADO', 'Prefeito', 'Prefeito', '85 986874118', '85986874118', NULL, 'prefeitodedesoldado', 'Pindoretama', 'inst-cbmce', '2310852'),
  ('tel-89987130014-raqu', 'Raquel', 'RAQUEL', 'UFC', 'Arquiteta', '89 987130014', '89987130014', NULL, NULL, 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-8599622600-alex', 'Alexandre Marques', 'ALEXANDRE MARQUES', 'SINDFISCO', 'Auditor Fiscal', '85 99622600', '8599622600', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-88997513168-geov', 'Geovana Rodrigues', 'GEOVANA RODRIGUES', 'COREG', 'Coordenadora Adjunta', '88 997513168', '88997513168', NULL, 'geovania_g.Martins', 'Quixemorim - CE', NULL, '2311405'),
  ('tel-85999597069-mary', 'Mary Anne de Lima Holanda', 'MARY ANNE DE LIMA HOLANDA', 'Sindicato Mova-se', 'Diretoras das Mulheres', '85 99959-7069', '85999597069', NULL, 'may ame holanda', 'Fortaleza', 'osc-mova-se', '2304400'),
  ('tel-91982236262-gabr', 'Gabriela Assad', 'GABRIELA ASSAD', 'Avanço das Mulheres', 'Advocacy', '91 98223-6262', '91982236262', NULL, NULL, 'BSB', NULL, NULL),
  ('tel-41997711114-pedr', 'Pedro Sepulvedy', 'PEDRO SEPULVEDY', 'IDEC', 'Advocacy', '41 99771-1114', '41997711114', NULL, NULL, 'BSB', NULL, NULL),
  ('tel-88993821158-mile', 'Milena Alves dos Santos', 'MILENA ALVES DOS SANTOS', 'Associação dos Educadores Populares do Ceará', 'Técnica de Coordenação de Projetos - Assistente Social', '88 99382-1158', '88993821158', NULL, 'movimento.ceará', 'Tabuleiro do Norte Ceará', NULL, '2313104'),
  ('tel-88981696531-luci', 'Lucileide Lourenço Castro', 'LUCILEIDE LOURENCO CASTRO', 'Coletivo das Mulheres Girassóis', 'Educadora Social', '88 98169-6531', '88981696531', NULL, 'lucileide.castro.5076', 'Morada Nova Ceará', NULL, '2308708'),
  ('tel-85985030753-jose', 'José Guilherme Neto', 'JOSE GUILHERME NETO', 'SINDSaúde', 'Diretor', '85 98503-0753', '85985030753', NULL, NULL, 'Fortaleza', 'osc-sindsaude-ce', '2304400'),
  ('tel-61981265525-dany', 'Danyele Pacheco', 'DANYELE PACHECO', 'ASEZ', 'Estudantes Voluntários', '61 98126-5525', '61981265525', NULL, NULL, 'BSB', NULL, NULL),
  ('tel-85989403450-luca', 'Lucas Melo', 'LUCAS MELO', 'Frente Cearense Geração', 'Presidente', '85 989403450', '85989403450', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-88999219906-teod', 'Teodoro', 'TEODORO', NULL, NULL, '88 999219906', '88999219906', NULL, NULL, 'Amontada/CE', NULL, '2300754'),
  ('tel-88981221932-paul', 'Paulo Ricardo', 'PAULO RICARDO', 'LGBT', NULL, '88 98122-1932', '88981221932', NULL, NULL, 'Russas', NULL, '2311801'),
  ('tel-88999201214-olda', 'Oldack Sucupira', 'OLDACK SUCUPIRA', 'Sindiodonto-CE', NULL, '88 99920-1214', '88999201214', NULL, 'dr.oldackcezar', 'Crato', 'osc-sindiodonto-ce', '2304202'),
  ('tel-88999656002-fran', 'Francisco Jussiê', 'FRANCISCO JUSSIE', 'Sindiodonto-CE', 'Delegado Regional', '88 99965-6002', '88999656002', NULL, NULL, 'Juazeiro do Norte', 'osc-sindiodonto-ce', '2307304'),
  ('tel-85996102833-aldi', 'AldivanDias', 'ALDIVANDIAS', 'Sindiodonto-CE', 'Diretor', '85 99610-2833', '85996102833', NULL, NULL, 'Fortaleza', 'osc-sindiodonto-ce', '2304400'),
  ('tel-89999684100-alyn', 'Alyne Alencar', 'ALYNE ALENCAR', 'Conselho LGBT', 'Médica', '89 99968-4100', '89999684100', NULL, 'draalynealencarinstu', 'Juazeiro do Norte', NULL, '2307304'),
  ('tel-88999111905-davi', 'Davidson Kennedy', 'DAVIDSON KENNEDY', 'Conselho LGBT IVC', 'Tecnologo em Alimentos', '88 99911-1905', '88999111905', NULL, 'davidsonkennedy', 'Juazeiro do Norte', NULL, '2307304'),
  ('tel-85999925654-andr', 'André', 'ANDRE', 'Farmacêutico Sindicato', NULL, '85 99992-5654', '85999925654', NULL, NULL, NULL, 'osc-sindfarmaceuticos-ce', NULL),
  ('tel-11912123112-cipr', 'Cipriano Ayala', 'CIPRIANO AYALA', 'NHR Brasil', 'Rel. Gov', '11 91212-3112', '11912123112', NULL, 'ciprianoayala', 'SP', 'osc-nhr-brasil', NULL),
  ('tel-85981728090-ana', 'Ana Rita Cardoso', 'ANA RITA CARDOSO', 'Fundação NHR Brasil', 'Diretora Executiva', '85 98172-8090', '85981728090', NULL, 'NHRBrasil', 'Fortaleza', 'osc-nhr-brasil', '2304400'),
  ('tel-85999620714-ari', 'Ari Lima', 'ARI LIMA', 'SindCFC', 'Tesoureiro', '85 99962-0714', '85999620714', NULL, 'arilimacosta', 'Ceará', NULL, NULL),
  ('tel-85999952065-elia', 'Eliardo Martins', 'ELIARDO MARTINS', 'Sindicato das Auto Escolas do Ceará', 'Presidente', '85 99995-2065', '85999952065', NULL, 'eliardomartins', 'Ceará', NULL, NULL),
  ('tel-85981777336-alis', 'Alisson Maia', 'ALISSON MAIA', 'SINDFC''s', 'Vice Presidente', '85 98177-7336', '85981777336', NULL, 'alissonmaiaadv', 'Ceará', NULL, NULL),
  ('tel-55991617672-fern', 'Fernanda Rodrigues', 'FERNANDA RODRIGUES', 'IRIS', 'Cord. De Pesquisa', '55 99161-7672', '55991617672', NULL, NULL, NULL, NULL, NULL),
  ('tel-21993432909-paul', 'Paula Guedes', 'PAULA GUEDES', 'Artigo 19', 'Assessoria Plena', '21 99343-2909', '21993432909', NULL, NULL, NULL, NULL, NULL),
  ('tel-51999424962-alex', 'Alexandre A Gonzales', 'ALEXANDRE A GONZALES', 'DIRACOM/CDR', 'Secretário', '51 99942-4962', '51999424962', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-88999228094-robe', 'Roberto Hugo Martins', 'ROBERTO HUGO MARTINS', 'CBMCE', 'Major', '88 99922-8094', '88999228094', NULL, 'robertohugomartins', 'Fortaleza', 'inst-cbmce', '2304400'),
  ('tel-85999581391-davi', 'Davi Teixeira Martins', 'DAVI TEIXEIRA MARTINS', 'CBMCE', 'Capitão', '85 99958-1391', '85999581391', NULL, 'davi_tgomes', 'Fortaleza', 'inst-cbmce', '2304400'),
  ('tel-71999550000-walt', 'Walter Barreto Jr.', 'WALTER BARRETO JR', 'Universidade de Salvador', NULL, '71 99955-0000', '71999550000', NULL, 'walterbarretojr', 'Salvador', NULL, NULL),
  ('tel-11986729169-dani', 'Daniela Lafé', 'DANIELA LAFE', 'Astego', 'Presidente', '11 98672-9169', '11986729169', NULL, 'astegooficial', 'SP', NULL, NULL),
  ('tel-11949221420-leia', 'Léia', 'LEIA', 'Astego', 'Diretora', '11 94922-1420', '11949221420', NULL, 'astegooficial', 'SP', NULL, NULL),
  ('tel-85989015650-jair', 'Jair Célio Moreira Jr e Ana Carolina Rossi', 'JAIR CELIO MOREIRA JR E ANA CAROLINA ROSSI', 'Fortaleza', NULL, '85 98901-5650 e 85 99696-9246', '85989015650', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85999986603-ione', 'Ione Pinho', 'IONE PINHO', 'Procuradora Federal AGU', 'Diretora da Anafe', '85 99998-6603', '85999986603', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85999954438-luis', 'Luis Carlos Baes', 'LUIS CARLOS BAES', 'PCdoB-CE', 'Presidente', '85 99995-4438', '85999954438', NULL, 'jaircelio', 'Fortaleza', NULL, '2304400'),
  ('tel-88996477077-emer', 'Emerson Abrahão Costa', 'EMERSON ABRAHAO COSTA', 'CBOO', 'Optometrista', '88 99647-7077', '88996477077', NULL, NULL, 'Iguatu', NULL, '2305506'),
  ('tel-85997489031-mari', 'Marília Silva Peixoto', 'MARILIA SILVA PEIXOTO', 'CBOO', 'Optometrista', '85 99748-9031', '85997489031', NULL, 'mariliaspeixoto', 'Fortaleza', NULL, '2304400'),
  ('tel-88996550810-tiag', 'Tiago Paixão', 'TIAGO PAIXAO', 'CBOO', 'Optometrista', '88 99655-0810', '88996550810', NULL, NULL, 'Várzea', NULL, '2314003'),
  ('tel-88999422296-carm', 'Carmélio', 'CARMELIO', 'CBOO e CDL Quixadá', 'Optometrista / Presidente', '88 99942-2296', '88999422296', NULL, NULL, 'Quixadá', NULL, '2311306'),
  ('tel-85996013000-marc', 'Marcos Norjosa', 'MARCOS NORJOSA', 'Prefeito', 'Prefeito de Pacoti', '85 99601-3000', '85996013000', NULL, NULL, 'Pacoti', 'prefeitura-2309805', '2309805'),
  ('tel-85992210250-marc', 'Marcondes', 'MARCONDES', 'Prefeito', 'Prefeito de Palmácia', '85 99221-0250', '85992210250', NULL, NULL, NULL, 'prefeitura-2310100', '2310100'),
  ('tel-11984016311-anto', 'Antonio Martins', 'ANTONIO MARTINS', 'Outras Palavras', 'Diretor', '11 98401-6311', '11984016311', NULL, NULL, 'SP', NULL, NULL),
  ('tel-85996563329-wesl', 'Wesley Ribeiro', 'WESLEY RIBEIRO', 'UFC', 'Med. Vet', '85 99656-3329', '85996563329', NULL, 'wesleylyeverton', 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-61982485857-alex', 'Alexandre Ferraz', 'ALEXANDRE FERRAZ', 'Dieese', 'Assessor Técnico', '61 98248-5857', '61982485857', NULL, NULL, 'SP/DF', NULL, NULL),
  ('tel-88996828278-tiag', 'Tiago Viana', 'TIAGO VIANA', 'PROAD/UFCA', 'Pró-reitor de Administração', '88 99682-8278', '88996828278', NULL, NULL, 'Crato-CE', 'inst-ufca-juazeiro', '2304202'),
  ('tel-88997964259-mate', 'Mateus Ferreira', 'MATEUS FERREIRA', 'PROPLAN/UCA', 'Pró-reitor de planejamento e orçamento', '88 99796-4259', '88997964259', NULL, NULL, 'Juazeiro do Norte', 'inst-ufca-juazeiro', '2307304'),
  ('tel-85981072258-emel', 'Emely Barbosa', 'EMELY BARBOSA', 'JDS', 'Cordenador Nacional', '85 981072258', '85981072258', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85987774141-sula', 'Sulamita Silva', 'SULAMITA SILVA', NULL, 'Primeira Dama', '85 987774141', '85987774141', NULL, 'sulamita5657', 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-859963394444-mari', 'Marília Barbosa', 'MARILIA BARBOSA', 'Prefeitura', 'psicologa da Sec. De assist. Social', '85 9963394444', '859963394444', NULL, 'mariliastudartbarbosa', 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-85991187740-vice', 'Vicente de Paulo', 'VICENTE DE PAULO', 'Prefeitura', 'Prefeito/PSB', '85 991187740', '85991187740', NULL, 'vicentedozuza', 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-85992579621-tony', 'Tony Ramos Ribeiro', 'TONY RAMOS RIBEIRO', 'vice-prefeito', NULL, '85 992579621', '85992579621', NULL, 'porf.tonyramos', 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-88988156846-rony', 'Rony', 'RONY', NULL, NULL, '88 988156846', '88988156846', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85997948251-fran', 'Francisco', 'FRANCISCO', NULL, NULL, '85 997948251', '85997948251', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85999362537-dani', 'Daniela Alencar', 'DANIELA ALENCAR', 'Defensoria Pública Geral do Estado do CE', NULL, '85 999362537', '85999362537', NULL, NULL, 'Fortaleza/CE', 'inst-dpge-ce', '2304400'),
  ('tel-85999737443-lean', 'Leandro Sousa Bessa', 'LEANDRO SOUSA BESSA', 'Defensoria Pública Geral do Estado do CE', 'Subdefensor Público', '85 999737443', '85999737443', NULL, NULL, 'Fortaleza/CE', 'inst-dpge-ce', '2304400'),
  ('tel-11994347668-flav', 'Flávia Matos', 'FLAVIA MATOS', 'Pontavoz', 'Sócia-Diretora', '11 99434-7668', '11994347668', NULL, NULL, 'SP', NULL, NULL),
  ('tel-19994459830-feli', 'Felipe Gigante', 'FELIPE GIGANTE', 'Dev de Impacto', 'Desenvolvedor', '19 99445-9830', '19994459830', NULL, 'felip.gigant', 'SP/CE', NULL, NULL),
  ('tel-11955691108-caro', 'Caroline Rego', 'CAROLINE REGO', 'Apny Brasil', 'Diretora', '11 95569-1108', '11955691108', NULL, NULL, 'SP', NULL, NULL),
  ('tel-61998789990-joao', 'João Marques', 'JOAO MARQUES', 'Dev de Impacto', 'Social Media', '61 99878-9990', '61998789990', NULL, 'joaomarquexs', 'DF', NULL, NULL),
  ('tel-54999793444-paul', 'Paula Z Piva', 'PAULA Z PIVA', 'Dev de Impacto', 'Desenvolvedor', '54 99979-3444', '54999793444', NULL, 'paulapiva09', 'SP/RS', NULL, NULL),
  ('tel-85999240370-gley', 'Gleydson Lima', 'GLEYDSON LIMA', 'IFCE - Campus Cedro', 'Diretor Geral', '85 99924-0370', '85999240370', NULL, 'gleydsonlima.07', 'Cedro', 'inst-ifce-cedro', '2303808'),
  ('tel-88996485494-nust', 'Nustenil', 'NUSTENIL', 'IFCE - Campus Crato', 'Diretor Geral', '88 99648-5494', '88996485494', NULL, 'profnustenilsegundo', 'Crato', 'inst-ifce-crato', '2304202'),
  ('tel-88997757569-alex', 'Alex Jussilenu', 'ALEX JUSSILENU', 'IFCE - Campus Juazeiro do Norte', 'Diretor Geral', '88 99775-7569', '88997757569', NULL, 'alexjussileno', 'Juazeiro do Norte', 'inst-ifce-juazeiro', '2307304'),
  ('tel-85997730716-henr', 'Henrique Araújo', 'HENRIQUE ARAUJO', 'OAB/CE', 'Advogado', '85 99773-0716', '85997730716', NULL, 'henriquearaujonutri', 'Fortaleza', 'inst-oab-ce', '2304400'),
  ('nm-visitante-s-nome-registrado-', 'Visitante s/ nome registrado', 'VISITANTE S NOME REGISTRADO', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('tel-85994044631-kelv', 'Kelvyn Robson Holanda', 'KELVYN ROBSON HOLANDA', 'OAB/CE', 'Advogado SUAS', '85 99404-4631', '85994044631', NULL, 'adv.kelvyn', 'Fortaleza', 'inst-oab-ce', '2304400'),
  ('tel-85994003196-erdu', 'Erduanda', 'ERDUANDA', 'OAB/CE', 'Advogada', '85 99400-3196', '85994003196', NULL, 'erebernardinoo', 'Fortaleza', 'inst-oab-ce', '2304400'),
  ('tel-88992799451-marc', 'Márcio Ribeito Damasceno', 'MARCIO RIBEITO DAMASCENO', 'Conselho Municipal dos Direitos LGBT', 'Conselheiro', '88 99279-9451', '88992799451', NULL, 'Inst. Márcio Damasceno', 'Tamboril', NULL, '2313203'),
  ('tel-88992813842-fran', 'Francisco Queiroz', 'FRANCISCO QUEIROZ', 'CMDPA', 'Psicólogo', '88 99281-3842', '88992813842', NULL, 'geovanisaraivapsi', 'Itaitinga', NULL, '2306256'),
  ('tel-88988031903-paul', 'Paulo Jean da Silva Moura', 'PAULO JEAN DA SILVA MOURA', 'SINDRA CSE V', 'Secretário', '88 988031903', '88988031903', 'sindracsev@gmail.com', NULL, 'Boa Viagem/CE', 'osc-conacs-ce', '2302404'),
  ('tel-85994330675-vald', 'Valdiclécio leite da Slva', 'VALDICLECIO LEITE DA SLVA', 'SINDFORT', 'ACE', '85 994330675', '85994330675', 'valdiclecio.leite@gmail.com', NULL, 'Fortaleza', 'osc-conacs-ce', '2304400'),
  ('tel-88981185413-cris', 'Cristiane Eleuterio Freire', 'CRISTIANE ELEUTERIO FREIRE', 'Sindicato Regional dos ACE"S da Serra Ibiapaba', 'Presidente', '88 98118-5413 ou 88 99942-1216', '88981185413', NULL, 'sindacse.ibiapaba', 'Tianguá', 'osc-conacs-ce', '2313401'),
  ('tel-85996213354-silv', 'Silvia Lorena Girão', 'SILVIA LORENA GIRAO', 'Recanto Psicodagógico', 'Gerente', '85 99621-3354', '85996213354', NULL, 'recantoce', 'Fortaleza', NULL, '2304400'),
  ('calebe-casa-do-menor', 'Calebe de Assisis Fernandes', 'CALEBE DE ASSISIS FERNANDES', 'Casa do Menor São Miguel Arcanjo', 'Captador de Recursos', '61 99284-4219', '61992844219', NULL, NULL, 'BSB', 'osc-casa-menor-fortaleza', '2303709'),
  ('tel-85998570064-mirl', 'Mirlania Lima Bezera', 'MIRLANIA LIMA BEZERA', 'AVuAR Social', 'Coord. De Relação Institucional', '85 998570064', '85998570064', NULL, 'avuarsocial', 'Fortaleza', NULL, '2304400'),
  ('tel-88982176189-mari', 'Maria Gedes', 'MARIA GEDES', NULL, NULL, '88 982176189', '88982176189', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85991427474-aman', 'Amanda', 'AMANDA', 'Secretaria de Estado de Fortaleza', NULL, '85 991427474', '85991427474', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85999976019-luci', 'Lúcia Helena', 'LUCIA HELENA', NULL, NULL, '85 999976019', '85999976019', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-11983557027-leti', 'Leticia Dios', 'LETICIA DIOS', 'Prefeitura de São Paulo', 'Sindicato Sinesp', '11 98355-7027', '11983557027', NULL, NULL, 'SP', NULL, NULL),
  ('tel-11985969710-thia', 'Thiago Marcílio', 'THIAGO MARCILIO', 'CIAAM - USP', NULL, '11 98596-9710', '11985969710', NULL, NULL, 'SP', NULL, NULL),
  ('tel-85996670679-ramo', 'Ramon Rodrigo Ribeiro da Silva', 'RAMON RODRIGO RIBEIRO DA SILVA', 'Prefeito de Pacoti', 'Secretário', '85 99667-0679', '85996670679', NULL, NULL, 'Pacoti', 'prefeitura-2309805', '2309805'),
  ('tel-85985173271-mara', 'Maraline da Silva Rocha', 'MARALINE DA SILVA ROCHA', 'Prefeito de Pacoti', 'Secretaria de Educação', '85 98517-3271', '85985173271', NULL, NULL, 'Pacoti', 'prefeitura-2309805', '2309805'),
  ('tel-21999336305-rena', 'Renata Silva', 'RENATA SILVA', 'Casa do Menor São Miguel Arcanjo', 'Vice Presidente', '21 99933-6305', '21999336305', NULL, NULL, 'Fortaleza', 'osc-casa-menor-fortaleza', '2304400'),
  ('tel-21971346906-luci', 'Lucia Inês Cardoso', 'LUCIA INES CARDOSO', 'Casa do Menor São Miguel Arcanjo', 'Presidente', '21 97134-6906', '21971346906', NULL, NULL, 'Fortaleza', 'osc-casa-menor-fortaleza', '2304400'),
  ('tel-61994008934-feli', 'Felipe Rocha', 'FELIPE ROCHA', 'LAPIN', 'Coordenação', '61 99400-8934', '61994008934', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-88997053103-marc', 'Marcílio Coelho', 'MARCILIO COELHO', 'Prefeitura de Banabuiu', 'Prefeito', '88 99705-3103', '88997053103', NULL, 'Marcílio Agostini', 'Banabuiú', 'prefeitura-2301851', '2301851'),
  ('tel-61998384553-gust', 'Gustavo Lima', 'GUSTAVO LIMA', 'Santa Casa de Sobral', 'Relações Institucionais', '61 99838-4553', '61998384553', NULL, 'Frei Bartolomeu (17) 99701-0763', 'Sobral', 'inst-santa-casa-sobral', '2312908'),
  ('tel-61998485577-vane', 'Vanessa', 'VANESSA', 'Exército', 'ASPAR', '61 99848-5577', '61998485577', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61991699109-agos', 'Agostini', 'AGOSTINI', 'Exército', 'ASPAR', '61 99169-9109', '61991699109', NULL, 'Diego Agostini', 'Brasília', NULL, NULL),
  ('tel-61993088195-laye', 'Layene Leno', 'LAYENE LENO', 'Ministério das Mulheres', 'Secretária', '61 99308-8195 2027-3532', '61993088195', NULL, 'layenelino_36', 'Brasília', NULL, NULL),
  ('tel-85981018458-luca', 'Lucas Luz', 'LUCAS LUZ', 'UNILAB', 'Professor', '85 98101-8458', '85981018458', NULL, 'lucas.luz.luz', 'Redenção/CE', 'inst-unilab-redencao', '2311603'),
  ('tel-61985160105-beat', 'Beatriz Souza', 'BEATRIZ SOUZA', 'FNP', 'Assistente de Dados', '61 98516-0105', '61985160105', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61999095040-aman', 'Amanda dos Anjos', 'AMANDA DOS ANJOS', 'FNP', 'Assessora de Relacionamento', '61 99909-5040', '61999095040', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-88999719898-arly', 'Arly Karão', 'ARLY KARAO', 'Agricultura Familiar Polo Indígena', 'Presidente da Associação', '88 99971-9898', '88999719898', NULL, NULL, 'Aratuba', NULL, '2301406'),
  ('tel-85987023768-mima', 'Mima', 'MIMA', 'SinDeus', 'Vice-Presidenta', '85 98702-3768', '85987023768', NULL, NULL, 'Eusébio', NULL, '2304285'),
  ('tel-85987240045-auil', 'Auilene', 'AUILENE', 'Apeoc Baturité', 'Presidenta da Comissão de Baturité', '85 98724-0045', '85987240045', NULL, NULL, 'Baturité', 'osc-apeoc', '2302107'),
  ('tel-85996122520-fran', 'Francisco Chagas Ferreira de Sousa', 'FRANCISCO CHAGAS FERREIRA DE SOUSA', 'Meninas Campeãs', 'Coordenador Técnico', '85 99612-2520', '85996122520', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-88999712828-arly', 'Arly Karai', 'ARLY KARAI', 'Agricultura Familiar Povo indígena', 'Presidente da Asosciação', '88 99971-2828', '88999712828', NULL, NULL, 'Aratuba/CE', NULL, '2301406'),
  ('tel-85999521625-marc', 'Marcos Pereira', 'MARCOS PEREIRA', 'Fetrace', 'Tesoureiro', '85 99952-1625', '85999521625', NULL, NULL, 'Fortaleza', 'osc-fetrace-sintratel', '2304400'),
  ('tel-85996940510-ande', 'Anderson Borja', 'ANDERSON BORJA', 'Fetrace', 'Presidente / Vice presidente', '85 99694-0510', '85996940510', NULL, NULL, 'Fortaleza', 'osc-fetrace-sintratel', '2304400'),
  ('tel-85982928801-loui', 'Louise Mora', 'LOUISE MORA', 'Sintratel', 'Diretora', '85 98292-8801', '85982928801', NULL, NULL, 'Fortaleza', 'osc-fetrace-sintratel', '2304400'),
  ('tel-8597770645-jean', 'Jean Carlos', 'JEAN CARLOS', 'Sintratel / Fetrace', 'Diretor', '85 9777-0645', '8597770645', NULL, NULL, 'Fortaleza', 'osc-fetrace-sintratel', '2304400'),
  ('tel-85986581286-vian', 'Vianey Martins', 'VIANEY MARTINS', 'Sintratel', 'Advogado', '85 98658-1286', '85986581286', NULL, NULL, 'Fortaleza', 'osc-fetrace-sintratel', '2304400'),
  ('tel-85986011208-naom', 'Naomi Ferreira', 'NAOMI FERREIRA', 'UFC', 'Estudante / Presidente do Projeto', '85 98601-1208', '85986011208', NULL, 'naomi_ferreira / migs_ufc', 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-85986822547-anto', 'Antonio Carlos Campelo Costa Junior', 'ANTONIO CARLOS CAMPELO COSTA JUNIOR', 'IAB-CE / Instituto de Estudos Urbanos', 'Superintendente', '85 98682-2547', '85986822547', NULL, 'campelo.costa', 'Fortaleza', NULL, '2304400'),
  ('tel-85988916560-miri', 'Mirislandiu Salmito', 'MIRISLANDIU SALMITO', NULL, 'Agente de Trânsito', '85 98891-6560', '85988916560', NULL, 'mirissalmito', 'Caucaia', NULL, '2303709'),
  ('tel-8533001518-erci', 'Erciston', 'ERCISTON', NULL, 'Presidente do Sindfort - Agente de Trânsito', '85 3300-1518', '8533001518', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-61983456400-anal', 'Analu Fernades', 'ANALU FERNADES', 'UnB', NULL, '61 98345-6400', '61983456400', NULL, 'facebookanalufernandes', 'Brasília', NULL, NULL),
  ('tel-61996743948-thal', 'Thalys Freite', 'THALYS FREITE', 'Resdal', 'Pesquisador', '61 99674-3948', '61996743948', NULL, NULL, NULL, NULL, NULL),
  ('tel-61999024110-garc', 'Garcez', 'GARCEZ', 'Sobral', 'Dono', '61 99902-4110', '61999024110', NULL, NULL, NULL, NULL, '2312908'),
  ('tel-85989021456-gilb', 'Gilberto Nogueira', 'GILBERTO NOGUEIRA', 'CT Zion', 'Diretor', '85 98902-1456', '85989021456', NULL, 'prgilbertonogueira', 'Aquiraz', NULL, '2301000'),
  ('tel-85989341714-fern', 'Fernando Xajo', 'FERNANDO XAJO', 'CT Passo a Passo', 'Presidente', '85 98934-1714', '85989341714', NULL, NULL, 'Aquiraz', NULL, '2301000'),
  ('tel-61999590074-mari', 'MARINEUSA', 'MARINEUSA', 'ACADEMIA VITORINO', NULL, '61 999590074', '61999590074', NULL, NULL, NULL, NULL, NULL),
  ('tel-8599993913-tati', 'Tatiana Vasques', 'TATIANA VASQUES', 'PRF/CE', 'Presidente', '85 99993913', '8599993913', NULL, 'sindprfce', 'Fortaleza', NULL, '2304400'),
  ('tel-85988695113-gilb', 'Gilberto Conrado', 'GILBERTO CONRADO', 'PRF/CE', 'Vice-Presidente', '8598869-5113', '85988695113', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-61992290609-lore', 'Lorena Batista', 'LORENA BATISTA', 'CMCUM', 'Secretária Executiva CMDM', '61 99229-0609', '61992290609', NULL, NULL, NULL, NULL, NULL),
  ('tel-85987697585-elin', 'Elinete Torres', 'ELINETE TORRES', 'Creci/CE', 'Diretora Suplente', '85 98769-7585', '85987697585', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-53981621675-mara', 'Mara Beatriz', 'MARA BEATRIZ', 'FASUBRA', 'PELOTAS/RS', '53 981621675', '53981621675', NULL, 'fasubrasindical', NULL, NULL, NULL),
  ('tel-85986095345-gils', 'Gilson Aragão', 'GILSON ARAGAO', 'Santa Casa de Fortaleza', 'Assessor', '85 986095345', '85986095345', NULL, 'gilsonfilhoaragao', 'Fortaleza', 'inst-santa-casa-fortaleza', '2304400'),
  ('nm-carla-egydio-fundacao-itau', 'Carla Egydio', 'CARLA EGYDIO', 'Fundação Itaú', 'Cordenadora', NULL, NULL, NULL, NULL, 'São Paulo', NULL, NULL),
  ('tel-11976687354-carl', 'Carlos Moraes', 'CARLOS MORAES', 'Fundação Itaú', 'Advogacy', '(11) 976687354', '11976687354', NULL, NULL, 'São Paulo', NULL, NULL),
  ('tel-85991064788-eral', 'Eraldo Noronha', 'ERALDO NORONHA', 'Voar - (osc)', 'Diretor', '85 99106-4788', '85991064788', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-61995482310-andr', 'André Carvalho', 'ANDRE CARVALHO', 'Universidade de Lisboa', 'PESQUISADOR', '61 99548-2310', '61995482310', NULL, NULL, NULL, NULL, NULL),
  ('tel-11981969750-thia', 'Thiago Marcílio', 'THIAGO MARCILIO', 'Centro IA UJP', NULL, '11 981969750', '11981969750', NULL, NULL, NULL, NULL, NULL),
  ('tel-16992527721-ligi', 'Ligia Morais', 'LIGIA MORAIS', 'Instituto Alana', 'Analista de Relgov', '1699252-7721', '16992527721', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-7991911234-domi', 'Domingos Pascoal Mello', 'DOMINGOS PASCOAL MELLO', NULL, NULL, '79 91911234', '7991911234', NULL, 'domingospascoal', 'Groaíras/CE', NULL, '2304905'),
  ('tel-85981701976-adri', 'Adriano Bento', 'ADRIANO BENTO', 'Prefeitura', 'secretário', '85 981701976', '85981701976', NULL, 'adrianobentoadv', 'Ceará', 'prefeitura-2301208', '2301208'),
  ('tel-85997485454-klap', 'Klap Fardamentos', 'KLAP FARDAMENTOS', NULL, NULL, '85 997485454', '85997485454', 'klafard@gmail.com', NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-12992325506-frei', 'Frei Bartolomeu', 'FREI BARTOLOMEU', 'Santa Casa de Misericórdia de Sobral', 'Diretor', '12 992325506', '12992325506', NULL, NULL, NULL, 'inst-santa-casa-sobral', '2312908'),
  ('nm-marcos-almeida-', 'Marcos Almeida', 'MARCOS ALMEIDA', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('tel-61996931740-regi', 'Regise Jordão', 'REGISE JORDAO', 'VIVO', 'Especialista', '61 996931740', '61996931740', NULL, 'regife.jordao', NULL, NULL, NULL),
  ('nm-evaristo-magalhaes-maia-mdb', 'Evaristo Magalhães Maia', 'EVARISTO MAGALHAES MAIA', 'MDB', 'Vice- Prefeito', NULL, NULL, NULL, NULL, 'Iracema, CE.', 'prefeitura-2306009', '2306009'),
  ('nm-dalila-costa-e-relgoo-consultoria', 'Dalila Costa', 'DALILA COSTA', 'E-RelGoo consultoria', 'Consultora', NULL, NULL, NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-85996125390-aniz', 'Anízio Neto', 'ANIZIO NETO', 'APEOC', 'Presidente', '85 99612-5390', '85996125390', NULL, 'professoranizio', 'Fortaleza', 'osc-apeoc', '2304400'),
  ('tel-61981347677-serg', 'Sérgio Afonso', 'SERGIO AFONSO', 'APEOC', 'Comandante', '61981347677', '61981347677', NULL, NULL, 'Brasília', 'osc-apeoc', NULL),
  ('tel-88999421216-cris', 'Cristiane Eleutério Freire', 'CRISTIANE ELEUTERIO FREIRE', 'ACE', 'Presidente', '88 99942-1216', '88999421216', NULL, 'cris-eleuterio', 'Tianguá/CE', 'osc-conacs-ce', '2313401'),
  ('tel-85989635497-pedr', 'Pedro Silvino', 'PEDRO SILVINO', NULL, 'GARI', '85 98963-5497', '85989635497', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-11943502394-serg', 'Sérgio Leitão', 'SERGIO LEITAO', 'Instituto Escolhas', 'Diretor', '11 94350-2394', '11943502394', NULL, NULL, 'São Paulo', NULL, NULL),
  ('tel-85999179856-sama', 'Samara Dantas', 'SAMARA DANTAS', 'CBM Ceará', 'Capitã Assessoria Parlamentar', '85 99917-9856', '85999179856', NULL, NULL, 'Fortaleza', 'inst-cbmce', '2304400'),
  ('tel-11967439951-karo', 'Karolina Carvalho', 'KAROLINA CARVALHO', 'Analista', NULL, '11 96743-9951', '11967439951', NULL, NULL, 'São Paulo', NULL, NULL),
  ('tel-31997961246-fabi', 'Fabiano Gomes', 'FABIANO GOMES', 'SAMU-MG', 'Diretor', '31 99796-1246', '31997961246', NULL, 'fabianorafaelgomes', 'MG', NULL, NULL),
  ('tel-11925743664-jure', 'Jurema Perroti', 'JUREMA PERROTI', 'Datafolha', 'Pesquisadora', '11 92574-3664', '11925743664', NULL, NULL, 'São Paulo', NULL, NULL),
  ('tel-11985969750-thia', 'Thiago Marcílio', 'THIAGO MARCILIO', 'Centro de IA da USP', 'Pesquisador', '11 98596-9750', '11985969750', 'tgm-marcilio@gmail.com', NULL, 'São Paulo', NULL, NULL),
  ('tel-61983344511-dali', 'Dalila Costa', 'DALILA COSTA', 'E-RelGov Consultoria', 'Consultora', '61 98334-4511', '61983344511', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61991653346-paul', 'Paulino Motter', 'PAULINO MOTTER', 'ASPAR / STF', 'Assessor', '61 99165-3346', '61991653346', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61996085816-linc', 'Lincoln Silva', 'LINCOLN SILVA', NULL, 'Gestor', '61 99608-5816', '61996085816', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61996126003-tiag', 'Tiago Falqueiro', 'TIAGO FALQUEIRO', 'DSC Lab', 'Diretor', '61 99612-6003', '61996126003', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61999850144-cari', 'Carine Silva', 'CARINE SILVA', 'Polijetro', 'Sócia', '61 99985-0144', '61999850144', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-85987519863-fran', 'Francisco Antonio (Prof Tony)', 'FRANCISCO ANTONIO PROF TONY', 'SME', 'Professor', '85 98751-9863', '85987519863', NULL, 'tonymovuimentosociais', 'Fortaleza', NULL, '2304400'),
  ('tel-85999072554-ana', 'Ana Claudia', 'ANA CLAUDIA', 'SEDUC Ceará - Fórum EJA Ceará', 'Professora', '85 99907-2554', '85999072554', NULL, 'claudinhassesaeducadora', 'Baturité', NULL, '2302107'),
  ('tel-81998604714-andr', 'André Lucas Fernandes', 'ANDRE LUCAS FERNANDES', 'Iprec - Instituto de Pesquisa em Direito e Tecnologia', 'Diretor', '81 99860-4714', '81998604714', NULL, 'andrefernandes_', 'Recife', NULL, NULL),
  ('tel-61984402538-dany', 'Danyelle Passos M Mota', 'DANYELLE PASSOS M MOTA', 'Comissão de aprovados CPNU 1', 'Tecnologista Ministério da Saúde', '61 98440-2538', '61984402538', NULL, 'tecnologistascnu', 'Brasília', NULL, NULL),
  ('tel-71987862177-pedr', 'Pedro Diogo', 'PEDRO DIOGO', 'LAPIN', 'Coordenador de Pesquisa', '71 98786-2177', '71987862177', NULL, 'carvalho_pedro', 'Brasília', NULL, NULL),
  ('tel-61996056655-ales', 'Alessandro Cardoso', 'ALESSANDRO CARDOSO', 'Renova Enfermagem', 'Técnico Enfermagem', '61 99605-6655', '61996056655', NULL, NULL, 'Gama', NULL, NULL),
  ('tel-85988526360-raim', 'Raimundo da Costa', 'RAIMUNDO DA COSTA', 'AFACE', 'Tesoureiro', '85 98852-6360', '85988526360', NULL, NULL, 'Fortaleza', 'osc-aface-cultura', '2304400'),
  ('tel-85988500006-giza', 'Giza Diógenes', 'GIZA DIOGENES', 'AFACE', 'Presidenta', '85 98850-0006', '85988500006', NULL, 'redefestivaisceara', 'Fortaleza', 'osc-aface-cultura', '2304400'),
  ('tel-85998554724-caio', 'Caio Melo', 'CAIO MELO', 'APEOC', 'Comunicação', '85 99855-4724', '85998554724', NULL, 'caiolucasmelo', 'Fortaleza', 'osc-apeoc', '2304400'),
  ('tel-88981034225-caua', 'Cauan Dantas', 'CAUAN DANTAS', 'Parajados', 'Dirigente', '88 98103-4225', '88981034225', NULL, 'coantas_17', 'Fortaleza', NULL, '2304400'),
  ('nm-ahmed-shehad-instituto-brasil-pal', 'Ahmed Shehad', 'AHMED SHEHAD', 'Instituto Brasil-Palestina', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('tel-85997587223-ange', 'Angela Pinheiro', 'ANGELA PINHEIRO', 'UFC - AOCA (Articulação de apoio a criança e adolescente orfã da covid-19)', 'Professora', '85 99758-7223', '85997587223', NULL, NULL, 'Fortaleza', 'inst-ufc-reitoria', '2304400'),
  ('tel-85985651881-dini', 'Diniz Gurgel de Magalhães', 'DINIZ GURGEL DE MAGALHAES', NULL, NULL, '85 98565-1881', '85985651881', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85988957498-mari', 'Maria Evanira Gurgel', 'MARIA EVANIRA GURGEL', NULL, NULL, '85 98895-7498', '85988957498', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85996817854-ceza', 'Cezar Amario', 'CEZAR AMARIO', 'Sindsifce', 'Coordenador Geral', '85 99681-7854', '85996817854', NULL, 'cezar.amario', 'Fortaleza', 'inst-ifce-reitoria', '2304400'),
  ('tel-85988431893-lidi', 'Lidia Farias', 'LIDIA FARIAS', 'Sindsifce', 'Coordenadora Geral', '85 98843-1893', '85988431893', NULL, 'lidia-farias', 'Fortaleza', 'inst-ifce-reitoria', '2304400'),
  ('tel-85996168982-barb', 'Barbara Marques', 'BARBARA MARQUES', 'Sindsifce', 'Jurídico', '85 99616-8982', '85996168982', NULL, NULL, 'Fortaleza', 'inst-ifce-reitoria', '2304400'),
  ('tel-85996005654-jose', 'José Ademir da Costa', 'JOSE ADEMIR DA COSTA', 'Sigabam Fortaleza', 'Garçom', '85 99600-5654', '85996005654', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-88999646576-adel', 'Adelino Paté', 'ADELINO PATE', NULL, 'Poeta', '88 99964-6576', '88999646576', NULL, NULL, 'Monsenhor Tabosa', NULL, '2308609'),
  ('tel-85987574117-dani', 'Daniel Castro', 'DANIEL CASTRO', 'IFCE', 'Assessor', '85 98757-4117', '85987574117', NULL, NULL, 'Ceará', 'inst-ifce-reitoria', NULL),
  ('tel-85999986485-wall', 'Wally Menezes', 'WALLY MENEZES', 'IFCE', 'Reitor', '85 99998-6485', '85999986485', NULL, NULL, 'Ceará', 'inst-ifce-reitoria', NULL),
  ('tel-11991231007-jose', 'José da Silva', 'JOSE DA SILVA', 'IBGE', 'Chefe Nacional Comunicação', '11 99123-1007', '11991231007', 'comunicação@ibge.gov.br', NULL, 'Rio', NULL, NULL),
  ('tel-85996802604-wesl', 'Wesley Diógenes', 'WESLEY DIOGENES', 'REDE', 'Relgov', '85 99680-2604', '85996802604', NULL, 'w3ly.diogenes', 'Fortaleza', NULL, '2304400'),
  ('nm-ailton-sampaio-', 'Ailton Sampaio', 'AILTON SAMPAIO', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2305902'),
  ('tel-88997858944-ze', 'Zé Carlos', 'ZE CARLOS', 'Vereador', 'Ipueiras', '88 99785-8944', '88997858944', NULL, 'zécarlossjps', 'Ipueiras', NULL, '2305902'),
  ('tel-88982171501-aman', 'Amanda Elias', 'AMANDA ELIAS', 'Prefeitura', 'Primeira dama', '88 98217-1501', '88982171501', NULL, '_amanda_elias', 'Ipueiras', 'prefeitura-2305902', '2305902'),
  ('tel-88981675806-rosa', 'Rosane Martins Mourão', 'ROSANE MARTINS MOURAO', 'Câmara Municipal', 'Vereadora', '88 98167-5806', '88981675806', NULL, 'rosannedasaude', 'Ipueiras', NULL, '2305902'),
  ('tel-88981042012-judi', 'Judite Martins', 'JUDITE MARTINS', 'Câmara Municipal', 'Vereadora', '88 98104-2012', '88981042012', 'juditemoreira2008@gmail.com', NULL, 'Ipueiras', NULL, '2305902'),
  ('tel-88981355944-juni', 'Júnior do Titico', 'JUNIOR DO TITICO', 'Prefeitura', 'Prefeito', '88 98135-5944', '88981355944', NULL, NULL, 'Ipueiras', 'prefeitura-2305902', '2305902'),
  ('tel-85998187532-gabr', 'Gabriel do Titico', 'GABRIEL DO TITICO', 'Câmara Municipal', 'Vereador', '85 99818-7532', '85998187532', NULL, 'gabrieldotitico', 'Ipueiras', NULL, '2305902'),
  ('tel-88981758096-rena', 'Renato', 'RENATO', 'Câmara Municipal', 'Vereador', '88 98175-8096', '88981758096', NULL, NULL, 'Ipueiras', NULL, '2305902'),
  ('tel-88981291502-luqu', 'Luquinha', 'LUQUINHA', 'Vice Prefeito', 'Vice Prefeito', '88 98129-1502', '88981291502', NULL, NULL, 'Gois', 'prefeitura-2305902', '2305902'),
  ('tel-88999087481-jose', 'José Sérgio', 'JOSE SERGIO', 'Câmara Municipal', 'Presidente - Vereador', '88 99908-7481', '88999087481', NULL, 'jsaluflima', 'Ipezinto', NULL, '2305902'),
  ('tel-88981892066-erna', 'Ernaldo', 'ERNALDO', 'Câmara Municipal', 'Vereador', '88 98189-2066', '88981892066', NULL, NULL, 'Nova Graça', NULL, '2304657'),
  ('tel-61991302132-anna', 'Anna Patrícia de Pinho Silva', 'ANNA PATRICIA DE PINHO SILVA', NULL, 'Advogada / Ativista', '61 99130-2132', '61991302132', NULL, 'dicabetica_', 'Brasília', NULL, NULL),
  ('tel-11991612859-juli', 'Juliano Cappi', 'JULIANO CAPPI', 'CGI.br', 'Relgov', '11 99161-2859', '11991612859', NULL, NULL, 'SP', NULL, NULL),
  ('tel-61988648000-feli', 'Felipe', 'FELIPE', 'Foco', 'Sócio', '61 98864-8000', '61988648000', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61984481417-brun', 'Bruno', 'BRUNO', 'EssentJus', 'Agente de expansão', '61 98448-1417', '61984481417', NULL, NULL, NULL, NULL, NULL),
  ('tel-21997346906-luci', 'Lucinha', 'LUCINHA', 'Casa do Menor São Miguel Arcanjo', 'Presidenta', '21 99734-6906', '21997346906', NULL, NULL, 'Fortaleza', 'osc-casa-menor-fortaleza', '2304400'),
  ('tel-8588258915-laur', 'Lauro Diniz Peixoto', 'LAURO DINIZ PEIXOTO', 'Eleitor', NULL, '85 88258915', '8588258915', NULL, NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-85988280509-criz', 'Crizeuda Freire (INSS)', 'CRIZEUDA FREIRE INSS', 'INSS', 'Assistente Social', '85 988280509', '85988280509', 'crizeudafreire@gmail.com', NULL, 'Fortaleza', NULL, '2304400'),
  ('tel-61981878213-jane', 'Jane Matos', 'JANE MATOS', 'Wellington Dias', NULL, '61 98187-8213', '61981878213', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-61996623797-ana', 'Ana Luiza A.', 'ANA LUIZA A', 'Pacto Contra a Fome', 'Analista', '61 99662-3797', '61996623797', NULL, NULL, 'Brasília', 'osc-pacto-contra-fome', NULL),
  ('tel-61981557503-keyl', 'Keyla Miziara', 'KEYLA MIZIARA', 'Pacto Contra a Fome', 'Analista', '61 98155-7503', '61981557503', NULL, 'Knayaramiziara', 'Brasília', 'osc-pacto-contra-fome', NULL),
  ('tel-38997243101-beth', 'Bethânia Soares Pina', 'BETHANIA SOARES PINA', 'UNB / FGV', 'Estudante', '38 99724-3101', '38997243101', NULL, 'beth_sare', 'Brasília', NULL, NULL),
  ('tel-85988059909-ales', 'Alessandro Simões', 'ALESSANDRO SIMOES', 'Sind. dos Farmaceuticos do Ceará', 'Vice-presidente', '85 98805-9909', '85988059909', NULL, 'alessandrosimoes_', 'Fortaleza', 'osc-sindfarmaceuticos-ce', '2304400'),
  ('tel-61996623997-ana', 'Ana Luisa Alvarenga', 'ANA LUISA ALVARENGA', 'Pacto Contra a Fome', 'Advogada', '61 99662-3997', '61996623997', NULL, 'analuasant', 'Brasília', 'osc-pacto-contra-fome', NULL),
  ('tel-85996209830-luca', 'Lucas Rozzoline', 'LUCAS ROZZOLINE', 'CAU-CE', 'Arquiteto', '85 99620-9830', '85996209830', NULL, NULL, 'Fortaleza', 'inst-cau-ce', '2304400'),
  ('tel-61985149406-phel', 'Phelipe Sales / Geovana', 'PHELIPE SALES GEOVANA', 'Otimistas Consultoria', 'Representantes', '61 98514-9406', '61985149406', 'otimistaconsultoria@gmail.com', NULL, 'Brasília', NULL, NULL),
  ('tel-85999982564-sami', 'Samia Farias', 'SAMIA FARIAS', 'Defensora do Ceará', 'Defensora Geral', '85 99998-2564', '85999982564', NULL, 'samiacfarias', NULL, 'inst-dpge-ce', NULL),
  ('tel-85999443644-cami', 'Camile Vieira', 'CAMILE VIEIRA', 'Defensora do Ceará', 'Assessora de Relacionamento Institucional', '85 99944-3644', '85999443644', NULL, 'camilinhavnm', NULL, 'inst-dpge-ce', NULL),
  ('tel-61982077550-luan', 'Luan', 'LUAN', 'Senado', NULL, '61 98207-7550', '61982077550', NULL, NULL, NULL, NULL, NULL),
  ('tel-61993378022-raul', 'Raul Souza', 'RAUL SOUZA', 'Senador Jorge Kajuru', 'Subchefe de gabinete', '61 99337-8022', '61993378022', NULL, NULL, NULL, NULL, NULL),
  ('tel-61993299046-lian', 'Liana Souza', 'LIANA SOUZA', 'Senador Jorge Kajuru', 'Assessora Legislativa', '61 99329-9046', '61993299046', NULL, NULL, NULL, NULL, NULL),
  ('tel-16981597803-luma', 'Luma Paschoalato', 'LUMA PASCHOALATO', 'Senador Jorge Kajuru', 'Assessora Legislativa', '16 98159-7803', '16981597803', NULL, NULL, NULL, NULL, NULL),
  ('tel-41992070072-herr', 'Herrman Muller', 'HERRMAN MULLER', 'ANDES', '2º secretário', '41 99207-0072', '41992070072', NULL, NULL, 'Curitiba/PR', 'osc-andes-sn', NULL),
  ('tel-83988994284-tass', 'Tássio Júlio', 'TASSIO JULIO', 'ANDES', 'Docente', '83 98899-4284', '83988994284', NULL, NULL, 'Corumbá/MS', 'osc-andes-sn', NULL),
  ('tel-97981027012-gils', 'Gilse Elisa Rodrigues', 'GILSE ELISA RODRIGUES', 'ANDES', 'Comissão Nacional de Mobilização', '97 98102-7012', '97981027012', NULL, NULL, 'Benjamim Constantino (AM)', 'osc-andes-sn', NULL),
  ('tel-11998287017-rena', 'Renato José', 'RENATO JOSE', 'ANDES', 'Docente', '11 99828-7017', '11998287017', NULL, NULL, 'Santana do Livramento RN', 'osc-andes-sn', NULL),
  ('tel-85996174116-euza', 'Euza Raquel', 'EUZA RAQUEL', 'ANDES', 'Coordenação Política', '85 99617-4116', '85996174116', NULL, NULL, 'Fortaleza', 'osc-andes-sn', '2304400'),
  ('tel-61997030903-osva', 'Osvaldo Neto', 'OSVALDO NETO', 'TJDFT', 'Oficial de Justiça', '61 99703-0903', '61997030903', NULL, NULL, NULL, NULL, NULL),
  ('tel-88992906416-rodr', 'Rodrigo Marcelino Andrade', 'RODRIGO MARCELINO ANDRADE', 'Frente Parlamentar Mista Ambientalista', 'Assessor Técnico Legislativo', '(88) 99290-6416', '88992906416', NULL, NULL, 'Brasília', NULL, NULL),
  ('tel-85988306636-vict', 'Victor Silva', 'VICTOR SILVA', 'Prefeitura de Pentecoste', 'Secretário', '85 98830-6636', '85988306636', NULL, 'victorpsilva', 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-85989554040-vice', 'Vicente Júnior', 'VICENTE JUNIOR', 'Prefeitura de Pentecoste', 'Secretário de Governo', '85 98955-4040', '85989554040', NULL, NULL, 'Pentecoste', 'prefeitura-2310704', '2310704'),
  ('tel-21998999120-cris', 'Cristina V. Gomes', 'CRISTINA V GOMES', 'CP2', 'Assis. De Aluno', '21 99899-9120', '21998999120', NULL, NULL, 'RJ', NULL, NULL),
  ('tel-94991775247-robs', 'Robson Silva', 'ROBSON SILVA', 'IFPA', 'Assis. De Aluno', '94 99177-5247', '94991775247', NULL, NULL, 'Pará', NULL, NULL),
  ('tel-88998157292-fran', 'Franscisco Romaro de Lima', 'FRANSCISCO ROMARO DE LIMA', 'Vereador', 'Banabuiú', '88 99815-7292', '88998157292', NULL, 'verromariolima', 'Banabuiú', NULL, '2301851'),
  ('tel-88981427472-clar', 'Clarice F. Maciel', 'CLARICE F MACIEL', 'Vereadora', 'Banabuiú', '88 98142-7472', '88981427472', NULL, 'clariceferreira', 'Banabuiú', NULL, '2301851')
) AS v(ckey, fname, nname, org, role_t, phone, digits, email, social, loc_raw, stk_slug, mun_ibge)
LEFT JOIN stakeholders s ON s.stakeholder_slug = v.stk_slug
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = v.mun_ibge
ON CONFLICT (contact_key) DO UPDATE SET
  full_name = EXCLUDED.full_name,
  organization_name = COALESCE(EXCLUDED.organization_name, cabinet_contacts.organization_name),
  role_title = COALESCE(EXCLUDED.role_title, cabinet_contacts.role_title),
  phone = COALESCE(EXCLUDED.phone, cabinet_contacts.phone),
  phone_digits = COALESCE(EXCLUDED.phone_digits, cabinet_contacts.phone_digits),
  email = COALESCE(EXCLUDED.email, cabinet_contacts.email),
  social_handle = COALESCE(EXCLUDED.social_handle, cabinet_contacts.social_handle),
  stakeholder_id = COALESCE(EXCLUDED.stakeholder_id, cabinet_contacts.stakeholder_id),
  municipality_id = COALESCE(EXCLUDED.municipality_id, cabinet_contacts.municipality_id),
  municipality_ibge = COALESCE(EXCLUDED.municipality_ibge, cabinet_contacts.municipality_ibge),
  updated_at = now();


-- ── 7. Importação das Reuniões Presenciais no Gabinete 2025–2026 (presence_records) ──────
INSERT INTO presence_records (
  external_sheet_key, location, date, date_is_approx, type, title, pauta, encaminhamento,
  attended_by, attendees_count, participants, notes, sector, mandate_cycle,
  stakeholder_id, municipality_id, municipality_ibge
)
SELECT
  v.skey, v.loc, v.dt, v.approx, v.mtype, v.title, v.pauta, v.enc,
  v.advs, v.acount, v.parts, v.notes, v.sec, v.mcycle,
  s.id, cm.id, cm.ibge_code
FROM (VALUES
  ('sheet_2025_r004', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Pl 229/2023 desapensar o Pl do Bismark aposentadoria Especial Insalubridade', 'Pl 229/2023 desapensar o Pl do Bismark aposentadoria Especial Insalubridade', 'Marinete', '{"Marinete"}'::text[], 3, 'Francisco Xavier (AACEMB - SINDRA CSE), Paula Veneza (CONACS), Oscar Alves (CONACS)', 'Pauta: Pl 229/2023 desapensar o Pl do Bismark aposentadoria Especial Insalubridade
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'osc-conacs-ce', '2302107'),
  ('sheet_2025_r007', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Atendimento no Gabinete — CCVIDEIRA', NULL, NULL, '{}'::text[], 1, 'Pastor Costa Neto (CCVIDEIRA)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r008', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Atendimento no Gabinete — SINSFUPECE', NULL, NULL, '{}'::text[], 1, 'Francisco Alves (SINSFUPECE)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r009', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Emenda Parlamentar -Emenda Custeio saúde', 'Emenda Parlamentar -Emenda Custeio saúde', 'Marinete', '{"Marinete"}'::text[], 1, 'Manoel Deodato (Prefeitura de Canidé)', 'Pauta: Emenda Parlamentar -Emenda Custeio saúde
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'prefeitura-2302800', '2302800'),
  ('sheet_2025_r010', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Emenda Parlamentar', 'Emenda Parlamentar', 'Marinete', '{"Marinete"}'::text[], 1, 'Daniel Bie (prefeitura Itatira)', 'Pauta: Emenda Parlamentar
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2306603', '2306603'),
  ('sheet_2025_r011', 'brasilia', '2025-09-01'::date, true, 'reuniao', 'Atendimento no Gabinete — Fortaleza', NULL, NULL, '{}'::text[], 1, 'Wladia Medeiros', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r013', 'brasilia', '2025-03-26'::date, false, 'reuniao', 'Projetos da Associação Cearense das Masterctomizadas - Toque de Vida', 'Projetos da Associação Cearense das Masterctomizadas - Toque de Vida', NULL, '{}'::text[], 1, 'Francisca Saraiva (Associação das Mulheres AMI)', 'Pauta: Projetos da Associação Cearense das Masterctomizadas - Toque de Vida', 'saude', 'camara_3_2023_2027', 'osc-ami-iguatu', '2305506'),
  ('sheet_2025_r014', 'brasilia', '2025-01-27'::date, false, 'reuniao', 'Apoio para ações UNILAB', 'Apoio para ações UNILAB', NULL, '{}'::text[], 1, 'Luma Andrade (UNILAB)', 'Pauta: Apoio para ações UNILAB', 'educacao', 'camara_3_2023_2027', 'inst-unilab-redencao', '2304400'),
  ('sheet_2025_r016', 'brasilia', '2025-02-11'::date, false, 'reuniao', 'Aproximação - esteve com Prefeito de Aratuba (Joerly)', 'Aproximação - esteve com Prefeito de Aratuba (Joerly)', NULL, '{}'::text[], 1, 'Lucas Arruda (Prefeito de Mulungu)', 'Pauta: Aproximação - esteve com Prefeito de Aratuba (Joerly)', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2309102', '2309102'),
  ('sheet_2025_r017', 'brasilia', '2025-02-13'::date, false, 'reuniao', 'IFCE - emenda umirim (auxílios) prioridade para alimentação - Interprete de Libras - emenda para creche', 'IFCE - emenda umirim (auxílios) prioridade para alimentação - Interprete de Libras - emenda para creche', 'Afonso/Nágela', '{"Afonso", "Nágela"}'::text[], 3, 'Marcel Mendonça (IFCE - Reitoria), Adriana Costa (IFCE- Fortaleza), Maria Michele (IFCE- UMIRIM)', 'Pauta: IFCE - emenda umirim (auxílios) prioridade para alimentação - Interprete de Libras - emenda para creche
Encaminhamento: Afonso/Nágela', 'educacao', 'camara_3_2023_2027', 'inst-ifce-reitoria', '2304400'),
  ('sheet_2025_r020', 'brasilia', '2025-02-19'::date, false, 'reuniao', 'Veto Zika Vírus', 'Veto Zika Vírus', 'Afonso', '{"Afonso"}'::text[], 1, 'Luciana Arrais (UNIZIKA)', 'Pauta: Veto Zika Vírus
Encaminhamento: Afonso', 'saude', 'camara_3_2023_2027', 'osc-unizika', '2304400'),
  ('sheet_2025_r021', 'brasilia', '2025-02-19'::date, false, 'reuniao', 'Projeto de Esporte', 'Projeto de Esporte', 'Afonso', '{"Afonso"}'::text[], 1, 'Paloma Timbó', 'Pauta: Projeto de Esporte
Encaminhamento: Afonso', 'infraestrutura', 'camara_3_2023_2027', NULL, '2313203'),
  ('sheet_2025_r022', 'brasilia', '2025-02-20'::date, false, 'reuniao', 'Política Nacional de cães deserviço e alguma ajuda ao Projeto', 'Política Nacional de cães deserviço e alguma ajuda ao Projeto', NULL, '{}'::text[], 1, 'Nilmar (Mov. De Pessoas com Deficiência)', 'Pauta: Política Nacional de cães deserviço e alguma ajuda ao Projeto', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r023', 'brasilia', '2025-03-17'::date, false, 'reuniao', 'Emenda Parlamentar', 'Emenda Parlamentar', NULL, '{}'::text[], 2, 'Maria Elizandra (ONG Desafio Nova Vida), Maria do Carmo (ONG Desafio Nova Vida)', 'Pauta: Emenda Parlamentar', 'infraestrutura', 'camara_3_2023_2027', 'osc-desafio-nova-vida', '2304400'),
  ('sheet_2025_r025', 'brasilia', '2025-03-18'::date, false, 'reuniao', 'Aprovar a LOA', 'Aprovar a LOA', 'Marinete (encaminhado pra Nágela)', '{"Marinete", "Nágela"}'::text[], 1, 'Alrineide Pereira (UFC (SINTUFCE))', 'Pauta: Aprovar a LOA
Encaminhamento: Marinete (encaminhado pra Nágela)', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2025_r026', 'brasilia', '2025-03-18'::date, false, 'reuniao', 'Solicitação de Emenda Parlamentar', 'Solicitação de Emenda Parlamentar', 'Marinete (encaminhado pra Nágela)', '{"Marinete", "Nágela"}'::text[], 2, 'Rita de Cássia (UFC), Yago Rodrigues (UFCA)', 'Pauta: Solicitação de Emenda Parlamentar
Encaminhamento: Marinete (encaminhado pra Nágela)', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2025_r028', 'brasilia', '2025-03-19'::date, false, 'reuniao', 'Emendas voltadas para o Hospital Maternidade São Vicente de Paulo', 'Emendas voltadas para o Hospital Maternidade São Vicente de Paulo', 'Marinete', '{"Marinete"}'::text[], 1, 'Joanes Sampaio', 'Pauta: Emendas voltadas para o Hospital Maternidade São Vicente de Paulo
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'inst-hosp-sao-vicente-barbalha', '2301901'),
  ('sheet_2025_r029', 'brasilia', '2025-03-20'::date, false, 'reuniao', 'Articular recurso para o Ceará, Projeto de Esporte', 'Articular recurso para o Ceará, Projeto de Esporte', NULL, '{}'::text[], 1, 'Renezito', 'Pauta: Articular recurso para o Ceará, Projeto de Esporte', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r030', 'brasilia', '2025-03-20'::date, false, 'reuniao', 'Apoio ao PL nº 1.324/2022', 'Apoio ao PL nº 1.324/2022', 'Afonso', '{"Afonso"}'::text[], 4, 'Antônio Claudio (COTRALP), José Ivan (COTRALP), Francisco Sousa (COTRALP), Daniel Assunção (COTRALP)', 'Pauta: Apoio ao PL nº 1.324/2022
Encaminhamento: Afonso', 'infraestrutura', 'camara_3_2023_2027', 'osc-cotralp', '2309607'),
  ('sheet_2025_r034', 'brasilia', '2025-04-01'::date, false, 'reuniao', 'Apoia as emendas 123, 207 e 270 - MP 1286/24 - quer falar com a deputada', 'Apoia as emendas 123, 207 e 270 - MP 1286/24 - quer falar com a deputada', NULL, '{}'::text[], 1, 'Kennedy Vasconcelos (UFC/ ENGARQUIFE)', 'Pauta: Apoia as emendas 123, 207 e 270 - MP 1286/24 - quer falar com a deputada', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', NULL),
  ('sheet_2025_r038', 'brasilia', '2025-08-13'::date, false, 'reuniao', 'Emendas Orçamentárias 2026', 'Emendas Orçamentárias 2026', 'Marinete', '{"Marinete"}'::text[], 1, 'Ana Clara Cavalcante (Embrapa)', 'Pauta: Emendas Orçamentárias 2026
Encaminhamento: Marinete', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', 'inst-embrapa-sobral', '2312908'),
  ('sheet_2025_r039', 'brasilia', '2025-08-13'::date, false, 'reuniao', 'Pleitos para Hospital da Maternidade Santa Luzia', 'Pleitos para Hospital da Maternidade Santa Luzia', 'Marinete', '{"Marinete"}'::text[], 3, 'Irmã Patricia, Irmã Maria da Graça (Hospita Maternidade Santa Luzia), Júnior Porto (Hospita Maternidade Santa Luzia)', 'Pauta: Pleitos para Hospital da Maternidade Santa Luzia
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'inst-hosp-santa-luzia-aracati', '2301109'),
  ('sheet_2025_r042', 'brasilia', '2025-04-09'::date, false, 'reuniao', 'Emenda Parlamentar', 'Emenda Parlamentar', NULL, '{}'::text[], 1, 'Alex Nunes', 'Pauta: Emenda Parlamentar', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2313401', '2313401'),
  ('sheet_2025_r043', 'brasilia', '2025-09-02'::date, false, 'reuniao', 'Atendimento no Gabinete — UFC', NULL, NULL, '{}'::text[], 1, 'Jose Maria Castro (UFC)', NULL, 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2025_r044', 'brasilia', '2025-09-09'::date, false, 'reuniao', 'Emendas casa Menor em Fortaleza', 'Emendas casa Menor em Fortaleza', 'Nágela/Marinete', '{"Marinete", "Nágela"}'::text[], 1, 'Lúcia Cardoso (Casa do Menor)', 'Pauta: Emendas casa Menor em Fortaleza
Encaminhamento: Nágela/Marinete', 'mulheres_juventude', 'camara_3_2023_2027', 'osc-casa-menor-fortaleza', '2304400'),
  ('sheet_2025_r045', 'brasilia', '2025-09-09'::date, false, 'reuniao', 'Apresentação de emendas Liderança PT', 'Apresentação de emendas Liderança PT', 'Marinete', '{"Marinete"}'::text[], 1, 'Marcelo Nascimento (Sindigás)', 'Pauta: Apresentação de emendas Liderança PT
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r046', 'brasilia', '2025-09-16'::date, false, 'reuniao', 'Comissão Especial Estatuto do Povo Cigano', 'Comissão Especial Estatuto do Povo Cigano', 'Karla Karam', '{"Karla Karam"}'::text[], 1, 'José Eudo da Silva (Povos Ciganos)', 'Pauta: Comissão Especial Estatuto do Povo Cigano
Encaminhamento: Karla Karam', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2303709'),
  ('sheet_2025_r047', 'brasilia', '2025-09-16'::date, false, 'reuniao', 'Emenda Parlamentar', 'Emenda Parlamentar', NULL, '{}'::text[], 1, 'Capitã Samara Dantas (Corpo de Bombeiros Militar)', 'Pauta: Emenda Parlamentar', 'infraestrutura', 'camara_3_2023_2027', 'inst-cbmce', '2304400'),
  ('sheet_2025_r048', 'brasilia', '2025-09-17'::date, false, 'reuniao', 'Emenda Parlamentar corpo de bombeiros Militar do Ceará', 'Emenda Parlamentar corpo de bombeiros Militar do Ceará', 'Marinete', '{"Marinete"}'::text[], 3, 'Mário (Secretaria governo), Marcio (Secretaria governo), Dédé Soldado (Prefeito)', 'Pauta: Emenda Parlamentar corpo de bombeiros Militar do Ceará
Encaminhamento: Marinete', 'direitos_humanos', 'camara_3_2023_2027', 'inst-cbmce', '2310852'),
  ('sheet_2025_r051', 'brasilia', '2025-09-23'::date, false, 'reuniao', 'Atendimento no Gabinete — UFC', NULL, 'Afonso', '{"Afonso"}'::text[], 1, 'Raquel (UFC)', 'Encaminhamento: Afonso', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2025_r052', 'brasilia', '2025-09-24'::date, false, 'reuniao', 'Incluir na Receita assinatura da Pec Segurança Pública', 'Incluir na Receita assinatura da Pec Segurança Pública', NULL, '{}'::text[], 1, 'Alexandre Marques (SINDFISCO)', 'Pauta: Incluir na Receita assinatura da Pec Segurança Pública', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r053', 'brasilia', '2025-09-30'::date, false, 'reuniao', 'visita ao gabinete e pedido de ajuda de custo para alimentação', 'visita ao gabinete e pedido de ajuda de custo para alimentação', 'Marinete', '{"Marinete"}'::text[], 2, 'Geovana Rodrigues (COREG), Maryanne de Lima Holanda (Sindicato Mova-se)', 'Pauta: visita ao gabinete e pedido de ajuda de custo para alimentação
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', 'osc-mova-se', '2311405'),
  ('sheet_2025_r057', 'brasilia', '2025-10-01'::date, false, 'reuniao', 'Atendimento no Gabinete — Avanço das Mulheres', NULL, NULL, '{}'::text[], 1, 'Gabriela Assad (Avanço das Mulheres)', NULL, 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r058', 'brasilia', '2025-10-01'::date, false, 'reuniao', 'Data Centers e Impactos Socioambienais', 'Data Centers e Impactos Socioambienais', NULL, '{}'::text[], 1, 'Pedro Sepulvedy (IDEC)', 'Pauta: Data Centers e Impactos Socioambienais', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r059', 'brasilia', '2025-10-01'::date, false, 'reuniao', 'Emenda Parlamentar', 'Emenda Parlamentar', NULL, '{}'::text[], 2, 'Milena Alves dos Santos (Associação dos Educadores Populares do Ceará), Lucileide Lourenço Castro (Coletivo das Mulheres Girassóis)', 'Pauta: Emenda Parlamentar', 'infraestrutura', 'camara_3_2023_2027', NULL, '2313104'),
  ('sheet_2025_r061', 'brasilia', '2025-10-01'::date, false, 'reuniao', 'Denúncia - Servidora Pública', 'Denúncia - Servidora Pública', 'Falou com a Wladia', '{"Wladia"}'::text[], 1, 'Mary Anne de Lima Holanda (Sindicato mova-se)', 'Pauta: Denúncia - Servidora Pública
Encaminhamento: Falou com a Wladia', 'direitos_humanos', 'camara_3_2023_2027', 'osc-mova-se', '2304400'),
  ('sheet_2025_r062', 'brasilia', '2025-10-09'::date, false, 'reuniao', 'Pedido de Apoio - SINDSaúde', 'Pedido de Apoio - SINDSaúde', NULL, '{}'::text[], 1, 'José Guilherme Neto (SINDSaúde)', 'Pauta: Pedido de Apoio - SINDSaúde', 'saude', 'camara_3_2023_2027', 'osc-sindsaude-ce', '2304400'),
  ('sheet_2025_r063', 'brasilia', '2025-10-14'::date, false, 'reuniao', 'Atendimento no Gabinete — ASEZ', NULL, NULL, '{}'::text[], 1, 'Danyele Pacheco (ASEZ)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r064', 'brasilia', '2025-10-15'::date, false, 'reuniao', 'MP 1304 - Garantir que a MP 1304 Não prejudique o pequeno produtor de energia e nã cntrarie o garatido pela Lei 14.300/2022', 'MP 1304 - Garantir que a MP 1304 Não prejudique o pequeno produtor de energia e nã cntrarie o garatido pela Lei 14.300/2022', NULL, '{}'::text[], 1, 'Lucas Melo (Frente Cearense Geração)', 'Pauta: MP 1304 - Garantir que a MP 1304 Não prejudique o pequeno produtor de energia e nã cntrarie o garatido pela Lei 14.300/2022', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r067', 'brasilia', '2025-10-22'::date, false, 'reuniao', 'está em Brasília e gostaria de falar com d a Deputada', 'está em Brasília e gostaria de falar com d a Deputada', 'Marinete', '{"Marinete"}'::text[], 1, 'Teodoro', 'Pauta: está em Brasília e gostaria de falar com d a Deputada
Encaminhamento: Marinete', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2300754'),
  ('sheet_2025_r068', 'brasilia', '2025-10-22'::date, false, 'reuniao', 'Anexo em ofício', 'Anexo em ofício', 'Apoio Financeiro', '{}'::text[], 1, 'Paulo Ricardo (LGBT)', 'Pauta: Anexo em ofício
Encaminhamento: Apoio Financeiro', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2311801'),
  ('sheet_2025_r069', 'brasilia', '2025-10-23'::date, false, 'reuniao', 'Atualização da Lei 3999/61', 'Atualização da Lei 3999/61', 'Aprovação PL''s 765/15 e 1365/22-Senado', '{}'::text[], 3, 'Oldack Sucupira (Sindiodonto-CE), Francisco Jussiê (Sindiodonto-CE), AldivanDias (Sindiodonto-CE)', 'Pauta: Atualização da Lei 3999/61
Encaminhamento: Aprovação PL''s 765/15 e 1365/22-Senado', 'saude', 'camara_3_2023_2027', 'osc-sindiodonto-ce', '2304202'),
  ('sheet_2025_r072', 'brasilia', '2025-10-23'::date, false, 'reuniao', 'Emenda Parlamentar tramitando - Moraca', 'Emenda Parlamentar tramitando - Moraca', 'Marinete atendeu', '{"Marinete"}'::text[], 2, 'Alyne Alencar (Conselho LGBT), Davidson Kennedy (Conselho LGBT IVC)', 'Pauta: Emenda Parlamentar tramitando - Moraca
Encaminhamento: Marinete atendeu', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2307304'),
  ('sheet_2025_r074', 'brasilia', '2025-10-28'::date, false, 'reuniao', 'Piso Farmacêutico (Relator Gastão)', 'Piso Farmacêutico (Relator Gastão)', 'Falar c/ Dep. apoio', '{}'::text[], 1, 'André (Farmacêutico Sindicato)', 'Pauta: Piso Farmacêutico (Relator Gastão)
Encaminhamento: Falar c/ Dep. apoio', 'saude', 'camara_3_2023_2027', 'osc-sindfarmaceuticos-ce', NULL),
  ('sheet_2025_r075', 'brasilia', '2025-10-28'::date, false, 'reuniao', 'Atendimento no Gabinete — NHR Brasil', NULL, 'Reunir Fortaleza', '{}'::text[], 2, 'Cipriano Ayala (NHR Brasil), Ana Rita Cardoso (Fundação NHR Brasil)', 'Encaminhamento: Reunir Fortaleza', 'infraestrutura', 'camara_3_2023_2027', 'osc-nhr-brasil', '2304400'),
  ('sheet_2025_r077', 'brasilia', '2025-10-28'::date, false, 'reuniao', 'Atendimento no Gabinete — SindCFC', NULL, 'Informar Deputada. Pedir audiência com Boulos para Feneauto (Afonso atendeu)', '{"Afonso"}'::text[], 3, 'Ari Lima (SindCFC), Eliardo Martins (Sindicato das Auto Escolas do Ceará), Alisson Maia (SINDFC''s)', 'Encaminhamento: Informar Deputada. Pedir audiência com Boulos para Feneauto (Afonso atendeu)', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r080', 'brasilia', '2025-10-28'::date, false, 'reuniao', 'PL 2338/2023 (Comissão de IA)', 'PL 2338/2023 (Comissão de IA)', 'Reunião prévia antes da reunião da IA', '{}'::text[], 3, 'Fernanda Rodrigues (IRIS), Paula Guedes (Artigo 19), Alexandre A Gonzales (DIRACOM/CDR)', 'Pauta: PL 2338/2023 (Comissão de IA)
Encaminhamento: Reunião prévia antes da reunião da IA', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r083', 'brasilia', '2025-10-29'::date, false, 'reuniao', 'PLP 18/21 e Emenda de Bancada', 'PLP 18/21 e Emenda de Bancada', 'Afonso atendeu', '{"Afonso"}'::text[], 2, 'Roberto Hugo Martins (CBMCE), Davi Teixeira Martins (CBMCE)', 'Pauta: PLP 18/21 e Emenda de Bancada
Encaminhamento: Afonso atendeu', 'infraestrutura', 'camara_3_2023_2027', 'inst-cbmce', '2304400'),
  ('sheet_2025_r085', 'brasilia', '2025-10-29'::date, false, 'reuniao', 'Entrega de Livro para a Deputada', 'Entrega de Livro para a Deputada', NULL, '{}'::text[], 1, 'Walter Barreto Jr. (Universidade de Salvador)', 'Pauta: Entrega de Livro para a Deputada', 'cultura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r086', 'brasilia', '2025-10-30'::date, false, 'reuniao', 'Atendimento no Gabinete — Astego', NULL, NULL, '{}'::text[], 2, 'Daniela Lafé (Astego), Léia (Astego)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r090', 'brasilia', '2025-11-04'::date, false, 'reuniao', 'Indicação do Paulo Assunçao - processso de recredenciamento de curso Ead -no MEC', 'Indicação do Paulo Assunçao - processso de recredenciamento de curso Ead -no MEC', 'Atendido pela Marinete, encaminhado para o MEC e atendido pelo MEC', '{"Marinete"}'::text[], 1, 'Jair Célio Moreira Jr e Ana Carolina Rossi (Fortaleza)', 'Pauta: Indicação do Paulo Assunçao - processso de recredenciamento de curso Ead -no MEC
Encaminhamento: Atendido pela Marinete, encaminhado para o MEC e atendido pelo MEC', 'educacao', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r091', 'brasilia', '2025-11-04'::date, false, 'reuniao', 'Reforma Administrativa', 'Reforma Administrativa', NULL, '{}'::text[], 1, 'Ione Pinho (Procuradora Federal AGU)', 'Pauta: Reforma Administrativa', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r092', 'brasilia', '2025-11-04'::date, false, 'reuniao', 'Atendimento no Gabinete — PCdoB-CE', NULL, 'Reunião em Fortaleza com Luizianne', '{"Senadora Luizianne"}'::text[], 1, 'Luis Carlos Baes (PCdoB-CE)', 'Encaminhamento: Reunião em Fortaleza com Luizianne', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r093', 'brasilia', '2025-11-05'::date, false, 'reuniao', 'Atendimento no Gabinete — CBOO', NULL, 'Marinete atendeu', '{"Marinete"}'::text[], 4, 'Emerson Abrahão Costa (CBOO), Marília Silva Peixoto (CBOO), Tiago Paixão (CBOO), Carmélio (CBOO e CDL Quixadá)', 'Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', NULL, '2305506'),
  ('sheet_2025_r097', 'brasilia', '2025-11-05'::date, false, 'reuniao', 'Embrapa - Visita Emenda de Bancada', 'Embrapa - Visita Emenda de Bancada', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Ana Clara R. Cavalcante (Ebrapa)', 'Pauta: Embrapa - Visita Emenda de Bancada
Encaminhamento: Marinete atendeu', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', 'inst-embrapa-sobral', '2312908'),
  ('sheet_2025_r098', 'brasilia', '2025-11-06'::date, false, 'reuniao', 'Recurso para cobertura de quadra de lazer no centro do município', 'Recurso para cobertura de quadra de lazer no centro do município', 'Marinete atendeu', '{"Marinete"}'::text[], 2, 'Marcos Norjosa (Prefeito), Marcondes (Prefeito)', 'Pauta: Recurso para cobertura de quadra de lazer no centro do município
Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2309805', '2309805'),
  ('sheet_2025_r100', 'brasilia', '2025-11-06'::date, false, 'reuniao', 'Pedido de Emenda - Jornalismo Fiocruz', 'Pedido de Emenda - Jornalismo Fiocruz', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Antonio Martins (Outras Palavras)', 'Pauta: Pedido de Emenda - Jornalismo Fiocruz
Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r101', 'brasilia', '2025-11-07'::date, false, 'reuniao', 'Deixaram a mala', 'Deixaram a mala', 'Contato para ligar qualquer coisa', '{}'::text[], 1, 'Wesley Ribeiro (UFC)', 'Pauta: Deixaram a mala
Encaminhamento: Contato para ligar qualquer coisa', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2025_r102', 'brasilia', '2025-11-11'::date, false, 'reuniao', 'Emendas DIEESE', 'Emendas DIEESE', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Alexandre Ferraz (Dieese)', 'Pauta: Emendas DIEESE
Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r103', 'brasilia', '2025-11-12'::date, false, 'reuniao', 'Emenda UFCA', 'Emenda UFCA', 'Marinete atendeu', '{"Marinete"}'::text[], 2, 'Tiago Viana (PROAD/UFCA), Mateus Ferreira (PROPLAN/UCA)', 'Pauta: Emenda UFCA
Encaminhamento: Marinete atendeu', 'educacao', 'camara_3_2023_2027', 'inst-ufca-juazeiro', '2304202'),
  ('sheet_2025_r106', 'brasilia', '2025-11-16'::date, false, 'reuniao', 'Posse da Juventude PT em Salvador', 'Posse da Juventude PT em Salvador', NULL, '{}'::text[], 1, 'Emely Barbosa (JDS)', 'Pauta: Posse da Juventude PT em Salvador', 'mulheres_juventude', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r108', 'brasilia', '2025-11-18'::date, false, 'reuniao', 'Emenda Parlamentar para saúde', 'Emenda Parlamentar para saúde', 'Marinete', '{"Marinete"}'::text[], 4, 'Sulamita Silva, Marília Barbosa (Prefeitura), Vicente de Paulo (Prefeitura), Tony Ramos Ribeiro (vice-prefeito)', 'Pauta: Emenda Parlamentar para saúde
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'prefeitura-2310704', '2310704'),
  ('sheet_2025_r112', 'brasilia', '2025-12-09'::date, false, 'reuniao', 'Atendimento no Gabinete — Fortaleza', NULL, NULL, '{}'::text[], 1, 'Rony', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r116', 'brasilia', '2025-11-26'::date, false, 'reuniao', 'Leno de cabrango', 'Leno de cabrango', NULL, '{}'::text[], 1, 'Francisco', 'Pauta: Leno de cabrango', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r119', 'brasilia', '2025-12-02'::date, false, 'reuniao', 'Atendimento no Gabinete — Defensoria Pública Geral do Estado do CE', NULL, NULL, '{}'::text[], 2, 'Daniela Alencar (Defensoria Pública Geral do Estado do CE), Leandro Sousa Bessa (Defensoria Pública Geral do Estado do CE)', NULL, 'direitos_humanos', 'camara_3_2023_2027', 'inst-dpge-ce', '2304400'),
  ('sheet_2025_r121', 'brasilia', '2025-12-03'::date, false, 'reuniao', 'DEVs de Impacto - Soluções para problemas reais - Impacto social com IA', 'DEVs de Impacto - Soluções para problemas reais - Impacto social com IA', NULL, '{}'::text[], 5, 'Flávia Matos (Pontavoz), Felipe Gigante (Dev de Impacto), Caroline Rego (Apny Brasil), João Marques (Dev de Impacto), Paula Z Piva (Dev de Impacto)', 'Pauta: DEVs de Impacto - Soluções para problemas reais - Impacto social com IA', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2025_r126', 'brasilia', '2025-12-03'::date, false, 'reuniao', 'Agenda com a Deputada para visitar o campus e solicitação de emenda parlamentar', 'Agenda com a Deputada para visitar o campus e solicitação de emenda parlamentar', NULL, '{}'::text[], 3, 'Gleydson Lima (IFCE - Campus Cedro), Nustenil (IFCE - Campus Crato), Alex Jussilenu (IFCE - Campus Juazeiro do Norte)', 'Pauta: Agenda com a Deputada para visitar o campus e solicitação de emenda parlamentar', 'educacao', 'camara_3_2023_2027', 'inst-ifce-cedro', '2303808'),
  ('sheet_2025_r129', 'brasilia', '2025-12-08'::date, false, 'reuniao', 'Visita institucional', 'Visita institucional', 'Marinete atendeu', '{"Marinete"}'::text[], 4, 'Henrique Araújo (OAB/CE), Visitante s/ nome registrado, Kelvyn Robson Holanda (OAB/CE), Erduanda (OAB/CE)', 'Pauta: Visita institucional
Encaminhamento: Marinete atendeu', 'direitos_humanos', 'camara_3_2023_2027', 'inst-oab-ce', '2304400'),
  ('sheet_2025_r133', 'brasilia', '2025-12-09'::date, false, 'reuniao', 'Visita institucional', 'Visita institucional', 'Marinete atendeu', '{"Marinete"}'::text[], 2, 'Márcio Ribeito Damasceno (Conselho Municipal dos Direitos LGBT), Francisco Queiroz (CMDPA)', 'Pauta: Visita institucional
Encaminhamento: Marinete atendeu', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2313203'),
  ('sheet_2025_r135', 'brasilia', '2025-12-09'::date, false, 'reuniao', 'PL 185/2024 que regulamenta a aposentadoria especial do CONACS - Confederação Nacional dos Agentes Comunitários de Saúde e Agentes de Combatte Endemias', 'PL 185/2024 que regulamenta a aposentadoria especial do CONACS - Confederação Nacional dos Agentes Comunitários de Saúde e Agentes de Combatte Endemias', NULL, '{}'::text[], 3, 'Paulo Jean da Silva Moura (SINDRA CSE V), Valdiclécio leite da Slva (SINDFORT), Cristiane Eleuterio Freire (Sindicato Regional dos ACE"S da Serra Ibiapaba)', 'Pauta: PL 185/2024 que regulamenta a aposentadoria especial do CONACS - Confederação Nacional dos Agentes Comunitários de Saúde e Agentes de Combatte Endemias', 'saude', 'camara_3_2023_2027', 'osc-conacs-ce', '2302404'),
  ('sheet_2025_r138', 'brasilia', '2025-12-10'::date, false, 'reuniao', 'Atendimento no Gabinete — Recanto Psicodagógico', NULL, 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Silvia Lorena Girão (Recanto Psicodagógico)', 'Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2025_r139', 'brasilia', '2025-12-10'::date, false, 'reuniao', 'Emenda Parlamentar - Destinação de Emenda Casa do Menor São Miguel', 'Emenda Parlamentar - Destinação de Emenda Casa do Menor São Miguel', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Cabele de Assis Fernandes (Casa do Menor São Miguel Arcanjo)', 'Pauta: Emenda Parlamentar - Destinação de Emenda Casa do Menor São Miguel
Encaminhamento: Marinete atendeu', 'mulheres_juventude', 'camara_3_2023_2027', 'osc-casa-menor-fortaleza', NULL),
  ('sheet_2025_r140', 'brasilia', '2025-12-11'::date, false, 'reuniao', 'sem pauta', 'sem pauta', NULL, '{}'::text[], 1, 'Mirlania Lima Bezera (AVuAR Social)', 'Pauta: sem pauta', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r004', 'brasilia', '2026-01-19'::date, false, 'reuniao', 'Falar com Marinete', 'Falar com Marinete', 'Marinete', '{"Marinete"}'::text[], 1, 'Maria Gedes', 'Pauta: Falar com Marinete
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r005', 'brasilia', '2026-01-19'::date, false, 'reuniao', 'Secretaria de Estado de Fortaleza', 'Secretaria de Estado de Fortaleza', 'Marinete', '{"Marinete"}'::text[], 1, 'Amanda (Secretaria de Estado de Fortaleza)', 'Pauta: Secretaria de Estado de Fortaleza
Encaminhamento: Marinete', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r006', 'brasilia', '2026-01-19'::date, false, 'reuniao', 'quer saber sobre aumento dos aposentados do TCU - quando a Câmara vai votar', 'quer saber sobre aumento dos aposentados do TCU - quando a Câmara vai votar', NULL, '{}'::text[], 1, 'Lúcia Helena', 'Pauta: quer saber sobre aumento dos aposentados do TCU - quando a Câmara vai votar', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r007', 'brasilia', '2026-02-02'::date, false, 'reuniao', 'Entrega de cartaz', 'Entrega de cartaz', NULL, '{}'::text[], 1, 'Leticia Dios (Prefeitura de São Paulo)', 'Pauta: Entrega de cartaz', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r008', 'brasilia', '2026-02-02'::date, false, 'reuniao', 'Relatório da Comissão de IA', 'Relatório da Comissão de IA', 'Encaminhado para reunião com Karla Karam', '{"Karla Karam"}'::text[], 1, 'Thiago Marcílio (CIAAM - USP)', 'Pauta: Relatório da Comissão de IA
Encaminhamento: Encaminhado para reunião com Karla Karam', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r009', 'brasilia', '2026-02-02'::date, false, 'reuniao', 'Atendimento no Gabinete — Prefeito de Pacoti', NULL, NULL, '{}'::text[], 4, 'Marcos Gonzaga (Prefeito de Pacoti), Ramon Rodrigo Ribeiro da Silva (Prefeito de Pacoti), Maraline da Silva Rocha (Prefeito de Pacoti), Leticia Dios (Prefeitura de São Paulo)', NULL, 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2309805', '2309805'),
  ('sheet_2026_r013', 'brasilia', '2026-02-03'::date, false, 'audiencia', 'Madonina del Grappo - construída padres italianos em Cauaia - profissionalização e fortalecimento comunitário. Padre Renato fundador da casa menor. Solicita Audiência com o Mandato - Catanho', 'Madonina del Grappo - construída padres italianos em Cauaia - profissionalização e fortalecimento comunitário. Padre Renato fundador da casa menor. Solicita Audiência com o Mandato - Catanho', 'Marinete', '{"Marinete"}'::text[], 3, 'Renata Silva (Casa do Menor São Miguel Arcanjo), Lucia Inês Cardoso (Casa do Menor São Miguel Arcanjo), Calebe de Assisis Fernandes (Casa do Menor São Miguel Arcanjo)', 'Pauta: Madonina del Grappo - construída padres italianos em Cauaia - profissionalização e fortalecimento comunitário. Padre Renato fundador da casa menor. Solicita Audiência com o Mandato - Catanho
Encaminhamento: Marinete', 'mulheres_juventude', 'camara_3_2023_2027', 'osc-casa-menor-fortaleza', '2304400'),
  ('sheet_2026_r016', 'brasilia', '2026-02-10'::date, false, 'reuniao', 'PL 278/2025 - Redata - Isenção de tributo bigtechs', 'PL 278/2025 - Redata - Isenção de tributo bigtechs', 'Karla falou', '{"Karla Karam"}'::text[], 1, 'Felipe Rocha (LAPIN)', 'Pauta: PL 278/2025 - Redata - Isenção de tributo bigtechs
Encaminhamento: Karla falou', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r017', 'brasilia', '2026-02-10'::date, false, 'reuniao', 'Projeto Casa Viver - Recursos Banabuiu', 'Projeto Casa Viver - Recursos Banabuiu', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Marcílio Coelho (Prefeitura de Banabuiu)', 'Pauta: Projeto Casa Viver - Recursos Banabuiu
Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2301851', '2301851'),
  ('sheet_2026_r018', 'brasilia', '2026-02-11'::date, false, 'reuniao', 'Orçamento', 'Orçamento', 'Marinete atendeu - Tirou dúvidas', '{"Marinete"}'::text[], 1, 'Gustavo Lima (Santa Casa de Sobral)', 'Pauta: Orçamento
Encaminhamento: Marinete atendeu - Tirou dúvidas', 'saude', 'camara_3_2023_2027', 'inst-santa-casa-sobral', '2312908'),
  ('sheet_2026_r019', 'brasilia', '2026-02-19'::date, false, 'reuniao', 'Convite Exército evento das Mulheres', 'Convite Exército evento das Mulheres', 'Pedro atendeu', '{"Pedro"}'::text[], 2, 'Vanessa (Exército), Agostini (Exército)', 'Pauta: Convite Exército evento das Mulheres
Encaminhamento: Pedro atendeu', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r021', 'brasilia', '2026-02-23'::date, false, 'reuniao', 'Reiteração de Convite de café da manhã com a bancada feminina', 'Reiteração de Convite de café da manhã com a bancada feminina', NULL, '{}'::text[], 1, 'Layene Leno (Ministério das Mulheres)', 'Pauta: Reiteração de Convite de café da manhã com a bancada feminina', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r022', 'brasilia', '2026-02-24'::date, false, 'reuniao', 'Atendimento no Gabinete — UNILAB', NULL, NULL, '{}'::text[], 1, 'Lucas Luz (UNILAB)', NULL, 'educacao', 'camara_3_2023_2027', 'inst-unilab-redencao', '2311603'),
  ('sheet_2026_r023', 'brasilia', '2026-02-24'::date, false, 'reuniao', 'Evento Cidades subfinanciadas - 1013 - Frente Nacional de Prefeitos', 'Evento Cidades subfinanciadas - 1013 - Frente Nacional de Prefeitos', 'Convite para participar do Seminário', '{}'::text[], 2, 'Beatriz Souza (FNP), Amanda dos Anjos (FNP)', 'Pauta: Evento Cidades subfinanciadas - 1013 - Frente Nacional de Prefeitos
Encaminhamento: Convite para participar do Seminário', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r025', 'brasilia', '2026-02-26'::date, false, 'reuniao', 'Atendimento no Gabinete — Agricultura Familiar Polo Indígena', NULL, NULL, '{}'::text[], 1, 'Arly Karão (Agricultura Familiar Polo Indígena)', NULL, 'cultura', 'camara_3_2023_2027', NULL, '2301406'),
  ('sheet_2026_r026', 'brasilia', '2026-02-26'::date, false, 'reuniao', 'Atendimento no Gabinete — SinDeus', NULL, NULL, '{}'::text[], 2, 'Mima (SinDeus), Auilene (Apeoc Baturité)', NULL, 'infraestrutura', 'camara_3_2023_2027', 'osc-apeoc', '2304285'),
  ('sheet_2026_r028', 'brasilia', '2026-02-26'::date, false, 'reuniao', 'Agradecimentos', 'Agradecimentos', 'Resolvidos', '{}'::text[], 1, 'Francisco Chagas Ferreira de Sousa (Meninas Campeãs)', 'Pauta: Agradecimentos
Encaminhamento: Resolvidos', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r029', 'brasilia', '2026-02-26'::date, false, 'reuniao', 'Atendimento no Gabinete — Agricultura Familiar Povo indígena', NULL, NULL, '{}'::text[], 1, 'Arly Karai (Agricultura Familiar Povo indígena)', NULL, 'cultura', 'camara_3_2023_2027', NULL, '2301406'),
  ('sheet_2026_r030', 'brasilia', '2026-02-26'::date, false, 'reuniao', 'PL 447/2016 - Piso Salarial Telemarketing - FETRACE', 'PL 447/2016 - Piso Salarial Telemarketing - FETRACE', NULL, '{}'::text[], 5, 'Marcos Pereira (Fetrace), Anderson Borja (Fetrace), Louise Mora (Sintratel), Jean Carlos (Sintratel / Fetrace), Vianey Martins (Sintratel)', 'Pauta: PL 447/2016 - Piso Salarial Telemarketing - FETRACE', 'saude', 'camara_3_2023_2027', 'osc-fetrace-sintratel', '2304400'),
  ('sheet_2026_r035', 'brasilia', '2026-03-02'::date, false, 'reuniao', 'Projeto Missão Mulher Saudavel - Projeto visa garantir o acesso via Governo para dar acesso ao DIU à todas as mulheres', 'Projeto Missão Mulher Saudavel - Projeto visa garantir o acesso via Governo para dar acesso ao DIU à todas as mulheres', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Naomi Ferreira (UFC)', 'Pauta: Projeto Missão Mulher Saudavel - Projeto visa garantir o acesso via Governo para dar acesso ao DIU à todas as mulheres
Encaminhamento: Marinete atendeu', 'saude', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2026_r036', 'brasilia', '2026-03-03'::date, false, 'reuniao', 'Apresentação do Instituto de Estudos Urbanos Arquiteto Cameplo Costa - Pedido de Emenda', 'Apresentação do Instituto de Estudos Urbanos Arquiteto Cameplo Costa - Pedido de Emenda', 'Marinete atendeu', '{"Marinete"}'::text[], 1, 'Antonio Carlos Campelo Costa Junior (IAB-CE / Instituto de Estudos Urbanos)', 'Pauta: Apresentação do Instituto de Estudos Urbanos Arquiteto Cameplo Costa - Pedido de Emenda
Encaminhamento: Marinete atendeu', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r037', 'brasilia', '2026-03-03'::date, false, 'reuniao', 'Destaque 02 - Emenda 7 à PEC 18/25 de Segurança Pública para inclusão dos agentes de trânsito', 'Destaque 02 - Emenda 7 à PEC 18/25 de Segurança Pública para inclusão dos agentes de trânsito', 'Afonso atendeu - PEC da Segurança Pública - E-mail para Líder do PT ação na CCJ', '{"Afonso"}'::text[], 2, 'Mirislandiu Salmito, Erciston', 'Pauta: Destaque 02 - Emenda 7 à PEC 18/25 de Segurança Pública para inclusão dos agentes de trânsito
Encaminhamento: Afonso atendeu - PEC da Segurança Pública - E-mail para Líder do PT ação na CCJ', 'infraestrutura', 'camara_3_2023_2027', NULL, '2303709'),
  ('sheet_2026_r039', 'brasilia', '2026-03-04'::date, false, 'reuniao', 'Atendimento no Gabinete — UnB', NULL, NULL, '{}'::text[], 1, 'Analu Fernades (UnB)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r040', 'brasilia', '2026-03-04'::date, false, 'reuniao', 'Atendimento no Gabinete — Santa Casa de Sobral', NULL, 'Emenda para Santa Casa de Sobral', '{}'::text[], 1, 'Gustavo Lima (Santa Casa de Sobral)', 'Encaminhamento: Emenda para Santa Casa de Sobral', 'saude', 'camara_3_2023_2027', 'inst-santa-casa-sobral', '2312908'),
  ('sheet_2026_r041', 'brasilia', '2026-03-04'::date, false, 'reuniao', 'Pesquisadora / Senador - Resolução 1235 ONU Brasil - Plano de Segurança', 'Pesquisadora / Senador - Resolução 1235 ONU Brasil - Plano de Segurança', 'Rede de Segurança e Defesa na América Latina - Agenda ONU - Mulheres, paz e segurança - Missões de Paz / Forças Armadas', '{}'::text[], 1, 'Thalys Freite (Resdal)', 'Pauta: Pesquisadora / Senador - Resolução 1235 ONU Brasil - Plano de Segurança
Encaminhamento: Rede de Segurança e Defesa na América Latina - Agenda ONU - Mulheres, paz e segurança - Missões de Paz / Forças Armadas', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r042', 'brasilia', '2026-03-04'::date, false, 'reuniao', 'Entrevista Deputada', 'Entrevista Deputada', 'Transferido para Benedito', '{"Benedito"}'::text[], 1, 'Garcez (Sobral)', 'Pauta: Entrevista Deputada
Encaminhamento: Transferido para Benedito', 'infraestrutura', 'camara_3_2023_2027', NULL, '2312908'),
  ('sheet_2026_r043', 'brasilia', '2026-03-05'::date, false, 'reuniao', 'Apresentação projeto apoio e acolhimento para viciado em Drogas - Pedido de Emenda 2027', 'Apresentação projeto apoio e acolhimento para viciado em Drogas - Pedido de Emenda 2027', 'Marinete atendeu - Instituições diferentes', '{"Marinete"}'::text[], 2, 'Gilberto Nogueira (CT Zion), Fernando Xajo (CT Passo a Passo)', 'Pauta: Apresentação projeto apoio e acolhimento para viciado em Drogas - Pedido de Emenda 2027
Encaminhamento: Marinete atendeu - Instituições diferentes', 'saude', 'camara_3_2023_2027', NULL, '2301000'),
  ('sheet_2026_r045', 'brasilia', '2026-03-10'::date, false, 'reuniao', 'ENTREGA CONVITE ACADEMIA VITORINO', 'ENTREGA CONVITE ACADEMIA VITORINO', NULL, '{}'::text[], 1, 'MARINEUSA (ACADEMIA VITORINO)', 'Pauta: ENTREGA CONVITE ACADEMIA VITORINO', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r046', 'brasilia', '2026-03-11'::date, false, 'reuniao', 'Agradecimento do Apoio da deputada, a categoria e entrega de brinde', 'Agradecimento do Apoio da deputada, a categoria e entrega de brinde', 'Marinete', '{"Marinete"}'::text[], 2, 'Tatiana Vasques (PRF/CE), Gilberto Conrado (PRF/CE)', 'Pauta: Agradecimento do Apoio da deputada, a categoria e entrega de brinde
Encaminhamento: Marinete', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r048', 'brasilia', '2026-03-12'::date, false, 'reuniao', 'CMCUM', 'CMCUM', 'KARLA KARAM', '{"Karla Karam"}'::text[], 1, 'Lorena Batista (CMCUM)', 'Pauta: CMCUM
Encaminhamento: KARLA KARAM', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r049', 'brasilia', '2026-03-17'::date, false, 'reuniao', 'Convite para evento', 'Convite para evento', 'Marinete', '{"Marinete"}'::text[], 1, 'Elinete Torres (Creci/CE)', 'Pauta: Convite para evento
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r050', 'brasilia', '2026-03-24'::date, false, 'reuniao', 'Trabalho Social com crianças em Fortaleza', 'Trabalho Social com crianças em Fortaleza', 'Afonso', '{"Afonso"}'::text[], 1, 'Calebe de Assisis Fernandes (Casa do Menor São Miguel Arcanjo)', 'Pauta: Trabalho Social com crianças em Fortaleza
Encaminhamento: Afonso', 'mulheres_juventude', 'camara_3_2023_2027', 'osc-casa-menor-fortaleza', '2304400'),
  ('sheet_2026_r051', 'brasilia', '2026-03-24'::date, false, 'reuniao', 'Greve pelo acordo já assinado com a Fasubra e encaminhar material para ministra e Secretários - Mgi', 'Greve pelo acordo já assinado com a Fasubra e encaminhar material para ministra e Secretários - Mgi', NULL, '{}'::text[], 1, 'Mara Beatriz (FASUBRA)', 'Pauta: Greve pelo acordo já assinado com a Fasubra e encaminhar material para ministra e Secretários - Mgi', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r052', 'brasilia', '2026-03-24'::date, false, 'reuniao', 'Emendas Parlamentares -Santa Casa de Misericordia Custeio ou Investimentos', 'Emendas Parlamentares -Santa Casa de Misericordia Custeio ou Investimentos', 'Marinete', '{"Marinete"}'::text[], 1, 'Gilson Aragão (Santa Casa de Fortaleza)', 'Pauta: Emendas Parlamentares -Santa Casa de Misericordia Custeio ou Investimentos
Encaminhamento: Marinete', 'saude', 'camara_3_2023_2027', 'inst-santa-casa-fortaleza', '2304400'),
  ('sheet_2026_r053', 'brasilia', '2026-03-26'::date, false, 'reuniao', 'Plano de Cultura', 'Plano de Cultura', NULL, '{}'::text[], 2, 'Carla Egydio (Fundação Itaú), Carlos Moraes (Fundação Itaú)', 'Pauta: Plano de Cultura', 'cultura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r055', 'brasilia', '2026-03-27'::date, false, 'reuniao', 'ONG atende crianças e mulheres - atuam em Fortaleza e Tavá - Reunião com Nágelas', 'ONG atende crianças e mulheres - atuam em Fortaleza e Tavá - Reunião com Nágelas', NULL, '{"Nágela"}'::text[], 1, 'Eraldo Noronha (Voar - (osc))', 'Pauta: ONG atende crianças e mulheres - atuam em Fortaleza e Tavá - Reunião com Nágelas', 'mulheres_juventude', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r056', 'brasilia', '2026-03-31'::date, false, 'reuniao', 'Questionário Acadêmico - Pesquisa', 'Questionário Acadêmico - Pesquisa', NULL, '{}'::text[], 1, 'André Carvalho (Universidade de Lisboa)', 'Pauta: Questionário Acadêmico - Pesquisa', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r057', 'brasilia', '2026-04-01'::date, false, 'reuniao', 'Solicitação de informação sobre PL 2338/23 - IA', 'Solicitação de informação sobre PL 2338/23 - IA', NULL, '{}'::text[], 1, 'Thiago Marcílio (Centro IA UJP)', 'Pauta: Solicitação de informação sobre PL 2338/23 - IA', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r058', 'brasilia', '2026-04-08'::date, false, 'audiencia', 'Audiência Pública sobre violência de Gênero e IA - PL 2338/23 - Comissão Especial', 'Audiência Pública sobre violência de Gênero e IA - PL 2338/23 - Comissão Especial', NULL, '{}'::text[], 1, 'Ligia Morais (Instituto Alana)', 'Pauta: Audiência Pública sobre violência de Gênero e IA - PL 2338/23 - Comissão Especial', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r059', 'brasilia', '2026-04-08'::date, false, 'reuniao', 'sem pauta', 'sem pauta', NULL, '{}'::text[], 1, 'Domingos Pascoal Mello', 'Pauta: sem pauta', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304905'),
  ('sheet_2026_r060', 'brasilia', '2026-04-08'::date, false, 'reuniao', 'Saúde ddo Municipio de Aracoiab - solicitação a/CE', 'Saúde ddo Municipio de Aracoiab - solicitação a/CE', NULL, '{}'::text[], 1, 'Adriano Bento (Prefeitura)', 'Pauta: Saúde ddo Municipio de Aracoiab - solicitação a/CE', 'saude', 'camara_3_2023_2027', 'prefeitura-2301208', '2301208'),
  ('sheet_2026_r061', 'brasilia', '2026-04-14'::date, false, 'reuniao', 'Apresentar material e empresa de Fardamentos e material de Campanha', 'Apresentar material e empresa de Fardamentos e material de Campanha', NULL, '{}'::text[], 1, 'Klap Fardamentos', 'Pauta: Apresentar material e empresa de Fardamentos e material de Campanha', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r062', 'brasilia', '2026-04-14'::date, false, 'reuniao', 'Emenda da bancada Unilab', 'Emenda da bancada Unilab', 'Marinete', '{"Marinete"}'::text[], 1, 'Lucas Luz (UNILAB)', 'Pauta: Emenda da bancada Unilab
Encaminhamento: Marinete', 'educacao', 'camara_3_2023_2027', 'inst-unilab-redencao', '2311603'),
  ('sheet_2026_r063', 'brasilia', '2026-04-15'::date, false, 'reuniao', 'Emendas - Santa casa de Sobral - emenda de 100mi para 2027 é a demanda e apoio da bancada do Ceará- aguardando ofício', 'Emendas - Santa casa de Sobral - emenda de 100mi para 2027 é a demanda e apoio da bancada do Ceará- aguardando ofício', NULL, '{}'::text[], 1, 'Frei Bartolomeu (Santa Casa de Misericórdia de Sobral)', 'Pauta: Emendas - Santa casa de Sobral - emenda de 100mi para 2027 é a demanda e apoio da bancada do Ceará- aguardando ofício', 'saude', 'camara_3_2023_2027', 'inst-santa-casa-sobral', '2312908'),
  ('sheet_2026_r064', 'brasilia', '2026-04-28'::date, false, 'reuniao', 'Atendimento no Gabinete — Marcos Almeida', NULL, NULL, '{}'::text[], 1, 'Marcos Almeida', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r065', 'brasilia', '2026-04-28'::date, false, 'reuniao', 'Vivo', 'Vivo', NULL, '{}'::text[], 1, 'Regise Jordão (VIVO)', 'Pauta: Vivo', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r066', 'brasilia', '2026-04-29'::date, false, 'reuniao', 'visita ao Gabinete', 'visita ao Gabinete', 'Marinete', '{"Marinete"}'::text[], 1, 'Evaristo Magalhães Maia (MDB)', 'Pauta: visita ao Gabinete
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2306009', '2306009'),
  ('sheet_2026_r067', 'brasilia', '2026-04-29'::date, false, 'reuniao', 'Solicitação agenda - DPESP', 'Solicitação agenda - DPESP', 'Karla Karam', '{"Karla Karam"}'::text[], 1, 'Dalila Costa (E-RelGoo consultoria)', 'Pauta: Solicitação agenda - DPESP
Encaminhamento: Karla Karam', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r069', 'brasilia', '2026-05-05'::date, false, 'reuniao', 'Precatórios do FUNDEF (60% dos professores) - André Figueiredo- 30 de maio evento APEOC/FETANCE', 'Precatórios do FUNDEF (60% dos professores) - André Figueiredo- 30 de maio evento APEOC/FETANCE', 'AFONSO', '{"Afonso"}'::text[], 2, 'Anízio Neto (APEOC), Sérgio Afonso (APEOC)', 'Pauta: Precatórios do FUNDEF (60% dos professores) - André Figueiredo- 30 de maio evento APEOC/FETANCE
Encaminhamento: AFONSO', 'educacao', 'camara_3_2023_2027', 'osc-apeoc', '2304400'),
  ('sheet_2026_r071', 'brasilia', '2026-05-05'::date, false, 'reuniao', 'PL 185 e dona Luiza ir em Viçosa/CE', 'PL 185 e dona Luiza ir em Viçosa/CE', 'Afonso', '{"Afonso"}'::text[], 1, 'Cristiane Eleutério Freire (ACE)', 'Pauta: PL 185 e dona Luiza ir em Viçosa/CE
Encaminhamento: Afonso', 'saude', 'camara_3_2023_2027', 'osc-conacs-ce', '2313401'),
  ('sheet_2026_r072', 'brasilia', '2026-05-07'::date, false, 'reuniao', 'PL 4146/2020 - Regulamenta a profissão de Trabalhador essencial de limpeza urbana - Gari -aposentadoria especial ser comtemplados - tramitando no senado. Pedir estudo para iinformar sobre texto, ganhos para categoria', 'PL 4146/2020 - Regulamenta a profissão de Trabalhador essencial de limpeza urbana - Gari -aposentadoria especial ser comtemplados - tramitando no senado. Pedir estudo para iinformar sobre texto, ganhos para categoria', 'Marinete/Afonso', '{"Marinete", "Afonso"}'::text[], 1, 'Pedro Silvino', 'Pauta: PL 4146/2020 - Regulamenta a profissão de Trabalhador essencial de limpeza urbana - Gari -aposentadoria especial ser comtemplados - tramitando no senado. Pedir estudo para iinformar sobre texto, ganhos para categoria
Encaminhamento: Marinete/Afonso', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r073', 'brasilia', '2026-05-12'::date, false, 'reuniao', 'Atendimento no Gabinete — Instituto Escolhas', NULL, 'Dar entrada no PL Memorial das Vítimas da Seca', '{}'::text[], 1, 'Sérgio Leitão (Instituto Escolhas)', 'Encaminhamento: Dar entrada no PL Memorial das Vítimas da Seca', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r074', 'brasilia', '2026-05-13'::date, false, 'reuniao', 'Emenda de Bancada / PEC', 'Emenda de Bancada / PEC', NULL, '{}'::text[], 2, 'Samara Dantas (CBM Ceará), Davi Teixeira (CBM Ceará)', 'Pauta: Emenda de Bancada / PEC', 'infraestrutura', 'camara_3_2023_2027', 'inst-cbmce', '2304400'),
  ('sheet_2026_r076', 'brasilia', '2026-05-13'::date, false, 'reuniao', 'Atendimento no Gabinete — Analista', NULL, 'Carta aberta pela dignidade menstrual (assinar) "sempre livre"', '{}'::text[], 1, 'Karolina Carvalho (Analista)', 'Encaminhamento: Carta aberta pela dignidade menstrual (assinar) "sempre livre"', 'saude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r077', 'brasilia', '2026-05-20'::date, false, 'reuniao', 'Atendimento no Gabinete — SAMU-MG', NULL, NULL, '{}'::text[], 1, 'Fabiano Gomes (SAMU-MG)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r078', 'brasilia', '2026-05-20'::date, false, 'reuniao', 'Pesquisa sobre Hábitos e Valores do Brasil', 'Pesquisa sobre Hábitos e Valores do Brasil', NULL, '{}'::text[], 1, 'Jurema Perroti (Datafolha)', 'Pauta: Pesquisa sobre Hábitos e Valores do Brasil', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r079', 'brasilia', '2026-05-20'::date, false, 'reuniao', 'PL 2338/2023', 'PL 2338/2023', 'Egnaldo votação PL esse semestre', '{}'::text[], 1, 'Thiago Marcílio (Centro de IA da USP)', 'Pauta: PL 2338/2023
Encaminhamento: Egnaldo votação PL esse semestre', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r080', 'brasilia', '2026-05-26'::date, false, 'audiencia', 'Audiência Pública CMCVM', 'Audiência Pública CMCVM', 'Karla atendeu, sobre AP de 07/05', '{"Karla Karam"}'::text[], 1, 'Dalila Costa (E-RelGov Consultoria)', 'Pauta: Audiência Pública CMCVM
Encaminhamento: Karla atendeu, sobre AP de 07/05', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r081', 'brasilia', '2026-05-26'::date, false, 'reuniao', 'Convite do Ministro Fachin para café da manhã', 'Convite do Ministro Fachin para café da manhã', NULL, '{}'::text[], 1, 'Paulino Motter (ASPAR / STF)', 'Pauta: Convite do Ministro Fachin para café da manhã', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r082', 'brasilia', '2026-05-27'::date, false, 'reuniao', 'Projeto de análise de dados político - Polijetro', 'Projeto de análise de dados político - Polijetro', 'Segundo contato', '{}'::text[], 3, 'Lincoln Silva, Tiago Falqueiro (DSC Lab), Carine Silva (Polijetro)', 'Pauta: Projeto de análise de dados político - Polijetro
Encaminhamento: Segundo contato', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r085', 'brasilia', '2026-05-27'::date, false, 'reuniao', 'EJA - Fórum de Educação de Jovens e Adultos', 'EJA - Fórum de Educação de Jovens e Adultos', 'Visibilidade / Cobrar Governo do Estado / Formação de professores', '{}'::text[], 2, 'Francisco Antonio (Prof Tony) (SME), Ana Claudia (SEDUC Ceará - Fórum EJA Ceará)', 'Pauta: EJA - Fórum de Educação de Jovens e Adultos
Encaminhamento: Visibilidade / Cobrar Governo do Estado / Formação de professores', 'educacao', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r087', 'brasilia', '2026-05-27'::date, false, 'reuniao', 'Cobara MGI - Cota concurso PF PCDs - Engarrafar MGI - CONPEDF Recurso para aracoiaba e beberibe', 'Cobara MGI - Cota concurso PF PCDs - Engarrafar MGI - CONPEDF Recurso para aracoiaba e beberibe', NULL, '{}'::text[], 1, 'Adriano Bento (Advogado)', 'Pauta: Cobara MGI - Cota concurso PF PCDs - Engarrafar MGI - CONPEDF Recurso para aracoiaba e beberibe', 'direitos_humanos', 'camara_3_2023_2027', 'prefeitura-2301208', '2301208'),
  ('sheet_2026_r088', 'brasilia', '2026-05-28'::date, false, 'reuniao', 'Coalizão de Direitos na Rede - PL 2338/2023 - Próximos passos', 'Coalizão de Direitos na Rede - PL 2338/2023 - Próximos passos', 'Carta para Bancada Feminina', '{}'::text[], 1, 'André Lucas Fernandes (Iprec - Instituto de Pesquisa em Direito e Tecnologia)', 'Pauta: Coalizão de Direitos na Rede - PL 2338/2023 - Próximos passos
Encaminhamento: Carta para Bancada Feminina', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r089', 'brasilia', '2026-06-03'::date, false, 'reuniao', 'Assinatura em documento endereçado ao Ministro da Saúde para agenda referente a ampliação do chamamento de Cadastro de Reserva', 'Assinatura em documento endereçado ao Ministro da Saúde para agenda referente a ampliação do chamamento de Cadastro de Reserva', NULL, '{}'::text[], 1, 'Danyelle Passos M Mota (Comissão de aprovados CPNU 1)', 'Pauta: Assinatura em documento endereçado ao Ministro da Saúde para agenda referente a ampliação do chamamento de Cadastro de Reserva', 'saude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r090', 'brasilia', '2026-06-09'::date, false, 'reuniao', 'Atendimento no Gabinete — LAPIN', NULL, NULL, '{}'::text[], 1, 'Pedro Diogo (LAPIN)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r091', 'brasilia', '2026-06-09'::date, false, 'reuniao', 'PL 4413/2021', 'PL 4413/2021', 'Conversar com CCJ do Senado / Apresentar Projeto de Indicação - Ver processo TRF 1 / Apresentar PL que não seja incostitucional', '{}'::text[], 2, 'Alessandro Cardoso (Renova Enfermagem), Wladia Medeiros (COREN Ceará)', 'Pauta: PL 4413/2021
Encaminhamento: Conversar com CCJ do Senado / Apresentar Projeto de Indicação - Ver processo TRF 1 / Apresentar PL que não seja incostitucional', 'saude', 'camara_3_2023_2027', 'inst-coren-ce', '2304400'),
  ('sheet_2026_r093', 'brasilia', '2026-06-10'::date, false, 'reuniao', 'Apoio a PEC - Área Cultura', 'Apoio a PEC - Área Cultura', 'ATENÇÃO - Precisa passar meu celular para eles - Afonso', '{"Afonso"}'::text[], 2, 'Raimundo da Costa (AFACE), Giza Diógenes (AFACE)', 'Pauta: Apoio a PEC - Área Cultura
Encaminhamento: ATENÇÃO - Precisa passar meu celular para eles - Afonso', 'saude', 'camara_3_2023_2027', 'osc-aface-cultura', '2304400'),
  ('sheet_2026_r095', 'brasilia', '2026-06-10'::date, false, 'reuniao', 'Atendimento com Afonso - Pauta política', 'Atendimento com Afonso - Pauta política', NULL, '{"Afonso"}'::text[], 3, 'Anízio Melo (APEOC - FNNE), Caio Melo (APEOC), Cauan Dantas (Parajados)', 'Pauta: Atendimento com Afonso - Pauta política', 'educacao', 'camara_3_2023_2027', 'osc-apeoc', '2304400'),
  ('sheet_2026_r098', 'brasilia', '2026-06-11'::date, false, 'reuniao', 'Ajudar na marcação da data da Sessão Solene', 'Ajudar na marcação da data da Sessão Solene', 'Já foi protocolada e com assinatura dos líderes - conferência américa latina - evento', '{}'::text[], 1, 'Ahmed Shehad (Instituto Brasil-Palestina)', 'Pauta: Ajudar na marcação da data da Sessão Solene
Encaminhamento: Já foi protocolada e com assinatura dos líderes - conferência américa latina - evento', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r099', 'brasilia', '2026-06-16'::date, false, 'reuniao', 'Orfandade da Covid-19 - Gestão de PL''s / Relatorias / Contatos = Secretaria da Mulher', 'Orfandade da Covid-19 - Gestão de PL''s / Relatorias / Contatos = Secretaria da Mulher', 'Agendas: MDH, Secretaria de Proteção Social', '{}'::text[], 1, 'Angela Pinheiro (UFC - AOCA (Articulação de apoio a criança e adolescente orfã da covid-19))', 'Pauta: Orfandade da Covid-19 - Gestão de PL''s / Relatorias / Contatos = Secretaria da Mulher
Encaminhamento: Agendas: MDH, Secretaria de Proteção Social', 'educacao', 'camara_3_2023_2027', 'inst-ufc-reitoria', '2304400'),
  ('sheet_2026_r100', 'brasilia', '2026-06-17'::date, false, 'reuniao', 'Atendimento no Gabinete — Fortaleza', NULL, 'CFM - Ofício sobre o caso concreto', '{}'::text[], 2, 'Diniz Gurgel de Magalhães, Maria Evanira Gurgel', 'Encaminhamento: CFM - Ofício sobre o caso concreto', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r102', 'brasilia', '2026-06-18'::date, false, 'reuniao', 'Atendimento no Gabinete — Sindsifce', NULL, 'Elaborar Emendas (Sufrágio - Remoção) // Conseguir Minutas', '{}'::text[], 3, 'Cezar Amario (Sindsifce), Lidia Farias (Sindsifce), Barbara Marques (Sindsifce)', 'Encaminhamento: Elaborar Emendas (Sufrágio - Remoção) // Conseguir Minutas', 'educacao', 'camara_3_2023_2027', 'inst-ifce-reitoria', '2304400'),
  ('sheet_2026_r105', 'brasilia', '2026-06-18'::date, false, 'reuniao', 'Projeção sindical no TST', 'Projeção sindical no TST', NULL, '{}'::text[], 1, 'José Ademir da Costa (Sigabam Fortaleza)', 'Pauta: Projeção sindical no TST', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r106', 'brasilia', '2026-06-19'::date, false, 'reuniao', 'Solicitando recurso (dinheiro) para retorno à Fortaleza', 'Solicitando recurso (dinheiro) para retorno à Fortaleza', 'Atendimento gentil e transparente', '{}'::text[], 1, 'Adelino Paté', 'Pauta: Solicitando recurso (dinheiro) para retorno à Fortaleza
Encaminhamento: Atendimento gentil e transparente', 'infraestrutura', 'camara_3_2023_2027', NULL, '2308609'),
  ('sheet_2026_r107', 'brasilia', '2026-06-20'::date, false, 'reuniao', 'Visita IFCE', 'Visita IFCE', NULL, '{}'::text[], 2, 'Daniel Castro (IFCE), Wally Menezes (IFCE)', 'Pauta: Visita IFCE', 'educacao', 'camara_3_2023_2027', 'inst-ifce-reitoria', NULL),
  ('sheet_2026_r109', 'brasilia', '2026-06-25'::date, false, 'reuniao', 'Atendimento no Gabinete — IBGE', NULL, NULL, '{}'::text[], 1, 'José da Silva (IBGE)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r110', 'brasilia', '2026-06-30'::date, false, 'reuniao', 'REDE', 'REDE', 'Reunião com Presidente da Rede no dia seguinte', '{}'::text[], 1, 'Wesley Diógenes (REDE)', 'Pauta: REDE
Encaminhamento: Reunião com Presidente da Rede no dia seguinte', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r111', 'brasilia', '2026-06-30'::date, false, 'reuniao', 'Ipueiras - Reunião de gabinete com a Deputada', 'Ipueiras - Reunião de gabinete com a Deputada', NULL, '{"Senadora Luizianne"}'::text[], 11, 'Ailton Sampaio, Zé Carlos (Vereador), Amanda Elias (Prefeitura), Rosane Martins Mourão (Câmara Municipal), Judite Martins (Câmara Municipal), Júnior do Titico (Prefeitura), Gabriel do Titico (Câmara Municipal), Renato (Câmara Municipal), Luquinha (Vice Prefeito), José Sérgio (Câmara Municipal), Ernaldo (Câmara Municipal)', 'Pauta: Ipueiras - Reunião de gabinete com a Deputada', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2305902', '2305902'),
  ('sheet_2026_r122', 'brasilia', '2026-07-01'::date, false, 'reuniao', 'Gaza - Doação de insulina e insumos para o tratamento de diabetes mellitus tipo 1 pelo Brasil', 'Gaza - Doação de insulina e insumos para o tratamento de diabetes mellitus tipo 1 pelo Brasil', 'Reunião com o MS / MRE e DPU/DNDH', '{}'::text[], 1, 'Anna Patrícia de Pinho Silva', 'Pauta: Gaza - Doação de insulina e insumos para o tratamento de diabetes mellitus tipo 1 pelo Brasil
Encaminhamento: Reunião com o MS / MRE e DPU/DNDH', 'saude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r123', 'brasilia', '2026-07-01'::date, false, 'reuniao', 'Atendimento no Gabinete — CGI.br', NULL, 'PL da Misoginia - Rogério relatar com PL da Mara - Enviar para Tabata', '{}'::text[], 2, 'Juliano Cappi (CGI.br), Felipe (Foco)', 'Encaminhamento: PL da Misoginia - Rogério relatar com PL da Mara - Enviar para Tabata', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r125', 'brasilia', '2026-07-02'::date, false, 'reuniao', 'Falar com alguém da campanha', 'Falar com alguém da campanha', NULL, '{}'::text[], 1, 'Bruno (EssentJus)', 'Pauta: Falar com alguém da campanha', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r126', 'brasilia', '2026-07-02'::date, false, 'reuniao', 'Solicitação de pesquisa com a Dep', 'Solicitação de pesquisa com a Dep', NULL, '{}'::text[], 1, 'Jurema Perroti (Datafolha)', 'Pauta: Solicitação de pesquisa com a Dep', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r127', 'brasilia', '2026-07-06'::date, false, 'reuniao', 'Solicitação de recursos', 'Solicitação de recursos', 'Agenda no Estado', '{}'::text[], 3, 'Calebe (Casa do Menor São Miguel Arcanjo), Lucinha (Casa do Menor São Miguel Arcanjo), Renata (Casa do Menor São Miguel Arcanjo)', 'Pauta: Solicitação de recursos
Encaminhamento: Agenda no Estado', 'mulheres_juventude', 'camara_3_2023_2027', 'osc-casa-menor-fortaleza', '2304400'),
  ('sheet_2026_r130', 'brasilia', '2026-08-10'::date, false, 'reuniao', 'STF - pautar processo n. 590880 tema 106', 'STF - pautar processo n. 590880 tema 106', 'Marinete', '{"Marinete"}'::text[], 1, 'Lauro Diniz Peixoto (Eleitor)', 'Pauta: STF - pautar processo n. 590880 tema 106
Encaminhamento: Marinete', 'infraestrutura', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r131', 'brasilia', '2026-08-11'::date, false, 'reuniao', 'Apoio ao PL 1893 de 2026 - que trata das relaçõe de trabalho no setor público e a reperesentação sindical dos servidores e empregados públicos, altera a Lei 8112 de 11 de dezembro de 2011', 'Apoio ao PL 1893 de 2026 - que trata das relaçõe de trabalho no setor público e a reperesentação sindical dos servidores e empregados públicos, altera a Lei 8112 de 11 de dezembro de 2011', 'Marinete', '{"Marinete"}'::text[], 1, 'Crizeuda Freire (INSS) (INSS)', 'Pauta: Apoio ao PL 1893 de 2026 - que trata das relaçõe de trabalho no setor público e a reperesentação sindical dos servidores e empregados públicos, altera a Lei 8112 de 11 de dezembro de 2011
Encaminhamento: Marinete', 'direitos_humanos', 'camara_3_2023_2027', NULL, '2304400'),
  ('sheet_2026_r132', 'brasilia', '2026-08-12'::date, false, 'reuniao', 'Quer entrar em contato com a Deputada', 'Quer entrar em contato com a Deputada', NULL, '{}'::text[], 1, 'Jane Matos (Wellington Dias)', 'Pauta: Quer entrar em contato com a Deputada', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r133', 'brasilia', '2026-08-12'::date, false, 'reuniao', 'Convite para Pacto Contra Fome', 'Convite para Pacto Contra Fome', 'Encaminhada para Afonso para atendimento no Estado', '{"Afonso"}'::text[], 2, 'Ana Luiza A. (Pacto Contra a Fome), Keyla Miziara (Pacto Contra a Fome)', 'Pauta: Convite para Pacto Contra Fome
Encaminhamento: Encaminhada para Afonso para atendimento no Estado', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', 'osc-pacto-contra-fome', NULL),
  ('sheet_2026_r135', 'brasilia', '2026-08-31'::date, false, 'reuniao', 'Pesquisa - Trabalho Assessoria - Pós-graduação FGV', 'Pesquisa - Trabalho Assessoria - Pós-graduação FGV', 'Foi encaminhado para avaliação da coordenação', '{}'::text[], 1, 'Bethânia Soares Pina (UNB / FGV)', 'Pauta: Pesquisa - Trabalho Assessoria - Pós-graduação FGV
Encaminhamento: Foi encaminhado para avaliação da coordenação', 'direitos_humanos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r136', 'brasilia', '2026-09-01'::date, false, 'reuniao', 'PIS Farmacêutico', 'PIS Farmacêutico', NULL, '{}'::text[], 1, 'Alessandro Simões (Sind. dos Farmaceuticos do Ceará)', 'Pauta: PIS Farmacêutico', 'saude', 'camara_3_2023_2027', 'osc-sindfarmaceuticos-ce', '2304400'),
  ('sheet_2026_r137', 'brasilia', '2026-09-02'::date, false, 'reuniao', 'Entrevista Deputada - Pacto Contra Fome', 'Entrevista Deputada - Pacto Contra Fome', 'Marinete atendeu - Solicitando retorno após período eleitoral', '{"Marinete"}'::text[], 2, 'Ana Luisa Alvarenga (Pacto Contra a Fome), Keyla Miziara (Arko Advice)', 'Pauta: Entrevista Deputada - Pacto Contra Fome
Encaminhamento: Marinete atendeu - Solicitando retorno após período eleitoral', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', 'osc-pacto-contra-fome', NULL),
  ('sheet_2026_r139', 'brasilia', '2026-09-02'::date, false, 'reuniao', 'Visita gabinete - Lucas', 'Visita gabinete - Lucas', NULL, '{}'::text[], 1, 'Lucas Rozzoline (CAU-CE)', 'Pauta: Visita gabinete - Lucas', 'infraestrutura', 'camara_3_2023_2027', 'inst-cau-ce', '2304400'),
  ('sheet_2026_r140', 'brasilia', '2026-09-02'::date, false, 'audiencia', 'Audiência Pública - CMCVM', 'Audiência Pública - CMCVM', 'Karla atendeu - AP - CMCVM', '{"Karla Karam"}'::text[], 1, 'Dalila Costa (E-RelGov Consultoria)', 'Pauta: Audiência Pública - CMCVM
Encaminhamento: Karla atendeu - AP - CMCVM', 'mulheres_juventude', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r141', 'brasilia', '2026-09-23'::date, false, 'reuniao', 'Destinação de emendas após período eleitoral / possível visita à instituição', 'Destinação de emendas após período eleitoral / possível visita à instituição', 'Apresentação à NHR Brasil', '{}'::text[], 1, 'Phelipe Sales / Geovana (Otimistas Consultoria)', 'Pauta: Destinação de emendas após período eleitoral / possível visita à instituição
Encaminhamento: Apresentação à NHR Brasil', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r142', 'brasilia', '2026-10-13'::date, false, 'reuniao', 'Atendimento no Gabinete — Defensora do Ceará', NULL, NULL, '{}'::text[], 2, 'Samia Farias (Defensora do Ceará), Camile Vieira (Defensora do Ceará)', NULL, 'infraestrutura', 'camara_3_2023_2027', 'inst-dpge-ce', NULL),
  ('sheet_2026_r144', 'brasilia', '2026-10-14'::date, false, 'reuniao', 'Parabenização', 'Parabenização', NULL, '{}'::text[], 1, 'Luan (Senado)', 'Pauta: Parabenização', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r145', 'brasilia', '2026-10-20'::date, false, 'reuniao', 'Currículo', 'Currículo', NULL, '{}'::text[], 3, 'Raul Souza (Senador Jorge Kajuru), Liana Souza (Senador Jorge Kajuru), Luma Paschoalato (Senador Jorge Kajuru)', 'Pauta: Currículo', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r148', 'brasilia', '2026-10-28'::date, false, 'reuniao', 'Atendimento no Gabinete — ANDES', NULL, NULL, '{}'::text[], 5, 'Herrman Muller (ANDES), Tássio Júlio (ANDES), Gilse Elisa Rodrigues (ANDES), Renato José (ANDES), Euza Raquel (ANDES)', NULL, 'educacao', 'camara_3_2023_2027', 'osc-andes-sn', '2304400'),
  ('sheet_2026_r153', 'brasilia', '2026-10-28'::date, false, 'reuniao', 'Solicitação de Agenda Frei Bartolomeu - Santa Casa de Sobral', 'Solicitação de Agenda Frei Bartolomeu - Santa Casa de Sobral', NULL, '{}'::text[], 1, 'Gustavo / Marina (Santa Casa de Sobral)', 'Pauta: Solicitação de Agenda Frei Bartolomeu - Santa Casa de Sobral', 'saude', 'camara_3_2023_2027', 'inst-santa-casa-sobral', '2312908'),
  ('sheet_2026_r154', 'brasilia', '2026-10-28'::date, false, 'reuniao', 'Atendimento no Gabinete — TJDFT', NULL, NULL, '{}'::text[], 1, 'Osvaldo Neto (TJDFT)', NULL, 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r155', 'brasilia', '2026-11-03'::date, false, 'reuniao', 'Frente Parlamentar Mista Ambientalista', 'Frente Parlamentar Mista Ambientalista', 'Contato com o gabinete da Senadora para incluir na frente e dia 11/11 vai acompanhar visita', '{}'::text[], 1, 'Rodrigo Marcelino Andrade (Frente Parlamentar Mista Ambientalista)', 'Pauta: Frente Parlamentar Mista Ambientalista
Encaminhamento: Contato com o gabinete da Senadora para incluir na frente e dia 11/11 vai acompanhar visita', 'agricultura_recursos_hidricos', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r156', 'brasilia', '2026-11-03'::date, false, 'reuniao', 'Solicitação de Emenda Parlamentar', 'Solicitação de Emenda Parlamentar', NULL, '{}'::text[], 3, 'Vicente do Zuza (Prefeito de Pentecoste), Victor Silva (Prefeitura de Pentecoste), Vicente Júnior (Prefeitura de Pentecoste)', 'Pauta: Solicitação de Emenda Parlamentar', 'infraestrutura', 'camara_3_2023_2027', 'prefeitura-2310704', '2310704'),
  ('sheet_2026_r159', 'brasilia', '2026-11-04'::date, false, 'reuniao', 'Racionalização - Instituto Federal', 'Racionalização - Instituto Federal', 'Karla atendeu IF', '{"Karla Karam"}'::text[], 2, 'Cristina V. Gomes (CP2), Robson Silva (IFPA)', 'Pauta: Racionalização - Instituto Federal
Encaminhamento: Karla atendeu IF', 'infraestrutura', 'camara_3_2023_2027', NULL, NULL),
  ('sheet_2026_r161', 'brasilia', '2026-11-10'::date, false, 'reuniao', 'Emendas', 'Emendas', 'Tramitar CIDADES priorizar', '{}'::text[], 2, 'Franscisco Romaro de Lima (Vereador), Clarice F. Maciel (Vereadora)', 'Pauta: Emendas
Encaminhamento: Tramitar CIDADES priorizar', 'educacao', 'camara_3_2023_2027', NULL, '2301851')
) AS v(skey, loc, dt, approx, mtype, title, pauta, enc, advs, acount, parts, notes, sec, mcycle, stk_slug, mun_ibge)
LEFT JOIN stakeholders s ON s.stakeholder_slug = v.stk_slug
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = v.mun_ibge
ON CONFLICT (external_sheet_key) DO UPDATE SET
  date = EXCLUDED.date,
  date_is_approx = EXCLUDED.date_is_approx,
  title = EXCLUDED.title,
  pauta = EXCLUDED.pauta,
  encaminhamento = EXCLUDED.encaminhamento,
  attended_by = EXCLUDED.attended_by,
  attendees_count = EXCLUDED.attendees_count,
  participants = EXCLUDED.participants,
  notes = EXCLUDED.notes,
  sector = EXCLUDED.sector,
  stakeholder_id = EXCLUDED.stakeholder_id,
  municipality_id = EXCLUDED.municipality_id,
  municipality_ibge = EXCLUDED.municipality_ibge,
  updated_at = now();


-- ── 8. Importação das Assinaturas Individuais por Reunião (presence_attendees) ───────────
INSERT INTO presence_attendees (
  presence_id, position_order, contact_id, stakeholder_id, municipality_id, municipality_ibge,
  attendee_name, organization_name, role_title, phone, email, social_handle, locality_raw, observations
)
SELECT
  pr.id, v.pos, cc.id, s.id, cm.id, cm.ibge_code,
  v.aname, v.org, v.role_t, v.phone, v.email, v.social, v.loc_raw, v.obs
FROM (VALUES
  ('sheet_2025_r004', 1, 'tel-85996683402-fran', 'osc-conacs-ce', '2302107', 'Francisco Xavier', 'AACEMB - SINDRA CSE', 'ACE', '85 99668-3402', NULL, 'faxb_7', 'Baturitè', NULL),
  ('sheet_2025_r004', 2, 'tel-85989099312-paul', 'osc-conacs-ce', '2304285', 'Paula Veneza', 'CONACS', 'ACS', '85 989099312', NULL, 'paula_veneza', 'Eusébio', NULL),
  ('sheet_2025_r004', 3, 'tel-88992270619-osca', 'osc-conacs-ce', '2311405', 'Oscar Alves', 'CONACS', 'ACS', '88 992270619', NULL, NULL, 'Quixerambim', NULL),
  ('sheet_2025_r007', 1, 'tel-85999834842-past', NULL, '2304400', 'Pastor Costa Neto', 'CCVIDEIRA', 'Pastor', '85 999834842', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r008', 1, 'tel-85999102888-fran', NULL, '2304400', 'Francisco Alves', 'SINSFUPECE', 'Coord. Geral', '85 999102888', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r009', 1, 'tel-85981286561-mano', 'prefeitura-2302800', '2302800', 'Manoel Deodato', 'Prefeitura de Canidé', 'Asistente de Prefeito', '85 98128-6561', NULL, NULL, 'Canindé', NULL),
  ('sheet_2025_r010', 1, 'tel-85981585758-dani', 'prefeitura-2306603', '2306603', 'Daniel Bie', 'prefeitura Itatira', 'Secertário de Articulação', '85 981585758', NULL, NULL, 'Itatira', NULL),
  ('sheet_2025_r011', 1, 'tel-85996104215-wlad', NULL, '2304400', 'Wladia Medeiros', NULL, 'Enfermeira', '85 996104215', NULL, 'wladiapontes@hotmail', 'Fortaleza', NULL),
  ('sheet_2025_r013', 1, 'tel-88996250016-fran', 'osc-ami-iguatu', '2305506', 'Francisca Saraiva', 'Associação das Mulheres AMI', 'Presidente', '88 996250016', NULL, NULL, 'Iguatu/CE', 'Esteve no gabinete'),
  ('sheet_2025_r014', 1, 'tel-88992117376-luma', 'inst-unilab-redencao', '2304400', 'Luma Andrade', 'UNILAB', 'Professora', '88 992117376', NULL, NULL, 'Redenção/Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r016', 1, 'tel-85996942708-luca', 'prefeitura-2309102', '2309102', 'Lucas Arruda', 'Prefeito de Mulungu', 'Prefeito', '85 996942708', NULL, NULL, 'Mulungu', 'Esteve no gabinete'),
  ('sheet_2025_r017', 1, 'tel-88997012527-marc', 'inst-ifce-reitoria', '2304400', 'Marcel Mendonça', 'IFCE - Reitoria', 'Pró Reitor de Gestão e Pessoas', '88 997012527', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r017', 2, 'tel-85996696621-adri', 'inst-ifce-reitoria', '2304400', 'Adriana Costa', 'IFCE- Fortaleza', 'Diretora Geral da Creche', '85 996696621', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r017', 3, 'tel-85984237821-mari', 'inst-ifce-umirim', '2304400', 'Maria Michele', 'IFCE- UMIRIM', 'Diretora Geral', '85 984237821', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r020', 1, 'tel-85992926612-luci', 'osc-unizika', '2304400', 'Luciana Arrais', 'UNIZIKA', 'Presidente', '85 992926612', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r021', 1, 'tel-88992155314-palo', NULL, '2313203', 'Paloma Timbó', NULL, 'Vereadora', '88 992155314', NULL, NULL, 'Tamboril/CE', 'Esteve no gabinete'),
  ('sheet_2025_r022', 1, 'tel-85988148284-nilm', NULL, '2304400', 'Nilmar', 'Mov. De Pessoas com Deficiência', NULL, '85 988148284', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r023', 1, 'tel-85986045555-mari', 'osc-desafio-nova-vida', '2304400', 'Maria Elizandra', 'ONG Desafio Nova Vida', 'Administrativo', '85 986045555', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r023', 2, 'tel-85985466782-mari', 'osc-desafio-nova-vida', '2307650', 'Maria do Carmo', 'ONG Desafio Nova Vida', 'Presidente', '85 985466782', NULL, NULL, 'Maracaú/CE', 'Esteve no gabinete'),
  ('sheet_2025_r025', 1, 'tel-85996249996-alri', 'inst-ufc-reitoria', '2304400', 'Alrineide Pereira', 'UFC (SINTUFCE)', 'Servidora pública', '85 996249996', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r026', 1, 'tel-85988153637-rita', 'inst-ufc-reitoria', '2304400', 'Rita de Cássia', 'UFC', 'Servidor pùblico', '85 988153637', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r026', 2, 'tel-88997709457-yago', 'inst-ufca-juazeiro', NULL, 'Yago Rodrigues', 'UFCA', 'servidor público', '88 997709457', NULL, NULL, NULL, 'Esteve no gabinete'),
  ('sheet_2025_r028', 1, 'tel-88981194500-joan', 'inst-hosp-sao-vicente-barbalha', '2301901', 'Joanes Sampaio', NULL, 'Vereador', '88 981194500', NULL, NULL, 'Barbalho/CE', 'Esteve no gabinete'),
  ('sheet_2025_r029', 1, 'tel-8588777096-rene', NULL, NULL, 'Renezito', NULL, NULL, '85 88777096', NULL, NULL, NULL, NULL),
  ('sheet_2025_r030', 1, 'tel-85991696367-anto', 'osc-cotralp', '2309607', 'Antônio Claudio', 'COTRALP', 'Presidente', '85 991696367', NULL, NULL, 'Pacajus/CE', 'Esteve no gabinete'),
  ('sheet_2025_r030', 2, 'tel-85992314420-jose', 'osc-cotralp', '2304400', 'José Ivan', 'COTRALP', 'Presidente', '85 992314420', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r030', 3, 'tel-8899150799-fran', 'osc-cotralp', '2305506', 'Francisco Sousa', 'COTRALP', NULL, '88 99150799', NULL, NULL, 'Iguatu/CE', 'Esteve no gabinete'),
  ('sheet_2025_r030', 4, 'tel-85992031143-dani', 'osc-cotralp', '2309607', 'Daniel Assunção', 'COTRALP', 'Diretor Financeiro', '85 992031143', NULL, NULL, 'Pacajus/CE', 'Esteve no gabinete'),
  ('sheet_2025_r034', 1, 'tel-88998623700-kenn', 'inst-ufc-reitoria', NULL, 'Kennedy Vasconcelos', 'UFC/ ENGARQUIFE', 'Engenheiro Civil', '88 998623700', NULL, NULL, 'Ceará', 'Esteve no gabinete'),
  ('sheet_2025_r038', 1, 'tel-88999215898-ana', 'inst-embrapa-sobral', '2312908', 'Ana Clara Cavalcante', 'Embrapa', 'Pesquisadora/ Chefe Geral', '88 999215898', NULL, 'anaclara_cavalcant', 'Sobral/CE', 'Esteve no gabinete'),
  ('sheet_2025_r039', 1, 'tel-85997123828-irma', 'inst-hosp-santa-luzia-aracati', '2301109', 'Irmã Patricia', NULL, 'Irmã/Freira', '85 997123828', NULL, NULL, 'Aracati', 'Esteve no gabinete'),
  ('sheet_2025_r039', 2, 'tel-85988500001-irma', 'inst-hosp-santa-luzia-aracati', '2301109', 'Irmã Maria da Graça', 'Hospita Maternidade Santa Luzia', 'Irmã/Freira', '85 988500001', NULL, NULL, 'Aracati', 'Esteve no gabinete'),
  ('sheet_2025_r039', 3, 'tel-88999991920-juni', 'inst-hosp-santa-luzia-aracati', '2301109', 'Júnior Porto', 'Hospita Maternidade Santa Luzia', NULL, '88 999991920', NULL, NULL, 'Aracati', 'Esteve no gabinete'),
  ('sheet_2025_r042', 1, 'tel-88998056000-alex', 'prefeitura-2313401', '2313401', 'Alex Nunes', NULL, 'Prefeito', '88 998056000', NULL, NULL, 'Tianguá', 'Esteve no gabinete'),
  ('sheet_2025_r043', 1, 'tel-85985051845-jose', 'inst-ufc-reitoria', '2304400', 'Jose Maria Castro', 'UFC', NULL, '85 985051845', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r044', 1, 'tel-21997136906-luci', 'osc-casa-menor-fortaleza', '2304400', 'Lúcia Cardoso', 'Casa do Menor', NULL, '21 997136906', NULL, NULL, 'Fortaleza', 'Esteve no gabinete'),
  ('sheet_2025_r045', 1, 'tel-85981573410-marc', NULL, '2304400', 'Marcelo Nascimento', 'Sindigás', NULL, '85 981573410', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r046', 1, 'tel-85987083167-jose', NULL, '2303709', 'José Eudo da Silva', 'Povos Ciganos', NULL, '85 987083167', NULL, 'povocigano.ceara - ASPRECEC', 'Caucaia', NULL),
  ('sheet_2025_r047', 1, 'tel-85999179856-capi', 'inst-cbmce', '2304400', 'Capitã Samara Dantas', 'Corpo de Bombeiros Militar', 'Assessora Institucional', '85 99917-9856', NULL, 'samara.cap', 'Fortaleza', NULL),
  ('sheet_2025_r048', 1, 'tel-85997679310-mari', 'inst-cbmce', '2310852', 'Mário', 'Secretaria governo', 'PM', '85 997679310', NULL, NULL, 'Pindoretama', NULL),
  ('sheet_2025_r048', 2, 'tel-85988427724-marc', 'inst-cbmce', '2310852', 'Marcio', 'Secretaria governo', 'PM', '85 988427724', NULL, 'marciofreires', 'Pindoretama', NULL),
  ('sheet_2025_r048', 3, 'tel-85986874118-dede', 'inst-cbmce', '2310852', 'Dédé Soldado', 'Prefeito', 'Prefeito', '85 986874118', NULL, 'prefeitodedesoldado', 'Pindoretama', NULL),
  ('sheet_2025_r051', 1, 'tel-89987130014-raqu', 'inst-ufc-reitoria', '2304400', 'Raquel', 'UFC', 'Arquiteta', '89 987130014', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r052', 1, 'tel-8599622600-alex', NULL, '2304400', 'Alexandre Marques', 'SINDFISCO', 'Auditor Fiscal', '85 99622600', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r053', 1, 'tel-88997513168-geov', NULL, '2311405', 'Geovana Rodrigues', 'COREG', 'Coordenadora Adjunta', '88 997513168', NULL, 'geovania_g.Martins', 'Quixemorim - CE', NULL),
  ('sheet_2025_r053', 2, 'tel-85999597069-mary', 'osc-mova-se', '2304400', 'Maryanne de Lima Holanda', 'Sindicato Mova-se', 'Diretoras das Mulheres', '85 99959-7069', NULL, 'may ame holanda', 'Fortaleza', NULL),
  ('sheet_2025_r057', 1, 'tel-91982236262-gabr', NULL, NULL, 'Gabriela Assad', 'Avanço das Mulheres', 'Advocacy', '91 98223-6262', NULL, NULL, 'BSB', NULL),
  ('sheet_2025_r058', 1, 'tel-41997711114-pedr', NULL, NULL, 'Pedro Sepulvedy', 'IDEC', 'Advocacy', '41 99771-1114', NULL, NULL, 'BSB', NULL),
  ('sheet_2025_r059', 1, 'tel-88993821158-mile', NULL, '2313104', 'Milena Alves dos Santos', 'Associação dos Educadores Populares do Ceará', 'Técnica de Coordenação de Projetos - Assistente Social', '88 99382-1158', NULL, 'movimento.ceará', 'Tabuleiro do Norte Ceará', NULL),
  ('sheet_2025_r059', 2, 'tel-88981696531-luci', NULL, '2308708', 'Lucileide Lourenço Castro', 'Coletivo das Mulheres Girassóis', 'Educadora Social', '88 98169-6531', NULL, 'lucileide.castro.5076', 'Morada Nova Ceará', NULL),
  ('sheet_2025_r061', 1, 'tel-85999597069-mary', 'osc-mova-se', '2304400', 'Mary Anne de Lima Holanda', 'Sindicato mova-se', 'Diretora das Mulheres', '85 99959-7069', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r062', 1, 'tel-85985030753-jose', 'osc-sindsaude-ce', '2304400', 'José Guilherme Neto', 'SINDSaúde', 'Diretor', '85 98503-0753', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r063', 1, 'tel-61981265525-dany', NULL, NULL, 'Danyele Pacheco', 'ASEZ', 'Estudantes Voluntários', '61 98126-5525', NULL, NULL, 'BSB', NULL),
  ('sheet_2025_r064', 1, 'tel-85989403450-luca', NULL, '2304400', 'Lucas Melo', 'Frente Cearense Geração', 'Presidente', '85 989403450', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r067', 1, 'tel-88999219906-teod', NULL, '2300754', 'Teodoro', NULL, NULL, '88 999219906', NULL, NULL, 'Amontada/CE', NULL),
  ('sheet_2025_r068', 1, 'tel-88981221932-paul', NULL, '2311801', 'Paulo Ricardo', 'LGBT', NULL, '88 98122-1932', NULL, NULL, 'Russas', NULL),
  ('sheet_2025_r069', 1, 'tel-88999201214-olda', 'osc-sindiodonto-ce', '2304202', 'Oldack Sucupira', 'Sindiodonto-CE', NULL, '88 99920-1214', NULL, 'dr.oldackcezar', 'Crato', NULL),
  ('sheet_2025_r069', 2, 'tel-88999656002-fran', 'osc-sindiodonto-ce', '2307304', 'Francisco Jussiê', 'Sindiodonto-CE', 'Delegado Regional', '88 99965-6002', NULL, NULL, 'Juazeiro do Norte', NULL),
  ('sheet_2025_r069', 3, 'tel-85996102833-aldi', 'osc-sindiodonto-ce', '2304400', 'AldivanDias', 'Sindiodonto-CE', 'Diretor', '85 99610-2833', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r072', 1, 'tel-89999684100-alyn', NULL, '2307304', 'Alyne Alencar', 'Conselho LGBT', 'Médica', '89 99968-4100', NULL, 'draalynealencarinstu', 'Juazeiro do Norte', NULL),
  ('sheet_2025_r072', 2, 'tel-88999111905-davi', NULL, '2307304', 'Davidson Kennedy', 'Conselho LGBT IVC', 'Tecnologo em Alimentos', '88 99911-1905', NULL, 'davidsonkennedy', 'Juazeiro do Norte', NULL),
  ('sheet_2025_r074', 1, 'tel-85999925654-andr', 'osc-sindfarmaceuticos-ce', NULL, 'André', 'Farmacêutico Sindicato', NULL, '85 99992-5654', NULL, NULL, NULL, NULL),
  ('sheet_2025_r075', 1, 'tel-11912123112-cipr', 'osc-nhr-brasil', NULL, 'Cipriano Ayala', 'NHR Brasil', 'Rel. Gov', '11 91212-3112', NULL, 'ciprianoayala', 'SP', NULL),
  ('sheet_2025_r075', 2, 'tel-85981728090-ana', 'osc-nhr-brasil', '2304400', 'Ana Rita Cardoso', 'Fundação NHR Brasil', 'Diretora Executiva', '85 98172-8090', NULL, 'NHRBrasil', 'Fortaleza', NULL),
  ('sheet_2025_r077', 1, 'tel-85999620714-ari', NULL, NULL, 'Ari Lima', 'SindCFC', 'Tesoureiro', '85 99962-0714', NULL, 'arilimacosta', 'Ceará', NULL),
  ('sheet_2025_r077', 2, 'tel-85999952065-elia', NULL, NULL, 'Eliardo Martins', 'Sindicato das Auto Escolas do Ceará', 'Presidente', '85 99995-2065', NULL, 'eliardomartins', 'Ceará', NULL),
  ('sheet_2025_r077', 3, 'tel-85981777336-alis', NULL, NULL, 'Alisson Maia', 'SINDFC''s', 'Vice Presidente', '85 98177-7336', NULL, 'alissonmaiaadv', 'Ceará', NULL),
  ('sheet_2025_r080', 1, 'tel-55991617672-fern', NULL, NULL, 'Fernanda Rodrigues', 'IRIS', 'Cord. De Pesquisa', '55 99161-7672', NULL, NULL, NULL, NULL),
  ('sheet_2025_r080', 2, 'tel-21993432909-paul', NULL, NULL, 'Paula Guedes', 'Artigo 19', 'Assessoria Plena', '21 99343-2909', NULL, NULL, NULL, NULL),
  ('sheet_2025_r080', 3, 'tel-51999424962-alex', NULL, NULL, 'Alexandre A Gonzales', 'DIRACOM/CDR', 'Secretário', '51 99942-4962', NULL, NULL, 'Brasília', NULL),
  ('sheet_2025_r083', 1, 'tel-88999228094-robe', 'inst-cbmce', '2304400', 'Roberto Hugo Martins', 'CBMCE', 'Major', '88 99922-8094', NULL, 'robertohugomartins', 'Fortaleza', NULL),
  ('sheet_2025_r083', 2, 'tel-85999581391-davi', 'inst-cbmce', '2304400', 'Davi Teixeira Martins', 'CBMCE', 'Capitão', '85 99958-1391', NULL, 'davi_tgomes', 'Fortaleza', NULL),
  ('sheet_2025_r085', 1, 'tel-71999550000-walt', NULL, NULL, 'Walter Barreto Jr.', 'Universidade de Salvador', NULL, '71 99955-0000', NULL, 'walterbarretojr', 'Salvador', NULL),
  ('sheet_2025_r086', 1, 'tel-11986729169-dani', NULL, NULL, 'Daniela Lafé', 'Astego', 'Presidente', '11 98672-9169', NULL, 'astegooficial', 'SP', NULL),
  ('sheet_2025_r086', 2, 'tel-11949221420-leia', NULL, NULL, 'Léia', 'Astego', 'Diretora', '11 94922-1420', NULL, 'astegooficial', 'SP', NULL),
  ('sheet_2025_r090', 1, 'tel-85989015650-jair', NULL, '2304400', 'Jair Célio Moreira Jr e Ana Carolina Rossi', 'Fortaleza', NULL, '85 98901-5650 e 85 99696-9246', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r091', 1, 'tel-85999986603-ione', NULL, '2304400', 'Ione Pinho', 'Procuradora Federal AGU', 'Diretora da Anafe', '85 99998-6603', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r092', 1, 'tel-85999954438-luis', NULL, '2304400', 'Luis Carlos Baes', 'PCdoB-CE', 'Presidente', '85 99995-4438', NULL, 'jaircelio', 'Fortaleza', NULL),
  ('sheet_2025_r093', 1, 'tel-88996477077-emer', NULL, '2305506', 'Emerson Abrahão Costa', 'CBOO', 'Optometrista', '88 99647-7077', NULL, NULL, 'Iguatu', NULL),
  ('sheet_2025_r093', 2, 'tel-85997489031-mari', NULL, '2304400', 'Marília Silva Peixoto', 'CBOO', 'Optometrista', '85 99748-9031', NULL, 'mariliaspeixoto', 'Fortaleza', NULL),
  ('sheet_2025_r093', 3, 'tel-88996550810-tiag', NULL, '2314003', 'Tiago Paixão', 'CBOO', 'Optometrista', '88 99655-0810', NULL, NULL, 'Várzea', NULL),
  ('sheet_2025_r093', 4, 'tel-88999422296-carm', NULL, '2311306', 'Carmélio', 'CBOO e CDL Quixadá', 'Optometrista / Presidente', '88 99942-2296', NULL, NULL, 'Quixadá', NULL),
  ('sheet_2025_r097', 1, 'tel-88999215898-ana', 'inst-embrapa-sobral', '2312908', 'Ana Clara R. Cavalcante', 'Ebrapa', 'Chefe Geral', '88 99921-5898', NULL, NULL, 'Sobral', NULL),
  ('sheet_2025_r098', 1, 'tel-85996013000-marc', 'prefeitura-2309805', '2309805', 'Marcos Norjosa', 'Prefeito', 'Prefeito de Pacoti', '85 99601-3000', NULL, NULL, NULL, NULL),
  ('sheet_2025_r098', 2, 'tel-85992210250-marc', 'prefeitura-2310100', '2310100', 'Marcondes', 'Prefeito', 'Prefeito de Palmácia', '85 99221-0250', NULL, NULL, NULL, NULL),
  ('sheet_2025_r100', 1, 'tel-11984016311-anto', NULL, NULL, 'Antonio Martins', 'Outras Palavras', 'Diretor', '11 98401-6311', NULL, NULL, 'SP', NULL),
  ('sheet_2025_r101', 1, 'tel-85996563329-wesl', 'inst-ufc-reitoria', '2304400', 'Wesley Ribeiro', 'UFC', 'Med. Vet', '85 99656-3329', NULL, 'wesleylyeverton', 'Fortaleza', NULL),
  ('sheet_2025_r102', 1, 'tel-61982485857-alex', NULL, NULL, 'Alexandre Ferraz', 'Dieese', 'Assessor Técnico', '61 98248-5857', NULL, NULL, 'SP/DF', NULL),
  ('sheet_2025_r103', 1, 'tel-88996828278-tiag', 'inst-ufca-juazeiro', '2304202', 'Tiago Viana', 'PROAD/UFCA', 'Pró-reitor de Administração', '88 99682-8278', NULL, NULL, 'Crato-CE', NULL),
  ('sheet_2025_r103', 2, 'tel-88997964259-mate', 'inst-ufca-juazeiro', '2307304', 'Mateus Ferreira', 'PROPLAN/UCA', 'Pró-reitor de planejamento e orçamento', '88 99796-4259', NULL, NULL, 'Juazeiro do Norte', NULL),
  ('sheet_2025_r106', 1, 'tel-85981072258-emel', NULL, '2304400', 'Emely Barbosa', 'JDS', 'Cordenador Nacional', '85 981072258', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r108', 1, 'tel-85987774141-sula', 'prefeitura-2310704', '2310704', 'Sulamita Silva', NULL, 'Primeira Dama', '85 987774141', NULL, 'sulamita5657', 'Pentecoste', NULL),
  ('sheet_2025_r108', 2, 'tel-859963394444-mari', 'prefeitura-2310704', '2310704', 'Marília Barbosa', 'Prefeitura', 'psicologa da Sec. De assist. Social', '85 9963394444', NULL, 'mariliastudartbarbosa', 'Pentecoste', NULL),
  ('sheet_2025_r108', 3, 'tel-85991187740-vice', 'prefeitura-2310704', '2310704', 'Vicente de Paulo', 'Prefeitura', 'Prefeito/PSB', '85 991187740', NULL, NULL, 'Pentecoste', NULL),
  ('sheet_2025_r108', 4, 'tel-85992579621-tony', 'prefeitura-2310704', '2310704', 'Tony Ramos Ribeiro', 'vice-prefeito', NULL, '85 992579621', NULL, 'porf.tonyramos', 'Pentecoste', NULL),
  ('sheet_2025_r112', 1, 'tel-88988156846-rony', NULL, '2304400', 'Rony', NULL, NULL, '88 988156846', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r116', 1, 'tel-85997948251-fran', NULL, '2304400', 'Francisco', NULL, NULL, '85 997948251', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2025_r119', 1, 'tel-85999362537-dani', 'inst-dpge-ce', '2304400', 'Daniela Alencar', 'Defensoria Pública Geral do Estado do CE', NULL, '85 999362537', NULL, NULL, 'Fortaleza/CE', NULL),
  ('sheet_2025_r119', 2, 'tel-85999737443-lean', 'inst-dpge-ce', '2304400', 'Leandro Sousa Bessa', 'Defensoria Pública Geral do Estado do CE', 'Subdefensor Público', '85 999737443', NULL, NULL, 'Fortaleza/CE', NULL),
  ('sheet_2025_r121', 1, 'tel-11994347668-flav', NULL, NULL, 'Flávia Matos', 'Pontavoz', 'Sócia-Diretora', '11 99434-7668', NULL, NULL, 'SP', NULL),
  ('sheet_2025_r121', 2, 'tel-19994459830-feli', NULL, NULL, 'Felipe Gigante', 'Dev de Impacto', 'Desenvolvedor', '19 99445-9830', NULL, 'felip.gigant', 'SP/CE', NULL),
  ('sheet_2025_r121', 3, 'tel-11955691108-caro', NULL, NULL, 'Caroline Rego', 'Apny Brasil', 'Diretora', '11 95569-1108', NULL, NULL, 'SP', NULL),
  ('sheet_2025_r121', 4, 'tel-61998789990-joao', NULL, NULL, 'João Marques', 'Dev de Impacto', 'Social Media', '61 99878-9990', NULL, 'joaomarquexs', 'DF', NULL),
  ('sheet_2025_r121', 5, 'tel-54999793444-paul', NULL, NULL, 'Paula Z Piva', 'Dev de Impacto', 'Desenvolvedor', '54 99979-3444', NULL, 'paulapiva09', 'SP/RS', NULL),
  ('sheet_2025_r126', 1, 'tel-85999240370-gley', 'inst-ifce-cedro', '2303808', 'Gleydson Lima', 'IFCE - Campus Cedro', 'Diretor Geral', '85 99924-0370', NULL, 'gleydsonlima.07', 'Cedro', NULL),
  ('sheet_2025_r126', 2, 'tel-88996485494-nust', 'inst-ifce-crato', '2304202', 'Nustenil', 'IFCE - Campus Crato', 'Diretor Geral', '88 99648-5494', NULL, 'profnustenilsegundo', 'Crato', NULL),
  ('sheet_2025_r126', 3, 'tel-88997757569-alex', 'inst-ifce-juazeiro', '2307304', 'Alex Jussilenu', 'IFCE - Campus Juazeiro do Norte', 'Diretor Geral', '88 99775-7569', NULL, 'alexjussileno', 'Juazeiro do Norte', NULL),
  ('sheet_2025_r129', 1, 'tel-85997730716-henr', 'inst-oab-ce', '2304400', 'Henrique Araújo', 'OAB/CE', 'Advogado', '85 99773-0716', NULL, 'henriquearaujonutri', 'Fortaleza', NULL),
  ('sheet_2025_r129', 2, 'nm-visitante-s-nome-registrado-', NULL, NULL, 'Visitante s/ nome registrado', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('sheet_2025_r129', 3, 'tel-85994044631-kelv', 'inst-oab-ce', '2304400', 'Kelvyn Robson Holanda', 'OAB/CE', 'Advogado SUAS', '85 99404-4631', NULL, 'adv.kelvyn', 'Fortaleza', NULL),
  ('sheet_2025_r129', 4, 'tel-85994003196-erdu', 'inst-oab-ce', '2304400', 'Erduanda', 'OAB/CE', 'Advogada', '85 99400-3196', NULL, 'erebernardinoo', 'Fortaleza', NULL),
  ('sheet_2025_r133', 1, 'tel-88992799451-marc', NULL, '2313203', 'Márcio Ribeito Damasceno', 'Conselho Municipal dos Direitos LGBT', 'Conselheiro', '88 99279-9451', NULL, 'Inst. Márcio Damasceno', 'Tamboril', NULL),
  ('sheet_2025_r133', 2, 'tel-88992813842-fran', NULL, '2306256', 'Francisco Queiroz', 'CMDPA', 'Psicólogo', '88 99281-3842', NULL, 'geovanisaraivapsi', 'Itaitinga', NULL),
  ('sheet_2025_r135', 1, 'tel-88988031903-paul', 'osc-conacs-ce', '2302404', 'Paulo Jean da Silva Moura', 'SINDRA CSE V', 'Secretário', '88 988031903', 'sindracsev@gmail.com', NULL, 'Boa Viagem/CE', NULL),
  ('sheet_2025_r135', 2, 'tel-85994330675-vald', 'osc-conacs-ce', '2304400', 'Valdiclécio leite da Slva', 'SINDFORT', 'ACE', '85 994330675', 'valdiclecio.leite@gmail.com', NULL, 'Fortaleza', NULL),
  ('sheet_2025_r135', 3, 'tel-88981185413-cris', 'osc-conacs-ce', '2313401', 'Cristiane Eleuterio Freire', 'Sindicato Regional dos ACE"S da Serra Ibiapaba', 'Presidente', '88 98118-5413 ou 88 99942-1216', NULL, 'sindacse.ibiapaba', 'Tianguá', NULL),
  ('sheet_2025_r138', 1, 'tel-85996213354-silv', NULL, '2304400', 'Silvia Lorena Girão', 'Recanto Psicodagógico', 'Gerente', '85 99621-3354', NULL, 'recantoce', 'Fortaleza', NULL),
  ('sheet_2025_r139', 1, 'calebe-casa-do-menor', 'osc-casa-menor-fortaleza', NULL, 'Cabele de Assis Fernandes', 'Casa do Menor São Miguel Arcanjo', 'Captador de Recursos', '61 99284-4219', NULL, NULL, 'BSB', NULL),
  ('sheet_2025_r140', 1, 'tel-85998570064-mirl', NULL, '2304400', 'Mirlania Lima Bezera', 'AVuAR Social', 'Coord. De Relação Institucional', '85 998570064', NULL, 'avuarsocial', 'Fortaleza', NULL),
  ('sheet_2026_r004', 1, 'tel-88982176189-mari', NULL, '2304400', 'Maria Gedes', NULL, NULL, '88 982176189', NULL, NULL, 'Fortaleza', 'Falou com Marinete'),
  ('sheet_2026_r005', 1, 'tel-85991427474-aman', NULL, '2304400', 'Amanda', 'Secretaria de Estado de Fortaleza', NULL, '85 991427474', NULL, NULL, 'Fortaleza', 'Marinete passou contato do Roberto'),
  ('sheet_2026_r006', 1, 'tel-85999976019-luci', NULL, '2304400', 'Lúcia Helena', NULL, NULL, '85 999976019', NULL, NULL, 'Fortaleza', 'Ficamos de dá retorno'),
  ('sheet_2026_r007', 1, 'tel-11983557027-leti', NULL, NULL, 'Leticia Dios', 'Prefeitura de São Paulo', 'Sindicato Sinesp', '11 98355-7027', NULL, NULL, NULL, NULL),
  ('sheet_2026_r008', 1, 'tel-11985969710-thia', NULL, NULL, 'Thiago Marcílio', 'CIAAM - USP', NULL, '11 98596-9710', NULL, NULL, 'SP', NULL),
  ('sheet_2026_r009', 1, 'tel-85996013000-marc', 'prefeitura-2309805', '2309805', 'Marcos Gonzaga', 'Prefeito de Pacoti', 'Prefeito', '85 99601-3000', NULL, NULL, 'Pacoti', NULL),
  ('sheet_2026_r009', 2, 'tel-85996670679-ramo', 'prefeitura-2309805', '2309805', 'Ramon Rodrigo Ribeiro da Silva', 'Prefeito de Pacoti', 'Secretário', '85 99667-0679', NULL, NULL, 'Pacoti', NULL),
  ('sheet_2026_r009', 3, 'tel-85985173271-mara', 'prefeitura-2309805', '2309805', 'Maraline da Silva Rocha', 'Prefeito de Pacoti', 'Secretaria de Educação', '85 98517-3271', NULL, NULL, 'Pacoti', NULL),
  ('sheet_2026_r009', 4, 'tel-11983557027-leti', NULL, NULL, 'Leticia Dios', 'Prefeitura de São Paulo', 'Vice Presidente do Sindicado Sinespo', '11 98355-7027', NULL, NULL, 'SP', NULL),
  ('sheet_2026_r013', 1, 'tel-21999336305-rena', 'osc-casa-menor-fortaleza', '2304400', 'Renata Silva', 'Casa do Menor São Miguel Arcanjo', 'Vice Presidente', '21 99933-6305', NULL, NULL, 'Fortaleza', 'Falou com Marinete'),
  ('sheet_2026_r013', 2, 'tel-21971346906-luci', 'osc-casa-menor-fortaleza', '2304400', 'Lucia Inês Cardoso', 'Casa do Menor São Miguel Arcanjo', 'Presidente', '21 97134-6906', NULL, NULL, 'Fortaleza', 'Falou com Marinete'),
  ('sheet_2026_r013', 3, 'calebe-casa-do-menor', 'osc-casa-menor-fortaleza', '2303709', 'Calebe de Assisis Fernandes', 'Casa do Menor São Miguel Arcanjo', 'Captador de Recurso', '61 992844219', NULL, NULL, 'Brasília', 'Falou com Marinete'),
  ('sheet_2026_r016', 1, 'tel-61994008934-feli', NULL, NULL, 'Felipe Rocha', 'LAPIN', 'Coordenação', '61 99400-8934', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r017', 1, 'tel-88997053103-marc', 'prefeitura-2301851', '2301851', 'Marcílio Coelho', 'Prefeitura de Banabuiu', 'Prefeito', '88 99705-3103', NULL, 'Marcílio Agostini', 'Banabuiú', NULL),
  ('sheet_2026_r018', 1, 'tel-61998384553-gust', 'inst-santa-casa-sobral', '2312908', 'Gustavo Lima', 'Santa Casa de Sobral', 'Relações Institucionais', '61 99838-4553', NULL, NULL, 'Sobral', NULL),
  ('sheet_2026_r019', 1, 'tel-61998485577-vane', NULL, NULL, 'Vanessa', 'Exército', 'ASPAR', '61 99848-5577', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r019', 2, 'tel-61991699109-agos', NULL, NULL, 'Agostini', 'Exército', 'ASPAR', '61 99169-9109', NULL, 'Diego Agostini', 'Brasília', NULL),
  ('sheet_2026_r021', 1, 'tel-61993088195-laye', NULL, NULL, 'Layene Leno', 'Ministério das Mulheres', 'Secretária', '61 99308-8195 2027-3532', NULL, 'layenelino_36', 'Brasília', NULL),
  ('sheet_2026_r022', 1, 'tel-85981018458-luca', 'inst-unilab-redencao', '2311603', 'Lucas Luz', 'UNILAB', 'Professor', '85 98101-8458', NULL, 'lucas.luz.luz', 'Redenção/CE', NULL),
  ('sheet_2026_r023', 1, 'tel-61985160105-beat', NULL, NULL, 'Beatriz Souza', 'FNP', 'Assistente de Dados', '61 98516-0105', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r023', 2, 'tel-61999095040-aman', NULL, NULL, 'Amanda dos Anjos', 'FNP', 'Assessora de Relacionamento', '61 99909-5040', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r025', 1, 'tel-88999719898-arly', NULL, '2301406', 'Arly Karão', 'Agricultura Familiar Polo Indígena', 'Presidente da Associação', '88 99971-9898', NULL, NULL, 'Aratuba', NULL),
  ('sheet_2026_r026', 1, 'tel-85987023768-mima', NULL, '2304285', 'Mima', 'SinDeus', 'Vice-Presidenta', '85 98702-3768', NULL, NULL, 'Eusébio', NULL),
  ('sheet_2026_r026', 2, 'tel-85987240045-auil', 'osc-apeoc', '2302107', 'Auilene', 'Apeoc Baturité', 'Presidenta da Comissão de Baturité', '85 98724-0045', NULL, NULL, 'Baturité', NULL),
  ('sheet_2026_r028', 1, 'tel-85996122520-fran', NULL, '2304400', 'Francisco Chagas Ferreira de Sousa', 'Meninas Campeãs', 'Coordenador Técnico', '85 99612-2520', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r029', 1, 'tel-88999712828-arly', NULL, '2301406', 'Arly Karai', 'Agricultura Familiar Povo indígena', 'Presidente da Asosciação', '88 99971-2828', NULL, NULL, 'Aratuba/CE', NULL),
  ('sheet_2026_r030', 1, 'tel-85999521625-marc', 'osc-fetrace-sintratel', '2304400', 'Marcos Pereira', 'Fetrace', 'Tesoureiro', '85 99952-1625', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r030', 2, 'tel-85996940510-ande', 'osc-fetrace-sintratel', '2304400', 'Anderson Borja', 'Fetrace', 'Presidente / Vice presidente', '85 99694-0510', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r030', 3, 'tel-85982928801-loui', 'osc-fetrace-sintratel', '2304400', 'Louise Mora', 'Sintratel', 'Diretora', '85 98292-8801', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r030', 4, 'tel-8597770645-jean', 'osc-fetrace-sintratel', '2304400', 'Jean Carlos', 'Sintratel / Fetrace', 'Diretor', '85 9777-0645', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r030', 5, 'tel-85986581286-vian', 'osc-fetrace-sintratel', '2304400', 'Vianey Martins', 'Sintratel', 'Advogado', '85 98658-1286', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r035', 1, 'tel-85986011208-naom', 'inst-ufc-reitoria', '2304400', 'Naomi Ferreira', 'UFC', 'Estudante / Presidente do Projeto', '85 98601-1208', NULL, 'naomi_ferreira / migs_ufc', 'Fortaleza', NULL),
  ('sheet_2026_r036', 1, 'tel-85986822547-anto', NULL, '2304400', 'Antonio Carlos Campelo Costa Junior', 'IAB-CE / Instituto de Estudos Urbanos', 'Superintendente', '85 98682-2547', NULL, 'campelo.costa', 'Fortaleza', NULL),
  ('sheet_2026_r037', 1, 'tel-85988916560-miri', NULL, '2303709', 'Mirislandiu Salmito', NULL, 'Agente de Trânsito', '85 98891-6560', NULL, 'mirissalmito', 'Caucaia', NULL),
  ('sheet_2026_r037', 2, 'tel-8533001518-erci', NULL, '2304400', 'Erciston', NULL, 'Presidente do Sindfort - Agente de Trânsito', '85 3300-1518', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r039', 1, 'tel-61983456400-anal', NULL, NULL, 'Analu Fernades', 'UnB', NULL, '61 98345-6400', NULL, 'facebookanalufernandes', 'Brasília', NULL),
  ('sheet_2026_r040', 1, 'tel-61998384553-gust', 'inst-santa-casa-sobral', '2312908', 'Gustavo Lima', 'Santa Casa de Sobral', 'Relações Institucionais', '61 99838-4553', NULL, NULL, 'Sobral', NULL),
  ('sheet_2026_r041', 1, 'tel-61996743948-thal', NULL, NULL, 'Thalys Freite', 'Resdal', 'Pesquisador', '61 99674-3948', NULL, NULL, NULL, NULL),
  ('sheet_2026_r042', 1, 'tel-61999024110-garc', NULL, '2312908', 'Garcez', 'Sobral', 'Dono', '61 99902-4110', NULL, NULL, NULL, NULL),
  ('sheet_2026_r043', 1, 'tel-85989021456-gilb', NULL, '2301000', 'Gilberto Nogueira', 'CT Zion', 'Diretor', '85 98902-1456', NULL, 'prgilbertonogueira', 'Aquiraz', NULL),
  ('sheet_2026_r043', 2, 'tel-85989341714-fern', NULL, '2301000', 'Fernando Xajo', 'CT Passo a Passo', 'Presidente', '85 98934-1714', NULL, NULL, 'Aquiraz', NULL),
  ('sheet_2026_r045', 1, 'tel-61999590074-mari', NULL, NULL, 'MARINEUSA', 'ACADEMIA VITORINO', NULL, '61 999590074', NULL, NULL, NULL, NULL),
  ('sheet_2026_r046', 1, 'tel-8599993913-tati', NULL, '2304400', 'Tatiana Vasques', 'PRF/CE', 'Presidente', '85 99993913', NULL, 'sindprfce', 'Fortaleza', NULL),
  ('sheet_2026_r046', 2, 'tel-85988695113-gilb', NULL, '2304400', 'Gilberto Conrado', 'PRF/CE', 'Vice-Presidente', '8598869-5113', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r048', 1, 'tel-61992290609-lore', NULL, NULL, 'Lorena Batista', 'CMCUM', 'Secretária Executiva CMDM', '61 99229-0609', NULL, NULL, NULL, NULL),
  ('sheet_2026_r049', 1, 'tel-85987697585-elin', NULL, '2304400', 'Elinete Torres', 'Creci/CE', 'Diretora Suplente', '85 98769-7585', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r050', 1, 'calebe-casa-do-menor', 'osc-casa-menor-fortaleza', '2304400', 'Calebe de Assisis Fernandes', 'Casa do Menor São Miguel Arcanjo', NULL, '61 992844229', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r051', 1, 'tel-53981621675-mara', NULL, NULL, 'Mara Beatriz', 'FASUBRA', 'PELOTAS/RS', '53 981621675', NULL, 'fasubrasindical', NULL, NULL),
  ('sheet_2026_r052', 1, 'tel-85986095345-gils', 'inst-santa-casa-fortaleza', '2304400', 'Gilson Aragão', 'Santa Casa de Fortaleza', 'Assessor', '85 986095345', NULL, 'gilsonfilhoaragao', 'Fortaleza', NULL),
  ('sheet_2026_r053', 1, 'nm-carla-egydio-fundacao-itau', NULL, NULL, 'Carla Egydio', 'Fundação Itaú', 'Cordenadora', NULL, NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r053', 2, 'tel-11976687354-carl', NULL, NULL, 'Carlos Moraes', 'Fundação Itaú', 'Advogacy', '(11) 976687354', NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r055', 1, 'tel-85991064788-eral', NULL, '2304400', 'Eraldo Noronha', 'Voar - (osc)', 'Diretor', '85 99106-4788', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r056', 1, 'tel-61995482310-andr', NULL, NULL, 'André Carvalho', 'Universidade de Lisboa', 'PESQUISADOR', '61 99548-2310', NULL, NULL, NULL, NULL),
  ('sheet_2026_r057', 1, 'tel-11981969750-thia', NULL, NULL, 'Thiago Marcílio', 'Centro IA UJP', NULL, '11 981969750', NULL, NULL, NULL, NULL),
  ('sheet_2026_r058', 1, 'tel-16992527721-ligi', NULL, NULL, 'Ligia Morais', 'Instituto Alana', 'Analista de Relgov', '1699252-7721', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r059', 1, 'tel-7991911234-domi', NULL, '2304905', 'Domingos Pascoal Mello', NULL, NULL, '79 91911234', NULL, 'domingospascoal', 'Groaíras/CE', NULL),
  ('sheet_2026_r060', 1, 'tel-85981701976-adri', 'prefeitura-2301208', '2301208', 'Adriano Bento', 'Prefeitura', 'secretário', '85 981701976', NULL, 'adrianobentoadv', 'Ceará', NULL),
  ('sheet_2026_r061', 1, 'tel-85997485454-klap', NULL, '2304400', 'Klap Fardamentos', NULL, NULL, '85 997485454', 'klafard@gmail.com', NULL, 'Fortaleza', NULL),
  ('sheet_2026_r062', 1, 'tel-85981018458-luca', 'inst-unilab-redencao', '2311603', 'Lucas Luz', 'UNILAB', 'Pró-Reitor', '85 981018458', NULL, 'lucas.luz.luz', 'Redenção/CE', NULL),
  ('sheet_2026_r063', 1, 'tel-12992325506-frei', 'inst-santa-casa-sobral', '2312908', 'Frei Bartolomeu', 'Santa Casa de Misericórdia de Sobral', 'Diretor', '12 992325506', NULL, NULL, NULL, NULL),
  ('sheet_2026_r064', 1, 'nm-marcos-almeida-', NULL, NULL, 'Marcos Almeida', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('sheet_2026_r065', 1, 'tel-61996931740-regi', NULL, NULL, 'Regise Jordão', 'VIVO', 'Especialista', '61 996931740', NULL, 'regife.jordao', NULL, NULL),
  ('sheet_2026_r066', 1, 'nm-evaristo-magalhaes-maia-mdb', 'prefeitura-2306009', '2306009', 'Evaristo Magalhães Maia', 'MDB', 'Vice- Prefeito', NULL, NULL, NULL, 'Iracema, CE.', NULL),
  ('sheet_2026_r067', 1, 'nm-dalila-costa-e-relgoo-consultoria', NULL, NULL, 'Dalila Costa', 'E-RelGoo consultoria', 'Consultora', NULL, NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r069', 1, 'tel-85996125390-aniz', 'osc-apeoc', '2304400', 'Anízio Neto', 'APEOC', 'Presidente', '85 99612-5390', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r069', 2, 'tel-61981347677-serg', 'osc-apeoc', NULL, 'Sérgio Afonso', 'APEOC', 'Comandante', '61981347677', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r071', 1, 'tel-88999421216-cris', 'osc-conacs-ce', '2313401', 'Cristiane Eleutério Freire', 'ACE', 'Presidente', '88 99942-1216', NULL, 'cris-eleuterio', 'Tianguá/CE', NULL),
  ('sheet_2026_r072', 1, 'tel-85989635497-pedr', NULL, '2304400', 'Pedro Silvino', NULL, 'GARI', '85 98963-5497', NULL, NULL, 'Fortaleza', 'Marinete atendeu -'),
  ('sheet_2026_r073', 1, 'tel-11943502394-serg', NULL, NULL, 'Sérgio Leitão', 'Instituto Escolhas', 'Diretor', '11 94350-2394', NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r074', 1, 'tel-85999179856-sama', 'inst-cbmce', '2304400', 'Samara Dantas', 'CBM Ceará', 'Capitã Assessoria Parlamentar', '85 99917-9856', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r074', 2, 'tel-85999581391-davi', 'inst-cbmce', '2304400', 'Davi Teixeira', 'CBM Ceará', 'Capitão Assessoria Parlamentar', '85 99958-1391', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r076', 1, 'tel-11967439951-karo', NULL, NULL, 'Karolina Carvalho', 'Analista', NULL, '11 96743-9951', NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r077', 1, 'tel-31997961246-fabi', NULL, NULL, 'Fabiano Gomes', 'SAMU-MG', 'Diretor', '31 99796-1246', NULL, 'fabianorafaelgomes', 'MG', NULL),
  ('sheet_2026_r078', 1, 'tel-11925743664-jure', NULL, NULL, 'Jurema Perroti', 'Datafolha', 'Pesquisadora', '11 92574-3664', NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r079', 1, 'tel-11985969750-thia', NULL, NULL, 'Thiago Marcílio', 'Centro de IA da USP', 'Pesquisador', '11 98596-9750', 'tgm-marcilio@gmail.com', NULL, 'São Paulo', NULL),
  ('sheet_2026_r080', 1, 'tel-61983344511-dali', NULL, NULL, 'Dalila Costa', 'E-RelGov Consultoria', 'Consultora', '61 98334-4511', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r081', 1, 'tel-61991653346-paul', NULL, NULL, 'Paulino Motter', 'ASPAR / STF', 'Assessor', '61 99165-3346', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r082', 1, 'tel-61996085816-linc', NULL, NULL, 'Lincoln Silva', NULL, 'Gestor', '61 99608-5816', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r082', 2, 'tel-61996126003-tiag', NULL, NULL, 'Tiago Falqueiro', 'DSC Lab', 'Diretor', '61 99612-6003', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r082', 3, 'tel-61999850144-cari', NULL, NULL, 'Carine Silva', 'Polijetro', 'Sócia', '61 99985-0144', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r085', 1, 'tel-85987519863-fran', NULL, '2304400', 'Francisco Antonio (Prof Tony)', 'SME', 'Professor', '85 98751-9863', NULL, 'tonymovuimentosociais', 'Fortaleza', NULL),
  ('sheet_2026_r085', 2, 'tel-85999072554-ana', NULL, '2302107', 'Ana Claudia', 'SEDUC Ceará - Fórum EJA Ceará', 'Professora', '85 99907-2554', NULL, 'claudinhassesaeducadora', 'Baturité', NULL),
  ('sheet_2026_r087', 1, 'tel-85981701976-adri', 'prefeitura-2301208', '2301208', 'Adriano Bento', 'Advogado', 'Pré-candidato a prefeito em aracoiaba', '85 98170-1976', NULL, NULL, 'Ceará', NULL),
  ('sheet_2026_r088', 1, 'tel-81998604714-andr', NULL, NULL, 'André Lucas Fernandes', 'Iprec - Instituto de Pesquisa em Direito e Tecnologia', 'Diretor', '81 99860-4714', NULL, 'andrefernandes_', 'Recife', NULL),
  ('sheet_2026_r089', 1, 'tel-61984402538-dany', NULL, NULL, 'Danyelle Passos M Mota', 'Comissão de aprovados CPNU 1', 'Tecnologista Ministério da Saúde', '61 98440-2538', NULL, 'tecnologistascnu', 'Brasília', NULL),
  ('sheet_2026_r090', 1, 'tel-71987862177-pedr', NULL, NULL, 'Pedro Diogo', 'LAPIN', 'Coordenador de Pesquisa', '71 98786-2177', NULL, 'carvalho_pedro', 'Brasília', NULL),
  ('sheet_2026_r091', 1, 'tel-61996056655-ales', NULL, NULL, 'Alessandro Cardoso', 'Renova Enfermagem', 'Técnico Enfermagem', '61 99605-6655', NULL, NULL, 'Gama', NULL),
  ('sheet_2026_r091', 2, 'tel-85996104215-wlad', 'inst-coren-ce', '2304400', 'Wladia Medeiros', 'COREN Ceará', 'Enfermeira', '85 99610-4215', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r093', 1, 'tel-85988526360-raim', 'osc-aface-cultura', '2304400', 'Raimundo da Costa', 'AFACE', 'Tesoureiro', '85 98852-6360', NULL, NULL, 'Fortaleza', 'Encaminhamento feito'),
  ('sheet_2026_r093', 2, 'tel-85988500006-giza', 'osc-aface-cultura', '2304400', 'Giza Diógenes', 'AFACE', 'Presidenta', '85 98850-0006', NULL, 'redefestivaisceara', 'Fortaleza', NULL),
  ('sheet_2026_r095', 1, 'tel-85996125390-aniz', 'osc-apeoc', '2304400', 'Anízio Melo', 'APEOC - FNNE', 'Presidente', '85 99612-5390', NULL, 'professoranizio', 'Fortaleza', NULL),
  ('sheet_2026_r095', 2, 'tel-85998554724-caio', 'osc-apeoc', '2304400', 'Caio Melo', 'APEOC', 'Comunicação', '85 99855-4724', NULL, 'caiolucasmelo', 'Fortaleza', NULL),
  ('sheet_2026_r095', 3, 'tel-88981034225-caua', NULL, '2304400', 'Cauan Dantas', 'Parajados', 'Dirigente', '88 98103-4225', NULL, 'coantas_17', 'Fortaleza', NULL),
  ('sheet_2026_r098', 1, 'nm-ahmed-shehad-instituto-brasil-pal', NULL, NULL, 'Ahmed Shehad', 'Instituto Brasil-Palestina', NULL, NULL, NULL, NULL, NULL, NULL),
  ('sheet_2026_r099', 1, 'tel-85997587223-ange', 'inst-ufc-reitoria', '2304400', 'Angela Pinheiro', 'UFC - AOCA (Articulação de apoio a criança e adolescente orfã da covid-19)', 'Professora', '85 99758-7223', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r100', 1, 'tel-85985651881-dini', NULL, '2304400', 'Diniz Gurgel de Magalhães', NULL, NULL, '85 98565-1881', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r100', 2, 'tel-85988957498-mari', NULL, '2304400', 'Maria Evanira Gurgel', NULL, NULL, '85 98895-7498', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r102', 1, 'tel-85996817854-ceza', 'inst-ifce-reitoria', '2304400', 'Cezar Amario', 'Sindsifce', 'Coordenador Geral', '85 99681-7854', NULL, 'cezar.amario', 'Fortaleza', NULL),
  ('sheet_2026_r102', 2, 'tel-85988431893-lidi', 'inst-ifce-reitoria', '2304400', 'Lidia Farias', 'Sindsifce', 'Coordenadora Geral', '85 98843-1893', NULL, 'lidia-farias', 'Fortaleza', NULL),
  ('sheet_2026_r102', 3, 'tel-85996168982-barb', 'inst-ifce-reitoria', '2304400', 'Barbara Marques', 'Sindsifce', 'Jurídico', '85 99616-8982', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r105', 1, 'tel-85996005654-jose', NULL, '2304400', 'José Ademir da Costa', 'Sigabam Fortaleza', 'Garçom', '85 99600-5654', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r106', 1, 'tel-88999646576-adel', NULL, '2308609', 'Adelino Paté', NULL, 'Poeta', '88 99964-6576', NULL, NULL, 'Monsenhor Tabosa', NULL),
  ('sheet_2026_r107', 1, 'tel-85987574117-dani', 'inst-ifce-reitoria', NULL, 'Daniel Castro', 'IFCE', 'Assessor', '85 98757-4117', NULL, NULL, 'Ceará', NULL),
  ('sheet_2026_r107', 2, 'tel-85999986485-wall', 'inst-ifce-reitoria', NULL, 'Wally Menezes', 'IFCE', 'Reitor', '85 99998-6485', NULL, NULL, 'Ceará', NULL),
  ('sheet_2026_r109', 1, 'tel-11991231007-jose', NULL, NULL, 'José da Silva', 'IBGE', 'Chefe Nacional Comunicação', '11 99123-1007', 'comunicação@ibge.gov.br', NULL, 'Rio', NULL),
  ('sheet_2026_r110', 1, 'tel-85996802604-wesl', NULL, '2304400', 'Wesley Diógenes', 'REDE', 'Relgov', '85 99680-2604', NULL, 'w3ly.diogenes', 'Fortaleza', NULL),
  ('sheet_2026_r111', 1, 'nm-ailton-sampaio-', NULL, '2305902', 'Ailton Sampaio', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('sheet_2026_r111', 2, 'tel-88997858944-ze', NULL, '2305902', 'Zé Carlos', 'Vereador', 'Ipueiras', '88 99785-8944', NULL, 'zécarlossjps', 'Ipueiras', NULL),
  ('sheet_2026_r111', 3, 'tel-88982171501-aman', 'prefeitura-2305902', '2305902', 'Amanda Elias', 'Prefeitura', 'Primeira dama', '88 98217-1501', NULL, '_amanda_elias', 'Ipueiras', NULL),
  ('sheet_2026_r111', 4, 'tel-88981675806-rosa', NULL, '2305902', 'Rosane Martins Mourão', 'Câmara Municipal', 'Vereadora', '88 98167-5806', NULL, 'rosannedasaude', 'Ipueiras', NULL),
  ('sheet_2026_r111', 5, 'tel-88981042012-judi', NULL, '2305902', 'Judite Martins', 'Câmara Municipal', 'Vereadora', '88 98104-2012', 'juditemoreira2008@gmail.com', NULL, 'Ipueiras', NULL),
  ('sheet_2026_r111', 6, 'tel-88981355944-juni', 'prefeitura-2305902', '2305902', 'Júnior do Titico', 'Prefeitura', 'Prefeito', '88 98135-5944', NULL, NULL, 'Ipueiras', NULL),
  ('sheet_2026_r111', 7, 'tel-85998187532-gabr', NULL, '2305902', 'Gabriel do Titico', 'Câmara Municipal', 'Vereador', '85 99818-7532', NULL, 'gabrieldotitico', 'Ipueiras', NULL),
  ('sheet_2026_r111', 8, 'tel-88981758096-rena', NULL, '2305902', 'Renato', 'Câmara Municipal', 'Vereador', '88 98175-8096', NULL, NULL, 'Ipueiras', NULL),
  ('sheet_2026_r111', 9, 'tel-88981291502-luqu', 'prefeitura-2305902', '2305902', 'Luquinha', 'Vice Prefeito', 'Vice Prefeito', '88 98129-1502', NULL, NULL, 'Gois', NULL),
  ('sheet_2026_r111', 10, 'tel-88999087481-jose', NULL, '2305902', 'José Sérgio', 'Câmara Municipal', 'Presidente - Vereador', '88 99908-7481', NULL, 'jsaluflima', 'Ipezinto', NULL),
  ('sheet_2026_r111', 11, 'tel-88981892066-erna', NULL, '2304657', 'Ernaldo', 'Câmara Municipal', 'Vereador', '88 98189-2066', NULL, NULL, 'Nova Graça', NULL),
  ('sheet_2026_r122', 1, 'tel-61991302132-anna', NULL, NULL, 'Anna Patrícia de Pinho Silva', NULL, 'Advogada / Ativista', '61 99130-2132', NULL, 'dicabetica_', 'Brasília', NULL),
  ('sheet_2026_r123', 1, 'tel-11991612859-juli', NULL, NULL, 'Juliano Cappi', 'CGI.br', 'Relgov', '11 99161-2859', NULL, NULL, 'SP', NULL),
  ('sheet_2026_r123', 2, 'tel-61988648000-feli', NULL, NULL, 'Felipe', 'Foco', 'Sócio', '61 98864-8000', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r125', 1, 'tel-61984481417-brun', NULL, NULL, 'Bruno', 'EssentJus', 'Agente de expansão', '61 98448-1417', NULL, NULL, NULL, NULL),
  ('sheet_2026_r126', 1, 'tel-11925743664-jure', NULL, NULL, 'Jurema Perroti', 'Datafolha', 'Pesquisadora', '11 92574-3664', NULL, NULL, 'São Paulo', NULL),
  ('sheet_2026_r127', 1, 'calebe-casa-do-menor', 'osc-casa-menor-fortaleza', '2304400', 'Calebe', 'Casa do Menor São Miguel Arcanjo', 'Representantes', '61 99284-4229', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r127', 2, 'tel-21997346906-luci', 'osc-casa-menor-fortaleza', '2304400', 'Lucinha', 'Casa do Menor São Miguel Arcanjo', 'Presidenta', '21 99734-6906', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r127', 3, 'tel-21999336305-rena', 'osc-casa-menor-fortaleza', '2304400', 'Renata', 'Casa do Menor São Miguel Arcanjo', 'Representantes', '21 99933-6305', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r130', 1, 'tel-8588258915-laur', NULL, '2304400', 'Lauro Diniz Peixoto', 'Eleitor', NULL, '85 88258915', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r131', 1, 'tel-85988280509-criz', NULL, '2304400', 'Crizeuda Freire (INSS)', 'INSS', 'Assistente Social', '85 988280509', 'crizeudafreire@gmail.com', NULL, 'Fortaleza', NULL),
  ('sheet_2026_r132', 1, 'tel-61981878213-jane', NULL, NULL, 'Jane Matos', 'Wellington Dias', NULL, '61 98187-8213', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r133', 1, 'tel-61996623797-ana', 'osc-pacto-contra-fome', NULL, 'Ana Luiza A.', 'Pacto Contra a Fome', 'Analista', '61 99662-3797', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r133', 2, 'tel-61981557503-keyl', 'osc-pacto-contra-fome', NULL, 'Keyla Miziara', 'Pacto Contra a Fome', 'Analista', '61 98155-7503', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r135', 1, 'tel-38997243101-beth', NULL, NULL, 'Bethânia Soares Pina', 'UNB / FGV', 'Estudante', '38 99724-3101', NULL, 'beth_sare', 'Brasília', NULL),
  ('sheet_2026_r136', 1, 'tel-85988059909-ales', 'osc-sindfarmaceuticos-ce', '2304400', 'Alessandro Simões', 'Sind. dos Farmaceuticos do Ceará', 'Vice-presidente', '85 98805-9909', NULL, 'alessandrosimoes_', 'Fortaleza', NULL),
  ('sheet_2026_r137', 1, 'tel-61996623997-ana', 'osc-pacto-contra-fome', NULL, 'Ana Luisa Alvarenga', 'Pacto Contra a Fome', 'Advogada', '61 99662-3997', NULL, 'analuasant', 'Brasília', NULL),
  ('sheet_2026_r137', 2, 'tel-61981557503-keyl', 'osc-pacto-contra-fome', NULL, 'Keyla Miziara', 'Arko Advice', 'Analista', '61 98155-7503', NULL, 'Knayaramiziara', 'Brasília', NULL),
  ('sheet_2026_r139', 1, 'tel-85996209830-luca', 'inst-cau-ce', '2304400', 'Lucas Rozzoline', 'CAU-CE', 'Arquiteto', '85 99620-9830', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r140', 1, 'tel-61983344511-dali', NULL, NULL, 'Dalila Costa', 'E-RelGov Consultoria', 'Consultora', '61 98334-4511', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r141', 1, 'tel-61985149406-phel', NULL, NULL, 'Phelipe Sales / Geovana', 'Otimistas Consultoria', 'Representantes', '61 98514-9406', 'otimistaconsultoria@gmail.com', NULL, 'Brasília', NULL),
  ('sheet_2026_r142', 1, 'tel-85999982564-sami', 'inst-dpge-ce', NULL, 'Samia Farias', 'Defensora do Ceará', 'Defensora Geral', '85 99998-2564', NULL, 'samiacfarias', NULL, NULL),
  ('sheet_2026_r142', 2, 'tel-85999443644-cami', 'inst-dpge-ce', NULL, 'Camile Vieira', 'Defensora do Ceará', 'Assessora de Relacionamento Institucional', '85 99944-3644', NULL, 'camilinhavnm', NULL, NULL),
  ('sheet_2026_r144', 1, 'tel-61982077550-luan', NULL, NULL, 'Luan', 'Senado', NULL, '61 98207-7550', NULL, NULL, NULL, NULL),
  ('sheet_2026_r145', 1, 'tel-61993378022-raul', NULL, NULL, 'Raul Souza', 'Senador Jorge Kajuru', 'Subchefe de gabinete', '61 99337-8022', NULL, NULL, NULL, NULL),
  ('sheet_2026_r145', 2, 'tel-61993299046-lian', NULL, NULL, 'Liana Souza', 'Senador Jorge Kajuru', 'Assessora Legislativa', '61 99329-9046', NULL, NULL, NULL, NULL),
  ('sheet_2026_r145', 3, 'tel-16981597803-luma', NULL, NULL, 'Luma Paschoalato', 'Senador Jorge Kajuru', 'Assessora Legislativa', '16 98159-7803', NULL, NULL, NULL, NULL),
  ('sheet_2026_r148', 1, 'tel-41992070072-herr', 'osc-andes-sn', NULL, 'Herrman Muller', 'ANDES', '2º secretário', '41 99207-0072', NULL, NULL, 'Curitiba/PR', NULL),
  ('sheet_2026_r148', 2, 'tel-83988994284-tass', 'osc-andes-sn', NULL, 'Tássio Júlio', 'ANDES', 'Docente', '83 98899-4284', NULL, NULL, 'Corumbá/MS', NULL),
  ('sheet_2026_r148', 3, 'tel-97981027012-gils', 'osc-andes-sn', NULL, 'Gilse Elisa Rodrigues', 'ANDES', 'Comissão Nacional de Mobilização', '97 98102-7012', NULL, NULL, 'Benjamim Constantino (AM)', NULL),
  ('sheet_2026_r148', 4, 'tel-11998287017-rena', 'osc-andes-sn', NULL, 'Renato José', 'ANDES', 'Docente', '11 99828-7017', NULL, NULL, 'Santana do Livramento RN', NULL),
  ('sheet_2026_r148', 5, 'tel-85996174116-euza', 'osc-andes-sn', '2304400', 'Euza Raquel', 'ANDES', 'Coordenação Política', '85 99617-4116', NULL, NULL, 'Fortaleza', NULL),
  ('sheet_2026_r153', 1, 'tel-61998384553-gust', 'inst-santa-casa-sobral', '2312908', 'Gustavo / Marina', 'Santa Casa de Sobral', 'Rel. Institucionais', '61 99838-4553', NULL, 'Frei Bartolomeu (17) 99701-0763', 'Sobral', NULL),
  ('sheet_2026_r154', 1, 'tel-61997030903-osva', NULL, NULL, 'Osvaldo Neto', 'TJDFT', 'Oficial de Justiça', '61 99703-0903', NULL, NULL, NULL, NULL),
  ('sheet_2026_r155', 1, 'tel-88992906416-rodr', NULL, NULL, 'Rodrigo Marcelino Andrade', 'Frente Parlamentar Mista Ambientalista', 'Assessor Técnico Legislativo', '(88) 99290-6416', NULL, NULL, 'Brasília', NULL),
  ('sheet_2026_r156', 1, 'tel-85991187740-vice', 'prefeitura-2310704', '2310704', 'Vicente do Zuza', 'Prefeito de Pentecoste', 'Prefeito', '85 99118-7740', NULL, 'vicentedozuza', 'Pentecoste', NULL),
  ('sheet_2026_r156', 2, 'tel-85988306636-vict', 'prefeitura-2310704', '2310704', 'Victor Silva', 'Prefeitura de Pentecoste', 'Secretário', '85 98830-6636', NULL, 'victorpsilva', 'Pentecoste', NULL),
  ('sheet_2026_r156', 3, 'tel-85989554040-vice', 'prefeitura-2310704', '2310704', 'Vicente Júnior', 'Prefeitura de Pentecoste', 'Secretário de Governo', '85 98955-4040', NULL, NULL, 'Pentecoste', NULL),
  ('sheet_2026_r159', 1, 'tel-21998999120-cris', NULL, NULL, 'Cristina V. Gomes', 'CP2', 'Assis. De Aluno', '21 99899-9120', NULL, NULL, 'RJ', NULL),
  ('sheet_2026_r159', 2, 'tel-94991775247-robs', NULL, NULL, 'Robson Silva', 'IFPA', 'Assis. De Aluno', '94 99177-5247', NULL, NULL, 'Pará', NULL),
  ('sheet_2026_r161', 1, 'tel-88998157292-fran', NULL, '2301851', 'Franscisco Romaro de Lima', 'Vereador', 'Banabuiú', '88 99815-7292', NULL, 'verromariolima', 'Banabuiú', NULL),
  ('sheet_2026_r161', 2, 'tel-88981427472-clar', NULL, '2301851', 'Clarice F. Maciel', 'Vereadora', 'Banabuiú', '88 98142-7472', NULL, 'clariceferreira', 'Banabuiú', NULL)
) AS v(skey, pos, ckey, stk_slug, mun_ibge, aname, org, role_t, phone, email, social, loc_raw, obs)
JOIN presence_records pr ON pr.external_sheet_key = v.skey
LEFT JOIN cabinet_contacts cc ON cc.contact_key = v.ckey
LEFT JOIN stakeholders s ON s.stakeholder_slug = v.stk_slug
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = v.mun_ibge
ON CONFLICT (presence_id, position_order) DO UPDATE SET
  contact_id = EXCLUDED.contact_id,
  stakeholder_id = EXCLUDED.stakeholder_id,
  municipality_id = EXCLUDED.municipality_id,
  municipality_ibge = EXCLUDED.municipality_ibge,
  attendee_name = EXCLUDED.attendee_name,
  organization_name = EXCLUDED.organization_name,
  role_title = EXCLUDED.role_title,
  phone = EXCLUDED.phone,
  email = EXCLUDED.email,
  social_handle = EXCLUDED.social_handle,
  locality_raw = EXCLUDED.locality_raw,
  observations = EXCLUDED.observations;


-- ── 9. Demandas Reais Originadas nos Atendimentos Presenciais 2025–2026 (demands) ────────
INSERT INTO demands (
  external_demand_key, presence_id, title, requester_name, requester_contact,
  description, category, sector, demand_type, status, priority, urgency, importance,
  protocol_number, notes, stakeholder_id, municipality_id, municipality_ibge,
  mandate_cycle, created_at, updated_at
)
SELECT
  v.dkey, pr.id, v.title, v.req_name, v.req_contact,
  v.descr, v.cat, v.sec, v.dtype, v.st, v.prio, v.urg, v.imp,
  v.proto, v.notes, s.id, cm.id, cm.ibge_code,
  v.mcycle, v.created_ts, now()
FROM (VALUES
  ('dem_sheet_2025_r004', 'sheet_2025_r004', 'Pl 229/2023 desapensar o Pl do Bismark aposentadoria Especial Insalubridade', 'Francisco Xavier (AACEMB - SINDRA CSE)', '85 99668-3402', 'Pl 229/2023 desapensar o Pl do Bismark aposentadoria Especial Insalubridade', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 229/2023', 'Marinete', 'osc-conacs-ce', '2302107', 'camara_3_2023_2027', '2025-09-01'::timestamptz),
  ('dem_sheet_2025_r009', 'sheet_2025_r009', 'Emenda Parlamentar -Emenda Custeio saúde', 'Manoel Deodato (Prefeitura de Canidé)', '85 98128-6561', 'Emenda Parlamentar -Emenda Custeio saúde', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'prefeitura-2302800', '2302800', 'camara_3_2023_2027', '2025-09-01'::timestamptz),
  ('dem_sheet_2025_r010', 'sheet_2025_r010', 'Emenda Parlamentar — prefeitura Itatira', 'Daniel Bie (prefeitura Itatira)', '85 981585758', 'Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'prefeitura-2306603', '2306603', 'camara_3_2023_2027', '2025-09-01'::timestamptz),
  ('dem_sheet_2025_r017', 'sheet_2025_r017', 'IFCE - emenda umirim (auxílios) prioridade para alimentação - Interprete de Libras - emenda para creche', 'Marcel Mendonça (IFCE - Reitoria)', '88 997012527', 'IFCE - emenda umirim (auxílios) prioridade para alimentação - Interprete de Libras - emenda para creche', 'educacao', 'educacao', 'pedido_emenda', 'em_andamento', 'alta', 'alta', 'estrategica', NULL, 'Afonso/Nágela', 'inst-ifce-reitoria', '2304400', 'camara_3_2023_2027', '2025-02-13'::timestamptz),
  ('dem_sheet_2025_r020', 'sheet_2025_r020', 'Veto Zika Vírus', 'Luciana Arrais (UNIZIKA)', '85 992926612', 'Veto Zika Vírus', 'saude', 'saude', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Afonso', 'osc-unizika', '2304400', 'camara_3_2023_2027', '2025-02-19'::timestamptz),
  ('dem_sheet_2025_r022', 'sheet_2025_r022', 'Política Nacional de cães deserviço e alguma ajuda ao Projeto', 'Nilmar (Mov. De Pessoas com Deficiência)', '85 988148284', 'Política Nacional de cães deserviço e alguma ajuda ao Projeto', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', NULL, NULL, NULL, '2304400', 'camara_3_2023_2027', '2025-02-20'::timestamptz),
  ('dem_sheet_2025_r023', 'sheet_2025_r023', 'Emenda Parlamentar — ONG Desafio Nova Vida', 'Maria Elizandra (ONG Desafio Nova Vida)', '85 986045555', 'Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'osc-desafio-nova-vida', '2304400', 'camara_3_2023_2027', '2025-03-17'::timestamptz),
  ('dem_sheet_2025_r025', 'sheet_2025_r025', 'Aprovar a LOA', 'Alrineide Pereira (UFC (SINTUFCE))', '85 996249996', 'Aprovar a LOA', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Marinete (encaminhado pra Nágela)', 'inst-ufc-reitoria', '2304400', 'camara_3_2023_2027', '2025-03-18'::timestamptz),
  ('dem_sheet_2025_r026', 'sheet_2025_r026', 'Solicitação de Emenda Parlamentar — UFC', 'Rita de Cássia (UFC)', '85 988153637', 'Solicitação de Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete (encaminhado pra Nágela)', 'inst-ufc-reitoria', '2304400', 'camara_3_2023_2027', '2025-03-18'::timestamptz),
  ('dem_sheet_2025_r028', 'sheet_2025_r028', 'Emendas voltadas para o Hospital Maternidade São Vicente de Paulo', 'Joanes Sampaio', '88 981194500', 'Emendas voltadas para o Hospital Maternidade São Vicente de Paulo', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-hosp-sao-vicente-barbalha', '2301901', 'camara_3_2023_2027', '2025-03-19'::timestamptz),
  ('dem_sheet_2025_r029', 'sheet_2025_r029', 'Articular recurso para o Ceará, Projeto de Esporte', 'Renezito', '85 88777096', 'Articular recurso para o Ceará, Projeto de Esporte', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, NULL, NULL, 'camara_3_2023_2027', '2025-03-20'::timestamptz),
  ('dem_sheet_2025_r030', 'sheet_2025_r030', 'Apoio ao PL nº 1.324/2022', 'Antônio Claudio (COTRALP)', '85 991696367', 'Apoio ao PL nº 1.324/2022', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 1324/2022', 'Afonso', 'osc-cotralp', '2309607', 'camara_3_2023_2027', '2025-03-20'::timestamptz),
  ('dem_sheet_2025_r034', 'sheet_2025_r034', 'Apoia as emendas 123, 207 e 270 - MP 1286/24 - quer falar com a deputada', 'Kennedy Vasconcelos (UFC/ ENGARQUIFE)', '88 998623700', 'Apoia as emendas 123, 207 e 270 - MP 1286/24 - quer falar com a deputada', 'direitos_humanos', 'direitos_humanos', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', 'MP 1286/2024', NULL, 'inst-ufc-reitoria', NULL, 'camara_3_2023_2027', '2025-04-01'::timestamptz),
  ('dem_sheet_2025_r038', 'sheet_2025_r038', 'Emendas Orçamentárias 2026', 'Ana Clara Cavalcante (Embrapa)', '88 999215898', 'Emendas Orçamentárias 2026', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-embrapa-sobral', '2312908', 'camara_3_2023_2027', '2025-08-13'::timestamptz),
  ('dem_sheet_2025_r039', 'sheet_2025_r039', 'Pleitos para Hospital da Maternidade Santa Luzia', 'Irmã Patricia', '85 997123828', 'Pleitos para Hospital da Maternidade Santa Luzia', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-hosp-santa-luzia-aracati', '2301109', 'camara_3_2023_2027', '2025-08-13'::timestamptz),
  ('dem_sheet_2025_r042', 'sheet_2025_r042', 'Emenda Parlamentar — Tianguá', 'Alex Nunes', '88 998056000', 'Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'prefeitura-2313401', '2313401', 'camara_3_2023_2027', '2025-04-09'::timestamptz),
  ('dem_sheet_2025_r044', 'sheet_2025_r044', 'Emendas casa Menor em Fortaleza', 'Lúcia Cardoso (Casa do Menor)', '21 997136906', 'Emendas casa Menor em Fortaleza', 'mulheres_juventude', 'mulheres_juventude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Nágela/Marinete', 'osc-casa-menor-fortaleza', '2304400', 'camara_3_2023_2027', '2025-09-09'::timestamptz),
  ('dem_sheet_2025_r045', 'sheet_2025_r045', 'Apresentação de emendas Liderança PT', 'Marcelo Nascimento (Sindigás)', '85 981573410', 'Apresentação de emendas Liderança PT', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', NULL, '2304400', 'camara_3_2023_2027', '2025-09-09'::timestamptz),
  ('dem_sheet_2025_r047', 'sheet_2025_r047', 'Emenda Parlamentar — Corpo de Bombeiros Militar', 'Capitã Samara Dantas (Corpo de Bombeiros Militar)', '85 99917-9856', 'Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'inst-cbmce', '2304400', 'camara_3_2023_2027', '2025-09-16'::timestamptz),
  ('dem_sheet_2025_r048', 'sheet_2025_r048', 'Emenda Parlamentar corpo de bombeiros Militar do Ceará', 'Mário (Secretaria governo)', '85 997679310', 'Emenda Parlamentar corpo de bombeiros Militar do Ceará', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-cbmce', '2310852', 'camara_3_2023_2027', '2025-09-17'::timestamptz),
  ('dem_sheet_2025_r053', 'sheet_2025_r053', 'visita ao gabinete e pedido de ajuda de custo para alimentação', 'Geovana Rodrigues (COREG)', '88 997513168', 'visita ao gabinete e pedido de ajuda de custo para alimentação', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'osc-mova-se', '2311405', 'camara_3_2023_2027', '2025-09-30'::timestamptz),
  ('dem_sheet_2025_r059', 'sheet_2025_r059', 'Emenda Parlamentar — Associação dos Educadores Populares do Ceará', 'Milena Alves dos Santos (Associação dos Educadores Populares do Ceará)', '88 99382-1158', 'Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, NULL, '2313104', 'camara_3_2023_2027', '2025-10-01'::timestamptz),
  ('dem_sheet_2025_r061', 'sheet_2025_r061', 'Denúncia - Servidora Pública', 'Mary Anne de Lima Holanda (Sindicato mova-se)', '85 99959-7069', 'Denúncia - Servidora Pública', 'direitos_humanos', 'direitos_humanos', 'oficio_indicacao', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Falou com a Wladia', 'osc-mova-se', '2304400', 'camara_3_2023_2027', '2025-10-01'::timestamptz),
  ('dem_sheet_2025_r068', 'sheet_2025_r068', 'Anexo em ofício', 'Paulo Ricardo (LGBT)', '88 98122-1932', 'Anexo em ofício', 'infraestrutura', 'infraestrutura', 'oficio_indicacao', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Apoio Financeiro', NULL, '2311801', 'camara_3_2023_2027', '2025-10-22'::timestamptz),
  ('dem_sheet_2025_r069', 'sheet_2025_r069', 'Atualização da Lei 3999/61', 'Oldack Sucupira (Sindiodonto-CE)', '88 99920-1214', 'Atualização da Lei 3999/61', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Aprovação PL''s 765/15 e 1365/22-Senado', 'osc-sindiodonto-ce', '2304202', 'camara_3_2023_2027', '2025-10-23'::timestamptz),
  ('dem_sheet_2025_r072', 'sheet_2025_r072', 'Emenda Parlamentar tramitando - Moraca', 'Alyne Alencar (Conselho LGBT)', '89 99968-4100', 'Emenda Parlamentar tramitando - Moraca', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', NULL, '2307304', 'camara_3_2023_2027', '2025-10-23'::timestamptz),
  ('dem_sheet_2025_r074', 'sheet_2025_r074', 'Piso Farmacêutico (Relator Gastão)', 'André (Farmacêutico Sindicato)', '85 99992-5654', 'Piso Farmacêutico (Relator Gastão)', 'saude', 'saude', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Falar c/ Dep. apoio', 'osc-sindfarmaceuticos-ce', NULL, 'camara_3_2023_2027', '2025-10-28'::timestamptz),
  ('dem_sheet_2025_r077', 'sheet_2025_r077', 'Informar Deputada. Pedir audiência com Boulos para Feneauto (Afonso atendeu)', 'Ari Lima (SindCFC)', '85 99962-0714', 'Informar Deputada. Pedir audiência com Boulos para Feneauto (Afonso atendeu)', 'direitos_humanos', 'direitos_humanos', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Informar Deputada. Pedir audiência com Boulos para Feneauto (Afonso atendeu)', NULL, NULL, 'camara_3_2023_2027', '2025-10-28'::timestamptz),
  ('dem_sheet_2025_r080', 'sheet_2025_r080', 'PL 2338/2023 (Comissão de IA)', 'Fernanda Rodrigues (IRIS)', '55 99161-7672', 'PL 2338/2023 (Comissão de IA)', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 2338/2023', 'Reunião prévia antes da reunião da IA', NULL, NULL, 'camara_3_2023_2027', '2025-10-28'::timestamptz),
  ('dem_sheet_2025_r083', 'sheet_2025_r083', 'PLP 18/21 e Emenda de Bancada', 'Roberto Hugo Martins (CBMCE)', '88 99922-8094', 'PLP 18/21 e Emenda de Bancada', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', 'PLP 18/2021', 'Afonso atendeu', 'inst-cbmce', '2304400', 'camara_3_2023_2027', '2025-10-29'::timestamptz),
  ('dem_sheet_2025_r090', 'sheet_2025_r090', 'Indicação do Paulo Assunçao - processso de recredenciamento de curso Ead -no MEC', 'Jair Célio Moreira Jr e Ana Carolina Rossi (Fortaleza)', '85 98901-5650 e 85 99696-9246', 'Indicação do Paulo Assunçao - processso de recredenciamento de curso Ead -no MEC', 'educacao', 'educacao', 'oficio_indicacao', 'resolvido', 'normal', 'normal', 'alta', NULL, 'Atendido pela Marinete, encaminhado para o MEC e atendido pelo MEC', NULL, '2304400', 'camara_3_2023_2027', '2025-11-04'::timestamptz),
  ('dem_sheet_2025_r091', 'sheet_2025_r091', 'Reforma Administrativa', 'Ione Pinho (Procuradora Federal AGU)', '85 99998-6603', 'Reforma Administrativa', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', NULL, NULL, NULL, '2304400', 'camara_3_2023_2027', '2025-11-04'::timestamptz),
  ('dem_sheet_2025_r097', 'sheet_2025_r097', 'Embrapa - Visita Emenda de Bancada', 'Ana Clara R. Cavalcante (Ebrapa)', '88 99921-5898', 'Embrapa - Visita Emenda de Bancada', 'agricultura_recursos_hidricos', 'agricultura_recursos_hidricos', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', 'inst-embrapa-sobral', '2312908', 'camara_3_2023_2027', '2025-11-05'::timestamptz),
  ('dem_sheet_2025_r098', 'sheet_2025_r098', 'Recurso para cobertura de quadra de lazer no centro do município', 'Marcos Norjosa (Prefeito)', '85 99601-3000', 'Recurso para cobertura de quadra de lazer no centro do município', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', 'prefeitura-2309805', '2309805', 'camara_3_2023_2027', '2025-11-06'::timestamptz),
  ('dem_sheet_2025_r100', 'sheet_2025_r100', 'Pedido de Emenda - Jornalismo Fiocruz', 'Antonio Martins (Outras Palavras)', '11 98401-6311', 'Pedido de Emenda - Jornalismo Fiocruz', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', NULL, NULL, 'camara_3_2023_2027', '2025-11-06'::timestamptz),
  ('dem_sheet_2025_r102', 'sheet_2025_r102', 'Emendas DIEESE', 'Alexandre Ferraz (Dieese)', '61 98248-5857', 'Emendas DIEESE', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', NULL, NULL, 'camara_3_2023_2027', '2025-11-11'::timestamptz),
  ('dem_sheet_2025_r103', 'sheet_2025_r103', 'Emenda UFCA', 'Tiago Viana (PROAD/UFCA)', '88 99682-8278', 'Emenda UFCA', 'educacao', 'educacao', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', 'inst-ufca-juazeiro', '2304202', 'camara_3_2023_2027', '2025-11-12'::timestamptz),
  ('dem_sheet_2025_r108', 'sheet_2025_r108', 'Emenda Parlamentar para saúde', 'Sulamita Silva', '85 987774141', 'Emenda Parlamentar para saúde', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'prefeitura-2310704', '2310704', 'camara_3_2023_2027', '2025-11-18'::timestamptz),
  ('dem_sheet_2025_r126', 'sheet_2025_r126', 'Agenda com a Deputada para visitar o campus e solicitação de emenda parlamentar', 'Gleydson Lima (IFCE - Campus Cedro)', '85 99924-0370', 'Agenda com a Deputada para visitar o campus e solicitação de emenda parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'inst-ifce-cedro', '2303808', 'camara_3_2023_2027', '2025-12-03'::timestamptz),
  ('dem_sheet_2025_r135', 'sheet_2025_r135', 'PL 185/2024 que regulamenta a aposentadoria especial do CONACS - Confederação Nacional dos Agentes Comunitários de Saúde e Agentes de Combatte Endemias', 'Paulo Jean da Silva Moura (SINDRA CSE V)', '88 988031903', 'PL 185/2024 que regulamenta a aposentadoria especial do CONACS - Confederação Nacional dos Agentes Comunitários de Saúde e Agentes de Combatte Endemias', 'saude', 'saude', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', 'PL 185/2024', NULL, 'osc-conacs-ce', '2302404', 'camara_3_2023_2027', '2025-12-09'::timestamptz),
  ('dem_sheet_2025_r139', 'sheet_2025_r139', 'Emenda Parlamentar - Destinação de Emenda Casa do Menor São Miguel', 'Cabele de Assis Fernandes (Casa do Menor São Miguel Arcanjo)', '61 99284-4219', 'Emenda Parlamentar - Destinação de Emenda Casa do Menor São Miguel', 'mulheres_juventude', 'mulheres_juventude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', 'osc-casa-menor-fortaleza', NULL, 'camara_3_2023_2027', '2025-12-10'::timestamptz),
  ('dem_sheet_2026_r013', 'sheet_2026_r013', 'Madonina del Grappo - construída padres italianos em Cauaia - profissionalização e fortalecimento comunitário. Padre Renato fundador da casa menor. Solicita Audiência com o Mandato - Catanho', 'Renata Silva (Casa do Menor São Miguel Arcanjo)', '21 99933-6305', 'Madonina del Grappo - construída padres italianos em Cauaia - profissionalização e fortalecimento comunitário. Padre Renato fundador da casa menor. Solicita Audiência com o Mandato - Catanho', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Marinete', 'osc-casa-menor-fortaleza', '2304400', 'camara_3_2023_2027', '2026-02-03'::timestamptz),
  ('dem_sheet_2026_r016', 'sheet_2026_r016', 'PL 278/2025 - Redata - Isenção de tributo bigtechs', 'Felipe Rocha (LAPIN)', '61 99400-8934', 'PL 278/2025 - Redata - Isenção de tributo bigtechs', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 278/2025', 'Karla falou', NULL, NULL, 'camara_3_2023_2027', '2026-02-10'::timestamptz),
  ('dem_sheet_2026_r017', 'sheet_2026_r017', 'Projeto Casa Viver - Recursos Banabuiu', 'Marcílio Coelho (Prefeitura de Banabuiu)', '88 99705-3103', 'Projeto Casa Viver - Recursos Banabuiu', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', 'prefeitura-2301851', '2301851', 'camara_3_2023_2027', '2026-02-10'::timestamptz),
  ('dem_sheet_2026_r019', 'sheet_2026_r019', 'Convite Exército evento das Mulheres', 'Vanessa (Exército)', '61 99848-5577', 'Convite Exército evento das Mulheres', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Pedro atendeu', NULL, NULL, 'camara_3_2023_2027', '2026-02-19'::timestamptz),
  ('dem_sheet_2026_r021', 'sheet_2026_r021', 'Reiteração de Convite de café da manhã com a bancada feminina', 'Layene Leno (Ministério das Mulheres)', '61 99308-8195 2027-3532', 'Reiteração de Convite de café da manhã com a bancada feminina', 'infraestrutura', 'infraestrutura', 'audiencia_agenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, NULL, NULL, 'camara_3_2023_2027', '2026-02-23'::timestamptz),
  ('dem_sheet_2026_r023', 'sheet_2026_r023', 'Evento Cidades subfinanciadas - 1013 - Frente Nacional de Prefeitos', 'Beatriz Souza (FNP)', '61 98516-0105', 'Evento Cidades subfinanciadas - 1013 - Frente Nacional de Prefeitos', 'infraestrutura', 'infraestrutura', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Convite para participar do Seminário', NULL, NULL, 'camara_3_2023_2027', '2026-02-24'::timestamptz),
  ('dem_sheet_2026_r030', 'sheet_2026_r030', 'PL 447/2016 - Piso Salarial Telemarketing - FETRACE', 'Marcos Pereira (Fetrace)', '85 99952-1625', 'PL 447/2016 - Piso Salarial Telemarketing - FETRACE', 'saude', 'saude', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', 'PL 447/2016', NULL, 'osc-fetrace-sintratel', '2304400', 'camara_3_2023_2027', '2026-02-26'::timestamptz),
  ('dem_sheet_2026_r036', 'sheet_2026_r036', 'Apresentação do Instituto de Estudos Urbanos Arquiteto Cameplo Costa - Pedido de Emenda', 'Antonio Carlos Campelo Costa Junior (IAB-CE / Instituto de Estudos Urbanos)', '85 98682-2547', 'Apresentação do Instituto de Estudos Urbanos Arquiteto Cameplo Costa - Pedido de Emenda', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu', NULL, '2304400', 'camara_3_2023_2027', '2026-03-03'::timestamptz),
  ('dem_sheet_2026_r037', 'sheet_2026_r037', 'Destaque 02 - Emenda 7 à PEC 18/25 de Segurança Pública para inclusão dos agentes de trânsito', 'Mirislandiu Salmito', '85 98891-6560', 'Destaque 02 - Emenda 7 à PEC 18/25 de Segurança Pública para inclusão dos agentes de trânsito', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', 'PEC 18/2025', 'Afonso atendeu - PEC da Segurança Pública - E-mail para Líder do PT ação na CCJ', NULL, '2303709', 'camara_3_2023_2027', '2026-03-03'::timestamptz),
  ('dem_sheet_2026_r040', 'sheet_2026_r040', 'Emenda para Santa Casa de Sobral', 'Gustavo Lima (Santa Casa de Sobral)', '61 99838-4553', 'Emenda para Santa Casa de Sobral', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Emenda para Santa Casa de Sobral', 'inst-santa-casa-sobral', '2312908', 'camara_3_2023_2027', '2026-03-04'::timestamptz),
  ('dem_sheet_2026_r041', 'sheet_2026_r041', 'Pesquisadora / Senador - Resolução 1235 ONU Brasil - Plano de Segurança', 'Thalys Freite (Resdal)', '61 99674-3948', 'Pesquisadora / Senador - Resolução 1235 ONU Brasil - Plano de Segurança', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Rede de Segurança e Defesa na América Latina - Agenda ONU - Mulheres, paz e segurança - Missões de Paz / Forças Armadas', NULL, NULL, 'camara_3_2023_2027', '2026-03-04'::timestamptz),
  ('dem_sheet_2026_r043', 'sheet_2026_r043', 'Apresentação projeto apoio e acolhimento para viciado em Drogas - Pedido de Emenda 2027', 'Gilberto Nogueira (CT Zion)', '85 98902-1456', 'Apresentação projeto apoio e acolhimento para viciado em Drogas - Pedido de Emenda 2027', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete atendeu - Instituições diferentes', NULL, '2301000', 'camara_3_2023_2027', '2026-03-05'::timestamptz),
  ('dem_sheet_2026_r049', 'sheet_2026_r049', 'Convite para evento', 'Elinete Torres (Creci/CE)', '85 98769-7585', 'Convite para evento', 'infraestrutura', 'infraestrutura', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Marinete', NULL, '2304400', 'camara_3_2023_2027', '2026-03-17'::timestamptz),
  ('dem_sheet_2026_r052', 'sheet_2026_r052', 'Emendas Parlamentares -Santa Casa de Misericordia Custeio ou Investimentos', 'Gilson Aragão (Santa Casa de Fortaleza)', '85 986095345', 'Emendas Parlamentares -Santa Casa de Misericordia Custeio ou Investimentos', 'saude', 'saude', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-santa-casa-fortaleza', '2304400', 'camara_3_2023_2027', '2026-03-24'::timestamptz),
  ('dem_sheet_2026_r057', 'sheet_2026_r057', 'Solicitação de informação sobre PL 2338/23 - IA', 'Thiago Marcílio (Centro IA UJP)', '11 981969750', 'Solicitação de informação sobre PL 2338/23 - IA', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', 'PL 2338/2023', NULL, NULL, NULL, 'camara_3_2023_2027', '2026-04-01'::timestamptz),
  ('dem_sheet_2026_r058', 'sheet_2026_r058', 'Audiência Pública sobre violência de Gênero e IA - PL 2338/23 - Comissão Especial', 'Ligia Morais (Instituto Alana)', '1699252-7721', 'Audiência Pública sobre violência de Gênero e IA - PL 2338/23 - Comissão Especial', 'mulheres_juventude', 'mulheres_juventude', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', 'PL 2338/2023', NULL, NULL, NULL, 'camara_3_2023_2027', '2026-04-08'::timestamptz),
  ('dem_sheet_2026_r062', 'sheet_2026_r062', 'Emenda da bancada Unilab', 'Lucas Luz (UNILAB)', '85 981018458', 'Emenda da bancada Unilab', 'educacao', 'educacao', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Marinete', 'inst-unilab-redencao', '2311603', 'camara_3_2023_2027', '2026-04-14'::timestamptz),
  ('dem_sheet_2026_r063', 'sheet_2026_r063', 'Emendas - Santa casa de Sobral - emenda de 100mi para 2027 é a demanda e apoio da bancada do Ceará- aguardando ofício', 'Frei Bartolomeu (Santa Casa de Misericórdia de Sobral)', '12 992325506', 'Emendas - Santa casa de Sobral - emenda de 100mi para 2027 é a demanda e apoio da bancada do Ceará- aguardando ofício', 'saude', 'saude', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'inst-santa-casa-sobral', '2312908', 'camara_3_2023_2027', '2026-04-15'::timestamptz),
  ('dem_sheet_2026_r067', 'sheet_2026_r067', 'Solicitação agenda - DPESP', 'Dalila Costa (E-RelGoo consultoria)', NULL, 'Solicitação agenda - DPESP', 'infraestrutura', 'infraestrutura', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Karla Karam', NULL, NULL, 'camara_3_2023_2027', '2026-04-29'::timestamptz),
  ('dem_sheet_2026_r069', 'sheet_2026_r069', 'Precatórios do FUNDEF (60% dos professores) - André Figueiredo- 30 de maio evento APEOC/FETANCE', 'Anízio Neto (APEOC)', '85 99612-5390', 'Precatórios do FUNDEF (60% dos professores) - André Figueiredo- 30 de maio evento APEOC/FETANCE', 'educacao', 'educacao', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'AFONSO', 'osc-apeoc', '2304400', 'camara_3_2023_2027', '2026-05-05'::timestamptz),
  ('dem_sheet_2026_r072', 'sheet_2026_r072', 'PL 4146/2020 - Regulamenta a profissão de Trabalhador essencial de limpeza urbana - Gari -aposentadoria especial ser comtemplados - tramitando no senado. Pedir estudo para iinformar sobre...', 'Pedro Silvino', '85 98963-5497', 'PL 4146/2020 - Regulamenta a profissão de Trabalhador essencial de limpeza urbana - Gari -aposentadoria especial ser comtemplados - tramitando no senado. Pedir estudo para iinformar sobre texto, ganhos para categoria', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 4146/2020', 'Marinete/Afonso', NULL, '2304400', 'camara_3_2023_2027', '2026-05-07'::timestamptz),
  ('dem_sheet_2026_r073', 'sheet_2026_r073', 'Dar entrada no PL Memorial das Vítimas da Seca', 'Sérgio Leitão (Instituto Escolhas)', '11 94350-2394', 'Dar entrada no PL Memorial das Vítimas da Seca', 'agricultura_recursos_hidricos', 'agricultura_recursos_hidricos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Dar entrada no PL Memorial das Vítimas da Seca', NULL, NULL, 'camara_3_2023_2027', '2026-05-12'::timestamptz),
  ('dem_sheet_2026_r074', 'sheet_2026_r074', 'Emenda de Bancada / PEC', 'Samara Dantas (CBM Ceará)', '85 99917-9856', 'Emenda de Bancada / PEC', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'inst-cbmce', '2304400', 'camara_3_2023_2027', '2026-05-13'::timestamptz),
  ('dem_sheet_2026_r076', 'sheet_2026_r076', 'Carta aberta pela dignidade menstrual (assinar) "sempre livre"', 'Karolina Carvalho (Analista)', '11 96743-9951', 'Carta aberta pela dignidade menstrual (assinar) "sempre livre"', 'saude', 'saude', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Carta aberta pela dignidade menstrual (assinar) "sempre livre"', NULL, NULL, 'camara_3_2023_2027', '2026-05-13'::timestamptz),
  ('dem_sheet_2026_r079', 'sheet_2026_r079', 'PL 2338/2023', 'Thiago Marcílio (Centro de IA da USP)', '11 98596-9750', 'PL 2338/2023', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 2338/2023', 'Egnaldo votação PL esse semestre', NULL, NULL, 'camara_3_2023_2027', '2026-05-20'::timestamptz),
  ('dem_sheet_2026_r080', 'sheet_2026_r080', 'Audiência Pública CMCVM', 'Dalila Costa (E-RelGov Consultoria)', '61 98334-4511', 'Audiência Pública CMCVM', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Karla atendeu, sobre AP de 07/05', NULL, NULL, 'camara_3_2023_2027', '2026-05-26'::timestamptz),
  ('dem_sheet_2026_r081', 'sheet_2026_r081', 'Convite do Ministro Fachin para café da manhã', 'Paulino Motter (ASPAR / STF)', '61 99165-3346', 'Convite do Ministro Fachin para café da manhã', 'infraestrutura', 'infraestrutura', 'audiencia_agenda', 'novo', 'normal', 'normal', 'alta', NULL, NULL, NULL, NULL, 'camara_3_2023_2027', '2026-05-26'::timestamptz),
  ('dem_sheet_2026_r085', 'sheet_2026_r085', 'EJA - Fórum de Educação de Jovens e Adultos', 'Francisco Antonio (Prof Tony) (SME)', '85 98751-9863', 'EJA - Fórum de Educação de Jovens e Adultos', 'educacao', 'educacao', 'oficio_indicacao', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Visibilidade / Cobrar Governo do Estado / Formação de professores', NULL, '2304400', 'camara_3_2023_2027', '2026-05-27'::timestamptz),
  ('dem_sheet_2026_r087', 'sheet_2026_r087', 'Cobara MGI - Cota concurso PF PCDs - Engarrafar MGI - CONPEDF Recurso para aracoiaba e beberibe', 'Adriano Bento (Advogado)', '85 98170-1976', 'Cobara MGI - Cota concurso PF PCDs - Engarrafar MGI - CONPEDF Recurso para aracoiaba e beberibe', 'direitos_humanos', 'direitos_humanos', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'prefeitura-2301208', '2301208', 'camara_3_2023_2027', '2026-05-27'::timestamptz),
  ('dem_sheet_2026_r088', 'sheet_2026_r088', 'Coalizão de Direitos na Rede - PL 2338/2023 - Próximos passos', 'André Lucas Fernandes (Iprec - Instituto de Pesquisa em Direito e Tecnologia)', '81 99860-4714', 'Coalizão de Direitos na Rede - PL 2338/2023 - Próximos passos', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'estrategica', 'PL 2338/2023', 'Carta para Bancada Feminina', NULL, NULL, 'camara_3_2023_2027', '2026-05-28'::timestamptz),
  ('dem_sheet_2026_r089', 'sheet_2026_r089', 'Assinatura em documento endereçado ao Ministro da Saúde para agenda referente a ampliação do chamamento de Cadastro de Reserva', 'Danyelle Passos M Mota (Comissão de aprovados CPNU 1)', '61 98440-2538', 'Assinatura em documento endereçado ao Ministro da Saúde para agenda referente a ampliação do chamamento de Cadastro de Reserva', 'saude', 'saude', 'audiencia_agenda', 'novo', 'normal', 'normal', 'alta', NULL, NULL, NULL, NULL, 'camara_3_2023_2027', '2026-06-03'::timestamptz),
  ('dem_sheet_2026_r091', 'sheet_2026_r091', 'PL 4413/2021', 'Alessandro Cardoso (Renova Enfermagem)', '61 99605-6655', 'PL 4413/2021', 'educacao', 'educacao', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 4413/2021', 'Conversar com CCJ do Senado / Apresentar Projeto de Indicação - Ver processo TRF 1 / Apresentar PL que não seja incostitucional', 'inst-coren-ce', '2304400', 'camara_3_2023_2027', '2026-06-09'::timestamptz),
  ('dem_sheet_2026_r098', 'sheet_2026_r098', 'Ajudar na marcação da data da Sessão Solene', 'Ahmed Shehad (Instituto Brasil-Palestina)', NULL, 'Ajudar na marcação da data da Sessão Solene', 'direitos_humanos', 'direitos_humanos', 'audiencia_agenda', 'resolvido', 'normal', 'normal', 'alta', NULL, 'Já foi protocolada e com assinatura dos líderes - conferência américa latina - evento', NULL, NULL, 'camara_3_2023_2027', '2026-06-11'::timestamptz),
  ('dem_sheet_2026_r099', 'sheet_2026_r099', 'Orfandade da Covid-19 - Gestão de PL''s / Relatorias / Contatos = Secretaria da Mulher', 'Angela Pinheiro (UFC - AOCA (Articulação de apoio a criança e adolescente orfã da covid-19))', '85 99758-7223', 'Orfandade da Covid-19 - Gestão de PL''s / Relatorias / Contatos = Secretaria da Mulher', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Agendas: MDH, Secretaria de Proteção Social', 'inst-ufc-reitoria', '2304400', 'camara_3_2023_2027', '2026-06-16'::timestamptz),
  ('dem_sheet_2026_r100', 'sheet_2026_r100', 'CFM - Ofício sobre o caso concreto', 'Diniz Gurgel de Magalhães', '85 98565-1881', 'CFM - Ofício sobre o caso concreto', 'infraestrutura', 'infraestrutura', 'oficio_indicacao', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'CFM - Ofício sobre o caso concreto', NULL, '2304400', 'camara_3_2023_2027', '2026-06-17'::timestamptz),
  ('dem_sheet_2026_r102', 'sheet_2026_r102', 'Elaborar Emendas (Sufrágio - Remoção) // Conseguir Minutas', 'Cezar Amario (Sindsifce)', '85 99681-7854', 'Elaborar Emendas (Sufrágio - Remoção) // Conseguir Minutas', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Elaborar Emendas (Sufrágio - Remoção) // Conseguir Minutas', 'inst-ifce-reitoria', '2304400', 'camara_3_2023_2027', '2026-06-18'::timestamptz),
  ('dem_sheet_2026_r106', 'sheet_2026_r106', 'Solicitando recurso (dinheiro) para retorno à Fortaleza', 'Adelino Paté', '88 99964-6576', 'Solicitando recurso (dinheiro) para retorno à Fortaleza', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Atendimento gentil e transparente', NULL, '2308609', 'camara_3_2023_2027', '2026-06-19'::timestamptz),
  ('dem_sheet_2026_r127', 'sheet_2026_r127', 'Solicitação de recursos — Casa do Menor São Miguel Arcanjo', 'Calebe (Casa do Menor São Miguel Arcanjo)', '61 99284-4229', 'Solicitação de recursos', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Agenda no Estado', 'osc-casa-menor-fortaleza', '2304400', 'camara_3_2023_2027', '2026-07-06'::timestamptz),
  ('dem_sheet_2026_r130', 'sheet_2026_r130', 'STF - pautar processo n. 590880 tema 106', 'Lauro Diniz Peixoto (Eleitor)', '85 88258915', 'STF - pautar processo n. 590880 tema 106', 'infraestrutura', 'infraestrutura', 'oficio_indicacao', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Marinete', NULL, '2304400', 'camara_3_2023_2027', '2026-08-10'::timestamptz),
  ('dem_sheet_2026_r131', 'sheet_2026_r131', 'Apoio ao PL 1893 de 2026 - que trata das relaçõe de trabalho no setor público e a reperesentação sindical dos servidores e empregados públicos, altera a Lei 8112 de 11 de dezembro de 2011', 'Crizeuda Freire (INSS) (INSS)', '85 988280509', 'Apoio ao PL 1893 de 2026 - que trata das relaçõe de trabalho no setor público e a reperesentação sindical dos servidores e empregados públicos, altera a Lei 8112 de 11 de dezembro de 2011', 'direitos_humanos', 'direitos_humanos', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', 'PL 1893/2026', 'Marinete', NULL, '2304400', 'camara_3_2023_2027', '2026-08-11'::timestamptz),
  ('dem_sheet_2026_r133', 'sheet_2026_r133', 'Convite para Pacto Contra Fome', 'Ana Luiza A. (Pacto Contra a Fome)', '61 99662-3797', 'Convite para Pacto Contra Fome', 'agricultura_recursos_hidricos', 'agricultura_recursos_hidricos', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Encaminhada para Afonso para atendimento no Estado', 'osc-pacto-contra-fome', NULL, 'camara_3_2023_2027', '2026-08-12'::timestamptz),
  ('dem_sheet_2026_r136', 'sheet_2026_r136', 'PIS Farmacêutico', 'Alessandro Simões (Sind. dos Farmaceuticos do Ceará)', '85 98805-9909', 'PIS Farmacêutico', 'saude', 'saude', 'apoio_lei', 'novo', 'normal', 'normal', 'alta', NULL, NULL, 'osc-sindfarmaceuticos-ce', '2304400', 'camara_3_2023_2027', '2026-09-01'::timestamptz),
  ('dem_sheet_2026_r140', 'sheet_2026_r140', 'Audiência Pública - CMCVM', 'Dalila Costa (E-RelGov Consultoria)', '61 98334-4511', 'Audiência Pública - CMCVM', 'mulheres_juventude', 'mulheres_juventude', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Karla atendeu - AP - CMCVM', NULL, NULL, 'camara_3_2023_2027', '2026-09-02'::timestamptz),
  ('dem_sheet_2026_r141', 'sheet_2026_r141', 'Destinação de emendas após período eleitoral / possível visita à instituição', 'Phelipe Sales / Geovana (Otimistas Consultoria)', '61 98514-9406', 'Destinação de emendas após período eleitoral / possível visita à instituição', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'normal', 'normal', 'estrategica', NULL, 'Apresentação à NHR Brasil', NULL, NULL, 'camara_3_2023_2027', '2026-09-23'::timestamptz),
  ('dem_sheet_2026_r153', 'sheet_2026_r153', 'Solicitação de Agenda Frei Bartolomeu - Santa Casa de Sobral', 'Gustavo / Marina (Santa Casa de Sobral)', '61 99838-4553', 'Solicitação de Agenda Frei Bartolomeu - Santa Casa de Sobral', 'saude', 'saude', 'audiencia_agenda', 'novo', 'normal', 'normal', 'alta', NULL, NULL, 'inst-santa-casa-sobral', '2312908', 'camara_3_2023_2027', '2026-10-28'::timestamptz),
  ('dem_sheet_2026_r155', 'sheet_2026_r155', 'Frente Parlamentar Mista Ambientalista', 'Rodrigo Marcelino Andrade (Frente Parlamentar Mista Ambientalista)', '(88) 99290-6416', 'Frente Parlamentar Mista Ambientalista', 'agricultura_recursos_hidricos', 'agricultura_recursos_hidricos', 'audiencia_agenda', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Contato com o gabinete da Senadora para incluir na frente e dia 11/11 vai acompanhar visita', NULL, NULL, 'camara_3_2023_2027', '2026-11-03'::timestamptz),
  ('dem_sheet_2026_r156', 'sheet_2026_r156', 'Solicitação de Emenda Parlamentar — Prefeito de Pentecoste', 'Vicente do Zuza (Prefeito de Pentecoste)', '85 99118-7740', 'Solicitação de Emenda Parlamentar', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'novo', 'normal', 'normal', 'estrategica', NULL, NULL, 'prefeitura-2310704', '2310704', 'camara_3_2023_2027', '2026-11-03'::timestamptz),
  ('dem_sheet_2026_r159', 'sheet_2026_r159', 'Racionalização - Instituto Federal', 'Cristina V. Gomes (CP2)', '21 99899-9120', 'Racionalização - Instituto Federal', 'infraestrutura', 'infraestrutura', 'apoio_lei', 'em_andamento', 'normal', 'normal', 'alta', NULL, 'Karla atendeu IF', NULL, NULL, 'camara_3_2023_2027', '2026-11-04'::timestamptz),
  ('dem_sheet_2026_r161', 'sheet_2026_r161', 'Emendas — Vereador', 'Franscisco Romaro de Lima (Vereador)', '88 99815-7292', 'Emendas', 'infraestrutura', 'infraestrutura', 'pedido_emenda', 'em_andamento', 'urgente', 'urgente', 'estrategica', NULL, 'Tramitar CIDADES priorizar', NULL, '2301851', 'camara_3_2023_2027', '2026-11-10'::timestamptz)
) AS v(dkey, skey, title, req_name, req_contact, descr, cat, sec, dtype, st, prio, urg, imp, proto, notes, stk_slug, mun_ibge, mcycle, created_ts)
JOIN presence_records pr ON pr.external_sheet_key = v.skey
LEFT JOIN stakeholders s ON s.stakeholder_slug = v.stk_slug
LEFT JOIN ceara_municipalities cm ON cm.ibge_code = v.mun_ibge
ON CONFLICT (external_demand_key) DO UPDATE SET
  title = EXCLUDED.title,
  requester_name = EXCLUDED.requester_name,
  requester_contact = EXCLUDED.requester_contact,
  description = EXCLUDED.description,
  sector = EXCLUDED.sector,
  demand_type = EXCLUDED.demand_type,
  protocol_number = EXCLUDED.protocol_number,
  notes = EXCLUDED.notes,
  stakeholder_id = EXCLUDED.stakeholder_id,
  municipality_id = EXCLUDED.municipality_id,
  municipality_ibge = EXCLUDED.municipality_ibge,
  updated_at = now();


-- ── 10. Atualização Automática de Recorrência (cabinet_contacts & stakeholders & view) ───
CREATE OR REPLACE FUNCTION refresh_cabinet_contact_stats(target_contact_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF target_contact_id IS NULL THEN RETURN; END IF;
  UPDATE cabinet_contacts cc
     SET visits_count   = sub.cnt,
         first_visit_at = sub.min_dt,
         last_visit_at  = sub.max_dt,
         updated_at     = now()
    FROM (
      SELECT COUNT(DISTINCT pa.presence_id)::int AS cnt,
             MIN(pr.date) AS min_dt,
             MAX(pr.date) AS max_dt
        FROM presence_attendees pa
        JOIN presence_records pr ON pr.id = pa.presence_id
       WHERE pa.contact_id = target_contact_id
    ) sub
   WHERE cc.id = target_contact_id;
END;
$$;

CREATE OR REPLACE FUNCTION trg_fn_presence_attendee_sync()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  pres_dt DATE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM refresh_cabinet_contact_stats(OLD.contact_id);
    UPDATE presence_records
       SET attendees_count = GREATEST((SELECT COUNT(*)::int FROM presence_attendees WHERE presence_id = OLD.presence_id), 1)
     WHERE id = OLD.presence_id;
    RETURN OLD;
  ELSE
    PERFORM refresh_cabinet_contact_stats(NEW.contact_id);
    SELECT date INTO pres_dt FROM presence_records WHERE id = NEW.presence_id;
    IF NEW.stakeholder_id IS NOT NULL AND pres_dt IS NOT NULL THEN
      UPDATE stakeholders
         SET last_meeting_at = GREATEST(COALESCE(last_meeting_at, pres_dt), pres_dt),
             updated_at = now()
       WHERE id = NEW.stakeholder_id;
    END IF;
    UPDATE presence_records
       SET attendees_count = GREATEST((SELECT COUNT(*)::int FROM presence_attendees WHERE presence_id = NEW.presence_id), 1)
     WHERE id = NEW.presence_id;
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_presence_attendee_sync ON presence_attendees;
CREATE TRIGGER trg_presence_attendee_sync
  AFTER INSERT OR UPDATE OR DELETE ON presence_attendees
  FOR EACH ROW EXECUTE FUNCTION trg_fn_presence_attendee_sync();

-- Recalcula estatísticas iniciais de todos os contatos e stakeholders
UPDATE cabinet_contacts cc
   SET visits_count   = sub.cnt,
       first_visit_at = sub.min_dt,
       last_visit_at  = sub.max_dt
  FROM (
    SELECT pa.contact_id,
           COUNT(DISTINCT pa.presence_id)::int AS cnt,
           MIN(pr.date) AS min_dt,
           MAX(pr.date) AS max_dt
      FROM presence_attendees pa
      JOIN presence_records pr ON pr.id = pa.presence_id
     WHERE pa.contact_id IS NOT NULL
     GROUP BY pa.contact_id
  ) sub
 WHERE cc.id = sub.contact_id;

UPDATE stakeholders s
   SET last_meeting_at = GREATEST(COALESCE(s.last_meeting_at, sub.max_dt), sub.max_dt)
  FROM (
    SELECT stk_id, MAX(dt) AS max_dt
      FROM (
        SELECT stakeholder_id AS stk_id, date AS dt FROM presence_records WHERE stakeholder_id IS NOT NULL
        UNION ALL
        SELECT pa.stakeholder_id AS stk_id, pr.date AS dt
          FROM presence_attendees pa
          JOIN presence_records pr ON pr.id = pa.presence_id
         WHERE pa.stakeholder_id IS NOT NULL
      ) u
     GROUP BY stk_id
  ) sub
 WHERE s.id = sub.stk_id;

-- Atualiza View Relacional v_stakeholder_relationship_summary para somar presenças da reunião E dos participantes!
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON v_stakeholder_relationship_summary FROM anon';
  END IF;
END $$;
