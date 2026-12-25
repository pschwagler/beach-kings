/**
 * Tests for the Login screen.
 * Wireframe: TopNav back->welcome, email input, password,
 * "Forgot Password?" link, "Log In" button, OR divider,
 * Google + Apple OAuth buttons.
 */

let mockPhoneEnabled = true;
jest.mock('@/features/feature-flags/queries', () => ({
  useFeatureFlag: () => ({ enabled: mockPhoneEnabled, isLoading: false }),
}));

import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert, KeyboardAvoidingView } from 'react-native';

jest.mock('@/utils/haptics', () => ({
  hapticLight: jest.fn(),
  hapticMedium: jest.fn(),
  hapticHeavy: jest.fn(),
  hapticSuccess: jest.fn(),
  hapticError: jest.fn(),
}));

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useSegments: () => [],
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ canGoBack: () => true, push: mockPush, back: mockBack }),
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

const mockRequestEmailLogin = jest.fn();
const mockLogin = jest.fn();
const mockLoginWithGoogle = jest.fn();
const mockLoginWithApple = jest.fn();
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    requestEmailLogin: mockRequestEmailLogin,
    loginWithGoogle: mockLoginWithGoogle,
    loginWithApple: mockLoginWithApple,
  }),
}));

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

const mockIsAppleSignInAvailable = jest.fn<Promise<boolean>, []>(
  () => new Promise(() => {}),
);
const mockSignInWithApple = jest.fn();
jest.mock('@/lib/oauth', () => ({
  ...jest.requireActual('@/lib/oauth'),
  isAppleSignInAvailable: () => mockIsAppleSignInAvailable(),
  signInWithApple: () => mockSignInWithApple(),
}));

jest.spyOn(Alert, 'alert');

import LoginScreen from '../../../app/(auth)/login';

/** The Log In button (not the TopNav header). */
function getLogInButton(helpers: ReturnType<typeof render>) {
  return helpers.getByLabelText('Log In');
}

describe('LoginScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders email and password inputs', () => {
    const { getByPlaceholderText } = render(<LoginScreen />);
    expect(getByPlaceholderText('Email')).toBeTruthy();
    expect(getByPlaceholderText('Password')).toBeTruthy();
  });

  it('requests a link without a password and keeps the email out of navigation', async () => {
    const screen = render(<LoginScreen />);
    fireEvent.changeText(screen.getByPlaceholderText('Email'), ' court@example.com ');
    fireEvent.press(screen.getByLabelText('Use an email link or code'));
    expect(screen.queryByPlaceholderText('Password')).toBeNull();
    fireEvent.press(screen.getByLabelText('Send sign-in link'));
    await waitFor(() => expect(mockRequestEmailLogin).toHaveBeenCalledWith('court@example.com'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(auth)/verify', params: { intent: 'login' } });
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('offers phone login and can return to the email form', () => {
    const screen = render(<LoginScreen />);
    fireEvent.press(screen.getByLabelText('Log in with phone'));
    expect(screen.getByPlaceholderText('Phone number')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Email')).toBeNull();
    fireEvent.press(screen.getByLabelText('Back to email login'));
    expect(screen.getByPlaceholderText('Email')).toBeTruthy();
  });

  it('renders "Log In" text (button title and/or nav title) but not "Sign In"', () => {
    const result = render(<LoginScreen />);
    // At least one "Log In" text should appear (button and/or nav title)
    expect(result.getAllByText('Log In').length).toBeGreaterThanOrEqual(1);
    // "Sign In" must not appear as button/heading text (standalone, not part of "Sign Up")
    expect(result.queryByText('Sign In')).toBeNull();
  });

  it('renders "Forgot Password?" link', () => {
    const { getByText } = render(<LoginScreen />);
    expect(getByText('Forgot Password?')).toBeTruthy();
  });

  it('navigates to forgot-password when link is pressed', () => {
    const { getByText } = render(<LoginScreen />);
    fireEvent.press(getByText('Forgot Password?'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/forgot-password');
  });

  it('gives the forgot-password link a 44-point touch target', () => {
    const { getByRole } = render(<LoginScreen />);
    expect(
      getByRole('link', { name: 'Forgot password' }).props.className,
    ).toContain('min-h-touch');
  });

  it('renders OR divider text', () => {
    const { getByText } = render(<LoginScreen />);
    expect(getByText('OR')).toBeTruthy();
  });

  it('renders Google sign in button', () => {
    const { getByText } = render(<LoginScreen />);
    expect(getByText('Continue with Google')).toBeTruthy();
  });

  it('renders Apple sign in button on iOS when available', async () => {
    mockIsAppleSignInAvailable.mockResolvedValueOnce(true);
    const OriginalPlatform = require('react-native').Platform;
    OriginalPlatform.OS = 'ios';
    const { getByText, findByText } = render(<LoginScreen />);
    expect(getByText('Continue with Google')).toBeTruthy();
    expect(await findByText('Continue with Apple')).toBeTruthy();
  });

  it('submits the trimmed email and original password', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), '  test@example.com  ');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'password123');
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'password123',
      });
    });
  });

  it('offers signup for first-time Apple login without bypassing eligibility', async () => {
    mockIsAppleSignInAvailable.mockResolvedValueOnce(true);
    mockSignInWithApple.mockResolvedValueOnce({ idToken: 'token', authorizationCode: 'code' });
    mockLoginWithApple.mockRejectedValueOnce({ response: { data: { detail: { code: 'APPLE_AUTH_ELIGIBILITY' } } } });
    const result = render(<LoginScreen />);
    fireEvent.press(await result.findByText('Continue with Apple'));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Sign In Failed', expect.stringContaining('age check'), expect.any(Array)));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
    buttons.find((button: { text: string }) => button.text === 'Sign Up').onPress();
    expect(mockPush).toHaveBeenCalledWith('/(auth)/signup');
  });

  it('silently exits canceled Apple login', async () => {
    const { OAuthCancelledError } = require('@/lib/oauth');
    mockIsAppleSignInAvailable.mockResolvedValueOnce(true);
    mockSignInWithApple.mockRejectedValueOnce(new OAuthCancelledError());
    const result = render(<LoginScreen />);
    fireEvent.press(await result.findByText('Continue with Apple'));
    await waitFor(() => expect(mockSignInWithApple).toHaveBeenCalled());
    expect(mockLoginWithApple).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('does not call console.log during a successful submit', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    mockLogin.mockResolvedValueOnce(undefined);
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'password123');
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalled();
    });
    expect(consoleSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('does not call console.log when login fails', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    mockLogin.mockRejectedValueOnce(new Error('fail'));
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'wrongpass');
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(result.getByRole('alert')).toBeTruthy();
    });
    expect(consoleSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('shows an inline credential error and clears it when the player edits', async () => {
    mockLogin.mockRejectedValueOnce({
      response: { data: { detail: 'That email or password doesn’t match.' } },
    });
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'wrongpass');
    fireEvent.press(getLogInButton(result));

    expect(await result.findByText('That email or password doesn’t match.')).toBeTruthy();
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'corrected-password');
    expect(result.queryByRole('alert')).toBeNull();
  });

  it('shows readable server cooldown guidance', async () => {
    mockLogin.mockRejectedValueOnce({
      response: {
        data: {
          detail: 'Too many sign-in attempts. Try again in 15 minutes.',
        },
      },
    });
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'wrongpass');
    fireEvent.press(getLogInButton(result));

    expect(await result.findByText('Too many sign-in attempts. Try again in 15 minutes.')).toBeTruthy();
  });

  it('does not submit when fields are empty', async () => {
    const result = render(<LoginScreen />);
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(
        result.getByText('Please enter a valid email address.'),
      ).toBeTruthy();
      expect(
        result.getByText('Password must be at least 8 characters.'),
      ).toBeTruthy();
    });
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('requires a password even when the email is valid', async () => {
    const result = render(<LoginScreen />);
    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.press(getLogInButton(result));

    expect(await result.findByText('Password must be at least 8 characters.')).toBeTruthy();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('shows an inline connection error when login throws', async () => {
    mockLogin.mockRejectedValueOnce(new Error('network error'));
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'password123');
    fireEvent.press(getLogInButton(result));

    expect(await result.findByText(
      'Couldn’t log in right now. Check your connection and try again.',
    )).toBeTruthy();
  });

  it('renders "Sign Up" link for new users', () => {
    const { getByText } = render(<LoginScreen />);
    expect(getByText('Sign Up')).toBeTruthy();
    expect(getByText("Don't have an account?")).toBeTruthy();
  });

  it('does NOT call hapticError on successful login', async () => {
    const { hapticError } = require('@/utils/haptics');
    mockLogin.mockResolvedValueOnce(undefined);
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'password123');
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalled();
    });
    expect(hapticError).not.toHaveBeenCalled();
  });

  it('calls hapticError on login failure', async () => {
    const { hapticError } = require('@/utils/haptics');
    mockLogin.mockRejectedValueOnce(new Error('fail'));
    const result = render(<LoginScreen />);

    fireEvent.changeText(result.getByPlaceholderText('Email'), 'test@example.com');
    fireEvent.changeText(result.getByPlaceholderText('Password'), 'wrongpass');
    fireEvent.press(getLogInButton(result));

    await waitFor(() => {
      expect(result.getByRole('alert')).toBeTruthy();
    });
    expect(hapticError).toHaveBeenCalledTimes(1);
  });

  // -------------------------------------------------------------------------
  // H1 — KeyboardAvoidingView structural check
  // -------------------------------------------------------------------------

  it('wraps content in KeyboardAvoidingView after TopNav', () => {
    const { UNSAFE_getAllByType } = render(<LoginScreen />);
    const kavInstances = UNSAFE_getAllByType(KeyboardAvoidingView);
    expect(kavInstances.length).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // P1 — Password toggle
  // -------------------------------------------------------------------------

  it('password field renders as secure by default', () => {
    const { getByPlaceholderText } = render(<LoginScreen />);
    const passwordInput = getByPlaceholderText('Password');
    expect(passwordInput.props.secureTextEntry).toBe(true);
  });

  it('pressing show-password toggle reveals the password', () => {
    const { getByPlaceholderText, getByLabelText } = render(<LoginScreen />);
    const passwordInput = getByPlaceholderText('Password');
    expect(passwordInput.props.secureTextEntry).toBe(true);
    fireEvent.press(getByLabelText('Show password'));
    expect(getByPlaceholderText('Password').props.secureTextEntry).toBe(false);
  });

  it('toggle button changes a11y label after pressing', () => {
    const { getByLabelText } = render(<LoginScreen />);
    fireEvent.press(getByLabelText('Show password'));
    expect(getByLabelText('Hide password')).toBeTruthy();
  });
});

it('keeps email login available while phone sign-in is paused', () => {
  mockPhoneEnabled = false;
  try {
    const screen = render(<LoginScreen />);
    expect(screen.getByPlaceholderText('Email')).toBeTruthy();
    expect(screen.queryByLabelText('Log in with phone')).toBeNull();
  } finally {
    mockPhoneEnabled = true;
  }
});
