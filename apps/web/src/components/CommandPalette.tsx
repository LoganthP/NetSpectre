import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ArrowRight, Globe, Network, Box, Activity, Shield, Fingerprint, Clock, Briefcase, Sparkles, FileText, Settings, Sun, Moon } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { api } from '../services/api';

const COMMANDS = [
  { label: 'Command Center (Overview)', route: '/', icon: Activity, group: 'Navigate' },
  { label: '2D Live Network Topology', route: '/network', icon: Network, group: 'Visualize' },
  { label: '3D Network Universe (Focus Mode)', route: '/universe', icon: Box, group: 'Visualize' },
  { label: 'Application Compare Mode', route: '/compare', icon: Activity, group: 'Analyze' },
  { label: 'Network Story Mode', route: '/story', icon: Clock, group: 'Investigate' },
  { label: 'Global Network Atlas', route: '/atlas', icon: Globe, group: 'Visualize' },
  { label: 'Application Explorer', route: '/applications', icon: Activity, group: 'Inspect' },
  { label: 'Connection Explorer', route: '/connections', icon: Network, group: 'Inspect' },
  { label: 'Bandwidth & Analytics Studio', route: '/analytics', icon: Activity, group: 'Analyze' },
  { label: 'Intelligence & Security Findings', route: '/intelligence', icon: Shield, group: 'Analyze' },
  { label: 'Application Network Fingerprints', route: '/fingerprints', icon: Fingerprint, group: 'Analyze' },
  { label: 'Network Time Machine (Replay)', route: '/time-machine', icon: Clock, group: 'Investigate' },
  { label: 'Investigation Studio', route: '/investigations', icon: Briefcase, group: 'Investigate' },
  { label: 'Local AI Analyst (Ollama)', route: '/ai-analyst', icon: Sparkles, group: 'Investigate' },
  { label: 'Reports & Export Studio', route: '/reports', icon: FileText, group: 'System' },
  { label: 'Agent Management & Pairing', route: '/agents', icon: Shield, group: 'System' },
  { label: 'Settings & Privacy Center', route: '/settings', icon: Settings, group: 'System' },
];

export function CommandPalette() {
  const { commandPaletteOpen, setCommandPaletteOpen, theme, setTheme } = useAppStore();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<any[]>([]);
  const nav = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      api.search(query).then((r) => setHits(r.results || [])).catch(() => setHits([]));
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const filtered = COMMANDS.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()));

  const go = (route: string) => {
    nav(route);
    setCommandPaletteOpen(false);
    setQuery('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/55 backdrop-blur-sm px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl ns-shell"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ns-core overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
            <Search className="h-4 w-4 text-[var(--accent-cyan)]" strokeWidth={1.6} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps, IPs, findings, investigations, or jump to module..."
              className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
            <kbd className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
              ESC
            </kbd>
          </div>
          <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
            {hits.length > 0 && (
              <div className="mb-2">
                <div className="px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                  Live Records
                </div>
                {hits.map((h) => (
                  <button
                    key={`${h.type}-${h.id}`}
                    onClick={() => go(h.route)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-[var(--bg-surface)] transition-colors"
                  >
                    <div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">{h.title}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">{h.type} · {h.subtitle}</div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  </button>
                ))}
              </div>
            )}

            <div className="px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
              Commands & Views
            </div>
            {filtered.map((c) => {
              const Icon = c.icon;
              return (
                <button
                  key={c.route}
                  onClick={() => go(c.route)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-[var(--bg-surface)] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-3.5 w-3.5 text-[var(--accent-cyan)]" strokeWidth={1.6} />
                    <span className="text-xs text-[var(--text-primary)]">{c.label}</span>
                  </div>
                  <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{c.group}</span>
                </button>
              );
            })}

            <button
              onClick={() => {
                setTheme(theme === 'dark' ? 'light' : 'dark');
                setCommandPaletteOpen(false);
              }}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-[var(--bg-surface)] transition-colors border-t border-[var(--border-subtle)] mt-1 pt-2.5"
            >
              <div className="flex items-center gap-2.5">
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-[var(--accent-amber)]" /> : <Moon className="h-3.5 w-3.5 text-[var(--accent-blue)]" />}
                <span className="text-xs text-[var(--text-primary)]">Switch to {theme === 'dark' ? 'Spectral Daylight (Light)' : 'Spectral Midnight (Dark)'}</span>
              </div>
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">Theme</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
