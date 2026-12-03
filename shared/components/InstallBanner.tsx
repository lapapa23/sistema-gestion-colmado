import { Download, Smartphone } from 'lucide-react';
import { useInstallPrompt } from '@core/hooks/useApp';
import { Button } from './Button';

export function InstallBanner() {
  const { canInstall, installed, isIos, promptInstall } = useInstallPrompt();

  if (installed || (!canInstall && !isIos)) return null;

  return (
    <div className="install-banner">
      <div className="row">
        <Smartphone size={22} />
        <div>
          <div className="install-banner__title">Instala Colmado en este dispositivo</div>
          <div className="install-banner__text">
            {isIos
              ? 'En iPhone: Compartir → Agregar a pantalla de inicio.'
              : 'Abre la app como una aplicación, sin barra del navegador.'}
          </div>
        </div>
      </div>
      {canInstall ? (
        <Button variant="soft" size="sm" onClick={() => void promptInstall()}>
          <Download size={16} /> Instalar
        </Button>
      ) : null}
    </div>
  );
}
