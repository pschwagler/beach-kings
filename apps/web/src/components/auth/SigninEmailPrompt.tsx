'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import api from '../../services/api';
import { authTheme } from './authTheme';
import VerificationCodeInput from './VerificationCodeInput';
import './AuthModal.css';

interface SigninEmailPromptProps {
  suspended?: boolean;
  onDismiss?: () => void;
}

export default function SigninEmailPrompt({ suspended = false, onDismiss }: SigninEmailPromptProps) {
  const { user } = useAuth();
  if (!user?.needs_signin_email) return null;
  return <Prompt key={user.id} suspended={suspended} onDismiss={onDismiss} />;
}

function Prompt({ suspended, onDismiss }: SigninEmailPromptProps) {
  const { fetchCurrentUser } = useAuth();
  const { showToast } = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [dismissed, setDismissed] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const visible = !dismissed && !suspended;

  useEffect(() => {
    const element = dialog.current;
    if (!visible || !element) return;
    element.showModal();
    return () => element.close();
  }, [visible]);

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setTimeout(() => setResendAt(0), Math.max(0, resendAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [resendAt]);

  useEffect(() => {
    if (visible && sentTo) dialog.current?.querySelector<HTMLInputElement>('input[name="code"]')?.focus();
  }, [visible, sentTo]);

  function dismiss() {
    if (busy) return;
    setDismissed(true);
    setPassword('');
    setEmail('');
    setCode('');
    setSentTo('');
    setError('');
    setStatus('');
    setShowPassword(false);
    onDismiss?.();
  }

  async function sendCode(address: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api.post('/api/auth/email/add/request', { email: address, current_password: password });
      setSentTo(address);
      setCode('');
      setShowPassword(false);
      setResendAt(Date.now() + 60_000);
      if (sentTo) setStatus('A new code is on its way.');
    } catch (cause) {
      showError(cause, 'Couldn’t send a code. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  function showError(cause: unknown, fallback: string) {
    const detail = (cause as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
    setError(typeof detail === 'string' ? detail : fallback);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentTo) {
      await sendCode(email.trim().toLowerCase());
      return;
    }
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api.post('/api/auth/email/add/verify', { email: sentTo, code });
      setPassword('');
      setDismissed(true);
      onDismiss?.();
      showToast('Email verified. You can now log in with your email and password.', 'success');
      await fetchCurrentUser();
    } catch (cause) {
      showError(cause, 'Couldn’t verify your email. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="auth-modal-overlay signin-email-dialog auth-themed"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      style={authTheme}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
    >
      <div className="auth-modal">
        <div className="auth-modal__header">
          <h2 id={titleId}>{sentTo ? 'Check your email' : 'Add an email to log in'}</h2>
        </div>
        <p id={descriptionId} className="auth-modal__description">
          {sentTo
            ? <>Enter the 6-digit code we sent to <strong>{sentTo}</strong>. It expires in 10 minutes. Check your spam folder if you don’t see it.</>
            : 'Phone login is no longer supported. Add an email to keep using your account. Your password, profile, and games stay the same.'}
        </p>
        {error && <p className="auth-modal__alert error" role="alert">{error}</p>}
        {status && <p className="auth-modal__alert success" role="status">{status}</p>}
        <form className="auth-modal__form" onSubmit={submit}>
          {sentTo ? (
            <VerificationCodeInput
              value={code}
              onChange={(value) => { setCode(value); setError(''); }}
              placeholder="6-digit code"
            />
          ) : (
            <>
              <label className="auth-modal__label">
                Email address
                <input
                  type="email" name="email" autoComplete="email" autoCapitalize="none"
                  spellCheck={false} maxLength={254} required placeholder="you@example.com"
                  className="auth-modal__input" value={email}
                  onChange={(event) => { setEmail(event.target.value); setError(''); }}
                />
              </label>
              <div className="auth-modal__label">
                <label htmlFor={descriptionId + '-password'}>Current password</label>
                <div className="auth-modal__password-field">
                  <input
                    id={descriptionId + '-password'} name="password" autoComplete="current-password"
                    type={showPassword ? 'text' : 'password'} className="auth-modal__input" required
                    value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }}
                  />
                  <button type="button" className="auth-modal__password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            </>
          )}
          <button className="auth-modal__submit" disabled={busy || (sentTo !== '' && code.length !== 6)}>
            {busy ? (sentTo ? 'Working…' : 'Sending code…') : (sentTo ? 'Verify email' : 'Send code')}
          </button>
        </form>
        {sentTo && (
          <div className="auth-modal__footer">
            <button type="button" className="auth-modal__footer-link" disabled={busy} onClick={() => {
              setSentTo('');
              setCode('');
              setError('');
              setStatus('');
            }}>Change email</button>
            <button type="button" className="auth-modal__footer-link" disabled={busy || !!resendAt}
              onClick={() => void sendCode(sentTo)}>Resend code</button>
          </div>
        )}
        <div className="auth-modal__footer">
          <button type="button" className="auth-modal__footer-link" disabled={busy} onClick={dismiss}>Do this later</button>
          {!sentTo && <Link className="auth-modal__footer-link" href="/support" target="_blank" rel="noopener noreferrer">
            Get help
          </Link>}
        </div>
      </div>
    </dialog>
  );
}
