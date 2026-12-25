/**
 * Invite claim screen.
 * Mirrors `mobile-audit/wireframes/invite-claim.html`.
 *
 * Flow: loading → loaded (review) → [claiming] → claimed_success
 *                                → error (404 / already claimed)
 */

import { shouldShowQueryError } from '@/infrastructure/query/retryPolicy';
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Alert,
  ActivityIndicator,
  ScrollView,
  Pressable,
  Linking,
} from 'react-native';
import AppText from '@/components/ui/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { Button, TopNav, CheckCircleIcon } from '@/components/ui';
import { useQuery } from '@tanstack/react-query';
import { playerInviteDetails, useClaimPlayerInvite, recordInviteProgress } from '@/features/player-invites/queries';
import { getApiResponseErrorMessage } from '@/lib/apiError';
import { routes } from '@/lib/navigation';
import { PUBLIC_WEB_ORIGIN } from '@/lib/publicUrls';
import { hapticLight, hapticSuccess } from '@/utils/haptics';
import { usePaletteColors } from '@/theme/usePaletteColors';

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/**
 * Teal callout shown when the invite carries an inherited rating.
 * Only rendered when `inherited_rating` is present in the API response.
 */
function InheritedRatingCallout({
  rating,
  matchCount,
}: {
  readonly rating: number;
  readonly matchCount: number;
}): React.ReactNode {
  return (
    <View
      testID="invite-inherited-rating"
      className="bg-brand-teal rounded-card p-md mb-md"
    >
      <View className="flex-row items-center gap-xs mb-sm">
        <AppText className="text-[11px] font-bold tracking-widest uppercase text-on-brand-teal">
          What you'll inherit
        </AppText>
      </View>
      <View className="flex-row items-center gap-md">
        <View className="bg-brand-gold rounded-lg px-md py-sm items-center">
          <AppText
            family="display"
            className="text-2xl font-bold text-on-brand-gold leading-tight"
          >
            {rating}
          </AppText>
          <AppText className="text-[10px] font-bold text-on-brand-gold uppercase tracking-wider mt-[2px]">
            Rating
          </AppText>
        </View>
        <View className="flex-1">
          <AppText className="text-sm font-bold text-on-brand-teal leading-snug mb-[2px]">
            You'll inherit a {rating} rating
          </AppText>
          <AppText className="text-xs text-on-brand-teal leading-snug">
            Calculated from {matchCount} recorded{' '}
            {matchCount === 1 ? 'game' : 'games'}
          </AppText>
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function InviteClaimScreen(): React.ReactNode {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <InviteClaim key={token} token={token} />;
}

function InviteClaim({ token }: { token: string }): React.ReactNode {
  const { isAuthenticated, startInviteAuth, user } = useAuth();
  const router = useRouter();
  const palette = usePaletteColors();

  const details = useQuery(playerInviteDetails(token));
  const invite = shouldShowQueryError(details) ? undefined : details.data;
  const { mutateAsync: claim, isPending: isClaiming, isSuccess: claimed, variables: submitted } = useClaimPlayerInvite();
  const [claimError, setClaimError] = useState('');
  const detailStatus = (details.error as { response?: { status: number } } | null)?.response?.status;
  const missingInvite = !token || detailStatus === 404;

  useEffect(() => {
    if (invite?.status === 'pending') void recordInviteProgress(token, 'opened');
  }, [invite?.status, token]);

  const handleClaim = useCallback(async () => {
    if (!token || !user || isClaiming) return;
    setClaimError('');
    try {
      // The public preview drops its match count as soon as the claim succeeds.
      await claim({ token, userId: user.id, hasGames: Boolean(invite?.match_count) });
      void hapticSuccess();
    } catch (err) {
      const status = (err as { response?: { status: number } })?.response?.status;
      const message = getApiResponseErrorMessage(err, 'Couldn’t claim this invite. Please try again.');
      if (status === 404 || (status === 400 && message === 'Invite has already been claimed')) {
        void details.refetch();
      }
      setClaimError(status === 409 ? message : 'Couldn’t claim this invite. Please try again.');
    }
  }, [claim, details, invite?.match_count, isClaiming, token, user]);

  const handleContinue = useCallback(async () => {
    try {
      await Linking.openURL(`${PUBLIC_WEB_ORIGIN}/invite/${encodeURIComponent(token)}`);
    } catch {
      Alert.alert('Couldn’t open the browser', 'Try opening the original invite link again.');
    }
  }, [token]);

  const handleSkip = useCallback(() => {
    void hapticLight();
    Alert.alert('Are you sure?', 'This invite will be dismissed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Skip',
        style: 'destructive',
        onPress: () => {
          // Navigate back if there is history, otherwise go home.
          if (router.canGoBack()) router.back();
          else router.replace(isAuthenticated ? routes.home() : routes.welcome());
        },
      },
    ]);
  }, [isAuthenticated, router]);

  const handleGetStarted = useCallback(() => {
    router.replace(routes.home());
  }, [router]);

  const isClaimed = invite?.status === 'claimed';

  return (
    <SafeAreaView className="flex-1 bg-page">
      <TopNav title="Claim Your Games" showBack />

      {/* Loading */}
      {token && details.isPending && (
        <View
          testID="invite-loading"
          className="flex-1 items-center justify-center px-lg"
        >
          <ActivityIndicator size="large" />
          <AppText className="text-body text-muted mt-md">
            Loading invite...
          </AppText>
        </View>
      )}

      {/* Error */}
      {!claimed && (missingInvite || (details.isError && !invite)) && (
        <View className="flex-1 items-center justify-center px-lg gap-md">
          <View className="w-20 h-20 rounded-full bg-danger-tint border-2 border-danger items-center justify-center mb-sm">
            <AppText className="text-3xl font-bold text-danger">!</AppText>
          </View>
          <AppText className="text-title2 font-bold text-default text-center">
            {missingInvite ? 'Invite not found' : 'Couldn’t load your invite'}
          </AppText>
          <AppText className="text-body text-muted text-center">
            {missingInvite
              ? 'Ask the player who invited you to share your link again.'
              : 'Check your connection and try again.'}
          </AppText>
          {!missingInvite && (
            <>
              <Button title="Try Again" onPress={() => void details.refetch()} />
              <Button title="Continue in Browser" variant="ghost" onPress={handleContinue} />
            </>
          )}
        </View>
      )}

      {/* Loaded — review state */}
      {!claimed && !missingInvite && invite && (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Welcome header */}
          {!isClaimed && <View className="bg-surface px-lg py-xl items-center border-b border-divider">
            <AppText className="text-title2 font-bold text-default text-center mb-xs">
              Welcome to Beach League!
            </AppText>
            <AppText className="text-body text-muted text-center mb-sm">
              {invite.inviter_name} added you as {invite.placeholder_name} on Beach League.
            </AppText>
            {invite.league_names.length > 0 && (
              <View className="flex-row items-center gap-xs mt-xs px-md py-xs rounded-full bg-info-tint">
                <AppText className="text-footnote font-semibold text-brand-teal">
                  {invite.league_names[0]}
                  {invite.league_names.length > 1
                    ? ` +${invite.league_names.length - 1}`
                    : ''}
                </AppText>
              </View>
            )}
          </View>}

          <View className="px-lg pt-md">
            {isClaimed ? (
              // Already-claimed sub-state (shown while in 'loaded' if status === 'claimed')
              <View className="items-center gap-md mt-xl">
                <AppText className="text-title2 font-bold text-muted text-center mb-sm">
                  This invite has already been claimed
                </AppText>
                <AppText className="text-body text-muted text-center">
                  This player profile has been linked to an account.
                </AppText>
              </View>
            ) : (
              <>
                {/* Claim summary count */}
                {invite.match_count > 0 && <View className="flex-row items-center gap-md p-md mb-md bg-warning-tint rounded-card border border-warning">
                  <AppText
                    family="display"
                    className="text-4xl font-bold text-accent leading-none"
                  >
                    {invite.match_count}
                  </AppText>
                  <View>
                    <AppText className="text-sm font-bold text-default">
                      {invite.match_count} unclaimed{' '}
                      {invite.match_count === 1 ? 'game' : 'games'}
                    </AppText>
                    <AppText className="text-xs text-muted mt-[2px]">
                      Ready to link to your account
                    </AppText>
                  </View>
                </View>}

                {/* Inherited rating callout — only when field is present in API response */}
                {invite.inherited_rating != null && (
                  <InheritedRatingCallout
                    rating={invite.inherited_rating}
                    matchCount={invite.match_count}
                  />
                )}

                {/* Actions */}
                <View className="mt-md gap-sm">
                  {claimError ? <AppText accessibilityRole="alert" className="text-danger">{claimError}</AppText> : null}
                  {isAuthenticated ? (
                    <>
                    {user?.email && <AppText className="text-footnote text-muted">Signed in as {user.email}</AppText>}
                    <Button
                      title={invite.match_count ? "Claim My Games" : "Claim My Profile"}
                      onPress={handleClaim}
                      disabled={isClaiming}
                      loading={isClaiming}
                    />
                    </>
                  ) : (
                    <>
                      <Button title="Create an account" onPress={() => startInviteAuth(token, 'signup')} />
                      <Button title="Log in" variant="secondary" onPress={() => startInviteAuth(token, 'login')} />
                      <Button title="Continue in Browser" variant="ghost" onPress={handleContinue} />
                    </>
                  )}

                  {/* "Not me" secondary CTA */}
                  <Pressable
                    onPress={handleSkip}
                    accessibilityRole="button"
                    accessibilityLabel="Not me, skip this invite"
                    className="items-center justify-center min-h-touch py-sm"
                  >
                    <AppText className="text-body font-semibold text-muted">
                      Not me — skip
                    </AppText>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </ScrollView>
      )}

      {/* Success */}
      {claimed && (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
        >
          <View
            testID="invite-success"
            className="flex-1 items-center px-lg pt-[40px] pb-[36px] gap-lg"
          >
            {/* Success icon */}
            <View className="w-20 h-20 rounded-full bg-success-tint border-[3px] border-success items-center justify-center">
              <CheckCircleIcon size={40} color={palette.success} />
            </View>

            {/* Badge */}
            <View className="flex-row items-center gap-xs px-md py-xs rounded-full bg-success-tint border border-success">
              <View className="w-2 h-2 rounded-full bg-success-fill" />
              <AppText className="text-[11px] font-bold tracking-widest uppercase text-success">
                Account linked successfully
              </AppText>
            </View>

            {/* Headline */}
            <AppText
              family="display"
              className="text-[24px] font-bold text-default text-center"
            >
              You're all set!
            </AppText>

            {/* Body */}
            <AppText className="text-body text-muted text-center max-w-[300px]">
              {submitted?.hasGames ? 'Your games are now linked to your account.' : 'Your player profile is linked.'}
            </AppText>

            {/* CTA */}
            <View className="w-full gap-sm mt-sm">
              {submitted?.hasGames ? (
                <Button title="View My Games" onPress={() => router.replace(routes.myGames())} />
              ) : null}
              <Button title="Go to Dashboard" variant="ghost" onPress={handleGetStarted} />
            </View>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
