/** Event details and team entry; optional seeding is a separate post-create task. */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  ActivityIndicator,
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TeamTournamentCreateInput, TournamentStageFormats } from '@beach-kings/shared';

import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import CourtPickerModal from '@/components/ui/CourtPickerModal';
import TopNav from '@/components/ui/TopNav';
import TournamentSettings from './TournamentSettings';
import { useAuth } from '@/contexts/AuthContext';
import { courtQueries } from '@/features/courts/queries';
import { useCreateTournament, useUpdateTournament } from '@/features/tournaments/mutations';
import { tournamentQueries } from '@/features/tournaments/queries';
import { poolMatchSummary, serializeTournamentStart, tournamentPhaseTimes } from '@/features/tournaments/presentation';
import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import { routes } from '@/lib/navigation';
import { usePaletteColors } from '@/theme/usePaletteColors';
import TournamentPlayerPicker, { type SelectedTournamentPlayer } from './TournamentPlayerPicker';
import TournamentLocationPicker from './TournamentLocationPicker';
import TournamentDateTimeSheet from './TournamentDateTimeSheet';
import TournamentVenueFields from './TournamentVenueFields';
import TournamentCourtNames from './TournamentCourtNames';
import TournamentTeamsFields, { type TeamDraft } from './TournamentTeamsFields';
import { useTournamentSetupGuard } from './useTournamentSetupGuard';
import { DEFAULT_TOURNAMENT_FORMATS } from './TournamentFormatFields';

type PickerMode = 'date' | 'time' | null;

function initialStart(): Date {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  next.setHours(9, 0, 0, 0);
  return next;
}

function errorMessage(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  return 'Could not save the tournament. Check your connection and try again.';
}

function SectionTitle({ title, detail }: { title: string; detail?: string }): React.ReactNode {
  return (
    <View className="mt-5 mb-2">
      <AppText className="text-[17px] font-bold text-default" accessibilityRole="header">{title}</AppText>
      {detail && <AppText className="mt-1 text-[13px] text-muted">{detail}</AppText>}
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, multiline = false, testID, maxLength = 100, onBlur, error, inputRef }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
  testID: string;
  maxLength?: number;
  onBlur?: () => void;
  error?: string | null;
  inputRef?: React.RefObject<TextInput | null>;
}): React.ReactNode {
  const palette = usePaletteColors();
  return (
    <View className="mb-3">
      <AppText className="mb-1.5 text-[13px] font-semibold text-default">{label}</AppText>
      <TextInput
        ref={inputRef}
        onBlur={onBlur}
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.textTertiary}
        multiline={multiline}
        maxLength={maxLength}
        returnKeyType={multiline ? 'default' : 'done'}
        onSubmitEditing={multiline ? undefined : Keyboard.dismiss}
        inputAccessoryViewID={Platform.OS === 'ios' ? 'tournament-setup-keyboard' : undefined}
        className={`rounded-xl border ${error ? 'border-danger' : 'border-divider'} bg-surface px-4 text-[15px] text-default ${multiline ? 'min-h-[72px] py-3' : 'min-h-[48px]'}`}
        textAlignVertical={multiline ? 'top' : 'center'}
      />
      {error && <AppText accessibilityRole="alert" className="mt-1.5 text-[13px] text-danger">{error}</AppText>}
    </View>
  );
}

export default function TeamTournamentCreateScreen(): React.ReactNode {
  const router = useRouter();
  const palette = usePaletteColors();
  const { user } = useAuth();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const editId = Number(edit ?? 0);
  const editing = edit != null;
  const source = useQuery({ ...tournamentQueries.detail(user?.id ?? 0, editId), enabled: editing && editId > 0 });
  const create = useCreateTournament();
  const update = useUpdateTournament();
  const courts = useQuery(courtQueries.catalog(user?.id ?? 0, null));
  const [name, setName] = useState('');
  const nameInput = useRef<TextInput>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const nameError = nameTouched && name.trim().length < 2 ? (name.trim() ? 'Use at least 2 characters.' : 'Enter a tournament name.') : null;
  const [startsAt, setStartsAt] = useState(initialStart);
  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [courtPickerOpen, setCourtPickerOpen] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [selectedCourtId, setSelectedCourtId] = useState<number | null>(null);
  const [locationName, setLocationName] = useState('');
  const [address, setAddress] = useState('');
  const [pin, setPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const lastMapCenter = useRef<{ latitude: number; longitude: number } | null>(null);
  const [arrivalNotes, setArrivalNotes] = useState('');
  const [courtNames, setCourtNames] = useState(['Court 1', 'Court 2']);
  const [teams, setTeams] = useState<TeamDraft[]>([]);
  const [actionBarHeight, setActionBarHeight] = useState(112);
  const [newTeamIndex, setNewTeamIndex] = useState<number | null>(null);
  const [activeSlot, setActiveSlot] = useState<{ team: number; player: 0 | 1 } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [stageFormats, setStageFormats] = useState<TournamentStageFormats>(DEFAULT_TOURNAMENT_FORMATS);
  const [teamReffing, setTeamReffing] = useState(true);
  const [requestId] = useState(() => Crypto.randomUUID());
  const preview = useQuery(tournamentQueries.preview(user?.id ?? 0, {
    team_count: teams.length,
    court_count: courtNames.length,
    starts_at: serializeTournamentStart(startsAt),
    stage_formats: stageFormats,
    team_refereeing_enabled: teamReffing,
  }));
  const phaseTimes = preview.data
    ? tournamentPhaseTimes(startsAt, preview.data.pool_duration_minutes, preview.data.expected_ends_at)
    : null;

  useEffect(() => {
    const event = source.data;
    if (!editing || !event || loadedId === event.id) return;
    setName(event.name);
    setStartsAt(new Date(event.starts_at));
    setLocationName(event.location_name);
    setSelectedCourtId(event.court_id);
    setAddress(event.address ?? '');
    setArrivalNotes(event.arrival_notes ?? '');
    setPin(event.latitude != null && event.longitude != null ? { latitude: event.latitude, longitude: event.longitude } : null);
    lastMapCenter.current = event.latitude != null && event.longitude != null ? { latitude: event.latitude, longitude: event.longitude } : null;
    setCourtNames([...event.court_names]);
    const legacyFormat = { kind: 'single_set' as const, targets: [event.pool_score_target], win_by: 2 as const, cap: event.pool_score_cap };
    setStageFormats(event.stage_formats ?? { pool: legacyFormat, playoff: legacyFormat });
    setTeamReffing(event.team_refereeing_enabled ?? false);
    setTeams(event.teams.map((team) => team.players.map((player) => ({ id: player.id ?? undefined, name: player.name, avatar: player.avatar })) as TeamDraft));
    setLoadedId(event.id);
  }, [editing, source.data, loadedId]);

  const selectedIds = useMemo(() => teams.flat().flatMap((player) => player?.id ? [player.id] : []), [teams]);
  const courtOptions = useMemo(
    () => (courts.data ?? [])
      .filter((court) => typeof court.id === 'number')
      .map((court) => ({ id: court.id as number, name: court.name, detail: court.address })),
    [courts.data],
  );

  const selectedVenue = courts.data?.find((court) => court.id === selectedCourtId);
  const venueCenter = selectedVenue?.latitude != null && selectedVenue.longitude != null
    ? { latitude: selectedVenue.latitude, longitude: selectedVenue.longitude }
    : lastMapCenter.current ?? undefined;

  const handlePickCourt = (courtId: number | null) => {
    setSelectedCourtId(courtId);
    const court = courts.data?.find((candidate) => candidate.id === courtId);
    if (!court) return;
    lastMapCenter.current = court.latitude != null && court.longitude != null ? { latitude: court.latitude, longitude: court.longitude } : null;
    setLocationName(court.name);
    setAddress(court.address ?? '');
    setPin(court.latitude != null && court.longitude != null
      ? { latitude: court.latitude, longitude: court.longitude }
      : null);
  };

  const selectPlayer = (player: SelectedTournamentPlayer) => {
    if (!activeSlot) return;
    setTeams((current) => current.map((team, index) => {
      if (index !== activeSlot.team) return team;
      const next: TeamDraft = [...team];
      next[activeSlot.player] = player;
      return next;
    }));
    if (teams[activeSlot.team]?.[activeSlot.player === 0 ? 1 : 0] == null) {
      setActiveSlot({ team: activeSlot.team, player: activeSlot.player === 0 ? 1 : 0 });
    } else {
      setActiveSlot(null);
      setNewTeamIndex(null);
    }
    setValidationError(null);
  };

  const closePlayerPicker = () => {
    if (newTeamIndex != null) setTeams((current) => current.filter((team, index) => index !== newTeamIndex || team.some((player) => player != null)));
    setNewTeamIndex(null);
    setActiveSlot(null);
  };
  const setupSnapshot = JSON.stringify({ name, startsAt, selectedCourtId, locationName, address, pin, arrivalNotes, courtNames, teams, stageFormats, teamReffing });
  const setupGuard = useTournamentSetupGuard(setupSnapshot, !editing || loadedId === editId, create.isPending || update.isPending, activeSlot !== null || courtPickerOpen || locationPickerOpen || pickerMode !== null);

  const submit = async () => {
    setNameTouched(true);
    if (name.trim().length < 2) {
      nameInput.current?.focus();
      return;
    }
    if (!Number.isFinite(startsAt.getTime())) {
      setValidationError('Choose a valid start date and time.');
      return;
    }
    if (courtNames.some((area) => !area.trim()) || new Set(courtNames.map((area) => area.trim())).size !== courtNames.length) {
      setValidationError('Give each court a different name.');
      return;
    }
    if (teams.length < 4 || teams.length > 10) {
      setValidationError('Add 4–10 teams before creating the tournament.');
      return;
    }
    if (teams.some(([first, second]) => !first || !second)) {
      setValidationError('Add two players to every team.');
      return;
    }
    if (teams.flat().some((player) => player && !player.id && !player.guest_name)) {
      setValidationError('Replace unavailable players before saving the setup.');
      return;
    }
    const payload: TeamTournamentCreateInput = {
      request_id: editing ? undefined : requestId,
      name: name.trim(),
      starts_at: serializeTournamentStart(startsAt),
      location_name: locationName.trim(),
      court_id: selectedCourtId,
      address: address.trim() || null,
      latitude: pin?.latitude ?? null,
      longitude: pin?.longitude ?? null,
      arrival_notes: arrivalNotes.trim() || null,
      court_names: courtNames.map((area) => area.trim()),
      teams: teams.map(([first, second]) => ({
        player1: first?.id ? { id: first.id } : { guest_name: first!.guest_name! },
        player2: second?.id ? { id: second.id } : { guest_name: second!.guest_name! },
      })),
      stage_formats: stageFormats,
      team_refereeing_enabled: teamReffing,
    };
    setValidationError(null);
    try {
      const event = editing ? await update.mutateAsync({ id: editId, input: payload }) : await create.mutateAsync(payload);
      setupGuard.allowNextNavigation();
      if (editing && router.canGoBack()) router.back();
      else router.replace(routes.seedTournament(event.id));
    } catch (error) {
      setValidationError(errorMessage(error));
    }
  };

  const setupReadFailed = shouldShowQueryError(source);
  const setupUnavailable = editId <= 0
    || (source.data != null && (!source.data.viewer_is_director || source.data.state !== 'READY'));
  if (editing && (setupReadFailed || setupUnavailable)) {
    return (
      <SafeAreaView className="flex-1 bg-page" edges={['top']}>
        <TopNav title="Edit setup" showBack />
        <EmptyState
          title={setupReadFailed ? 'Could not load setup' : 'Setup is unavailable'}
          description="Only the organizer can change setup before the tournament starts."
          primaryAction={setupReadFailed ? { label: 'Try again', onPress: () => { void source.refetch(); } } : undefined}
        />
      </SafeAreaView>
    );
  }
  if (editing && (source.data == null || loadedId !== editId)) {
    return <SafeAreaView className="flex-1 bg-page" edges={['top']}><TopNav title="Edit setup" showBack /><ActivityIndicator color={palette.brandTeal} className="mt-8" /></SafeAreaView>;
  }

  const changeDateTime = (event: DateTimePickerEvent, value?: Date) => {
    if (Platform.OS === 'android') setPickerMode(null);
    if (event.type !== 'set' || !value) return;
    setStartsAt((current) => {
      const next = new Date(current);
      if (pickerMode === 'date') next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate());
      else next.setHours(value.getHours(), value.getMinutes(), 0, 0);
      return next;
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="tournament-create-screen">
      <TopNav title={editing ? 'Edit setup' : 'Create tournament'} showBack onBack={setupGuard.onBack} />
        <KeyboardAwareScrollView className="flex-1" bottomOffset={actionBarHeight + 12} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
          <AppText className="mt-4 text-[13px] leading-5 text-muted">
            {editing ? 'Saving setup rebuilds the pool schedule. Review it before starting play.' : '4–10 teams · up to 3 courts · seeding comes next'}
          </AppText>
          <SectionTitle title="The day" />
          <Field label="Tournament name (required)" value={name} onChangeText={(next) => { setName(next); setValidationError(null); }} inputRef={nameInput} onBlur={() => setNameTouched(true)} error={nameError} placeholder="e.g. Saturday at Rockaway" testID="tournament-name" />
          <View className="mb-3 flex-row gap-2">
            <Pressable testID="tournament-date" accessibilityRole="button" onPress={() => setPickerMode('date')} className="min-h-[52px] flex-1 justify-center rounded-xl border border-divider bg-surface px-4">
              <AppText className="text-[12px] text-muted">Date</AppText>
              <AppText className="text-[15px] font-semibold text-default">{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(startsAt)}</AppText>
            </Pressable>
            <Pressable testID="tournament-time" accessibilityRole="button" onPress={() => setPickerMode('time')} className="min-h-[52px] flex-1 justify-center rounded-xl border border-divider bg-surface px-4">
              <AppText className="text-[12px] text-muted">Starts</AppText>
              <AppText className="text-[15px] font-semibold text-default">{new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(startsAt)}</AppText>
            </Pressable>
          </View>
          <SectionTitle title="Where we’re playing" />
          <TournamentVenueFields name={locationName} address={address} pin={pin} onChangeName={setLocationName} onChooseCourt={() => setCourtPickerOpen(true)} onOpenMap={() => setLocationPickerOpen(true)} />
          <Field label="Arrival notes (optional)" value={arrivalNotes} onChangeText={setArrivalNotes} placeholder="e.g. Meet at the yellow nets by 8:30" multiline testID="tournament-notes" maxLength={1500} />

          <SectionTitle title="Courts" detail="Name your nets, like Ocean side or Boardwalk." />
          <TournamentCourtNames value={courtNames} onChange={setCourtNames} />

          <TournamentTeamsFields teams={teams} onAdd={() => { setNewTeamIndex(teams.length); setTeams((current) => [...current, [null, null]]); setActiveSlot({ team: teams.length, player: 0 }); }} onRemove={(index) => setTeams((current) => current.filter((_, at) => at !== index))} onPick={(team, player) => setActiveSlot({ team, player })} />
          <TournamentSettings formats={stageFormats} onChangeFormats={setStageFormats} teamCount={teams.length} teamReffing={teamReffing} onChangeTeamReffing={setTeamReffing} />
          <SectionTitle title="The plan" />
          {teams.length < 4 ? <AppText className="text-[13px] text-muted">Add at least four teams to preview the schedule and finish time.</AppText> : preview.isLoading ? <ActivityIndicator testID="tournament-preview-loading" color={palette.brandTeal} /> : shouldShowQueryError(preview) ? <Pressable accessibilityRole="button" onPress={() => { void preview.refetch(); }} className="min-h-[44px] justify-center"><AppText className="text-[13px] text-danger">Could not estimate the schedule. Tap to retry.</AppText></Pressable> : preview.data && <>
            <AppText className="text-[15px] font-semibold text-default">{teams.length <= 5 ? `1 pool of ${teams.length} · top two play the final` : `2 pools of ${Math.ceil(teams.length / 2)}${teams.length % 2 ? ` and ${Math.floor(teams.length / 2)}` : ''} · semifinals and final`}</AppText>
            <AppText className="mt-2 text-[13px] text-muted">{poolMatchSummary(teams.length)}</AppText>
            <AppText className="mt-2 text-[13px] text-muted">Times include warmup{teamReffing ? ' and team referee assignments' : ''}.</AppText>
            <View className="mt-3 gap-3">
              <View><AppText className="text-[13px] text-muted">Pool play</AppText><AppText className="text-[14px] font-semibold text-default">{phaseTimes?.poolPlay}</AppText></View>
              <View><AppText className="text-[13px] text-muted">Playoffs</AppText><AppText className="text-[14px] font-semibold text-default">{phaseTimes?.playoffs}</AppText></View>
            </View>
          </>}
          {validationError && <AppText testID="tournament-create-error" accessibilityRole="alert" className="mt-4 text-[13px] text-danger">{validationError}</AppText>}
        </KeyboardAwareScrollView>
      <KeyboardStickyView>
        <SafeAreaView edges={['bottom']} className="border-t border-divider bg-surface" onLayout={(event) => setActionBarHeight(event.nativeEvent.layout.height)}>
          <View className="px-4 py-3"><Button title={editing ? 'Save setup' : 'Create tournament'} variant="secondary" onPress={() => { void submit(); }} loading={create.isPending || update.isPending} testID="tournament-create-submit" /></View>
        </SafeAreaView>
      </KeyboardStickyView>
      {Platform.OS === 'ios' && <InputAccessoryView nativeID="tournament-setup-keyboard"><View className="items-end border-t border-divider bg-surface px-4"><Pressable accessibilityRole="button" accessibilityLabel="Done editing tournament" onPress={Keyboard.dismiss} className="min-h-[44px] justify-center"><AppText className="font-semibold text-brand-teal">Done</AppText></Pressable></View></InputAccessoryView>}

      <TournamentPlayerPicker visible={activeSlot !== null} selectedIds={selectedIds} teamNumber={activeSlot ? activeSlot.team + 1 : undefined} playerNumber={activeSlot ? activeSlot.player + 1 as 1 | 2 : undefined} partner={activeSlot ? teams[activeSlot.team]?.[activeSlot.player === 0 ? 1 : 0] : null} onClose={closePlayerPicker} onSelect={selectPlayer} />
      <CourtPickerModal
        visible={courtPickerOpen}
        courts={courtOptions}
        selectedCourtId={selectedCourtId}
        onSelect={handlePickCourt}
        onClose={() => setCourtPickerOpen(false)}
        title="Choose a saved Court"
        isLoading={courts.isPending}
        emptyLabel="No saved Courts found. Enter a location name and choose a meeting spot on the map."
        testIDPrefix="tournament-court-picker"
      />
      {locationPickerOpen && <TournamentLocationPicker initialPin={pin} initialAddress={address} defaultCenter={venueCenter} onClose={() => setLocationPickerOpen(false)} onSave={(next, nextAddress) => {
        const moved = next?.latitude !== pin?.latitude || next?.longitude !== pin?.longitude;
        if (moved || !next) setSelectedCourtId(null);
        if (next) lastMapCenter.current = next;
        setPin(next);
        setAddress(nextAddress);
        if (!locationName.trim() && nextAddress) setLocationName(nextAddress.split(',')[0].slice(0, 160));
        setLocationPickerOpen(false);
      }} />}
      {pickerMode && Platform.OS === 'android' && <DateTimePicker value={startsAt} mode={pickerMode} onChange={changeDateTime} minimumDate={pickerMode === 'date' ? new Date() : undefined} />}
      {pickerMode && Platform.OS === 'ios' && <TournamentDateTimeSheet mode={pickerMode} value={startsAt} onClose={() => setPickerMode(null)} onConfirm={(value) => { setStartsAt(value); setPickerMode(null); }} />}

    </SafeAreaView>
  );
}
