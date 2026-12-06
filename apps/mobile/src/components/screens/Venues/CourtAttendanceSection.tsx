import React from 'react';
import { Pressable, View } from 'react-native';
import AppText from '@/components/ui/AppText';
import type { CourtCheckInsResponse } from '@beach-kings/shared';

interface CourtAttendanceSectionProps {
  readonly attendance?: CourtCheckInsResponse;
  readonly attendanceError: boolean;
  readonly onRetryAttendance: () => void;
  readonly activeUntil: string | null;
  readonly canCheckIn: boolean;
  readonly isStatusLoading: boolean;
  readonly statusError: boolean;
  readonly onRetryStatus: () => void;
  readonly isCheckingIn: boolean;
  readonly checkInFailed: boolean;
  readonly onCheckIn: () => void;
}

function CheckInError({ message, onRetry }: { message: string; onRetry: () => void }): React.ReactNode {
  return (
    <View className="flex-row flex-wrap items-center gap-x-3">
      <AppText className="text-sm text-danger" accessibilityLiveRegion="polite">{message}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Retry. ${message}`}
        onPress={onRetry}
        className="min-h-touch justify-center px-2 active:opacity-70"
      >
        <AppText className="text-sm font-semibold text-brand-teal">Retry</AppText>
      </Pressable>
    </View>
  );
}

function CheckInControl({
  activeUntil, canCheckIn, isStatusLoading, statusError, onRetryStatus,
  isCheckingIn, checkInFailed, onCheckIn,
}: Omit<CourtAttendanceSectionProps, 'attendance' | 'attendanceError' | 'onRetryAttendance'>): React.ReactNode {
  const active = activeUntil != null;
  if (!active && !canCheckIn && !isStatusLoading && !statusError) {
    return <AppText className="text-sm text-muted">Set up your player profile to check in.</AppText>;
  }
  const loading = !active && isStatusLoading;
  const retryingStatus = !active && !loading && statusError;
  const busy = loading || isCheckingIn;
  const disabled = active || busy;
  const time = active ? new Date(activeUntil).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null;
  let label = isCheckingIn ? 'Checking in…' : 'Check In';
  if (active) label = `Checked in until ${time}`;
  else if (loading) label = 'Loading your check-in status…';
  else if (retryingStatus) label = 'Retry check-in status';

  const tone = active ? 'bg-info-tint' : retryingStatus || loading ? 'bg-surface' : 'bg-brand-gold';
  const textTone = active || retryingStatus ? 'text-brand-teal' : loading ? 'text-muted' : 'text-on-brand-gold';
  return (
    <View className="gap-2">
      <Pressable
        testID="court-check-in"
        accessibilityRole="button"
        accessibilityLabel={retryingStatus ? 'Retry. Could not load your check-in status.' : label}
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        onPress={retryingStatus ? onRetryStatus : onCheckIn}
        accessibilityLiveRegion="polite"
        className={`min-h-touch justify-center rounded-xl px-4 py-3 ${tone} ${active ? '' : 'items-center active:opacity-80'}`}
      >
        <AppText className={`text-body font-bold ${textTone} ${active ? '' : 'text-center'}`}>
          {label}
        </AppText>
      </Pressable>
      {!active && !loading && !retryingStatus && <AppText className="text-sm text-muted">Check-ins last 4 hours.</AppText>}
      {retryingStatus && <AppText className="text-sm text-danger">Could not load your check-in status.</AppText>}
      {checkInFailed && (
        <AppText className="text-sm text-danger" accessibilityLiveRegion="polite">
          Could not check in. Please try again.
        </AppText>
      )}
    </View>
  );
}

export default function CourtAttendanceSection({
  attendance, attendanceError, onRetryAttendance, ...checkIn
}: CourtAttendanceSectionProps): React.ReactNode {
  return (
    <View testID="court-attendance" className="gap-3 border-b border-strong px-4 py-4">
      <View className="gap-1">
        <AppText accessibilityRole="header" className="text-body font-bold text-default">
          Live attendance
        </AppText>
        {attendance != null && (
          <AppText className="text-sm text-muted" accessibilityLiveRegion="polite">
            {attendance.total === 0 ? 'No active check-ins' :
              `${attendance.total} ${attendance.total === 1 ? 'player' : 'players'} checked in`}
          </AppText>
        )}
        {attendance == null && !attendanceError && (
          <AppText className="text-sm text-muted">Loading attendance…</AppText>
        )}
        {attendanceError && (
          <CheckInError
            message={attendance == null ? 'Could not load attendance.' : 'Could not refresh attendance.'}
            onRetry={onRetryAttendance}
          />
        )}
        {attendance != null && attendance.breakdown.length > 0 && (
          <View testID="court-check-in-breakdown" className="flex-row flex-wrap gap-1.5 pt-1">
            {attendance.breakdown.map(({ level, gender, count }) => (
              <View key={JSON.stringify([level, gender])} className="max-w-full rounded-xl border border-strong bg-surface px-2 py-1">
                <AppText className="text-sm text-muted">
                  {[level, gender].filter(Boolean).join(' · ') || 'Unspecified'} · {count}
                </AppText>
              </View>
            ))}
          </View>
        )}
      </View>
      <CheckInControl {...checkIn} />
    </View>
  );
}
