import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../infra/database/database.module';
import { JwtAuthGuard } from '../../infra/auth/jwt-auth.guard';

function constantTimeEquals(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a.trim(), 'utf8');
  const bufB = Buffer.from(b.trim(), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Guard administrativo e de jobs/crons:
 * 1. Valida x-admin-token / x-cron-secret / Authorization: Bearer <CRON_SECRET|ADMIN_TOKEN>
 *    com comparação constante (timingSafeEqual).
 * 2. Alternativamente, permite acesso a administradores autenticados via JWT (app_users.role = 'admin'
 *    ou ADMIN_EMAIL) quando acionados pela interface Web /admin.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  private readonly jwtHelper: JwtAuthGuard;

  constructor(
    @Optional() @Inject(PG_POOL) private readonly pool?: Pool,
    @Optional() reflector?: Reflector,
  ) {
    this.jwtHelper = new JwtAuthGuard(reflector ?? new Reflector());
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    const adminSecret = process.env.ADMIN_TOKEN?.trim();
    const cronSecret = process.env.CRON_SECRET?.trim();

    const headerAdmin =
      typeof request.headers?.['x-admin-token'] === 'string'
        ? request.headers['x-admin-token']
        : undefined;
    const headerCron =
      typeof request.headers?.['x-cron-secret'] === 'string'
        ? request.headers['x-cron-secret']
        : undefined;
    const authHeader =
      typeof request.headers?.['authorization'] === 'string'
        ? request.headers['authorization']
        : undefined;
    const bearer =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    for (const candidate of [headerAdmin, headerCron, bearer]) {
      if (!candidate) continue;
      if (adminSecret && constantTimeEquals(candidate, adminSecret)) {
        return true;
      }
      if (cronSecret && constantTimeEquals(candidate, cronSecret)) {
        return true;
      }
    }

    // Fallback seguro: administrador autenticado via sessão JWT da equipe
    const userPayload = await this.jwtHelper.verifyRequestJwt(request);
    if (userPayload) {
      const sub = String(userPayload.sub ?? userPayload.id ?? '').trim();
      const email = String(userPayload.email ?? '').trim().toLowerCase();
      const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();

      if (adminEmail && email && email === adminEmail) {
        return true;
      }

      if (this.pool && sub) {
        try {
          const { rows } = await this.pool.query(
            `SELECT role FROM app_users WHERE id::text = $1 LIMIT 1`,
            [sub],
          );
          if (rows[0]?.role === 'admin') {
            return true;
          }
        } catch {
          // Segue para bloqueio caso falhe consulta
        }
      }
    }

    if (!adminSecret && !cronSecret) {
      throw new ForbiddenException('ADMIN_TOKEN / CRON_SECRET não configurado no servidor');
    }

    throw new ForbiddenException('Credencial administrativa ou token inválido');
  }
}
