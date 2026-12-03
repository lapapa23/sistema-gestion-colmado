import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { db, getBusiness, getSetting, hasBusiness } from '@core/database/db';
import {
  clearSession,
  getSession,
  isSessionExpired,
  lockSession,
  touchSession,
  unlockSession,
  type Session,
} from '@core/security/session';
import {
  login as loginService,
  logout as logoutService,
  verifyUnlockPassword,
  verifyUnlockPin,
} from '@modules/auth/auth.service';
import type { Business, User } from '@shared/models/types';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  business: Business | null;
  loading: boolean;
  locked: boolean;
  login: (username: string, password: string) => Promise<{ mustChangePassword: boolean }>;
  logout: () => Promise<void>;
  lock: () => void;
  unlock: (mode: 'pin' | 'password', secret: string) => Promise<boolean>;
  refreshUser: () => Promise<void>;
  refreshBusiness: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const lastActivity = useRef(Date.now());
  const lastPersist = useRef(0);
  const idleMinutes = useRef(15);

  const doLock = useCallback(() => {
    const current = getSession();
    if (!current || current.locked) return;
    const next = lockSession();
    if (next) setSession(next);
    setLocked(true);
  }, []);

  const refreshBusiness = useCallback(async () => {
    setBusiness((await getBusiness()) ?? null);
  }, []);

  const refreshUser = useCallback(async () => {
    const current = getSession();
    if (!current || isSessionExpired(current)) {
      clearSession();
      setUser(null);
      setSession(null);
      return;
    }
    const fresh = await db.users.get(current.userId);
    if (!fresh || !fresh.active || fresh.deleted) {
      clearSession();
      setUser(null);
      setSession(null);
      return;
    }
    setUser(fresh);
    setSession(current);
  }, []);

  const initialize = useCallback(async () => {
    setLoading(true);
    try {
      const exists = await hasBusiness();
      if (!exists) {
        setUser(null);
        setSession(null);
        setBusiness(null);
        return;
      }
      setBusiness((await getBusiness()) ?? null);
      const current = getSession();
      if (!current || isSessionExpired(current)) {
        clearSession();
        setUser(null);
        setSession(null);
        return;
      }
      const fresh = await db.users.get(current.userId);
      if (!fresh || !fresh.active || fresh.deleted) {
        clearSession();
        setUser(null);
        setSession(null);
        return;
      }
      idleMinutes.current = await getSetting('security.idleMinutes', 15);
      const last = new Date(current.lastActivityAt).getTime();
      lastActivity.current = Number.isFinite(last) ? last : Date.now();
      lastPersist.current = Date.now();
      setUser(fresh);
      setSession(current);
      setLocked(current.locked);

      if (!current.locked && Date.now() - lastActivity.current >= idleMinutes.current * 60000) {
        doLock();
      }
    } finally {
      setLoading(false);
    }
  }, [doLock]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (!user || locked) return;

    const markActivity = () => {
      lastActivity.current = Date.now();
      if (Date.now() - lastPersist.current > 60000) {
        lastPersist.current = Date.now();
        touchSession();
      }
    };

    const checkIdle = async () => {
      const current = getSession();
      if (!current || isSessionExpired(current)) {
        clearSession();
        setUser(null);
        setSession(null);
        return;
      }
      const freshIdle = await getSetting('security.idleMinutes', 15);
      idleMinutes.current = freshIdle;
      if (Date.now() - lastActivity.current >= freshIdle * 60000) {
        doLock();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void checkIdle();
    };

    window.addEventListener('pointerdown', markActivity, { passive: true });
    window.addEventListener('keydown', markActivity);
    window.addEventListener('touchstart', markActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(() => void checkIdle(), 15000);

    return () => {
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      window.removeEventListener('touchstart', markActivity);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [user, locked, doLock]);

  const login = useCallback(async (username: string, password: string) => {
    const result = await loginService(username, password);
    setUser(result.user);
    setSession(result.session);
    setLocked(false);
    lastActivity.current = Date.now();
    lastPersist.current = Date.now();
    idleMinutes.current = await getSetting('security.idleMinutes', 15);
    setBusiness((await getBusiness()) ?? null);
    return { mustChangePassword: result.mustChangePassword };
  }, []);

  const logout = useCallback(async () => {
    await logoutService(user);
    setUser(null);
    setSession(null);
    setLocked(false);
  }, [user]);

  const lock = useCallback(() => {
    doLock();
  }, [doLock]);

  const unlock = useCallback(
    async (mode: 'pin' | 'password', secret: string) => {
      const current = getSession();
      if (!current || !user || current.userId !== user.id || isSessionExpired(current)) {
        clearSession();
        setUser(null);
        setSession(null);
        return false;
      }

      const fresh = await db.users.get(current.userId);
      if (!fresh || !fresh.active || fresh.deleted) {
        clearSession();
        setUser(null);
        setSession(null);
        return false;
      }

      const valid =
        mode === 'pin'
          ? await verifyUnlockPin(fresh.id, secret)
          : await verifyUnlockPassword(fresh.id, secret);
      if (!valid) return false;

      const next = unlockSession();
      if (!next) {
        clearSession();
        setUser(null);
        setSession(null);
        return false;
      }
      setUser(fresh);
      setSession(next);
      setLocked(false);
      lastActivity.current = Date.now();
      lastPersist.current = Date.now();
      return true;
    },
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      session,
      business,
      loading,
      locked,
      login,
      logout,
      lock,
      unlock,
      refreshUser,
      refreshBusiness,
    }),
    [
      user,
      session,
      business,
      loading,
      locked,
      login,
      logout,
      lock,
      unlock,
      refreshUser,
      refreshBusiness,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return context;
}
