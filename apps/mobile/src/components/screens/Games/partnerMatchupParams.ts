export function matchupRouteInteger(value: string | undefined, minimum = 1): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= minimum ? numeric : null;
}

export function matchupPeriodLabel(days: number | null): string {
  if (days == null) return 'All time';
  return days === 365 ? 'Past year' : `Past ${days} days`;
}
