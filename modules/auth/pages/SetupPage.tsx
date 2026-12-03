import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, Eye, EyeOff, KeyRound, Link2, ShieldCheck, Sparkles, Store } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { hasBusiness } from '@core/database/db';
import { setupBusiness } from '@modules/auth/auth.service';
import { joinBusiness } from '@core/sync/sync-engine';
import { toUserMessage } from '@core/errors';
import { useToast } from '@shared/components/ToastProvider';
import { FormField } from '@shared/components/FormField';
import { Button } from '@shared/components/Button';
import { ThemeToggle } from '@shared/components/ThemeToggle';
import { ThreeHeroCanvas } from '@shared/components/ThreeHeroCanvas';

type Mode = 'create' | 'join';

export function SetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('create');
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deviceCode, setDeviceCode] = useState('C1');
  const [demoData, setDemoData] = useState(false);

  const [syncUrl, setSyncUrl] = useState('http://localhost:8787');
  const [syncToken, setSyncToken] = useState('');
  const [joinDeviceCode, setJoinDeviceCode] = useState('C2');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('mode') === 'join') {
      setMode('join');
    }
  }, [location.search]);

  useEffect(() => {
    void hasBusiness().then((exists) => {
      if (exists) navigate('/login', { replace: true });
      else setChecking(false);
    });
  }, [navigate]);

  const fillDemoData = () => {
    setBusinessName('Colmado La Esquina');
    setOwnerName('Admin Dueño');
    setUsername('admin');
    setPassword('Colmado123');
    setConfirmPassword('Colmado123');
    setDeviceCode('C1');
    setDemoData(true);
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setSaving(true);
    try {
      await setupBusiness({
        businessName,
        ownerName,
        username,
        password,
        deviceCode,
        demoData,
      });
      await auth.login(username, password);
      toast.success('Negocio configurado. Bienvenido.');
      navigate('/', { replace: true });
    } catch (caught) {
      setError(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const handleJoin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await joinBusiness({ url: syncUrl, token: syncToken, deviceCode: joinDeviceCode });
      toast.success('Datos descargados. Inicia sesión con tu usuario.');
      navigate('/login', { replace: true, state: { joined: true } });
    } catch (caught) {
      setError(toUserMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  if (checking) {
    return (
      <div className="loading-screen">
        <div className="loading-screen__mark">C</div>
        <span>Preparando tu colmado...</span>
      </div>
    );
  }

  return (
    <div className="auth">
      <aside className="auth__brand">
        <ThreeHeroCanvas />
        <div className="auth__brand-top">
          <div className="auth__logo">
            <span className="auth__logo-mark">C</span>
            <div>
              <div className="auth__logo-name">Colmado</div>
              <div className="auth__logo-tag">Gestión inteligente</div>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <div className="auth__brand-main">
          <span className="auth__eyebrow">Hecho para República Dominicana</span>
          <h1 className="auth__headline">
            Tu colmado, <span>en orden</span>.
          </h1>
          <p className="auth__subline">
            Vende, controla inventario, fía y cierra caja desde el teléfono o la computadora.
            Funciona aunque se vaya el internet.
          </p>
          <div className="auth__features">
            <span className="auth__feature">Sin internet</span>
            <span className="auth__feature">Datos sincronizados</span>
            <span className="auth__feature">Modo claro y oscuro</span>
            <span className="auth__feature">Pesos dominicanos</span>
          </div>
        </div>

        <div className="auth__brand-bottom">
          <span>Colmado v0.1 · Datos locales y cifrados en tránsito</span>
          <span>Hecho con cuidado</span>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__form">
          <div className="auth__form-head">
            <h1>Configura tu negocio</h1>
            <p>Crea la cuenta del dueño o conecta este dispositivo a un negocio existente.</p>
          </div>

          <div className="auth__tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              className={`auth__tab ${mode === 'create' ? 'auth__tab--active' : ''}`}
              onClick={() => setMode('create')}
            >
              <Store size={15} style={{ display: 'inline', marginRight: 5 }} /> Nuevo negocio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'join'}
              className={`auth__tab ${mode === 'join' ? 'auth__tab--active' : ''}`}
              onClick={() => setMode('join')}
            >
              <Link2 size={15} style={{ display: 'inline', marginRight: 5 }} /> Conectar
            </button>
          </div>

          {error ? (
            <div className="alert alert--danger" style={{ marginBottom: 16 }} role="alert">
              {error}
            </div>
          ) : null}

          {mode === 'create' ? (
            <form className="stack" onSubmit={handleCreate}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={fillDemoData}
                >
                  <Sparkles size={14} style={{ marginRight: 6 }} /> Rellenar datos de prueba
                </Button>
              </div>
              <FormField label="Nombre del negocio" htmlFor="businessName">
                <input
                  id="businessName"
                  className="input"
                  value={businessName}
                  onChange={(event) => setBusinessName(event.target.value)}
                  placeholder="Colmado La Esquina"
                  autoComplete="organization"
                  required
                />
              </FormField>

              <div className="form-grid">
                <FormField label="Tu nombre" htmlFor="ownerName">
                  <input
                    id="ownerName"
                    className="input"
                    value={ownerName}
                    onChange={(event) => setOwnerName(event.target.value)}
                    placeholder="María Pérez"
                    autoComplete="name"
                    required
                  />
                </FormField>
                <FormField label="Código de caja" htmlFor="deviceCode" hint="Ej. C1, C2, mostrador">
                  <input
                    id="deviceCode"
                    className="input"
                    value={deviceCode}
                    onChange={(event) => setDeviceCode(event.target.value.toUpperCase())}
                    maxLength={8}
                    required
                  />
                </FormField>
              </div>

              <FormField label="Usuario" htmlFor="username" hint="Mínimo 3 caracteres, sin espacios.">
                <input
                  id="username"
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value.toLowerCase())}
                  placeholder="maria"
                  autoComplete="username"
                  required
                />
              </FormField>

              <FormField
                label="Contraseña"
                htmlFor="password"
                hint="Mínimo 8 caracteres, con una letra y un número."
              >
                <div className="input-wrap input-wrap--action">
                  <KeyRound size={17} />
                  <input
                    id="password"
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="icon-btn input-wrap__action"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </FormField>

              <FormField label="Confirmar contraseña" htmlFor="confirmPassword">
                <input
                  id="confirmPassword"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </FormField>

              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={demoData}
                  onChange={(event) => setDemoData(event.target.checked)}
                />
                <span>
                  Cargar productos y clientes de ejemplo para probar la aplicación.
                  <span className="hint" style={{ display: 'block' }}>
                    Puedes desactivarlos o editarlos después.
                  </span>
                </span>
              </label>

              <Button type="submit" size="lg" block loading={saving}>
                Crear negocio <ArrowRight size={18} />
              </Button>

              <div className="auth__security-note">
                <ShieldCheck size={16} />
                <span>
                  La contraseña se guarda con hash PBKDF2. Nunca se almacena en texto plano y no se
                  envía a ningún servidor sin cifrar.
                </span>
              </div>
            </form>
          ) : (
            <form className="stack" onSubmit={handleJoin}>
              <div className="alert alert--info">
                <Building2 size={18} />
                <div className="alert__content">
                  Usa el servidor y el token del negocio que aparece en Ajustes &gt; Sincronización
                  del dispositivo principal.
                </div>
              </div>

              <FormField label="Servidor de sincronización" htmlFor="syncUrl">
                <input
                  id="syncUrl"
                  className="input"
                  value={syncUrl}
                  onChange={(event) => setSyncUrl(event.target.value)}
                  placeholder="https://sync.tu-negocio.com"
                  required
                />
              </FormField>

              <FormField label="Token del negocio" htmlFor="syncToken">
                <input
                  id="syncToken"
                  className="input"
                  value={syncToken}
                  onChange={(event) => setSyncToken(event.target.value)}
                  placeholder="col_..."
                  autoComplete="off"
                  required
                />
              </FormField>

              <FormField
                label="Código de esta caja"
                htmlFor="joinDeviceCode"
                hint="Diferente al de otras cajas para numerar ventas sin choques."
              >
                <input
                  id="joinDeviceCode"
                  className="input"
                  value={joinDeviceCode}
                  onChange={(event) => setJoinDeviceCode(event.target.value.toUpperCase())}
                  maxLength={8}
                  required
                />
              </FormField>

              <Button type="submit" size="lg" block loading={saving}>
                Descargar datos y continuar <ArrowRight size={18} />
              </Button>
            </form>
          )}

          <div className="auth__form-footer">
            {mode === 'create' ? (
              <div>
                ¿Ya configuraste el negocio en otro dispositivo?{' '}
                <button
                  type="button"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--primary)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    font: 'inherit',
                  }}
                  onClick={() => setMode('join')}
                >
                  Conectar a ese equipo
                </button>
              </div>
            ) : (
              <div>
                ¿Quieres configurar un negocio nuevo?{' '}
                <button
                  type="button"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--primary)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    font: 'inherit',
                  }}
                  onClick={() => setMode('create')}
                >
                  Crear negocio
                </button>
              </div>
            )}
            <div style={{ marginTop: 8 }}>
              ¿Ya tienes cuenta en este dispositivo? <Link to="/login">Inicia sesión</Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
