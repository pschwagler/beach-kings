/** Seed ordering preserves team identities and only changes the pre-start draw. */
import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { TeamTournamentTeam } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Avatar from '@/components/ui/Avatar';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import TopNav from '@/components/ui/TopNav';
import { useAuth } from '@/contexts/AuthContext';
import { useSeedTournament } from '@/features/tournaments/mutations';
import { tournamentQueries } from '@/features/tournaments/queries';
import { routes } from '@/lib/navigation';
import { usePaletteColors } from '@/theme/usePaletteColors';

const ROW_HEIGHT = 104;

export function moveSeed(ids: readonly number[], from: number, to: number): number[] {
  const result = [...ids];
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return result;
  const [id] = result.splice(from, 1);
  result.splice(to, 0, id);
  return result;
}

function SeedRow({ team, index, count, onMove, onDragChange }: { team: TeamTournamentTeam; index: number; count: number; onMove: (from: number, to: number) => void; onDragChange: (dragging: boolean) => void }): React.ReactNode {
  const offset = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState(false);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { setDragging(true); onDragChange(true); },
    onPanResponderMove: (_event, gesture) => offset.setValue(Math.max(-index * ROW_HEIGHT, Math.min((count - index - 1) * ROW_HEIGHT, gesture.dy))),
    onPanResponderRelease: (_event, gesture) => {
      onMove(index, Math.max(0, Math.min(count - 1, index + Math.round(gesture.dy / ROW_HEIGHT))));
      offset.setValue(0);
      setDragging(false);
      onDragChange(false);
    },
    onPanResponderTerminate: () => { offset.setValue(0); setDragging(false); onDragChange(false); },
  }), [count, index, offset, onDragChange, onMove]);
  const label = team.players.map((player) => player.name).join(' & ');
  return (
    <Animated.View style={{ height: ROW_HEIGHT, zIndex: dragging ? 1 : 0, transform: [{ translateY: offset }] }}>
      <View className={`mb-2 flex-1 flex-row items-center gap-2 rounded-xl border bg-surface px-3 ${dragging ? 'border-brand-teal' : 'border-divider'}`}>
        <View {...responder.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={`Seed ${index + 1}: ${label}. Drag to reorder.`} accessibilityValue={{ min: 1, max: count, now: index + 1 }} accessibilityActions={[{ name: 'increment', label: 'Move down' }, { name: 'decrement', label: 'Move up' }]} onAccessibilityAction={(event) => onMove(index, index + (event.nativeEvent.actionName === 'increment' ? 1 : -1))} className="min-h-[60px] min-w-[44px] items-center justify-center">
          <AppText className="text-[17px] font-bold text-default">{index + 1}</AppText>
          <AppText className="text-[20px] text-muted">≡</AppText>
        </View>
        <View className="flex-1 gap-2">{team.players.map((player) => <View key={`${team.id}-${player.id ?? player.name}`} className="flex-row items-center gap-2"><Avatar name={player.name} imageUrl={player.avatar} colorSeed={player.id ?? player.name} size="sm" /><AppText className="flex-1 text-[13px] font-semibold text-default" numberOfLines={1}>{player.name}</AppText></View>)}</View>
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Move ${label} up`} disabled={index === 0} onPress={() => onMove(index, index - 1)} className={`min-h-[44px] min-w-[44px] items-center justify-center ${index === 0 ? 'opacity-30' : ''}`}><AppText className="text-brand-teal">↑</AppText></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Move ${label} down`} disabled={index === count - 1} onPress={() => onMove(index, index + 1)} className={`min-h-[44px] min-w-[44px] items-center justify-center ${index === count - 1 ? 'opacity-30' : ''}`}><AppText className="text-brand-teal">↓</AppText></Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

export default function TournamentSeedingScreen(): React.ReactNode {
  const { id } = useLocalSearchParams<{ id: string }>();
  const eventId = Number(id);
  const router = useRouter();
  const { user } = useAuth();
  const palette = usePaletteColors();
  const source = useQuery(tournamentQueries.detail(user?.id ?? 0, eventId));
  const save = useSeedTournament();
  const [order, setOrder] = useState<readonly number[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (source.data && order == null) setOrder([...source.data.teams].sort((a, b) => a.seed - b.seed).map((team) => team.id));
  }, [order, source.data]);
  const move = useCallback((from: number, to: number) => setOrder((current) => current ? moveSeed(current, from, to) : current), []);
  // Return to an existing detail screen from Teams; replace when arriving directly after creation.
  const leave = () => router.dismissTo(routes.tournament(eventId));
  const event = source.data;
  const unavailable = !Number.isInteger(eventId) || eventId <= 0 || (event && (!event.viewer_is_director || event.state !== 'READY'));
  const submit = async () => {
    if (!order) return;
    setError(null);
    try {
      await save.mutateAsync({ id: eventId, input: { team_ids: order } });
      leave();
    } catch (cause) {
      const detail = (cause as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Could not save seeding. Your order is kept here; reconnect and try again.');
    }
  };
  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top', 'bottom']} testID="tournament-seeding-screen">
      <TopNav title="Seed teams" showBack onBack={leave} />
      {unavailable ? <EmptyState title="Seeding is unavailable" description="Only the organizer can seed teams before play starts." /> : shouldShowQueryError(source) ? <EmptyState title="Could not load teams" description="Check your connection and try again." primaryAction={{ label: 'Try again', onPress: () => { void source.refetch(); } }} /> : !event || !order ? <ActivityIndicator color={palette.brandTeal} className="mt-8" /> : <>
        <ScrollView scrollEnabled={!dragging && !save.isPending} contentContainerStyle={{ padding: 16 }}>
          <AppText className="mb-2 text-[18px] font-bold text-default">Strongest seeds first</AppText>
          <AppText className="mb-5 text-[13px] leading-5 text-muted">Drag the number handle or use the arrows. Saving updates the pools and schedule. Skip keeps your saved order; you can return from Teams before play starts.</AppText>
          {order.map((teamId, index) => {
            const team = event.teams.find((candidate) => candidate.id === teamId);
            return team && <SeedRow key={teamId} team={team} index={index} count={order.length} onMove={move} onDragChange={setDragging} />;
          })}
          {error && <AppText accessibilityRole="alert" className="mt-3 text-[13px] text-danger">{error}</AppText>}
        </ScrollView>
        <View className="border-t border-divider bg-surface px-4 pt-3">
          <Button title="Save seeding" onPress={() => { void submit(); }} loading={save.isPending} disabled={save.isPending || dragging} testID="tournament-save-seeding" />
          <Pressable accessibilityRole="button" onPress={leave} disabled={save.isPending} className="min-h-[44px] items-center justify-center"><AppText className="font-semibold text-brand-teal">Skip</AppText></Pressable>
        </View>
      </>}
    </SafeAreaView>
  );
}
