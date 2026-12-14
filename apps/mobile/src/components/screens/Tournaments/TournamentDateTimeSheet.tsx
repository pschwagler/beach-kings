/** A quick date/time adjustment keeps the tournament visible underneath. */
import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useState } from "react";
import { Modal, Pressable, View } from "react-native";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import {
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import AppText from "@/components/ui/AppText";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { usePaletteColors } from "@/theme/usePaletteColors";
import { useModalAccessibility } from "@/components/ui/useModalAccessibility";

interface Props {
  readonly mode: "date" | "time";
  readonly value: Date;
  readonly onConfirm: (value: Date) => void;
  readonly onClose: () => void;
}

export default function TournamentDateTimeSheet({
  mode,
  value,
  onConfirm,
  onClose,
}: Props): React.ReactNode {
  const palette = usePaletteColors();
  const reduceMotion = useReducedMotion();
  const [draft, setDraft] = useState(value);
  const title = mode === "date" ? "Date" : "Start time";
  const { modalRef, focusInitialElement } = useModalAccessibility({
    visible: true,
  });
  const change = (event: DateTimePickerEvent, next?: Date) => {
    if (event.type !== "set" || !next) return;
    setDraft((current) => {
      const result = new Date(current);
      if (mode === "date")
        result.setFullYear(next.getFullYear(), next.getMonth(), next.getDate());
      else result.setHours(next.getHours(), next.getMinutes(), 0, 0);
      return result;
    });
  };
  return (
    <Modal
      transparent
      visible
      animationType={reduceMotion ? "none" : "fade"}
      onRequestClose={onClose}
      onShow={focusInitialElement}
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <View className="flex-1 justify-end">
          <Pressable
            testID="tournament-datetime-backdrop"
            onPress={onClose}
            accessible={false}
            importantForAccessibility="no"
            className="absolute inset-0"
            style={{ backgroundColor: palette.bgNav, opacity: 0.5 }}
          />
          <SafeAreaView
            ref={modalRef}
            edges={["bottom"]}
            className="rounded-t-2xl bg-surface"
            accessibilityViewIsModal
            accessibilityLabel={title}
            role="dialog"
            onAccessibilityEscape={onClose}
          >
            <View className="items-center pb-1 pt-3">
              <View className="h-1 w-10 rounded-full bg-divider" />
            </View>
            <OfflineBanner />
            <View className="min-h-[52px] flex-row items-center justify-between border-b border-divider px-4">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Cancel ${title.toLowerCase()} changes`}
                onPress={onClose}
                className="min-h-[44px] min-w-[60px] justify-center"
              >
                <AppText className="text-[15px] text-brand-teal">
                  Cancel
                </AppText>
              </Pressable>
              <AppText
                accessibilityRole="header"
                className="flex-1 text-center text-[17px] font-semibold text-default"
              >
                {title}
              </AppText>
              <Pressable
                testID="tournament-datetime-done"
                accessibilityRole="button"
                accessibilityLabel={`Done choosing ${title.toLowerCase()}`}
                onPress={() => onConfirm(draft)}
                className="min-h-[44px] min-w-[60px] items-end justify-center"
              >
                <AppText className="text-[15px] font-semibold text-brand-teal">
                  Done
                </AppText>
              </Pressable>
            </View>
            <DateTimePicker
              testID="tournament-datetime-wheel"
              value={draft}
              mode={mode}
              display="spinner"
              onChange={change}
              textColor={palette.textDefault}
              minimumDate={mode === "date" ? new Date() : undefined}
              style={{ height: 216 }}
            />
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}
