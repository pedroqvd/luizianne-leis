-- ============================================================
-- 032_emendas_transferegov.sql
-- Enriquecimento GRATUITO (API pública sem chave) das emendas da Senadora
-- Luizianne Lins com dados do Transferegov.br:
--   * Transferências Especiais (Emendas PIX): objeto do Plano de Ação, meta física,
--     banco/agência/conta específica, situação do Relatório de Gestão
--   * TED (Termo de Execução Descentralizada): título do projeto, unidade/campus
--     executor (UFC, IFCE, UNILAB, UFCA, Fiocruz, DNOCS, IPHAN...), vigência
--   * Fundo a Fundo: nº do instrumento, contrapartida, fim de vigência, % execução física
-- Regra "100% origem na Luizianne": a ingestão só grava registros cujo parlamentar
-- é a Luizianne ou cujo código de emenda já pertence a ela em emendas_orcamentarias.
-- Idempotente (CI aplica duas vezes).
-- ============================================================

CREATE TABLE IF NOT EXISTS emenda_transferegov (
  id                          BIGSERIAL     PRIMARY KEY,
  emenda_id                   INT           REFERENCES emendas_orcamentarias(id) ON DELETE SET NULL,
  codigo_emenda               TEXT,
  modalidade                  TEXT          NOT NULL CHECK (modalidade IN ('pix', 'ted', 'fundo_a_fundo')),
  id_origem                   TEXT          NOT NULL,
  numero_instrumento          TEXT,
  ano                         INT,
  nome_parlamentar            TEXT,
  situacao                    TEXT,
  objeto                      TEXT,
  titulo_projeto              TEXT,
  meta_fisica                 TEXT,
  beneficiario_nome           TEXT,
  beneficiario_cnpj           VARCHAR(20),
  unidade_executora           TEXT,
  unidade_executora_sigla     TEXT,
  banco                       TEXT,
  agencia                     TEXT,
  conta                       TEXT,
  situacao_conta              TEXT,
  situacao_relatorio_gestao   TEXT,
  vigencia_inicio             DATE,
  vigencia_fim                DATE,
  valor_total                 NUMERIC(16,2),
  valor_contrapartida         NUMERIC(16,2),
  percentual_execucao_fisica  NUMERIC(6,2),
  raw                         JSONB         NOT NULL DEFAULT '{}'::jsonb,
  synced_at                   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  created_at                  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Colunas adicionadas depois (mantém idempotência caso a tabela já exista parcial)
ALTER TABLE emenda_transferegov ADD COLUMN IF NOT EXISTS situacao_conta TEXT;
ALTER TABLE emenda_transferegov ADD COLUMN IF NOT EXISTS unidade_executora_sigla TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_emenda_transferegov_origem
  ON emenda_transferegov (modalidade, id_origem);
CREATE INDEX IF NOT EXISTS idx_emenda_transferegov_emenda
  ON emenda_transferegov (emenda_id);
CREATE INDEX IF NOT EXISTS idx_emenda_transferegov_codigo
  ON emenda_transferegov (codigo_emenda);

ALTER TABLE emendas_orcamentarias
  ADD COLUMN IF NOT EXISTS transferegov_synced_at TIMESTAMPTZ;

ALTER TABLE emenda_transferegov ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS policy_emenda_transferegov_read ON emenda_transferegov;
CREATE POLICY policy_emenda_transferegov_read ON emenda_transferegov
  FOR SELECT USING (public.current_auth_uid() IS NOT NULL);

DROP POLICY IF EXISTS policy_emenda_transferegov_write ON emenda_transferegov;
CREATE POLICY policy_emenda_transferegov_write ON emenda_transferegov
  FOR ALL USING (public.has_tab_access('emendas'))
  WITH CHECK (public.has_tab_access('emendas'));
