import React, { useEffect, useRef } from "react";
import { Keyboard, Platform, Pressable, TextInput, View } from "react-native";
import { XIcon } from "@/components/ui/icons";
import AppText from "@/components/ui/AppText";
import { usePaletteColors } from "@/theme/usePaletteColors";

const KEYS = ["first", "second", "third"];
export default function TournamentCourtNames({
  value,
  onChange,
}: {
  readonly value: readonly string[];
  readonly onChange: (names: string[]) => void;
}): React.ReactNode {
  const palette = usePaletteColors();
  const fields = useRef<(TextInput | null)[]>([]);
  const previousCount = useRef(value.length);
  useEffect(() => {
    if (value.length > previousCount.current)
      fields.current[value.length - 1]?.focus();
    previousCount.current = value.length;
  }, [value.length]);
  return (
    <>
      <View className="overflow-hidden rounded-xl border border-divider bg-surface">
        {value.map((name, index) => (
          <View
            key={KEYS[index]}
            className={`flex-row items-center pl-4 pr-2 ${index ? "border-t border-divider" : ""}`}
          >
            <TextInput
              ref={(input) => {
                fields.current[index] = input;
              }}
              testID={`tournament-court-${index}`}
              selectTextOnFocus
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
              accessibilityLabel={`Court name ${index + 1}`}
              value={name}
              onChangeText={(next) =>
                onChange(
                  value.map((current, at) => (at === index ? next : current)),
                )
              }
              placeholder="e.g. Ocean side"
              placeholderTextColor={palette.textTertiary}
              maxLength={50}
              inputAccessoryViewID={
                Platform.OS === "ios" ? "tournament-setup-keyboard" : undefined
              }
              className="min-h-[54px] min-w-0 flex-1 text-[15px] text-default"
            />
            {value.length > 1 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${name || "unnamed court"}`}
                onPress={() => onChange(value.filter((_, at) => at !== index))}
                className="h-11 w-11 shrink-0 items-center justify-center active:opacity-70"
              >
                <XIcon size={18} color={palette.textMuted} />
              </Pressable>
            )}
          </View>
        ))}
      </View>
      {value.length < 3 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const existingNumbers = value.flatMap((name) =>
              /^Court (\d+)$/.test(name) ? [Number(name.slice(6))] : [],
            );
            let number = Math.max(value.length, ...existingNumbers) + 1;
            while (value.includes(`Court ${number}`)) number += 1;
            onChange([...value, `Court ${number}`]);
          }}
          className="min-h-[48px] justify-center"
        >
          <AppText className="text-[14px] font-semibold text-brand-teal">
            + Add court
          </AppText>
        </Pressable>
      )}
    </>
  );
}
