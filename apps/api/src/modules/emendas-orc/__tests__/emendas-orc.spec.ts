import { classifyFavorecido } from '../emendas-orc.repository';
import {
  mapTransparenciaDocToRow,
  mapTransparenciaEmendaToRow,
  parseLocalidadeGasto,
} from '../emendas-orc.ingestion';

describe('Emendas Parlamentares — Mapeamento Oficial CGU & Classificação de Rota', () => {
  it('mapeia corretamente funcao, subfuncao, localidadeDoGasto, numeroEmenda e soma Restos a Pagar', () => {
    const mapped = mapTransparenciaEmendaToRow(
      {
        codigoEmenda: '202437300004',
        numeroEmenda: '0004',
        ano: 2024,
        nomeAutor: 'LUIZIANNE LINS',
        tipoEmenda: 'Emenda Individual - Transferências com Finalidade Definida',
        funcao: 'Saúde',
        subfuncao: 'Assistência Hospitalar e Ambulatorial',
        localidadeDoGasto: 'CEARÁ (UF)',
        valorEmpenhado: '1.500.000,00',
        valorLiquidado: '500.000,00',
        valorPago: '500.000,00',
        valorRestoPago: '1.000.000,00',
      },
      2024,
    );

    expect(mapped.numero_emenda).toBe('0004');
    expect(mapped.descricao_funcao).toBe('Saúde');
    expect(mapped.descricao_subfuncao).toBe('Assistência Hospitalar e Ambulatorial');
    expect(mapped.esfera_destino_oficial).toBe('estadual');
    expect(mapped.uf).toBe('CE');
    expect(mapped.valor_dotacao).toBe(1500000);
    expect(mapped.valor_pago).toBe(500000);
    expect(mapped.valor_resto_pago).toBe(1000000);
    expect(mapped.valor_pago_total).toBe(1500000);
  });

  it('extrai cidade e UF quando localidadeDoGasto é municipal (ex: SOBRAL - CE)', () => {
    const loc = parseLocalidadeGasto('SOBRAL - CE');
    expect(loc.esfera_destino_oficial).toBe('municipal');
    expect(loc.municipio).toBe('SOBRAL');
    expect(loc.uf).toBe('CE');
  });

  it('classifica favorecidos entre Governo do Estado (ponte), Prefeitura/Fundo Municipal e Instituição/Entidade', () => {
    expect(classifyFavorecido('FUNDO ESTADUAL DE SAUDE DO CEARA', '05268526000170')).toBe(
      'governo_estado',
    );
    expect(classifyFavorecido('SUPERINTENDENCIA DE OBRAS PUBLICAS - SOP', '33866698000105')).toBe(
      'governo_estado',
    );
    expect(classifyFavorecido('FUNDO MUNICIPAL DE SAUDE DE ARACATI', '11484210000102')).toBe(
      'fundo_municipal_prefeitura',
    );
    expect(classifyFavorecido('SANTA CASA DE MISERICORDIA DE SOBRAL', '07818313000109')).toBe(
      'instituicao_entidade',
    );
    expect(classifyFavorecido('UNIVERSIDADE FEDERAL DO CEARA', '07272636000131')).toBe(
      'instituicao_entidade',
    );
  });

  it('mapeia documento de Ordem Bancária (OB) extraindo favorecido, ação e observação', () => {
    const doc = mapTransparenciaDocToRow({
      codigoDocumento: '2024OB801234',
      fase: 'Pagamento',
      data: '15/08/2024',
      valor: '750.000,00',
      codigoFavorecido: '07.818.313/0001-09',
      nomeFavorecido: 'SANTA CASA DE MISERICORDIA DE SOBRAL',
      nomeOrgaoSuperior: 'Ministério da Saúde',
      nomeAcao: 'Incremento Temporário ao Custeio dos Serviços de Assistência Hospitalar',
      observacao: 'EMENDA PARLAMENTAR INDIVIDUAL DEP LUIZIANNE LINS',
    });

    expect(doc).not.toBeNull();
    expect(doc?.fase).toBe('pagamento');
    expect(doc?.data_documento).toBe('2024-08-15');
    expect(doc?.valor).toBe(750000);
    expect(doc?.tipo_favorecido).toBe('instituicao_entidade');
    expect(doc?.orgao_superior).toBe('Ministério da Saúde');
  });
});
