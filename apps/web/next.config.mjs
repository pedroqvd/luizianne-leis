/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  env: {
    SUPABASE_URL:
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    SUPABASE_PUBLISHABLE_KEY:
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      '',
    NEXT_PUBLIC_SUPABASE_URL:
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      '',
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.camara.leg.br' },
      { protocol: 'https', hostname: '**.senado.leg.br' },
      { protocol: 'https', hostname: '**.supabase.co' },
      { protocol: 'https', hostname: '**.gov.br' },
    ],
  },
  async headers() {
    const isDev = process.env.NODE_ENV !== 'production';
    const customApiOrigin = (() => {
      try {
        const raw = process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || '';
        return raw ? new URL(raw).origin : '';
      } catch {
        return '';
      }
    })();

    const connectSources = [
      "'self'",
      'https://*.supabase.co',
      'wss://*.supabase.co',
      'https://*.onrender.com',
      ...(isDev ? ['http://localhost:8000', 'http://127.0.0.1:8000', 'ws://localhost:3000'] : []),
      ...(customApiOrigin ? [customApiOrigin] : []),
    ];

    const cspDirectives = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://*.supabase.co https://*.senado.leg.br https://*.camara.leg.br https://*.gov.br",
      `connect-src ${Array.from(new Set(connectSources)).join(' ')}`,
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Robots-Tag',               value: 'noindex, nofollow, noarchive, nosnippet' },
          { key: 'X-Content-Type-Options',     value: 'nosniff' },
          { key: 'X-Frame-Options',            value: 'DENY' },
          { key: 'Referrer-Policy',            value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy',         value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'X-DNS-Prefetch-Control',     value: 'off' },
          { key: 'Strict-Transport-Security',  value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Content-Security-Policy',    value: cspDirectives },
        ],
      },
      {
        source: '/(|territorio|presenca|demandas|emendas|legislativo|editais|cota|configuracoes|admin|articulacao|despesas|votes|comissoes|discursos|frentes|atividade|analytics)(.*)',
        headers: [
          { key: 'Cache-Control', value: 'private, no-cache, no-store, must-revalidate' },
        ],
      },
      {
        source: '/_next/static/(.*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
    ];
  },
};

export default nextConfig;
