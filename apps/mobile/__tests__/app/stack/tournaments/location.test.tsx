import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentLocationPicker from '@/components/screens/Tournaments/TournamentLocationPicker';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';

jest.mock('@/lib/api', () => ({ api: { searchPlaces: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useRouter: () => ({}), useSegments: () => ['(stack)', 'tournament', 'create'], useLocalSearchParams: () => ({}) }));
jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: React.forwardRef((props: object, ref: React.Ref<unknown>) => {
      React.useImperativeHandle(ref, () => ({ animateToRegion: jest.fn() }));
      return <View {...props} />;
    }),
    Marker: (props: object) => <View {...props} />,
  };
});

function renderPicker(onSave = jest.fn(), initialPin: { latitude: number; longitude: number } | null = null, initialAddress = '', onClose = jest.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ThemeProvider><TournamentLocationPicker initialPin={initialPin} initialAddress={initialAddress} onClose={onClose} onSave={onSave} /></ThemeProvider></QueryClientProvider>);
  return onSave;
}

beforeEach(() => jest.clearAllMocks());

it('searches an address, then lets the organizer place the exact beach pin before saving', async () => {
  jest.mocked(api.searchPlaces).mockResolvedValue([{ id: 'beach', primary_text: 'Beach entrance', secondary_text: 'Rockaway, NY', latitude: 40.5, longitude: -73.9 }]);
  const save = renderPicker();
  fireEvent.changeText(screen.getByTestId('tournament-place-search'), 'Beach entrance');
  fireEvent.press(await screen.findByText('Beach entrance'));
  fireEvent.press(screen.getByTestId('tournament-pin-map'), { nativeEvent: { coordinate: { latitude: 40.501, longitude: -73.901 } } });
  fireEvent.press(screen.getByTestId('tournament-save-pin'));
  expect(save).toHaveBeenCalledWith({ latitude: 40.501, longitude: -73.901 }, '');
});

it('keeps map placement usable when address search fails', async () => {
  jest.mocked(api.searchPlaces).mockRejectedValue(new Error('unavailable'));
  const save = renderPicker();
  fireEvent.changeText(screen.getByTestId('tournament-place-search'), 'Offline beach');
  expect(await screen.findByText(/Address search is unavailable/)).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-pin-map'), { nativeEvent: { coordinate: { latitude: 34, longitude: -118 } } });
  expect(screen.queryByText(/34\.00000/)).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-save-pin'));
  expect(save).toHaveBeenCalledWith({ latitude: 34, longitude: -118 }, '');
});

it('lets an existing pin be removed explicitly', () => {
  const save = renderPicker(jest.fn(), { latitude: 40.5, longitude: -73.9 });
  fireEvent.press(screen.getByText('Remove meeting spot'));
  expect(save).toHaveBeenCalledWith(null, '');
});

it('cancels a changed pin without saving it', () => {
  const save = jest.fn();
  const close = jest.fn();
  renderPicker(save, { latitude: 40.5, longitude: -73.9 }, 'Beach entrance', close);
  fireEvent.press(screen.getByTestId('tournament-pin-map'), { nativeEvent: { coordinate: { latitude: 34, longitude: -118 } } });
  fireEvent.press(screen.getByTestId('tournament-cancel-pin'));
  expect(close).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByTestId('tournament-center-pin')).toBeNull();
});

it('removing a meeting spot clears its address', () => {
  const save = renderPicker(jest.fn(), { latitude: 40.5, longitude: -73.9 }, 'Beach entrance');
  fireEvent.press(screen.getByText('Remove meeting spot'));
  expect(save).toHaveBeenCalledWith(null, '');
});

it('dragging the marker clears the stale address', () => {
  const save = renderPicker(jest.fn(), { latitude: 40.5, longitude: -73.9 }, 'Beach entrance');
  fireEvent(screen.getByLabelText('Tournament meeting spot. Drag to adjust.'), 'dragEnd', { nativeEvent: { coordinate: { latitude: 34, longitude: -118 } } });
  fireEvent.press(screen.getByTestId('tournament-save-pin'));
  expect(save).toHaveBeenCalledWith({ latitude: 34, longitude: -118 }, '');
});

it('can retry a failed place search without re-entering the query', async () => {
  jest.mocked(api.searchPlaces).mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue([{ id: 'beach', primary_text: 'Rockaway Beach', secondary_text: 'NY', latitude: 40.5, longitude: -73.9 }]);
  renderPicker();
  fireEvent.changeText(screen.getByTestId('tournament-place-search'), 'Rockaway');
  fireEvent.press(await screen.findByLabelText('Retry address search'));
  expect(await screen.findByText('Rockaway Beach')).toBeTruthy();
});


it('retains the address when a searched place is confirmed without moving its pin', async () => {
  jest.mocked(api.searchPlaces).mockResolvedValue([{ id: 'beach', primary_text: 'Beach entrance', secondary_text: 'Rockaway, NY', latitude: 40.5, longitude: -73.9 }]);
  const save = renderPicker();
  fireEvent.changeText(screen.getByTestId('tournament-place-search'), 'Beach entrance');
  fireEvent.press(await screen.findByText('Beach entrance'));
  fireEvent.press(screen.getByTestId('tournament-save-pin'));
  expect(save).toHaveBeenCalledWith({ latitude: 40.5, longitude: -73.9 }, 'Beach entrance, Rockaway, NY');
});
