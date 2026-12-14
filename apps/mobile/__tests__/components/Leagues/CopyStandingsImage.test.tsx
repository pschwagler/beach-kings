import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PixelRatio } from 'react-native';
import { setImageAsync } from 'expo-clipboard';
import CopyStandingsImage from '@/components/screens/Leagues/CopyStandingsImage';
import { layoutStandingsImage } from '@/components/screens/Leagues/standingsImageLayout';

const mockToDataURL = jest.fn();

jest.mock('expo-clipboard', () => ({ setImageAsync: jest.fn() }));
jest.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('@/components/screens/Leagues/StandingsImageCanvas', () => ({
  __esModule: true,
  default: ({ canvasRef, onLayout }: { canvasRef: { current: unknown }; onLayout: () => void }) => {
    require('react').useLayoutEffect(() => {
      canvasRef.current = { toDataURL: mockToDataURL };
      onLayout();
      return () => { canvasRef.current = null; };
    }, [canvasRef]);
    return null;
  },
}));

const standings = [{
  rank: 1, player_id: 1, display_name: 'Demo Dune', initials: 'DD', wins: 8, losses: 2,
  win_rate: 80, rating: 1550, global_rating: 1600, rating_delta: -7, games_played: 10,
}];
const input = { standings, leagueName: 'Demo Beach League', seasonName: 'Demo Season', isSeasonView: true };
const png = 'iVBORw0KGgoTEST';

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(setImageAsync).mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('uses density-adjusted iOS capture dimensions and copies native PNG data', async () => {
  jest.spyOn(PixelRatio, 'get').mockReturnValue(3);
  mockToDataURL.mockImplementationOnce((callback) => callback(png));
  render(<CopyStandingsImage {...input} />);
  fireEvent.press(screen.getByRole('button', { name: 'Copy standings PNG' }));

  const image = layoutStandingsImage(input);
  expect(mockToDataURL).toHaveBeenCalledWith(expect.any(Function), {
    width: Math.floor(image.width * image.scale / 3),
    height: Math.floor(image.height * image.scale / 3),
  });
  await waitFor(() => expect(screen.getByText('Standings image copied.')).toBeTruthy());
  expect(setImageAsync).toHaveBeenCalledWith(png);
});

it('reports a clipboard write failure and enables retry', async () => {
  mockToDataURL.mockImplementationOnce((callback) => callback(png));
  jest.mocked(setImageAsync).mockRejectedValueOnce(new Error('Unavailable'));
  render(<CopyStandingsImage {...input} />);
  fireEvent.press(screen.getByRole('button', { name: 'Copy standings PNG' }));

  await screen.findByText('Could not copy standings. Try again.');
  expect(screen.getByRole('button', { name: 'Copy standings PNG', disabled: false })).toBeTruthy();
});

it('ignores callbacks after a timeout or after unmount', () => {
  jest.useFakeTimers();
  const { unmount } = render(<CopyStandingsImage {...input} />);
  fireEvent.press(screen.getByRole('button', { name: 'Copy standings PNG' }));
  const timedOutCallback = mockToDataURL.mock.calls[0]![0];

  act(() => jest.advanceTimersByTime(10000));
  expect(screen.getByText('Could not copy standings. Try again.')).toBeTruthy();
  act(() => timedOutCallback(png));
  expect(setImageAsync).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole('button', { name: 'Copy standings PNG' }));
  const unmountedCallback = mockToDataURL.mock.calls[1]![0];
  unmount();
  act(() => unmountedCallback(png));
  expect(setImageAsync).not.toHaveBeenCalled();
});

it('reports oversized exports without attempting a partial image', () => {
  render(<CopyStandingsImage {...input} standings={Array.from({ length: 1000 }, () => standings[0]!)} />);
  fireEvent.press(screen.getByRole('button', { name: 'Copy standings PNG' }));

  expect(screen.getByText('These standings are too large to copy as one image.')).toBeTruthy();
  expect(mockToDataURL).not.toHaveBeenCalled();
  expect(setImageAsync).not.toHaveBeenCalled();
});
