import { useFeatureFlag } from '@/features/feature-flags/queries';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Pressable,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import AppText from '@/components/ui/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Input, TopNav, OtpInput } from '@/components/ui';
import { FormError } from '@/components/forms';
import { api } from '@/lib/api';
import { routes } from '@/lib/navigation';
import { hapticSuccess, hapticError } from '@/utils/haptics';
import { otpSchema, type OtpFormValues } from '@/lib/validators';
import { getApiResponseErrorMessage } from '@/lib/apiError';

const RESEND_COOLDOWN_SECONDS = 60;

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return phone;
  return `••••${digits.slice(-4)}`;
}

export default function VerifyScreen(): React.ReactNode {
  const { phone, email: routeEmail, signupLink, loginLink, intent } = useLocalSearchParams<{
    loginLink?: string;
    intent?: string;
    signupLink?: string;
    phone?: string;
    email?: string;
  }>();
  const { verifyPhone, verifyEmail, pendingSignupEmail, pendingLoginEmail,
    verifyEmailLogin, requestEmailLogin, resendSignupEmail, isLoading, isAuthenticated } = useAuth();
  const login = loginLink != null || intent === 'login';
  const link = login ? loginLink : signupLink;
  const email = login ? pendingLoginEmail : signupLink == null ? routeEmail : pendingSignupEmail;
  const [opening, setOpening] = useState(false);
  const { enabled: phoneEnabled, isLoading: flagsLoading } = useFeatureFlag('phone_auth');
  const router = useRouter();

  const mode: 'email' | 'phone' = email ? 'email' : 'phone';

  const [countdown, setCountdown] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OtpFormValues>({
    resolver: zodResolver(otpSchema),
    mode: 'onSubmit',
    defaultValues: { code: '' },
  });

  useEffect(() => {
    if (countdown <= 0) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          timerRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [countdown]);

  const onSubmit = useCallback(
    async (values: OtpFormValues) => {
      try {
        if (mode === 'email') {
          if (!email) return;
          if (login) await verifyEmailLogin(values.code);
          else await verifyEmail(email, values.code);
        } else {
          if (!phone) return;
          await verifyPhone(phone, values.code);
        }
        void hapticSuccess();
      } catch (error) {
        void hapticError();
        Alert.alert(
          'Verification Failed',
          getApiResponseErrorMessage(
            error,
            'Invalid or expired code. Please try again.',
          ),
        );
        setShakeKey((k) => k + 1);
      }
    },
    [mode, email, phone, verifyEmail, verifyPhone, login, verifyEmailLogin],
  );

  const handleResend = useCallback(async () => {
    if (countdown > 0) return;
    if (mode === 'phone') {
      if (!phone) return;
      try {
        await api.sendVerification(phone);
        setCountdown(RESEND_COOLDOWN_SECONDS);
      } catch (error) {
        void hapticError();
        Alert.alert(
          'Could Not Resend Code',
          getApiResponseErrorMessage(error, 'Failed to resend code. Please try again.'),
        );
      }
      return;
    }
    // Email mode — call backend to resend the verification email
    if (!email) return;
    try {
      if (login) await requestEmailLogin(email);
      else await resendSignupEmail(email);
      setCountdown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      void hapticError();
      Alert.alert(
        'Could Not Resend Code',
        getApiResponseErrorMessage(error, 'Failed to resend code. Please try again.'),
      );
    }
  }, [countdown, mode, phone, email, login, requestEmailLogin, resendSignupEmail]);

  const handleUseDifferent = useCallback(() => {
    router.replace(login ? routes.login() : routes.signup());
  }, [router, login]);

  const handleSignIn = useCallback(() => {
    router.replace(routes.login());
  }, [router]);

  const handleForgotPassword = useCallback(() => {
    router.replace(routes.forgotPassword());
  }, [router]);

  if (isLoading || isAuthenticated) return null;
  if ((login && (!email || signupLink != null)) ||
      (link != null && (!email || typeof link !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(link)))) {
    return (
      <SafeAreaView className="flex-1 bg-page">
        <TopNav title="Verify Email" showBack />
        <View className="flex-1 justify-center px-lg gap-md">
          <AppText className="text-body text-default">
            Return to the device where you requested the email. If the request expired, start again.
          </AppText>
          <Button title="Start again" onPress={handleUseDifferent} />
        </View>
      </SafeAreaView>
    );
  }

  if (mode === 'phone' && !phoneEnabled) {
    return flagsLoading ? null : <Redirect href={routes.signup()} />;
  }

  // This screen is entered directly from signup, so the submitted email is
  // shown in full for typo detection. Phone verification retains masking.
  const destination = mode === 'email' ? (email ?? '') : maskPhone(phone ?? '');
  const resendDisabled = countdown > 0;
  const title = login ? 'Log In' : mode === 'email' ? 'Verify Email' : 'Verify Phone';
  const useDifferentLabel =
    mode === 'email' ? 'Use a different email' : 'Use a different number';
  const useDifferentA11y =
    mode === 'email'
      ? 'Use a different email address'
      : 'Use a different phone number';

  return (
    <SafeAreaView className="flex-1 bg-page">
      <TopNav title={title} showBack />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="flex-1 justify-center px-lg">
          <View className="items-center mb-xl">
            <AppText className="text-title2 font-bold text-default mb-sm">
              {link ? (login ? 'Sign in to Beach League' : 'Verify your email') : mode === 'email' ? 'Check your email' : 'Enter Verification Code'}
            </AppText>
            <AppText className="text-body text-muted text-center">
              {link ? destination : login
                ? `If you have an account, open the link sent to ${destination} or enter the six-digit code.`
                : mode === 'email' && pendingSignupEmail === email
                ? `Open the link sent to ${destination} or enter the 6-digit code below.`
                : `If ${destination} can be used, a 6-digit code will arrive shortly.`}
              {!link && '\nOnly the newest code works.'}
            </AppText>
          </View>

          {link && (
            <View className="gap-md mb-md">
              <Button
                title={login ? 'Sign in' : 'Verify my email'}
                loading={opening}
                disabled={opening || isSubmitting}
                onPress={async () => {
                  setOpening(true);
                  try {
                    await onSubmit({ code: link });
                  } finally {
                    setOpening(false);
                  }
                }}
              />
              <AppText className="text-body text-muted text-center">Or enter your email code</AppText>
            </View>
          )}
          <View className="items-center mb-md">
            <Controller
              control={control}
              name="code"
              render={({ field: { value, onChange } }) => mode === 'email' ? (
                <Input
                  className="w-full"
                  placeholder="6-digit email code"
                  value={value}
                  onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, 6))}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit(onSubmit)}
                />
              ) : (
                <OtpInput
                  value={value}
                  onChange={onChange}
                  onComplete={() => {
                    void handleSubmit(onSubmit)();
                  }}
                  length={6}
                  shakeKey={shakeKey}
                />
              )}
            />
          </View>
          <View className="items-center mb-md">
            <FormError message={errors.code?.message} />
          </View>

          <View className="gap-md">
            <Button
              title={login ? 'Sign in with code' : 'Verify'}
              onPress={handleSubmit(onSubmit)}
              disabled={isSubmitting || opening}
              loading={isSubmitting}
            />

            <Pressable
              className="min-h-touch items-center justify-center"
              onPress={handleResend}
              disabled={resendDisabled}
              accessibilityLabel={
                resendDisabled
                  ? `Resend code in ${countdown} seconds`
                  : 'Resend verification code'
              }
              accessibilityRole="button"
            >
              <AppText
                className={`text-footnote font-medium ${
                  resendDisabled ? 'text-muted' : 'text-brand-teal'
                }`}
              >
                {resendDisabled
                  ? `Resend code in ${countdown}s`
                  : "Didn't receive a code? Resend"}
              </AppText>
            </Pressable>

            <Pressable
              className="min-h-touch items-center justify-center"
              onPress={handleUseDifferent}
              accessibilityLabel={useDifferentA11y}
              accessibilityRole="link"
            >
              <AppText className="text-footnote font-medium text-muted">
                {useDifferentLabel}
              </AppText>
            </Pressable>

            {!login && <View className="flex-row justify-center items-center gap-md">
              <Pressable
                className="min-h-touch justify-center"
                onPress={handleSignIn}
                accessibilityLabel="Sign in instead"
                accessibilityRole="link"
              >
                <AppText className="text-footnote font-medium text-brand-teal">
                  Sign In
                </AppText>
              </Pressable>
              <Pressable
                className="min-h-touch justify-center"
                onPress={handleForgotPassword}
                accessibilityLabel="Forgot password"
                accessibilityRole="link"
              >
                <AppText className="text-footnote font-medium text-brand-teal">
                  Forgot Password?
                </AppText>
              </Pressable>
            </View>}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
