import React from 'react';
import { Stack } from 'expo-router';
import { FeedbackScreen } from '@/components/screens/Settings';
import { useAuth } from '@/contexts/AuthContext';

export default function FeedbackRoute(): React.ReactNode {
  const { isAuthenticated, user } = useAuth();

  return (
    <>
      <Stack.Screen
        options={{
          presentation: 'modal',
          gestureEnabled: true,
          animation: 'slide_from_bottom',
        }}
      />
      {isAuthenticated && user?.moderation_status === 'active' && (
        <FeedbackScreen key={user.id} />
      )}
    </>
  );
}
