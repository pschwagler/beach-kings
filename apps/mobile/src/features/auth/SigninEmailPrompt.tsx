import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { AppText, Button, Input } from '@/components/ui';
import Modal from '@/components/ui/Modal';
import { FormError } from '@/components/forms';
import { getApiResponseErrorMessage } from '@/lib/apiError';
import { openSupportMailto, supportMailtoGeneral } from '@/lib/support';
import { useRequestSigninEmail, useVerifySigninEmail } from './useSigninEmail';

export default function SigninEmailPrompt({ onDismiss }: { onDismiss?: () => void }) {
  const { user } = useAuth();
  if (!user?.needs_signin_email) return null;
  return <Prompt key={user.id} onDismiss={onDismiss} />;
}

function Prompt({ onDismiss }: { onDismiss?: () => void }) {
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const requestEmail = useRequestSigninEmail();
  const verifyEmail = useVerifySigninEmail();
  const passwordRef = useRef<TextInput>(null);
  const [dismissed, setDismissed] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const busy = requestEmail.isPending || verifyEmail.isPending;

  useEffect(() => {
    if (!resendAt) return;
    const timer = setTimeout(() => setResendAt(0), Math.max(0, resendAt - Date.now()));
    return () => clearTimeout(timer);
  }, [resendAt]);

  function close() {
    setDismissed(true);
    setEmail('');
    setPassword('');
    setSentTo('');
    setCode('');
    setNotice('');
    setError('');
    onDismiss?.();
  }

  function dismiss() {
    if (!busy) close();
  }

  async function sendCode(address: string) {
    if (busy) return;
    setError('');
    setNotice('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your current password.');
      return;
    }
    try {
      await requestEmail.mutateAsync({ email: address, password });
      setSentTo(address);
      setCode('');
      setResendAt(Date.now() + 60_000);
      if (sentTo) setNotice('A new code is on its way.');
    } catch (cause) {
      setError(getApiResponseErrorMessage(cause, 'Couldn’t send a code. Try again in a moment.'));
    } finally {
      requestEmail.reset();
    }
  }

  async function submitCode() {
    if (busy || code.length !== 6) return;
    setError('');
    setNotice('');
    try {
      await verifyEmail.mutateAsync({ email: sentTo, code });
      close();
      showToast('Email verified. You can now log in with your email and password.', 'success');
      await refreshUser();
    } catch (cause) {
      setError(getApiResponseErrorMessage(cause, 'Couldn’t verify your email. Try again in a moment.'));
    } finally {
      verifyEmail.reset();
    }
  }

  return (
    <Modal
      visible={!dismissed}
      onClose={dismiss}
      title={sentTo ? 'Check your email' : 'Add an email to log in'}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="px-lg py-lg">
          <View className="gap-md bg-surface rounded-card p-lg">
            {sentTo ? (
              <>
                <AppText className="text-base text-default">
                  Enter the 6-digit code we sent to <AppText className="font-semibold">{sentTo}</AppText>. It expires in 10 minutes. Check your spam folder if you don’t see it.
                </AppText>
                <Input
                  placeholder="6-digit code"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  keyboardType="number-pad"
                  value={code}
                  onChangeText={(value) => { setCode(value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                />
              </>
            ) : (
              <>
                <AppText className="text-base text-default">
                  Phone login is no longer supported. Add an email to keep using your account. Your password, profile, and games stay the same.
                </AppText>
                <Input
                  placeholder="Email address"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType="emailAddress"
                  value={email}
                  onChangeText={(value) => { setEmail(value); setError(''); }}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />
                <Input
                  ref={passwordRef}
                  placeholder="Current password"
                  autoComplete="current-password"
                  textContentType="password"
                  secureTextEntry
                  showPasswordToggle
                  value={password}
                  onChangeText={(value) => { setPassword(value); setError(''); }}
                  returnKeyType="go"
                  onSubmitEditing={() => void sendCode(email.trim().toLowerCase())}
                />
              </>
            )}
            <FormError message={error} />
            {!!notice && <AppText accessibilityLiveRegion="polite" className="text-muted">{notice}</AppText>}
            <Button
              title={sentTo ? 'Verify email' : 'Send code'}
              disabled={busy || (!!sentTo && code.length !== 6)}
              loading={busy}
              onPress={() => void (sentTo ? submitCode() : sendCode(email.trim().toLowerCase()))}
            />
            {!!sentTo && (
              <View className="gap-xs">
                <Button title="Change email" variant="ghost" disabled={busy} onPress={() => {
                  setSentTo('');
                  setCode('');
                  setNotice('');
                  setError('');
                }} />
                <Button title="Resend code" variant="ghost" disabled={busy || !!resendAt}
                  onPress={() => void sendCode(sentTo)} />
              </View>
            )}
            <Button title="Do this later" variant="ghost" disabled={busy} onPress={dismiss} />
            {!sentTo && <Button title="Get help" variant="ghost"
              onPress={() => void openSupportMailto(supportMailtoGeneral())} />}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
