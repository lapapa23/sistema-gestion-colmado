import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { hasBusiness } from '@core/database/db';
import { toUserMessage } from '@core/errors';
import { FormField } from '@shared/components/FormField';
import { Button } from '@shared/components/Button';
import { ThemeToggle } from '@shared/components/ThemeToggle';
import { ThreeHeroCanvas } from '@shared/components/ThreeHeroCanvas';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const auth = useAuth();
  const [checking, setChecking] = useState(true);
  const [hasBiz, setHasBiz] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const joined = Boolean((location.state as { joined?: boolean } | null)?.joined);

  useEffect(() => {
    void hasBusiness().then((exists) => {
      setHasBiz(exists);
      if (auth.user && auth.session) {
        navigate('/', { replace: true });
      } else {
        setChecking(false);
      }
    });
  }, [auth.user, auth.session, navigate]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!hasBiz) {
      setError('Aún no hay un negocio configurado en este navegador. Debes crear el negocio o conectar este equipo primero.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const result = await auth.login(username, password);
      if (result.mustChangePassword) navigate('/cambiar-clave', { replace: true });
      else navigate('/', { replace: true });
    } catch (caught) {
      setError(toUserMessage(caught));
    } finally {
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="loading-screen">
        <div className="loading-screen__mark">C</div>
        <span>Cargando...</span>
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
          <span className="auth__eyebrow">Bienvenido de vuelta</span>
          <h1 className="auth__headline">
            Todo tu negocio, <span>en un solo lugar</span>.
          </h1>
          <p className="auth__subline">
            Ventas, inventario, fiados y caja. Rápido, claro y sin depender de la conexión.
          </p>
          <div className="auth__features">
            <span className="auth__feature">Modo offline</span>
            <span className="auth__feature">Roles y permisos</span>
            <span className="auth__feature">Cierre de caja automático</span>
          </div>
        </div>

        <div className="auth__brand-bottom">
          <span>Tus datos se quedan en tu dispositivo</span>
          <span>v0.1</span>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__form">
          <div className="auth__form-head">
            <h1>Inicia sesión</h1>
            <p>Entra con el usuario que te asignó el dueño del negocio.</p>
          </div>

          {joined ? (
            <div className="alert alert--success" style={{ marginBottom: 16 }}>
              Datos descargados. Ya puedes iniciar sesión.
            </div>
          ) : null}

          {!hasBiz ? (
            <div className="alert alert--info" style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Aún no hay un negocio configurado en este navegador
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 13, lineHeight: 1.4 }}>
                Los datos se guardan de forma local en tu navegador. Si ya tienes tu colmado en otra computadora o celular, conecta este equipo. Si es la primera vez, crea tu negocio.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button size="sm" type="button" onClick={() => navigate('/setup')}>
                  Crear nuevo negocio
                </Button>
                <Button size="sm" variant="secondary" type="button" onClick={() => navigate('/setup?mode=join')}>
                  Conectar a negocio existente
                </Button>
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="alert alert--danger" style={{ marginBottom: 16 }} role="alert">
              {error}
            </div>
          ) : null}

          <form className="stack" onSubmit={handleSubmit}>
            <FormField label="Usuario" htmlFor="login-username">
              <input
                id="login-username"
                className="input"
                value={username}
                onChange={(event) => setUsername(event.target.value.toLowerCase())}
                autoComplete="username"
                autoFocus
                required
              />
            </FormField>

            <FormField label="Contraseña" htmlFor="login-password">
              <div className="input-wrap input-wrap--action">
                <LockKeyhole size={17} />
                <input
                  id="login-password"
                  className="input"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="icon-btn input-wrap__action"
                  onClick={() => setShow((current) => !current)}
                  aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </FormField>

            <Button type="submit" size="lg" block loading={loading}>
              Entrar <ArrowRight size={18} />
            </Button>
          </form>

          <div className="auth__form-footer">
            ¿Primera vez en este dispositivo? <Link to="/setup">Configurar negocio</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
