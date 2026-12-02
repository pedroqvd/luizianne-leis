import { buildCorsOriginValidator } from '../cors-policy';

function checkOrigin(
  validator: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => void,
  origin?: string,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    validator(origin, (err, allow) => {
      if (err) reject(err);
      else resolve(Boolean(allow));
    });
  });
}

describe('buildCorsOriginValidator', () => {
  it('permite requisições server-to-server sem Origin (SSR, curl keep-alive, health)', async () => {
    const { validator } = buildCorsOriginValidator({
      rawCorsOrigins: '',
      isProduction: true,
    });
    expect(await checkOrigin(validator, undefined)).toBe(true);
  });

  it('bloqueia navegadores externos em produção mesmo se CORS_ORIGINS estiver vazio ou com *', async () => {
    const { validator, usedFallbackInProd } = buildCorsOriginValidator({
      rawCorsOrigins: '*',
      isProduction: true,
    });
    expect(usedFallbackInProd).toBe(true);
    expect(await checkOrigin(validator, 'https://luizianne-leis.vercel.app')).toBe(true);
    expect(await checkOrigin(validator, 'https://luizianne-leis-git-main.vercel.app')).toBe(true);
    expect(await checkOrigin(validator, 'https://attacker.example.com')).toBe(false);
  });

  it('permite origens explícitas adicionais configuradas em CORS_ORIGINS', async () => {
    const { validator } = buildCorsOriginValidator({
      rawCorsOrigins: 'https://gabinete.luizianne.leg.br',
      isProduction: true,
    });
    expect(await checkOrigin(validator, 'https://gabinete.luizianne.leg.br')).toBe(true);
    expect(await checkOrigin(validator, 'https://luizianne-leis.vercel.app')).toBe(true);
    expect(await checkOrigin(validator, 'https://phishing.example.org')).toBe(false);
  });

  it('permite localhost livremente em desenvolvimento', async () => {
    const { validator } = buildCorsOriginValidator({
      rawCorsOrigins: '',
      isProduction: false,
    });
    expect(await checkOrigin(validator, 'http://localhost:3000')).toBe(true);
  });
});
