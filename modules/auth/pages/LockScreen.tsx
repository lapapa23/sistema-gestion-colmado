import { useEffect, useState } from 'react';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { Button } from '@shared/components/Button';
import { Avatar } from '@shared/components/Avatar';
import { ThemeToggle } from '@shared/components/ThemeToggle';

export function LockScreen() {
  const auth = useAuth();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempts, setAttempts] = useState(0);

  const usesPin = Boolean(auth.user?.pinHash);
  const [mode, setMode] = useState<'pin' | 'password'>(usesPin ? 'pin' : 'password');

  useEffect(() => {
    setMode(auth.user?.pinHash ? 'pin' : 'password');
  }, [auth.user]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const ok = await auth.unlock(mode, secret);
      if (!ok) {
        setSecret('');
        setAttempts((value) => value + 1);
        setError('Clave incorrecta. Intenta de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lock-screen">
      <div className="card lock-card" style={{ padding: 28 }}>
        <Avatar name={auth.user?.name ?? 'Usuario'} large />
        <h1>{auth.user?.name ?? 'Sesión bloqueada'}</h1>
        <p className="lock-card__sub">
          {mode === 'pin'
            ? 'Escribe tu PIN para desbloquear.'
            : 'Escribe tu contraseña para continuar.'}
        </p>

        {attempts >= 3 ? (
          <div className="alert alert--warning" style={{ marginTop: 14, textAlign: 'left' }}>
            Si no recuerdas la clave, cierra sesión y pide al dueño que la restablezca.
          </div>
        ) : null}

        {error ? (
          <div className="alert alert--danger" style={{ marginTop: 14, textAlign: 'left' }}>
            {error}
          </div>
        ) : null}

        <form className="lock-form" onSubmit={handleSubmit}>
          <input
            className={mode === 'pin' ? 'input pin-input' : 'input'}
            type="password"
            inputMode={mode === 'pin' ? 'numeric' : 'text'}
            value={secret}
            onChange={(event) => {
              const val = event.target.value;
              setSecret(mode === 'pin' ? val.replace(/\D/g, '').slice(0, 6) : val);
            }}
            placeholder={mode === 'pin' ? '••••••' : 'Contraseña'}
            autoFocus
            maxLength={mode === 'pin' ? 6 : undefined}
            required
          />
          <Button type="submit" size="lg" block loading={loading}>
            <ShieldCheck size={18} /> Desbloquear
          </Button>
        </form>

        {usesPin ? (
          <button
            type="button"
            className="btn btn--link"
            style={{ marginTop: 14 }}
            onClick={() => {
              setMode(mode === 'pin' ? 'password' : 'pin');
              setSecret('');
              setError('');
            }}
          >
            <KeyRound size={14} /> {mode === 'pin' ? 'Usar contraseña' : 'Usar PIN'}
          </button>
        ) : null}

        <div className="lock-card__footer">
          <button
            type="button"
            className="btn btn--link"
            onClick={() => void auth.logout()}
            style={{ color: 'var(--text-3)' }}
          >
            <LogOut size={14} /> Cerrar sesión
          </button>
        </div>

        <div style={{ marginTop: 10 }}>
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}
