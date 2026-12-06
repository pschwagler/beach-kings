import { expect } from '@playwright/test';
import { BasePage } from './BasePage.js';

/**
 * Page Object Model for Home Page
 */
export class HomePage extends BasePage {
  constructor(page) {
    super(page);
    this.selectors = {
      signInButton: 'button:has-text("Log In"), button:has-text("Sign In")',
      signUpButton: 'button:has-text("Sign Up")',
    };
  }

  /**
   * Navigate to home page
   */
  async goto() {
    // goto() already waits for domcontentloaded, which is sufficient
    await super.goto('/');
  }

  /**
   * Navigate to authenticated home page
   */
  async gotoHome() {
    // goto() already waits for domcontentloaded, no need to call waitForLoad() again
    await super.goto('/home');
  }

  /** Whether the app has stored an access token for this page. */
  async isAuthenticated() {
    return this.page.evaluate(() => Boolean(localStorage.getItem('beach_access_token')));
  }

  /**
   * Click sign in button
   */
  async clickSignIn() {
    await this.openAuthModal(this.selectors.signInButton, 'Welcome back');
  }

  /**
   * Click sign up button
   */
  async clickSignUp() {
    await this.openAuthModal(this.selectors.signUpButton, 'Create Account');
  }

  async openAuthModal(buttonSelector, headingName) {
    const modal = this.page.locator('.auth-modal');
    const heading = modal.getByRole('heading', { name: headingName, exact: true });
    if (await heading.isVisible()) return;

    if (await modal.isVisible()) {
      await modal.getByRole('button', { name: 'Close authentication modal' }).click();
      await modal.waitFor({ state: 'hidden' });
    }

    // The landing button is visible before React attaches its click handler.
    const button = this.page.locator(buttonSelector).first();
    await expect(async () => {
      if (!(await heading.isVisible())) await button.click({ timeout: 1000 });
      await expect(heading).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10000 });
  }

  /**
   * Logout
   */
  async logout() {
    // Find the user menu button
    const userMenuButton = this.page.locator('button[aria-label="User menu"]').first();
    
    // Wait for button to be visible and enabled
    await userMenuButton.waitFor({ state: 'visible', timeout: 5000 });
    
    // Use JavaScript to click and ensure the click event fires
    await userMenuButton.evaluate((el) => {
      el.click();
    });
    
    // Wait for dropdown to appear (more reliable than timeout)
    await this.page.waitForSelector('.navbar-dropdown-user, .navbar-dropdown', { state: 'visible', timeout: 5000 });
    
    // Wait for the "Sign Out" item - try multiple selectors
    const signOutSelectors = [
      '.navbar-dropdown-user .navbar-dropdown-item:has-text("Sign Out")',
      '.navbar-dropdown .navbar-dropdown-item:has-text("Sign Out")',
      'button:has-text("Sign Out")',
    ];
    
    let signOutButton = null;
    for (const selector of signOutSelectors) {
      const btn = this.page.locator(selector).first();
      if (await btn.isVisible({ timeout: 1000 }).catch(() => false)) {
        signOutButton = btn;
        break;
      }
    }
    
    if (!signOutButton) {
      const dropdownHtml = await this.page.locator('.navbar-dropdown-user, .navbar-dropdown').first().innerHTML().catch(() => 'not found');
      throw new Error(`Could not find Sign Out button in dropdown. Dropdown HTML: ${dropdownHtml.substring(0, 200)}`);
    }
    
    // Set up navigation promise BEFORE clicking
    const navigationPromise = this.page.waitForURL('**/', { timeout: 10000 });
    
    // Click the sign out button - use JavaScript click to ensure it fires
    await signOutButton.evaluate((el) => el.click());
    
    // Wait for navigation to complete (logout redirects to /)
    await navigationPromise;
    
    // Wait for page to be ready after navigation
    await this.page.waitForLoadState('domcontentloaded');
    
    // Tokens should be cleared by the time navigation completes
    // Test will verify tokens are cleared if needed
  }

  /** Wait for successful authentication and navigation to the dashboard. */
  async waitForRedirectToHome() {
    await this.page.waitForURL(url => url.pathname === '/home', { timeout: 10000 });
    await expect.poll(() => this.isAuthenticated()).toBe(true);
  }

  /**
   * Wait for redirect to / (after logout)
   */
  async waitForRedirectToLanding() {
    await this.page.waitForURL(url => url.pathname === '/', { timeout: 10000 });
    await expect.poll(() => this.isAuthenticated()).toBe(false);
  }
}
