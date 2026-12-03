import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useSyncStatus } from '@core/hooks/useApp';

export function SyncBadge() {
  const sync = useSyncStatus();
  const offline = !sync.online;
  const pending = sync.pendingOutbox;

  return (
    <span
      className={`online-pill ${offline ? 'online-pill--offline' : ''}`}
      title={
        offline
          ? 'Sin internet. Los datos se guardan localmente.'
          : sync.configured
            ? pending > 0
              ? `${pending} cambios esperando sincronización`
              : 'Datos sincronizados'
            : 'Modo local: configura la sincronización en Ajustes'
      }
    >
      {offline ? <WifiOff size={13} /> : <Wifi size={13} />}
      <span className="online-pill__text">
        {offline
          ? 'Sin internet'
          : sync.syncing
            ? 'Sincronizando'
            : pending > 0
              ? `${pending} pendientes`
              : sync.configured
                ? 'Al día'
                : 'Local'}
      </span>
      {sync.syncing ? <RefreshCw size={12} className="spinner" /> : null}
    </span>
  );
}
