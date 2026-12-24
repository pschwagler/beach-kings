import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
const flags = vi.hoisted(() => ({ phone_auth: false }));
vi.mock('../../../hooks/useFeatureFlags', () => ({ useFeatureFlags: () => ({ flags }) }));
const methods = vi.hoisted(() => ({
  finishEmail: vi.fn(), loginWithGoogle: vi.fn(), completeAppleLogin: vi.fn(), loginWithPassword: vi.fn(), loginWithSms: vi.fn(),
  signup: vi.fn(), sendVerificationCode: vi.fn(), verifyPhone: vi.fn(), resetPassword: vi.fn(), verifyPasswordReset: vi.fn(), confirmPasswordReset: vi.fn(),
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => methods }));
vi.mock('../AppleAuthButton', () => ({ default: () => null }));
vi.mock('../GoogleAuthButton', () => ({ default: () => null }));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../ui/PhoneInput', () => ({ default: ({ value, onChange, onValidationChange }: { value: string; onChange: (value: string) => void; onValidationChange: (result: { isValid: boolean }) => void }) => <input aria-label="Phone" value={value} onChange={e => { onChange(e.target.value); onValidationChange({ isValid: true }); }} /> }));
import AuthModal from '../AuthModal';
import api from '../../../services/api';

beforeEach(() => { vi.clearAllMocks(); flags.phone_auth = false; });
it('allows email password login without requiring a phone number', async () => {
  methods.loginWithPassword.mockResolvedValue(undefined);
  const close = vi.fn();
  render(<AuthModal isOpen onClose={close} />);
  expect(screen.queryByRole('radio', { name: 'Phone number' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'person@example.com' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log In' }));
  await waitFor(() => expect(methods.loginWithPassword).toHaveBeenCalledWith('person@example.com', 'password'));
  expect(close).toHaveBeenCalled();
});

it('retains an accessible phone field for the SMS login flow', () => {
  flags.phone_auth = true;
  render(<AuthModal isOpen />);
  fireEvent.click(screen.getByRole('radio', { name: 'Phone number' }));
  fireEvent.click(screen.getByRole('button', { name: /text code instead/ }));
  expect(screen.getByRole('textbox', { name: 'Phone' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /password instead/ })).toBeInTheDocument();
});

it('renders structured provider errors as safe text without crashing', async () => {
  methods.loginWithPassword.mockRejectedValue({ response: { data: { detail: { code: 'CONFLICT', message: 'Use your original sign-in method.' } } } });
  render(<AuthModal isOpen />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'test@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log In' }));
  expect(await screen.findByText('Use your original sign-in method.')).toBeInTheDocument();
});

it('completes email signup, resend and verification without any phone input', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: { eligibility_token: 'test-eligibility' } });
  methods.signup.mockResolvedValue({});
  methods.verifyPhone.mockResolvedValue({ profile_complete: true });
  const close = vi.fn();
  render(<AuthModal isOpen mode="sign-up" onClose={close} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Country' }), { target: { value: 'US' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'State code' }), { target: { value: 'NY' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Age range' }), { target: { value: 'adult' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to account details' }));
  await screen.findByRole('textbox', { name: 'Email' });
  expect(screen.queryByRole('radio', { name: 'Phone number' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: /First Name/ }), { target: { value: 'Test' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Last Name/ }), { target: { value: 'Player' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'person@example.com' } });
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  await waitFor(() => expect(methods.signup).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: undefined, email: 'person@example.com', eligibilityToken: 'test-eligibility' })));
  fireEvent.click(await screen.findByRole('button', { name: 'Change email' }));
  expect(screen.getByRole('textbox', { name: /First Name/ })).toHaveValue('Test');
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'corrected@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Resend code' }));
  await waitFor(() => expect(methods.sendVerificationCode).toHaveBeenCalledWith('corrected@example.com'));
  fireEvent.change(screen.getByRole('textbox', { name: /Verification Code/ }), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify Account' }));
  await waitFor(() => expect(methods.verifyPhone).toHaveBeenCalledWith('corrected@example.com', '123456'));
  expect(close).toHaveBeenCalled();
});

it('completes email recovery through code verification and a new password', async () => {
  methods.resetPassword.mockResolvedValue({});
  methods.verifyPasswordReset.mockResolvedValue({ reset_token: 'test-reset' });
  methods.confirmPasswordReset.mockResolvedValue({});
  render(<AuthModal isOpen mode="reset-password" />);
  expect(screen.queryByRole('radio', { name: 'Phone number' })).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'person@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send Code' }));
  await waitFor(() => expect(methods.resetPassword).toHaveBeenCalledWith('person@example.com'));
  fireEvent.change(await screen.findByRole('textbox', { name: /Verification Code/ }), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(methods.verifyPasswordReset).toHaveBeenCalledWith('person@example.com', '123456'));
  fireEvent.change(await screen.findByLabelText('Password', { exact: true }), { target: { value: 'new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
  await waitFor(() => expect(methods.confirmPasswordReset).toHaveBeenCalledWith('test-reset', 'new-password'));
});


it('toggles password visibility without losing the entered password', () => {
  render(<AuthModal isOpen />);
  const password = screen.getByLabelText('Password', { exact: true });
  fireEvent.change(password, { target: { value: 'test-password' } });
  expect(password).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password).toHaveAttribute('type', 'text');
  expect(password).toHaveValue('test-password');
  fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
  expect(password).toHaveAttribute('type', 'password');
});

it('names the dialog, dismisses with Escape and restores focus to its opener', () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const close = vi.fn();
  const { unmount } = render(<AuthModal isOpen onClose={close} />);
  const dialog = screen.getByRole('dialog', { name: 'Welcome back' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
  unmount();
  expect(opener).toHaveFocus();
  opener.remove();
});

it('starts an invitation without a password and accepts a fallback code', async () => {
  window.history.replaceState(null, '', '/invite/demo');
  try {
    vi.mocked(api.post).mockResolvedValue({ data: { browser_key: 'browser' } });
    methods.finishEmail.mockResolvedValue('/invite/demo');
    render(<AuthModal isOpen />);
    fireEvent.click(screen.getByRole('button', { name: 'Use an email link or code instead' }));
    expect(screen.queryByLabelText('Password', { exact: true })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'player@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    const input = await screen.findByRole('textbox', { name: /Verification Code/ });
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with code' }));
    await waitFor(() => expect(methods.finishEmail).toHaveBeenCalledWith(
      expect.objectContaining({ browser_key: 'browser', destination: '/invite/demo' }), '123456',
    ));
  } finally {
    localStorage.removeItem('beach_email_request');
    window.history.replaceState(null, '', '/');
  }
});
