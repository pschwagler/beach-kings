export function matchupPeriodLabel(days: number | null): string {
  if (days == null) return 'All time';
  return days === 365 ? 'Past year' : `Past ${days} days`;
}
