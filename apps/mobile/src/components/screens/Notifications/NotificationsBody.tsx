import { isAccessRevokedError } from '@/lib/apiError';
import RefreshFlatList from '@/components/refresh/RefreshFlatList';
import RefreshScrollView from '@/components/refresh/RefreshScrollView';
/**
 * NotificationsBody — chrome-free notification content.
 *
 * Renders everything below the TopNav: the filter tab bar and the list /
 * loading / error / empty states. Presentational — all data and handlers arrive
 * via props (the shape of {@link UseNotificationsScreenResult}) so the body can
 * be composed inside the Social hub's Notifications tab (`NotificationsTab`)
 * without re-fetching or duplicating layout.
 *
 * The "Mark all read" affordance stays in the hub's TopNav (chrome), published
 * by `NotificationsTab` via the shared header-action slot — not here.
 *
 * Wireframe ref: notifications.html
 */

import React, { useEffect, useRef } from 'react';
import { View, FlatList, } from 'react-native';
import { hapticLight } from '@/utils/haptics';
import TabView from '@/components/ui/TabView';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import AppText from '@/components/ui/AppText';
import NotificationItem from './NotificationItem';
import NotificationsSkeleton from './NotificationsSkeleton';
import NotificationsErrorState from './NotificationsErrorState';
import type {
  NotificationFilter,
  UseNotificationsScreenResult,
} from './useNotificationsScreen';
import type { Notification } from '@beach-kings/shared';

// ---------------------------------------------------------------------------
// Filter tab bar
// ---------------------------------------------------------------------------

const FILTER_TABS: Array<{ key: NotificationFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'friends', label: 'Friends' },
  { key: 'games', label: 'Games' },
  { key: 'leagues', label: 'Leagues' },
];

interface NotificationsTabsProps {
  readonly activeFilter: NotificationFilter;
  readonly unreadCount: number;
  readonly onFilterPress: (filter: NotificationFilter) => void;
}

function NotificationsTabs({
  activeFilter,
  unreadCount,
  onFilterPress,
}: NotificationsTabsProps): React.ReactNode {
  return (
    <TabView<NotificationFilter>
      testID="notifications-filter-tabs"
      items={FILTER_TABS.map(({ key, label }) => ({
        value: key,
        label,
        badge:
          key === 'all' && unreadCount > 0
            ? unreadCount > 9 ? '9+' : String(unreadCount)
            : undefined,
        testID: `filter-tab-${key}`,
      }))}
      value={activeFilter}
      onValueChange={(value) => {
        void hapticLight();
        onFilterPress(value);
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function NotificationsEmptyState({
  filter,
}: {
  filter: NotificationFilter;
}): React.ReactNode {
  const message =
    filter === 'all'
      ? "You're all caught up! No notifications yet."
      : `No ${filter} notifications.`;

  return (
    <EmptyState
      testID="notifications-empty-state"
      title="No Notifications"
      description={message}
    />
  );
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

export type NotificationsBodyProps = UseNotificationsScreenResult & {
  readonly scrollRequest?: number;
};

export default function NotificationsBody({
  notifications,
  isLoading,
  error,
  isRefreshing,
  activeFilter,
  setActiveFilter,
  unreadCount,
  onRefresh,
  onRetry,
  onNotificationPress,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  markAllError,
  onRetryMarkAll,
  scrollRequest = 0,
}: NotificationsBodyProps): React.ReactNode {
  const listRef = useRef<FlatList<Notification>>(null);

  useEffect(() => {
    if (scrollRequest > 0) {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
  }, [scrollRequest]);

  const renderContent = (): React.ReactNode => {
    if (isLoading && !isRefreshing) {
      return <NotificationsSkeleton count={6} />;
    }
    if (error != null && (notifications.length === 0 || isAccessRevokedError(error))) {
      return <NotificationsErrorState onRetry={onRetry} />;
    }
    if (notifications.length === 0) {
      return (
        <RefreshScrollView testID="notifications-empty-scroll" contentContainerStyle={{ flexGrow: 1 }}
          onRefresh={onRefresh} refreshScope={activeFilter} refreshLabel="notifications">
          <NotificationsEmptyState filter={activeFilter} />
        </RefreshScrollView>
      );
    }

    return (
      <RefreshFlatList<Notification>
        ref={listRef}
        testID="notifications-list"
        data={notifications}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <NotificationItem
            notification={item}
            onPress={onNotificationPress}
            onAcceptFriendRequest={onAcceptFriendRequest}
            onDeclineFriendRequest={onDeclineFriendRequest}
          />
        )}
        onRefresh={onRefresh}
        refreshLabel="notifications"
        refreshScope={activeFilter}
      />
    );
  };

  return (
    <View testID="notifications-screen" className="flex-1">
      <NotificationsTabs
        activeFilter={activeFilter}
        unreadCount={unreadCount}
        onFilterPress={setActiveFilter}
      />

      {markAllError != null && (
        <View
          testID="mark-all-read-error"
          accessibilityRole="alert"
          className="px-lg py-sm bg-surface border-b border-divider"
        >
          <AppText className="text-[13px] text-danger mb-sm">{markAllError}</AppText>
          <Button
            testID="mark-all-read-retry"
            title="Retry"
            variant="outline"
            onPress={onRetryMarkAll}
          />
        </View>
      )}

      {renderContent()}
    </View>
  );
}
