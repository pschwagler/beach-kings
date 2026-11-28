/**
 * ScoreNumpad — custom in-app 3×4 numpad for score entry.
 *
 * Replaces the system keyboard for score input so there is no system UI
 * (cursor glow, selection handles) visible on screen. The bottom corners
 * adjust the selected team's score; tapping a scoreboard selects its team.
 */

import React from 'react';
import AppText from '@/components/ui/AppText';
import { View, Pressable } from 'react-native';

const DIGIT_ROWS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];

type ScoreNumpadProps = {
  readonly compact?: boolean;
  readonly activeTeam: 1 | 2 | null;
  readonly onDigit: (digit: number) => void;
  readonly disabled?: boolean;
} & ({
  readonly onDelete: () => void;
  readonly onNext: () => void;
} | {
  readonly score: number;
  readonly onAdjust: (delta: -1 | 1) => void;
});

export default function ScoreNumpad(props: ScoreNumpadProps): React.ReactNode {
  const { activeTeam, onDigit, compact, disabled = false } = props;
  const editing = 'onNext' in props;
  const inactive = disabled || activeTeam == null;
  const decreaseDisabled = inactive || (!editing && props.score <= 0);
  const increaseDisabled = inactive || (!editing && props.score >= 99);
  const keySize = compact ? 'h-[48px]' : 'h-[58px]';
  const keyStyle = `flex-1 ${keySize} rounded-2xl bg-elevated items-center justify-center`;
  const nextStyle = activeTeam === 2 ? 'bg-brand-gold' : activeTeam === 1 ? 'bg-brand-teal' : 'bg-inset';
  const nextLabel = activeTeam === 2 ? 'DONE' : 'NEXT';

  return (
    <View testID="score-numpad" className={compact ? "px-1 py-1 gap-2" : "px-4 py-3 gap-[10px]"}>
      {DIGIT_ROWS.map((row) => (
        <View key={row[0]} className="flex-row gap-[10px]">
          {row.map((digit) => (
            <Pressable
              key={digit}
              testID={`numpad-${digit}`}
              onPress={() => onDigit(digit)}
              disabled={inactive}
              accessibilityRole="button"
              accessibilityLabel={String(digit)}
              accessibilityState={{ disabled: inactive }}
              className={keyStyle}
              style={({ pressed }) => (pressed ? { opacity: 0.55 } : undefined)}
            >
              <AppText className="text-[24px] font-bold text-default">{digit}</AppText>
            </Pressable>
          ))}
        </View>
      ))}

      {/* Adjust the selected team's score without replacing its digits. */}
      <View className="flex-row gap-[10px]">
        <Pressable
          testID={editing ? "numpad-delete" : "numpad-decrease"}
          onPress={editing ? props.onDelete : () => props.onAdjust(-1)}
          disabled={decreaseDisabled}
          accessibilityRole="button"
          accessibilityLabel={editing ? "Delete" : `Decrease Team ${activeTeam ?? 1} score`}
          accessibilityState={{ disabled: decreaseDisabled }}
          className={keyStyle}
          style={({ pressed }) => ({ opacity: decreaseDisabled ? 0.35 : pressed ? 0.55 : 1 })}
        >
          <AppText className="text-[24px] font-bold text-default">{editing ? '⌫' : '−'}</AppText>
        </Pressable>

        <Pressable
          testID="numpad-0"
          onPress={() => onDigit(0)}
          disabled={inactive}
          accessibilityRole="button"
          accessibilityLabel="0"
          accessibilityState={{ disabled: inactive }}
          className={keyStyle}
          style={({ pressed }) => (pressed ? { opacity: 0.55 } : undefined)}
        >
          <AppText className="text-[24px] font-bold text-default">0</AppText>
        </Pressable>

        <Pressable
          testID={editing ? "numpad-next" : "numpad-increase"}
          onPress={editing ? props.onNext : () => props.onAdjust(1)}
          disabled={increaseDisabled}
          accessibilityRole="button"
          accessibilityLabel={editing ? nextLabel : `Increase Team ${activeTeam ?? 1} score`}
          accessibilityState={{ disabled: increaseDisabled }}
          className={editing ? `flex-1 ${keySize} rounded-2xl items-center justify-center ${nextStyle}` : keyStyle}
          style={({ pressed }) => ({ opacity: increaseDisabled ? 0.35 : pressed ? 0.55 : 1 })}
        >
          <AppText className={editing ? `text-[13px] font-bold ${activeTeam === 2 ? 'text-on-brand-gold' : 'text-on-brand-teal'}` : 'text-[24px] font-bold text-default'}>{editing ? nextLabel : '+'}</AppText>
        </Pressable>
      </View>
    </View>
  );
}
