import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Trash2, Sun, Moon, Monitor, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { Panel } from '../components/ui';
import { useAppStore } from '../stores/appStore';

export function SettingsPage() {
  const { theme, setTheme, reducedMotion, setReducedMotion, maskPaths, setMaskPaths } = useAppStore();
  const { data: diag, refetch } = useQuery({ queryKey: ['diagnostics'], queryFn: api.diagnostics });
  const [msg, setMsg] = useState('');

  const purge = async () => {
    if (!window.confirm('Delete all recorded telemetry sessions, connections, snapshots, and findings?')) return;
    const res = await api.purgeAll();
    setMsg(res.message);
    refetch();
  };

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold">Settings, Privacy & Build Identity</h1>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-cyan)]/10 border border-[var(--accent-cyan)]/30 font-mono-tech text-[10px] text-[var(--accent-cyan)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          v{__NETSPECTRE_VERSION__} · build {__NETSPECTRE_BUILD_ID__}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel innerClassName="p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold">Appearance & Accessibility</h2>
          <div className="flex gap-2">
            {([['dark', 'Spectral Midnight', Moon], ['light', 'Spectral Daylight', Sun], ['system', 'System', Monitor]] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setTheme(id)}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-medium ${
                  theme === id
                    ? 'bg-[var(--accent-cyan)]/15 border-[var(--accent-cyan)]/40 text-[var(--accent-cyan)]'
                    : 'bg-[var(--bg-base)]/60 border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between text-xs cursor-pointer py-1">
            <span>Reduced Motion (pause animations & transitions)</span>
            <input type="checkbox" checked={reducedMotion} onChange={(e) => setReducedMotion(e.target.checked)} className="accent-[var(--accent-cyan)]" />
          </label>
          <label className="flex items-center justify-between text-xs cursor-pointer py-1">
            <span>Mask user home directory in executable paths</span>
            <input type="checkbox" checked={maskPaths} onChange={(e) => setMaskPaths(e.target.checked)} className="accent-[var(--accent-cyan)]" />
          </label>
        </Panel>

        <Panel innerClassName="p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold">Privacy & Build Verification</h2>
          <div className="p-3 rounded-xl bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] font-mono-tech text-[11px] space-y-1">
            <div><span className="text-[var(--text-muted)]">Frontend Version:</span> {__NETSPECTRE_VERSION__}</div>
            <div><span className="text-[var(--text-muted)]">Build ID:</span> <span className="text-[var(--accent-cyan)]">{__NETSPECTRE_BUILD_ID__}</span></div>
            <div><span className="text-[var(--text-muted)]">Built At:</span> {new Date(__NETSPECTRE_BUILD_TIME__).toLocaleString()}</div>
          </div>
          <button onClick={purge} className="px-4 py-2 rounded-lg bg-[var(--accent-coral)]/15 border border-[var(--accent-coral)]/40 text-[var(--accent-coral)] text-xs font-semibold flex items-center gap-2">
            <Trash2 className="h-3.5 w-3.5" /> Purge All Recorded Telemetry
          </button>
          {msg && <div className="text-xs font-mono-tech text-[var(--accent-green)]">{msg}</div>}
        </Panel>
      </div>

      <Panel innerClassName="p-5 space-y-3">
        <h2 className="font-display text-sm font-semibold">PostgreSQL Diagnostics</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 font-mono-tech text-xs">
          {Object.entries(diag?.counts || {}).map(([k, v]) => (
            <div key={k} className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
              <div className="text-[10px] text-[var(--text-muted)] uppercase">{k}</div>
              <div className="text-base text-[var(--accent-cyan)] mt-0.5">{Number(v).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
