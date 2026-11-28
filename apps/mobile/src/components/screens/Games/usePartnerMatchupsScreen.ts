import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { statsQueries, type MyStatsFilters } from '@/features/stats';

export function usePartnerMatchupsScreen(partnerId: number, filters: MyStatsFilters) {
  const { user } = useAuth();
  return useQuery(statsQueries.partner(user?.id ?? 0, partnerId, filters));
}
