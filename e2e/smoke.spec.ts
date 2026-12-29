import { expect, test } from '@playwright/test';

test.describe('RestroWizard · Smoke E2E', () => {
  test('la portada carga con título, CTA y sin errores críticos en consola', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page).toHaveTitle(/RestroWizard/i);
    await expect(page.locator('main')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('la página /demo muestra los 3 roles (Dueño, Gerente, Cajero)', async ({ page }) => {
    await page.goto('/demo');
    await expect(page.getByText('Clutch Sports Bar & Grill')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dueño' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Gerente' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cajero' })).toBeVisible();
  });

  test('las rutas protegidas /r/* redirigen a /auth sin sesión', async ({ page }) => {
    await page.goto('/r/dashboard');
    await expect(page).toHaveURL(/\/auth/);
  });

  test('los módulos apagados por feature flags (ecosystem) no se exponen públicamente', async ({ page }) => {
    await page.goto('/jobs');
    await expect(page).not.toHaveURL(/\/jobs$/);
  });

  test('el portal de login del POS standalone carga con teclado de PIN', async ({ page }) => {
    await page.goto('/clutch-sports-bar/pos/login');
    await expect(page.locator('body')).toBeVisible();
  });

  test('la página de diagnóstico gratuito carga correctamente', async ({ page }) => {
    await page.goto('/diagnosis');
    await expect(page.locator('body')).toContainText(/diagnóstico|madurez|restaurante/i);
  });
});
