import React from 'react';
jest.mock('@/features/feature-flags/queries', () => ({ useFeatureFlag: () => ({ enabled: true, isLoading: false }) }));
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TournamentCreateRoute from '../../../../app/(stack)/tournament/create';
import { serializeTournamentStart } from '@/features/tournaments/presentation';
import ThemeProvider from '@/contexts/ThemeContext';
import { api } from '@/lib/api';
import { tournamentKeys } from '@/features/tournaments/keys';
import { tournamentFixture } from '../../../../test-support/tournamentFixture';

let mockParams: { edit?: string } = {};
let mockNextPlayer = 0;
let mockCourtCatalog: { id: number; name: string; latitude: number; longitude: number }[] = [];
const mockBack = jest.fn();
const mockCanGoBack = jest.fn();
const mockReplace = jest.fn();
const mockDispatch = jest.fn();
const mockDisablePrevention = jest.fn();
const mockPreventRemove = jest.fn();
const mockAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
jest.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (...args: unknown[]) => {
    mockPreventRemove(...args);
    return mockDisablePrevention;
  },
}));

jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
jest.mock('@/lib/api', () => ({ api: { createTeamTournament: jest.fn(), getTeamTournament: jest.fn(), updateTeamTournament: jest.fn(), previewTeamTournament: jest.fn() } }));
jest.mock('@/features/courts/queries', () => ({ courtQueries: { catalog: () => ({ queryKey: ['courts'], queryFn: async () => mockCourtCatalog }) } }));
jest.mock('react-native-maps', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: (props: object) => <View {...props} />, Marker: (props: object) => <View {...props} /> };
});
jest.mock('@/components/ui/CourtPickerModal', () => ({ visible, onSelect, onClose }: { visible: boolean; onSelect: (id: number) => void; onClose: () => void }) => {
  const { Pressable, Text } = require('react-native');
  return visible ? <Pressable testID="pick-court" onPress={() => { onSelect(9); onClose(); }}><Text>Choose court</Text></Pressable> : null;
});
jest.mock('@/components/screens/Tournaments/TournamentLocationPicker', () => ({ onSave, defaultCenter }: { onSave: (pin: { latitude: number; longitude: number } | null, address: string) => void; defaultCenter?: { latitude: number; longitude: number } }) => {
  const { Pressable, Text } = require('react-native');
  return <><Text>{`Map opens at ${defaultCenter?.latitude ?? "default"}`}</Text><Pressable testID="remove-meeting-spot" onPress={() => onSave(null, '')}><Text>Remove meeting spot</Text></Pressable><Pressable testID="confirm-meeting-spot" onPress={() => onSave({ latitude: 40.6, longitude: -73.8 }, '')}><Text>Use this spot</Text></Pressable></>;
});
jest.mock('@/components/screens/Tournaments/TournamentPlayerPicker', () => ({ visible, onSelect, onClose, teamNumber, partner }: { visible: boolean; onSelect: (player: { id: number; name: string }) => void; onClose: () => void; teamNumber?: number; partner?: { name: string } }) => {
  const { Pressable, Text } = require('react-native');
  return visible ? <><Text>{`Team ${teamNumber}${partner ? `: Partner for ${partner.name}` : ": First player"}`}</Text><Pressable testID="select-next-player" onPress={() => { mockNextPlayer += 1; onSelect({ id: mockNextPlayer, name: `Player ${mockNextPlayer}` }); }}><Text>Select player</Text></Pressable><Pressable testID="close-player-picker" onPress={onClose}><Text>Cancel player</Text></Pressable></> : null;
});
jest.mock('@react-native-community/datetimepicker', () => {
  const { View } = require('react-native');
  return (props: object) => <View {...props} />;
});
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light', setColorScheme: jest.fn() }), vars: (values: object) => values }));
jest.mock('expo-router', () => ({ useNavigation: () => ({ dispatch: mockDispatch }), useRouter: () => ({ canGoBack: mockCanGoBack, back: mockBack, replace: mockReplace }), useSegments: () => ['(stack)', 'tournament', 'create'], useLocalSearchParams: () => mockParams }));

function openSettings() {
  if (!screen.queryByLabelText('Edit pool scoring')) fireEvent.press(screen.getByLabelText('Tournament settings'));
}

function renderCreate(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(<QueryClientProvider client={client}><ThemeProvider><TournamentCreateRoute /></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockNextPlayer = 0;
  mockCourtCatalog = [];
  mockCanGoBack.mockReturnValue(true);
  jest.mocked(api.previewTeamTournament).mockResolvedValue({ pool_match_count: 6, pool_wave_count: 6, playoff_wave_count: 1, total_match_count: 7, expected_ends_at: '2026-10-25T16:30:00Z', pool_duration_minutes: 180, playoff_duration_minutes: 30, start_blockers: [] });
});

it('starts with team entry rather than seeding and prevents empty creation', async () => {
  renderCreate();
  expect(screen.getByText('Courts')).toBeTruthy();
  expect(screen.queryByText('Court 1')).toBeNull();
  expect(screen.queryByLabelText('Pool scoring: Best of three')).toBeNull();
  expect(screen.queryByTestId('tournament-team-refereeing')).toBeNull();
  expect(screen.queryByText('Seed 1')).toBeNull();
  expect(screen.queryByText('Time per match')).toBeNull();
  expect(screen.getByText(/Add at least four teams/)).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  expect(await screen.findByText('Enter a tournament name.')).toBeTruthy();
  expect(api.createTeamTournament).not.toHaveBeenCalled();
  expect(api.previewTeamTournament).not.toHaveBeenCalled();
});

it('adds complete teams, creates without a map pin, and opens optional seeding', async () => {
  const event = tournamentFixture();
  jest.mocked(api.createTeamTournament).mockResolvedValue(event);
  renderCreate();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Saturday beach day');
  for (let team = 0; team < 4; team += 1) {
    fireEvent.press(screen.getByTestId('tournament-add-team'));
    fireEvent.press(screen.getByTestId('select-next-player'));
    fireEvent.press(screen.getByTestId('select-next-player'));
  }
  expect(await screen.findByText('6 matches per pool')).toBeTruthy();
  expect(screen.getByText('Pool play')).toBeTruthy();
  expect(screen.getByText('Playoffs')).toBeTruthy();
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(stack)/tournament/1/seeding'));
  expect(api.createTeamTournament).toHaveBeenCalledWith(expect.objectContaining({ location_name: '', latitude: null, longitude: null, team_refereeing_enabled: true, court_names: ['Court 1', 'Court 2'], teams: [0, 1, 2, 3].map((index) => ({ player1: { id: index * 2 + 1 }, player2: { id: index * 2 + 2 } })) }));
  expect(jest.mocked(api.createTeamTournament).mock.calls[0][0]).not.toHaveProperty('slot_minutes');
});

it('keeps the map pin when the location name changes and returns to existing detail after editing', async () => {
  mockParams = { edit: '1' };
  const event = tournamentFixture({ latitude: 40.5, longitude: -73.9 });
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue({ ...event, location_name: 'Beach entrance' });
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  fireEvent.changeText(screen.getByTestId('tournament-location'), 'Beach entrance');
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  expect(api.updateTeamTournament).toHaveBeenCalledWith(1, expect.objectContaining({ location_name: 'Beach entrance', latitude: 40.5, longitude: -73.9 }));
  expect(api.createTeamTournament).not.toHaveBeenCalled();
});

it('previews and saves the confirmed edit date with the existing local start time', async () => {
  mockParams = { edit: '1' };
  const startsAt = new Date(2040, 11, 30, 9, 30);
  const event = tournamentFixture({ starts_at: startsAt.toISOString() });
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue(event);
  renderCreate();
  await screen.findByDisplayValue(event.name);
  await waitFor(() => expect(api.previewTeamTournament).toHaveBeenCalled());
  jest.mocked(api.previewTeamTournament).mockClear();

  const nextDay = new Date(2041, 0, 1, 0, 0);
  fireEvent.press(screen.getByTestId('tournament-date'));
  fireEvent(screen.getByTestId('tournament-calendar'), 'valueChange', {}, nextDay);
  fireEvent.press(screen.getByLabelText('Cancel date changes'));
  expect(api.previewTeamTournament).not.toHaveBeenCalled();

  fireEvent.press(screen.getByTestId('tournament-date'));
  expect(screen.getByTestId('tournament-calendar').props.value).toEqual(startsAt);
  fireEvent(screen.getByTestId('tournament-calendar'), 'valueChange', {}, nextDay);
  fireEvent.press(screen.getByLabelText('Done choosing date'));
  const starts_at = serializeTournamentStart(new Date(2041, 0, 1, 9, 30));
  await waitFor(() => expect(api.previewTeamTournament).toHaveBeenCalledWith(
    expect.objectContaining({ starts_at }),
  ));
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(api.updateTeamTournament).toHaveBeenCalledWith(
    1, expect.objectContaining({ starts_at }),
  ));
});

it('stores stage-specific game formats and sends referee settings to the authoritative preview', async () => {
  mockParams = { edit: '1' };
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue(event);
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit pool scoring'));
  expect(screen.queryByLabelText('Pool scoring: Best of three')).toBeNull();
  fireEvent.press(screen.getByLabelText('Pool scoring: Two games to 21'));
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit playoff scoring'));
  fireEvent.press(screen.getByLabelText('Playoff scoring: 28 points'));
  expect(screen.queryByLabelText('Playoff scoring: Two games to 28')).toBeNull();
  openSettings();
  fireEvent(screen.getByTestId('tournament-team-refereeing'), 'valueChange', true);
  await waitFor(() => expect(api.previewTeamTournament).toHaveBeenCalledWith(expect.objectContaining({ team_refereeing_enabled: true, stage_formats: expect.objectContaining({ pool_by_size: expect.objectContaining({ '4': expect.objectContaining({ kind: 'two_sets', targets: [21, 21] }) }), playoff: expect.objectContaining({ kind: 'single_set', targets: [28] }) }) })));
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(api.updateTeamTournament).toHaveBeenCalledWith(1, expect.objectContaining({ stage_formats: expect.objectContaining({ pool_by_size: expect.objectContaining({ '4': expect.objectContaining({ kind: 'two_sets' }) }), playoff: expect.objectContaining({ targets: [28] }) }) })));
});


it('keeps separate rules for each pool size and leaves caps off when changing targets', () => {
  renderCreate();
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit pool scoring'));
  fireEvent.press(screen.getByLabelText('Pool scoring: Two games to 21'));
  fireEvent.press(screen.getByLabelText('Rules for 5-team pools'));
  expect(screen.getByLabelText('Pool scoring: One game to 28')).toHaveAccessibilityState({ checked: true });
  expect(screen.getByLabelText('Pool scoring: 28 points')).toHaveAccessibilityState({ checked: true });
  fireEvent.press(screen.getByLabelText('Rules for 4-team pools'));
  expect(screen.getByLabelText('Pool scoring: Two games to 21')).toHaveAccessibilityState({ checked: true });
  fireEvent.press(screen.getByLabelText('Pool scoring: 28 points'));
  expect(screen.getByLabelText('Pool scoring: Score cap').props.value).toBe(false);
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit pool scoring'));
  expect(screen.getByText(/4-team pool defaults · Two games to 28 · win by 2 · no cap/)).toBeTruthy();
  expect(screen.getByText(/5-team pool defaults · One game to 28 · win by 2 · no cap/)).toBeTruthy();
});

it('removes the chosen court row and adds a distinct default name', () => {
  renderCreate();
  fireEvent.changeText(screen.getByTestId('tournament-court-0'), 'Ocean side');
  fireEvent.press(screen.getByLabelText('Remove Ocean side'));
  expect(screen.getByDisplayValue('Court 2')).toBeTruthy();
  fireEvent.press(screen.getByText('+ Add court'));
  expect(screen.getByDisplayValue('Court 3')).toBeTruthy();
  expect(screen.getAllByTestId(/tournament-court-\d/)).toHaveLength(2);
});

it('keeps caps editable without imposing one when the format or point target changes', () => {
  renderCreate();
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit playoff scoring'));
  fireEvent(screen.getByLabelText('Playoff scoring: Score cap'), 'valueChange', true);
  fireEvent.changeText(screen.getByLabelText('Playoff scoring: Cap points'), '3');
  fireEvent.changeText(screen.getByLabelText('Playoff scoring: Cap points'), '30');
  fireEvent.press(screen.getByLabelText('Playoff scoring: 28 points'));
  expect(screen.getByLabelText('Playoff scoring: Cap points').props.value).toBe('30');
  fireEvent(screen.getByLabelText('Playoff scoring: Score cap'), 'valueChange', false);
  fireEvent.press(screen.getByLabelText('Playoff scoring: 21 points'));
  expect(screen.getByLabelText('Playoff scoring: Score cap').props.value).toBe(false);
});


it('moving the event pin clears the previous Court association and address', async () => {
  mockParams = { edit: '1' };
  const event = tournamentFixture({ court_id: 9, latitude: 40.5, longitude: -73.9 });
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue(event);
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  expect(screen.queryByText(/40\.50000/)).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-set-pin'));
  fireEvent.press(screen.getByTestId('confirm-meeting-spot'));
  expect(screen.queryByText(event.address!)).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(api.updateTeamTournament).toHaveBeenCalledWith(1, expect.objectContaining({ court_id: null, latitude: 40.6, longitude: -73.8, address: null })));
});


it('removes a cancelled empty team but retains an incomplete pair with clear partner context', () => {
  renderCreate();
  fireEvent.press(screen.getByTestId('tournament-add-team'));
  expect(screen.getByText('Team 1: First player')).toBeTruthy();
  fireEvent.press(screen.getByTestId('close-player-picker'));
  expect(screen.queryByLabelText('Remove team 1')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-add-team'));
  fireEvent.press(screen.getByTestId('select-next-player'));
  expect(screen.getByText('Team 1: Partner for Player 1')).toBeTruthy();
  fireEvent.press(screen.getByTestId('close-player-picker'));
  expect(screen.getByLabelText('Remove team 1')).toBeTruthy();
  expect(screen.getByText('Player 1')).toBeTruthy();
  expect(screen.getByText('Choose a partner to complete this team')).toBeTruthy();
});

it('protects changed setup on header Back and navigation removal, while leaving untouched setup freely', () => {
  renderCreate();
  fireEvent.press(screen.getByLabelText('Go back'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockAlert).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Keep this roster');
  fireEvent.press(screen.getByLabelText('Go back'));
  expect(mockAlert).toHaveBeenCalledWith('Discard setup?', expect.any(String), expect.any(Array));
  expect(mockBack).toHaveBeenCalledTimes(1);
  const latest = mockPreventRemove.mock.calls[mockPreventRemove.mock.calls.length - 1];
  expect(latest[0]).toBe(true);
  const action = { type: 'GO_BACK' };
  latest[1]({ data: { action } });
  const buttons = mockAlert.mock.calls[mockAlert.mock.calls.length - 1][2]!;
  expect(buttons[0].text).toBe('Keep editing');
  expect(buttons[1].text).toBe('Discard setup');
  act(() => buttons[1].onPress?.());
  expect(mockDispatch).toHaveBeenCalledWith(action);
});

it('does not mark initial edit hydration as changed setup', async () => {
  mockParams = { edit: '1' };
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture());
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  await waitFor(() => expect(mockPreventRemove.mock.calls[mockPreventRemove.mock.calls.length - 1][0]).toBe(false));
  fireEvent.press(screen.getByLabelText('Go back'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockAlert).not.toHaveBeenCalled();
});

it('releases the removal guard before successful Save navigates back', async () => {
  mockParams = { edit: '1' };
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue(event);
  mockBack.mockImplementationOnce(() => {
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function));
    expect(mockDisablePrevention).toHaveBeenCalledTimes(1);
  });
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Updated beach day');
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  expect(mockDispatch).not.toHaveBeenCalled();
  expect(mockAlert).not.toHaveBeenCalled();
});

it('opens tournament detail after saving a directly linked edit', async () => {
  mockParams = { edit: '1' };
  mockCanGoBack.mockReturnValue(false);
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  jest.mocked(api.updateTeamTournament).mockResolvedValue(event);
  renderCreate();
  await screen.findByDisplayValue(event.name);
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(stack)/tournament/1'));
});


it('keeps the last map context after removing a meeting spot', async () => {
  mockParams = { edit: '1' };
  mockCourtCatalog = [{ id: 9, name: 'Beach', latitude: 40.5, longitude: -73.9 }];
  jest.mocked(api.getTeamTournament).mockResolvedValue(tournamentFixture({ court_id: 9, latitude: 40.501, longitude: -73.901 }));
  renderCreate();
  await screen.findByDisplayValue('Saturday beach day');
  fireEvent.press(screen.getByTestId('tournament-set-pin'));
  expect(await screen.findByText('Map opens at 40.5')).toBeTruthy();
  fireEvent.press(screen.getByTestId('remove-meeting-spot'));
  fireEvent.press(screen.getByTestId('tournament-set-pin'));
  expect(screen.getByText('Map opens at 40.501')).toBeTruthy();
});

it('exposes the current scoring and referee defaults as accessible values', () => {
  renderCreate();
  openSettings();
  expect(screen.getByLabelText('Edit pool scoring').props.accessibilityValue.text).toContain('4-team pool defaults: One game to 21');
  expect(screen.getByLabelText('Edit pool scoring').props.accessibilityValue.text).toContain('5-team pool defaults: One game to 28');
  expect(screen.getByLabelText('Edit playoff scoring').props.accessibilityValue.text).toContain('no cap');
  expect(screen.getByLabelText('Teams referee matches').props.value).toBe(true);
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit pool scoring'));
  fireEvent.press(screen.getByLabelText('Pool scoring: Two games to 21'));
  expect(screen.getByLabelText('Edit pool scoring').props.accessibilityValue.text).toContain('Two games to 21');
  openSettings();
  fireEvent(screen.getByTestId('tournament-team-refereeing'), 'valueChange', false);
  expect(screen.getByLabelText('Teams referee matches').props.value).toBe(false);
});

it('header Discard setup leaves through the guarded navigation path', () => {
  renderCreate();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Discard this setup');
  fireEvent.press(screen.getByLabelText('Go back'));
  const buttons = mockAlert.mock.calls[mockAlert.mock.calls.length - 1][2]!;
  act(() => buttons[1].onPress?.());
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function));
  expect(mockDisablePrevention).toHaveBeenCalledTimes(1);
  expect(mockAlert).toHaveBeenCalledTimes(1);
});


it('marks the name required and validates only after blur or submit, clearing errors when corrected', () => {
  renderCreate();
  expect(screen.getByText('Tournament name (required)')).toBeTruthy();
  expect(screen.queryByText('Enter a tournament name.')).toBeNull();
  fireEvent(screen.getByTestId('tournament-name'), 'blur');
  expect(screen.getByText('Enter a tournament name.')).toBeTruthy();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Sunday Open');
  expect(screen.queryByText('Enter a tournament name.')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  expect(screen.getByText('Add 4–10 teams before creating the tournament.')).toBeTruthy();
  expect(screen.queryByText(/name and.*location/)).toBeNull();
});

it('keeps optional settings behind one disclosure and exposes referee control directly inside it', () => {
  renderCreate();
  expect(screen.queryByLabelText('Edit pool scoring')).toBeNull();
  openSettings();
  expect(screen.getByLabelText('Edit pool scoring')).toBeTruthy();
  expect(screen.getByLabelText('Teams referee matches')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Tournament settings'));
  expect(screen.queryByLabelText('Teams referee matches')).toBeNull();
});

it('opening team entry is not a removal of the changed setup route', () => {
  renderCreate();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Keep this setup');
  expect(mockPreventRemove.mock.calls.at(-1)[0]).toBe(true);
  fireEvent.press(screen.getByTestId('tournament-add-team'));
  const [prevented, callback] = mockPreventRemove.mock.calls.at(-1);
  expect(prevented).toBe(false);
  callback({ data: { action: { type: 'GO_BACK' } } });
  expect(mockAlert).not.toHaveBeenCalled();
  expect(screen.getByText('Team 1: First player')).toBeTruthy();
  fireEvent.press(screen.getByTestId('close-player-picker'));
  expect(mockPreventRemove.mock.calls.at(-1)[0]).toBe(true);
});


it('supports ten complete teams and stops offering an eleventh team', async () => {
  jest.mocked(api.createTeamTournament).mockResolvedValue(tournamentFixture());
  renderCreate();
  fireEvent.changeText(screen.getByTestId('tournament-name'), 'Ten-team beach day');
  for (let team = 0; team < 10; team += 1) {
    fireEvent.press(screen.getByTestId('tournament-add-team'));
    fireEvent.press(screen.getByTestId('select-next-player'));
    fireEvent.press(screen.getByTestId('select-next-player'));
  }
  expect(screen.getByText('10 of 10')).toBeTruthy();
  await waitFor(() => expect(api.previewTeamTournament).toHaveBeenCalledWith(expect.objectContaining({ team_count: 10 })));
  expect(await screen.findByText('2 pools of 5 · semifinals and final')).toBeTruthy();
  openSettings();
  fireEvent.press(screen.getByLabelText('Edit pool scoring'));
  expect(screen.getByText('Pools A & B · 5 teams each')).toBeTruthy();
  expect(screen.queryByLabelText('Rules for 4-team pools')).toBeNull();
  expect(screen.queryByTestId('tournament-add-team')).toBeNull();
  fireEvent.press(screen.getByTestId('tournament-create-submit'));
  await waitFor(() => expect(api.createTeamTournament).toHaveBeenCalledWith(
    expect.objectContaining({ teams: expect.arrayContaining([
      { player1: { id: 19 }, player2: { id: 20 } },
    ]) }),
  ));
  expect(jest.mocked(api.createTeamTournament).mock.calls[0][0].teams).toHaveLength(10);
});

it('keeps the edited setup in place through a transient refetch failure and recovery', async () => {
  mockParams = { edit: '1' };
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queryKey = tournamentKeys.detail(1, 1);
  renderCreate(client);
  fireEvent.changeText(await screen.findByTestId('tournament-name'), 'Unsaved tournament name');

  const networkError = Object.assign(new Error('Network Error'), { isAxiosError: true });
  jest.mocked(api.getTeamTournament).mockRejectedValueOnce(networkError);
  await act(async () => {
    await client.refetchQueries({ queryKey });
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(client.getQueryState(queryKey)?.error).toBe(networkError);
  expect(screen.getByDisplayValue('Unsaved tournament name')).toBeVisible();

  await act(async () => { await client.refetchQueries({ queryKey }); });
  expect(client.getQueryState(queryKey)?.status).toBe('success');
  expect(screen.getByDisplayValue('Unsaved tournament name')).toBeVisible();
  expect(api.updateTeamTournament).not.toHaveBeenCalled();
});

it.each([
  { viewer_is_director: false },
  { state: 'COMPLETE' as const },
])('blocks setup editing when the server returns %j', async (restriction) => {
  mockParams = { edit: '1' };
  const event = tournamentFixture();
  jest.mocked(api.getTeamTournament).mockResolvedValue(event);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderCreate(client);
  fireEvent.changeText(await screen.findByTestId('tournament-name'), 'Unsaved tournament name');

  jest.mocked(api.getTeamTournament).mockResolvedValueOnce({ ...event, ...restriction });
  await act(async () => { await client.refetchQueries({ queryKey: tournamentKeys.detail(1, 1) }); });
  expect(await screen.findByText('Setup is unavailable')).toBeVisible();
  expect(screen.queryByTestId('tournament-name')).toBeNull();
});
