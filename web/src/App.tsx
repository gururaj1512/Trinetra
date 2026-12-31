import { Compass } from 'lucide-react';
import { lazy, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import Guard from './components/layout/Guard';
import Layout from './components/layout/Layout';
import { Button, Empty, FeedbackProvider, Page } from './components/ui';
import type { Permission } from './lib/api';
import { SessionProvider } from './lib/session';
import Home from './pages/Home';

const Account = lazy(() => import('./pages/Account'));
const Analysis = lazy(() => import('./pages/Analysis'));
const Conditions = lazy(() => import('./pages/Conditions'));
const Doctor = lazy(() => import('./pages/Doctor'));
const Family = lazy(() => import('./pages/Family'));
const Incidents = lazy(() => import('./pages/Incidents'));
const Login = lazy(() => import('./pages/Login'));
const LostFound = lazy(() => import('./pages/LostFound'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Medical = lazy(() => import('./pages/Medical'));
const Monitoring = lazy(() => import('./pages/Monitoring'));
const ReportProblem = lazy(() => import('./pages/ReportProblem'));
const SacredSites = lazy(() => import('./pages/SacredSites'));
const SosPage = lazy(() => import('./pages/Sos'));
const Overview = lazy(() => import('./pages/admin/Overview'));
const People = lazy(() => import('./pages/admin/People'));
const Announcements = lazy(() => import('./pages/admin/Announcements'));
const ActivityLog = lazy(() => import('./pages/admin/ActivityLog'));
const SystemStatus = lazy(() => import('./pages/admin/SystemStatus'));

/** Addresses used by the first versions of the site. */
const MOVED = {
  '/crowd-density': '/analysis', '/behavior-analysis': '/analysis', '/emergency-detection': '/analysis',
  '/face-recognition': '/lost-found', '/ai-maps': '/map', '/disaster-prediction': '/conditions', '/disaster': '/conditions',
  '/pilgrim-tracker': '/sacred-sites', '/register': '/login?new=1',
};
const only = (needs: Permission, page: ReactNode) => <Guard needs={needs}>{page}</Guard>;

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <FeedbackProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<Home />} />
                <Route path="lost-found" element={<LostFound />} />
                <Route path="map" element={<MapPage />} />
                <Route path="sacred-sites" element={<SacredSites />} />
                <Route path="family" element={<Family />} />
                <Route path="conditions" element={<Conditions />} />
                <Route path="report" element={<ReportProblem />} />
                <Route path="doctor" element={<Doctor />} />
                <Route path="sos" element={<SosPage />} />
                <Route path="login" element={<Login />} />
                <Route path="account" element={<Guard><Account /></Guard>} />
                <Route path="monitoring" element={only('footage.use', <Monitoring />)} />
                <Route path="analysis" element={only('footage.use', <Analysis />)} />
                <Route path="medical" element={only('sos.view', <Medical />)} />
                <Route path="incidents" element={only('incidents.work', <Incidents />)} />
                <Route path="admin" element={only('overview.view', <Overview />)} />
                <Route path="admin/announcements" element={only('announcements.manage', <Announcements />)} />
                <Route path="admin/people" element={only('users.manage', <People />)} />
                <Route path="admin/activity" element={only('audit.view', <ActivityLog />)} />
                <Route path="admin/system" element={only('system.view', <SystemStatus />)} />
                {Object.entries(MOVED).map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
                <Route path="*" element={<Page title="Page not found"><Empty icon={Compass} action={<Button asChild><Link to="/">Go to the home page</Link></Button>}>The address may have changed.</Empty></Page>} />
              </Route>
            </Routes>
        </FeedbackProvider>
      </SessionProvider>
    </BrowserRouter>);
}
