'use client';

import React, { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { X, CheckCircle, AlertCircle, Check, X as XIcon, Eye, EyeOff } from 'lucide-react';
import GoogleAuthButton from './GoogleAuthButton';
import AppleAuthButton from './AppleAuthButton';
import { useAuth } from '../../contexts/AuthContext';
import type { AuthMode } from '../../contexts/AuthModalContext';
import { useFeatureFlags } from '../../hooks/useFeatureFlags';
import PhoneInput from '../ui/PhoneInput';
import VerificationCodeInput from './VerificationCodeInput';
import { requestEmail, savePending, clearPending, invitePath, type PendingEmail } from '../../services/passwordless';
import api from '../../services/api';
import { validatePassword } from '../../utils/passwordPolicy';
import { authTheme } from './authTheme';
import { useAuthDialog } from './useAuthDialog';
import './AuthModal.css';

const MODE_TITLES: Record<AuthMode, string> = {
  'sign-in': 'Log In',
  'sign-up': 'Create Account',
  'sms-login': 'SMS Login',
  verify: 'Verify Account',
  'reset-password': 'Send Code',
  'reset-password-code': 'Continue',
  'reset-password-new': 'Reset Password',
};

const defaultFormState = {
  phoneNumber: '',
  password: '',
  firstName: '',
  lastName: '',
  email: '',
  code: '',
};

const getErrorMessage = (error: unknown): string => {
  const e = error as { response?: { data?: { detail?: unknown } }; message?: string };
  const detail = e.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') return detail.message;
  return 'Something went wrong. Please try again.';
};

interface AuthModalProps {
  isOpen: boolean;
  mode?: AuthMode;
  onClose?: () => void;
  onVerifySuccess?: (profileComplete: boolean) => void;
}

export default function AuthModal({ isOpen, mode = 'sign-in', onClose, onVerifySuccess }: AuthModalProps) {
  const {
    finishEmail,
    isAuthenticated,
    loginWithGoogle,
    completeAppleLogin,
    loginWithPassword,
    loginWithSms,
    signup,
    sendVerificationCode,
    verifyPhone,
    resetPassword,
    verifyPasswordReset,
    confirmPasswordReset,
  } = useAuth();
  const titleId = useId();
  const descriptionId = useId();
  const passwordId = useId();
  const [showPassword, setShowPassword] = useState(false);
  const { flags } = useFeatureFlags();
  const phoneEnabled = flags.phone_auth === true;
  const [byLink, setByLink] = useState(false);
  const [pending, setPending] = useState<PendingEmail | null>(null);
  const [requestedMode, setActiveMode] = useState<AuthMode>(mode);
  const [credentialKind, setCredentialKind] = useState<'phone' | 'email'>('email');
  const [formData, setFormData] = useState(defaultFormState);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPhoneValid, setIsPhoneValid] = useState(false);
  const [passwordRequirements, setPasswordRequirements] = useState({
    minLength: false,
  });
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [isSignupFlow, setIsSignupFlow] = useState(false);
  const [eligibilityToken, setEligibilityToken] = useState('');
  const [ageCountry, setAgeCountry] = useState<'US' | 'CA' | ''>('');
  const [ageRegion, setAgeRegion] = useState('');
  const [ageBand, setAgeBand] = useState<'under_minimum' | 'junior' | 'adult' | ''>('');
  const [guardianConsent, setGuardianConsent] = useState(false);
  const activeMode = requestedMode === 'sms-login' && !phoneEnabled ? 'sign-in' : requestedMode;
  const useEmail = !phoneEnabled || (credentialKind === 'email' && activeMode !== 'sms-login');
  const identifier = useEmail ? formData.email.trim() : formData.phoneNumber;
  const validIdentifier = useEmail ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier) : isPhoneValid;
  const identifierLabel = useEmail ? 'email address' : 'phone number';

  useEffect(() => {
    if (isOpen) {
      setByLink(false);
      setPending(null);
      setActiveMode(mode);
      setErrorMessage('');
      setStatusMessage('');
    }
  }, [isOpen, mode]);

  useEffect(() => {
    if (phoneEnabled || credentialKind !== 'phone') return;
    setCredentialKind('email');
    setFormData((previous) => ({ ...previous, code: '' }));
    setStatusMessage('Phone verification is paused. Continue with your email.');
    if (requestedMode === 'verify') setActiveMode('sign-up');
    if (requestedMode === 'sms-login') setActiveMode('sign-in');
    if (requestedMode === 'reset-password-code') setActiveMode('reset-password');
  }, [phoneEnabled, credentialKind, requestedMode]);

  // Add modal-open class to body when modal is open (for iOS z-index fix)
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('modal-open');
    } else {
      document.body.classList.remove('modal-open');
    }
    
    // Cleanup on unmount
    return () => {
      document.body.classList.remove('modal-open');
    };
  }, [isOpen]);

  const handlePhoneChange = useCallback((value: string) => {
    setFormData((prev) => ({
      ...prev,
      phoneNumber: value,
    }));
  }, []);

  const handlePhoneValidation = useCallback(({ isValid }: { isValid: boolean }) => {
    setIsPhoneValid(isValid);
  }, []);

  const handleClose = () => {
    setIsSubmitting(false);
    setShowPassword(false);
    setActiveMode('sign-in');
    setFormData(defaultFormState);
    setErrorMessage('');
    setStatusMessage('');
    setIsPhoneValid(false);
    setPasswordRequirements({ minLength: false });
    setResetToken(null);
    setIsSignupFlow(false);
    setCredentialKind('email');
    setEligibilityToken('');
    setAgeCountry('');
    setAgeRegion('');
    setAgeBand('');
    setGuardianConsent(false);
    onClose?.();
  };

  const dialogRef = useAuthDialog(isOpen, handleClose);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    // Validate password in real-time if it's the password field
    if (name === 'password' && (activeMode === 'sign-up' || activeMode === 'reset-password-new')) {
      setPasswordRequirements(validatePassword(value));
    }
  };

  const handleCodeChange = (code: string) => {
    setFormData((previous) => ({ ...previous, code }));
    setErrorMessage('');
  };

  const handleSwitchMode = (newMode: AuthMode) => {
    setShowPassword(false);
    if (pending) clearPending(pending);
    setPending(null);
    setByLink(false);
    setActiveMode(newMode);
    setErrorMessage('');
    setStatusMessage('');
    setFormData(defaultFormState);
    setIsPhoneValid(false);
    setPasswordRequirements({ minLength: false });
    setResetToken(null);
    setEligibilityToken('');
  };

  const passwordless = useEmail && byLink && (activeMode === 'sign-up' || activeMode === 'sign-in');
  const requestLink = () => requestEmail(identifier, activeMode === 'sign-up' ? eligibilityToken : undefined,
    activeMode === 'sign-up' ? [formData.firstName.trim(), formData.lastName.trim()].join(' ') : undefined);

  useEffect(() => {
    if (isOpen && pending && isAuthenticated && !isSubmitting) onClose?.();
  }, [isOpen, pending, isAuthenticated, isSubmitting, onClose]);

  const handleChangeDestination = () => {
    setFormData((previous) => ({ ...previous, code: '' }));
    setErrorMessage('');
    setStatusMessage('');
    if (pending) {
      clearPending(pending);
      setPending(null);
      return;
    }
    setActiveMode(activeMode === 'verify' ? 'sign-up' : 'reset-password');
  };

  const handleSendVerification = async () => {
    if (!validIdentifier) {
      setErrorMessage(`Please enter a valid ${identifierLabel}`);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      if (pending?.signup) {
        await sendVerificationCode(pending.email);
        setPending(savePending(pending.email, pending.browser_key, true));
      } else if (pending) {
        setPending(await requestLink());
      } else if (activeMode === 'reset-password-code') {
        await resetPassword(identifier);
      } else {
        await sendVerificationCode(identifier);
      }
      setFormData((previous) => ({ ...previous, code: '' }));
      setStatusMessage(`If this ${identifierLabel} can be used, a code will arrive shortly. Only the newest code works.`);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');
    setStatusMessage('');

    // Validate phone number if required (not needed for reset-password-new as it's already verified)
    if (activeMode !== 'reset-password-new' && !validIdentifier) {
      setErrorMessage(`Please enter a valid ${identifierLabel}`);
      return;
    }

    // Validate password strength and full name for sign-up
    if (!pending && activeMode === 'sign-up') {
      if (!formData.firstName || !formData.firstName.trim()) {
        setErrorMessage('First name is required');
        return;
      }
      if (!formData.lastName || !formData.lastName.trim()) {
        setErrorMessage('Last name is required');
        return;
      }
      const passwordValid = validatePassword(formData.password);
      if (!passwordless && !passwordValid.minLength) {
        setErrorMessage('Password must be at least 8 characters long');
        return;
      }
    }

    setIsSubmitting(true);

    try {
      if (pending) {
        if (!/^\d{6}$/.test(formData.code)) {
          setErrorMessage('Enter the six-digit code from your email.');
          return;
        }
        const destination = await finishEmail(pending, formData.code);
        if (destination !== pending.destination) window.location.replace(destination);
        handleClose();
        return;
      }
      if (passwordless) {
        setPending(await requestLink());
        return;
      }
      if (activeMode === 'sign-in') {
        await loginWithPassword(identifier, formData.password);
        handleClose();
        return;
      }

      if (activeMode === 'sign-up') {
        const result = await signup({
          phoneNumber: useEmail ? undefined : formData.phoneNumber,
          password: formData.password,
          firstName: formData.firstName.trim(),
          lastName: formData.lastName.trim(),
          email: formData.email.trim() || undefined,
          eligibilityToken,
        });
        if (useEmail && result.browser_key) {
          setPending(savePending(result.email || identifier, result.browser_key, true));
          setFormData(previous => ({ ...previous, password: '', code: '' }));
          setPasswordRequirements({ minLength: false });
          setShowPassword(false);
          return;
        }
        setStatusMessage(result.message || `If this ${identifierLabel} can be used, a code will arrive shortly. Only the newest code works.`);
        setFormData((prev) => ({
          ...prev,
          phoneNumber: result.phone_number || prev.phoneNumber,
          email: result.email || prev.email,
        }));
        setIsSignupFlow(true); // Mark that we're in signup flow
        setActiveMode('verify');
        return;
      }

      if (activeMode === 'sms-login') {
        await loginWithSms(formData.phoneNumber, formData.code);
        handleClose();
        return;
      }

      if (activeMode === 'verify') {
        const result = await verifyPhone(identifier, formData.code);
        // If this was a signup flow, close modal first, then notify parent to show player profile modal
        if (isSignupFlow && onVerifySuccess) {
          handleClose();
          // Wait a bit for auth state to update and modal to close
          setTimeout(() => {
            // result is { profile_complete: boolean }
            // Always call onVerifySuccess for signups - the handler will decide whether to open modal
            onVerifySuccess(result?.profile_complete);
          }, 300);
        } else {
          // Not signup flow, close modal normally
          handleClose();
        }
        return;
      }

      if (activeMode === 'reset-password') {
        await resetPassword(identifier);
        setStatusMessage(`If an account exists for this ${identifierLabel}, a code will arrive shortly. Only the newest code works.`);
        setActiveMode('reset-password-code');
        return;
      }

      if (activeMode === 'reset-password-code') {
        // Verify code and get reset token
        if (!formData.code || formData.code.length !== 6) {
          setErrorMessage('Please enter a valid 6-digit verification code');
          return;
        }
        const result = await verifyPasswordReset(identifier, formData.code);
        setResetToken(result.reset_token ?? null);
        setActiveMode('reset-password-new');
        setErrorMessage('');
        setStatusMessage('');
        return;
      }

      if (activeMode === 'reset-password-new') {
        // Validate password strength
        const passwordValid = validatePassword(formData.password);
        if (!passwordValid.minLength) {
          setErrorMessage('Password must be at least 8 characters long');
          return;
        }
        if (!resetToken) {
          setErrorMessage('Reset token is missing. Please start over.');
          return;
        }
        // This will automatically log the user in
        await confirmPasswordReset(resetToken, formData.password);
        handleClose();
        return;
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderDescription = () => {
    if (pending?.signup) return `Open the verification link sent to ${pending.email} in this browser or enter the six-digit code below. Use the latest email within 10 minutes.`;
    if (pending) return `${activeMode === 'sign-in' ? 'If you have an account, check' : 'Check'} ${pending.email}. Open the link in this browser or enter the six-digit code below. Use the latest email within 10 minutes.`;
    switch (activeMode) {
      case 'sign-up':
        return invitePath(window.location.pathname) ? 'Your new account will claim the invited player profile. No download required.' : 'Create an account to continue.';
      case 'sms-login':
        return 'Enter your phone number and the code we send via SMS.';
      case 'verify':
        return `Enter the code sent to ${identifier}. ${useEmail ? 'Check spam or junk if it hasn’t arrived. ' : ''}Only the newest code works.`;
      case 'reset-password':
        return `Enter your ${identifierLabel} to receive a verification code for password reset.`;
      case 'reset-password-code':
        return `If an account exists for ${identifier}, enter the code that arrives. Only the newest code works.`;
      case 'reset-password-new':
        return 'Enter your new password.';
      default:
        return 'Log in to your leagues, games, and stats.';
    }
  };

  const handleEligibility = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    if (!ageCountry || !/^[A-Za-z]{2}$/.test(ageRegion.trim()) || !ageBand) {
      setErrorMessage('Select your country, enter a two-letter state or province code, and select an age range.');
      return;
    }
    if (ageBand === 'junior' && !guardianConsent) {
      setErrorMessage('A parent or legal guardian must review and agree before you continue.');
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await api.post('/api/auth/youth-eligibility', {
        country_code: ageCountry,
        region_code: ageRegion.trim().toUpperCase(),
        declared_band: ageBand,
        assurance_source: 'self_declared',
        declaration_source: 'self_declared',
        guardian_consent: guardianConsent,
      });
      setEligibilityToken(response.data.eligibility_token);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="auth-modal-overlay auth-modal-overlay--branded auth-themed" style={authTheme}>
      <div className="auth-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} tabIndex={-1}>
        <div className="auth-modal__header">
          <div>
            <picture className="auth-modal__brand">
              <source media="(prefers-color-scheme: dark)" srcSet="/brand/lockup-on-dark-640.png" />
              <img src="/brand/lockup-on-light-640.png" alt="Beach League" width="640" height="170" />
            </picture>
            <h2 id={titleId}>{pending ? 'Check your email' : activeMode === 'sign-in' ? 'Welcome back' : MODE_TITLES[activeMode]}</h2>
          </div>
          <button className="auth-modal__close" onClick={handleClose} aria-label="Close authentication modal">
            <X size={20} />
          </button>
        </div>

        <p id={descriptionId} className="auth-modal__description">{renderDescription()}</p>

        {!pending && (activeMode === 'sign-in' || (activeMode === 'sign-up' && eligibilityToken)) && (
          <AppleAuthButton hideUnavailable disabled={isSubmitting} onBusyChange={setIsSubmitting} onError={setErrorMessage} onSuccess={async (authorization, signal) => {
            const result = await completeAppleLogin(authorization, eligibilityToken || undefined, signal);
            handleClose();
            if (!result.profile_complete) onVerifySuccess?.(false);
          }} />
        )}

        {!pending && (activeMode === 'sign-in' || (activeMode === 'sign-up' && eligibilityToken)) && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && (
          <>
            <div className="auth-modal__google-wrapper">
              <GoogleAuthButton
                disabled={isSubmitting}
                onSuccess={async (credentialResponse) => {
                  setIsSubmitting(true);
                  setErrorMessage('');
                  try {
                    const result = await loginWithGoogle(credentialResponse, eligibilityToken || undefined);
                    if (!result.profile_complete && onVerifySuccess) {
                      handleClose();
                      setTimeout(() => onVerifySuccess(false), 300);
                    } else {
                      handleClose();
                    }
                  } catch (error) {
                    setErrorMessage(getErrorMessage(error));
                  } finally {
                    setIsSubmitting(false);
                  }
                }}
                onError={() => {
                  setErrorMessage('Google sign-in failed. Please try again.');
                }}
                text={activeMode === 'sign-up' ? 'signup_with' : 'signin_with'}
              />
            </div>
            <div className="auth-modal__divider">
              <span>or</span>
            </div>
          </>
        )}

        {(statusMessage || errorMessage) && (
          <div className={`auth-modal__alert ${errorMessage ? 'error' : 'success'}`} role={errorMessage ? 'alert' : 'status'}>
            {errorMessage ? <AlertCircle size={18} /> : <CheckCircle size={18} />}
            <span>{errorMessage || statusMessage}</span>
          </div>
        )}

        {pending ? (
          <form className="auth-modal__form" onSubmit={handleSubmit}>
            <VerificationCodeInput value={formData.code} onChange={handleCodeChange} onSendCode={handleSendVerification} sendLabel="Resend email" isSubmitting={isSubmitting} />
            <button type="submit" className="auth-modal__submit" disabled={isSubmitting}>{isSubmitting ? 'Verifying…' : pending.signup ? 'Verify with code' : 'Continue with code'}</button>
            <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={handleChangeDestination}>Change email</button>
          </form>
        ) : activeMode === 'sign-up' && !eligibilityToken ? (
          <form className="auth-modal__form" onSubmit={handleEligibility} noValidate>
            <label className="auth-modal__label">
              Country
              <select className="auth-modal__input" value={ageCountry} onChange={(event) => { setAgeCountry(event.target.value as 'US' | 'CA' | ''); setAgeRegion(''); }}>
                <option value="">Select country</option>
                <option value="US">United States</option>
                <option value="CA">Canada</option>
              </select>
            </label>
            <label className="auth-modal__label">
              {ageCountry === 'CA' ? 'Province or territory code' : 'State code'}
              <input className="auth-modal__input" value={ageRegion} maxLength={2} autoCapitalize="characters" placeholder={ageCountry === 'CA' ? 'ON' : 'NY'} onChange={(event) => setAgeRegion(event.target.value)} />
            </label>
            <label className="auth-modal__label">
              Age range
              <select className="auth-modal__input" value={ageBand} onChange={(event) => { setAgeBand(event.target.value as typeof ageBand); setGuardianConsent(false); }}>
                <option value="">Select age range</option>
                <option value="under_minimum">Under 14</option>
                <option value="junior">14–17</option>
                <option value="adult">18 or older</option>
              </select>
            </label>
            {ageBand === 'junior' && (
              <label className="auth-modal__label">
                <span><input type="checkbox" checked={guardianConsent} onChange={(event) => setGuardianConsent(event.target.checked)} /> My parent or legal guardian reviewed this and agrees to my account.</span>
              </label>
            )}
            <p className="auth-modal__legal-text">We use your age range to apply junior safety settings. We do not ask for your birthdate.</p>
            <button type="submit" className="auth-modal__submit" disabled={isSubmitting}>{isSubmitting ? 'Checking age range…' : 'Continue to account details'}</button>
          </form>
        ) : (
        <form className="auth-modal__form" onSubmit={handleSubmit} noValidate>
          {phoneEnabled && (activeMode === 'sign-in' || activeMode === 'sign-up' || activeMode === 'reset-password') && (
            <fieldset className="auth-modal__credentials" disabled={isSubmitting}>
              <legend>{activeMode === 'sign-in' ? 'Log in with' : 'Use your'}</legend>
              <label><input type="radio" name="credentialKind" checked={credentialKind === 'phone'} onChange={() => { setCredentialKind('phone'); setShowPassword(false); setErrorMessage(''); }} /><span>Phone number</span></label>
              <label><input type="radio" name="credentialKind" checked={credentialKind === 'email'} onChange={() => { setCredentialKind('email'); setShowPassword(false); setErrorMessage(''); }} /><span>Email</span></label>
            </fieldset>
          )}
          {activeMode === 'sign-up' && (
            <div className="auth-modal__name-row">
              <label className="auth-modal__label">
                <span>First Name <span className="required-asterisk">*</span></span>
                <input
                  type="text"
                  name="firstName" autoComplete="given-name"
                  className="auth-modal__input"
                  placeholder="John"
                  value={formData.firstName}
                  onChange={handleInputChange}
                />
              </label>
              <label className="auth-modal__label">
                <span>Last Name <span className="required-asterisk">*</span></span>
                <input
                  type="text"
                  name="lastName" autoComplete="family-name"
                  className="auth-modal__input"
                  placeholder="Doe"
                  value={formData.lastName}
                  onChange={handleInputChange}
                />
              </label>
            </div>
          )}

          {!useEmail && (activeMode === 'sign-in' || activeMode === 'sign-up' || activeMode === 'sms-login' || activeMode === 'reset-password') && (
            <label className="auth-modal__label">
              <span>Phone number</span>
              <PhoneInput
                value={formData.phoneNumber}
                onChange={handlePhoneChange}
                onValidationChange={handlePhoneValidation}
                required
                placeholder="(555) 123-4567"
              />
            </label>
          )}

          {useEmail && (activeMode === 'sign-in' || activeMode === 'sign-up' || activeMode === 'reset-password') && (
            <label className="auth-modal__label">Email
              <input type="email" name="email" placeholder="you@example.com" autoComplete={activeMode === 'sign-in' ? 'username' : 'email'} autoCapitalize="none" spellCheck={false} className="auth-modal__input" value={formData.email} onChange={handleInputChange} required />
            </label>
          )}

          {activeMode === 'reset-password-new' && (
            <label className="auth-modal__label">
              {useEmail ? 'Email' : 'Phone Number'}
              <input
                type="text"
                className="auth-modal__input disabled-button"
                value={identifier}
                disabled
              />
            </label>
          )}

          {!passwordless && (activeMode === 'sign-in' || activeMode === 'sign-up' || activeMode === 'reset-password-new') && (
            <div className="auth-modal__label">
              <div className="auth-modal__password-label">
                <label htmlFor={passwordId}>Password</label>
                {activeMode === 'sign-in' && (
                  <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={() => handleSwitchMode('reset-password')}>Forgot password?</button>
                )}
              </div>
              <div className="auth-modal__password-field">
                <input
                  id={passwordId}
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={activeMode === 'sign-in' ? 'current-password' : 'new-password'}
                  className="auth-modal__input"
                  value={formData.password}
                  onChange={handleInputChange}
                />
                <button type="button" className="auth-modal__password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {(activeMode === 'sign-up' || activeMode === 'reset-password-new') && (
                <div className="auth-modal__password-requirements">
                  <div className={`auth-modal__requirement ${passwordRequirements.minLength ? 'valid' : ''}`}>
                    {passwordRequirements.minLength ? (
                      <Check size={14} className="auth-modal__requirement-icon" />
                    ) : (
                      <XIcon size={14} className="auth-modal__requirement-icon" />
                    )}
                    <span>At least 8 characters</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeMode === 'reset-password-code' && (
            <VerificationCodeInput
              value={formData.code}
              onChange={handleCodeChange}
              onSendCode={handleSendVerification}
              sendLabel="Resend code"
              isSubmitting={isSubmitting}
            />
          )}

          {activeMode === 'sign-up' && !useEmail && (
            <label className="auth-modal__label">
              Email
              <input
                type="email"
                name="email"
                className="auth-modal__input"
                placeholder="Optional"
                value={formData.email}
                onChange={handleInputChange}
              />
            </label>
          )}

          {(activeMode === 'sms-login' || activeMode === 'verify') && (
            <VerificationCodeInput
              value={formData.code}
              onChange={handleCodeChange}
              sendLabel={activeMode === 'verify' ? 'Resend code' : 'Send Code'}
              onSendCode={handleSendVerification}
              isSubmitting={isSubmitting}
            />
          )}

          <button type="submit" className="auth-modal__submit" disabled={isSubmitting}>
            {isSubmitting ? 'Please wait...' : passwordless ? 'Email me a sign-in link' : MODE_TITLES[activeMode]}
          </button>

          {useEmail && (activeMode === 'sign-in' || activeMode === 'sign-up') && (
            <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={() => { setByLink(!byLink); setErrorMessage(''); }}>
              {passwordless ? 'Use a password instead' : activeMode === 'sign-up' ? 'Sign up without a password' : 'Use an email link or code instead'}
            </button>
          )}

          {(activeMode === 'verify' || activeMode === 'reset-password-code') && (
            <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={handleChangeDestination}>
              {useEmail ? 'Change email' : 'Change phone number'}
            </button>
          )}

          {phoneEnabled && activeMode === 'sign-in' && !useEmail && <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={() => { setActiveMode('sms-login'); setErrorMessage(''); }}>Log in with a text code instead</button>}
          {activeMode === 'sms-login' && <button type="button" className="auth-modal__footer-link" disabled={isSubmitting} onClick={() => handleSwitchMode('sign-in')}>Use a password instead</button>}

          {activeMode === 'sign-in' && !phoneEnabled && (
            <p className="auth-modal__legal-text">
              Previously logged in with your phone number? <Link href="/support" target="_blank" rel="noopener noreferrer">Contact support</Link> for help accessing your account.
            </p>
          )}

          {activeMode === 'sign-in' && (
            <p className="auth-modal__legal-text">
              By continuing, you agree to our <Link href="/terms-of-service" target="_blank" rel="noopener noreferrer">Terms of Service</Link> and have read our <Link href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
            </p>
          )}

          {activeMode === 'sign-up' && (
            <p className="auth-modal__legal-text">
              {!useEmail && 'By providing your phone number, you agree to receive a one-time verification code from Beach League. Message and data rates may apply. Message frequency varies. Reply HELP for help or STOP to cancel. '}By continuing, you agree to our <Link href="/terms-of-service" target="_blank" rel="noopener noreferrer">Terms of Service</Link> and have read our <Link href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
            </p>
          )}
        </form>
        )}

          {!pending && activeMode === 'sign-in' && (
            <div className="auth-modal__footer">
              <span className="auth-modal__footer-text">New to Beach League? </span>
              <button
                type="button"
                className="auth-modal__footer-link"
                onClick={() => handleSwitchMode('sign-up')}
              >
                Sign up
              </button>
            </div>
          )}

          {(!pending || pending.signup) && activeMode === 'sign-up' && (
            <div className="auth-modal__footer">
              <span className="auth-modal__footer-text">Already have an account? </span>
              <button
                type="button"
                className="auth-modal__footer-link"
                onClick={() => handleSwitchMode('sign-in')}
              >
                Log in
              </button>
            </div>
          )}

          {activeMode === 'verify' && (
            <div className="auth-modal__footer">
              <span className="auth-modal__footer-text">Already have an account? </span>
              <button
                type="button"
                className="auth-modal__footer-link"
                onClick={() => handleSwitchMode('sign-in')}
              >
                Log in
              </button>
              <span className="auth-modal__footer-text footer-bullet">• </span>
              <button
                type="button"
                className="auth-modal__footer-link"
                onClick={() => handleSwitchMode('reset-password')}
              >
                Forgot password?
              </button>
            </div>
          )}
      </div>
    </div>
  );
}
