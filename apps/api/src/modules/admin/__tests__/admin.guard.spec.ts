import { ExecutionContext } from '@nestjs/common';
import { AdminGuard } from '../admin.guard';

describe('AdminGuard', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      ADMIN_TOKEN: 'super-secret-admin-token-123456',
      CRON_SECRET: 'super-secret-cron-token-654321',
      SUPABASE_JWT_SECRET: 'jwt-test-secret',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function mockCtx(headers: Record<string, string>): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ headers, query: {} }),
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  }

  it('accepts x-admin-token with timingSafeEqual', async () => {
    const guard = new AdminGuard();
    await expect(
      guard.canActivate(mockCtx({ 'x-admin-token': 'super-secret-admin-token-123456' })),
    ).resolves.toBe(true);
  });

  it('accepts CRON_SECRET via Authorization Bearer header', async () => {
    const guard = new AdminGuard();
    await expect(
      guard.canActivate(mockCtx({ authorization: 'Bearer super-secret-cron-token-654321' })),
    ).resolves.toBe(true);
  });

  it('rejects missing or invalid credentials', async () => {
    const guard = new AdminGuard();
    await expect(guard.canActivate(mockCtx({}))).rejects.toThrow();
    await expect(
      guard.canActivate(mockCtx({ 'x-admin-token': 'wrong-token' })),
    ).rejects.toThrow();
  });
});
