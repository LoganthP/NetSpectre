import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { TopNav } from './components/TopNav';
import { CommandPalette } from './components/CommandPalette';
import { InspectorDrawer } from './components/InspectorDrawer';
import { StartupSplash } from './components/BrandLogo';
import { useAppStore } from './stores/appStore';
import { api } from './services/api';

import { OverviewPage } from './features/OverviewPage';
import { LiveNetworkPage } from './features/LiveNetworkPage';
import { ApplicationsPage } from './features/ApplicationsPage';
import { ConnectionsPage } from './features/ConnectionsPage';
import { IntelligencePage } from './features/IntelligencePage';
import { AgentsPage } from './features/AgentsPage';
import { InterfacesPage } from './features/InterfacesPage';
import { AlertsPage } from './features/AlertsPage';
import { PoliciesPage } from './features/PoliciesPage';
import { SettingsPage } from './features/SettingsPage';

// Lazy-load heavy visualization, 3D, map, landing, and analytical routes
const LandingPage = lazy(() => import('./features/LandingPage').then((m) => ({ default: m.LandingPage })));
const NetworkUniversePage = lazy(() => import('./features/NetworkUniversePage').then((m) => ({ default: m.NetworkUniversePage })));
const ComparePage = lazy(() => import('./features/ComparePage').then((m) => ({ default: m.ComparePage })));
const StoryModePage = lazy(() => import('./features/StoryModePage').then((m) => ({ default: m.StoryModePage })));
const NetworkAtlasPage = lazy(() => import('./features/NetworkAtlasPage').then((m) => ({ default: m.NetworkAtlasPage })));
const AnalyticsPage = lazy(() => import('./features/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const FingerprintsPage = lazy(() => import('./features/FingerprintsPage').then((m) => ({ default: m.FingerprintsPage })));
const TimeMachinePage = lazy(() => import('./features/TimeMachinePage').then((m) => ({ default: m.TimeMachinePage })));
const InvestigationsPage = lazy(() => import('./features/InvestigationsPage').then((m) => ({ default: m.InvestigationsPage })));
const AIAnalystPage = lazy(() => import('./features/AIAnalystPage').then((m) => ({ default: m.AIAnalystPage })));
const ImportsPage = lazy(() => import('./features/ImportsPage').then((m) => ({ default: m.ImportsPage })));
const ReportsPage = lazy(() => import('./features/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const HelpPage = lazy(() => import('./features/HelpPage').then((m) => ({ default: m.HelpPage })));

const RouteFallback = () => (
  <div className="min-h-[45vh] flex items-center justify-center text-xs font-mono-tech text-[var(--text-muted)]">
    Loading workspace…
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 2000, refetchOnWindowFocus: false } },
});

function LiveSocketBridge() {
  const qc = useQueryClient();
  const setWsConnected = useAppStore((s) => s.setWsConnected);
  const bumpLiveTick = useAppStore((s) => s.bumpLiveTick);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: any;
    let lastInvalidateAt = 0;
    let lastCloudInvalidateAt = 0;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/api/v1/ws/live`);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          bumpLiveTick(msg.timestamp || new Date().toISOString());
          if (msg.event_type === 'traffic.sampled' || msg.event_type === 'agent.connected' || msg.event_type === 'cloud.probe.completed') {
            const now = Date.now();
            if (msg.event_type !== 'cloud.probe.completed' && now - lastInvalidateAt >= 2000) {
              lastInvalidateAt = now;
              qc.invalidateQueries({ queryKey: ['overview'] });
              qc.invalidateQueries({ queryKey: ['overview-mini'] });
              for (const key of ['topology-full', 'topology-3d', 'applications', 'connections', 'analytics', 'overview-analytics', 'traffic-ov']) {
                qc.invalidateQueries({ queryKey: [key], refetchType: 'active' }, { cancelRefetch: false });
              }
            }
            if (msg.event_type === 'cloud.probe.completed' && now - lastCloudInvalidateAt >= 2000) {
              lastCloudInvalidateAt = now;
              qc.invalidateQueries({ queryKey: ['cloud-health'] });
              qc.invalidateQueries({ queryKey: ['cloud-overview'] });
              qc.invalidateQueries({ queryKey: ['atlas-paths-ov'] });
              for (const key of ['topology-full', 'topology-3d']) {
                qc.invalidateQueries({ queryKey: [key], refetchType: 'active' }, { cancelRefetch: false });
              }
            }
          }
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) retryTimer = setTimeout(connect, 3000);
      };
      ws.onerror = () => ws?.close();
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      ws?.close();
    };
  }, [qc, setWsConnected, bumpLiveTick]);

  return null;
}

function AppShell() {
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const location = useLocation();
  const [ready, setReady] = useState(false);
  const [showSplash, setShowSplash] = useState(() => {
    try {
      return !sessionStorage.getItem('ns_booted') && window.location.pathname === '/';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    api.health().finally(() => {
      setReady(true);
      try {
        sessionStorage.setItem('ns_booted', '1');
      } catch {
        /* ignore */
      }
    });
  }, []);

  if (location.pathname === '/welcome') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LandingPage />
      </Suspense>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col observatory-bg ${reducedMotion ? 'reduced-motion' : ''}`}>
      {showSplash && <StartupSplash ready={ready} onDone={() => setShowSplash(false)} />}
      <LiveSocketBridge />
      <TopNav />
      <CommandPalette />
      <InspectorDrawer />
      <main className="flex-1">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
          <Route path="/welcome" element={<LandingPage />} />
          <Route path="/" element={<OverviewPage />} />
          <Route path="/network" element={<LiveNetworkPage />} />
          <Route path="/universe" element={<NetworkUniversePage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/story" element={<StoryModePage />} />
          <Route path="/atlas" element={<NetworkAtlasPage />} />
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/connections" element={<ConnectionsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/intelligence" element={<IntelligencePage />} />
          <Route path="/fingerprints" element={<FingerprintsPage />} />
          <Route path="/time-machine" element={<TimeMachinePage />} />
          <Route path="/investigations" element={<InvestigationsPage />} />
          <Route path="/ai-analyst" element={<AIAnalystPage />} />
          <Route path="/agents" element={<AgentsPage />} />
          <Route path="/cloud" element={<AgentsPage />} />
          <Route path="/interfaces" element={<InterfacesPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/policies" element={<PoliciesPage />} />
          <Route path="/imports" element={<ImportsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="*" element={<OverviewPage />} />
        </Routes>
        </Suspense>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
