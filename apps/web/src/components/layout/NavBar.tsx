'use client';

import './NavBar.css';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { useModal, MODAL_TYPES } from '../../contexts/ModalContext';
import NavBrand from './navbar/NavBrand';
import RecordGamesButton from './navbar/RecordGamesButton';
import PlayersButton from './navbar/PlayersMenu';
import LeaguesMenu from './navbar/LeaguesMenu';
import UserMenu from './navbar/UserMenu';
import NotificationBell from '../notifications/NotificationBell';
import type { User, Player, League } from '../../types';

interface NavBarProps {
  isLoggedIn?: boolean;
  user?: User | null;
  currentUserPlayer?: Player | null;
  onSignOut?: () => void;
  onSignIn?: () => void;
  onSignUp?: () => void;
  onSmsLogin?: () => void;
  userLeagues?: League[];
  onLeaguesMenuClick?: (action: string, leagueId?: number | null) => void;
  onPlayersClick?: () => void;
  showAppDownload?: boolean;
}

export default function NavBar({
  isLoggedIn = false,
  user,
  currentUserPlayer,
  onSignOut,
  onSignIn,
  onSignUp,
  onSmsLogin,
  userLeagues = [],
  onLeaguesMenuClick,
  onPlayersClick,
  showAppDownload = true,
}: NavBarProps) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { openModal } = useModal();

  /** Tracks which navbar dropdown is currently open; only one can be open at a time. */
  const [openMenu, setOpenMenu] = useState<'leagues' | 'user' | null>(null);

  const handleRecordGamesClick = () => {
    openModal(MODAL_TYPES.CREATE_GAME);
  };

  const handlePlayersClick = () => {
    // Handle players button click
    if (onPlayersClick) {
      onPlayersClick();
    }
  };

  const handleLeaguesMenuClick = (action: string, leagueId: number | null = null) => {
    if (action === 'find-leagues') {
      router.push('/find-leagues');
      return;
    }
    if (onLeaguesMenuClick) {
      onLeaguesMenuClick(action, leagueId);
    }
  };

  const handleUserMenuClick = (action: string) => {
    if (action === 'profile') {
      router.push('/profile');
    } else if (action === 'feedback') {
      openModal(MODAL_TYPES.FEEDBACK);
    }
  };

  const handleHomeClick = () => {
    router.push(isAuthenticated ? '/home' : '/');
  };

  const handleCourtsClick = () => {
    router.push('/courts');
  };

  return (
    <nav className="navbar" aria-label="Site navigation" data-nextjs-scroll-focus-boundary>
      {showAppDownload && <a className="app-download-banner" href="https://apps.apple.com/app/id6801891670" target="_blank" rel="noopener noreferrer">
        <span>Beach League for iPhone</span>
        <span className="app-download-detail">Your next game, in your pocket.</span>
        <strong>Download on iOS <span aria-hidden="true">↗</span></strong>
      </a>}
      <div className="navbar-container">
        <div className="navbar-left">
          <button
            type="button"
            className="navbar-home-button"
            onClick={handleHomeClick}
            aria-label="Home"
          >
            <svg
              className="navbar-home-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M4 11.5L12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5a.5.5 0 0 1-.5-.5V15a2 2 0 0 0-4 0v5.5a.5.5 0 0 1-.5.5H5a1 1 0 0 1-1-1v-8.5Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="navbar-courts-button"
            onClick={handleCourtsClick}
            aria-label="Find Courts"
          >
            Find Courts
          </button>
        </div>

        <div className="navbar-center">
          <NavBrand />
        </div>
        
        <div className="navbar-right">
          {isAuthenticated && (
            <RecordGamesButton onClick={handleRecordGamesClick} />
          )}
          
          <LeaguesMenu
            isLoggedIn={isLoggedIn}
            userLeagues={userLeagues}
            onMenuClick={handleLeaguesMenuClick}
            isOpen={openMenu === 'leagues'}
            onToggle={() => setOpenMenu((prev) => (prev === 'leagues' ? null : 'leagues'))}
            onClose={() => setOpenMenu(null)}
          />

          {isAuthenticated && <NotificationBell />}

          <UserMenu
            isLoggedIn={isLoggedIn}
            user={user}
            currentUserPlayer={currentUserPlayer}
            onMenuClick={handleUserMenuClick}
            onSignIn={onSignIn}
            onSignUp={onSignUp}
            onSmsLogin={onSmsLogin}
            onSignOut={onSignOut}
            isOpen={openMenu === 'user'}
            onToggle={() => setOpenMenu((prev) => (prev === 'user' ? null : 'user'))}
            onClose={() => setOpenMenu(null)}
          />
        </div>
      </div>
    </nav>
  );
}
