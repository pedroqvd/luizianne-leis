import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../infra/database/database.module';

const CHUNK_SIZE = 100;

export interface SenadoMateriaUpsert {
  codigo_materia: number;
  id_processo?: number | null;
  sigla: string;
  numero?: string | null;
  ano?: number | null;
  identificacao: string;
  ementa?: string | null;
  autoria?: string | null;
  papel: 'autoria' | 'coautoria' | 'relatoria';
  colegiado_sigla?: string | null;
  colegiado_nome?: string | null;
  situacao_atual?: string | null;
  tramitando: boolean;
  data_apresentacao?: string | null;
  data_ultima_atualizacao?: string | null;
  url_documento?: string | null;
  payload?: any;
}

export interface SenadoMateriasFilter {
  papel?: string;
  sigla?: string;
  ano?: number;
  tramitando?: boolean;
  sector?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

@Injectable()
export class SenadoRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async upsertMateriasBatch(items: SenadoMateriaUpsert[]): Promise<number> {
    let upserted = 0;
    for (let offset = 0; offset < items.length; offset += CHUNK_SIZE) {
      const slice = items.slice(offset, offset + CHUNK_SIZE);
      const dedup = new Map<number, SenadoMateriaUpsert>();
      for (const item of slice) {
        if (item.codigo_materia) dedup.set(item.codigo_materia, item);
      }
      const chunk = [...dedup.values()];
      if (!chunk.length) continue;

      const vals: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (const m of chunk) {
        vals.push(
          `($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`,
        );
        params.push(
          m.codigo_materia,
          m.id_processo ?? null,
          m.sigla,
          m.numero ?? null,
          m.ano ?? null,
          m.identificacao,
          m.ementa ?? null,
          m.autoria ?? null,
          m.papel,
          m.colegiado_sigla ?? null,
          m.colegiado_nome ?? null,
          m.situacao_atual ?? null,
          m.tramitando,
          m.data_apresentacao ? String(m.data_apresentacao).slice(0, 10) : null,
          m.data_ultima_atualizacao ? String(m.data_ultima_atualizacao).slice(0, 10) : null,
          m.url_documento ?? null,
          JSON.stringify(m.payload ?? {}),
        );
      }

      await this.pool.query(
        `INSERT INTO senado_materias (
           codigo_materia, id_processo, sigla, numero, ano, identificacao, ementa,
           autoria, papel, colegiado_sigla, colegiado_nome, situacao_atual,
           tramitando, data_apresentacao, data_ultima_atualizacao, url_documento, payload
         ) VALUES ${vals.join(', ')}
         ON CONFLICT (codigo_materia) DO UPDATE SET
           id_processo             = COALESCE(EXCLUDED.id_processo, senado_materias.id_processo),
           identificacao           = EXCLUDED.identificacao,
           ementa                  = COALESCE(EXCLUDED.ementa, senado_materias.ementa),
           papel                   = CASE
                                       WHEN senado_materias.papel = 'autoria' THEN 'autoria'
                                       ELSE EXCLUDED.papel
                                     END,
           colegiado_sigla         = COALESCE(EXCLUDED.colegiado_sigla, senado_materias.colegiado_sigla),
           colegiado_nome          = COALESCE(EXCLUDED.colegiado_nome, senado_materias.colegiado_nome),
           situacao_atual          = COALESCE(EXCLUDED.situacao_atual, senado_materias.situacao_atual),
           tramitando              = EXCLUDED.tramitando,
           data_ultima_atualizacao = COALESCE(EXCLUDED.data_ultima_atualizacao, senado_materias.data_ultima_atualizacao),
           url_documento           = COALESCE(EXCLUDED.url_documento, senado_materias.url_documento),
           payload                 = EXCLUDED.payload,
           updated_at              = NOW()`,
        params,
      );
      upserted += chunk.length;
    }
    return upserted;
  }

  async upsertVotacoesBatch(
    items: Array<{
      codigo_sessao_votacao: number;
      codigo_sessao?: number | null;
      codigo_materia?: number | null;
      id_processo?: number | null;
      identificacao?: string | null;
      sigla?: string | null;
      numero?: string | null;
      ano?: number | null;
      data_sessao?: string | null;
      descricao_votacao?: string | null;
      ementa?: string | null;
      resultado?: string | null;
      voto_senadora?: string | null;
      total_sim?: number | null;
      total_nao?: number | null;
      total_abstencao?: number | null;
      payload?: any;
    }>,
  ): Promise<number> {
    let upserted = 0;
    for (let offset = 0; offset < items.length; offset += CHUNK_SIZE) {
      const dedup = new Map<number, (typeof items)[number]>();
      for (const it of items.slice(offset, offset + CHUNK_SIZE)) {
        if (it.codigo_sessao_votacao) dedup.set(it.codigo_sessao_votacao, it);
      }
      const chunk = [...dedup.values()];
      if (!chunk.length) continue;

      const vals: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (const v of chunk) {
        vals.push(
          `($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`,
        );
        params.push(
          v.codigo_sessao_votacao,
          v.codigo_sessao ?? null,
          v.codigo_materia ?? null,
          v.id_processo ?? null,
          v.identificacao ?? null,
          v.sigla ?? null,
          v.numero ?? null,
          v.ano ?? null,
          v.data_sessao ?? null,
          v.descricao_votacao ?? null,
          v.ementa ?? null,
          v.resultado ?? null,
          v.voto_senadora ?? null,
          v.total_sim ?? null,
          v.total_nao ?? null,
          v.total_abstencao ?? null,
          JSON.stringify(v.payload ?? {}),
        );
      }

      await this.pool.query(
        `INSERT INTO senado_votacoes (
           codigo_sessao_votacao, codigo_sessao, codigo_materia, id_processo,
           identificacao, sigla, numero, ano, data_sessao, descricao_votacao,
           ementa, resultado, voto_senadora, total_sim, total_nao, total_abstencao, payload
         ) VALUES ${vals.join(', ')}
         ON CONFLICT (codigo_sessao_votacao) DO UPDATE SET
           resultado       = EXCLUDED.resultado,
           voto_senadora   = COALESCE(EXCLUDED.voto_senadora, senado_votacoes.voto_senadora),
           total_sim       = EXCLUDED.total_sim,
           total_nao       = EXCLUDED.total_nao,
           total_abstencao = EXCLUDED.total_abstencao,
           payload         = EXCLUDED.payload,
           updated_at      = NOW()`,
        params,
      );
      upserted += chunk.length;
    }
    return upserted;
  }

  async upsertPronunciamentosBatch(
    items: Array<{
      codigo_pronunciamento: number;
      data_pronunciamento: string;
      tipo_uso_palavra?: string | null;
      casa_sigla?: string | null;
      partido_na_data?: string | null;
      uf_na_data?: string | null;
      resumo?: string | null;
      indexacao?: string | null;
      url_texto?: string | null;
      payload?: any;
    }>,
  ): Promise<number> {
    let upserted = 0;
    for (let offset = 0; offset < items.length; offset += CHUNK_SIZE) {
      const dedup = new Map<number, (typeof items)[number]>();
      for (const it of items.slice(offset, offset + CHUNK_SIZE)) {
        if (it.codigo_pronunciamento && it.data_pronunciamento) {
          dedup.set(it.codigo_pronunciamento, it);
        }
      }
      const chunk = [...dedup.values()];
      if (!chunk.length) continue;

      const vals: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (const d of chunk) {
        vals.push(`($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`);
        params.push(
          d.codigo_pronunciamento,
          d.data_pronunciamento.slice(0, 10),
          d.tipo_uso_palavra ?? null,
          d.casa_sigla ?? 'SF',
          d.partido_na_data ?? 'REDE',
          d.uf_na_data ?? 'CE',
          d.resumo ?? null,
          d.indexacao ?? null,
          d.url_texto ?? null,
          JSON.stringify(d.payload ?? {}),
        );
      }

      await this.pool.query(
        `INSERT INTO senado_pronunciamentos (
           codigo_pronunciamento, data_pronunciamento, tipo_uso_palavra, casa_sigla,
           partido_na_data, uf_na_data, resumo, indexacao, url_texto, payload
         ) VALUES ${vals.join(', ')}
         ON CONFLICT (codigo_pronunciamento) DO UPDATE SET
           resumo     = COALESCE(EXCLUDED.resumo, senado_pronunciamentos.resumo),
           indexacao  = COALESCE(EXCLUDED.indexacao, senado_pronunciamentos.indexacao),
           url_texto  = COALESCE(EXCLUDED.url_texto, senado_pronunciamentos.url_texto),
           payload    = EXCLUDED.payload,
           updated_at = NOW()`,
        params,
      );
      upserted += chunk.length;
    }
    return upserted;
  }

  async upsertComissoesBatch(
    items: Array<{
      codigo_comissao: number;
      sigla_comissao: string;
      nome_comissao: string;
      casa_comissao?: string | null;
      participacao: string;
      data_inicio?: string | null;
      data_fim?: string | null;
      ativa: boolean;
      payload?: any;
    }>,
  ): Promise<number> {
    let upserted = 0;
    for (let offset = 0; offset < items.length; offset += CHUNK_SIZE) {
      const dedup = new Map<string, (typeof items)[number]>();
      for (const c of items.slice(offset, offset + CHUNK_SIZE)) {
        if (!c.codigo_comissao) continue;
        const start = c.data_inicio ? c.data_inicio.slice(0, 10) : '2027-02-01';
        dedup.set(`${c.codigo_comissao}:${c.participacao}:${start}`, { ...c, data_inicio: start });
      }
      const chunk = [...dedup.values()];
      if (!chunk.length) continue;

      const vals: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (const c of chunk) {
        vals.push(`($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`);
        params.push(
          c.codigo_comissao,
          c.sigla_comissao,
          c.nome_comissao,
          c.casa_comissao ?? 'SF',
          c.participacao,
          c.data_inicio ?? '2027-02-01',
          c.data_fim ? c.data_fim.slice(0, 10) : null,
          c.ativa,
          JSON.stringify(c.payload ?? {}),
        );
      }

      await this.pool.query(
        `INSERT INTO senado_comissoes (
           codigo_comissao, sigla_comissao, nome_comissao, casa_comissao,
           participacao, data_inicio, data_fim, ativa, payload
         ) VALUES ${vals.join(', ')}
         ON CONFLICT (codigo_comissao, participacao, data_inicio) DO UPDATE SET
           sigla_comissao = EXCLUDED.sigla_comissao,
           nome_comissao  = EXCLUDED.nome_comissao,
           data_fim       = EXCLUDED.data_fim,
           ativa          = EXCLUDED.ativa,
           payload        = EXCLUDED.payload,
           updated_at     = NOW()`,
        params,
      );
      upserted += chunk.length;
    }
    return upserted;
  }

  async summary() {
    const { rows } = await this.pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM senado_materias)                                       AS total_materias,
        (SELECT COUNT(*)::int FROM senado_materias WHERE papel = 'autoria')               AS autorias,
        (SELECT COUNT(*)::int FROM senado_materias WHERE papel = 'relatoria')             AS relatorias,
        (SELECT COUNT(*)::int FROM senado_materias WHERE tramitando = true)               AS em_tramitacao,
        (SELECT COUNT(*)::int FROM senado_votacoes)                                       AS votacoes,
        (SELECT COUNT(*)::int FROM senado_pronunciamentos)                                AS pronunciamentos,
        (SELECT COUNT(*)::int FROM senado_comissoes WHERE ativa = true)                   AS comissoes_ativas,
        (SELECT MAX(updated_at) FROM senado_materias)                                     AS last_sync_at
    `);
    return rows[0];
  }

  async listMaterias(filter: SenadoMateriasFilter) {
    const where: string[] = [];
    const params: any[] = [];
    let i = 1;

    if (filter.papel)  { where.push(`sm.papel = $${i++}`);             params.push(filter.papel); }
    if (filter.sigla)  { where.push(`UPPER(sm.sigla) = UPPER($${i++})`); params.push(filter.sigla); }
    if (filter.ano)    { where.push(`sm.ano = $${i++}`);               params.push(filter.ano); }
    if (typeof filter.tramitando === 'boolean') {
      where.push(`sm.tramitando = $${i++}`);
      params.push(filter.tramitando);
    }
    if (filter.sector) { where.push(`sm.sector = $${i++}`);            params.push(filter.sector); }
    if (filter.search) {
      where.push(`(sm.identificacao ILIKE $${i} OR sm.ementa ILIKE $${i} OR sm.situacao_atual ILIKE $${i})`);
      params.push(`%${filter.search}%`);
      i++;
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(Math.max(Number(filter.limit) || 50, 1), 200);
    const offset = Math.max(Number(filter.offset) || 0, 0);
    params.push(limit, offset);

    const [{ rows }, { rows: cnt }] = await Promise.all([
      this.pool.query(
        `SELECT sm.id, sm.codigo_materia, sm.id_processo, sm.sigla, sm.numero, sm.ano,
                sm.identificacao, sm.ementa, sm.autoria, sm.papel,
                sm.colegiado_sigla, sm.colegiado_nome, sm.situacao_atual,
                sm.tramitando, sm.data_apresentacao, sm.data_ultima_atualizacao,
                sm.url_documento, sm.sector,
                COUNT(d.id)::int AS linked_demands_count
           FROM senado_materias sm
           LEFT JOIN demands d ON d.senado_materia_id = sm.id
           ${whereSql}
          GROUP BY sm.id
          ORDER BY sm.data_apresentacao DESC NULLS LAST, sm.id DESC
          LIMIT $${i} OFFSET $${i + 1}`,
        params,
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS c FROM senado_materias sm ${whereSql}`,
        params.slice(0, -2),
      ),
    ]);

    return { rows, total: cnt[0]?.c ?? 0 };
  }

  async listVotacoes(limit = 50, offset = 0, search?: string) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const safeOffset = Math.max(Number(offset) || 0, 0);
    const params: any[] = [];
    let where = '';
    let i = 1;
    if (search) {
      where = `WHERE (identificacao ILIKE $1 OR descricao_votacao ILIKE $1 OR ementa ILIKE $1)`;
      params.push(`%${search}%`);
      i = 2;
    }
    params.push(safeLimit, safeOffset);

    const [{ rows }, { rows: cnt }] = await Promise.all([
      this.pool.query(
        `SELECT id, codigo_sessao_votacao, codigo_materia, identificacao, sigla, numero, ano,
                data_sessao, descricao_votacao, ementa, resultado, voto_senadora,
                total_sim, total_nao, total_abstencao
           FROM senado_votacoes
           ${where}
          ORDER BY data_sessao DESC NULLS LAST, id DESC
          LIMIT $${i} OFFSET $${i + 1}`,
        params,
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS c FROM senado_votacoes ${where}`,
        search ? [params[0]] : [],
      ),
    ]);
    return { rows, total: cnt[0]?.c ?? 0 };
  }

  async listPronunciamentos(limit = 50, offset = 0, search?: string) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const safeOffset = Math.max(Number(offset) || 0, 0);
    const params: any[] = [];
    let where = '';
    let i = 1;
    if (search) {
      where = `WHERE (resumo ILIKE $1 OR indexacao ILIKE $1)`;
      params.push(`%${search}%`);
      i = 2;
    }
    params.push(safeLimit, safeOffset);

    const [{ rows }, { rows: cnt }] = await Promise.all([
      this.pool.query(
        `SELECT id, codigo_pronunciamento, data_pronunciamento, tipo_uso_palavra,
                casa_sigla, resumo, indexacao, url_texto, url_video, url_audio
           FROM senado_pronunciamentos
           ${where}
          ORDER BY data_pronunciamento DESC, id DESC
          LIMIT $${i} OFFSET $${i + 1}`,
        params,
      ),
      this.pool.query(
        `SELECT COUNT(*)::int AS c FROM senado_pronunciamentos ${where}`,
        search ? [params[0]] : [],
      ),
    ]);
    return { rows, total: cnt[0]?.c ?? 0 };
  }

  async listComissoes(ativasOnly = false) {
    const { rows } = await this.pool.query(
      `SELECT id, codigo_comissao, sigla_comissao, nome_comissao, casa_comissao,
              participacao, cargo, data_inicio, data_fim, ativa
         FROM senado_comissoes
        ${ativasOnly ? 'WHERE ativa = true' : ''}
        ORDER BY ativa DESC, casa_comissao ASC, sigla_comissao ASC`,
    );
    return rows;
  }
}
