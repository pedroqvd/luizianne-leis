import { test, expect } from '@playwright/test';

test.describe('Etapa 1 — Blindagem 100% Interna & UI Minimalista Clara', () => {
  test('serve robots.txt com Disallow: / e header X-Robots-Tag: noindex, nofollow', async ({
    request,
  }) => {
    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.ok()).toBeTruthy();
    const text = await robotsRes.text();
    expect(text).toContain('Disallow: /');

    const loginRes = await request.get('/login');
    expect(loginRes.headers()['x-robots-tag']).toContain('noindex');
    expect(loginRes.headers()['x-robots-tag']).toContain('nofollow');
    expect(loginRes.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(loginRes.headers()['content-security-policy']).toContain("frame-ancestors 'none'");

    const protectedFileRes = await request.get('/api/files/demand-attachments/1700000000-test.pdf');
    expect(protectedFileRes.status()).toBe(401);

    const backupRes = await request.get('/api/admin/backup');
    expect(backupRes.status()).toBe(401);
  });

  test('redireciona visitantes não autenticados em / e /territorio para /login', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/territorio');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('renderiza a tela de Login 100% clara com identidade Senadora Luizianne Lins', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Senadora Luizianne Lins' })).toBeVisible();
    await expect(page.locator('#login-email')).toBeVisible();
    await expect(page.locator('#login-password')).toBeVisible();
    await expect(page.locator('#login-submit-btn')).toBeVisible();

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    // rgb(250, 250, 250) = #FAFAFA (100% claro)
    expect(bgColor).toBe('rgb(250, 250, 250)');
  });
});
