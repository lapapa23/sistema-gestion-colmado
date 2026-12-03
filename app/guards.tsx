import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@modules/auth/AuthProvider';
import { can, type Permission } from '@core/security/permissions';
import { LockScreen } from '@modules/auth/pages/LockScreen';
import { EmptyState } from '@shared/components/EmptyState';
import { Button } from '@shared/components/Button';

export function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();

  if (auth.loading) {
    return (
      <div className="loading-screen">
        <div className="loading-screen__mark">C</div>
        <span>Cargando tu negocio...</span>
      </div>
    );
  }

  if (!auth.business) return <Navigate to="/setup" replace />;
  if (!auth.session || !auth.user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (auth.locked) return <LockScreen />;

  if (auth.user.mustChangePassword && location.pathname !== '/cambiar-clave') {
    return <Navigate to="/cambiar-clave" replace />;
  }

  return <Outlet />;
}

export function RequirePermission({ permission }: { permission: Permission }) {
  const auth = useAuth();
  const navigate = useNavigate();

  if (!auth.user || !can(auth.user, permission)) {
    return (
      <div className="card">
        <EmptyState
          icon={<ShieldAlert size={26} />}
          title="No tienes acceso a esta sección"
          description="Tu rol no incluye este permiso. Si lo necesitas, pide al dueño que lo habilite."
          action={
            <Button variant="secondary" onClick={() => navigate('/', { replace: true })}>
              Volver al panel
            </Button>
          }
        />
      </div>
    );
  }

  return <Outlet />;
}
