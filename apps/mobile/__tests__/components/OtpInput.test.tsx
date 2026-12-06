/**
 * Focused tests for OtpInput component.
 * Covers: cell count, backspace, paste, onComplete, and returnKeyType.
 */

import React, { useState } from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react-native';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

jest.mock('@/hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

jest.mock('@beach-kings/shared/tokens', () =>
  jest.requireActual('@beach-kings/shared/tokens'),
);

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

import OtpInput from '@/components/ui/OtpInput';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Controlled wrapper so we can drive value changes through the component's
 * own onChange callback the same way a real form would.
 */
function ControlledOtpInput({
  length = 6,
  onComplete,
}: {
  length?: number;
  onComplete?: (v: string) => void;
}) {
  const [value, setValue] = useState('');
  return (
    <OtpInput
      value={value}
      onChange={setValue}
      length={length}
      onComplete={onComplete}
    />
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OtpInput', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      jest.runAllTimers();
    });
    jest.useRealTimers();
  });

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  describe('rendering', () => {
    it('renders 6 cells by default', () => {
      render(<OtpInput value="" onChange={jest.fn()} />);
      for (let i = 1; i <= 6; i++) {
        expect(screen.getByLabelText(`OTP digit ${i}`)).toBeTruthy();
      }
    });

    it('renders a custom number of cells', () => {
      render(<OtpInput length={4} value="" onChange={jest.fn()} />);
      for (let i = 1; i <= 4; i++) {
        expect(screen.getByLabelText(`OTP digit ${i}`)).toBeTruthy();
      }
      expect(screen.queryByLabelText('OTP digit 5')).toBeNull();
    });

    it('populates cells from the value prop', () => {
      render(<OtpInput value="123" onChange={jest.fn()} />);
      expect(screen.getByLabelText('OTP digit 1')).toHaveProp('value', '1');
      expect(screen.getByLabelText('OTP digit 2')).toHaveProp('value', '2');
      expect(screen.getByLabelText('OTP digit 3')).toHaveProp('value', '3');
      // Cells beyond current value are empty.
      expect(screen.getByLabelText('OTP digit 4')).toHaveProp('value', '');
    });
  });

  // -------------------------------------------------------------------------
  // H4 — returnKeyType on last cell
  // -------------------------------------------------------------------------

  describe('returnKeyType', () => {
    it('last cell (index 5 of 6) has returnKeyType="done"', () => {
      render(<OtpInput value="" onChange={jest.fn()} />);
      expect(screen.getByLabelText('OTP digit 6')).toHaveProp('returnKeyType', 'done');
    });

    it('first cell has returnKeyType="next"', () => {
      render(<OtpInput value="" onChange={jest.fn()} />);
      expect(screen.getByLabelText('OTP digit 1')).toHaveProp('returnKeyType', 'next');
    });

    it('intermediate cells (2-5) have returnKeyType="next"', () => {
      render(<OtpInput value="" onChange={jest.fn()} />);
      for (let i = 2; i <= 5; i++) {
        expect(screen.getByLabelText(`OTP digit ${i}`)).toHaveProp('returnKeyType', 'next');
      }
    });

    it('last cell of a custom-length input has returnKeyType="done"', () => {
      render(<OtpInput length={4} value="" onChange={jest.fn()} />);
      expect(screen.getByLabelText('OTP digit 4')).toHaveProp('returnKeyType', 'done');
      expect(screen.getByLabelText('OTP digit 3')).toHaveProp('returnKeyType', 'next');
    });
  });

  // -------------------------------------------------------------------------
  // Core interactions — regression guard
  // -------------------------------------------------------------------------

  describe('interactions', () => {
    it('calls onChange with the typed digit', () => {
      const onChange = jest.fn();
      render(<OtpInput value="" onChange={onChange} />);
      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), '3');
      expect(onChange).toHaveBeenCalledWith('3');
    });

    it('calls onComplete exactly once when full length reached', () => {
      const onComplete = jest.fn();
      render(<ControlledOtpInput length={4} onComplete={onComplete} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), '1');
      fireEvent.changeText(screen.getByLabelText('OTP digit 2'), '2');
      fireEvent.changeText(screen.getByLabelText('OTP digit 3'), '3');
      fireEvent.changeText(screen.getByLabelText('OTP digit 4'), '4');

      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('1234');
    });

    it('handles paste by filling all cells from the first input', () => {
      const onChange = jest.fn();
      render(<OtpInput value="" onChange={onChange} />);
      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), '123456');
      expect(onChange).toHaveBeenCalledWith('123456');
    });

    it('paste: strips non-digit characters from pasted text', () => {
      const onChange = jest.fn();
      render(<OtpInput length={6} value="" onChange={onChange} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), '12-34-56');

      expect(onChange).toHaveBeenCalledWith('123456');
    });

    it('paste: truncates pasted text to the cell length', () => {
      const onChange = jest.fn();
      render(<OtpInput length={4} value="" onChange={onChange} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), '987654');

      expect(onChange).toHaveBeenCalledWith('9876');
    });

    it('paste: pasting on a middle cell still fills from pasted string', () => {
      const onChange = jest.fn();
      render(<OtpInput length={6} value="12" onChange={onChange} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 3'), '345678');

      expect(onChange).toHaveBeenCalledWith('345678');
    });

    it('updates the complete value when the last digit is typed', () => {
      const onChange = jest.fn();
      render(<OtpInput length={4} value="123" onChange={onChange} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 4'), '4');

      expect(onChange).toHaveBeenCalledWith('1234');
    });

    it('strips a non-digit typed into a cell', () => {
      const onChange = jest.fn();
      render(<OtpInput length={6} value="" onChange={onChange} />);

      fireEvent.changeText(screen.getByLabelText('OTP digit 1'), 'a');

      // digit becomes '' — onChange is called with empty string for that position
      expect(onChange).toHaveBeenCalledWith('');
    });

    it('backspace on non-empty cell does not navigate back', () => {
      const onChange = jest.fn();
      // cell[1] has value '2', so pressing backspace should not trigger navigation
      render(<OtpInput length={6} value="12" onChange={onChange} />);

      fireEvent(screen.getByLabelText('OTP digit 2'), 'keyPress', {
        nativeEvent: { key: 'Backspace' },
      });

      // onChange is NOT called because the cell is non-empty (guard: !cells[index])
      expect(onChange).not.toHaveBeenCalled();
    });

    it('backspace on an empty cell clears the previous digit', () => {
      const onChange = jest.fn();
      render(<OtpInput value="12" onChange={onChange} />);

      fireEvent(screen.getByLabelText('OTP digit 3'), 'keyPress', {
        nativeEvent: { key: 'Backspace' },
      });

      expect(onChange).toHaveBeenCalledWith('1');
    });

    it('backspace on empty first cell (index 0) does nothing', () => {
      const onChange = jest.fn();
      render(<OtpInput length={6} value="" onChange={onChange} />);

      fireEvent(screen.getByLabelText('OTP digit 1'), 'keyPress', {
        nativeEvent: { key: 'Backspace' },
      });

      // index === 0, guard `index > 0` prevents onChange
      expect(onChange).not.toHaveBeenCalled();
    });

    it('non-backspace key press does nothing', () => {
      const onChange = jest.fn();
      render(<OtpInput length={6} value="" onChange={onChange} />);

      fireEvent(screen.getByLabelText('OTP digit 2'), 'keyPress', {
        nativeEvent: { key: 'Delete' },
      });

      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
