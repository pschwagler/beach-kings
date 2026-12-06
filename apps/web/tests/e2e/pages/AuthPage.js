import { expect } from '@playwright/test';
import { BasePage } from './BasePage.js';
import { formatPhoneForInput } from '../utils/test-helpers.js';

/**
 * Page Object Model for Authentication Modal
 */
export class AuthPage extends BasePage {
  constructor(page) {
    super(page);
    // Selectors
    this.selectors = {
      overlay: '.auth-modal-overlay',
      modal: '.auth-modal',
      closeButton: '.auth-modal__close',
      title: '.auth-modal__header h2',
      description: '.auth-modal__description',
      alert: '.auth-modal__alert',
      alertError: '.auth-modal__alert.error',
      alertSuccess: '.auth-modal__alert.success',
      form: '.auth-modal__form',
      
      // Form fields
      phoneInput: 'input.phone-input__input, input[type="tel"], input[name="phoneNumber"]',
      passwordInput: 'input[type="password"]',
      firstNameInput: 'input[name="firstName"]',
      lastNameInput: 'input[name="lastName"]',
      emailInput: 'input[name="email"]',
      codeInput: 'input[name="code"]',
      eligibilityCountry: 'label:has-text("Country") select',
      eligibilityRegion: 'label:has-text("State code") input',
      eligibilityAge: 'label:has-text("Age range") select',
      
      // Buttons
      submitButton: '.auth-modal__submit[type="submit"]',
      sendCodeButton: 'button:has-text("Send Code")',
      
      // Footer links
      signUpLink: '.auth-modal__footer-link:has-text("Sign up")',
      signInLink: '.auth-modal__footer-link:has-text("Log in")',
      forgotPasswordLink: '.auth-modal__footer-link:has-text("Forgot password")',
    };
  }

  /**
   * Wait for auth modal to be visible
   */
  async waitForModal() {
    await this.waitForElement(this.selectors.modal);
  }

  /**
   * Check if modal is visible
   */
  async isModalVisible() {
    return await this.isVisible(this.selectors.modal);
  }

  /**
   * Close the modal
   */
  async close() {
    await this.click(this.selectors.closeButton);
    await this.page.waitForSelector(this.selectors.modal, { state: 'hidden' });
  }

  /**
   * Get modal title
   */
  async getTitle() {
    return await this.getText(this.selectors.title);
  }

  /**
   * Get alert message (error or success)
   */
  async getAlertMessage() {
    if (await this.isVisible(this.selectors.alert)) {
      const alertText = await this.getText(this.selectors.alert);
      return alertText?.trim() || null;
    }
    return null;
  }

  /**
   * Check if error alert is visible
   */
  async hasError() {
    return await this.isVisible(this.selectors.alertError);
  }

  /**
   * Check if success alert is visible
   */
  async hasSuccess() {
    return await this.isVisible(this.selectors.alertSuccess);
  }

  /**
   * Fill phone number
   * PhoneInput component formats the number, so we need to handle that
   */
  async fillPhoneNumber(phoneNumber) {
    // Signup now begins with the age/location gate. Keeping this guard here
    // also updates older specs that fill fields step-by-step instead of using
    // the higher-level signup helper.
    await this.completeAdultEligibility();

    const phoneInput = this.page.locator('input.phone-input__input').first();
    if (!(await phoneInput.isVisible())) {
      await this.page.getByRole('radio', { name: 'Phone number' }).check();
    }

    const formattedPhone = formatPhoneForInput(phoneNumber);
    await phoneInput.fill(formattedPhone);
    await phoneInput.blur();
    await expect(phoneInput).toHaveValue(formattedPhone);
  }

  /**
   * Fill password
   */
  async fillPassword(password) {
    await this.fill(this.selectors.passwordInput, password);
  }

  /**
   * Fill full name
   */
  async fillFullName(fullName) {
    const parts = fullName.trim().split(/\s+/);
    const firstName = parts.shift() || '';
    const lastName = parts.join(' ') || 'Test';
    await this.fill(this.selectors.firstNameInput, firstName);
    await this.fill(this.selectors.lastNameInput, lastName);
  }

  /**
   * Fill email
   */
  async fillEmail(email) {
    await this.fill(this.selectors.emailInput, email);
  }

  /**
   * Fill verification code
   */
  async fillVerificationCode(code) {
    await this.fill(this.selectors.codeInput, code);
  }

  /**
   * Click submit button
   */
  async submit() {
    await this.page.locator(this.selectors.submitButton).first().click();
  }

  /**
   * Click send code button
   */
  async sendCode() {
    await this.click(this.selectors.sendCodeButton);
  }

  /**
   * Switch to sign up mode
   */
  async switchToSignUp() {
    await this.click(this.selectors.signUpLink);
    await expect(this.page.locator(this.selectors.title)).toHaveText('Create Account');
  }

  /**
   * Switch to sign in mode
   */
  async switchToSignIn() {
    await this.click(this.selectors.signInLink);
    await expect(this.page.locator(this.selectors.title)).toHaveText('Welcome back');
  }

  /**
   * Click forgot password link
   */
  async clickForgotPassword() {
    await this.click(this.selectors.forgotPasswordLink);
    await expect(this.page.locator(this.selectors.title)).toHaveText('Send Code');
  }


  /**
   * Perform login with password
   * @param {string} phoneNumber - Phone number in E.164 format or formatted
   * @param {string} password - User password
   */
  async loginWithPassword(phoneNumber, password) {
    // PhoneInput component handles formatting, but we should provide formatted input
    await this.fillPhoneNumber(phoneNumber);
    await this.fillPassword(password);
    await this.submit();
  }

  /** Complete the default adult eligibility gate when signup starts there. */
  async completeAdultEligibility() {
    const country = this.page.locator(this.selectors.eligibilityCountry);
    if (!(await country.isVisible().catch(() => false))) return;

    await country.selectOption('US');
    await this.page.locator(this.selectors.eligibilityRegion).fill('CA');
    await this.page.locator(this.selectors.eligibilityAge).selectOption('adult');
    await this.submit();
    await this.page.locator('input[name="firstName"]').waitFor({
      state: 'visible',
      timeout: 10000,
    });
  }

  /**
   * Perform signup
   * @param {string} phoneNumber - Phone number in E.164 format or formatted
   * @param {string} password - User password
   * @param {string} fullName - User's full name
   * @param {string} email - Optional email address
   */
  async signup(phoneNumber, password, fullName, email = '') {
    await this.completeAdultEligibility();
    await this.fillPhoneNumber(phoneNumber);
    await this.fillPassword(password);
    await this.fillFullName(fullName);
    if (email) {
      await this.fillEmail(email);
    }
    await this.submit();
  }

  /**
   * Perform SMS login
   * @param {string} phoneNumber - Phone number in E.164 format or formatted
   * @param {string} code - Verification code
   */
  async loginWithSms(phoneNumber, code) {
    await this.fillPhoneNumber(phoneNumber);
    await this.sendCode();
    // Wait for code input to appear or status message (indicates code was sent)
    await Promise.race([
      this.page.waitForSelector('input[name="code"]', { state: 'visible', timeout: 5000 }).catch(() => null),
      this.page.waitForSelector('.auth-modal__alert.success', { state: 'visible', timeout: 5000 }).catch(() => null),
    ]);
    await this.fillVerificationCode(code);
    await this.submit();
  }

  /**
   * Verify phone number (after signup)
   */
  async verifyPhone(code) {
    await this.fillVerificationCode(code);
    await this.submit();
  }
}
