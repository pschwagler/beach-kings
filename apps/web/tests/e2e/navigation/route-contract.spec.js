import { test, expect } from '@playwright/test';

const navbar = (page) => page.getByRole('navigation', { name: 'Site navigation' });

function checkLegalContent(section) {
  return async (page) => {
    const main = page.getByRole('main');
    await expect(main.locator('.legal-page-date')).toContainText('Last updated');
    await expect(main.getByRole('heading', { name: section })).toBeVisible();
  };
}

test.describe('Route and Navbar contract @smoke @p0', () => {
  const publicRoutes = [
    { route: '/', heading: /Your game.*Your people.*Your beach/i },
    { route: '/courts', heading: /Find.*Court|Courts/i },
    { route: '/find-leagues', heading: /Find New Leagues/i },
    { route: '/find-players', heading: /Find Players/i },
    {
      route: '/beach-volleyball',
      heading: 'Beach Volleyball Locations',
      check: async (page) => {
        await expect(page.getByText('Find leagues, players, and courts near you')).toBeVisible();
        const authPrompt = page.locator('.location-directory__auth-prompt');
        await expect(authPrompt.getByRole('button', { name: 'Log in to Beach League' })).toBeVisible();
        await expect(authPrompt.getByRole('button', { name: 'Sign up for Beach League' })).toBeVisible();
      },
    },
    { route: '/beach-volleyball/mission-beach-ca', heading: /Mission Beach/i },
    {
      route: '/privacy-policy',
      heading: 'Privacy Policy',
      check: checkLegalContent(/Information We Collect/i),
    },
    {
      route: '/terms-of-service',
      heading: 'Terms of Service',
      check: checkLegalContent(/Acceptance of Terms/i),
    },
    {
      route: '/community-guidelines',
      heading: 'Community Guidelines',
      check: async (page) => {
        await expect(page.getByRole('main').locator('a[href="/support"]')).toBeVisible();
      },
    },
    {
      route: '/support',
      heading: 'Beach League Support',
      tag: '@p2',
      check: async (page) => {
        await expect(page.getByRole('main').locator('a[href^="mailto:beachleaguevb+support@gmail.com"]')).toBeVisible();
      },
    },
    {
      route: '/contribute',
      heading: 'Contribute',
      tag: '@p2',
      check: async (page) => {
        const main = page.getByRole('main');
        await expect(main.getByText(/open source project/i)).toBeVisible();
        await expect(main.locator('a[target="_blank"]').first()).toBeVisible();
        for (const link of await page.locator('a[target="_blank"]').all()) {
          await expect(link).toHaveAttribute('rel', /\b(?:noopener|noreferrer)\b/);
        }
      },
    },
  ];

  for (const { route, heading, check, tag = '' } of publicRoutes) {
    test(`${route} resolves with the global Navbar ${tag}`.trimEnd(), async ({ page }) => {
      await page.goto(route);
      await expect(navbar(page)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible({ timeout: 15_000 });
      await check?.(page);
    });
  }

  test('unknown route renders recoverable 404 for anonymous visitors', async ({ page }) => {
    await page.goto('/definitely-not-a-beach-league-route');
    await expect(navbar(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go home' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('legacy KOB creation link returns visitors to the public homepage', async ({ page }) => {
    await page.goto('/kob/create');
    await expect(page).toHaveURL(/\/$/);
    await expect(navbar(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: /Your game.*Your people.*Your beach/i })).toBeVisible();
    await expect(page.locator('a[href^="/kob"]')).toHaveCount(0);
  });

  const guarded = [
    ['/home', /Log In|Sign Up/i],
    ['/admin-view', /Sign in to continue/i],
  ];
  for (const [route, state] of guarded) {
    test(`${route} retains Navbar and exposes an actionable auth state`, async ({ page }) => {
      await page.goto(route);
      await expect(page.getByText(state).first()).toBeVisible({ timeout: 15_000 });
      await expect(navbar(page)).toBeVisible({ timeout: 15_000 });
    });
  }

  test('tournament management retains Navbar and a return link while disabled', async ({ page }) => {
    await page.route(/\/api\/feature-flags(?:\?|$)/, (flagRoute) => flagRoute.fulfill({
      json: { kob_tournaments: false },
    }));
    await page.goto('/kob/manage/999999999');
    await expect(page.getByRole('heading', { name: 'Feature unavailable' })).toBeVisible();
    await expect(navbar(page)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Return home' })).toHaveAttribute('href', '/home');
  });
});
