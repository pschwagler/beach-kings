import { useCallback, useEffect, useRef, useState } from 'react';
import { getItem, setItem, removeItem } from '@/utils/storage';

const storageKey = 'beachleague.auth.pendingEmail.v1';
const lifetime = 10 * 60 * 1000;

type Binding = {
  email: string;
  key: string;
  intent: 'login' | 'signup';
  invite: string | null;
};
type Pending = Binding & { expires: number };

// A link only works with the request stored on this device. Neither the
// password nor the emailed proof is stored. Serialize writes across resends.
let writes = Promise.resolve();
export function usePendingEmail() {
  const [pending, setPending] = useState<Pending | null>(null);
  const generation = useRef(0);
  const remember = useCallback((binding: Binding | null) => {
    generation.current++;
    const next = binding && { ...binding, expires: Date.now() + lifetime };
    setPending(next);
    writes = writes.then(() => next
      ? setItem(storageKey, JSON.stringify(next))
      : removeItem(storageKey)).catch(() => { /* In-memory verification remains available. */ });
  }, []);

  useEffect(() => {
    let active = true;
    void writes.then(() => getItem(storageKey)).then(raw => {
      if (!active || !raw || generation.current) return;
      const saved: Pending = JSON.parse(raw);
      if (saved.expires > Date.now() && saved.expires <= Date.now() + lifetime &&
          typeof saved.email === 'string' && /^[A-Za-z0-9_-]{43}$/.test(saved.key) &&
          (saved.intent === 'login' || saved.intent === 'signup') &&
          (saved.invite === null || /^[A-Za-z0-9_-]{1,64}$/.test(saved.invite))) {
        setPending(saved);
      } else {
        remember(null);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [remember]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => remember(null), Math.max(0, pending.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, remember]);
  return { pending, remember };
}
