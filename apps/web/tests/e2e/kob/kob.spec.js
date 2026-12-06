import { test, expect } from '../fixtures/test-fixtures.js';
import { createApiClient } from '../fixtures/api.js';

test.describe('KOB tournament journeys @p1', () => {
  test('legacy creation link returns members to their homepage', async ({ authedPage }) => {
    await authedPage.goto('/kob/create');
    await expect(authedPage).toHaveURL(/\/home$/);
    await expect(authedPage.getByRole('navigation', { name: 'Site navigation' })).toBeVisible();
    await expect(authedPage.getByRole('heading', { name: 'Create Tournament' })).toHaveCount(0);
    await expect(authedPage.locator('a[href^="/kob"]')).toHaveCount(0);
  });

  test('director can roster, start, and open an existing event', async ({
    authedPage,
    browser,
    testUser,
    leagueWithPlayers,
  }) => {
    const name = `E2E KOB ${Date.now()}`;
    const api = createApiClient(testUser.token);
    const { data: { id: tournamentId, code } } = await api.post('/api/kob/tournaments', { name });
    for (const playerId of Object.values(leagueWithPlayers.playerIds)) {
      await api.post(`/api/kob/tournaments/${tournamentId}/players`, { player_id: playerId });
    }

    await authedPage.goto(`/kob/manage/${tournamentId}`);
    await expect(authedPage.getByRole('navigation', { name: 'Site navigation' })).toBeVisible();
    await expect(authedPage.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(authedPage.getByRole('heading', { name: name })).toBeVisible();
    await expect(authedPage.getByRole('heading', { name: 'Players (4)' })).toBeVisible();

    authedPage.once('dialog', (dialog) => dialog.accept());
    await authedPage.getByRole('button', { name: /Start Tournament/ }).click();
    const eventUrl = new URL(`/kob/${code}`, authedPage.url()).href;
    await expect(authedPage).toHaveURL(eventUrl, { timeout: 15_000 });
    await expect(authedPage.getByRole('heading', { name })).toBeVisible();
    await expect(authedPage.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    for (const tab of ['Now Playing', 'Standings', 'Schedule']) {
      await authedPage.getByRole('button', { name: tab }).click();
    }

    const publicPage = await browser.newPage();
    try {
      await publicPage.goto(eventUrl);
      await expect(publicPage.getByRole('navigation', { name: 'Site navigation' })).toBeVisible();
      await expect(publicPage.getByRole('heading', { name })).toBeVisible();
    } finally {
      await publicPage.close();
    }
  });

  test('invalid public code resolves to an explicit error with Navbar @smoke @p0', async ({ page }) => {
    await page.goto('/kob/NOTREAL');
    await expect(page.getByRole('navigation', { name: 'Site navigation' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tournament Not Found' })).toBeVisible({ timeout: 15_000 });
  });

  test('anonymous manage route is guarded and malformed IDs do not hang @policy', async ({ page }) => {
    await page.goto('/kob/manage/not-a-number');
    await expect(page.getByRole('navigation', { name: 'Site navigation' })).toBeVisible();
    await expect(page.getByText('Sign in to manage tournaments')).toBeVisible({ timeout: 15_000 });
  });
});
