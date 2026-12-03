import { useEffect, useRef, useState } from 'react';
import { db } from '@core/database/db';
import { getSyncStatus, syncNow, type SyncStatus } from '@core/sync/sync-engine';
import { useLiveQuery } from 'dexie-react-hooks';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}

export function useSyncStatus(): SyncStatus & {
  pendingOutbox: number;
  refresh: () => Promise<void>;
  sync: () => Promise<{ ok: boolean; message: string; pushed: number; pulled: number }>;
} {
  const pendingOutbox = useLiveQuery(() => db.outbox.count(), [], 0) ?? 0;
  const [status, setStatus] = useState<SyncStatus>({
    configured: false,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending: 0,
    syncing: false,
  });

  const refresh = async () => {
    const next = await getSyncStatus();
    setStatus(next);
  };

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 8000);
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<SyncStatus>).detail;
      if (detail) setStatus(detail);
    };
    window.addEventListener('colmado:sync-status', handler);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('colmado:sync-status', handler);
    };
  }, []);

  return {
    ...status,
    pending: pendingOutbox,
    pendingOutbox,
    refresh,
    sync: async () => {
      const result = await syncNow();
      await refresh();
      return result;
    },
  };
}

export function useAnimatedNumber(value: number, duration = 650): number {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const displayRef = useRef(value);
  const frameRef = useRef<number | null>(null);

  displayRef.current = display;

  useEffect(() => {
    const reduce =
      document.documentElement.dataset.motion === 'reduced' ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduce) {
      setDisplay(value);
      fromRef.current = value;
      return;
    }

    const from = fromRef.current;
    const start = performance.now();
    if (frameRef.current) cancelAnimationFrame(frameRef.current);

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = from + (value - from) * eased;
      setDisplay(current);
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
      }
    };
    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      fromRef.current = displayRef.current;
    };
  }, [value, duration]);

  return display;
}

export function useInstallPrompt(): {
  canInstall: boolean;
  installed: boolean;
  promptInstall: () => Promise<void>;
  isIos: boolean;
} {
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(display-mode: standalone)').matches;
  });
  const promptRef = useRef<{ prompt: () => Promise<void>; userChoice: Promise<unknown> } | null>(
    null,
  );

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      promptRef.current = event as unknown as {
        prompt: () => Promise<void>;
        userChoice: Promise<unknown>;
      };
      setCanInstall(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    const installedHandler = () => {
      setInstalled(true);
      setCanInstall(false);
    };
    window.addEventListener('appinstalled', installedHandler);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
    };
  }, []);

  return {
    canInstall,
    installed,
    isIos:
      typeof navigator !== 'undefined' &&
      /iphone|ipad|ipod/i.test(navigator.userAgent) &&
      !/crios|fxios/i.test(navigator.userAgent),
    promptInstall: async () => {
      await promptRef.current?.prompt();
      setCanInstall(false);
    },
  };
}
