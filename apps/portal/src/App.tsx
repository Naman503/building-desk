import type { Role } from '@building-desk/shared';
import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';

// Each page is its own download, fetched the first time it is opened, so signing in does not
// wait for screens the user may never visit.
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const JoinPage = lazy(() => import('./pages/JoinPage').then((m) => ({ default: m.JoinPage })));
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
const AdminOverviewPage = lazy(() =>
  import('./pages/AdminOverviewPage').then((m) => ({ default: m.AdminOverviewPage })),
);
const PeoplePage = lazy(() =>
  import('./pages/PeoplePage').then((m) => ({ default: m.PeoplePage })),
);
const ActivityPage = lazy(() =>
  import('./pages/ActivityPage').then((m) => ({ default: m.ActivityPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const AiKeysPage = lazy(() =>
  import('./pages/AiKeysPage').then((m) => ({ default: m.AiKeysPage })),
);
const LocalModelsPage = lazy(() =>
  import('./pages/LocalModelsPage').then((m) => ({ default: m.LocalModelsPage })),
);
const TenantsPage = lazy(() =>
  import('./pages/TenantsPage').then((m) => ({ default: m.TenantsPage })),
);

const AI_SETTINGS_PATH = '/settings/ai';
const ADMIN_HOME = '/admin';

type Audience = 'staff' | 'readers' | 'manager' | 'admin';

/**
 * Who may open a group of pages. Staff are technicians and managers; readers are staff plus
 * the admin, who can read every request but never change one.
 */
export const allowed = (role: Role, audience: Audience) => {
  if (audience === 'staff') return role === 'technician' || role === 'manager';
  if (audience === 'readers') return role !== 'tenant';
  return role === audience;
};

/** Where a role lands when it opens a page that is not for it. */
export const homeFor = (role: Role) => (role === 'admin' ? ADMIN_HOME : '/');

/** Signed-in users only, and with `only`, just that audience. */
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
        <Route path="/join" element={<JoinPage />} />
        <Route element={<RequireSignIn />}>
          <Route element={<Layout />}>
            <Route element={<RequireSignIn only="staff" />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/board" element={<BoardPage />} />
            </Route>
            <Route element={<RequireSignIn only="readers" />}>
              <Route path="/requests" element={<RequestsPage />} />
              <Route path="/requests/:id" element={<RequestDetailPage />} />
            </Route>
            <Route element={<RequireSignIn only="manager" />}>
              <Route path="/tenants" element={<TenantsPage />} />
            </Route>
            <Route element={<RequireSignIn only="admin" />}>
              <Route path={ADMIN_HOME} element={<AdminOverviewPage />} />
              <Route path="/admin/people" element={<PeoplePage />} />
              <Route path="/admin/activity" element={<ActivityPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path={AI_SETTINGS_PATH} element={<AiSettingsPage />} />
              <Route path="/settings/keys" element={<AiKeysPage />} />
              <Route path="/settings/models" element={<LocalModelsPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
