import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../infra/database/database.module';
import type { TransferegovEnrichmentItem } from './transferegov-api.client';

export interface EmendasOrcFilter {
  casa?: 'CD' | 'SF';
  mandate_cycle?: string;
  ano?: number;
  tipo?: string;
  uf?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface EmendaUpsertItem {
  ano: number;
  casa?: 'CD' | 'SF';
  mandate_cycle?: string | null;
  codigo_emenda: string | null;
  numero_emenda?: string | null;
  tipo_emenda?: string | null;
  nome_autor?: string | null;
  codigo_autor?: string | null;
  funcao?: string | null;
  descricao_funcao?: string | null;
  subfuncao?: string | null;
  descricao_subfuncao?: string | null;
  descricao?: string | null;
  localidade_gasto?: string | null;
  esfera_destino_oficial?: string | null;
  valor_dotacao?: number | null;
  valor_empenhado?: number | null;
  valor_liquidado?: number | null;
  valor_pago?: number | null;
  valor_resto_inscrito?: number | null;
  valor_resto_cancelado?: number | null;
  valor_resto_pago?: number | null;
  valor_pago_total?: number | null;
  orgao_orcamentario?: string | null;
  municipio?: string | null;
  uf?: string | null;
  situacao?: string | null;
  payload?: any;
}

export interface EmendaDocumentoUpsertItem {
  codigo_documento: string;
  fase: 'empenho' | 'liquidacao' | 'pagamento' | 'outro';
  especie_tipo?: string | null;
  data_documento?: string | null;
  valor?: number | null;
  cnpj_favorecido?: string | null;
  nome_favorecido?: string | null;
  tipo_favorecido:
    | 'governo_estado'
    | 'fundo_municipal_prefeitura'
    | 'instituicao_entidade'
    | 'orgao_federal'
    | 'outro';
  orgao_superior?: string | null;
  unidade_gestora?: string | null;
  acao_orcamentaria?: string | null;
  observacao?: string | null;
  payload?: any;
}

const EMENDAS_BATCH_CHUNK_SIZE = 80;

export function inferMandateCycle(ano: number): { casa: 'CD' | 'SF'; cycle: string } {
  if (ano >= 2027) return { casa: 'SF', cycle: 'senado_2027_2035' };
  if (ano >= 2023) return { casa: 'CD', cycle: 'camara_57_2023_2027' };
  if (ano >= 2019) return { casa: 'CD', cycle: 'camara_56_2019_2023' };
  return { casa: 'CD', cycle: 'camara_55_2015_2019' };
}

export function classifyFavorecido(
  nome?: string | null,
  cnpj?: string | null,
): EmendaDocumentoUpsertItem['tipo_favorecido'] {
  const n = (nome ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (!n && !cnpj) return 'outro';

  if (
    /\b(FUNDO ESTADUAL|ESTADO DO CEARA|GOVERNO DO ESTADO|SECRETARIA DA SAUDE DO ESTADO|SECRETARIA DE ESTADO|SESA|SOP\b|SUPERINTENDENCIA DE OBRAS PUBLICAS|SECRETARIA DO DESENVOLVIMENTO AGRARIO|SECULT|TESOURO DO ESTADO)\b/.test(
      n,
    )
  ) {
    return 'governo_estado';
  }

  if (/\b(FUNDO MUNICIPAL|MUNICIPIO DE|PREFEITURA MUNICIPAL|SECRETARIA MUNICIPAL)\b/.test(n)) {
    return 'fundo_municipal_prefeitura';
  }

  if (
    /\b(MINISTERIO|DNOCS|CODEVASF|INCRA|IPHAN|FNDE|FUNASA|IBAMA|ICMBIO)\b/.test(n) &&
    !/\b(UNIVERSIDADE|INSTITUTO FEDERAL|HOSPITAL UNIVERSITARIO)\b/.test(n)
  ) {
    return 'orgao_federal';
  }

  if (
    /\b(SANTA CASA|HOSPITAL|MATERNIDADE|ASSOCIACAO|FUNDACAO|INSTITUTO|UNIVERSIDADE|UFC|IFCE|UNILAB|UFCA|SINDICATO|COOPERATIVA|ONG|OSC|BENEFICENTE|CASA DE SAUDE|APAE)\b/.test(
      n,
    )
  ) {
    return 'instituicao_entidade';
  }

  return cnpj && cnpj.replace(/\D/g, '').length === 14 ? 'instituicao_entidade' : 'outro';
}

@Injectable()
export class EmendasOrcRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async upsert(e: EmendaUpsertItem) {
    const inferred = inferMandateCycle(e.ano);
    const pagoAno = e.valor_pago ?? 0;
    const restoPago = e.valor_resto_pago ?? 0;
    const pagoTotal = e.valor_pago_total ?? pagoAno + restoPago;

    await this.pool.query(
      `INSERT INTO emendas_orcamentarias
         (ano, casa, mandate_cycle, codigo_emenda, numero_emenda, tipo_emenda,
          nome_autor, codigo_autor, funcao, descricao_funcao, subfuncao, descricao_subfuncao,
          descricao, localidade_gasto, esfera_destino_oficial,
          valor_dotacao, valor_empenhado, valor_liquidado, valor_pago,
          valor_resto_inscrito, valor_resto_cancelado, valor_resto_pago, valor_pago_total,
          orgao_orcamentario, municipio, uf, situacao, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)
       ON CONFLICT (codigo_emenda) DO UPDATE SET
         casa                   = EXCLUDED.casa,
         mandate_cycle          = EXCLUDED.mandate_cycle,
         numero_emenda          = COALESCE(EXCLUDED.numero_emenda, emendas_orcamentarias.numero_emenda),
         tipo_emenda            = COALESCE(EXCLUDED.tipo_emenda, emendas_orcamentarias.tipo_emenda),
         nome_autor             = COALESCE(EXCLUDED.nome_autor, emendas_orcamentarias.nome_autor),
         codigo_autor           = COALESCE(EXCLUDED.codigo_autor, emendas_orcamentarias.codigo_autor),
         funcao                 = COALESCE(EXCLUDED.funcao, emendas_orcamentarias.funcao),
         descricao_funcao       = COALESCE(EXCLUDED.descricao_funcao, emendas_orcamentarias.descricao_funcao),
         subfuncao              = COALESCE(EXCLUDED.subfuncao, emendas_orcamentarias.subfuncao),
         descricao_subfuncao    = COALESCE(EXCLUDED.descricao_subfuncao, emendas_orcamentarias.descricao_subfuncao),
         descricao              = COALESCE(emendas_orcamentarias.descricao, EXCLUDED.descricao),
         localidade_gasto       = COALESCE(EXCLUDED.localidade_gasto, emendas_orcamentarias.localidade_gasto),
         esfera_destino_oficial = COALESCE(EXCLUDED.esfera_destino_oficial, emendas_orcamentarias.esfera_destino_oficial),
         valor_dotacao          = GREATEST(COALESCE(EXCLUDED.valor_dotacao, 0), COALESCE(emendas_orcamentarias.valor_dotacao, 0)),
         valor_empenhado        = EXCLUDED.valor_empenhado,
         valor_liquidado        = EXCLUDED.valor_liquidado,
         valor_pago             = EXCLUDED.valor_pago,
         valor_resto_inscrito   = EXCLUDED.valor_resto_inscrito,
         valor_resto_cancelado  = EXCLUDED.valor_resto_cancelado,
         valor_resto_pago       = EXCLUDED.valor_resto_pago,
         valor_pago_total       = EXCLUDED.valor_pago_total,
         orgao_orcamentario     = COALESCE(EXCLUDED.orgao_orcamentario, emendas_orcamentarias.orgao_orcamentario),
         municipio              = COALESCE(EXCLUDED.municipio, emendas_orcamentarias.municipio),
         uf                     = COALESCE(EXCLUDED.uf, emendas_orcamentarias.uf),
         situacao               = COALESCE(EXCLUDED.situacao, emendas_orcamentarias.situacao),
         payload                = EXCLUDED.payload,
         updated_at             = now()`,
      [
        e.ano,
        e.casa ?? inferred.casa,
        e.mandate_cycle ?? inferred.cycle,
        e.codigo_emenda,
        e.numero_emenda ?? null,
        e.tipo_emenda ?? null,
        e.nome_autor ?? null,
        e.codigo_autor ?? null,
        e.funcao ?? null,
        e.descricao_funcao ?? null,
        e.subfuncao ?? null,
        e.descricao_subfuncao ?? null,
        e.descricao ?? null,
        e.localidade_gasto ?? null,
        e.esfera_destino_oficial ?? 'indefinido',
        e.valor_dotacao ?? null,
        e.valor_empenhado ?? null,
        e.valor_liquidado ?? null,
        e.valor_pago ?? null,
        e.valor_resto_inscrito ?? 0,
        e.valor_resto_cancelado ?? 0,
        e.valor_resto_pago ?? 0,
        pagoTotal,
        e.orgao_orcamentario ?? null,
        e.municipio ?? null,
        e.uf ?? null,
        e.situacao ?? null,
        e.payload ? JSON.stringify(e.payload) : null,
      ],
    );
  }

  async upsertBatch(items: EmendaUpsertItem[]): Promise<{ upserted: number; errors: number }> {
    let upserted = 0;
    let errors = 0;

    for (let offset = 0; offset < items.length; offset += EMENDAS_BATCH_CHUNK_SIZE) {
      const rawChunk = items.slice(offset, offset + EMENDAS_BATCH_CHUNK_SIZE);
      const dedupedByCode = new Map<string, EmendaUpsertItem>();
      const withoutCode: EmendaUpsertItem[] = [];

      for (const item of rawChunk) {
        if (item.codigo_emenda) {
          dedupedByCode.set(item.codigo_emenda, item);
        } else {
          withoutCode.push(item);
        }
      }

      const chunk = [...dedupedByCode.values(), ...withoutCode];
      for (const e of chunk) {
        try {
          await this.upsert(e);
          upserted++;
        } catch {
          errors++;
        }
      }
    }

    return { upserted, errors };
  }

  async listCandidatesForDocumentSync(limit = 60): Promise<Array<{ id: number; codigo_emenda: string; ano: number }>> {
    const currentYear = new Date().getFullYear();
    const { rows } = await this.pool.query(
      `SELECT id, codigo_emenda, ano
         FROM emendas_orcamentarias
        WHERE codigo_emenda IS NOT NULL
          AND btrim(codigo_emenda) <> ''
          AND source_origin = 'portal_transparencia'
          AND (
            docs_synced_at IS NULL
            OR (ano >= $1 AND docs_synced_at < now() - INTERVAL '7 days')
          )
        ORDER BY docs_synced_at ASC NULLS FIRST, ano DESC
        LIMIT $2`,
      [currentYear - 1, limit],
    );
    return rows;
  }

  async saveEmendaDocumentos(
    emendaId: number,
    codigoEmenda: string,
    docs: EmendaDocumentoUpsertItem[],
  ): Promise<void> {
    for (const d of docs) {
      await this.pool.query(
        `INSERT INTO emenda_documentos
           (emenda_id, codigo_emenda, codigo_documento, fase, especie_tipo, data_documento,
            valor, cnpj_favorecido, nome_favorecido, tipo_favorecido,
            orgao_superior, unidade_gestora, acao_orcamentaria, observacao, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (emenda_id, codigo_documento, fase) DO UPDATE SET
           valor             = COALESCE(EXCLUDED.valor, emenda_documentos.valor),
           cnpj_favorecido   = COALESCE(EXCLUDED.cnpj_favorecido, emenda_documentos.cnpj_favorecido),
           nome_favorecido   = COALESCE(EXCLUDED.nome_favorecido, emenda_documentos.nome_favorecido),
           tipo_favorecido   = EXCLUDED.tipo_favorecido,
           orgao_superior    = COALESCE(EXCLUDED.orgao_superior, emenda_documentos.orgao_superior),
           unidade_gestora   = COALESCE(EXCLUDED.unidade_gestora, emenda_documentos.unidade_gestora),
           acao_orcamentaria = COALESCE(EXCLUDED.acao_orcamentaria, emenda_documentos.acao_orcamentaria),
           observacao        = COALESCE(EXCLUDED.observacao, emenda_documentos.observacao),
           payload           = EXCLUDED.payload`,
        [
          emendaId,
          codigoEmenda,
          d.codigo_documento,
          d.fase,
          d.especie_tipo ?? null,
          d.data_documento ?? null,
          d.valor ?? null,
          d.cnpj_favorecido ?? null,
          d.nome_favorecido ?? null,
          d.tipo_favorecido,
          d.orgao_superior ?? null,
          d.unidade_gestora ?? null,
          d.acao_orcamentaria ?? null,
          d.observacao ?? null,
          d.payload ? JSON.stringify(d.payload) : '{}',
        ],
      );
    }

    const bestDoc =
      docs.find((x) => x.fase === 'pagamento' && x.nome_favorecido) ??
      docs.find((x) => x.fase === 'empenho' && x.nome_favorecido) ??
      docs.find((x) => x.nome_favorecido);

    const bestOrgao = docs.find((x) => x.orgao_superior)?.orgao_superior ?? null;
    const bestUg = docs.find((x) => x.unidade_gestora)?.unidade_gestora ?? null;
    const bestAcao = docs.find((x) => x.acao_orcamentaria)?.acao_orcamentaria ?? null;
    const bestObs =
      docs.find((x) => x.fase === 'empenho' && x.observacao)?.observacao ??
      docs.find((x) => x.observacao)?.observacao ??
      null;

    await this.pool.query(
      `UPDATE emendas_orcamentarias
          SET favorecido_principal_nome = COALESCE($2, favorecido_principal_nome),
              favorecido_principal_cnpj = COALESCE($3, favorecido_principal_cnpj),
              orgao_orcamentario        = COALESCE($4, orgao_orcamentario),
              unidade_gestora           = COALESCE($5, unidade_gestora),
              acao_orcamentaria         = COALESCE($6, acao_orcamentaria),
              descricao                 = COALESCE(
                                            NULLIF(btrim($7), ''),
                                            NULLIF(btrim($6), ''),
                                            descricao
                                          ),
              docs_synced_at            = now(),
              updated_at                = now()
        WHERE id = $1`,
      [
        emendaId,
        bestDoc?.nome_favorecido ?? null,
        bestDoc?.cnpj_favorecido ?? null,
        bestOrgao,
        bestUg,
        bestAcao,
        bestObs ? bestObs.slice(0, 600) : null,
      ],
    );

    // Se o favorecido federal foi o Governo do Estado do Ceará (ex: SESA / SOP / SDA),
    // pré-marca automaticamente rota_recurso = 'via_governo_estado' (sem sobrescrever ajustes manuais do gabinete!)
    if (bestDoc?.tipo_favorecido === 'governo_estado') {
      await this.pool.query(
        `INSERT INTO emenda_tracking (emenda_id, codigo_emenda, autoria_vinculo, rota_recurso, orgao_estadual)
         VALUES ($1, $2, 'individual_luizianne', 'via_governo_estado', $3)
         ON CONFLICT (emenda_id) DO UPDATE SET
           rota_recurso   = CASE WHEN emenda_tracking.rota_recurso = 'a_definir' THEN 'via_governo_estado' ELSE emenda_tracking.rota_recurso END,
           orgao_estadual = COALESCE(emenda_tracking.orgao_estadual, EXCLUDED.orgao_estadual)`,
        [emendaId, codigoEmenda, bestDoc.nome_favorecido],
      );
    }
  }

  async list(filter: EmendasOrcFilter) {
    const where: string[] = [];
    const params: any[] = [];
    let i = 1;

    if (filter.casa)          { where.push(`eo.casa = $${i++}`);             params.push(filter.casa); }
    if (filter.mandate_cycle) { where.push(`eo.mandate_cycle = $${i++}`);    params.push(filter.mandate_cycle); }
    if (filter.ano)           { where.push(`eo.ano = $${i++}`);              params.push(filter.ano); }
    if (filter.tipo)          { where.push(`eo.tipo_emenda = $${i++}`);      params.push(filter.tipo); }
    if (filter.uf)            { where.push(`UPPER(eo.uf) = UPPER($${i++})`); params.push(filter.uf); }
    if (filter.search) {
      where.push(`(
        eo.descricao ILIKE $${i}
        OR eo.municipio ILIKE $${i}
        OR eo.orgao_orcamentario ILIKE $${i}
        OR eo.favorecido_principal_nome ILIKE $${i}
        OR et.objeto_titulo ILIKE $${i}
        OR et.real_municipality_name ILIKE $${i}
        OR s.name ILIKE $${i}
        OR EXISTS (
          SELECT 1 FROM emenda_allocations ea
           WHERE ea.emenda_id = eo.id
             AND (ea.entidade_nome ILIKE $${i} OR ea.municipality_name ILIKE $${i})
        )
      )`);
      params.push(`%${filter.search}%`);
      i++;
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(Math.max(Number(filter.limit) || 60, 1), 200);
    const offset = Math.max(Number(filter.offset) || 0, 0);

    const limitIdx = i++;
    const offsetIdx = i++;
    params.push(limit, offset);

    const [data, count] = await Promise.all([
      this.pool.query(
        `SELECT eo.id, eo.ano, eo.casa, eo.mandate_cycle, eo.codigo_emenda, eo.numero_emenda, eo.tipo_emenda,
                eo.funcao, eo.descricao_funcao, eo.subfuncao, eo.descricao_subfuncao, eo.descricao,
                eo.localidade_gasto, eo.esfera_destino_oficial,
                eo.valor_dotacao, eo.valor_empenhado, eo.valor_liquidado, eo.valor_pago,
                eo.valor_resto_pago, eo.valor_pago_total,
                eo.orgao_orcamentario, eo.acao_orcamentaria, eo.favorecido_principal_nome, eo.favorecido_principal_cnpj,
                eo.municipio, eo.uf, eo.situacao,
                et.autoria_vinculo, et.valor_cota_luizianne, et.objeto_titulo, et.objeto_detalhado,
                et.rota_recurso, et.orgao_estadual, et.instrumento_estadual,
                et.stakeholder_id, s.name AS stakeholder_name, s.type AS stakeholder_type,
                et.real_municipality_id, et.real_municipality_name,
                et.sector, et.modalidade, et.execution_stage,
                et.bottleneck_reason, et.delivery_description, et.delivered_at, et.evidence_urls
         FROM emendas_orcamentarias eo
         LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
         LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
         ${whereSql}
         ORDER BY eo.ano DESC, COALESCE(et.valor_cota_luizianne, eo.valor_dotacao) DESC NULLS LAST
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        params,
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS c
         FROM emendas_orcamentarias eo
         LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
         LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
         ${whereSql}`,
        params.slice(0, -2),
      ),
    ]);

    return { rows: data.rows, total: count.rows[0].c as number };
  }

  async findById(id: number) {
    const { rows } = await this.pool.query(
      `SELECT * FROM emendas_orcamentarias WHERE id = $1 LIMIT 1`,
      [id],
    );
    return rows[0] ?? null;
  }

  async stats() {
    const { rows } = await this.pool.query(`
      SELECT
        COUNT(*)::int                                                    AS total,
        COUNT(DISTINCT ano)::int                                         AS anos,
        COUNT(DISTINCT uf)::int                                          AS estados,
        COUNT(DISTINCT municipio)::int                                   AS municipios,
        COALESCE(SUM(COALESCE(et.valor_cota_luizianne, eo.valor_dotacao)),0)::numeric AS total_dotacao,
        COALESCE(SUM(eo.valor_empenhado),0)::numeric                     AS total_empenhado,
        COALESCE(SUM(COALESCE(eo.valor_pago_total, eo.valor_pago)),0)::numeric AS total_pago,
        COUNT(*) FILTER (WHERE eo.tipo_emenda ILIKE '%Individual%')::int AS individual,
        COUNT(*) FILTER (WHERE eo.tipo_emenda ILIKE '%Bancada%')::int    AS bancada
      FROM emendas_orcamentarias eo
      LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
    `);
    return rows[0] ?? null;
  }

  async byYear() {
    const { rows } = await this.pool.query(`
      SELECT eo.ano,
             COUNT(*)::int                                                    AS total,
             SUM(COALESCE(et.valor_cota_luizianne, eo.valor_dotacao))::numeric AS dotacao,
             SUM(eo.valor_empenhado)::numeric                                 AS empenhado,
             SUM(COALESCE(eo.valor_pago_total, eo.valor_pago))::numeric       AS pago
        FROM emendas_orcamentarias eo
        LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
       GROUP BY eo.ano
       ORDER BY eo.ano DESC
    `);
    return rows;
  }

  async byFuncao() {
    const { rows } = await this.pool.query(`
      SELECT descricao_funcao AS funcao,
             COUNT(*)::int    AS total,
             SUM(COALESCE(valor_pago_total, valor_pago))::numeric AS pago
        FROM emendas_orcamentarias
       WHERE descricao_funcao IS NOT NULL
       GROUP BY descricao_funcao
       ORDER BY pago DESC NULLS LAST
       LIMIT 30
    `);
    return rows;
  }

  async byUf() {
    const { rows } = await this.pool.query(`
      SELECT uf,
             COUNT(*)::int    AS total,
             SUM(COALESCE(valor_pago_total, valor_pago))::numeric AS pago
        FROM emendas_orcamentarias
       WHERE uf IS NOT NULL
       GROUP BY uf
       ORDER BY pago DESC NULLS LAST
    `);
    return rows;
  }

  // ── Transferegov.br (API pública, sem chave) ────────────────────────────

  /** Códigos de emenda (já 100% Luizianne) que ainda não foram cruzados com o Transferegov. */
  async listCodigosForTransferegovSync(limit = 80): Promise<Array<{ id: number; codigo_emenda: string; ano: number }>> {
    const { rows } = await this.pool.query(
      `SELECT id, codigo_emenda, ano
         FROM emendas_orcamentarias
        WHERE codigo_emenda ~ '^[0-9]{8,}$'
          AND (transferegov_synced_at IS NULL OR transferegov_synced_at < now() - INTERVAL '7 days')
        ORDER BY transferegov_synced_at ASC NULLS FIRST, ano DESC
        LIMIT $1`,
      [limit],
    );
    return rows;
  }

  async markTransferegovSynced(emendaId: number): Promise<void> {
    await this.pool.query(
      `UPDATE emendas_orcamentarias SET transferegov_synced_at = now() WHERE id = $1`,
      [emendaId],
    );
  }

  async upsertTransferegov(items: TransferegovEnrichmentItem[]): Promise<{ upserted: number; errors: number }> {
    let upserted = 0;
    let errors = 0;
    for (const it of items) {
      try {
        await this.pool.query(
          `INSERT INTO emenda_transferegov (
             emenda_id, codigo_emenda, modalidade, id_origem, numero_instrumento, ano, nome_parlamentar,
             situacao, objeto, titulo_projeto, meta_fisica, beneficiario_nome, beneficiario_cnpj,
             unidade_executora, unidade_executora_sigla, banco, agencia, conta, situacao_conta,
             situacao_relatorio_gestao, vigencia_inicio, vigencia_fim, valor_total, valor_contrapartida,
             percentual_execucao_fisica, raw, synced_at
           ) VALUES (
             (SELECT id FROM emendas_orcamentarias WHERE codigo_emenda = $1::text LIMIT 1),
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
             $19, $20, $21, $22, $23, $24, $25::jsonb, now()
           )
           ON CONFLICT (modalidade, id_origem) DO UPDATE SET
             emenda_id                  = COALESCE(EXCLUDED.emenda_id, emenda_transferegov.emenda_id),
             codigo_emenda              = COALESCE(EXCLUDED.codigo_emenda, emenda_transferegov.codigo_emenda),
             numero_instrumento         = COALESCE(EXCLUDED.numero_instrumento, emenda_transferegov.numero_instrumento),
             ano                        = COALESCE(EXCLUDED.ano, emenda_transferegov.ano),
             nome_parlamentar           = COALESCE(EXCLUDED.nome_parlamentar, emenda_transferegov.nome_parlamentar),
             situacao                   = COALESCE(EXCLUDED.situacao, emenda_transferegov.situacao),
             objeto                     = COALESCE(EXCLUDED.objeto, emenda_transferegov.objeto),
             titulo_projeto             = COALESCE(EXCLUDED.titulo_projeto, emenda_transferegov.titulo_projeto),
             meta_fisica                = COALESCE(EXCLUDED.meta_fisica, emenda_transferegov.meta_fisica),
             beneficiario_nome          = COALESCE(EXCLUDED.beneficiario_nome, emenda_transferegov.beneficiario_nome),
             beneficiario_cnpj          = COALESCE(EXCLUDED.beneficiario_cnpj, emenda_transferegov.beneficiario_cnpj),
             unidade_executora          = COALESCE(EXCLUDED.unidade_executora, emenda_transferegov.unidade_executora),
             unidade_executora_sigla    = COALESCE(EXCLUDED.unidade_executora_sigla, emenda_transferegov.unidade_executora_sigla),
             banco                      = COALESCE(EXCLUDED.banco, emenda_transferegov.banco),
             agencia                    = COALESCE(EXCLUDED.agencia, emenda_transferegov.agencia),
             conta                      = COALESCE(EXCLUDED.conta, emenda_transferegov.conta),
             situacao_conta             = COALESCE(EXCLUDED.situacao_conta, emenda_transferegov.situacao_conta),
             situacao_relatorio_gestao  = COALESCE(EXCLUDED.situacao_relatorio_gestao, emenda_transferegov.situacao_relatorio_gestao),
             vigencia_inicio            = COALESCE(EXCLUDED.vigencia_inicio, emenda_transferegov.vigencia_inicio),
             vigencia_fim               = COALESCE(EXCLUDED.vigencia_fim, emenda_transferegov.vigencia_fim),
             valor_total                = COALESCE(EXCLUDED.valor_total, emenda_transferegov.valor_total),
             valor_contrapartida        = COALESCE(EXCLUDED.valor_contrapartida, emenda_transferegov.valor_contrapartida),
             percentual_execucao_fisica = COALESCE(EXCLUDED.percentual_execucao_fisica, emenda_transferegov.percentual_execucao_fisica),
             raw                        = EXCLUDED.raw,
             synced_at                  = now()`,
          [
            it.codigo_emenda, it.modalidade, it.id_origem, it.numero_instrumento, it.ano, it.nome_parlamentar,
            it.situacao, it.objeto, it.titulo_projeto, it.meta_fisica, it.beneficiario_nome, it.beneficiario_cnpj,
            it.unidade_executora, it.unidade_executora_sigla, it.banco, it.agencia, it.conta, it.situacao_conta,
            it.situacao_relatorio_gestao, it.vigencia_inicio, it.vigencia_fim, it.valor_total, it.valor_contrapartida,
            it.percentual_execucao_fisica, JSON.stringify(it.raw ?? {}),
          ],
        );
        upserted++;
      } catch {
        errors++;
      }
    }
    return { upserted, errors };
  }

  async findTransferegovByEmenda(emendaId: number) {
    const { rows } = await this.pool.query(
      `SELECT t.id, t.emenda_id, t.codigo_emenda, t.modalidade, t.id_origem, t.numero_instrumento, t.ano,
              t.nome_parlamentar, t.situacao, t.objeto, t.titulo_projeto, t.meta_fisica,
              t.beneficiario_nome, t.beneficiario_cnpj, t.unidade_executora, t.unidade_executora_sigla,
              t.banco, t.agencia, t.conta, t.situacao_conta, t.situacao_relatorio_gestao,
              t.vigencia_inicio, t.vigencia_fim, t.valor_total, t.valor_contrapartida,
              t.percentual_execucao_fisica, t.synced_at
         FROM emenda_transferegov t
         JOIN emendas_orcamentarias e ON e.id = $1
        WHERE t.emenda_id = e.id OR (t.codigo_emenda IS NOT NULL AND t.codigo_emenda = e.codigo_emenda)
        ORDER BY t.modalidade, t.synced_at DESC`,
      [emendaId],
    );
    return rows;
  }
}
