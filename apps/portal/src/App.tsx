import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';

// Each page is its own download, fetched the first time it is opened, so signing in does not
// wait for screens the user may never visit.
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const RequestsPage = lazy(() =>
  import('./pages/RequestsPage').then((m) => ({ default: m.RequestsPage })),
);
const RequestDetailPage = lazy(() =>
  import('./pages/RequestDetailPage').then((m) => ({ default: m.RequestDetailPage })),
);
const BoardPage = lazy(() => import('./pages/BoardPage').then((m) => ({ default: m.BoardPage })));
const TenantsPage = lazy(() =>
  import('./pages/TenantsPage').then((m) => ({ default: m.TenantsPage })),
);

function RequireStaff({ managerOnly = false }: { managerOnly?: boolean }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <Spinner label="Signing you in" />;
  if (auth.status === 'signed-out')
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (managerOnly && auth.user.role !== 'manager') return <Navigate to="/" replace />;
  return <Outlet />;
}

export function App() {
  return (
    <Suspense fallback={<Spinner label="Loading" />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireStaff />}>
          <Route element={<Layout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/requests" element={<RequestsPage />} />
            <Route path="/requests/:id" element={<RequestDetailPage />} />
            <Route path="/board" element={<BoardPage />} />
            <Route element={<RequireStaff managerOnly />}>
              <Route path="/tenants" element={<TenantsPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
