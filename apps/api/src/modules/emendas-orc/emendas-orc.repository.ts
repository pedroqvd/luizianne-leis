import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../infra/database/database.module';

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
  funcao?: string | null;
  descricao_funcao?: string | null;
  subfuncao?: string | null;
  descricao_subfuncao?: string | null;
  descricao?: string | null;
  valor_dotacao?: number | null;
  valor_empenhado?: number | null;
  valor_liquidado?: number | null;
  valor_pago?: number | null;
  orgao_orcamentario?: string | null;
  municipio?: string | null;
  uf?: string | null;
  situacao?: string | null;
  payload?: any;
}

const EMENDAS_BATCH_CHUNK_SIZE = 100;

function inferMandateCycle(ano: number): { casa: 'CD' | 'SF'; cycle: string } {
  if (ano >= 2027) return { casa: 'SF', cycle: 'senado_2027_2035' };
  if (ano >= 2023) return { casa: 'CD', cycle: 'camara_57_2023_2027' };
  if (ano >= 2019) return { casa: 'CD', cycle: 'camara_56_2019_2023' };
  return { casa: 'CD', cycle: 'camara_55_2015_2019' };
}

@Injectable()
export class EmendasOrcRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async upsert(e: EmendaUpsertItem) {
    const inferred = inferMandateCycle(e.ano);
    await this.pool.query(
      `INSERT INTO emendas_orcamentarias
         (ano, casa, mandate_cycle, codigo_emenda, numero_emenda, tipo_emenda,
          funcao, descricao_funcao, subfuncao, descricao_subfuncao, descricao,
          valor_dotacao, valor_empenhado, valor_liquidado, valor_pago,
          orgao_orcamentario, municipio, uf, situacao, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (codigo_emenda) DO UPDATE SET
         casa             = EXCLUDED.casa,
         mandate_cycle    = EXCLUDED.mandate_cycle,
         numero_emenda    = EXCLUDED.numero_emenda,
         valor_dotacao    = EXCLUDED.valor_dotacao,
         valor_empenhado  = EXCLUDED.valor_empenhado,
         valor_liquidado  = EXCLUDED.valor_liquidado,
         valor_pago       = EXCLUDED.valor_pago,
         situacao         = EXCLUDED.situacao,
         payload          = EXCLUDED.payload,
         updated_at       = now()`,
      [
        e.ano,
        e.casa ?? inferred.casa,
        e.mandate_cycle ?? inferred.cycle,
        e.codigo_emenda,
        e.numero_emenda ?? null,
        e.tipo_emenda ?? null,
        e.funcao ?? null,
        e.descricao_funcao ?? null,
        e.subfuncao ?? null,
        e.descricao_subfuncao ?? null,
        e.descricao ?? null,
        e.valor_dotacao ?? null,
        e.valor_empenhado ?? null,
        e.valor_liquidado ?? null,
        e.valor_pago ?? null,
        e.orgao_orcamentario ?? null,
        e.municipio ?? null,
        e.uf ?? null,
        e.situacao ?? null,
        e.payload ?? null,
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
      if (!chunk.length) continue;

      const valuesSql: string[] = [];
      const params: any[] = [];
      let p = 1;

      for (const e of chunk) {
        const inferred = inferMandateCycle(e.ano);
        valuesSql.push(
          `($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`,
        );
        params.push(
          e.ano,
          e.casa ?? inferred.casa,
          e.mandate_cycle ?? inferred.cycle,
          e.codigo_emenda,
          e.numero_emenda ?? null,
          e.tipo_emenda ?? null,
          e.funcao ?? null,
          e.descricao_funcao ?? null,
          e.subfuncao ?? null,
          e.descricao_subfuncao ?? null,
          e.descricao ?? null,
          e.valor_dotacao ?? null,
          e.valor_empenhado ?? null,
          e.valor_liquidado ?? null,
          e.valor_pago ?? null,
          e.orgao_orcamentario ?? null,
          e.municipio ?? null,
          e.uf ?? null,
          e.situacao ?? null,
          e.payload ? JSON.stringify(e.payload) : null,
        );
      }

      try {
        await this.pool.query(
          `INSERT INTO emendas_orcamentarias
             (ano, casa, mandate_cycle, codigo_emenda, numero_emenda, tipo_emenda,
              funcao, descricao_funcao, subfuncao, descricao_subfuncao, descricao,
              valor_dotacao, valor_empenhado, valor_liquidado, valor_pago,
              orgao_orcamentario, municipio, uf, situacao, payload)
           VALUES ${valuesSql.join(', ')}
           ON CONFLICT (codigo_emenda) DO UPDATE SET
             casa             = EXCLUDED.casa,
             mandate_cycle    = EXCLUDED.mandate_cycle,
             numero_emenda    = EXCLUDED.numero_emenda,
             valor_dotacao    = EXCLUDED.valor_dotacao,
             valor_empenhado  = EXCLUDED.valor_empenhado,
             valor_liquidado  = EXCLUDED.valor_liquidado,
             valor_pago       = EXCLUDED.valor_pago,
             situacao         = EXCLUDED.situacao,
             payload          = EXCLUDED.payload,
             updated_at       = now()`,
          params,
        );
        upserted += chunk.length;
      } catch {
        for (const e of chunk) {
          try {
            await this.upsert(e);
            upserted++;
          } catch {
            errors++;
          }
        }
      }
    }

    return { upserted, errors };
  }

  async list(filter: EmendasOrcFilter) {
    const where: string[] = [];
    const params: any[] = [];
    let i = 1;

    if (filter.casa)          { where.push(`eo.casa = $${i++}`);                 params.push(filter.casa); }
    if (filter.mandate_cycle) { where.push(`eo.mandate_cycle = $${i++}`);        params.push(filter.mandate_cycle); }
    if (filter.ano)           { where.push(`eo.ano = $${i++}`);                  params.push(filter.ano); }
    if (filter.tipo)          { where.push(`eo.tipo_emenda = $${i++}`);          params.push(filter.tipo); }
    if (filter.uf)            { where.push(`UPPER(eo.uf) = UPPER($${i++})`);     params.push(filter.uf); }
    if (filter.search) {
      where.push(`(eo.descricao ILIKE $${i} OR eo.municipio ILIKE $${i} OR eo.orgao_orcamentario ILIKE $${i} OR et.real_municipality_name ILIKE $${i} OR s.name ILIKE $${i})`);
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
                eo.valor_dotacao, eo.valor_empenhado, eo.valor_liquidado, eo.valor_pago,
                eo.orgao_orcamentario, eo.municipio, eo.uf, eo.situacao,
                et.stakeholder_id, s.name AS stakeholder_name, s.type AS stakeholder_type,
                et.real_municipality_id, et.real_municipality_name,
                et.sector, et.modalidade, et.execution_stage,
                et.bottleneck_reason, et.delivery_description, et.delivered_at, et.evidence_urls
         FROM emendas_orcamentarias eo
         LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
         LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
         ${whereSql}
         ORDER BY eo.ano DESC, eo.valor_dotacao DESC NULLS LAST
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
        COUNT(*)::int                                              AS total,
        COUNT(DISTINCT ano)::int                                   AS anos,
        COUNT(DISTINCT uf)::int                                    AS estados,
        COUNT(DISTINCT municipio)::int                             AS municipios,
        COALESCE(SUM(valor_dotacao),0)::numeric                   AS total_dotacao,
        COALESCE(SUM(valor_empenhado),0)::numeric                 AS total_empenhado,
        COALESCE(SUM(valor_pago),0)::numeric                      AS total_pago,
        COUNT(*) FILTER (WHERE tipo_emenda ILIKE '%Individual%')::int  AS individual,
        COUNT(*) FILTER (WHERE tipo_emenda ILIKE '%Bancada%')::int     AS bancada
      FROM emendas_orcamentarias
    `);
    return rows[0] ?? null;
  }

  async byYear() {
    const { rows } = await this.pool.query(`
      SELECT ano,
             COUNT(*)::int              AS total,
             SUM(valor_dotacao)::numeric  AS dotacao,
             SUM(valor_empenhado)::numeric AS empenhado,
             SUM(valor_pago)::numeric    AS pago
        FROM emendas_orcamentarias
       GROUP BY ano
       ORDER BY ano DESC
    `);
    return rows;
  }

  async byFuncao() {
    const { rows } = await this.pool.query(`
      SELECT descricao_funcao AS funcao,
             COUNT(*)::int    AS total,
             SUM(valor_pago)::numeric AS pago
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
             SUM(valor_pago)::numeric AS pago
        FROM emendas_orcamentarias
       WHERE uf IS NOT NULL
       GROUP BY uf
       ORDER BY pago DESC NULLS LAST
    `);
    return rows;
  }
}
