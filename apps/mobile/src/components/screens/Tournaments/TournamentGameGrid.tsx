import React from 'react';
import { View } from 'react-native';
import { fixtureGames, gameStatusLabel, gameWinnerSide, secondGameUpNext } from '@beach-kings/shared';
import type { TeamTournamentFixture } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import { CheckIcon } from '@/components/ui/icons';
import { usePaletteColors } from '@/theme/usePaletteColors';

export default function TournamentGameGrid({ fixture }: { fixture: TeamTournamentFixture }) {
  const palette = usePaletteColors();
  const games = fixtureGames(fixture);
  return <View className="mt-2">
    <View className="flex-row items-end border-b border-divider pb-1">
      <AppText className="flex-[2.6] text-[12px] font-semibold text-muted">Teams</AppText>
      {games.map((game, index) => (
        <View key={index} className="flex-1 items-end">
          <AppText className="text-right text-[13px] font-bold text-default">{games.length > 1 ? `Game ${index + 1}` : 'Score'}</AppText>
          <AppText className="text-right text-[12px] text-muted">{index === 1 && secondGameUpNext(fixture) ? 'Up next' : gameStatusLabel(game)}</AppText>
        </View>
      ))}
    </View>
    {([1, 2] as const).map((side) => (
      <View key={side} className="flex-row items-center pt-2">
        <AppText className="flex-[2.6] pr-2 text-[14px] font-semibold text-default">{(side === 1 ? fixture.team1_label : fixture.team2_label) ?? 'TBD'}</AppText>
        {games.map((game, index) => {
          const winner = gameWinnerSide(fixture, game);
          const won = winner === side;
          const scores = game.status === 'SCHEDULED' ? game.live_score : game;
          const points = side === 1 ? scores?.team1_score : scores?.team2_score;
          let value: string | number = points ?? '—';
          if (game.status === 'FORFEIT') value = winner == null ? '—' : won ? 'W' : 'L';
          return <View key={index} className="flex-1 flex-row items-center justify-end gap-1">
            {won && game.status === 'PLAYED' && <CheckIcon size={14} color={palette.brandTeal} />}
            <AppText family="display" weight={won ? 'bold' : 'medium'} className={won ? 'text-[19px] text-brand-teal' : 'text-[19px] text-default'}>{value}</AppText>
          </View>;
        })}
      </View>
    ))}
  </View>;
}
