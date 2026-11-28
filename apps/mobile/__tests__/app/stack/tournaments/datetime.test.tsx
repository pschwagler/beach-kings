import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import TournamentDateTimeSheet from '@/components/screens/Tournaments/TournamentDateTimeSheet';
import ThemeProvider from '@/contexts/ThemeContext';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (value: object) => value }));
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = require('react-native');
  return (props: object) => <View {...props} />;
});

function mount(mode: 'date' | 'time') {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  const value = new Date(2026, 10, 7, 9, 30);
  render(<ThemeProvider><TournamentDateTimeSheet mode={mode} value={value} onConfirm={onConfirm} onClose={onClose} /></ThemeProvider>);
  return { value, onConfirm, onClose };
}

it('keeps date edits local until Done and preserves the start time', () => {
  const { onConfirm } = mount('date');
  expect(screen.getByRole('header', { name: 'Date' })).toBeTruthy();
  fireEvent(screen.getByTestId('tournament-datetime-wheel'), 'change', { type: 'set' }, new Date(2026, 10, 9, 1, 0));
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Done choosing date'));
  expect(onConfirm).toHaveBeenCalledWith(new Date(2026, 10, 9, 9, 30));
});

it('discards unconfirmed start-time edits on Cancel or a backdrop tap', () => {
  const { onConfirm, onClose } = mount('time');
  expect(screen.getByRole('header', { name: 'Start time' })).toBeTruthy();
  fireEvent(screen.getByTestId('tournament-datetime-wheel'), 'change', { type: 'set' }, new Date(2026, 10, 7, 11, 15));
  fireEvent.press(screen.getByLabelText('Cancel start time changes'));
  fireEvent.press(screen.getByTestId('tournament-datetime-backdrop', { includeHiddenElements: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onConfirm).not.toHaveBeenCalled();
});

it('commits a start-time edit without changing the event date', () => {
  const { onConfirm } = mount('time');
  fireEvent(screen.getByTestId('tournament-datetime-wheel'), 'change', { type: 'set' }, new Date(2028, 0, 1, 11, 15));
  fireEvent.press(screen.getByTestId('tournament-datetime-done'));
  expect(onConfirm).toHaveBeenCalledWith(new Date(2026, 10, 7, 11, 15));
});
