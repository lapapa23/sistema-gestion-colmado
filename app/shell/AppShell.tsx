import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronRight,
  ClipboardList,
  LogOut,
  Lock,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '@modules/auth/AuthProvider';
import { can, ROLE_LABELS } from '@core/security/permissions';
import { useOnlineStatus, useSyncStatus } from '@core/hooks/useApp';
import { startSyncLoop } from '@core/sync/sync-engine';
import { relativeTime } from '@core/utils/date';
import { useToast } from '@shared/components/ToastProvider';
import { Avatar } from '@shared/components/Avatar';
import { SyncBadge } from '@shared/components/SyncBadge';
import { ThemeToggle } from '@shared/components/ThemeToggle';
import { ThreeCoinWidget } from '@shared/components/ThreeCoinWidget';
import { findPageTitle, MOBILE_NAV, NAV_GROUPS } from './nav';

function SyncCard() {
  const sync = useSyncStatus();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const handleSync = async () => {
    setBusy(true);
    try {
      const result = await sync.sync();
      if (result.ok) toast.success(result.message);
      else toast.warning(result.message);
    } finally {
      setBusy(false);
    }
  };

  const dot = !sync.online ? 'offline' : sync.pendingOutbox > 0 ? 'pending' : 'ok';
  const title = !sync.configured
    ? 'Solo local'
    : !sync.online
      ? 'Sin conexión'
      : sync.syncing
        ? 'Sincronizando'
        : 'Sincronizado';

  return (
    <div className="sync-card">
      <div className="sync-card__top">
        <span className="sync-card__title">
          <span
            className={clsx(
              'sync-card__dot',
              dot === 'offline' && 'sync-card__dot--offline',
              dot === 'pending' && 'sync-card__dot--pending',
            )}
          />
          {title}
        </span>
        {sync.pendingOutbox > 0 ? (
          <span className="badge badge--warning">{sync.pendingOutbox}</span>
        ) : null}
      </div>
      <div className="sync-card__meta">
        {!sync.configured
          ? 'Los datos viven en este dispositivo.'
          : sync.lastSyncAt
            ? `Última: ${relativeTime(sync.lastSyncAt)}`
            : 'Aún no se ha sincronizado.'}
      </div>
      {sync.configured ? (
        <button
          type="button"
          className="sync-card__button"
          onClick={() => void handleSync()}
          disabled={busy || !sync.online}
        >
          <RefreshCw size={11} style={{ display: 'inline', marginRight: 4 }} />
          {busy ? 'Sincronizando...' : 'Sincronizar ahora'}
        </button>
      ) : (
        <Link to="/ajustes" className="sync-card__button" style={{ display: 'block', textAlign: 'center' }}>
          Configurar
        </Link>
      )}
    </div>
  );
}

export function AppShell() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const cleanup = startSyncLoop();
    return cleanup;
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  if (!auth.user || !auth.business) return null;

  const user = auth.user;
  const business = auth.business;

  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        item.permissions.length === 0 ||
        item.permissions.some((permission) => can(user, permission)),
    ),
  })).filter((group) => group.items.length > 0);

  const mobileItems = MOBILE_NAV.filter(
    (item) =>
      item.permissions.length === 0 ||
      item.permissions.some((permission) => can(user, permission)),
  );

  const pageTitle = findPageTitle(location.pathname);

  const handleLogout = async () => {
    await auth.logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand__mark">C</span>
          <span className="brand__text">
            <span className="brand__name">{business.name}</span>
            <span className="brand__tag">Colmado · v0.1</span>
          </span>
        </Link>

        <nav className="sidebar__nav" aria-label="Navegación principal">
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-label">{group.label}</span>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      clsx('nav-link', isActive && 'nav-link--active')
                    }
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                    {item.to === '/fiados' ? <ChevronRight size={13} style={{ marginLeft: 'auto', opacity: 0.4 }} /> : null}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar__footer">
          <SyncCard />
          <div className="user-chip">
            <Avatar name={user.name} />
            <div className="user-chip__main">
              <div className="user-chip__name">{user.name}</div>
              <div className="user-chip__role">{ROLE_LABELS[user.role]}</div>
            </div>
            <ShieldCheck size={15} style={{ color: 'var(--text-3)' }} />
          </div>
        </div>
      </aside>

      <div className="main-shell">
        {!online ? (
          <div className="offline-banner" role="status">
            <WifiOff size={15} />
            Sin conexión. Puedes seguir vendiendo; todo se guarda en este dispositivo.
          </div>
        ) : null}

        <header className="topbar">
          <div className="topbar__left">
            <div className="mobile-brand">
              <span className="mobile-brand__mark">C</span>
              <span className="brand__name" style={{ maxWidth: 150 }}>
                {business.name}
              </span>
            </div>
            <div className="topbar__breadcrumb">
              <span>Colmado</span>
              <ChevronRight size={13} />
              <strong>{pageTitle}</strong>
            </div>
          </div>

          <div className="topbar__right">
            <ThreeCoinWidget
              size={30}
              className="coin-canvas-wrap topbar-coin"
              onClick={() => navigate('/')}
            />
            <SyncBadge />
            <ThemeToggle />
            <span className="topbar__divider" />
            <div className="dropdown" ref={menuRef}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMenuOpen((current) => !current)}
                aria-label="Menú de usuario"
                aria-expanded={menuOpen}
              >
                <Avatar name={user.name} />
              </button>
              {menuOpen ? (
                <div className="dropdown__menu">
                  <div style={{ padding: '8px 11px 10px' }}>
                    <div className="user-chip__name">{user.name}</div>
                    <div className="user-chip__role">
                      {ROLE_LABELS[user.role]} · @{user.username}
                    </div>
                  </div>
                  <div className="dropdown__separator" />
                  <div className="mobile-nav-extras">
                    {can(user, 'sales.history') ? (
                      <Link to="/historial" className="dropdown__item">
                        <ClipboardList size={16} /> Historial de ventas
                      </Link>
                    ) : null}
                    {can(user, 'reports.view') ? (
                      <Link to="/reportes" className="dropdown__item">
                        <BarChart3 size={16} /> Reportes
                      </Link>
                    ) : null}
                    {can(user, 'audit.view') ? (
                      <Link to="/auditoria" className="dropdown__item">
                        <ScrollText size={16} /> Auditoría
                      </Link>
                    ) : null}
                    <div className="dropdown__separator" />
                  </div>
                  <Link to="/ajustes" className="dropdown__item">
                    <Settings size={16} /> Mi cuenta y ajustes
                  </Link>
                  <button type="button" className="dropdown__item" onClick={() => auth.lock()}>
                    <Lock size={16} /> Bloquear pantalla
                  </button>
                  <div className="dropdown__separator" />
                  <button
                    type="button"
                    className="dropdown__item dropdown__item--danger"
                    onClick={() => void handleLogout()}
                  >
                    <LogOut size={16} /> Cerrar sesión
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="main">
          <div key={location.pathname} className="page">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Navegación móvil">
        <div className="bottom-nav__inner">
          {mobileItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  clsx(
                    'bottom-nav__link',
                    isActive && 'bottom-nav__link--active',
                    item.primary && 'bottom-nav__link--primary',
                  )
                }
              >
                <span className="bottom-nav__icon">
                  <Icon size={20} />
                </span>
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
