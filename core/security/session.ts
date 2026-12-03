import { SESSION_HOURS } from '@core/config/app.config';
import { newToken } from '@core/utils/id';

export interface Session {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  lastActivityAt: string;
  locked: boolean;
}

const STORAGE_KEY = 'colmado.session.v1';

let memorySession: string | null = null;

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  const store = storage();
  if (store) return store.getItem(STORAGE_KEY);
  return memorySession;
}

function writeRaw(value: string | null): void {
  const store = storage();
  if (store) {
    if (value === null) store.removeItem(STORAGE_KEY);
    else store.setItem(STORAGE_KEY, value);
    return;
  }
  memorySession = value;
}

export function createSession(userId: string): Session {
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_HOURS * 60 * 60 * 1000);
  const session: Session = {
    token: newToken(),
    userId,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    lastActivityAt: now.toISOString(),
    locked: false,
  };
  writeRaw(JSON.stringify(session));
  return session;
}

export function getSession(): Session | null {
  const raw = readRaw();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.token || !parsed.userId || !parsed.expiresAt) return null;
    return {
      token: parsed.token,
      userId: parsed.userId,
      createdAt: parsed.createdAt ?? new Date().toISOString(),
      expiresAt: parsed.expiresAt,
      lastActivityAt: parsed.lastActivityAt ?? parsed.createdAt ?? new Date().toISOString(),
      locked: Boolean(parsed.locked),
    };
  } catch {
    return null;
  }
}

export function updateSession(patch: Partial<Session>): Session | null {
  const current = getSession();
  if (!current) return null;
  const next = { ...current, ...patch };
  writeRaw(JSON.stringify(next));
  return next;
}

export function clearSession(): void {
  writeRaw(null);
}

export function touchSession(): Session | null {
  const current = getSession();
  if (!current) return null;
  if (isSessionExpired(current)) {
    clearSession();
    return null;
  }
  if (current.locked) return current;
  return updateSession({ lastActivityAt: new Date().toISOString() });
}

export function lockSession(): Session | null {
  return updateSession({ locked: true });
}

export function unlockSession(): Session | null {
  const current = getSession();
  if (!current || isSessionExpired(current)) {
    clearSession();
    return null;
  }
  return updateSession({
    locked: false,
    lastActivityAt: new Date().toISOString(),
  });
}

export function isSessionExpired(session: Session, now = new Date()): boolean {
  return new Date(session.expiresAt).getTime() <= now.getTime();
}

export function isSessionIdle(session: Session, idleMinutes: number, now = new Date()): boolean {
  const last = new Date(session.lastActivityAt).getTime();
  return now.getTime() - last >= idleMinutes * 60 * 1000;
}

export function resetSessionStorageForTests(): void {
  memorySession = null;
  const store = storage();
  if (store) store.removeItem(STORAGE_KEY);
}
