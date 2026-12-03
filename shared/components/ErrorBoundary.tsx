import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Error de interfaz', error.message, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="loading-screen">
          <div className="card" style={{ maxWidth: 420, textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.3rem' }}>Algo salió mal</h1>
            <p className="muted" style={{ margin: '10px 0 18px' }}>
              La pantalla encontró un error inesperado. Tus datos siguen guardados en este
              dispositivo.
            </p>
            <Button onClick={() => window.location.reload()}>Recargar la aplicación</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
