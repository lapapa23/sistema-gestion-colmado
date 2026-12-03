import { Navigate, Route, Routes } from 'react-router-dom';
import { SetupPage } from '@modules/auth/pages/SetupPage';
import { LoginPage } from '@modules/auth/pages/LoginPage';
import { ChangePasswordPage } from '@modules/auth/pages/ChangePasswordPage';
import { DashboardPage } from '@modules/dashboard/pages/DashboardPage';
import { PosPage } from '@modules/sales/pages/PosPage';
import { SalesHistoryPage } from '@modules/sales/pages/SalesHistoryPage';
import { InventoryPage } from '@modules/inventory/pages/InventoryPage';
import { CreditPage } from '@modules/credit/pages/CreditPage';
import { CashPage } from '@modules/cash-closing/pages/CashPage';
import { ReportsPage } from '@modules/reports/pages/ReportsPage';
import { SettingsPage } from '@modules/settings/pages/SettingsPage';
import { AuditPage } from '@modules/audit/pages/AuditPage';
import { NotFoundPage } from './NotFoundPage';
import { AppShell } from './shell/AppShell';
import { RequireAuth, RequirePermission } from './guards';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/cambiar-clave" element={<ChangePasswordPage />} />
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="/pos" element={<PosPage />} />
          <Route path="/ventas" element={<Navigate to="/pos" replace />} />
          <Route path="/historial" element={<SalesHistoryPage />} />
          <Route path="/inventario" element={<InventoryPage />} />
          <Route path="/fiados" element={<CreditPage />} />
          <Route path="/credito" element={<Navigate to="/fiados" replace />} />
          <Route path="/caja" element={<CashPage />} />
          <Route element={<RequirePermission permission="reports.view" />}>
            <Route path="/reportes" element={<ReportsPage />} />
          </Route>
          <Route path="/ajustes" element={<SettingsPage />} />
          <Route element={<RequirePermission permission="audit.view" />}>
            <Route path="/auditoria" element={<AuditPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="/404" element={<NotFoundPage />} />
      <Route path="*" element={<Navigate to="/404" replace />} />
    </Routes>
  );
}
