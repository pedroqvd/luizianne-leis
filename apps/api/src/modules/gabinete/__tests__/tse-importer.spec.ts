import { parseTseImportPayload } from '../tse-importer.util';

describe('parseTseImportPayload', () => {
  it('parses semicolon-delimited TSE CSV and aggregates multiple zones per municipality', () => {
    const csv = [
      '"ANO_ELEICAO";"SG_UF";"DS_CARGO";"CD_MUNICIPIO_IBGE";"NM_MUNICIPIO";"NM_VOTAVEL";"NR_VOTAVEL";"QT_VOTOS_NOMINAIS";"QT_VOTOS_VALIDOS";"NR_COLOCACAO"',
      '"2026";"CE";"Senador";"2304400";"FORTALEZA";"LUIZIANNE LINS";"131";"290100";"1480000";"1"',
      '"2026";"CE";"Senador";"2304400";"FORTALEZA";"LUIZIANNE LINS";"131";"225400";"1480000";"1"',
      '"2026";"CE";"Senador";"2312908";"SOBRAL";"LUIZIANNE LINS";"131";"48200";"125000";"1"',
      '"2026";"CE";"Senador";"2312908";"SOBRAL";"OUTRO CANDIDATO";"999";"31000";"125000";"2"',
    ].join('\n');

    const rows = parseTseImportPayload({ csv });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      ibgeCode: '2304400',
      electionYear: 2026,
      office: 'senador',
      nominalVotes: 515500,
      validVotesTotal: 1480000,
      cityRank: 1,
    });
    expect(rows[1]).toMatchObject({
      ibgeCode: '2312908',
      nominalVotes: 48200,
      cityRank: 1,
    });
  });

  it('parses JSON array rows with Brazilian decimal percentages', () => {
    const rows = parseTseImportPayload({
      defaultYear: 2022,
      defaultOffice: 'deputado_federal',
      rows: [
        {
          municipio: 'Juazeiro do Norte',
          votos: 9840,
          percentual: '6,85%',
          colocacao: 3,
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      municipalityName: 'Juazeiro do Norte',
      electionYear: 2022,
      office: 'deputado_federal',
      nominalVotes: 9840,
      voteSharePct: 6.85,
      cityRank: 3,
    });
  });
});
