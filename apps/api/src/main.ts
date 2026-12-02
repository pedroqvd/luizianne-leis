import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';
import { buildCorsOriginValidator } from './infra/security/cors-policy';

async function bootstrap() {
  const isProduction = process.env.NODE_ENV === 'production';
  const { validator: corsOrigin, usedFallbackInProd, allowedOrigins } =
    buildCorsOriginValidator({
      rawCorsOrigins: process.env.CORS_ORIGINS,
      isProduction,
      appUrl: process.env.NEXT_PUBLIC_APP_URL,
    });

  if (usedFallbackInProd) {
    Logger.warn(
      `CORS_ORIGINS ausente ou '*' em produção — restringindo origens de navegador a: ${allowedOrigins.join(', ')}`,
      'Security',
    );
  }

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-supabase-anon-key',
        'x-admin-token',
        'x-cron-secret',
      ],
      credentials: true,
    },
  });

  // Limite defensivo de payload na entrada (não afeta respostas de APIs públicas externas)
  app.use(json({ limit: '2mb' }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  // Confia no reverse proxy (Render/Cloudflare) para rate-limiting por IP real e desativa X-Powered-By
  const httpAdapter = app.getHttpAdapter().getInstance();
  if (httpAdapter && typeof httpAdapter.set === 'function') {
    httpAdapter.set('trust proxy', 1);
    httpAdapter.disable('x-powered-by');
  }

  // Helmet: blindagem de headers HTTP sem bloquear SSE/JSON cross-origin legítimo da Vercel
  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'none'"],
              frameAncestors: ["'none'"],
            },
          }
        : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
      hsts: isProduction
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
    }),
  );

  // Bloqueio total de indexação e permissões de hardware (100% interno)
  app.use((_req: any, res: any, next: () => void) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Normaliza requisições com prefixo /api/api/... para /api/...
  app.use((req: any, _res: any, next: () => void) => {
    if (req.url && req.url.startsWith('/api/api/')) {
      req.url = req.url.replace(/^\/api\/api\//, '/api/');
    }
    next();
  });

  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Luizianne Leis — Core API')
      .setDescription('Plataforma de transparência e inteligência legislativa')
      .setVersion('0.2.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document);
    Logger.log('Swagger at /docs', 'Bootstrap');
  }

  const port = Number(process.env.PORT ?? 8000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`API ready on :${port}`, 'Bootstrap');
}

bootstrap();
