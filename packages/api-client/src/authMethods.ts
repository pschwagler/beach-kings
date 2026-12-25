import type { AxiosInstance } from "axios";
import type {
  AuthResponse,
  UserMeResponse,
  ChangePasswordRequest,
  ChangePasswordResponse,
} from "@beach-kings/shared";

export function createAuthMethods(api: AxiosInstance) {
  return {
    async checkYouthEligibility(data: {
      declared_band: 'under_minimum' | 'junior' | 'adult';
      assurance_source: 'apple_declared_age_range' | 'self_declared';
      declaration_source:
        | 'self_declared'
        | 'guardian_declared'
        | 'verified'
        | 'guardian_verified'
        | 'not_shared';
      guardian_consent: boolean;
    }): Promise<{ eligibility_token: string; age_group: 'junior' | 'adult'; minimum_age: number; policy: 'global-14-v1' }> {
      const response = await api.post('/api/auth/youth-eligibility', data);
      return response.data;
    },
    /**
     * Password login — accepts phone_number OR email (not both).
     */
    async login(credentials: {
      phone_number?: string;
      email?: string;
      password: string;
    }): Promise<AuthResponse> {
      const response = await api.post<AuthResponse>('/api/auth/login', credentials);
      return response.data;
    },

    /**
     * Register a new user. Requires EITHER phone_number OR email plus password.
     * first_name + last_name preferred; falls back to full_name splitting.
     */
    async signup(data: {
      phone_number?: string;
      email?: string;
      password: string;
      first_name?: string;
      last_name?: string;
      full_name?: string;
      eligibility_token?: string;
      verification_link?: 'app' | 'web';
    }) {
      const response = await api.post<{ status: string; message: string; browser_key?: string }>('/api/auth/signup', data);
      return response.data;
    },

    async logout(): Promise<{ status: string }> {
      const response = await api.post<{ status: string }>('/api/auth/logout');
      return response.data;
    },

    /**
     * Exchange a Google ID token for Beach League auth tokens.
     */
    async googleAuth(idToken: string, eligibilityToken?: string): Promise<AuthResponse> {
      const response = await api.post<AuthResponse>('/api/auth/google', {
        id_token: idToken,
        eligibility_token: eligibilityToken,
      });
      return response.data;
    },

    /**
     * Exchange an Apple ID token for Beach League auth tokens.
     */
    async appleAuth(credential: {
      idToken: string;
      authorizationCode: string;
      eligibilityToken?: string;
    }): Promise<AuthResponse> {
      const response = await api.post<AuthResponse>('/api/auth/apple', {
        id_token: credential.idToken,
        authorization_code: credential.authorizationCode,
        eligibility_token: credential.eligibilityToken,
      });
      return response.data;
    },

    /**
     * Link a Google account to the currently authenticated user.
     *
     * Fails if the Google account is already linked to a different Beach League
     * user. Returns the updated user record with `google_connected: true`.
     *
     * Maps to POST /api/auth/google/add.
     */
    async linkGoogle(idToken: string): Promise<UserMeResponse> {
      const response = await api.post<UserMeResponse>('/api/auth/google/add', { id_token: idToken });
      return response.data;
    },

    /**
     * Link an Apple account to the currently authenticated user.
     *
     * Fails if the Apple account is already linked to a different Beach League
     * user. Returns the updated user record with `apple_connected: true`.
     *
     * Maps to POST /api/auth/apple/add.
     */
    async linkApple(credential: {
      idToken: string;
      authorizationCode: string;
    }): Promise<UserMeResponse> {
      const response = await api.post<UserMeResponse>('/api/auth/apple/add', {
        id_token: credential.idToken,
        authorization_code: credential.authorizationCode,
      });
      return response.data;
    },

    /**
     * Send SMS verification code to the given phone number.
     */
    async sendVerification(phoneNumber: string) {
      const response = await api.post('/api/auth/send-verification', {
        phone_number: phoneNumber,
      });
      return response.data;
    },

    /**
     * Verify phone number with the 6-digit OTP code.
     */
    async verifyPhone(phoneNumber: string, code: string) {
      const response = await api.post('/api/auth/verify-phone', {
        phone_number: phoneNumber,
        code,
      });
      return response.data;
    },

    /**
     * Request a one-time OTP to attach a phone number to the signed-in account.
     * User must have no phone on file; phone changes are handled via support.
     */
    async requestAddPhone(phoneNumber: string): Promise<{ status: string }> {
      const response = await api.post('/api/auth/phone/add/request', {
        phone_number: phoneNumber,
      });
      return response.data;
    },

    /**
     * Verify the add-phone OTP and attach the phone to the current user.
     * Returns the updated /me-shaped user.
     */
    async verifyAddPhone(phoneNumber: string, code: string) {
      const response = await api.post('/api/auth/phone/add/verify', {
        phone_number: phoneNumber,
        code,
      });
      return response.data;
    },

    /**
     * Verify email with the 6-digit OTP code.
     */
    async requestEmailLogin(email: string) {
      const response = await api.post<{ browser_key: string }>('/api/auth/passwordless/request', {
        email, client: 'app',
      });
      return response.data;
    },

    async verifyEmailLogin(email: string, proof: string, browserKey: string) {
      const response = await api.post<AuthResponse>('/api/auth/passwordless/verify', {
        email, proof, browser_key: browserKey,
      });
      return response.data;
    },

    async verifyEmail(email: string, code: string, browserKey?: string) {
      const response = await api.post('/api/auth/verify-email', {
        ...(browserKey ? { browser_key: browserKey } : {}),
        email,
        code,
      });
      return response.data;
    },

    /**
     * Passwordless SMS login — send code first via sendVerification().
     */
    async smsLogin(phoneNumber: string, code: string) {
      const response = await api.post('/api/auth/sms-login', {
        phone_number: phoneNumber,
        code,
      });
      return response.data;
    },

    /**
     * Step 1/3: Request a password-reset OTP via SMS.
     */
    async resetPassword(phoneNumber: string) {
      const response = await api.post('/api/auth/reset-password', {
        phone_number: phoneNumber,
      });
      return response.data;
    },

    /**
     * Step 2/3: Verify the reset OTP. Returns a reset_token.
     */
    async resetPasswordVerify(phoneNumber: string, code: string) {
      const response = await api.post('/api/auth/reset-password-verify', {
        phone_number: phoneNumber,
        code,
      });
      return response.data;
    },

    /**
     * Step 1/3 (email): Request a password-reset OTP via email.
     */
    async resetPasswordEmail(email: string) {
      const response = await api.post('/api/auth/reset-password-email', {
        email,
      });
      return response.data;
    },

    /**
     * Step 2/3 (email): Verify the emailed reset OTP. Returns a reset_token.
     */
    async resetPasswordEmailVerify(email: string, code: string) {
      const response = await api.post(
        '/api/auth/reset-password-email-verify',
        { email, code },
      );
      return response.data;
    },

    /**
     * Step 3/3: Confirm new password using the reset_token from step 2.
     */
    async resetPasswordConfirm(resetToken: string, newPassword: string) {
      const response = await api.post('/api/auth/reset-password-confirm', {
        reset_token: resetToken,
        new_password: newPassword,
      });
      return response.data;
    },

    /** Resend the newest email verification code for a pending signup. */
    async sendEmailVerification(email: string) {
      const response = await api.post('/api/auth/send-email-verification', {
        email,
      });
      return response.data;
    },

    /**
     * Refresh an expired access token.
     */
    async refreshToken(refreshToken: string) {
      const response = await api.post('/api/auth/refresh', {
        refresh_token: refreshToken,
      });
      return response.data;
    },

    /**
     * Send a verification code to a legacy account's new sign-in email.
     */
    async requestSigninEmail(email: string, currentPassword: string) {
      await api.post('/api/auth/email/add/request', { email, current_password: currentPassword });
    },

    async verifySigninEmail(email: string, code: string) {
      await api.post('/api/auth/email/add/verify', { email, code });
    },

    /** Get the authenticated user's info. */
    async getMe(): Promise<UserMeResponse> {
      const response = await api.get<UserMeResponse>('/api/auth/me');
      return response.data;
    },

    /**
     * Change the authenticated user's password.
     * Revokes all existing refresh tokens on success.
     *
     * @throws 401 when current_password is wrong.
     * @throws 400 when new_password is too short or the account is OAuth-only.
     */
    async changePassword(currentPassword: string, newPassword: string): Promise<ChangePasswordResponse> {
      const payload: ChangePasswordRequest = {
        current_password: currentPassword,
        new_password: newPassword,
      };
      const response = await api.post<ChangePasswordResponse>('/api/auth/change-password', payload);
      return response.data;
    },
  };
}
