import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Keyboard } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';

interface BarcodeScannerProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  title?: string;
}

export function BarcodeScanner({
  open,
  onClose,
  onDetected,
  title = 'Escanear código de barras',
}: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const handledRef = useRef(false);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [manual, setManual] = useState(false);
  const [manualCode, setManualCode] = useState('');

  const emit = (code: string) => {
    const clean = code.trim();
    if (!clean || handledRef.current) return;
    handledRef.current = true;
    controlsRef.current?.stop();
    onDetected(clean);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    handledRef.current = false;
    setError('');
    setManual(false);
    setManualCode('');
  }, [open]);

  useEffect(() => {
    if (!open || manual) {
      controlsRef.current?.stop();
      controlsRef.current = null;
      setStarting(false);
      return;
    }

    setStarting(true);
    let cancelled = false;

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Este dispositivo o navegador no permite usar la cámara.');
        }
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (cancelled || !videoRef.current) return;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          videoRef.current,
          (result) => {
            if (result) emit(result.getText());
          },
        );
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
      } catch (caught) {
        if (cancelled) return;
        const message =
          caught instanceof Error
            ? caught.message
            : 'No se pudo abrir la cámara. Usa la entrada manual.';
        setError(
          /permission|denied|notallowed/i.test(message)
            ? 'Permiso de cámara denegado. Habilítalo o escribe el código a mano.'
            : message,
        );
        setManual(true);
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void start();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [open, manual]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Apunta la cámara al código o usa un lector conectado."
      footer={
        <>
          {!error ? (
            <Button variant="ghost" onClick={() => setManual((current) => !current)}>
              <Keyboard size={17} /> {manual ? 'Usar cámara' : 'Escribir código'}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </>
      }
    >
      <div className="stack">
        {!manual ? (
          <div className="scanner-video-wrap">
            <video ref={videoRef} className="scanner-video" muted playsInline />
            <div className="scanner-overlay">
              <div className="scanner-frame" />
            </div>
            <span className="scanner-hint">
              {starting ? 'Abriendo cámara...' : 'Mantén el código dentro del marco'}
            </span>
          </div>
        ) : null}

        {error ? (
          <div className="alert alert--warning">
            <CameraOff size={18} />
            <div className="alert__content">{error}</div>
          </div>
        ) : null}

        {manual ? (
          <form
            className="row"
            onSubmit={(event) => {
              event.preventDefault();
              emit(manualCode);
            }}
          >
            <input
              className="input"
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="Código de barras"
              autoFocus
            />
            <Button type="submit" variant="primary">
              Buscar
            </Button>
          </form>
        ) : (
          <p className="hint row">
            <Camera size={15} /> El lector USB o Bluetooth también funciona: haz clic en el campo de
            búsqueda y escanea.
          </p>
        )}
      </div>
    </Modal>
  );
}
