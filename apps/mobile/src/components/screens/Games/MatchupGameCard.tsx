import React from 'react';
import { View } from 'react-native';
import type { MyStatsMatchupGame } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import { historySessionDate } from '@/features/matches/historyPresentation';
import { formatGameScore } from '@/lib/formatters';
import { ResultBadge } from './GameRow';

export default function MatchupGameCard({ game, teammate }: {
  readonly game: MyStatsMatchupGame;
  readonly teammate?: string;
}): React.ReactNode {
  return (
    <View className="gap-2 rounded-lg border border-divider bg-surface px-3 py-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <AppText className="text-[13px] text-muted">{historySessionDate(game.session_date)}</AppText>
        <ResultBadge result={game.result} />
      </View>
      <AppText
        accessibilityLabel={`Your score ${game.my_score}, opponent score ${game.opponent_score}`}
        className="text-xl font-bold text-default"
      >
        {formatGameScore(game.my_score, game.opponent_score)}
      </AppText>
      {teammate != null && <AppText className="text-[13px] text-muted">You &amp; {teammate}</AppText>}
      <AppText className="text-[13px] text-muted">
        vs {game.opponents.map((player) => player.name).join(' / ')}
      </AppText>
    </View>
  );
}
