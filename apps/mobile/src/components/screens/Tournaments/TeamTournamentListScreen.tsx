/** My fixed-team tournaments; the first release has no public registration. */

import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import React from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TeamTournament } from '@beach-kings/shared';

import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import TopNav from '@/components/ui/TopNav';
import { useAuth } from '@/contexts/AuthContext';
import { tournamentQueries } from '@/features/tournaments/queries';
import { routes } from '@/lib/navigation';

const STATE_LABEL: Record<TeamTournament['state'], string> = {
  READY: 'Ready to start',
  POOL_PLAY: 'Pool play',
  POOL_REVIEW: 'Pool results ready',
  PLAYOFFS: 'Playoffs',
  COMPLETE: 'Complete',
  CANCELLED: 'Cancelled',
};

function TournamentRow({ event, onPress }: { event: TeamTournament; onPress: () => void }): React.ReactNode {
  const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(event.starts_at));
  const role = event.viewer_is_director ? event.viewer_team_id != null ? 'Organizer · Player' : 'Organizer' : 'Player';
  return (
    <Pressable
      testID={`tournament-row-${event.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${event.name}, ${day}, ${STATE_LABEL[event.state]}, ${role}`}
      onPress={onPress}
      className="min-h-[82px] border-b border-divider px-4 py-3 active:opacity-70"
    >
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <AppText className="text-[16px] font-bold text-default" numberOfLines={2}>{event.name}</AppText>
          <AppText className="mt-1 text-[13px] text-muted" numberOfLines={1}>
            {day} · {event.location_name || 'Location not set'}
          </AppText>
        </View>
        <AppText className="text-[12px] font-semibold text-brand-teal">{STATE_LABEL[event.state]}</AppText>
      </View>
      <AppText className="mt-2 text-[12px] text-muted">{role} · {event.teams.length} teams</AppText>
    </Pressable>
  );
}

export default function TeamTournamentListScreen(): React.ReactNode {
  const router = useRouter();
  const { user } = useAuth();
  const query = useQuery(tournamentQueries.mine(user?.id ?? 0));
  const create = () => router.push(routes.createTournament());
  const events = query.data ?? [];
  const active = events.filter((event) => event.state !== 'COMPLETE' && event.state !== 'CANCELLED');
  const finished = events.filter((event) => event.state === 'COMPLETE' || event.state === 'CANCELLED');

  return (
    <SafeAreaView className="flex-1 bg-page" edges={['top']} testID="team-tournaments-screen">
      <TopNav title="Your tournaments" showBack />
      {!user ? (
        <EmptyState title="Your tournaments" description="Sign in to see your tournaments or create one." primaryAction={{ label: 'Sign in', onPress: () => router.push(routes.login()) }} />
      ) : query.isPending ? (
        <View className="flex-1 px-4 pt-5 gap-3" testID="tournament-list-loading">
          {[0, 1, 2].map((item) => <View key={item} className="h-[82px] rounded-xl bg-elevated" />)}
        </View>
      ) : shouldShowQueryError(query) ? (
        <EmptyState
          title="Could not load tournaments"
          description="Check your connection and try again."
          primaryAction={{ label: 'Try again', onPress: () => { void query.refetch(); } }}
        />
      ) : events.length === 0 ? (
        <EmptyState
          title="Run a tournament"
          description="Add the teams you already have, then manage every match through the final."
          primaryAction={{ label: 'Create tournament', onPress: create, testID: 'tournaments-create-btn' }}
        />
      ) : (
        <ScrollView
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => { void query.refetch(); }} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          <View className="px-4 pt-5 pb-3">
            <Button title="Create tournament" onPress={create} variant="secondary" testID="tournaments-create-btn" />
          </View>
          {active.length > 0 && (
            <View className="mt-3">
              <AppText className="px-4 pb-2 text-[13px] font-bold text-muted uppercase tracking-wide">Your tournaments</AppText>
              <View className="border-y border-divider bg-surface">
                {active.map((event) => <TournamentRow key={event.id} event={event} onPress={() => router.push(routes.tournament(event.id))} />)}
              </View>
            </View>
          )}
          {finished.length > 0 && (
            <View className="mt-6">
              <AppText className="px-4 pb-2 text-[13px] font-bold text-muted uppercase tracking-wide">Past tournaments</AppText>
              <View className="border-y border-divider bg-surface">
                {finished.map((event) => <TournamentRow key={event.id} event={event} onPress={() => router.push(routes.tournament(event.id))} />)}
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
