/**
 * Behavior tests for the Leave Feedback screen.
 *
 * Covers:
 *   - Screen renders with input and Cancel/Send actions
 *   - Send is disabled when input is empty (does not call api)
 *   - Cancel returns to the previous screen
 *   - Submitting calls api.submitFeedback with trimmed text and navigates back
 *   - On submission failure, an error message is shown
 */

import React from 'react';
import { Alert } from 'react-native';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';

let mockUserId: number | null;
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: mockUserId != null,
    user: mockUserId == null ? null : { id: mockUserId, moderation_status: 'active' },
  }),
}));

const mockBack = jest.fn();
const mockPush = jest.fn();
const mockAllowRemoval = jest.fn();
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: () => mockAllowRemoval,
}));

jest.mock('expo-router', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    useRouter: () => ({ push: mockPush, back: mockBack }),
    useIsFocused: () => true,
    useLocalSearchParams: () => ({}),
    Redirect: ({ href }: { href: string }) => <View testID={`redirect-${href}`} />,
    useSegments: () => [],
    Slot: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    Stack: {
      Screen: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    },
  };
});

const mockSubmitFeedback = jest.fn();

jest.mock('@/lib/api', () => ({
  api: {
    submitFeedback: (...args: unknown[]) => mockSubmitFeedback(...args),
  },
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
      <View testID={testID ?? 'safe-area-view'}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withRepeat: (v: unknown) => v,
    withTiming: (v: unknown) => v,
    Easing: { inOut: () => ({}), ease: {} },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Svg = ({ children }: { children?: React.ReactNode }) => <View>{children}</View>;
  const Path = () => null;
  return { __esModule: true, default: Svg, Svg, Path };
});

jest.mock('@/utils/haptics', () => ({
  hapticMedium: jest.fn().mockResolvedValue(undefined),
  hapticLight: jest.fn().mockResolvedValue(undefined),
  hapticHeavy: jest.fn().mockResolvedValue(undefined),
  hapticSuccess: jest.fn().mockResolvedValue(undefined),
  hapticError: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/theme/usePaletteColors', () => ({
  usePaletteColors: () => ({
    textInverse: '#fffdf8',
    textTertiary: '#697577',
  }),
}));

jest.mock('@/components/ui/icons', () => {
  const React = require('react');
  const { View } = require('react-native');
  const makeIcon = (name: string) => (_props: unknown) => <View testID={`icon-${name}`} />;
  return {
    ArrowLeftIcon: makeIcon('ArrowLeftIcon'),
    ChevronLeftIcon: makeIcon('ChevronLeftIcon'),
  };
});

const mockAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

import FeedbackRoute from '../../../../app/(stack)/settings/feedback';
import { FeedbackDraftProvider } from '@/components/screens/Settings/FeedbackDraftContext';

function feedbackTree(showRoute = true) {
  return <FeedbackDraftProvider>{showRoute ? <FeedbackRoute /> : null}</FeedbackDraftProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 7;
  onlineManager.setOnline(true);
});

describe('FeedbackScreen — render', () => {
  it('renders feedback screen with input and actions', () => {
    render(feedbackTree());
    expect(screen.getByTestId('feedback-screen')).toBeTruthy();
    expect(screen.getByTestId('feedback-input')).toBeTruthy();
    expect(screen.getByTestId('feedback-cancel-btn')).toBeTruthy();
    expect(screen.getByTestId('feedback-submit-btn')).toBeTruthy();
  });
});

describe('FeedbackScreen — actions', () => {
  it('does not submit when input is empty', () => {
    render(feedbackTree());
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    expect(mockSubmitFeedback).not.toHaveBeenCalled();
  });

  it('returns to previous screen when Cancel is pressed', () => {
    render(feedbackTree());
    fireEvent.press(screen.getByTestId('feedback-cancel-btn'));
    expect(mockBack).toHaveBeenCalled();
  });

  it('submits feedback with trimmed text and navigates back on success', async () => {
    mockSubmitFeedback.mockResolvedValue({ id: 1 });
    render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), '  App is great!  ');
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    await waitFor(() => {
      expect(mockSubmitFeedback).toHaveBeenCalledWith('App is great!', undefined, expect.any(AbortSignal));
    });
    await waitFor(() => {
      expect(mockBack).toHaveBeenCalled();
    });
    expect(mockAlert).toHaveBeenCalled();
  });

  it('shows an error message when submission fails', async () => {
    mockSubmitFeedback.mockRejectedValue(new Error('network'));
    render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'bug report');
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('feedback-error')).toBeTruthy();
    });
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('keeps the draft editable offline and waits for a manual retry', async () => {
    mockSubmitFeedback.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    mockSubmitFeedback.mockResolvedValueOnce({ id: 1 });
    render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'Synthetic draft');
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    await screen.findByText('Feedback couldn’t be sent. Check your connection, then tap Send to retry.');

    act(() => onlineManager.setOnline(false));
    expect(screen.getByTestId('offline-banner')).toBeVisible();
    expect(screen.getByDisplayValue('Synthetic draft')).toBeVisible();
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'Edited synthetic draft');
    expect(screen.getByTestId('feedback-submit-btn')).toBeDisabled();
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));

    act(() => onlineManager.setOnline(true));
    expect(screen.queryByTestId('offline-banner')).toBeNull();
    expect(screen.getByDisplayValue('Edited synthetic draft')).toBeVisible();
    expect(mockSubmitFeedback).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockSubmitFeedback).toHaveBeenLastCalledWith('Edited synthetic draft', undefined, expect.any(AbortSignal));
  });

  it('discards a previous account’s draft and ignores its late submission result', async () => {
    let resolveSubmission!: (value: { id: number }) => void;
    mockSubmitFeedback.mockReturnValueOnce(new Promise(resolve => { resolveSubmission = resolve; }));
    const { rerender } = render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'Previous account draft');
    fireEvent.press(screen.getByTestId('feedback-submit-btn'));
    const signal = mockSubmitFeedback.mock.calls[0][2] as AbortSignal;

    mockUserId = 8;
    rerender(feedbackTree());
    expect(signal.aborted).toBe(true);
    expect(screen.getByTestId('feedback-input')).toHaveProp('value', '');
    await act(async () => resolveSubmission({ id: 1 }));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockAlert).not.toHaveBeenCalled();
  });

  it('retains the draft when the route remounts and clears it on Cancel', () => {
    const { rerender } = render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'Recoverable draft');
    rerender(feedbackTree(false));
    rerender(feedbackTree());
    expect(screen.getByDisplayValue('Recoverable draft')).toBeVisible();

    fireEvent.press(screen.getByTestId('feedback-cancel-btn'));
    rerender(feedbackTree(false));
    rerender(feedbackTree());
    expect(screen.getByTestId('feedback-input')).toHaveProp('value', '');
  });

  it('clears the draft when signing out and back into the same account', () => {
    const { rerender } = render(feedbackTree());
    fireEvent.changeText(screen.getByTestId('feedback-input'), 'Previous session draft');
    mockUserId = null;
    rerender(feedbackTree());
    expect(screen.queryByTestId('feedback-input')).toBeNull();

    mockUserId = 7;
    rerender(feedbackTree());
    expect(screen.getByTestId('feedback-input')).toHaveProp('value', '');
  });
});
