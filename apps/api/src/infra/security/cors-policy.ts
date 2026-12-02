const DEFAULT_PRODUCTION_ORIGINS = ['https://luizianne-leis.vercel.app'];
const VERCEL_PREVIEW_RE = /^https:\/\/luizianne-leis(?:-[a-z0-9-]+)?\.vercel\.app$/i;

export interface CorsPolicyOptions {
  rawCorsOrigins?: string;
  isProduction: boolean;
  appUrl?: string;
}

export function resolveAllowedBrowserOrigins(options: CorsPolicyOptions): {
  allowAllInDev: boolean;
  allowedSet: Set<string>;
  usedFallbackInProd: boolean;
} {
  const configured = (options.rawCorsOrigins ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0 && o !== '*');

  const hasWildcard = (options.rawCorsOrigins ?? '')
    .split(',')
    .map((o) => o.trim())
    .includes('*');

  if (!options.isProduction && (configured.length === 0 || hasWildcard)) {
    return {
      allowAllInDev: true,
      allowedSet: new Set(configured),
      usedFallbackInProd: false,
    };
  }

  const allowedSet = new Set<string>(configured);
  let usedFallbackInProd = false;

  if (options.isProduction && allowedSet.size === 0) {
    usedFallbackInProd = true;
    for (const def of DEFAULT_PRODUCTION_ORIGINS) {
      allowedSet.add(def);
    }
  } else if (options.isProduction) {
    for (const def of DEFAULT_PRODUCTION_ORIGINS) {
      allowedSet.add(def);
    }
  }

  if (options.appUrl) {
    try {
      const parsed = new URL(options.appUrl.trim());
      if (parsed.protocol === 'https:' || !options.isProduction) {
        allowedSet.add(parsed.origin);
      }
    } catch {
      // Ignora URL malformada
    }
  }

  return {
    allowAllInDev: false,
    allowedSet,
    usedFallbackInProd,
  };
}

export function buildCorsOriginValidator(options: CorsPolicyOptions) {
  const { allowAllInDev, allowedSet, usedFallbackInProd } =
    resolveAllowedBrowserOrigins(options);

  const validator = (
    requestOrigin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
  ): void => {
    // Chamadas server-to-server (Next.js SSR, GitHub Actions keep-alive, healthcheck Render) não enviam Origin
    if (!requestOrigin) {
      callback(null, true);
      return;
    }

    if (allowAllInDev) {
      callback(null, true);
      return;
    }

    const normalized = requestOrigin.trim().replace(/\/+$/, '');
    if (allowedSet.has(normalized) || VERCEL_PREVIEW_RE.test(normalized)) {
      callback(null, true);
      return;
    }

    callback(null, false);
  };

  return { validator, usedFallbackInProd, allowedOrigins: Array.from(allowedSet) };
}
