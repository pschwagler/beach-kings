import api from './api';

const key = 'beach_email_request';
export type PendingEmail = { email: string; browser_key: string; destination: string; expires: number };

export function invitePath(path: string) {
  return /^\/invite\/[A-Za-z0-9_-]+$/.test(path);
}

export async function requestEmail(email: string, eligibility?: string, name?: string) {
  const { data } = await api.post('/api/auth/passwordless/request', {
    email, eligibility_token: eligibility || undefined, full_name: name,
  });
  const path = window.location.pathname;
  const pending: PendingEmail = {
    email, browser_key: data.browser_key, destination: invitePath(path) ? path : '/home',
    expires: Date.now() + 600000,
  };
  try { localStorage.setItem(key, JSON.stringify(pending)); } catch { /* Code still works in memory. */ }
  return pending;
}

export function readPending(): PendingEmail | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.expires > Date.now() && typeof saved.destination === 'string' &&
        typeof saved.email === 'string' && typeof saved.browser_key === 'string' &&
        (saved.destination === '/home' || invitePath(saved.destination))) return saved;
    localStorage.removeItem(key);
  } catch { /* The original tab can still use its code. */ }
  return null;
}

export function clearPending(pending: PendingEmail) {
  try {
    if (readPending()?.browser_key === pending.browser_key) localStorage.removeItem(key);
  } catch { /* Storage can be unavailable in embedded browsers. */ }
}
