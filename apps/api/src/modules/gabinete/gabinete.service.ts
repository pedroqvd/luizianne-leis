import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../infra/database/database.module';
import { CacheService } from '../../infra/cache/cache.service';
import { SenadoService } from '../senado/senado.module';
import { normalizeMunicipalityKey, parseTseImportPayload } from './tse-importer.util';

export const CABINET_SECTORS = [
  { slug: 'saude',                         label: 'Saúde' },
  { slug: 'educacao',                      label: 'Educação' },
  { slug: 'cultura',                       label: 'Cultura' },
  { slug: 'direitos_humanos',              label: 'Direitos Humanos' },
  { slug: 'mulheres_juventude',            label: 'Mulheres & Juventude' },
  { slug: 'agricultura_recursos_hidricos', label: 'Agricultura & Recursos Hídricos' },
  { slug: 'infraestrutura',                label: 'Infraestrutura' },
] as const;

@Injectable()
export class GabineteService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly cache: CacheService,
    private readonly senado: SenadoService,
  ) {}

  async globalSearch(rawQuery: string, limit = 6) {
    const q = (rawQuery ?? '').trim();
    if (q.length < 2) {
      return {
        query: q,
        municipalities: [],
        stakeholders: [],
        contacts: [],
        demands: [],
        emendas: [],
        legislativo: [],
      };
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 6, 1), 15);
    const ilike = `%${q}%`;

    const [munRes, stkRes, contRes, demRes, emRes, senMatRes, camPropRes] = await Promise.all([
      this.pool.query(
        `SELECT cm.id, cm.ibge_code, cm.name, cm.macro_region, cm.population,
                cm.votes_senado_2026, cm.pct_senado_2026, cm.rank_senado_2026,
                s.leader_name AS mayor_name, s.party AS mayor_party, s.relationship_status
           FROM ceara_municipalities cm
           LEFT JOIN stakeholders s
             ON s.municipality_ibge = cm.ibge_code AND s.type = 'prefeitura'
          WHERE cm.name ILIKE $1 OR cm.ibge_code ILIKE $1
          ORDER BY cm.population DESC NULLS LAST
          LIMIT $2`,
        [ilike, safeLimit],
      ),
      this.pool.query(
        `SELECT id, type, sub_type, name, short_name, leader_name, leader_role, party,
                municipality_id, municipality_ibge, municipality_name, relationship_status,
                meetings_count, demands_count, emendas_pago_total, deliveries_completed_count
           FROM v_stakeholder_relationship_summary
          WHERE active = true
            AND (name ILIKE $1 OR short_name ILIKE $1 OR leader_name ILIKE $1 OR municipality_name ILIKE $1)
          ORDER BY
            CASE WHEN type = 'prefeitura' THEN 1 ELSE 0 END ASC,
            demands_count DESC
          LIMIT $2`,
        [ilike, safeLimit],
      ),
      this.pool.query(
        `SELECT cc.id, cc.full_name, cc.organization_name, cc.role_title, cc.phone,
                cc.visits_count, cc.last_visit_at, cm.name AS municipality_name
           FROM cabinet_contacts cc
           LEFT JOIN ceara_municipalities cm ON cm.id = cc.municipality_id
          WHERE cc.full_name ILIKE $1
             OR cc.organization_name ILIKE $1
             OR cc.phone ILIKE $1
             OR cc.social_handle ILIKE $1
          ORDER BY cc.visits_count DESC, cc.last_visit_at DESC NULLS LAST
          LIMIT $2`,
        [ilike, safeLimit],
      ),
      this.pool.query(
        `SELECT d.id, d.title, d.sector, d.demand_type, d.status, d.urgency, d.importance,
                d.estimated_value, d.municipality_ibge,
                COALESCE(s.short_name, s.name, d.requester_name) AS requester_label,
                cm.name AS municipality_name
           FROM demands d
           LEFT JOIN stakeholders s ON s.id = d.stakeholder_id
           LEFT JOIN ceara_municipalities cm ON cm.id = d.municipality_id
          WHERE d.title ILIKE $1 OR d.requester_name ILIKE $1 OR d.protocol_number ILIKE $1
          ORDER BY
            CASE d.urgency WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END ASC,
            d.updated_at DESC
          LIMIT $2`,
        [ilike, safeLimit],
      ),
      this.pool.query(
        `SELECT eo.id, eo.ano, eo.casa, eo.codigo_emenda, eo.numero_emenda, eo.tipo_emenda,
                eo.descricao, eo.valor_dotacao, eo.valor_pago,
                COALESCE(et.real_municipality_name, eo.municipio) AS municipio_display,
                s.name AS stakeholder_name, et.execution_stage
           FROM emendas_orcamentarias eo
           LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
           LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
          WHERE eo.codigo_emenda ILIKE $1
             OR eo.descricao ILIKE $1
             OR eo.municipio ILIKE $1
             OR et.real_municipality_name ILIKE $1
             OR s.name ILIKE $1
          ORDER BY eo.ano DESC, eo.valor_dotacao DESC NULLS LAST
          LIMIT $2`,
        [ilike, safeLimit],
      ),
      this.pool.query(
        `SELECT id, 'SF' AS casa, identificacao AS code, ementa AS summary,
                situacao_atual AS status, ano
           FROM senado_materias
          WHERE identificacao ILIKE $1 OR ementa ILIKE $1
          ORDER BY ano DESC NULLS LAST, id DESC
          LIMIT $2`,
        [ilike, Math.ceil(safeLimit / 2)],
      ),
      this.pool.query(
        `SELECT id, 'CD' AS casa, (type || ' ' || number || '/' || year) AS code,
                COALESCE(summary, title) AS summary, status, year AS ano
           FROM propositions
          WHERE title ILIKE $1 OR summary ILIKE $1 OR (type || ' ' || number || '/' || year) ILIKE $1
          ORDER BY year DESC NULLS LAST, id DESC
          LIMIT $2`,
        [ilike, Math.ceil(safeLimit / 2)],
      ),
    ]);

    return {
      query: q,
      municipalities: munRes.rows,
      stakeholders: stkRes.rows,
      contacts: contRes.rows,
      demands: demRes.rows,
      emendas: emRes.rows,
      legislativo: [...senMatRes.rows, ...camPropRes.rows],
    };
  }

  async painelOverview() {
    return this.cache.wrap('v2.4:painel:overview', 60, async () => {
      const [
        urgentDemands,
        bottleneckEmendas,
        closingEditais,
        sectorRows,
        globalCounts,
        senadoSummary,
      ] = await Promise.all([
        this.pool.query(`
          SELECT d.id, d.title, d.sector, d.demand_type, d.status, d.urgency, d.importance,
                 d.due_date, d.estimated_value,
                 COALESCE(s.short_name, s.name, d.requester_name) AS stakeholder_name,
                 s.type AS stakeholder_type,
                 cm.name AS municipality_name, cm.ibge_code AS municipality_ibge
            FROM demands d
            LEFT JOIN stakeholders s ON s.id = d.stakeholder_id
            LEFT JOIN ceara_municipalities cm ON cm.id = d.municipality_id
           WHERE d.status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado')
             AND (d.urgency IN ('urgente', 'alta') OR d.status = 'aguardando' OR d.notes ILIKE '%retorno%' OR (d.due_date IS NOT NULL AND d.due_date <= CURRENT_DATE + INTERVAL '14 days'))
           ORDER BY
             CASE WHEN d.due_date IS NOT NULL AND d.due_date <= CURRENT_DATE + INTERVAL '7 days' THEN 0 ELSE 1 END ASC,
             CASE d.urgency WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END ASC,
             d.estimated_value DESC NULLS LAST
           LIMIT 8
        `),
        this.pool.query(`
          SELECT et.id, et.emenda_id, eo.ano, eo.codigo_emenda,
                 COALESCE(et.valor_cota_luizianne, eo.valor_dotacao) AS valor_dotacao,
                 COALESCE(eo.valor_pago_total, eo.valor_pago) AS valor_pago,
                 et.execution_stage,
                 COALESCE(et.bottleneck_reason, CASE WHEN et.execution_stage = 'no_estado_aguardando_repasse' THEN 'Recurso no Governo do Estado aguardando repasse ao município/entidade' ELSE NULL END) AS bottleneck_reason,
                 COALESCE(et.real_municipality_name, eo.municipio) AS municipio_name,
                 s.name AS stakeholder_name
            FROM emenda_tracking et
            JOIN emendas_orcamentarias eo ON eo.id = et.emenda_id
            LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
           WHERE et.execution_stage IN ('travado_pendencia', 'no_estado_aguardando_repasse')
              OR EXISTS (
                SELECT 1 FROM emenda_allocations ea
                 WHERE ea.emenda_id = eo.id
                   AND (ea.execution_stage IN ('travado_pendencia', 'no_estado_aguardando_repasse') OR ea.tipo_destinacao = 'ficou_governo_estado_pendente')
              )
           ORDER BY COALESCE(et.valor_cota_luizianne, eo.valor_dotacao) DESC NULLS LAST
           LIMIT 6
        `),
        this.pool.query(`
          SELECT e.id, e.titulo, e.ministerio, e.ministerio_sigla, e.categoria_tematica,
                 e.valor_estimado, e.data_encerramento,
                 COUNT(eat.id)::int AS matches_count
            FROM editais e
            LEFT JOIN edital_authority_tracking eat ON eat.edital_id = e.id
           WHERE e.situacao = 'aberto'
             AND (e.data_encerramento IS NULL OR e.data_encerramento >= CURRENT_DATE)
             AND (e.data_encerramento IS NULL OR e.data_encerramento <= CURRENT_DATE + INTERVAL '30 days')
           GROUP BY e.id
           ORDER BY e.data_encerramento ASC NULLS LAST, matches_count DESC
           LIMIT 6
        `),
        this.pool.query(`
          WITH d_sec AS (
            SELECT sector,
                   COUNT(*)::int AS total_demands,
                   COUNT(*) FILTER (WHERE urgency = 'urgente' AND status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado'))::int AS urgent_demands,
                   COALESCE(SUM(estimated_value), 0)::numeric(14,2) AS requested_value
              FROM demands
             GROUP BY sector
          ),
          e_sec AS (
            SELECT COALESCE(et.sector, public.normalize_cabinet_sector(eo.descricao_funcao || ' ' || COALESCE(eo.descricao, ''))) AS sector,
                   COUNT(*)::int AS total_emendas,
                   COALESCE(SUM(eo.valor_dotacao), 0)::numeric(14,2) AS dotacao_total,
                   COALESCE(SUM(eo.valor_pago), 0)::numeric(14,2) AS pago_total,
                   COUNT(*) FILTER (WHERE et.execution_stage = 'entregue_inaugurado')::int AS entregas_concluidas
              FROM emendas_orcamentarias eo
              LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
             GROUP BY 1
          )
          SELECT s.slug,
                 COALESCE(d_sec.total_demands, 0)         AS total_demands,
                 COALESCE(d_sec.urgent_demands, 0)        AS urgent_demands,
                 COALESCE(d_sec.requested_value, 0)       AS requested_value,
                 COALESCE(e_sec.total_emendas, 0)         AS total_emendas,
                 COALESCE(e_sec.dotacao_total, 0)         AS dotacao_total,
                 COALESCE(e_sec.pago_total, 0)            AS pago_total,
                 COALESCE(e_sec.entregas_concluidas, 0)   AS entregas_concluidas
            FROM (
              VALUES
                ('saude'),
                ('educacao'),
                ('cultura'),
                ('direitos_humanos'),
                ('mulheres_juventude'),
                ('agricultura_recursos_hidricos'),
                ('infraestrutura')
            ) AS s(slug)
            LEFT JOIN d_sec ON d_sec.sector = s.slug
            LEFT JOIN e_sec ON e_sec.sector = s.slug
        `),
        this.pool.query(`
          SELECT
            (SELECT COUNT(*)::int FROM ceara_municipalities)                                        AS municipios_total,
            (SELECT COALESCE(SUM(votes_senado_2026), 0)::bigint FROM ceara_municipalities)          AS votos_senado_2026_total,
            (SELECT COUNT(*)::int FROM stakeholders WHERE type = 'prefeitura' AND relationship_status IN ('aliado_prioritario', 'base_elmano_luizianne')) AS prefeituras_aliadas,
            (SELECT COUNT(*)::int FROM stakeholders WHERE type IN ('instituicao_publica', 'osc_movimento') AND active = true) AS instituicoes_parceiras,
            (SELECT COUNT(*)::int FROM demands WHERE status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado')) AS demandas_abertas,
            (SELECT COUNT(*)::int FROM demands WHERE urgency = 'urgente' AND status NOT IN ('atendida', 'resolvido', 'arquivada', 'arquivado')) AS demandas_urgentes,
            (SELECT COALESCE(SUM(valor_pago), 0)::numeric(14,2) FROM emendas_orcamentarias)         AS emendas_pagas_historico,
            (SELECT COUNT(*)::int FROM propositions)                                                AS camara_proposicoes_acervo,
            (SELECT COUNT(*)::int FROM presence_records)                                            AS presencas_registradas
        `),
        this.senado.summary(),
      ]);
      const radarAntiPerda = await this.radarAntiPerdaResumo();

      const labelMap = new Map<string, string>(CABINET_SECTORS.map((c) => [c.slug, c.label]));
      const sectors = sectorRows.rows.map((r) => ({
        ...r,
        label: labelMap.get(r.slug) ?? r.slug,
      }));

      return {
        kpis: globalCounts.rows[0],
        senado: senadoSummary,
        atencao_imediata: {
          demandas_urgentes: urgentDemands.rows,
          emendas_travadas: bottleneckEmendas.rows,
          editais_encerrando: closingEditais.rows,
          radar_anti_perda: radarAntiPerda,
        },
        setores: sectors,
      };
    });
  }

  /**
   * Radar anti-perda (Emendas v3 / M2): emendas da Luizianne com risco de perda do recurso —
   * RAP cancelado ou inscrito não pago, ou prazo de regularização vencido/vencendo em até 30 dias.
   * Tolerante à ausência da migration 033 (retorna null em vez de derrubar o painel).
   */
  private async radarAntiPerdaResumo() {
    try {
      const { rows } = await this.pool.query(`
        WITH base AS (
          SELECT eo.id, eo.ano, eo.codigo_emenda,
                 COALESCE(et.objeto_titulo, eo.descricao) AS objeto,
                 COALESCE(et.valor_cota_luizianne, eo.valor_dotacao, 0)::numeric(16,2) AS valor,
                 COALESCE(eo.valor_resto_cancelado, 0) AS rap_cancelado,
                 GREATEST(COALESCE(eo.valor_resto_inscrito, 0) - COALESCE(eo.valor_resto_pago, 0) - COALESCE(eo.valor_resto_cancelado, 0), 0) AS rap_aberto,
                 et.prazo_regularizacao,
                 (et.prazo_regularizacao - CURRENT_DATE)::int AS dias_para_prazo,
                 COALESCE(et.execution_stage, '') AS stage
            FROM emendas_orcamentarias eo
            LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
           WHERE (eo.nome_autor IS NULL OR btrim(eo.nome_autor) = '' OR eo.nome_autor ILIKE '%LUIZIANNE%')
        )
        SELECT id, ano, codigo_emenda, objeto, valor, rap_cancelado, rap_aberto, prazo_regularizacao, dias_para_prazo,
               CASE
                 WHEN rap_cancelado > 0
                   OR (stage <> 'entregue_inaugurado' AND dias_para_prazo IS NOT NULL AND dias_para_prazo <= 10)
                   OR (rap_aberto > 0 AND ano <= EXTRACT(YEAR FROM CURRENT_DATE)::int - 2)
                 THEN 'critico'
                 ELSE 'alto'
               END AS nivel
          FROM base
         WHERE rap_cancelado > 0
            OR rap_aberto > 0.01
            OR (stage <> 'entregue_inaugurado' AND dias_para_prazo IS NOT NULL AND dias_para_prazo <= 30)
         ORDER BY CASE WHEN rap_cancelado > 0 OR (dias_para_prazo IS NOT NULL AND dias_para_prazo <= 10) THEN 0 ELSE 1 END,
                  dias_para_prazo ASC NULLS LAST,
                  valor DESC
         LIMIT 50
      `);
      return {
        total: rows.length,
        criticos: rows.filter((r: any) => r.nivel === 'critico').length,
        valor_em_risco: rows.reduce((acc: number, r: any) => acc + Number(r.valor ?? 0), 0),
        itens: rows.slice(0, 6),
      };
    } catch {
      // Tabela/colunas da 033 ausentes ou erro pontual: o painel segue sem o radar.
      return null;
    }
  }

  async territorioOverview() {
    return this.cache.wrap('v2.5:territorio:overview', 60, async () => {
      const [{ rows: municipalities }, { rows: institutions }] = await Promise.all([
        this.pool.query(`
          WITH inst_by_mun AS (
            SELECT municipality_id,
                   COUNT(*)::int AS institutions_count,
                   COALESCE(SUM(demands_count), 0)::int AS inst_demands_count,
                   COALESCE(SUM(emendas_pago_total), 0)::numeric(14,2) AS inst_emendas_pago_total
              FROM v_stakeholder_relationship_summary
             WHERE type <> 'prefeitura' AND active = true AND municipality_id IS NOT NULL
             GROUP BY municipality_id
          ),
          pres_by_mun AS (
            SELECT municipality_id,
                   COUNT(DISTINCT presence_id)::int AS total_meetings_count,
                   MAX(date)::text AS latest_city_presence_date
              FROM (
                SELECT id AS presence_id, municipality_id, date
                  FROM presence_records
                 WHERE municipality_id IS NOT NULL
                UNION
                SELECT pr.id AS presence_id, pa.municipality_id, pr.date
                  FROM presence_attendees pa
                  JOIN presence_records pr ON pr.id = pa.presence_id
                 WHERE pa.municipality_id IS NOT NULL
              ) pm
             GROUP BY municipality_id
          ),
          dem_by_mun AS (
            SELECT municipality_id,
                   COUNT(*)::int AS total_demands_count
              FROM demands
             WHERE municipality_id IS NOT NULL
             GROUP BY municipality_id
          )
          SELECT cm.id, cm.ibge_code, cm.name, cm.macro_region, cm.population,
                 cm.votes_senado_2026, cm.pct_senado_2026, cm.rank_senado_2026,
                 cm.votes_deputada_2022, cm.pct_deputada_2022, cm.rank_deputada_2022,
                 pref.id                         AS prefeitura_stakeholder_id,
                 pref.leader_name                AS mayor_name,
                 pref.vice_leader_name           AS vice_mayor_name,
                 pref.party                      AS mayor_party,
                 pref.relationship_status        AS relationship_status,
                 COALESCE(pref.last_meeting_at::text, pbm.latest_city_presence_date) AS last_meeting_at,
                 COALESCE(pref.meetings_count, 0)          AS prefeitura_meetings_count,
                 COALESCE(pref.demands_count, 0)           AS prefeitura_demands_count,
                 COALESCE(pref.emendas_pago_total, 0)      AS prefeitura_emendas_pago,
                 COALESCE(pref.deliveries_completed_count, 0) AS prefeitura_deliveries,
                 COALESCE(inst.institutions_count, 0)      AS institutions_count,
                 COALESCE(inst.inst_demands_count, 0)      AS institutions_demands_count,
                 COALESCE(inst.inst_emendas_pago_total, 0) AS institutions_emendas_pago,
                 GREATEST(COALESCE(pbm.total_meetings_count, 0), COALESCE(pref.meetings_count, 0)) AS total_meetings_count,
                 GREATEST(COALESCE(dbm.total_demands_count, 0), COALESCE(pref.demands_count, 0) + COALESCE(inst.inst_demands_count, 0)) AS total_demands_count
            FROM ceara_municipalities cm
            LEFT JOIN v_stakeholder_relationship_summary pref
              ON pref.municipality_id = cm.id AND pref.type = 'prefeitura'
            LEFT JOIN inst_by_mun inst
              ON inst.municipality_id = cm.id
            LEFT JOIN pres_by_mun pbm
              ON pbm.municipality_id = cm.id
            LEFT JOIN dem_by_mun dbm
              ON dbm.municipality_id = cm.id
           ORDER BY cm.votes_senado_2026 DESC NULLS LAST, cm.name ASC
        `),
        this.pool.query(`
          SELECT v.id, v.stakeholder_slug, v.type, v.sub_type, v.name, v.short_name,
                 v.leader_name, v.leader_role, v.party, v.relationship_status,
                 v.municipality_id, v.municipality_ibge, v.municipality_name, v.macro_region,
                 v.sectors, v.phone, v.email, v.last_meeting_at, v.meetings_count, v.demands_count,
                 v.demands_open_count, v.emendas_pago_total, v.deliveries_completed_count,
                 st.public_notes, st.confidential_notes
            FROM v_stakeholder_relationship_summary v
            JOIN stakeholders st ON st.id = v.id
           WHERE v.type <> 'prefeitura' AND v.active = true
           ORDER BY v.demands_count DESC, v.name ASC
        `),
      ]);

      const totals = municipalities.reduce(
        (acc, m) => {
          acc.votes2026 += Number(m.votes_senado_2026 ?? 0);
          acc.votes2022 += Number(m.votes_deputada_2022 ?? 0);
          if (m.rank_senado_2026 === 1) acc.firstPlaceCities += 1;
          if (
            m.relationship_status === 'aliado_prioritario' ||
            m.relationship_status === 'base_elmano_luizianne'
          ) {
            acc.alliedMayors += 1;
          }
          return acc;
        },
        { votes2026: 0, votes2022: 0, firstPlaceCities: 0, alliedMayors: 0 },
      );

      return {
        totals: {
          ...totals,
          municipalitiesCount: municipalities.length,
          institutionsCount: institutions.length,
        },
        municipalities,
        institutions,
      };
    });
  }

  async getMunicipalityDossier(ibgeOrId: string) {
    const isIbge = /^\d{7}$/.test(ibgeOrId);
    const { rows: munRows } = await this.pool.query(
      `SELECT * FROM ceara_municipalities WHERE ${isIbge ? 'ibge_code = $1' : 'id = $1::int'} LIMIT 1`,
      [ibgeOrId],
    );
    const municipality = munRows[0];
    if (!municipality) {
      throw new NotFoundException('Município não encontrado');
    }

    const [
      { rows: stakeholders },
      { rows: electoral },
      { rows: demands },
      { rows: presences },
      { rows: emendas },
    ] = await Promise.all([
      this.pool.query(
        `SELECT v.*, st.public_notes, st.confidential_notes
           FROM v_stakeholder_relationship_summary v
           JOIN stakeholders st ON st.id = v.id
          WHERE v.municipality_id = $1 AND v.active = true
          ORDER BY CASE WHEN v.type = 'prefeitura' THEN 0 ELSE 1 END, v.name ASC`,
        [municipality.id],
      ),
      this.pool.query(
        `SELECT * FROM ceara_electoral_results
          WHERE municipality_id = $1
          ORDER BY election_year DESC, office ASC`,
        [municipality.id],
      ),
      this.pool.query(
        `SELECT d.*, s.name AS stakeholder_name, s.type AS stakeholder_type
           FROM demands d
           LEFT JOIN stakeholders s ON s.id = d.stakeholder_id
          WHERE d.municipality_id = $1
          ORDER BY CASE d.urgency WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END, d.updated_at DESC`,
        [municipality.id],
      ),
      this.pool.query(
        `SELECT pr.*, s.name AS stakeholder_name, s.type AS stakeholder_type,
                COALESCE(
                  (SELECT json_agg(json_build_object(
                     'name', pa.attendee_name,
                     'org', pa.organization_name,
                     'role', pa.role_title,
                     'phone', pa.phone
                   ) ORDER BY pa.position_order)
                   FROM presence_attendees pa WHERE pa.presence_id = pr.id),
                  '[]'::json
                ) AS attendees
           FROM presence_records pr
           LEFT JOIN stakeholders s ON s.id = pr.stakeholder_id
          WHERE pr.municipality_id = $1
             OR EXISTS (
               SELECT 1 FROM presence_attendees pa
                WHERE pa.presence_id = pr.id AND pa.municipality_id = $1
             )
          ORDER BY pr.date DESC, pr.id DESC`,
        [municipality.id],
      ),
      this.pool.query(
        `SELECT eo.id, eo.ano, eo.casa, eo.codigo_emenda, eo.numero_emenda, eo.tipo_emenda,
                COALESCE(ea.objeto_especifico, et.objeto_titulo, eo.descricao) AS descricao,
                COALESCE(ea.valor_indicado, et.valor_cota_luizianne, eo.valor_dotacao) AS valor_dotacao,
                COALESCE(ea.valor_empenhado, eo.valor_empenhado) AS valor_empenhado,
                COALESCE(ea.valor_repassado_pago, eo.valor_pago_total, eo.valor_pago) AS valor_pago,
                COALESCE(ea.stakeholder_id, et.stakeholder_id) AS stakeholder_id,
                COALESCE(sa.name, ea.entidade_nome, s.name) AS stakeholder_name,
                COALESCE(sa.type, CASE WHEN ea.entidade_tipo IN ('prefeitura', 'fundo_municipal') THEN 'prefeitura' WHEN ea.id IS NOT NULL THEN 'instituicao_publica' ELSE s.type END) AS stakeholder_type,
                COALESCE(ea.execution_stage, et.execution_stage) AS execution_stage,
                COALESCE(ea.bottleneck_reason, et.bottleneck_reason) AS bottleneck_reason,
                COALESCE(ea.delivery_description, et.delivery_description) AS delivery_description,
                COALESCE(ea.delivered_at, et.delivered_at) AS delivered_at,
                et.rota_recurso,
                et.autoria_vinculo,
                et.orgao_estadual,
                ea.tipo_destinacao
           FROM emendas_orcamentarias eo
           LEFT JOIN emenda_tracking et ON et.emenda_id = eo.id
           LEFT JOIN stakeholders s ON s.id = et.stakeholder_id
           LEFT JOIN emenda_allocations ea ON ea.emenda_id = eo.id AND ea.municipality_id = $1
           LEFT JOIN stakeholders sa ON sa.id = ea.stakeholder_id
          WHERE ea.municipality_id = $1
             OR (
               NOT EXISTS (SELECT 1 FROM emenda_allocations x WHERE x.emenda_id = eo.id)
               AND (et.real_municipality_id = $1 OR LOWER(COALESCE(eo.municipio, '')) = LOWER($2))
             )
          ORDER BY eo.ano DESC, COALESCE(ea.valor_indicado, et.valor_cota_luizianne, eo.valor_dotacao) DESC NULLS LAST`,
        [municipality.id, municipality.name],
      ),
    ]);

    const blocoPrefeitura = stakeholders.find((s) => s.type === 'prefeitura') ?? null;
    const blocoInstituicoes = stakeholders.filter((s) => s.type !== 'prefeitura');

    return {
      municipality,
      electoral,
      bloco_prefeitura: {
        stakeholder: blocoPrefeitura,
        demands: demands.filter((d) => !d.stakeholder_type || d.stakeholder_type === 'prefeitura'),
        emendas: emendas.filter((e) => !e.stakeholder_type || e.stakeholder_type === 'prefeitura'),
        presences: presences.filter((p) => !p.stakeholder_type || p.stakeholder_type === 'prefeitura'),
      },
      bloco_instituicoes: {
        stakeholders: blocoInstituicoes,
        demands: demands.filter((d) => d.stakeholder_type && d.stakeholder_type !== 'prefeitura'),
        emendas: emendas.filter((e) => e.stakeholder_type && e.stakeholder_type !== 'prefeitura'),
        presences: presences.filter((p) => p.stakeholder_type && p.stakeholder_type !== 'prefeitura'),
      },
    };
  }

  async importTseResults(body: {
    csv?: string;
    rows?: Array<Record<string, any>>;
    defaultYear?: number;
    defaultOffice?: 'senador' | 'deputado_federal';
    candidateFilter?: string;
    source?: string;
  }) {
    const parsed = parseTseImportPayload(body);
    if (!parsed.length) {
      throw new BadRequestException(
        'Nenhum registro eleitoral válido do Ceará encontrado no payload CSV/JSON enviado.',
      );
    }

    const { rows: muns } = await this.pool.query(
      `SELECT id, ibge_code, name FROM ceara_municipalities`,
    );
    const byIbge = new Map<string, { id: number; ibge_code: string }>();
    const byName = new Map<string, { id: number; ibge_code: string }>();
    for (const m of muns) {
      byIbge.set(String(m.ibge_code), m);
      byIbge.set(String(m.ibge_code).slice(0, 6), m);
      byName.set(normalizeMunicipalityKey(m.name), m);
    }

    const matched: Array<{
      municipality_id: number;
      municipality_ibge: string;
      election_year: number;
      office: string;
      candidate_name: string;
      candidate_number: string | null;
      nominal_votes: number;
      valid_votes_total: number | null;
      vote_share_pct: number | null;
      city_rank: number | null;
      source: string;
    }> = [];
    const unmatched: string[] = [];

    for (const row of parsed) {
      const target =
        (row.ibgeCode ? byIbge.get(row.ibgeCode) : undefined) ??
        (row.municipalityName ? byName.get(normalizeMunicipalityKey(row.municipalityName)) : undefined);

      if (!target) {
        unmatched.push(row.ibgeCode ?? row.municipalityName ?? 'desconhecido');
        continue;
      }

      const computedPct =
        row.voteSharePct != null
          ? row.voteSharePct
          : row.validVotesTotal && row.validVotesTotal > 0
            ? Number(((row.nominalVotes / row.validVotesTotal) * 100).toFixed(2))
            : null;

      matched.push({
        municipality_id: target.id,
        municipality_ibge: target.ibge_code,
        election_year: row.electionYear,
        office: row.office,
        candidate_name: row.candidateName ?? 'LUIZIANNE LINS',
        candidate_number: row.candidateNumber ?? null,
        nominal_votes: row.nominalVotes,
        valid_votes_total: row.validVotesTotal ?? null,
        vote_share_pct: computedPct,
        city_rank: row.cityRank ?? null,
        source: body.source ?? 'TSE_OFICIAL_IMPORTADO',
      });
    }

    let upserted = 0;
    const CHUNK = 100;
    for (let i = 0; i < matched.length; i += CHUNK) {
      const chunk = matched.slice(i, i + CHUNK);
      const vals: string[] = [];
      const params: any[] = [];
      let p = 1;
      for (const r of chunk) {
        vals.push(
          `($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},true,NOW(),NOW())`,
        );
        params.push(
          r.municipality_id,
          r.municipality_ibge,
          r.election_year,
          r.office,
          r.candidate_name,
          r.candidate_number,
          r.nominal_votes,
          r.valid_votes_total,
          r.vote_share_pct,
          r.city_rank,
          r.source,
        );
      }

      await this.pool.query(
        `INSERT INTO ceara_electoral_results (
           municipality_id, municipality_ibge, election_year, office,
           candidate_name, candidate_number, nominal_votes, valid_votes_total,
           vote_share_pct, city_rank, source, is_official_import, imported_at, updated_at
         ) VALUES ${vals.join(', ')}
         ON CONFLICT (municipality_ibge, election_year, office) DO UPDATE SET
           candidate_name     = EXCLUDED.candidate_name,
           candidate_number   = COALESCE(EXCLUDED.candidate_number, ceara_electoral_results.candidate_number),
           nominal_votes      = EXCLUDED.nominal_votes,
           valid_votes_total  = COALESCE(EXCLUDED.valid_votes_total, ceara_electoral_results.valid_votes_total),
           vote_share_pct     = COALESCE(EXCLUDED.vote_share_pct, ceara_electoral_results.vote_share_pct),
           city_rank          = COALESCE(EXCLUDED.city_rank, ceara_electoral_results.city_rank),
           source             = EXCLUDED.source,
           is_official_import = true,
           imported_at        = NOW(),
           updated_at         = NOW()`,
        params,
      );
      upserted += chunk.length;
    }

    await this.cache.invalidate('v2*');

    return {
      ok: true,
      parsed: parsed.length,
      upserted,
      unmatched: unmatched.slice(0, 20),
    };
  }
}
