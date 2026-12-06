import React from 'react';
import { Pressable, View } from 'react-native';
import type { MyStatsSharedRecord } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Avatar from '@/components/ui/Avatar';
import Badge from '@/components/ui/Badge';
import { ChevronRightIcon, UsersIcon } from '@/components/ui/icons';
import { pluralize } from '@/lib/formatters';
import { usePaletteColors } from '@/theme/usePaletteColors';

interface Props {
  readonly isPartner: boolean;
  readonly name: string;
  readonly avatarUrl?: string | null;
  readonly record?: MyStatsSharedRecord;
  readonly friendStatusLabel?: string | null;
  readonly onProfile?: () => void;
  readonly onExplore?: () => void;
}

export default function SharedStatsHeader({
  isPartner, name, avatarUrl, record, friendStatusLabel, onProfile, onExplore,
}: Props): React.ReactNode {
  const palette = usePaletteColors();
  const prefix = isPartner ? 'You and' : 'You vs';

  return (
    <View className="gap-3">
      <View className="gap-1">
        {onProfile == null ? (
          <AppText accessibilityRole="header" family="display" weight="bold" className="text-2xl text-default">
            {prefix} {name}
          </AppText>
        ) : (
          <View className="flex-row flex-wrap items-center gap-x-2">
            <AppText
              accessibilityRole="header"
              accessibilityLabel={`${prefix} ${name}`}
              family="display"
              weight="bold"
              className="text-2xl text-default"
            >
              {prefix}
            </AppText>
            <Pressable
              onPress={onProfile}
              accessibilityRole="button"
              accessibilityLabel={`View ${name}’s profile`}
              className="min-h-touch min-w-touch max-w-full flex-row items-center gap-2 rounded-lg px-1 py-1 active:bg-elevated"
            >
              <Avatar name={name} imageUrl={avatarUrl} size={32} accessible={false} />
              <View className="min-w-0 shrink">
                <AppText family="display" weight="bold" className="text-2xl text-default">{name}</AppText>
                <AppText className="text-[13px] font-semibold text-muted">View profile</AppText>
              </View>
              <ChevronRightIcon size={14} color={palette.textMuted} />
            </Pressable>
          </View>
        )}
        {record != null && (
          <View className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1">
            <AppText className="font-bold text-default">
              {record.wins}W · {record.losses}L{record.ties > 0 ? ` · ${record.ties}T` : ''}
            </AppText>
            <AppText className="text-[13px] text-muted">
              {pluralize(record.games_played, 'game')} · {record.win_rate}% win rate
            </AppText>
          </View>
        )}
        {friendStatusLabel != null && (
          <View className="items-start pt-1"><Badge label={friendStatusLabel} variant="info" /></View>
        )}
      </View>
      {onExplore != null && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Explore Matchups"
          accessibilityHint="View team and individual results"
          className="min-h-touch flex-row items-center gap-3 rounded-lg bg-brand-gold px-3 py-2 active:opacity-80"
          onPress={onExplore}
        >
          <UsersIcon size={20} color={palette.onBrandGold} />
          <View className="min-w-0 flex-1">
            <AppText className="font-bold text-on-brand-gold">Explore Matchups</AppText>
            <AppText className="text-[13px] text-on-brand-gold">Team and individual results</AppText>
          </View>
          <ChevronRightIcon size={16} color={palette.onBrandGold} />
        </Pressable>
      )}
    </View>
  );
}
