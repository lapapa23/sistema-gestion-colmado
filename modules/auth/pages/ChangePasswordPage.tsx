import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { changeOwnPassword } from '@modules/auth/auth.service';
import { toUserMessage } from '@core/errors';
import { useToast } from '@shared/components/ToastProvider';
import { FormField } from '@shared/components/FormField';
import { Button } from '@shared/components/Button';

export function ChangePasswordPage() {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!auth.user) return null;
  const user = auth.user;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (next !== confirm) {
      setError('La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    setLoading(true);
    try {
      await changeOwnPassword(user, current, next);
      await auth.refreshUser();
      toast.success('Contraseña actualizada.');
      navigate('/', { replace: true });
    } catch (caught) {
      setError(toUserMessage(caught));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lock-screen">
      <div className="card auth__form" style={{ padding: 26 }}>
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="stat__icon">
            <KeyRound size={20} />
          </span>
          <div>
            <h1 style={{ fontSize: '1.3rem' }}>Cambia tu contraseña</h1>
            <p className="muted" style={{ fontSize: '0.82rem' }}>
              Es tu primer inicio de sesión. Elige una contraseña propia.
            </p>
          </div>
        </div>

        {auth.user.mustChangePassword ? (
          <div className="alert alert--info" style={{ margin: '12px 0' }}>
            <ShieldCheck size={17} />
            <div className="alert__content">
              La contraseña temporal que te dieron deja de ser válida cuando guardes.
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="alert alert--danger" style={{ margin: '12px 0' }} role="alert">
            {error}
          </div>
        ) : null}

        <form className="stack" onSubmit={handleSubmit}>
          <FormField label="Contraseña actual" htmlFor="current-password">
            <input
              id="current-password"
              className="input"
              type="password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              autoComplete="current-password"
              required
            />
          </FormField>
          <FormField
            label="Nueva contraseña"
            htmlFor="new-password"
            hint="Mínimo 8 caracteres, con una letra y un número."
          >
            <input
              id="new-password"
              className="input"
              type="password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              autoComplete="new-password"
              required
            />
          </FormField>
          <FormField label="Confirmar nueva contraseña" htmlFor="confirm-new-password">
            <input
              id="confirm-new-password"
              className="input"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              required
            />
          </FormField>
          <Button type="submit" size="lg" block loading={loading}>
            Guardar contraseña
          </Button>
          {!auth.user.mustChangePassword ? (
            <Button variant="ghost" onClick={() => navigate('/')}>
              <ArrowLeft size={17} /> Volver al panel
            </Button>
          ) : null}
        </form>
      </div>
    </div>
  );
}
