import { test as base, expect, navigateWithAuth } from '../fixtures/test-fixtures.js';
import { createApiClient } from '../fixtures/api.js';
import { getPlayerIdForToken } from '../utils/test-helpers.js';

const test = base.extend({
  rankedMatchHistory: async ({ testUser, secondTestUser, thirdTestUser, incompleteUser }, use) => {
    const api = createApiClient(testUser.token);
    const fourthPlayerId = await getPlayerIdForToken(incompleteUser.token);
    const games = [
      { daysAgo: 45, team1_score: 15, team2_score: 21 },
      { daysAgo: 2, team1_score: 21, team2_score: 15 },
    ];

    for (const { daysAgo, team1_score, team2_score } of games) {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() - daysAgo);
      const { data: { session_id: sessionId } } = await api.post('/api/matches', {
        date: date.toISOString().slice(0, 10),
        team1_player1_id: testUser.playerId,
        team1_player2_id: secondTestUser.playerId,
        team2_player1_id: thirdTestUser.playerId,
        team2_player2_id: fourthPlayerId,
        team1_score,
        team2_score,
      });
      const { data: { global_job_id: jobId } } = await api.patch(`/api/sessions/${sessionId}`, { submit: true });

      // The queue deduplicates running global jobs. Let this rebuild finish
      // before submitting the next session so both days get a rating point.
      await expect.poll(async () => {
        const { data: job } = await api.get(`/api/calculate-stats/status/${jobId}`);
        return job.status;
      }, { message: 'submitted game has a calculated rating', timeout: 15_000 }).toBe('completed');
    }

    await use({ partnerName: secondTestUser.fullName });
  },
});

test.describe('My Stats Tab', () => {
  test('opens from Home and filters the record, rating chart, and partnerships', async ({
    authedPage: page,
    rankedMatchHistory,
  }) => {
    await page.getByRole('button', { name: /Total Games Played/ }).click();
    await expect(page).toHaveURL(/\/home\?tab=my-stats$/);

    const stats = page.locator('.my-stats-tab');
    const record = stats.locator('.overview-stat-card')
      .filter({ has: page.getByText('Record', { exact: true }) })
      .locator('.overview-stat-card__value');
    const partnerRow = stats.getByRole('row')
      .filter({ has: page.getByRole('cell', { name: rankedMatchHistory.partnerName, exact: true }) });
    const activeRange = stats.locator('.my-stats-tab__time-btn--active');

    await expect(activeRange).toHaveText('All Time', { timeout: 15_000 });
    await expect(record).toHaveText('1-1');
    await expect(stats.locator('.my-stats-tab__chart-wrapper svg.recharts-surface')).toBeVisible({ timeout: 15_000 });
    await expect(partnerRow.getByRole('cell').nth(1)).toHaveText('2');
    await expect(partnerRow.getByRole('cell').nth(2)).toHaveText('1-1');

    await stats.getByRole('button', { name: '30d', exact: true }).click();
    await expect(activeRange).toHaveText('30d');
    await expect(record).toHaveText('1-0');
    await expect(partnerRow.getByRole('cell').nth(1)).toHaveText('1');
    await expect(stats.getByText('Not enough data to show rating history')).toBeVisible();
  });

  test('deep link shows the empty state for a fresh player', async ({ authedPage }) => {
    await navigateWithAuth(authedPage, '/home?tab=my-stats');
    await expect(authedPage.getByRole('heading', { name: 'No Stats Yet' })).toBeVisible({ timeout: 15_000 });
  });
});
