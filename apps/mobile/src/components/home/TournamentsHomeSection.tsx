import React from 'react';
import { Pressable, View } from 'react-native';
import type { TeamTournament } from '@beach-kings/shared';

import AppText from '@/components/ui/AppText';
import SectionHeader from './SectionHeader';
import SectionError from './SectionError';
import HomeSectionSkeleton from './HomeSectionSkeleton';

interface Props {
  readonly events: readonly TeamTournament[];
  readonly onViewAll: () => void;
  readonly onCreate: () => void;
  readonly onOpen: (id: number) => void;
  readonly isPending?: boolean;
  readonly isError?: boolean;
  readonly onRetry?: () => void;
}

export default function TournamentsHomeSection({ events, onViewAll, onCreate, onOpen, isPending, isError, onRetry }: Props): React.ReactNode {
  const active = events.filter((event) => event.state !== 'COMPLETE' && event.state !== 'CANCELLED').slice(0, 2);
  return (
    <View className="mb-lg" testID="home-tournaments-section">
      <SectionHeader title="Tournaments" linkLabel="View All" onLinkPress={onViewAll} />
      {isPending ? <HomeSectionSkeleton label="tournaments" /> : isError ? <SectionError message="Could not load your tournaments." onRetry={onRetry} /> : active.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          testID="home-create-tournament"
          onPress={onCreate}
          className="min-h-[68px] justify-center rounded-xl border border-divider bg-surface px-4 active:opacity-70"
        >
          <AppText className="text-[15px] font-semibold text-default">Run a tournament</AppText>
          <AppText className="mt-1 text-[12px] text-muted">Choose Fixed Partners or KOB and organize the day.</AppText>
        </Pressable>
      ) : active.map((event) => (
        <Pressable
          key={event.id}
          accessibilityRole="button"
          onPress={() => onOpen(event.id)}
          className="mb-2 min-h-[68px] justify-center rounded-xl border border-divider bg-surface px-4 active:opacity-70"
        >
          <AppText className="text-[15px] font-semibold text-default" numberOfLines={1}>{event.name}</AppText>
          <AppText className="mt-1 text-[12px] text-muted">
            {event.state === 'READY' ? 'Ready to start' : event.state === 'POOL_REVIEW' ? 'Review pool results' : event.state === 'POOL_PLAY' ? 'Pool play' : 'Playoffs'} · {event.viewer_is_director ? event.viewer_team_id != null ? 'Organize · Your matches' : 'Organize' : 'Your matches'}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}
