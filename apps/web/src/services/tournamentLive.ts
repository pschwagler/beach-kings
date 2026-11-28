export { acceptTournamentSnapshot } from '@beach-kings/shared';

/** Resolve the same backend used by HTTP, including locally proxied preview environments. */
export async function publicTournamentSocketUrl(id: number): Promise<string> {
  let origin = process.env.NEXT_PUBLIC_API_URL || window.location.origin;
  if (process.env.NODE_ENV === 'development' || !process.env.NEXT_PUBLIC_API_URL) {
    try {
      const response = await fetch('/api/backend-url');
      if (response.ok) {
        const config = await response.json();
        if (typeof config.url === 'string') origin = config.url;
      }
    } catch { /* HTTP polling remains available when streaming cannot connect. */ }
  }
  const url = new URL(`/api/tournaments/${id}/live`, origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}
