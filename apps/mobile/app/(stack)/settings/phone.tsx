/**
 * Add-phone route — thin entry point for the one-time OTP flow that attaches
 * a phone number to an account that currently has none. Phone *changes* are
 * handled via support mailto from SettingsScreen.
 */

import { useFeatureFlag } from '@/features/feature-flags/queries';
import { Redirect } from 'expo-router';
import { routes } from '@/lib/navigation';
import React from 'react';
import { AddPhoneScreen } from '@/components/screens/Settings';

export default function AddPhoneRoute(): React.ReactNode {
  const { enabled, isLoading } = useFeatureFlag('phone_auth');
  if (isLoading) return null;
  if (!enabled) return <Redirect href={routes.settings()} />;
  return <AddPhoneScreen />;
}
