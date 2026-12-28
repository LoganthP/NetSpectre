import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Sun,
  Moon,
  Bell,
  Settings,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAppStore } from '../stores/appStore';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

const PRIMARY_NAV = [
  { to: '/', label: 'Overview', match: (p: string) => p === '/' },
  { to: '/network', label: 'Network', match: (p: string) => p.startsWith('/network') || p.startsWith('/universe') || p.startsWith('/atlas') },
  { to: '/applications', label: 'Applications', match: (p: string) => p.startsWith('/applications') || p.startsWith('/compare') || p.startsWith('/fingerprints') },
  { to: '/intelligence', label: 'Intelligence', match: (p: string) => p.startsWith('/intelligence') || p.startsWith('/alerts') },
  { to: '/analytics', label: 'Analytics', match: (p: string) => p.startsWith('/analytics') },
];

const MORE_GROUPS = [
  {
    heading: 'Investigation',
    items: [
      { to: '/investigations', label: 'Cases' },
      { to: '/time-machine', label: 'Network Time Machine' },
      { to: '/compare', label: 'Application Compare' },
      { to: '/ai-analyst', label: 'AI Analyst' },
    ],
  },
  {
    heading: 'Visualization',
    items: [
      { to: '/universe', label: '3D Universe' },
      { to: '/atlas', label: 'Network Atlas' },
      { to: '/fingerprints', label: 'Application Fingerprints' },
      { to: '/story', label: 'Story Mode' },
    ],
  },
  {
    heading: 'Administration',
    items: [
      { to: '/agents', label: 'Cloud Monitor' },
      { to: '/policies', label: 'Monitoring Policies' },
      { to: '/interfaces', label: 'Interface Monitor' },
      { to: '/imports', label: 'Capture Import' },
    ],
  },
  {
    heading: 'Output & Support',
    items: [
      { to: '/reports', label: 'Reports' },
      { to: '/help', label: 'Documentation' },
      { to: '/settings', label: 'Settings' },
    ],
  },
];

export function TopNav() {
  const { theme, setTheme, setCommandPaletteOpen } = useAppStore();
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { data: ov } = useQuery({ queryKey: ['overview-mini'], queryFn: api.overview, refetchInterval: 10000 });
  const { data: cloudHealth, isError: cloudUnreachable } = useQuery({
    queryKey: ['cloud-health'],
    queryFn: api.cloudHealth,
    refetchInterval: 10000,
    retry: 1,
  });

  // Authoritative 3-state cloud status: live | degraded | offline (never tied to Windows agents!)
  const rawCloudStatus = cloudUnreachable || !cloudHealth ? 'offline' : String(cloudHealth.status || 'degraded');
  const cloudStatus: 'live' | 'degraded' | 'offline' =
    rawCloudStatus === 'live' ? 'live' : rawCloudStatus === 'degraded' ? 'degraded' : 'offline';
  const statusLabel = cloudStatus === 'live' ? 'Live' : cloudStatus === 'degraded' ? 'Degraded' : 'Offline';
  const statusTitle = cloudUnreachable
    ? 'Cloud Infrastructure Monitor: API unreachable'
    : `Cloud Infrastructure Monitor: ${statusLabel} — ${cloudHealth?.summary_reason || 'Checking services'}`;
  const unread = ov?.metrics?.unread_alerts || 0;

  useEffect(() => {
    setMoreOpen(false);
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const moreActive = MORE_GROUPS.some((g) => g.items.some((i) => location.pathname === i.to));

  return (
    <header className="sticky top-0 z-30 h-[56px] w-full ns-glass border-b border-[var(--border-subtle)] px-4 lg:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-6 min-w-0">
        <NavLink to="/welcome" title="NetSpectre Landing Page" className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]" aria-label="NetSpectre Landing Page">
          <BrandLogo />
        </NavLink>

        {/* Exactly 5 primary destinations + 1 More menu */}
        <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
          {PRIMARY_NAV.map((item) => {
            const active = item.match(location.pathname);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={`relative px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] ${
                  active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="ns-primary-indicator"
                    transition={{ type: 'spring', stiffness: 440, damping: 36 }}
                    className="absolute inset-x-2 -bottom-[11px] h-[2px] rounded-full bg-[var(--accent-cyan)]"
                  />
                )}
                {item.label}
              </NavLink>
            );
          })}

          <div className="relative ml-1">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] ${
                moreActive || moreOpen
                  ? 'text-[var(--text-primary)] bg-[var(--bg-surface)]/80'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/50'
              }`}
            >
              More <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${moreOpen ? 'rotate-180' : ''}`} />
            </button>

            <AnimatePresence>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} />
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 top-11 z-40 w-[390px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl p-4 grid grid-cols-2 gap-x-6 gap-y-4"
                  >
                    {MORE_GROUPS.map((group) => (
                      <div key={group.heading}>
                        <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5 px-2">
                          {group.heading}
                        </div>
                        <ul className="space-y-0.5">
                          {group.items.map((sub) => (
                            <li key={sub.to}>
                              <NavLink
                                role="menuitem"
                                to={sub.to}
                                className={({ isActive }) =>
                                  `block px-2 py-1.5 rounded-md text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] ${
                                    isActive
                                      ? 'bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] font-medium'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                                  }`
                                }
                              >
                                {sub.label}
                              </NavLink>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </nav>
      </div>

      {/* Minimal utility actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <NavLink
          to="/agents"
          title={statusTitle}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]"
        >
          <span
            className={`h-2 w-2 rounded-full ${cloudStatus === 'live' ? 'ns-pulse' : ''}`}
            style={{
              backgroundColor:
                cloudStatus === 'live'
                  ? 'var(--accent-green)'
                  : cloudStatus === 'degraded'
                  ? 'var(--accent-amber)'
                  : 'var(--accent-coral)',
            }}
          />
          <span>{statusLabel}</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Search & jump (Ctrl+K)"
          aria-label="Open global search"
          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]"
        >
          <Search className="h-4 w-4" strokeWidth={1.7} />
        </button>

        <NavLink
          to="/alerts"
          title="Notifications & alert rules"
          aria-label="Notifications"
          className="relative p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]"
        >
          <Bell className="h-4 w-4" strokeWidth={1.7} />
          {unread > 0 && (
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--accent-coral)]" />
          )}
        </NavLink>

        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label="Toggle theme"
          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" strokeWidth={1.7} /> : <Moon className="h-4 w-4" strokeWidth={1.7} />}
        </button>

        <NavLink
          to="/settings"
          title="Settings & privacy"
          aria-label="Settings"
          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)]"
        >
          <Settings className="h-4 w-4" strokeWidth={1.7} />
        </NavLink>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle mobile menu"
          className="md:hidden p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Responsive mobile drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-x-0 top-[56px] bottom-0 z-40 bg-[var(--bg-base)]/96 backdrop-blur-lg p-5 overflow-y-auto space-y-5">
          <div className="space-y-1">
            {PRIMARY_NAV.map((item) => (
              <NavLink key={item.to} to={item.to} className="block px-3 py-2.5 rounded-lg text-sm font-medium hover:bg-[var(--bg-surface)]">
                {item.label}
              </NavLink>
            ))}
          </div>
          {MORE_GROUPS.map((g) => (
            <div key={g.heading}>
              <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] px-3 mb-1">{g.heading}</div>
              {g.items.map((sub) => (
                <NavLink key={sub.to} to={sub.to} className="block px-3 py-2 rounded-lg text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]">
                  {sub.label}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
      )}
    </header>
  );
}
