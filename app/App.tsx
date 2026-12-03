import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@modules/auth/AuthProvider';
import { ThemeProvider } from '@core/theme/ThemeProvider';
import { ToastProvider } from '@shared/components/ToastProvider';
import { ErrorBoundary } from '@shared/components/ErrorBoundary';
import { AppRoutes } from './router';

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <ErrorBoundary>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ErrorBoundary>
      </ToastProvider>
    </ThemeProvider>
  );
}
