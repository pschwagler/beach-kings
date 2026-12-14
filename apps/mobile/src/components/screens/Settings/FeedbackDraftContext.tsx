import React, { createContext, useCallback, useContext, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';

const FeedbackDraftContext = createContext<{
  text: string;
  setText: (text: string) => void;
} | null>(null);

/** Keeps the open draft in memory across navigation tree recovery. */
export function FeedbackDraftProvider({ children }: { readonly children: React.ReactNode }): React.ReactNode {
  const { isAuthenticated, user } = useAuth();
  const userId = isAuthenticated && user?.moderation_status === 'active' ? user.id : null;
  const [draft, setDraft] = useState({ userId, text: '' });

  if (draft.userId !== userId) {
    setDraft({ userId, text: '' });
  }

  const setText = useCallback((text: string) => {
    if (userId == null) return;
    setDraft(current => current.userId === userId ? { userId, text } : current);
  }, [userId]);

  return (
    <FeedbackDraftContext.Provider value={{ text: draft.userId === userId ? draft.text : '', setText }}>
      {children}
    </FeedbackDraftContext.Provider>
  );
}

export function useFeedbackDraft() {
  const draft = useContext(FeedbackDraftContext);
  if (draft === null) throw new Error('FeedbackDraftProvider is missing');
  return draft;
}
