import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';
import OfflineBanner from '@/components/ui/OfflineBanner';

afterEach(() => onlineManager.setOnline(true));

function surfaces(sheet: boolean, nested: boolean) {
  return <>
    <OfflineBanner base message="Route offline" />
    <OfflineBanner visible={sheet} message="Sheet offline" />
    <OfflineBanner visible={nested} message="Nested sheet offline" />
  </>;
}

it('shows one banner on the topmost surface and removes it online', () => {
  const { rerender } = render(surfaces(true, false));
  expect(screen.queryByTestId('offline-banner')).toBeNull();

  act(() => onlineManager.setOnline(false));
  expect(screen.getByText('Sheet offline')).toBeVisible();
  expect(screen.getAllByTestId('offline-banner')).toHaveLength(1);

  rerender(surfaces(true, true));
  expect(screen.getByText('Nested sheet offline')).toBeVisible();
  expect(screen.getAllByTestId('offline-banner')).toHaveLength(1);

  rerender(surfaces(true, false));
  expect(screen.getByText('Sheet offline')).toBeVisible();

  rerender(surfaces(false, false));
  expect(screen.getByText('Route offline')).toBeVisible();
  act(() => onlineManager.setOnline(true));
  expect(screen.queryByTestId('offline-banner')).toBeNull();
});
