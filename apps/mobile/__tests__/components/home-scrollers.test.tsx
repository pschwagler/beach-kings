/**
 * Tests for the Home recent-games, leagues, and courts collections.
 */
import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Animated } from 'react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
}));

import RecentGamesScroll from '@/components/home/RecentGamesScroll';
import LeaguesScroll from '@/components/home/LeaguesScroll';
import CourtsScroll from '@/components/home/CourtsScroll';

const useWindowDimensionsSpy = jest.spyOn(require('react-native'), 'useWindowDimensions');
const defaultDimensions = { width: 393, height: 852, scale: 3, fontScale: 1 };

beforeEach(() => {
  mockPush.mockClear();
  useWindowDimensionsSpy.mockReturnValue(defaultDimensions);
});

afterAll(() => useWindowDimensionsSpy.mockRestore());

// ---------------------------------------------------------------------------
// RecentGamesScroll
// ---------------------------------------------------------------------------
describe('RecentGamesScroll', () => {
  it('renders the empty-state card when there are no matches', () => {
    const { getByText } = render(<RecentGamesScroll matches={[]} />);
    expect(getByText('No games yet')).toBeTruthy();
  });

  it('renders both teams and puts the date and league in the group heading', () => {
    const match = {
      id: 1,
      session_id: 11,
      result: 'W',
      score: '21-18',
      partner: 'Ben',
      opponent_1: 'Chris',
      opponent_2: 'Dee',
      date: '2026-04-01',
      league_name: 'South Bay',
    };
    const { getByText, getByRole } = render(<RecentGamesScroll matches={[match]} />);
    expect(getByText('Win')).toBeTruthy();
    expect(getByText('21-18')).toBeTruthy();
    expect(getByRole('header', { name: 'April 1, 2026, South Bay' })).toBeTruthy();
    expect(getByText(/South Bay/)).toBeTruthy();
    expect(getByRole('link', { name: /You and Ben, versus Chris and Dee, April 1, 2026, South Bay/ })).toBeTruthy();
  });

  it('renders a loss card when result is not a win', () => {
    const match = { id: 2, result: 'L', score: '15-21' };
    const { getByText } = render(
      <RecentGamesScroll matches={[match] as any} />,
    );
    expect(getByText('Loss')).toBeTruthy();
  });

  it('renders an unknown result as pending instead of a loss', () => {
    const match = { id: 2, result: null, score: null };
    const { getByText, queryByText } = render(
      <RecentGamesScroll matches={[match] as any} />,
    );
    expect(getByText('Pending')).toBeTruthy();
    expect(queryByText('Loss')).toBeNull();
  });

  it('keeps open session status available to screen readers without adding a line to a result', () => {
    const match = { id: 3, result: 'W', session_id: 31, session_status: 'pending' };
    const { getByText, queryByText, getByRole } = render(<RecentGamesScroll matches={[match]} />);
    expect(getByText('Win')).toBeTruthy();
    expect(queryByText('Session open')).toBeNull();
    expect(getByRole('link', { name: /Session awaiting submission/ })).toBeTruthy();
  });

  it('shows Pending when an open session has no result', () => {
    const match = { id: 3, session_status: 'active' };
    const { getByText, queryByText } = render(<RecentGamesScroll matches={[match]} />);
    expect(getByText('Pending')).toBeTruthy();
    expect(queryByText('Session open')).toBeNull();
  });

  it('keeps play type and rating status in the card’s accessible name without visual badges', () => {
    const match = {
      id: 4,
      session_id: 44,
      result: 'W',
      partner: 'Guest Player',
      partner_is_placeholder: true,
    };
    const { queryByText, getByLabelText } = render(
      <RecentGamesScroll matches={[match] as any} />,
    );
    expect(queryByText(/Rating pending|Pickup game|League game/i)).toBeNull();
    expect(
      getByLabelText(/Pickup game.*Rating pending until every player has an account/),
    ).toBeTruthy();
  });

  it('supports a smaller preview limit', () => {
    const matches = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      session_id: i + 1,
      result: 'W',
      score: `21-${i}`,
    }));
    const { getAllByLabelText, getByTestId } = render(
      <RecentGamesScroll matches={matches} maxItems={3} />,
    );
    expect(getAllByLabelText(/^Win/)).toHaveLength(3);
    expect(getByTestId('recent-games-row').props.horizontal).toBe(true);
  });

  it('offers up to eight cards in the horizontal preview', () => {
    const matches = Array.from({ length: 9 }, (_, i) => ({
      id: i + 1,
      session_id: i + 1,
      result: 'W',
      score: `21-${i}`,
      date: '2026-04-01',
    }));
    const { getAllByRole, getByTestId } = render(<RecentGamesScroll matches={matches} />);
    expect(getByTestId('recent-games-row').props.horizontal).toBe(true);
    expect(getAllByRole('link')).toHaveLength(8);
    expect(getAllByRole('header')).toHaveLength(1);
  });

  it('starts with a fresh scroll position after leaving the stacked layout', () => {
    const animatedEvent = jest.spyOn(Animated, 'event');
    const games = [{ id: 1, session_id: 11, date: '2026-04-01' }, { id: 2, session_id: 12, date: '2026-04-01' }];
    const scrollOffset = () => {
      const mapping = animatedEvent.mock.calls.at(-1)?.[0][0] as
        { nativeEvent: { contentOffset: { x: Animated.Value } } } | null | undefined;
      return mapping?.nativeEvent.contentOffset.x;
    };
    try {
      const { queryByTestId, rerender } = render(<RecentGamesScroll matches={games} />);
      const firstOffset = scrollOffset();

      useWindowDimensionsSpy.mockReturnValue({ ...defaultDimensions, fontScale: 2 });
      rerender(<RecentGamesScroll matches={games} />);
      expect(queryByTestId('recent-games-row')).toBeNull();

      useWindowDimensionsSpy.mockReturnValue(defaultDimensions);
      rerender(<RecentGamesScroll matches={games} />);
      const nextOffset = scrollOffset();
      expect(firstOffset).toBeDefined();
      expect(nextOffset).toBeDefined();
      expect(nextOffset).not.toBe(firstOffset);
    } finally {
      animatedEvent.mockRestore();
    }
  });

  it('groups interleaved games by calendar day and keeps undated games at the end', () => {
    const { getAllByRole } = render(<RecentGamesScroll matches={[
      { id: 1, session_id: 11, score: '21-18', date: '2026-04-01' },
      { id: 2, session_id: 12, score: '21-19', date: '2026-04-02' },
      { id: 3, session_id: 13, score: '21-15', date: '4/1/2026' },
      { id: 4, session_id: 14, score: '21-17', date: '2026-04-02T11:00:00' },
      { id: 5, session_id: 15, score: '21-16', date: 'unknown' },
      { id: 6, session_id: 16, score: '21-14' },
    ]} />);

    expect(getAllByRole('header').map((header) => header.props.accessibilityLabel)).toEqual([
      'April 2, 2026, Pickup', 'April 1, 2026, Pickup', 'Date unavailable, Pickup',
    ]);
    expect(getAllByRole('link').map((card) => card.props.accessibilityLabel)).toEqual([
      'Pending game, 21-19, Pickup game, April 2, 2026',
      'Pending game, 21-17, Pickup game, April 2, 2026',
      'Pending game, 21-18, Pickup game, April 1, 2026',
      'Pending game, 21-15, Pickup game, April 1, 2026',
      'Pending game, 21-16, Pickup game',
      'Pending game, 21-14, Pickup game',
    ]);
  });

  it('gives league and pickup games on the same day their own headings in play order', () => {
    const date = '2026-04-01';
    const { getAllByRole } = render(<RecentGamesScroll matches={[
      { id: 1, session_id: 11, score: '21-18', date, league_id: 5, league_name: 'South Bay' },
      { id: 2, session_id: 12, score: '21-19', date, league_id: 5, league_name: 'South Bay' },
      { id: 3, session_id: 13, score: '21-15', date },
      { id: 4, session_id: 14, score: '21-17', date, league_id: 5, league_name: 'South Bay' },
      { id: 5, session_id: 15, score: '21-16', date, league_id: 6, league_name: 'South Bay' },
    ]} />);

    expect(getAllByRole('header').map((header) => header.props.accessibilityLabel)).toEqual([
      'April 1, 2026, South Bay', 'April 1, 2026, Pickup', 'April 1, 2026, South Bay', 'April 1, 2026, South Bay',
    ]);
    expect(getAllByRole('link').map((card) => card.props.accessibilityLabel)).toEqual([
      'Pending game, 21-18, League game, April 1, 2026, South Bay',
      'Pending game, 21-19, League game, April 1, 2026, South Bay',
      'Pending game, 21-15, Pickup game, April 1, 2026',
      'Pending game, 21-17, League game, April 1, 2026, South Bay',
      'Pending game, 21-16, League game, April 1, 2026, South Bay',
    ]);
  });

  it('navigates to session when a game card with a session_id is pressed', () => {
    const match = { id: 1, result: 'W', score: '21-18', session_id: 42 };
    const { getByLabelText } = render(
      <RecentGamesScroll matches={[match] as any} />,
    );
    fireEvent.press(getByLabelText('Win, 21-18, Pickup game'));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/session/42');
  });

  it('does not navigate when a game card has no session_id', () => {
    const match = { id: 1, result: 'W', score: '21-18' };
    const { queryByRole } = render(
      <RecentGamesScroll matches={[match] as any} />,
    );
    expect(queryByRole('link')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// LeaguesScroll
// ---------------------------------------------------------------------------
describe('LeaguesScroll', () => {
  it('renders "+ Join a League" when there are no leagues', () => {
    const { getByText } = render(<LeaguesScroll leagues={[]} />);
    expect(getByText('+ Join a League')).toBeTruthy();
  });

  it('does not render Join a League when memberships exist', () => {
    const { queryByText } = render(
      <LeaguesScroll leagues={[{ id: 1, name: 'Open' }] as any} />,
    );
    expect(queryByText('+ Join a League')).toBeNull();
  });

  it('displays two league cards side by side without scrolling by default', () => {
    const leagues = Array.from({ length: 3 }, (_, index) => ({
      id: index + 1,
      name: `League ${index + 1}`,
    }));
    const { getAllByRole, getByTestId } = render(<LeaguesScroll leagues={leagues as any} />);
    expect(getByTestId('my-leagues-row').props.horizontal).toBeUndefined();
    expect(getAllByRole('link')).toHaveLength(2);
  });

  it('pluralises member counts', () => {
    const leagues = [
      { id: 1, name: 'Solo', member_count: 1 },
      { id: 2, name: 'Crew', member_count: 7 },
    ];
    const { getByText } = render(<LeaguesScroll leagues={leagues as any} />);
    expect(getByText('1 player')).toBeTruthy();
    expect(getByText('7 players')).toBeTruthy();
  });

  it('shows the date of the latest league game', () => {
    const leagues = [{ id: 1, name: 'Pro', last_game_date: '2026-04-01' }];
    const { getByText, getByLabelText } = render(<LeaguesScroll leagues={leagues} />);
    expect(getByText('Last game Apr 1, 2026')).toBeTruthy();
    expect(getByLabelText('Pro, 0 players, Last game Apr 1, 2026')).toBeTruthy();
  });

  it('filters archived leagues before applying the preview limit', () => {
    const leagues = [
      { id: 1, name: 'Archived League', is_archived: true },
      { id: 2, name: 'Open League' },
    ];
    const { getByText, queryByText } = render(<LeaguesScroll leagues={leagues} maxItems={1} />);
    expect(getByText('Open League')).toBeTruthy();
    expect(queryByText('Archived League')).toBeNull();
  });

  it('offers Join a League when every membership is archived', () => {
    const leagues = [{ id: 1, name: 'Archived League', is_archived: true }];
    const { getByText, queryByText } = render(<LeaguesScroll leagues={leagues} />);
    expect(getByText('+ Join a League')).toBeTruthy();
    expect(queryByText('Archived League')).toBeNull();
  });

  it('navigates to the league route when a card is pressed', () => {
    const leagues = [{ id: 9, name: 'Coastal', member_count: 4 }];
    const { getByLabelText } = render(
      <LeaguesScroll leagues={leagues as any} />,
    );
    fireEvent.press(getByLabelText('Coastal, 4 players, No games yet'));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/league/9');
  });

  it('navigates to find-leagues when the Join card is pressed', () => {
    const { getByLabelText } = render(<LeaguesScroll leagues={[]} />);
    fireEvent.press(getByLabelText('Join a league'));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/find-leagues');
  });
});

it.each([{ fontScale: 2 }, { width: 320 }])(
  'stacks both previews when the content needs more room (%j)',
  (dimensions) => {
    useWindowDimensionsSpy.mockReturnValue({ ...defaultDimensions, ...dimensions });
    const { queryByTestId, getAllByRole } = render(
      <>
        <RecentGamesScroll matches={[
          { id: 1, session_id: 11 }, { id: 2, session_id: 12 }, { id: 3, session_id: 13 },
        ]} />
        <LeaguesScroll leagues={[{ id: 1, name: 'Indoor' }, { id: 2, name: 'Beach' }] as any} />
      </>,
    );
    expect(queryByTestId('recent-games-row')).toBeNull();
    expect(queryByTestId('my-leagues-row')).toBeNull();
    expect(getAllByRole('link')).toHaveLength(4);
  },
);

// ---------------------------------------------------------------------------
// CourtsScroll
// ---------------------------------------------------------------------------
describe('CourtsScroll', () => {
  it('renders the empty-state card when there are no courts', () => {
    const { getByText } = render(<CourtsScroll courts={[]} />);
    expect(getByText('No courts found nearby')).toBeTruthy();
  });

  it('renders name + formatted location with distance', () => {
    const courts = [
      {
        id: 1,
        name: 'Ocean Park',
        city: 'Santa Monica',
        distance_miles: 2.35,
      },
    ];
    const { getByText } = render(<CourtsScroll courts={courts as any} />);
    expect(getByText('Ocean Park')).toBeTruthy();
    expect(getByText('Santa Monica · 2.4 mi')).toBeTruthy();
  });

  it('omits distance when not provided', () => {
    const courts = [{ id: 2, name: 'Dog Beach', city: 'Del Mar' }];
    const { getByText } = render(<CourtsScroll courts={courts as any} />);
    expect(getByText('Del Mar')).toBeTruthy();
  });

  it('navigates to the court route when a card is pressed', () => {
    const courts = [{ id: 5, name: 'Main St', city: 'SM' }];
    const { getByLabelText } = render(<CourtsScroll courts={courts as any} />);
    fireEvent.press(getByLabelText('Court Main St'));
    expect(mockPush).toHaveBeenCalledWith('/(stack)/court/5');
  });

  it('limits the discovery sample to three courts by default', () => {
    const courts = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      name: `Court ${index + 1}`,
    }));
    const { getAllByRole } = render(<CourtsScroll courts={courts as any} />);
    expect(getAllByRole('link')).toHaveLength(3);
  });
});
