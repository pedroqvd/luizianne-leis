import {
  isLuiziannePix,
  mapFundoAFundoToEnrichment,
  mapPixToEnrichment,
  mapTedToEnrichment,
  parseTransferegovBody,
  TransferegovApiClient,
} from '../transferegov-api.client';

function jsonRes(body: any, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const noSleep = async () => undefined;

describe('TransferegovApiClient (API pública, sem chave)', () => {
  it('rejeita domínios fora do Transferegov (anti-SSRF)', () => {
    expect(() => new TransferegovApiClient({ baseUrl: 'https://evil.example.com' })).toThrow(/não permitido/);
  });

  it('monta URL com filtros e paginação sem enviar chave', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonRes({ data: [{ id: 1 }], total_pages: 1 }));
    const c = new TransferegovApiClient({ fetchImpl, sleep: noSleep, pageSize: 50 });
    const rows = await c.listAll('especiais', 'planos-acao-especiais', { id_plano_acao: 10 });
    expect(rows).toEqual([{ id: 1 }]);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      'https://api-publica.transferegov.gestao.gov.br/especiais/planos-acao-especiais?id_plano_acao=10&pagina=1&tamanho_da_pagina=50',
    );
    expect(JSON.stringify(init.headers)).not.toMatch(/chave/i);
  });

  it('pagina até a última página', async () => {
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(jsonRes({ data: page(2), total_pages: 2 }))
      .mockResolvedValueOnce(jsonRes({ data: page(1), total_pages: 2 }));
    const c = new TransferegovApiClient({ fetchImpl, sleep: noSleep, pageSize: 2 });
    const rows = await c.listAll('ted', 'planos-acao');
    expect(rows).toHaveLength(3);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[1][0]).toContain('pagina=2');
  });

  it('faz retry em 5xx e erro de rede', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(jsonRes({}, 503))
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce(jsonRes({ data: [{ ok: true }], total_pages: 1 }));
    const c = new TransferegovApiClient({ fetchImpl, sleep: noSleep, retries: 2 });
    const { data } = await c.getPage('fundoafundo', 'planos-acao');
    expect(data).toEqual([{ ok: true }]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('desiste após esgotar retries', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonRes({}, 500));
    const c = new TransferegovApiClient({ fetchImpl, sleep: noSleep, retries: 1 });
    await expect(c.getPage('ted', 'eventos')).rejects.toThrow(/HTTP 500/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('PIX: filtra só planos da Luizianne mesmo se a API devolver outros parlamentares', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonRes({
      data: [
        { id_plano_acao: 1, nome_parlamentar_emenda_plano_acao: 'Luizianne Lins' },
        { id_plano_acao: 2, nome_parlamentar_emenda_plano_acao: 'Outro Parlamentar' },
      ],
      total_pages: 1,
    }));
    const c = new TransferegovApiClient({ fetchImpl, sleep: noSleep });
    const rows = await c.listPixPlanosLuizianne();
    expect(rows.map((r) => r.id_plano_acao)).toEqual([1]);
  });

  it('TED: só aceita eventos cujo código de autor da emenda é exatamente o da emenda', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('/ted/eventos')) {
        return jsonRes({ data: [
          { id_nota: 7, ptres_codigo_autor_emenda: '202437100001', vl_evento: 500000 },
          { id_nota: 8, ptres_codigo_autor_emenda: '202499990001', vl_evento: 1 },
        ], total_pages: 1 });
      }
      if (url.includes('/ted/notas-credito')) return jsonRes({ data: [{ id_nota: 7, id_plano_acao: 99 }], total_pages: 1 });
      if (url.includes('/ted/planos-acao')) {
        return jsonRes({ data: [{ id_plano_acao: 99, tx_objeto_plano_acao: 'Laboratório', sigla_unidade_descentralizada: 'UFC' }], total_pages: 1 });
      }
      return jsonRes({ data: [], total_pages: 0 });
    });
    const c = new TransferegovApiClient({ fetchImpl: fetchImpl as any, sleep: noSleep });
    const teds = await c.listTedPorEmenda('202437100001');
    expect(teds).toHaveLength(1);
    expect(teds[0].valorEmenda).toBe(500000);
    expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('id_nota=8'))).toBe(false);
  });
});

describe('Mapeamento Transferegov → emenda_transferegov', () => {
  it('parseTransferegovBody aceita envelope paginado ou array', () => {
    expect(parseTransferegovBody({ data: [{ a: 1 }], total_pages: 3 })).toEqual({ data: [{ a: 1 }], totalPages: 3 });
    expect(parseTransferegovBody([{ a: 1 }])).toEqual({ data: [{ a: 1 }], totalPages: null });
    expect(parseTransferegovBody(null)).toEqual({ data: [], totalPages: null });
  });

  it('isLuiziannePix ignora acentos/caixa', () => {
    expect(isLuiziannePix({ nome_parlamentar_emenda_plano_acao: 'LUIZIANNE LINS' })).toBe(true);
    expect(isLuiziannePix({ nome_parlamentar_emenda_plano_acao: 'Iracema Portella' })).toBe(false);
    expect(isLuiziannePix({})).toBe(false);
  });

  it('PIX: objeto, meta física, conta específica e situação do Relatório de Gestão', () => {
    const item = mapPixToEnrichment(
      {
        id_plano_acao: 16643,
        codigo_plano_acao: '09032022-016643',
        ano_plano_acao: 2022,
        ano_emenda_parlamentar_plano_acao: 2022,
        situacao_plano_acao: 'CIENTE',
        nome_parlamentar_emenda_plano_acao: 'Luizianne Lins',
        numero_emenda_parlamentar_plano_acao: 202237100001,
        nome_banco_plano_acao: 'Banco do Brasil',
        numero_agencia_plano_acao: '4160',
        dv_agencia_plano_acao: '2',
        numero_conta_plano_acao: '21411',
        dv_conta_plano_acao: '6',
        descricao_situacao_dado_bancario_plano_acao: 'Conta Ativa',
        valor_custeio_plano_acao: 100000,
        valor_investimento_plano_acao: 50000,
        nome_objeto: null,
      },
      {
        executores: [{ id_executor: 1, nome_executor: 'MUNICIPIO DE PARAIPABA', cnpj_executor: '07.000.000/0001-00', objeto_executor: 'Pavimentação' }],
        metas: [{ nome_meta: 'Pavimentar vias', qt_unidade_meta: 2, un_medida_meta: 'km' }],
        relatorios: [
          { data_relatorio_gestao_novo: '2023-01-01', situacao_relatorio_gestao_novo: 'Enviado' },
          { data_relatorio_gestao_novo: '2024-01-01', situacao_relatorio_gestao_novo: 'Aprovado' },
        ],
      },
    );
    expect(item.modalidade).toBe('pix');
    expect(item.id_origem).toBe('16643');
    expect(item.codigo_emenda).toBe('202237100001');
    expect(item.objeto).toBe('Pavimentação');
    expect(item.meta_fisica).toBe('Pavimentar vias (2 km)');
    expect(item.agencia).toBe('4160-2');
    expect(item.conta).toBe('21411-6');
    expect(item.situacao_relatorio_gestao).toBe('Aprovado');
    expect(item.valor_total).toBe(150000);
  });

  it('PIX: tolera campos ausentes', () => {
    const item = mapPixToEnrichment({ id_plano_acao: 1 });
    expect(item.codigo_emenda).toBeNull();
    expect(item.meta_fisica).toBeNull();
    expect(item.valor_total).toBeNull();
  });

  it('TED: título do projeto, unidade executora (UFC) e vigência', () => {
    const item = mapTedToEnrichment('202437100001', {
      plano: {
        id_plano_acao: 99,
        codigo_plano_acao: 'TED-99',
        tx_objeto_plano_acao: 'Implantação de laboratório de pesquisa',
        unidade_descentralizada: 'UNIVERSIDADE FEDERAL DO CEARA',
        sigla_unidade_descentralizada: 'UFC',
        dt_inicio_vigencia: '2024-03-01',
        dt_fim_vigencia: '2025-12-31T00:00:00',
        vl_total_plano_acao: 750000,
      },
      termos: [{ tx_situacao_termo: 'Assinado', dt_assinatura_termo: '2024-03-10' }],
      valorEmenda: 500000,
    });
    expect(item.unidade_executora_sigla).toBe('UFC');
    expect(item.titulo_projeto).toContain('laboratório');
    expect(item.vigencia_inicio).toBe('2024-03-01');
    expect(item.vigencia_fim).toBe('2025-12-31');
    expect(item.situacao).toBe('Assinado');
    expect(item.valor_total).toBe(750000);
  });

  it('Fundo a Fundo: instrumento, contrapartida, fim de vigência e % execução física', () => {
    const item = mapFundoAFundoToEnrichment('202437100002', {
      beneficiario: { nome_parlamentar_beneficiario_programa: 'Luizianne Lins', valor_beneficiario_programa: 200000 },
      plano: {
        id_plano_acao: 55,
        codigo_plano_acao: 'FAF-2024-55',
        situacao_plano_acao: 'Em execução',
        data_fim_vigencia_plano_acao: '2026-06-30',
        nome_ente_recebedor_plano_acao: 'MUNICIPIO DE FORTALEZA',
      },
      relatorios: [{ id_relatorio_gestao: 1, data_relatorio_gestao: '2025-01-01', contrapartida_relatorio_gestao: 10000, situacao_relatorio_gestao: 'Enviado' }],
      acoesRelatorio: [
        { percentual_execucao_fisica_acao_relatorio_gestao_acao: 40 },
        { percentual_execucao_fisica_acao_relatorio_gestao_acao: 60 },
      ],
    });
    expect(item.numero_instrumento).toBe('FAF-2024-55');
    expect(item.valor_contrapartida).toBe(10000);
    expect(item.vigencia_fim).toBe('2026-06-30');
    expect(item.percentual_execucao_fisica).toBe(50);
    expect(item.valor_total).toBe(200000);
  });
});
