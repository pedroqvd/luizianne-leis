import { SenadoApiClient, parseSenadoIdentificacao } from '../senado-api.client';

describe('SenadoApiClient & parseSenadoIdentificacao', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.SENADO_API_BASE_URL;
    delete process.env.SENADO_PARLAMENTAR_CODIGO;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects untrusted SENADO_API_BASE_URL to prevent SSRF', () => {
    process.env.SENADO_API_BASE_URL = 'https://evil-attacker.example.com/dadosabertos';
    expect(() => new SenadoApiClient()).toThrow(/not in the allowed list/);
  });

  it('resolves Senadora immediately when SENADO_PARLAMENTAR_CODIGO is configured', async () => {
    process.env.SENADO_PARLAMENTAR_CODIGO = '9913';
    process.env.SENADO_PARLAMENTAR_NOME = 'Luizianne Lins';
    const client = new SenadoApiClient();
    const res = await client.resolveSenadora();
    expect(res).toMatchObject({
      codigoParlamentar: 9913,
      nome: 'Luizianne Lins',
      partido: 'REDE',
      uf: 'CE',
      status: 'active',
      source: 'env',
    });
  });

  it('parses Senado materia identification strings cleanly', () => {
    expect(parseSenadoIdentificacao('PL 1234/2027')).toEqual({
      sigla: 'PL',
      numero: '1234',
      ano: 2027,
    });
    expect(parseSenadoIdentificacao('PEC 22/2027 - SF')).toEqual({
      sigla: 'PEC',
      numero: '22',
      ano: 2027,
    });
  });
});
