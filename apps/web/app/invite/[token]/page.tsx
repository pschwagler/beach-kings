'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle, AlertTriangle, AlertCircle } from 'lucide-react';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useAuthModal } from '../../../src/contexts/AuthModalContext';
import { getInviteDetails, claimInvite, recordInviteProgress } from '../../../src/services/api';
import { useApp } from '../../../src/contexts/AppContext';
import NavBar from '../../../src/components/layout/NavBar';
import { Button } from '../../../src/components/ui/UI';

/**
 * Invite landing page for placeholder player claim flow.
 *
 * Reachable at /invite/[token]. Public (works unauthenticated).
 * Shows invite context (inviter name, match count, leagues), then:
 *   - Unauthenticated: Sign Up / Log In CTAs (opens global AuthModal)
 *   - Authenticated: "Claim My Matches" confirmation
 *   - Already claimed: info message
 */
export default function InviteLandingPage() {
  const params = useParams();
  const param = params?.token;
  const token = (Array.isArray(param) ? param[0] : param) ?? '';
  return <InviteLanding key={token} token={token} />;
}

function InviteLanding({ token }: { token: string }) {
  const router = useRouter();
  const { isAuthenticated, isInitializing, user, currentUserPlayer, logout, fetchCurrentUser } = useAuth();
  const { openAuthModal } = useAuthModal();
  const { userLeagues, refreshLeagues } = useApp();

  // --- Page state ---
  const [pageState, setPageState] = useState('loading'); // loading | loaded | error
  const [invite, setInvite] = useState<{ inviter_name: string; placeholder_name: string; match_count: number; scores?: [number, number][]; league_names?: string[]; status?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // --- Claim state ---
  const [claimState, setClaimState] = useState('idle'); // idle | claiming | success | conflict | error
  const [claimResult, setClaimResult] = useState<{ message?: string; warnings?: string[] } | null>(null);
  const [claimError, setClaimError] = useState('');

  // Fetch invite details
  const fetchInvite = useCallback(async () => {
    if (!token) {
      setPageState('error');
      setErrorMessage('No invite token provided.');
      return;
    }
    try {
      setPageState('loading');
      const data = await getInviteDetails(token);
      if (data.status === 'pending') void recordInviteProgress(token, 'opened');
      setInvite(data);
      setPageState('loaded');
    } catch (err: any) {
      const status = err.response?.status;
      setPageState(status === 404 ? 'error' : 'unavailable');
      if (status === 404) {
        setErrorMessage('Ask the player who invited you to share your link again.');
      } else {
        setErrorMessage('Something went wrong loading this invite. Please try again.');
      }
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching async data on mount via stable callback
    fetchInvite();
  }, [fetchInvite]);

  useEffect(() => {
    function onClaim(event: StorageEvent) {
      if (event.key === 'beach_claim_complete' && event.newValue === window.location.pathname) {
        router.replace('/home?tab=my-games');
      }
    }
    window.addEventListener('storage', onClaim);
    return () => window.removeEventListener('storage', onClaim);
  }, [router]);

  // --- Auth handlers ---
  const handleSignOut = async () => {
    try {
      await logout();
      setClaimState('idle');
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  /**
   * No-op verify-success callback suppresses the profile-completion modal.
   * After auth, the user stays on this page and the reactive auth state
   * change shows the claim UI automatically.
   */
  const noOpVerifySuccess = useCallback(() => {}, []);

  const startAuth = (mode: 'sign-up' | 'sign-in') => {
    void recordInviteProgress(token, 'started');
    openAuthModal(mode, noOpVerifySuccess);
  };
  const handleSignUp = () => startAuth('sign-up');
  const handleSignIn = () => startAuth('sign-in');

  // --- Claim handler ---
  const handleClaim = async () => {
    try {
      setClaimState('claiming');
      setClaimError('');
      const result = await claimInvite(token);
      setClaimResult(result);
      setClaimState('success');
      if (invite?.match_count && !result.warnings?.length) router.replace('/home?tab=my-games');
      void Promise.all([fetchCurrentUser(), refreshLeagues()]);
    } catch (err: any) {
      if (err.response?.status === 400 && err.response?.data?.detail === 'Invite has already been claimed') {
        await fetchInvite();
        setClaimState('idle');
        return;
      }
      const isConflict = err.response?.status === 409;
      setClaimState(isConflict ? 'conflict' : 'error');
      const detail = err.response?.data?.detail;
      setClaimError(detail || 'Failed to claim matches. Please try again.');
    }
  };

  // --- Render helpers ---

  /** Loading skeleton */
  const renderLoading = () => (
    <div className="invite-page__card">
      <div className="invite-page__skeleton">
        <div className="invite-page__skeleton-line invite-page__skeleton-line--wide" />
        <div className="invite-page__skeleton-line invite-page__skeleton-line--narrow" />
        <div className="invite-page__skeleton-line invite-page__skeleton-line--medium" />
      </div>
    </div>
  );

  /** Error state (bad/missing token) */
  const renderError = () => (
    <div className="invite-page__card">
      <div className="invite-page__icon-wrapper invite-page__icon-wrapper--error">
        <AlertCircle size={40} />
      </div>
      <h1 className="invite-page__heading">{pageState === 'unavailable' ? 'Couldn’t load your invite' : 'Invalid Invite'}</h1>
      <p className="invite-page__description">{errorMessage}</p>
      {pageState === 'unavailable' && <Button onClick={fetchInvite} className="invite-page__cta">Try Again</Button>}
      <Button variant="outline" onClick={() => router.push('/')} className="invite-page__cta">
        Go to Home
      </Button>
    </div>
  );

  /** Already-claimed state */
  const renderAlreadyClaimed = () => (
    <div className="invite-page__card">
      <div className="invite-page__icon-wrapper invite-page__icon-wrapper--info">
        <CheckCircle size={40} />
      </div>
      <h1 className="invite-page__heading">Already Claimed</h1>
      <p className="invite-page__description">
        This player profile has already been linked to an account.
      </p>
      <Button variant="outline" onClick={() => router.push('/')} className="invite-page__cta">
        Go to Home
      </Button>
    </div>
  );

  /** Invite context block (shared between unauthed + authed-idle views) */
  const renderInviteContext = () => {
    if (!invite) return null;
    return (
    <>
      <h1 className="invite-page__heading">You&rsquo;ve Been Invited!</h1>
      <p className="invite-page__description">
        <strong>{invite.inviter_name}</strong> added you as <strong>{invite.placeholder_name}</strong> on Beach League.
      </p>
      {invite.match_count > 0 && <div className="invite-page__match-count">
        <span className="invite-page__match-count-number">{invite.match_count}</span>
        <span className="invite-page__match-count-label">
          {invite.match_count === 1 ? 'match' : 'matches'} waiting for you
        </span>
      </div>}
      {!!invite.scores?.length && (
        <p className="invite-page__description">
          Recent scores · <strong>{invite.scores.map(([ours, theirs]) => `${ours}–${theirs}`).join('  ·  ')}</strong>
        </p>
      )}
      {(invite.league_names?.length ?? 0) > 0 && (
        <div className="invite-page__leagues">
          {invite.league_names?.map((name: string) => (
            <span key={name} className="invite-page__league-badge">{name}</span>
          ))}
        </div>
      )}
    </>
    );
  };

  const openAppLink = (
    <p className="invite-page__app-link">
      Already have the app? <a href={`beach-league://invite/${encodeURIComponent(token)}`}>Open in Beach League</a>
    </p>
  );

  /** Unauthenticated: show context + sign-up / log-in CTAs */
  const renderUnauthenticated = () => (
    <div className="invite-page__card">
      {renderInviteContext()}
      <p className="invite-page__cta-hint">
        No app download needed. Sign up to claim this profile, or log in to an existing account.
      </p>
      <div className="invite-page__cta-group">
        <Button onClick={handleSignUp} className="invite-page__cta">
          Sign Up &amp; Claim
        </Button>
        <Button variant="outline" onClick={handleSignIn} className="invite-page__cta">
          Log In
        </Button>
      </div>
      {openAppLink}
    </div>
  );

  /** Authenticated, idle: show context + claim button */
  const renderClaimReady = () => (
    <div className="invite-page__card">
      {renderInviteContext()}
      {currentUserPlayer?.full_name && <p className="invite-page__cta-hint">Signed in as <strong>{currentUserPlayer.full_name}</strong></p>}
      <div className="invite-page__cta-group">
        <Button onClick={handleClaim} className="invite-page__cta">
          {invite?.match_count ? 'Claim My Matches' : 'Claim My Profile'}
        </Button>
        <Button variant="ghost" onClick={handleSignOut} className="invite-page__cta">
          Use a different account
        </Button>
      </div>
      {openAppLink}
    </div>
  );

  /** Claiming in progress */
  const renderClaiming = () => (
    <div className="invite-page__card">
      {renderInviteContext()}
      <div className="invite-page__cta-group">
        <Button disabled className="invite-page__cta">
          <span className="invite-page__spinner" /> Claiming...
        </Button>
      </div>
    </div>
  );

  /** Claim success */
  const renderSuccess = () => (
    <div className="invite-page__card">
      <div className="invite-page__success">
        <CheckCircle size={48} />
      </div>
      <h1 className="invite-page__heading">{invite?.match_count ? 'Matches Claimed!' : 'Profile Claimed!'}</h1>
      <p className="invite-page__description">
        {claimResult?.message || 'Your matches have been linked to your account.'}
      </p>
      {(claimResult?.warnings?.length ?? 0) > 0 && (
        <div className="invite-page__warnings">
          <div className="invite-page__warnings-header">
            <AlertTriangle size={16} />
            <span>Some matches had issues:</span>
          </div>
          <ul className="invite-page__warnings-list">
            {claimResult?.warnings?.map((warning: string, i: number) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      <Button onClick={() => router.push(invite?.match_count ? '/home?tab=my-games' : '/home')} className="invite-page__cta">
        {invite?.match_count ? 'View My Games' : 'Go to Home'}
      </Button>
    </div>
  );

  /** Claim error */
  const renderClaimError = () => (
    <div className="invite-page__card">
      <div className="invite-page__icon-wrapper invite-page__icon-wrapper--error">
        <AlertCircle size={40} />
      </div>
      <h1 className="invite-page__heading">Claim Failed</h1>
      <p className="invite-page__description">{claimError}</p>
      <div className="invite-page__cta-group">
        <Button onClick={handleClaim} className="invite-page__cta">
          Try Again
        </Button>
        <Button variant="ghost" onClick={() => router.push('/home')} className="invite-page__cta">
          Go to Home
        </Button>
      </div>
    </div>
  );

  /** Claim conflict: the signed-in player already appears in these matches */
  const renderClaimConflict = () => (
    <div className="invite-page__card">
      <div className="invite-page__icon-wrapper invite-page__icon-wrapper--error">
        <AlertCircle size={40} />
      </div>
      <h1 className="invite-page__heading">You Can&rsquo;t Claim This Profile</h1>
      <p className="invite-page__description">{claimError}</p>
      <Button onClick={handleSignOut} className="invite-page__cta">Use a different account</Button>
      <Button variant="outline" onClick={() => router.push('/home')} className="invite-page__cta">
        Go to Home
      </Button>
    </div>
  );

  // --- Determine which body to render ---
  const renderBody = () => {
    // Still initializing auth or loading invite
    if (isInitializing || pageState === 'loading') return renderLoading();
    // Invite fetch failed
    if (pageState === 'error' || pageState === 'unavailable') return renderError();
    // Invite was already claimed
    if (invite?.status === 'claimed') return renderAlreadyClaimed();
    // Claim states
    if (claimState === 'success') return renderSuccess();
    if (claimState === 'conflict') return renderClaimConflict();
    if (claimState === 'error') return renderClaimError();
    if (claimState === 'claiming') return renderClaiming();
    // Not authenticated — show sign-up/log-in CTAs
    if (!isAuthenticated) return renderUnauthenticated();
    // Authenticated, ready to claim
    return renderClaimReady();
  };

  return (
    <>
      <NavBar
        showAppDownload={false}
        isLoggedIn={isAuthenticated}
        user={user}
        currentUserPlayer={currentUserPlayer}
        onSignOut={handleSignOut}
        onSignIn={handleSignIn}
        onSignUp={handleSignUp}
        userLeagues={userLeagues}
      />
      <div className="invite-page">
        {renderBody()}
      </div>
    </>
  );
}
