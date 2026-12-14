/** Form for editing an existing session. */

import React from 'react';
import AppText from '@/components/ui/AppText';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import TopNav from '@/components/ui/TopNav';
import EmptyState from '@/components/ui/EmptyState';
import { usePaletteColors } from '@/theme/usePaletteColors';
import AppSwitch from '@/components/ui/AppSwitch';
import SessionCourtPicker from './SessionCourtPicker';
import SessionSeasonSelector from './SessionSeasonSelector';
import SessionDateField from './SessionDateField';
import { useSessionEditScreen } from './useSessionEditScreen';
import useKeyboard from '@/hooks/useKeyboard';

interface FormRowProps {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder: string;
  readonly testID: string;
}

function FormRow({
  label,
  value,
  onChangeText,
  placeholder,
  testID,
}: FormRowProps): React.ReactNode {
  const palette = usePaletteColors();
  return (
    <View className="min-h-[64px] flex-row items-center px-4">
      <AppText className="text-[14px] font-semibold text-muted w-[100px]">{label}</AppText>
      <TextInput
        className="flex-1 text-[14px] text-default"
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.textTertiary}
        testID={testID}
        accessibilityLabel={label}
      />
    </View>
  );
}

interface Props {
  readonly sessionId: number;
}

export default function SessionEditScreen({ sessionId }: Props): React.ReactNode {
  const palette = usePaletteColors();
  const insets = useSafeAreaInsets();
  const { isVisible: keyboardVisible } = useKeyboard();
  const {
    session,
    isLoading,
    onRetry,
    date,
    startTime,
    courtId,
    leagueSeasons,
    selectedSeasonId,
    showsSeasonAssignment,
    isRanked,
    isRankedLocked,
    isSubmitting,
    submitError,
    setDate,
    setStartTime,
    setCourtId,
    setSelectedSeasonId,
    setIsRanked,
    onSave,
    onCancel,
  } = useSessionEditScreen(sessionId);
  const isLeagueSession =
    session?.league_id != null || session?.session_type === 'league';
  const leagueLabel = session?.league_name ?? 'League session';
  const closeAction = (
    <TouchableOpacity
      onPress={onCancel}
      testID="session-edit-close-btn"
      accessibilityRole="button"
      accessibilityLabel="Close edit session"
      className="min-h-touch min-w-touch items-center justify-center"
    >
      <AppText className="text-[18px] font-semibold text-inverse">✕</AppText>
    </TouchableOpacity>
  );

  if (session == null || isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="session-edit-screen">
        <TopNav title="Edit Session" leftAction={closeAction} />
        {isLoading ? <ActivityIndicator color={palette.brandTeal} /> : (
          <EmptyState
            title="Could not load session"
            description="Check your connection and try again."
            primaryAction={{ label: 'Try again', onPress: onRetry }}
          />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="session-edit-screen">
      <TopNav title="Edit Session" leftAction={closeAction} />

      <KeyboardAvoidingView
        behavior="padding"
        automaticOffset
        enabled={Platform.OS === 'ios'}
        style={{ flex: 1 }}
        testID="session-edit-keyboard-avoider"
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets={false}
        >
          <AppText className="text-[15px] font-bold text-default mt-[20px] mb-[4px]">Date &amp; Time</AppText>
          <View className="mt-2 overflow-hidden rounded-[14px] border border-divider bg-surface">
            <SessionDateField
              value={date}
              onChange={setDate}
              testID="edit-session-date-input"
            />
            <View className="mx-4 h-px bg-divider" />
            <FormRow label="Start time" value={startTime} onChangeText={setStartTime} placeholder="e.g. 3:00 PM" testID="edit-session-time-input" />
          </View>

          <AppText className="text-[15px] font-bold text-default mt-[24px] mb-[4px]">Location</AppText>
          <SessionCourtPicker
            selectedCourtId={courtId}
            selectedCourtName={session?.court_name}
            onChange={setCourtId}
            testIDPrefix="edit-session"
          />

          {isLeagueSession && (
            <>
              <AppText className="text-[15px] font-bold text-default mt-[24px] mb-[4px]">League</AppText>
              <View className="py-[14px] border-b border-divider">
                <AppText testID="edit-session-league-label" className="text-[14px] text-default">
                  {leagueLabel}
                </AppText>
              </View>
            </>
          )}

          {showsSeasonAssignment && (
            <>
              <AppText className="text-[15px] font-bold text-default mt-[24px] mb-[4px]">Season</AppText>
              <SessionSeasonSelector
                seasons={leagueSeasons}
                selectedSeasonId={selectedSeasonId}
                onChange={setSelectedSeasonId}
                testIDPrefix="edit-session"
              />
            </>
          )}

          <AppText className="text-[15px] font-bold text-default mt-[24px] mb-[4px]">Rankings</AppText>
          <View className="flex-row items-center justify-between py-[14px] border-b border-divider">
            <View className="flex-1 pr-[12px]">
              <AppText className="text-[14px] font-semibold text-muted">
                {isRanked ? 'Ranked' : 'Casual'}
              </AppText>
              <AppText className="text-[12px] text-muted mt-[2px]">
                {isRanked
                  ? 'Games affect player rankings'
                  : 'Games do not affect player rankings'}
              </AppText>
            </View>
            <AppSwitch
              testID="edit-session-ranked-toggle"
              value={isRanked}
              onValueChange={setIsRanked}
              disabled={isRankedLocked}
              accessibilityLabel="Ranked games"
            />
          </View>

          {submitError != null && (
            <AppText testID="session-edit-error" className="text-[13px] text-danger mt-[12px] text-center">
              {submitError}
            </AppText>
          )}
        </ScrollView>

        <View
          testID="session-edit-actions"
          style={{ flexShrink: 0, paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 16) }}
          className="bg-surface border-t border-divider px-[16px] pt-[8px] gap-[8px]"
        >
          {keyboardVisible && (
            <TouchableOpacity
              onPress={Keyboard.dismiss}
              accessibilityRole="button"
              accessibilityLabel="Dismiss keyboard"
              className="min-h-touch self-end justify-center px-[8px]"
            >
              <AppText className="text-[14px] font-semibold text-brand-teal">Dismiss keyboard</AppText>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            testID="session-edit-save-btn"
            onPress={() => { void onSave(); }}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel="Save session changes"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            className="bg-brand-teal rounded-[8px] items-center justify-center py-[16px]"
          >
            {isSubmitting ? (
              <ActivityIndicator color={palette.onBrandTeal} testID="session-edit-loading" />
            ) : (
              <AppText className="text-on-brand-teal text-[16px] font-bold">Save Changes</AppText>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            testID="session-edit-cancel-btn"
            onPress={onCancel}
            accessibilityRole="button"
            accessibilityLabel="Cancel editing session"
            className="border border-divider bg-elevated rounded-[8px] items-center justify-center py-[14px]"
          >
            <AppText className="text-[15px] font-semibold text-muted">Cancel</AppText>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
