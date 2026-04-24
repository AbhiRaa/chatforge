const PREFIX = 'cf_';

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`${PREFIX}${key}`);
    } catch {
      return null;
    }
  },

  set(key: string, value: string): void {
    try {
      localStorage.setItem(`${PREFIX}${key}`, value);
    } catch {
      // localStorage unavailable or full — silently fail
    }
  },

  remove(key: string): void {
    try {
      localStorage.removeItem(`${PREFIX}${key}`);
    } catch {
      // noop
    }
  },
};

/**
 * Session-scoped twin of `storage` backed by `sessionStorage`. Used for
 * per-tab idempotency where the value should reset naturally on tab close —
 * e.g., "has this browser session already been reported to the visit
 * beacon?". Same `cf_` prefix as `storage`, same try/catch safety so a
 * disabled or full sessionStorage never throws.
 */
export const sessionStore = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(`${PREFIX}${key}`);
    } catch {
      return null;
    }
  },

  set(key: string, value: string): void {
    try {
      sessionStorage.setItem(`${PREFIX}${key}`, value);
    } catch {
      // sessionStorage unavailable or full — silently fail
    }
  },
};

export function generateVisitorId(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateVisitorId(): string {
  let id = storage.get('visitor_id');
  if (!id) {
    id = generateVisitorId();
    storage.set('visitor_id', id);
  }
  return id;
}

export function getOrCreateSessionId(): string {
  let id = storage.get('session_id');
  if (!id) {
    id = crypto.randomUUID();
    storage.set('session_id', id);
  }
  return id;
}
