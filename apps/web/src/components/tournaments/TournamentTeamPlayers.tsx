import Image from 'next/image';
import type { TeamTournamentTeam } from '@beach-kings/shared';
import { isImageUrl } from '../../utils/avatar';

export default function TournamentTeamPlayers({ team }: { team: TeamTournamentTeam }) {
  return <span className="team-event__players">{team.players.map((player, index) => <span className="team-event__person" key={index}>
    {isImageUrl(player.avatar) ? <Image src={player.avatar!} width={28} height={28} alt="" unoptimized /> : <span className="team-event__avatar" aria-hidden="true">{player.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>}
    <span>{player.name}</span>
  </span>)}</span>;
}
