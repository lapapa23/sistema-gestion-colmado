import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState } from '@shared/components/EmptyState';
import { Button } from '@shared/components/Button';

export function NotFoundPage() {
  return (
    <div className="loading-screen">
      <div className="card" style={{ maxWidth: 460, width: '100%' }}>
        <EmptyState
          icon={<Compass size={26} />}
          title="Esta página no existe"
          description="El enlace puede estar roto o la sección cambió de nombre."
          action={
            <Link to="/">
              <Button>Volver al panel</Button>
            </Link>
          }
        />
      </div>
    </div>
  );
}
