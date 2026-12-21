/** A quick date/time adjustment keeps the tournament visible underneath. */
import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useState } from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import AppText from "@/components/ui/AppText";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { usePaletteColors } from "@/theme/usePaletteColors";
import { useModalAccessibility } from "@/components/ui/useModalAccessibility";

interface Props {
  readonly mode: "date" | "time";
  readonly value: Date;
  readonly minimumDate?: Date;
  readonly onConfirm: (value: Date) => void;
  readonly onClose: () => void;
}

export default function TournamentDateTimeSheet({
  mode,
  value,
  minimumDate,
  onConfirm,
  onClose,
}: Props): React.ReactNode {
  const palette = usePaletteColors();
  const { isDark } = useTheme();
  const reduceMotion = useReducedMotion();
  const [draft, setDraft] = useState(value);
  const title = mode === "date" ? "Date" : "Start time";
  const { modalRef, focusInitialElement } = useModalAccessibility({
    visible: true,
  });
  const applySelection = (current: Date, next: Date): Date => {
    const result = new Date(current);
    if (mode === "date") {
      result.setFullYear(next.getFullYear(), next.getMonth(), next.getDate());
    } else {
      result.setHours(next.getHours(), next.getMinutes(), 0, 0);
    }
    return result;
  };

  if (Platform.OS === "android") {
    return (
      <DateTimePicker
        testID={mode === "date" ? "tournament-calendar" : "tournament-datetime-wheel"}
        value={value}
        mode={mode}
        display={mode === "date" ? "calendar" : "default"}
        minimumDate={minimumDate}
        onValueChange={(_, next) => onConfirm(applySelection(value, next))}
        onDismiss={onClose}
      />
    );
  }

  if (Platform.OS !== "ios") return null;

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
              testID={mode === "date" ? "tournament-calendar" : "tournament-datetime-wheel"}
              value={draft}
              mode={mode}
              display={mode === "date" ? "inline" : "spinner"}
              onValueChange={(_, next) => setDraft((current) => applySelection(current, next))}
              minimumDate={minimumDate}
              themeVariant={mode === "date" ? (isDark ? "dark" : "light") : undefined}
              accentColor={mode === "date" ? palette.brandTeal : undefined}
              textColor={mode === "time" ? palette.textDefault : undefined}
              style={mode === "time" ? { height: 216 } : undefined}
            />
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}
