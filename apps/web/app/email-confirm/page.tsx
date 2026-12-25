'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import NavBar from '../../src/components/layout/NavBar';
import { Button } from '../../src/components/ui/UI';
import { useAuth } from '../../src/contexts/AuthContext';
import { readPending, invitePath, type PendingEmail } from '../../src/services/passwordless';

export default function EmailConfirm() {
  const { user, isAuthenticated, isInitializing, currentUserPlayer, logout, finishEmail } = useAuth();
  const router = useRouter();
  const [pending, setPending] = useState<PendingEmail | null>(null);
  const [proof, setProof] = useState('');
  const [appLogin, setAppLogin] = useState(false);
  const [appLink, setAppLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (!fragment) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    const match = /^(?:(web|app|login)\.)?([A-Za-z0-9_-]{43})$/.exec(fragment);
    if (!match) return;
    const [, client, token] = match;
    if (client === 'app' || client === 'login') {
      setAppLogin(client === 'login');
      const param = client === 'login' ? 'loginLink' : 'signupLink';
      setAppLink(`beach-league://verify?${param}=${token}`);
      return;
    }
    const saved = readPending();
    if (saved && Boolean(saved.signup) === (client === 'web')) {
      setProof(token);
      setPending(saved);
    }
  }, []);

  async function confirm() {
    if (!pending || busy || isAuthenticated) return;
    setBusy(true);
    try {
      const destination = await finishEmail(pending, proof);
      router.replace(destination);
    } catch {
      setBusy(false);
      setError('Couldn’t verify this link. Try the newest email or enter its code in the original tab.');
    }
  }

  return <>
    <NavBar showAppDownload={false} isLoggedIn={isAuthenticated} user={user} currentUserPlayer={currentUserPlayer} onSignOut={logout} />
    <main className="invite-page">
      <section className="invite-page__card">
        <h1 className="invite-page__heading">Continue to Beach League</h1>
        {appLink ? <>
          <p className="invite-page__description">{appLogin ? 'Finish signing in on the device where you requested this email.' : 'Finish verifying your email in the app where you signed up.'}</p>
          <a className="button btn-primary invite-page__cta" href={appLink}>Open Beach League</a>
          <p className="invite-page__cta-hint">On another device? In your email, copy the six-digit code below the button. Paste it into the Beach League app.</p>
        </> : isInitializing || busy ? <p role="status">Please wait…</p> : isAuthenticated ?
          <Link href={pending?.destination || '/home'}>Continue with your current account</Link> :
          pending ? <>
            <p className="invite-page__description">Continue as <strong>{pending.email}</strong>?</p>
            {error && <p role="alert">{error}</p>}
            <Button onClick={confirm} className="invite-page__cta">{pending.signup ? 'Verify my email' : invitePath(pending.destination) ? 'Continue to my invite' : 'Sign in'}</Button>
          </> : <>
            <p className="invite-page__description">Go back to the browser where you started and enter the six-digit code in your email.</p>
            <Link href="/login">Start again</Link>
          </>}
      </section>
    </main>
  </>;
}
