import React, { forwardRef } from 'react';
import { FlatList, View, type FlatListProps } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useExplicitRefresh } from './useExplicitRefresh';
import { useRefreshGesture } from './useRefreshGesture';
import { RefreshAccessibilityAction, RefreshOverlay } from './RefreshFeedback';
import type { RefreshProps } from './RefreshScrollView';

type Props<T> = Omit<FlatListProps<T>, 'onRefresh'> & RefreshProps;

function RefreshFlatListController<T>({ onRefresh, refreshScope = '', refreshLabel = 'content', forwardedRef, ...props }: Props<T> & {
  onRefresh: NonNullable<RefreshProps['onRefresh']>;
  forwardedRef: React.ForwardedRef<FlatList<T>>;
}) {
  const { user } = useAuth();
  const scope = `${user?.id ?? 0}:${refreshScope}`;
  const state = useExplicitRefresh(onRefresh, scope, refreshLabel);
  const { scrollProps, pull } = useRefreshGesture(props, state.refreshing, state.onRefresh, scope);
  return <View className="flex-1">
    <RefreshAccessibilityAction state={state} label={refreshLabel} />
    <FlatList {...props} {...scrollProps} ref={forwardedRef} refreshing={undefined} onRefresh={undefined} />
    <RefreshOverlay state={state} pull={pull} />
  </View>;
}
function RefreshFlatListInner<T>(props: Props<T>, ref: React.ForwardedRef<FlatList<T>>) {
  // League Chat deliberately has no refresh behavior, extra chrome, or hooks.
  const { onRefresh, refreshLabel, refreshScope, ...listProps } = props;
  if (!onRefresh) return <FlatList {...listProps} ref={ref} />;
  return <RefreshFlatListController {...listProps} onRefresh={onRefresh} refreshLabel={refreshLabel} refreshScope={refreshScope} forwardedRef={ref} />;
}
export default forwardRef(RefreshFlatListInner) as <T>(props: Props<T> & { ref?: React.ForwardedRef<FlatList<T>> }) => React.ReactElement;
