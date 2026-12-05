import { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Share2 } from 'lucide-react';
import { getPlayerInviteUrl } from '../../services/api';
import useShare from '../../hooks/useShare';
import './ShareInviteIcon.css';

/**
 * Small inline share icon for placeholder (unregistered) players.
 * Pre-fetches the invite URL on mount, then fires the share flow
 * synchronously on click to preserve transient user activation.
 */
interface ShareInviteIconProps {
  playerId: number;
  playerName: string;
}

export default function ShareInviteIcon(props: ShareInviteIconProps) {
  return <PlayerInviteButton key={props.playerId} {...props} />;
}

function PlayerInviteButton({ playerId, playerName }: ShareInviteIconProps) {
  const { shareInvite } = useShare();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!playerId) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await getPlayerInviteUrl(playerId);
        if (!cancelled) setInviteUrl(data.invite_url);
      } catch (error) {
        const status = (error as { response?: { status?: number } }).response?.status;
        if (!cancelled) setRetryable(!status || status >= 500 || status === 429);
      }
    })();
    return () => { cancelled = true; };
  }, [playerId, attempt]);

  const handleClick = useCallback((e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation();
    e.preventDefault();
    if (retryable) {
      setRetryable(false);
      setAttempt(value => value + 1);
      return;
    }
    if (!inviteUrl) return;
    shareInvite({ name: playerName, url: inviteUrl });
  }, [inviteUrl, playerName, retryable, shareInvite]);

  return (
    <button
      type="button"
      className="share-invite-icon"
      onClick={handleClick}
      disabled={!inviteUrl && !retryable}
      aria-label={retryable ? `Retry invite link for ${playerName}` : `Invite ${playerName} to the Beach League app`}
      title={retryable ? 'Retry loading invite link' : `Invite ${playerName} to Beach League`}
    >
      {retryable ? <RotateCcw size={11} /> : <Share2 size={11} />}
    </button>
  );
}
