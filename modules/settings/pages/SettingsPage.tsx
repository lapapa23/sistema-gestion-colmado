import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Building2,
  Check,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Store,
  UserCog,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { useTheme, type ThemePreference } from '@core/theme/ThemeProvider';
import {
  changeOwnPassword,
  createUser,
  listUsers,
  removeOwnPin,
  resetUserPassword,
  setOwnPin,
  setIdleMinutes,
  updateUser,
} from '@modules/auth/auth.service';
import {
  configureSync,
  disableSync,
  getSecuritySettings,
  getSyncSettings,
  runSyncTest,
  updateBusiness,
  updateDeviceCode,
} from '@modules/settings/settings.service';
import { can, canManageRole, ROLE_LABELS } from '@core/security/permissions';
import { toUserMessage } from '@core/errors';
import { useSyncStatus } from '@core/hooks/useApp';
import { formatDateTime, relativeTime } from '@core/utils/date';
import { PageHeader } from '@shared/components/PageHeader';
import { Button } from '@shared/components/Button';
import { Badge } from '@shared/components/Badge';
import { Avatar } from '@shared/components/Avatar';
import { Modal } from '@shared/components/Modal';
import { FormField } from '@shared/components/FormField';
import { ConfirmDialog } from '@shared/components/ConfirmDialog';
import { useToast } from '@shared/components/ToastProvider';
import type { Role, User } from '@shared/models/types';

type SectionId = 'business' | 'users' | 'security' | 'sync' | 'appearance';

const SECTIONS: Array<{
  id: SectionId;
  label: string;
  icon: typeof Store;
  permission?: 'settings.manage' | 'users.manage';
}> = [
  { id: 'business', label: 'Negocio', icon: Store, permission: 'settings.manage' },
  { id: 'users', label: 'Usuarios', icon: Users, permission: 'users.manage' },
  { id: 'security', label: 'Seguridad', icon: ShieldCheck },
  { id: 'sync', label: 'Sincronización', icon: Cloud, permission: 'settings.manage' },
  { id: 'appearance', label: 'Apariencia', icon: Palette },
];

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  hint: string;
  colors: [string, string, string];
}> = [
  {
    id: 'light',
    label: 'Claro',
    hint: 'Para locales con buena luz',
    colors: ['#f4f7f5', '#ffffff', '#0f7a5a'],
  },
  {
    id: 'dark',
    label: 'Oscuro',
    hint: 'Descansa la vista de noche',
    colors: ['#0a120e', '#111c16', '#54dca5'],
  },
  {
    id: 'system',
    label: 'Sistema',
    hint: 'Sigue al teléfono o PC',
    colors: ['#f4f7f5', '#0a120e', '#0f7a5a'],
  },
];

export function SettingsPage() {
  const auth = useAuth();
  const theme = useTheme();
  const toast = useToast();
  const sync = useSyncStatus();

  const user = auth.user;
  const business = auth.business;

  const sections = SECTIONS.filter((section) => !section.permission || (user && can(user, section.permission)));

  const [section, setSection] = useState<SectionId>(sections[0]?.id ?? 'security');
  const [saving, setSaving] = useState(false);

  const [businessForm, setBusinessForm] = useState({
    name: business?.name ?? '',
    slogan: business?.slogan ?? '',
    address: business?.address ?? '',
    phone: business?.phone ?? '',
  });
  const [deviceCode, setDeviceCode] = useState('C1');
  const [idleMinutes, setIdleValue] = useState(15);

  const [syncUrl, setSyncUrl] = useState('');
  const [syncToken, setSyncToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [hasToken, setHasToken] = useState(false);

  const users = useLiveQuery(() => listUsers(), [], [] as User[]);

  const [userModal, setUserModal] = useState<'create' | 'edit' | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [userForm, setUserForm] = useState({
    name: '',
    username: '',
    password: '',
    role: 'cashier' as Role,
    active: true,
  });

  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [pinModal, setPinModal] = useState(false);
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinRemoving, setPinRemoving] = useState(false);

  const [passwordModal, setPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newOwnPassword, setNewOwnPassword] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [security, syncSettings] = await Promise.all([
        getSecuritySettings(),
        getSyncSettings(),
      ]);
      if (!alive) return;
      setDeviceCode(security.deviceCode);
      setIdleValue(security.idleMinutes);
      setSyncUrl(syncSettings.url);
      setHasToken(syncSettings.hasToken);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (business) {
      setBusinessForm({
        name: business.name,
        slogan: business.slogan ?? '',
        address: business.address ?? '',
        phone: business.phone ?? '',
      });
    }
  }, [business]);

  if (!user) return null;

  const visibleSection = sections.some((item) => item.id === section)
    ? section
    : sections[0]?.id ?? 'appearance';

  const saveBusiness = async () => {
    setSaving(true);
    try {
      await updateBusiness(user, businessForm);
      await auth.refreshBusiness();
      toast.success('Datos del negocio guardados.');
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveDevice = async () => {
    setSaving(true);
    try {
      const code = await updateDeviceCode(user, deviceCode);
      setDeviceCode(code);
      toast.success(`Código de caja actualizado a ${code}.`);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveIdle = async (minutes: number) => {
    setSaving(true);
    try {
      await setIdleMinutes(user, minutes);
      setIdleValue(minutes);
      toast.success(`Bloqueo por inactividad: ${minutes} minutos.`);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveSync = async () => {
    setSaving(true);
    try {
      await configureSync(user, syncUrl, syncToken);
      setHasToken(true);
      setSyncToken('');
      toast.success('Sincronización configurada.');
      await sync.refresh();
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const testSync = async () => {
    setSaving(true);
    try {
      const result = await runSyncTest();
      if (result.ok) toast.success(result.message);
      else toast.warning(result.message);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const turnOffSync = async () => {
    setSaving(true);
    try {
      await disableSync(user);
      setSyncUrl('');
      setSyncToken('');
      setHasToken(false);
      toast.success('Sincronización desactivada en este dispositivo.');
      await sync.refresh();
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUserForm({ name: '', username: '', password: '', role: 'cashier', active: true });
    setUserModal('create');
  };

  const openEditUser = (target: User) => {
    setEditingUser(target);
    setUserForm({
      name: target.name,
      username: target.username,
      password: '',
      role: target.role,
      active: target.active,
    });
    setUserModal('edit');
  };

  const saveUser = async () => {
    setSaving(true);
    try {
      if (userModal === 'edit' && editingUser) {
        await updateUser(user, editingUser.id, {
          name: userForm.name,
          role: userForm.role,
          active: userForm.active,
        });
        toast.success('Usuario actualizado.');
      } else {
        await createUser(user, {
          name: userForm.name,
          username: userForm.username,
          role: userForm.role,
          password: userForm.password,
        });
        toast.success('Usuario creado. Debe cambiar la clave al entrar.');
      }
      setUserModal(null);
      setEditingUser(null);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const submitReset = async () => {
    if (!resetTarget) return;
    setSaving(true);
    try {
      await resetUserPassword(user, resetTarget.id, newPassword);
      toast.success('Clave restablecida. El usuario deberá cambiarla.');
      setResetTarget(null);
      setNewPassword('');
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const savePin = async () => {
    if (pin !== pinConfirm) {
      toast.error('Los PIN no coinciden.');
      return;
    }
    setSaving(true);
    try {
      await setOwnPin(user, pin);
      await auth.refreshUser();
      toast.success('PIN de desbloqueo configurado.');
      setPinModal(false);
      setPin('');
      setPinConfirm('');
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const removePin = async () => {
    setSaving(true);
    try {
      await removeOwnPin(user);
      await auth.refreshUser();
      toast.success('PIN eliminado. Usarás tu clave para desbloquear.');
      setPinRemoving(false);
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveOwnPassword = async () => {
    setSaving(true);
    try {
      await changeOwnPassword(user, currentPassword, newOwnPassword);
      await auth.refreshUser();
      toast.success('Clave actualizada.');
      setPasswordModal(false);
      setCurrentPassword('');
      setNewOwnPassword('');
    } catch (caught) {
      toast.error(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const logoutAll = async () => {
    await auth.logout();
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Configuración"
        title="Ajustes"
        subtitle="Tu negocio, tus usuarios, la seguridad y la sincronización."
      />

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Secciones de ajustes">
          {sections.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`settings-nav__item ${visibleSection === item.id ? 'settings-nav__item--active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <Icon size={16} /> {item.label}
              </button>
            );
          })}
          {can(user, 'audit.view') ? (
            <Link to="/auditoria" className="settings-nav__item">
              <ScrollText size={16} /> Auditoría
            </Link>
          ) : null}
        </nav>

        <div className="settings-panel">
          {visibleSection === 'business' ? (
            <>
              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Datos del negocio</h2>
                    <p>Aparecen en los recibos y en el panel.</p>
                  </div>
                  <Button onClick={() => void saveBusiness()} loading={saving}>
                    <Check size={16} /> Guardar
                  </Button>
                </div>
                <div className="form-grid">
                  <FormField label="Nombre del negocio" htmlFor="biz-name" full>
                    <input
                      id="biz-name"
                      className="input"
                      value={businessForm.name}
                      onChange={(event) =>
                        setBusinessForm((current) => ({ ...current, name: event.target.value }))
                      }
                      maxLength={80}
                    />
                  </FormField>
                  <FormField label="Eslogan" htmlFor="biz-slogan" optional>
                    <input
                      id="biz-slogan"
                      className="input"
                      value={businessForm.slogan}
                      onChange={(event) =>
                        setBusinessForm((current) => ({ ...current, slogan: event.target.value }))
                      }
                      maxLength={120}
                      placeholder="Ej. lo que necesitas, aquí está"
                    />
                  </FormField>
                  <FormField label="Teléfono" htmlFor="biz-phone" optional>
                    <input
                      id="biz-phone"
                      className="input"
                      value={businessForm.phone}
                      onChange={(event) =>
                        setBusinessForm((current) => ({ ...current, phone: event.target.value }))
                      }
                      maxLength={20}
                      placeholder="Ej. 809-555-1234"
                    />
                  </FormField>
                  <FormField label="Dirección" htmlFor="biz-address" optional full>
                    <input
                      id="biz-address"
                      className="input"
                      value={businessForm.address}
                      onChange={(event) =>
                        setBusinessForm((current) => ({ ...current, address: event.target.value }))
                      }
                      maxLength={200}
                      placeholder="Ej. Calle Duarte #12, Santiago"
                    />
                  </FormField>
                </div>
              </section>

              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Identidad de esta caja</h2>
                    <p>
                      El código se usa para numerar las ventas y las cajas de este dispositivo
                      (por ejemplo, C1-000001).
                    </p>
                  </div>
                </div>
                <div className="form-grid">
                  <FormField
                    label="Código de dispositivo"
                    htmlFor="device-code"
                    hint="Solo letras y números, hasta 8 caracteres."
                  >
                    <input
                      id="device-code"
                      className="input input--mono"
                      value={deviceCode}
                      onChange={(event) => setDeviceCode(event.target.value.toUpperCase())}
                      maxLength={8}
                    />
                  </FormField>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <Button variant="secondary" onClick={() => void saveDevice()} loading={saving}>
                      <Smartphone size={16} /> Guardar código
                    </Button>
                  </div>
                </div>
                <div className="alert alert--info">
                  <Building2 size={17} />
                  <div className="alert__content">
                    Cada caja debe tener un código distinto para que las ventas no choquen al
                    sincronizar. Ejemplo: C1, C2, ALMACEN.
                  </div>
                </div>
              </section>
            </>
          ) : null}

          {visibleSection === 'users' ? (
            <section className="card settings-section">
              <div className="settings-section__head">
                <div>
                  <h2>Usuarios y roles</h2>
                  <p>
                    El dueño tiene acceso total; el gerente maneja inventario, reportes, caja y
                    empleados; el cajero cobra y fía.
                  </p>
                </div>
                {can(user, 'users.manage') ? (
                  <Button onClick={openCreateUser}>
                    <Plus size={17} /> Nuevo usuario
                  </Button>
                ) : null}
              </div>

              {users.length === 0 ? (
                <p className="muted-soft">Cargando usuarios...</p>
              ) : (
                <div>
                  {users.map((item) => (
                    <div className="user-row" key={item.id}>
                      <Avatar name={item.name} />
                      <div className="user-row__main">
                        <div className="user-row__name">
                          {item.name}
                          {item.id === user.id ? ' (tú)' : ''}
                        </div>
                        <div className="user-row__meta">
                          @{item.username} · {ROLE_LABELS[item.role]} ·{' '}
                          {item.lastLoginAt ? `último acceso ${relativeTime(item.lastLoginAt)}` : 'sin acceso'}
                        </div>
                      </div>
                      <Badge tone={item.active ? 'success' : 'neutral'}>
                        {item.active ? 'Activo' : 'Inactivo'}
                      </Badge>
                      <div className="user-row__actions">
                        {can(user, 'users.manage') ? (
                          <>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Editar usuario"
                              aria-label={`Editar ${item.name}`}
                              onClick={() => openEditUser(item)}
                            >
                              <UserCog size={16} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Restablecer clave"
                              aria-label={`Restablecer clave de ${item.name}`}
                              onClick={() => {
                                setResetTarget(item);
                                setNewPassword('');
                              }}
                            >
                              <KeyRound size={16} />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {visibleSection === 'security' ? (
            <>
              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Bloqueo por inactividad</h2>
                    <p>
                      Si nadie usa la app durante este tiempo, se bloquea y pide PIN o clave.
                    </p>
                  </div>
                </div>
                <div className="row row--wrap">
                  {[5, 10, 15, 30, 60].map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      className={`chip ${idleMinutes === minutes ? 'chip--active' : ''}`}
                      onClick={() => void saveIdle(minutes)}
                      disabled={saving || !can(user, 'settings.manage')}
                    >
                      {minutes} min
                    </button>
                  ))}
                </div>
                <p className="hint">
                  Ahora mismo: {idleMinutes} minutos. Los cambios se aplican al instante.
                </p>
              </section>

              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Tu acceso</h2>
                    <p>PIN para desbloquear rápido y clave para entrar al sistema.</p>
                  </div>
                </div>
                <div className="user-row">
                  <Avatar name={user.name} />
                  <div className="user-row__main">
                    <div className="user-row__name">{user.name}</div>
                    <div className="user-row__meta">
                      @{user.username} · {ROLE_LABELS[user.role]} ·{' '}
                      {user.mustChangePassword ? 'debe cambiar la clave' : 'clave al día'}
                    </div>
                  </div>
                  <Badge tone={user.pinHash ? 'success' : 'warning'}>
                    {user.pinHash ? 'PIN activo' : 'Sin PIN'}
                  </Badge>
                </div>
                <div className="row row--wrap">
                  <Button variant="secondary" onClick={() => setPinModal(true)}>
                    <Lock size={16} /> {user.pinHash ? 'Cambiar PIN' : 'Crear PIN'}
                  </Button>
                  {user.pinHash ? (
                    <Button variant="ghost" onClick={() => setPinRemoving(true)}>
                      Quitar PIN
                    </Button>
                  ) : null}
                  <Button variant="ghost" onClick={() => setPasswordModal(true)}>
                    <KeyRound size={16} /> Cambiar clave
                  </Button>
                </div>
              </section>

              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Sesión</h2>
                    <p>Cierra la sesión en este dispositivo. Los datos quedan guardados.</p>
                  </div>
                  <Button variant="danger" onClick={() => void logoutAll()}>
                    <LogOut size={16} /> Cerrar sesión
                  </Button>
                </div>
                <div className="sync-grid">
                  <div className="sync-tile">
                    <div className="sync-tile__label">Intentos fallidos máximos</div>
                    <div className="sync-tile__value">5</div>
                  </div>
                  <div className="sync-tile">
                    <div className="sync-tile__label">Bloqueo tras fallos</div>
                    <div className="sync-tile__value">5 min</div>
                  </div>
                  <div className="sync-tile">
                    <div className="sync-tile__label">Contraseña</div>
                    <div className="sync-tile__value">
                      {user.mustChangePassword ? 'Pendiente' : 'Actualizada'}
                    </div>
                  </div>
                </div>
              </section>
            </>
          ) : null}

          {visibleSection === 'sync' ? (
            <>
              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Sincronización entre dispositivos</h2>
                    <p>
                      Configura el servidor para que las ventas de todas las cajas lleguen a una
                      sola cuenta. Sin internet, todo sigue funcionando y se envía al reconectar.
                    </p>
                  </div>
                  <Badge tone={sync.configured ? 'success' : 'neutral'} dot>
                    {sync.configured ? 'Configurada' : 'No configurada'}
                  </Badge>
                </div>

                <div className="sync-grid">
                  <div className="sync-tile">
                    <div className="sync-tile__label">Servidor</div>
                    <div className="sync-tile__value">
                      {sync.configured ? 'Conectado' : 'Sin configurar'}
                    </div>
                  </div>
                  <div className="sync-tile">
                    <div className="sync-tile__label">Internet</div>
                    <div className="sync-tile__value row" style={{ gap: 6 }}>
                      {sync.online ? <Wifi size={16} /> : <WifiOff size={16} />}
                      {sync.online ? 'En línea' : 'Sin conexión'}
                    </div>
                  </div>
                  <div className="sync-tile">
                    <div className="sync-tile__label">Pendientes por enviar</div>
                    <div className="sync-tile__value">{sync.pending}</div>
                  </div>
                  <div className="sync-tile">
                    <div className="sync-tile__label">Última sincronización</div>
                    <div className="sync-tile__value">
                      {sync.lastSyncAt ? formatDateTime(sync.lastSyncAt) : 'Nunca'}
                    </div>
                  </div>
                </div>

                {sync.lastError ? (
                  <div className="alert alert--warning">
                    <CloudOff size={17} />
                    <div className="alert__content">
                      <div className="alert__title">Último error</div>
                      {sync.lastError}
                    </div>
                  </div>
                ) : null}

                <div className="form-grid">
                  <FormField
                    label="Dirección del servidor"
                    htmlFor="sync-url"
                    hint="Ej. https://sincronizacion.minegocio.com"
                  >
                    <input
                      id="sync-url"
                      className="input"
                      value={syncUrl}
                      onChange={(event) => setSyncUrl(event.target.value)}
                      placeholder="https://"
                      autoComplete="off"
                    />
                  </FormField>
                  <FormField
                    label="Token del negocio"
                    htmlFor="sync-token"
                    hint={hasToken ? 'Ya hay un token guardado. Escribe uno nuevo para cambiarlo.' : undefined}
                  >
                    <div className="input-wrap input-wrap--action">
                      <KeyRound size={16} />
                      <input
                        id="sync-token"
                        className="input"
                        type={showToken ? 'text' : 'password'}
                        value={syncToken}
                        onChange={(event) => setSyncToken(event.target.value)}
                        placeholder={hasToken ? 'Token guardado' : 'Pega el token aquí'}
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="icon-btn input-wrap__action"
                        onClick={() => setShowToken((current) => !current)}
                        aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                      >
                        {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </FormField>
                </div>

                <div className="row row--wrap">
                  <Button onClick={() => void saveSync()} loading={saving} disabled={!syncToken.trim() && !hasToken}>
                    <Cloud size={16} /> Guardar configuración
                  </Button>
                  <Button variant="secondary" onClick={() => void testSync()} loading={saving}>
                    <RefreshCw size={16} /> Sincronizar ahora
                  </Button>
                  {sync.configured ? (
                    <Button variant="ghost" onClick={() => void turnOffSync()} loading={saving}>
                      Desactivar en este dispositivo
                    </Button>
                  ) : null}
                </div>
                <p className="hint">
                  El token es la llave del negocio. Guárdalo fuera del repositorio y no lo
                  compartas con personas ajenas. El servidor debe usar HTTPS.
                </p>
              </section>
            </>
          ) : null}

          {visibleSection === 'appearance' ? (
            <>
              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Apariencia</h2>
                    <p>Elige cómo se ve la app en este dispositivo.</p>
                  </div>
                </div>
                <div className="theme-options">
                  {THEME_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`theme-option ${theme.theme === option.id ? 'theme-option--active' : ''}`}
                      onClick={() => theme.setTheme(option.id)}
                      aria-pressed={theme.theme === option.id}
                    >
                      <span className="theme-option__preview" aria-hidden="true">
                        <span style={{ flex: 1, background: option.colors[0] }} />
                        <span style={{ flex: 2, background: option.colors[1] }} />
                        <span style={{ width: 18, background: option.colors[2] }} />
                      </span>
                      <span className="theme-option__label">{option.label}</span>
                      <span className="hint">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Animaciones</h2>
                    <p>Si te marean los movimientos, puedes reducirlos.</p>
                  </div>
                </div>
                <div className="row row--wrap">
                  <button
                    type="button"
                    className={`chip ${theme.motion === 'full' ? 'chip--active' : ''}`}
                    onClick={() => theme.setMotion('full')}
                  >
                    Completas
                  </button>
                  <button
                    type="button"
                    className={`chip ${theme.motion === 'reduced' ? 'chip--active' : ''}`}
                    onClick={() => theme.setMotion('reduced')}
                  >
                    Reducidas
                  </button>
                </div>
                <p className="hint">
                  El sistema respeta automáticamente la preferencia de reducir movimiento de tu
                  teléfono o computadora.
                </p>
              </section>

              <section className="card settings-section">
                <div className="settings-section__head">
                  <div>
                    <h2>Instalación</h2>
                    <p>
                      En Android o iPhone usa "Agregar a la pantalla de inicio". En Windows,
                      instala la app desde el ícono de la barra de direcciones del navegador.
                    </p>
                  </div>
                </div>
                <div className="alert alert--info">
                  <Smartphone size={17} />
                  <div className="alert__content">
                    La app funciona sin internet después de la primera carga. Tus datos se
                    guardan en este dispositivo y se sincronizan cuando configures el servidor.
                  </div>
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>

      <Modal
        open={userModal !== null}
        onClose={() => !saving && setUserModal(null)}
        title={userModal === 'edit' ? 'Editar usuario' : 'Nuevo usuario'}
        subtitle="Los usuarios nuevos deben cambiar la clave en su primer acceso."
        footer={
          <>
            <Button variant="ghost" onClick={() => setUserModal(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void saveUser()} loading={saving}>
              {userModal === 'edit' ? 'Guardar cambios' : 'Crear usuario'}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <FormField label="Nombre completo" htmlFor="user-name">
            <input
              id="user-name"
              className="input"
              value={userForm.name}
              onChange={(event) => setUserForm((current) => ({ ...current, name: event.target.value }))}
              maxLength={80}
              autoFocus
            />
          </FormField>
          <FormField label="Usuario" htmlFor="user-username" hint="Letras, números, punto, guion o guion bajo.">
            <input
              id="user-username"
              className="input"
              value={userForm.username}
              onChange={(event) =>
                setUserForm((current) => ({ ...current, username: event.target.value }))
              }
              maxLength={24}
              disabled={userModal === 'edit'}
              autoComplete="off"
            />
          </FormField>
          {userModal === 'create' ? (
            <FormField
              label="Clave temporal"
              htmlFor="user-password"
              hint="Mínimo 8 caracteres, con letras y números."
            >
              <input
                id="user-password"
                className="input"
                type="password"
                value={userForm.password}
                onChange={(event) =>
                  setUserForm((current) => ({ ...current, password: event.target.value }))
                }
                autoComplete="new-password"
              />
            </FormField>
          ) : null}
          <FormField label="Rol" htmlFor="user-role">
            <select
              id="user-role"
              className="select"
              value={userForm.role}
              disabled={userModal === 'edit' && editingUser?.id === user.id}
              onChange={(event) =>
                setUserForm((current) => ({ ...current, role: event.target.value as Role }))
              }
            >
              {(Object.keys(ROLE_LABELS) as Role[])
                .filter((role) => canManageRole(user.role, role) || role === userForm.role)
                .map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
            </select>
          </FormField>
          {userModal === 'edit' ? (
            <FormField label="Estado" htmlFor="user-active">
              <select
                id="user-active"
                className="select"
                value={userForm.active ? 'yes' : 'no'}
                disabled={editingUser?.id === user.id}
                onChange={(event) =>
                  setUserForm((current) => ({ ...current, active: event.target.value === 'yes' }))
                }
              >
                <option value="yes">Activo</option>
                <option value="no">Inactivo</option>
              </select>
            </FormField>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => !saving && setResetTarget(null)}
        title="Restablecer clave"
        size="sm"
        subtitle={resetTarget ? `Para ${resetTarget.name} (@${resetTarget.username})` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetTarget(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void submitReset()} loading={saving}>
              <KeyRound size={16} /> Restablecer
            </Button>
          </>
        }
      >
        <FormField
          label="Nueva clave temporal"
          htmlFor="reset-password"
          hint="El usuario deberá cambiarla al entrar."
        >
          <input
            id="reset-password"
            className="input"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            autoFocus
          />
        </FormField>
      </Modal>

      <Modal
        open={pinModal}
        onClose={() => !saving && setPinModal(false)}
        title={user.pinHash ? 'Cambiar PIN' : 'Crear PIN'}
        size="sm"
        subtitle="El PIN se guarda cifrado y solo sirve en este dispositivo."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinModal(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void savePin()} loading={saving}>
              Guardar PIN
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormField label="PIN de 6 dígitos" htmlFor="pin-new">
            <input
              id="pin-new"
              className="input pin-input"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
              maxLength={6}
              autoComplete="new-password"
              autoFocus
            />
          </FormField>
          <FormField label="Confirma el PIN" htmlFor="pin-confirm">
            <input
              id="pin-confirm"
              className="input pin-input"
              type="password"
              inputMode="numeric"
              value={pinConfirm}
              onChange={(event) => setPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 6))}
              maxLength={6}
              autoComplete="new-password"
            />
          </FormField>
        </div>
      </Modal>

      <ConfirmDialog
        open={pinRemoving}
        title="Quitar PIN"
        description="Para desbloquear tendrás que usar tu clave. Puedes crear un PIN nuevo cuando quieras."
        confirmLabel="Quitar PIN"
        loading={saving}
        onConfirm={() => void removePin()}
        onClose={() => setPinRemoving(false)}
      />

      <Modal
        open={passwordModal}
        onClose={() => !saving && setPasswordModal(false)}
        title="Cambiar clave"
        size="sm"
        subtitle="Tu clave protege el negocio y los datos."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPasswordModal(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={() => void saveOwnPassword()} loading={saving}>
              Actualizar clave
            </Button>
          </>
        }
      >
        <div className="stack">
          <FormField label="Clave actual" htmlFor="current-password">
            <input
              id="current-password"
              className="input"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              autoFocus
            />
          </FormField>
          <FormField
            label="Nueva clave"
            htmlFor="new-password"
            hint="Mínimo 8 caracteres, con letras y números."
          >
            <input
              id="new-password"
              className="input"
              type="password"
              value={newOwnPassword}
              onChange={(event) => setNewOwnPassword(event.target.value)}
              autoComplete="new-password"
            />
          </FormField>
        </div>
      </Modal>
    </div>
  );
}
