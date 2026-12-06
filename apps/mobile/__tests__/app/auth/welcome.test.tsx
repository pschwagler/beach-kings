/**
 * Tests for the Welcome screen.
 * Wireframe: dark navy bg, Beach League lockup branding,
 * "Get Started" -> signup, "I Already Have an Account" -> login.
 */

import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';

const mockOpenPublicWebUrl = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/externalUrls', () => ({
  openPublicWebUrl: (url: string) => mockOpenPublicWebUrl(url),
}));

const mockPush = jest.fn();
const mockTournamentFlag = jest.fn((_key: string) => ({ enabled: true, isLoading: false }));
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: (key: string) => mockTournamentFlag(key) }));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

import WelcomeScreen from '../../../app/(auth)/welcome';
import { PUBLIC_URLS } from '@/lib/publicUrls';

describe('WelcomeScreen', () => {
  beforeEach(() => {
    mockTournamentFlag.mockReturnValue({ enabled: true, isLoading: false });
    mockPush.mockClear();
    mockOpenPublicWebUrl.mockClear();
  });

  it('hides tournament promotion when only the KOB flags are enabled', () => {
    mockTournamentFlag.mockImplementation((key) => ({ enabled: key.startsWith('kob_'), isLoading: false }));
    const { queryByText, getByText } = render(<WelcomeScreen />);
    expect(queryByText(/tournaments/i)).toBeNull();
    expect(getByText('Track your games')).toBeTruthy();
  });

  it('shows fixed-partner tournaments when they are available', () => {
    mockTournamentFlag.mockImplementation((key) => ({ enabled: key === 'tournaments', isLoading: false }));
    expect(render(<WelcomeScreen />).getByText('Fixed-partner tournaments')).toBeTruthy();
  });

  it('renders the accessible brand lockup', () => {
    const { getByLabelText, getByTestId } = render(<WelcomeScreen />);
    expect(getByLabelText('Beach League')).toBeTruthy();
    expect(getByTestId('welcome-brand-lockup')).toBeTruthy();
  });

  it('renders the full court-line brand motif as decoration', () => {
    const { getByTestId } = render(<WelcomeScreen />);
    const motif = getByTestId('court-line-motif-welcome', {
      includeHiddenElements: true,
    });
    expect(motif.props.accessible).toBe(false);
    expect(motif.props.pointerEvents).toBe('none');
  });

  it('keeps all content in a scrollable container for scaled text', () => {
    const { getByTestId } = render(<WelcomeScreen />);
    const scrollView = getByTestId('welcome-scroll-view');

    expect(scrollView.props.contentContainerStyle).toEqual(
      expect.objectContaining({ flexGrow: 1 }),
    );
    expect(scrollView.props.scrollEnabled).not.toBe(false);
  });

  it('renders "Get Started" button', () => {
    const { getByText } = render(<WelcomeScreen />);
    expect(getByText('Get Started')).toBeTruthy();
  });

  it('renders "I Already Have an Account" link', () => {
    const { getByText } = render(<WelcomeScreen />);
    expect(getByText('I Already Have an Account')).toBeTruthy();
  });

  it('navigates to signup when "Get Started" is pressed', () => {
    const { getByText } = render(<WelcomeScreen />);
    fireEvent.press(getByText('Get Started'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/signup');
  });

  it('navigates to login when "I Already Have an Account" is pressed', () => {
    const { getByText } = render(<WelcomeScreen />);
    fireEvent.press(getByText('I Already Have an Account'));
    expect(mockPush).toHaveBeenCalledWith('/(auth)/login');
  });

  it('has proper accessibility on the Get Started button', () => {
    const { getByLabelText } = render(<WelcomeScreen />);
    expect(getByLabelText('Get Started')).toBeTruthy();
  });

  it('has proper accessibility on the sign in link', () => {
    const { getByLabelText } = render(<WelcomeScreen />);
    expect(getByLabelText('I already have an account')).toBeTruthy();
  });

  it('has a stable E2E selector on the sign in link', () => {
    const { getByTestId } = render(<WelcomeScreen />);
    expect(getByTestId('welcome-sign-in-link')).toBeTruthy();
  });

  it.each([
    ['Terms of Service', PUBLIC_URLS.terms],
    ['Privacy Policy', PUBLIC_URLS.privacy],
  ])('opens the canonical %s URL', (label, expectedUrl) => {
    const { getByText } = render(<WelcomeScreen />);
    fireEvent.press(getByText(label));
    expect(mockOpenPublicWebUrl).toHaveBeenCalledWith(expectedUrl);
  });

  it.each(['Terms of Service', 'Privacy Policy'])(
    'gives the %s link a 44-point touch target',
    (label) => {
      const { getByRole } = render(<WelcomeScreen />);
      expect(getByRole('link', { name: label }).props.className).toContain(
        'min-h-touch',
      );
    },
  );
});
