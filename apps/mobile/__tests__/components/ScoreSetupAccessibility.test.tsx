import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

jest.mock('@/theme/usePaletteColors', () => ({
  usePaletteColors: () => ({
    textMuted: '#596568',
    textTertiary: '#697577',
    textInverse: '#fffdf8',
  }),
}));

jest.mock('@/components/ui/Avatar', () => {
  const React = require('react');
  const { View } = require('react-native');
  return ({ name }: { readonly name: string }) => <View accessibilityLabel={name} />;
});

import ScoreBoard from '@/components/screens/Games/ScoreBoard';
import RosterPicker from '@/components/screens/Games/RosterPicker';
import type { PlayerSlot, RosterPlayer } from '@/components/screens/Games/useScoreGameScreen';

const EMPTY_SLOT: PlayerSlot = {
  player_id: null,
  display_name: '',
  initials: '',
  avatar_url: null,
  is_guest: false,
};

const EMPTY_TEAM = [EMPTY_SLOT, EMPTY_SLOT] as const;

describe('score setup accessibility', () => {
  it('names the active slot and gives every empty slot a unique label', () => {
    render(
      <ScoreBoard
        team1Slots={EMPTY_TEAM}
        team2Slots={EMPTY_TEAM}
        score1={0}
        score2={0}
        isBuilding
        activeSlot={{ team: 1, slot: 0 }}
      />,
    );

    expect(screen.getByTestId('active-slot-label')).toHaveTextContent(
      'Pick the first player for Team 1',
    );
    expect(screen.getByLabelText('Pick the first player for Team 1')).toBeTruthy();
    expect(screen.getByLabelText('Pick the second player for Team 1')).toBeTruthy();
    expect(screen.getByLabelText('Pick the first player for Team 2')).toBeTruthy();
    expect(screen.getByLabelText('Pick the second player for Team 2')).toBeTruthy();
  });

  it('announces slot changes without claiming a player was added', () => {
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(jest.fn());
    const { rerender } = render(
      <ScoreBoard
        team1Slots={EMPTY_TEAM}
        team2Slots={EMPTY_TEAM}
        score1={0}
        score2={0}
        isBuilding
        activeSlot={{ team: 1, slot: 0 }}
      />,
    );

    rerender(
      <ScoreBoard
        team1Slots={EMPTY_TEAM}
        team2Slots={EMPTY_TEAM}
        score1={0}
        score2={0}
        isBuilding
        activeSlot={{ team: 2, slot: 0 }}
      />,
    );

    expect(announceSpy).toHaveBeenCalledWith('Pick the first player for Team 2');
    expect(announceSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('Player added'),
    );
    announceSpy.mockRestore();
  });

  it('shows only the strongest relationship signal on a player row', () => {
    const player: RosterPlayer = {
      player_id: 42,
      display_name: 'Taylor Beach',
      initials: 'TB',
      avatar_url: null,
      is_guest: false,
      isSession: false,
      tags: ['in_league', 'shared_league', 'friend', 'recent_opp'],
    };

    render(
      <RosterPicker
        roster={[player]}
        team1={EMPTY_TEAM}
        team2={EMPTY_TEAM}
        search=""
        onSearch={jest.fn()}
        onSelectPlayer={jest.fn()}
      />,
    );

    expect(screen.getByTestId('roster-pill-in_league')).toBeTruthy();
    expect(screen.queryByTestId('roster-pill-shared_league')).toBeNull();
    expect(screen.queryByTestId('roster-pill-friend')).toBeNull();
    expect(screen.queryByTestId('roster-pill-recent_opp')).toBeNull();
    expect(screen.getByLabelText('Add Taylor Beach, In league').props.className).toContain(
      'min-h-[58px]',
    );
  });

  it('announces a seated chip assignment without dimming its text', () => {
    const player: RosterPlayer = {
      player_id: 42,
      display_name: 'Taylor Beach',
      initials: 'TB',
      avatar_url: null,
      is_guest: false,
      isSession: true,
      tags: [],
    };
    const onSelectPlayer = jest.fn();

    render(
      <RosterPicker
        roster={[player]}
        team1={EMPTY_TEAM}
        team2={[player, EMPTY_SLOT]}
        search=""
        onSearch={jest.fn()}
        onSelectPlayer={onSelectPlayer}
      />,
    );

    const chip = screen.getByRole('button', { name: 'Taylor Beach, on Team 2' });
    expect(chip).toBeDisabled();
    expect(chip.props.className).not.toContain('opacity');
    expect(screen.getByText('T2')).toHaveProp('className', 'text-caption font-bold text-warning');
  });

  it('stacks compact team summaries so scaled labels retain usable width', () => {
    render(
      <ScoreBoard
        team1Slots={EMPTY_TEAM}
        team2Slots={EMPTY_TEAM}
        score1={0}
        score2={0}
        isBuilding
        compact
        compactStacked
        activeSlot={{ team: 1, slot: 0 }}
      />,
    );

    expect(screen.getByTestId('compact-team-summaries').props.className).toBe(
      'flex-col',
    );
    expect(screen.getByLabelText('Pick the first player for Team 1')).toBeTruthy();
    expect(screen.getByLabelText('Pick the second player for Team 2')).toBeTruthy();
  });
});
