export function matchupRouteInteger(value: unknown, minimum = 1): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= minimum ? numeric : null;
}

export function matchupRouteDays(value: unknown): number | null {
  const days = matchupRouteInteger(value);
  return days != null && days <= 3650 ? days : null;
}
