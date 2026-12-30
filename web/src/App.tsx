import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout.tsx';
import { Loading, Page } from './components/ui.tsx';
import { AuthProvider, useAuth } from './lib/auth.tsx';
import { I18nProvider, useI18n } from './lib/i18n.tsx';
import { SharingProvider } from './lib/sharing.tsx';
import type { Role } from './lib/types.ts';
import { Home } from './pages/Home.tsx';

const Admin = lazy(() => import('./pages/Admin.tsx'));
const CasePage = lazy(() => import('./pages/CasePage.tsx'));
const Family = lazy(() => import('./pages/Family.tsx'));
const Hazards = lazy(() => import('./pages/Hazards.tsx'));
const Login = lazy(() => import('./pages/Login.tsx'));
const LostFound = lazy(() => import('./pages/LostFound.tsx'));
const MapPage = lazy(() => import('./pages/MapPage.tsx'));
const Medical = lazy(() => import('./pages/Medical.tsx'));
const Monitoring = lazy(() => import('./pages/Monitoring.tsx'));
const Report = lazy(() => import('./pages/Report.tsx'));
const Sos = lazy(() => import('./pages/Sos.tsx'));

/** Addresses of the old web apps, so existing links keep working. */
const MOVED: Record<string, string> = {
  '/crowd-density': '/monitoring',
  '/behavior-analysis': '/monitoring',
  '/emergency-detection': '/monitoring',
  '/face-recognition': '/lost-found',
  '/ai-maps': '/map',
  '/disaster-prediction': '/hazards',
  '/pilgrim-tracker': '/family',
};

function Only({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const here = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: here.pathname }} />;
  if (roles && !roles.includes(user.role))
    return (
      <Page title={t('No access')}>
        <p>{t('Your account does not have access to this page.')}</p>
      </Page>
    );
  return children;
}

export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <SharingProvider>
          <BrowserRouter>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<Home />} />
                  <Route path="login" element={<Login />} />
                  <Route path="map" element={<MapPage />} />
                  <Route path="hazards" element={<Hazards />} />
                  <Route path="lost-found" element={<Only><LostFound /></Only>} />
                  <Route path="lost-found/report" element={<Only><Report /></Only>} />
                  <Route path="lost-found/:id" element={<Only><CasePage /></Only>} />
                  <Route path="family" element={<Only><Family /></Only>} />
                  <Route path="sos" element={<Only><Sos /></Only>} />
                  <Route path="medical" element={<Only roles={['medical', 'admin']}><Medical /></Only>} />
                  <Route path="monitoring" element={<Only roles={['admin']}><Monitoring /></Only>} />
                  <Route path="admin" element={<Only roles={['admin']}><Admin /></Only>} />
                  {Object.entries(MOVED).map(([from, to]) => (
                    <Route key={from} path={from} element={<Navigate to={to} replace />} />
                  ))}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </SharingProvider>
      </AuthProvider>
    </I18nProvider>
  );
}
