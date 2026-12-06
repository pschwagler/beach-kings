import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SigninEmailPrompt from '@/features/auth/SigninEmailPrompt';

const mockRefreshUser = jest.fn();
const mockShowToast = jest.fn();
const mockRequest = jest.fn();
const mockVerify = jest.fn();
let mockNeedsEmail = false;

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 14, needs_signin_email: mockNeedsEmail },
    refreshUser: mockRefreshUser,
  }),
}));

jest.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

jest.mock('@/lib/api', () => ({
  api: {
    requestSigninEmail: (...args: unknown[]) => mockRequest(...args),
    verifySigninEmail: (...args: unknown[]) => mockVerify(...args),
  },
}));

function renderPrompt(onDismiss?: () => void) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SigninEmailPrompt onDismiss={onDismiss} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRequest.mockReset();
  mockVerify.mockReset();
  mockNeedsEmail = true;
  mockRefreshUser.mockResolvedValue(undefined);
});

it('only prompts eligible accounts', () => {
  mockNeedsEmail = false;
  const screen = renderPrompt();
  expect(screen.queryByText('Add an email to log in')).toBeNull();
});

it('shows a recoverable failure, verifies the email and refreshes the existing session', async () => {
  mockRequest.mockResolvedValue(undefined);
  mockVerify
    .mockRejectedValueOnce({ response: { data: { detail: 'That code expired.' } } })
    .mockResolvedValueOnce(undefined);
  const onDismiss = jest.fn();
  const screen = renderPrompt(onDismiss);
  fireEvent.changeText(screen.getByPlaceholderText('Email address'), ' fixture@example.com ');
  fireEvent.changeText(screen.getByPlaceholderText('Current password'), 'FixturePassword!');
  fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
  const code = await screen.findByPlaceholderText('6-digit code');
  expect(mockRequest).toHaveBeenCalledWith('fixture@example.com', 'FixturePassword!');
  expect(screen.getByRole('button', { name: 'Resend code' })).toBeDisabled();

  fireEvent.changeText(code, '123 456');
  fireEvent.press(screen.getByRole('button', { name: 'Verify email' }));
  expect(await screen.findByText('That code expired.')).toBeTruthy();
  expect(mockRefreshUser).not.toHaveBeenCalled();
  fireEvent.changeText(code, '234567');
  fireEvent.press(screen.getByRole('button', { name: 'Verify email' }));
  await waitFor(() => expect(mockRefreshUser).toHaveBeenCalledTimes(1));
  expect(mockVerify).toHaveBeenLastCalledWith('fixture@example.com', '234567');
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Email verified'), 'success');
});

it('can be dismissed before entering any credentials', () => {
  const onDismiss = jest.fn();
  const screen = renderPrompt(onDismiss);
  fireEvent.press(screen.getByRole('button', { name: 'Do this later' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(mockRequest).not.toHaveBeenCalled();
});
