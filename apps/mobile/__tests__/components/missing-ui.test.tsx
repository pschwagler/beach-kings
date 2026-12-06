/**
 * Tests for Badge, Card, and Input.
 * Covers labels, prop forwarding, and text input.
 */

import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Mocks — must be declared before any component imports
// ---------------------------------------------------------------------------

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colorScheme: 'light',
    themeMode: 'light',
    setThemeMode: jest.fn(),
  }),
}));

jest.mock('@beach-kings/shared/tokens', () => ({
  ...jest.requireActual('@beach-kings/shared/tokens'),
  colors: {
    primary: '#1a3a4a',
    textPrimary: '#1a1a1a',
    textTertiary: '#999999',
  },
  darkColors: {
    textPrimary: '#f5f5f5',
    textTertiary: '#737373',
    brandTeal: '#14b8a6',
  },
}));

jest.mock('@/theme/usePaletteColors', () => ({
  usePaletteColors: () => ({
    bgPage: '#f2f2f7',
    bgSurface: '#ffffff',
    bgElevated: '#ffffff',
    bgInset: '#f2f2f7',
    bgNav: '#1a3a4a',
    bgTabbar: '#ffffff',
    textDefault: '#1a1a1a',
    textMuted: '#6e6e73',
    textTertiary: '#8e8e93',
    textInverse: '#ffffff',
    borderStrong: '#c6c6c8',
    borderDivider: '#c6c6c8',
    brandTeal: '#1a3a4a',
    brandGold: '#d4a843',
    success: '#34c759',
    danger: '#ff3b30',
    warning: '#ff9500',
    info: '#007aff',
    successTint: '#e6f9ec',
    dangerTint: '#fff0ef',
    warningTint: '#fff8e6',
    infoTint: '#e6f2ff',
  }),
}));

// ---------------------------------------------------------------------------
// Component imports
// ---------------------------------------------------------------------------

import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { Text } from 'react-native';

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------

describe('Badge', () => {
  it('renders label text', () => {
    render(<Badge label="Active" />);
    expect(screen.getByText('Active')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

describe('Card', () => {
  it('renders children', () => {
    render(
      <Card>
        <Text>Card content</Text>
      </Card>
    );
    expect(screen.getByText('Card content')).toBeTruthy();
  });

  it('renders multiple children', () => {
    render(
      <Card>
        <Text>First</Text>
        <Text>Second</Text>
      </Card>
    );
    expect(screen.getByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('passes through ViewProps (testID)', () => {
    render(
      <Card testID="my-card">
        <Text>Inner</Text>
      </Card>
    );
    expect(screen.getByTestId('my-card')).toBeTruthy();
  });

  it('passes through accessibilityLabel', () => {
    render(
      <Card accessibilityLabel="Player card">
        <Text>Player info</Text>
      </Card>
    );
    expect(screen.getByLabelText('Player card')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

describe('Input', () => {
  it('renders with placeholder text', () => {
    render(
      <Input value="" onChangeText={jest.fn()} placeholder="Enter email" />
    );
    expect(screen.getByPlaceholderText('Enter email')).toBeTruthy();
  });

  it('calls onChangeText when text changes', () => {
    const onChangeText = jest.fn();
    render(
      <Input value="" onChangeText={onChangeText} placeholder="Username" />
    );
    fireEvent.changeText(screen.getByPlaceholderText('Username'), 'patrick');
    expect(onChangeText).toHaveBeenCalledWith('patrick');
  });

  it('has accessibilityLabel matching placeholder', () => {
    render(
      <Input value="" onChangeText={jest.fn()} placeholder="Enter password" />
    );
    expect(screen.getByLabelText('Enter password')).toBeTruthy();
  });

  it('renders with a controlled value', () => {
    render(
      <Input value="current-value" onChangeText={jest.fn()} placeholder="Field" />
    );
    const input = screen.getByPlaceholderText('Field');
    expect(input.props.value).toBe('current-value');
  });
});
