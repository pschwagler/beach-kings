/**
 * AddNewPlayerScreen — form for creating a new placeholder player.
 *
 * Presented as a native `formSheet` route (see app/(stack)/add-new-player.tsx).
 * Reads its request (target slot, prefill, inferred defaults) from
 * AddNewPlayerContext, creates the placeholder via the API, hands the created
 * player back through the same context, and pops itself.
 *
 * Mirrors mobile-audit/wireframes/score-add-guest.html for layout/copy.
 */

import OfflineBanner from '@/components/ui/OfflineBanner';
import React, { useState, useEffect, useRef } from 'react';
import AppText from '@/components/ui/AppText';
import {
  Keyboard,
  Pressable,
  View,
  ScrollView,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PlayerGender, SkillLevel } from '@beach-kings/shared';
import { GENDER_OPTIONS, SKILL_LEVEL_OPTIONS } from '@beach-kings/shared';
import { api } from '@/lib/api';
import { useAddNewPlayer } from '@/contexts/AddNewPlayerContext';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Splits a raw name string on the first whitespace character.
 * Returns `{ first, last }` where `last` may be an empty string.
 */
function splitPrefillName(raw: string): { first: string; last: string } {
  const trimmed = raw.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx === -1) {
    return { first: trimmed, last: '' };
  }
  return {
    first: trimmed.slice(0, spaceIdx),
    last: trimmed.slice(spaceIdx + 1),
  };
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface SelectChipProps {
  readonly accessibilityLabel: string;
  readonly label: string;
  readonly active: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}

/**
 * Inline chip for level/gender selection. Mirrors the Chip UI component but
 * exposes a `testID` on the Pressable (the shared Chip primitive does not
 * forward testID).
 */
function SelectChip({
  accessibilityLabel,
  label,
  active,
  onPress,
  testID,
}: SelectChipProps): React.ReactNode {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      className={`min-h-touch items-center justify-center px-md rounded-full ${
        active ? 'bg-brand-teal' : 'bg-elevated'
      }`}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel}
    >
      <AppText
        className={`text-sm font-medium ${
          active ? 'text-on-brand-teal' : 'text-default'
        }`}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

interface SubmitButtonProps {
  readonly title: string;
  readonly onPress: () => void;
  readonly disabled: boolean;
  readonly loading: boolean;
  readonly testID: string;
}

/**
 * Primary submit button with testID forwarded. The shared Button primitive
 * does not forward testID, so we render a Pressable directly matching its
 * primary variant style.
 */
function SubmitButton({
  title,
  onPress,
  disabled,
  loading,
  testID,
}: SubmitButtonProps): React.ReactNode {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      className={`min-h-touch rounded-lg items-center justify-center px-lg bg-brand-teal ${
        disabled ? 'opacity-50' : ''
      }`}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
    >
      <AppText className="font-semibold text-body text-on-brand-teal">{title}</AppText>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function AddNewPlayerScreen({ offlineBannerVisible = true }: { readonly offlineBannerVisible?: boolean }): React.ReactNode {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { request, setResult } = useAddNewPlayer();

  const prefillName = request?.prefillName ?? '';
  const leagueId = request?.leagueId ?? null;

  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [gender, setGender] = useState<PlayerGender | null>(null);
  const [level, setLevel] = useState<SkillLevel | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lastNameRef = useRef<TextInput>(null);

  // Don't touch state setters after the sheet has been dismissed/unmounted
  // (e.g. the user swipes it away while the create request is in flight).
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Seed the form from the request when it arrives. Keyed on `request` so a
  // re-presented sheet reflects the latest target/prefill/inferred values.
  useEffect(() => {
    if (request == null) return;
    const { first: f, last: l } = splitPrefillName(request.prefillName);
    setFirst(f);
    setLast(l);
    setGender(request.inferredGender);
    setLevel(request.inferredLevel);
    setIsCreating(false);
    setErrorMsg(null);
  }, [request]);

  const trimmedFirst = first.trim();
  const trimmedLast = last.trim();

  const displayName =
    [trimmedFirst, trimmedLast].filter(Boolean).join(' ') || null;

  const submitLabel = displayName ? `Add ${displayName} to Game` : 'Add Player';
  const isSubmitDisabled = trimmedFirst.length === 0 || isCreating;

  const handleLevelPress = (value: SkillLevel): void => {
    setLevel((prev) => (prev === value ? null : value));
  };

  const handleGenderPress = (value: PlayerGender): void => {
    setGender((prev) => (prev === value ? null : value));
  };

  const handleCancel = (): void => {
    router.back();
  };

  const handleSubmit = async (): Promise<void> => {
    if (request == null) return;
    const name = `${trimmedFirst} ${trimmedLast}`.trim();
    if (!name) {
      setErrorMsg('First name is required');
      return;
    }

    setErrorMsg(null);
    setIsCreating(true);
    try {
      const payload = {
        name,
        ...(leagueId != null ? { league_id: leagueId } : {}),
        ...(gender != null ? { gender } : {}),
        ...(level != null ? { level } : {}),
      };
      const resp = await api.createPlaceholder(payload);
      // The sheet may have been swiped away while this was in flight —
      // don't assign a player the user backed out of.
      if (!mountedRef.current) return;
      setResult({
        ...(request.source != null ? { source: request.source } : {}),
        team: request.team,
        slot: request.slot,
        name,
        player_id: resp.player_id,
        invite_url: resp.invite_url,
      });
      Keyboard.dismiss();
      router.back();
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error ? err.message : 'Something went wrong';
      setErrorMsg(message);
    } finally {
      if (mountedRef.current) {
        setIsCreating(false);
      }
    }
  };

  return (
    <View className="flex-1 bg-page">
      <OfflineBanner visible={offlineBannerVisible} />
      {/* Title row — the formSheet grabber + swipe replaces the X close.
          At full detent (1.0) the sheet covers the status bar, so pad top
          by the safe-area inset to keep the title below the system clock. */}
      <View
        className="px-lg pb-md border-b border-divider"
        style={{ paddingTop: insets.top + 12 }}
      >
        <AppText className="text-lg font-bold text-default">Add New Player</AppText>
      </View>

      <ScrollView
        testID="add-new-player-sheet"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 36 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Subtitle */}
        <AppText className="text-muted text-sm mt-sm mb-lg">
          Add them now, then invite them to the app to claim their games.
        </AppText>

        {/* Search context — omit when prefillName is empty */}
        {prefillName.trim().length > 0 && (
          <View className="flex-row items-center gap-xs mb-md py-sm px-md rounded-lg bg-inset">
            <AppText className="text-muted text-sm flex-1">
              {`No Beach League match for "${prefillName}"`}
            </AppText>
          </View>
        )}

        {/* First Name */}
        <View className="mb-md">
          <AppText className="text-subhead font-bold text-default uppercase tracking-wide mb-xs">
            First Name{' '}
            <AppText className="text-caption text-danger normal-case font-semibold tracking-normal">
              *
            </AppText>
          </AppText>
          <Input
            testID="add-new-player-first"
            value={first}
            onChangeText={setFirst}
            placeholder="First name"
            accessibilityLabel="First name, required"
            autoCapitalize="words"
            autoComplete="name-given"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => lastNameRef.current?.focus()}
          />
        </View>

        {/* Last Name */}
        <View className="mb-md">
          <AppText className="text-subhead font-bold text-default uppercase tracking-wide mb-xs">
            Last Name{' '}
            <AppText className="text-caption text-muted normal-case font-normal tracking-normal">
              (optional)
            </AppText>
          </AppText>
          <Input
            testID="add-new-player-last"
            ref={lastNameRef}
            value={last}
            onChangeText={setLast}
            placeholder="Last name"
            accessibilityLabel="Last name, optional"
            autoCapitalize="words"
            autoComplete="name-family"
            returnKeyType="done"
            onSubmitEditing={() => {
              void handleSubmit();
            }}
          />
        </View>

        {/* Level chips */}
        <View className="mb-md">
          <AppText className="text-subhead font-bold text-default uppercase tracking-wide mb-xs">
            Level{' '}
            <AppText className="text-caption text-muted normal-case font-normal tracking-normal">
              (optional)
            </AppText>
          </AppText>
          <View className="flex-row flex-wrap gap-xs">
            {SKILL_LEVEL_OPTIONS.map((opt) => (
              <SelectChip
                key={opt.value}
                testID={`add-new-player-level-${opt.value}`}
                label={opt.label}
                accessibilityLabel={`Level, ${opt.label}, optional`}
                active={level === opt.value}
                onPress={() => handleLevelPress(opt.value as SkillLevel)}
              />
            ))}
          </View>
        </View>

        {/* Gender chips */}
        <View className="mb-lg">
          <AppText className="text-subhead font-bold text-default uppercase tracking-wide mb-xs">
            Gender{' '}
            <AppText className="text-caption text-muted normal-case font-normal tracking-normal">
              (optional)
            </AppText>
          </AppText>
          <View className="flex-row flex-wrap gap-xs">
            {GENDER_OPTIONS.map((opt) => (
              <SelectChip
                key={opt.value}
                testID={`add-new-player-gender-${opt.value}`}
                label={opt.label}
                accessibilityLabel={`Gender, ${opt.label}, optional`}
                active={gender === opt.value}
                onPress={() => handleGenderPress(opt.value as PlayerGender)}
              />
            ))}
          </View>
        </View>

        <View className="rounded-xl mb-lg px-md py-sm bg-warning-tint border border-warning">
          <AppText className="text-sm leading-5 text-warning">
            <AppText className="font-bold text-warning">
              New players
            </AppText>{' '}
            appear in session rosters with a &ldquo;New&rdquo; label. Invite them
            to the app after the session so they can claim their games and
            stats.
          </AppText>
        </View>

        {/* Inline error */}
        {errorMsg !== null && (
          <AppText
            testID="add-new-player-error"
            className="text-danger text-sm mb-md"
          >
            {errorMsg}
          </AppText>
        )}

        {/* Submit */}
        <SubmitButton
          testID="add-new-player-submit"
          title={submitLabel}
          onPress={() => {
            void handleSubmit();
          }}
          disabled={isSubmitDisabled}
          loading={isCreating}
        />

        {/* Cancel */}
        <View className="mt-sm">
          <Button title="Cancel" onPress={handleCancel} variant="ghost" />
        </View>
      </ScrollView>
    </View>
  );
}
