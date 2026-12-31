import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Loading, Page } from './components/ui';
import { SessionProvider, Staff } from './lib/session';
import Home from './pages/Home';

const Analysis = lazy(() => import('./pages/Analysis'));
const Disaster = lazy(() => import('./pages/Disaster'));
const Family = lazy(() => import('./pages/Family'));
const Login = lazy(() => import('./pages/Login'));
const LostFound = lazy(() => import('./pages/LostFound'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Medical = lazy(() => import('./pages/Medical'));
const Monitoring = lazy(() => import('./pages/Monitoring'));
const SacredSites = lazy(() => import('./pages/SacredSites'));
const SosPage = lazy(() => import('./pages/Sos'));

/** Addresses used by the first version of the site. */
const MOVED = {
  '/crowd-density': '/analysis', '/behavior-analysis': '/analysis', '/emergency-detection': '/analysis',
  '/face-recognition': '/lost-found', '/ai-maps': '/map', '/disaster-prediction': '/disaster',
  '/pilgrim-tracker': '/sacred-sites',
};

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="lost-found" element={<LostFound />} />
              <Route path="map" element={<MapPage />} />
              <Route path="sacred-sites" element={<SacredSites />} />
              <Route path="family" element={<Family />} />
              <Route path="disaster" element={<Disaster />} />
              <Route path="sos" element={<SosPage />} />
              <Route path="login" element={<Login />} />
              <Route path="monitoring" element={<Staff role="admin"><Monitoring /></Staff>} />
              <Route path="analysis" element={<Staff role="admin"><Analysis /></Staff>} />
              <Route path="medical" element={<Staff role="medical"><Medical /></Staff>} />
              {Object.entries(MOVED).map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
              <Route path="*" element={<Page title="Page not found"><Link to="/" className="btn btn-primary">Go to the home page</Link></Page>} />
            </Route>
          </Routes>
        </Suspense>
      </SessionProvider>
    </BrowserRouter>
  );
}
