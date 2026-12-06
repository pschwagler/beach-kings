import React, { forwardRef } from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useExplicitRefresh } from './useExplicitRefresh';
import { useRefreshGesture } from './useRefreshGesture';
import { RefreshAccessibilityAction, RefreshOverlay, type RefreshState } from './RefreshFeedback';

export interface RefreshProps {
  onRefresh?: () => unknown;
  refreshScope?: string;
  refreshLabel?: string;
}

export const RefreshScrollSurface = forwardRef<ScrollView, ScrollViewProps & {
  state: RefreshState; label: string; scope?: string; indicatorTestID?: string;
}>(function RefreshScrollSurface({ state, label, scope = '', indicatorTestID, ...props }, ref) {
  const { scrollProps, pull } = useRefreshGesture(props, state.refreshing, state.onRefresh, scope);
  return <View className="flex-1">
    <RefreshAccessibilityAction state={state} label={label} />
    <ScrollView {...scrollProps} ref={ref} />
    <RefreshOverlay state={state} pull={pull} testID={indicatorTestID} />
  </View>;
});

const RefreshScrollView = forwardRef<ScrollView, ScrollViewProps & RefreshProps>(function RefreshScrollView({
  onRefresh, refreshScope = '', refreshLabel = 'content', ...props
}, ref) {
  if (!onRefresh) return <ScrollView {...props} ref={ref} />;
  return <RefreshScrollController {...props} onRefresh={onRefresh} refreshScope={refreshScope} refreshLabel={refreshLabel} ref={ref} />;
});

const RefreshScrollController = forwardRef<ScrollView, ScrollViewProps & Required<RefreshProps>>(function RefreshScrollController({
  onRefresh, refreshScope, refreshLabel, ...props
}, ref) {
  const { user } = useAuth();
  const scope = `${user?.id ?? 0}:${refreshScope}`;
  const state = useExplicitRefresh(onRefresh, scope, refreshLabel);
  return <RefreshScrollSurface {...props} state={state} label={refreshLabel} scope={scope} ref={ref} />;
});
export default RefreshScrollView;
