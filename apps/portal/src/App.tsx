import type { Role } from '@building-desk/shared';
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
const AiSettingsPage = lazy(() =>
  import('./pages/AiSettingsPage').then((m) => ({ default: m.AiSettingsPage })),
);
const TenantsPage = lazy(() =>
  import('./pages/TenantsPage').then((m) => ({ default: m.TenantsPage })),
);

const AI_SETTINGS_PATH = '/settings/ai';

type Audience = 'staff' | 'manager' | 'admin';

/** Who may open a group of pages. Staff are technicians and managers. */
export const allowed = (role: Role, audience: Audience) =>
  audience === 'staff' ? role === 'technician' || role === 'manager' : role === audience;

/** Where a role lands when it opens a page that is not for it. */
export const homeFor = (role: Role) => (role === 'admin' ? AI_SETTINGS_PATH : '/');

/**
 * Signed-in users only, and with `only`, just that audience. Admins run system settings and
 * see no buildings, so building pages send them to the AI settings, and the reverse.
 */
function RequireSignIn({ only }: { only?: Audience }) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <Spinner label="Signing you in" />;
  if (auth.status === 'signed-out')
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (only && !allowed(auth.user.role, only))
    return <Navigate to={homeFor(auth.user.role)} replace />;
  return <Outlet />;
}

export function App() {
  return (
    <Suspense fallback={<Spinner label="Loading" />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireSignIn />}>
          <Route element={<Layout />}>
            <Route element={<RequireSignIn only="staff" />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/requests" element={<RequestsPage />} />
              <Route path="/requests/:id" element={<RequestDetailPage />} />
              <Route path="/board" element={<BoardPage />} />
            </Route>
            <Route element={<RequireSignIn only="manager" />}>
              <Route path="/tenants" element={<TenantsPage />} />
            </Route>
            <Route element={<RequireSignIn only="admin" />}>
              <Route path={AI_SETTINGS_PATH} element={<AiSettingsPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
