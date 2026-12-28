import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ArrowUpRight, Briefcase, Sparkles, Network, Box } from 'lucide-react';
import { useAppStore, redactPath } from '../stores/appStore';
import { ProvenanceBadge, SeverityBadge } from './ui';
import { api } from '../services/api';

export function InspectorDrawer() {
  const { selectedEntity, inspectorOpen, setInspectorOpen, maskPaths } = useAppStore();
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();

  if (!inspectorOpen || !selectedEntity) return null;

  const startInvestigation = async () => {
    setCreating(true);
    try {
      const res = await api.createInvestigationFromEntity(selectedEntity.type, selectedEntity.label);
      setInspectorOpen(false);
      nav(`/investigations?case=${encodeURIComponent(res.id)}`);
    } finally {
      setCreating(false);
    }
  };

  const explainWithAI = () => {
    const label = selectedEntity.label;
    const type = selectedEntity.type;
    // Close the drawer so it NEVER overlaps the AI conversation!
    setInspectorOpen(false);
    nav(`/ai-analyst?analyze=${encodeURIComponent(label)}&type=${encodeURIComponent(type)}`);
  };

  return (
    <aside className="fixed right-4 top-[68px] bottom-4 w-[336px] max-w-[90vw] z-40 ns-shell">
      <div className="ns-core h-full flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
          <div className="min-w-0">
            <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[var(--accent-cyan)]">
              {selectedEntity.type} Inspector
            </div>
            <div className="font-display text-sm font-semibold text-[var(--text-primary)] truncate max-w-[235px]">
              {selectedEntity.label}
            </div>
          </div>
          <button
            onClick={() => setInspectorOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]"
            aria-label="Close inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <ProvenanceBadge type={selectedEntity.meta?.provenance || 'live'} />
            {selectedEntity.meta?.risk && selectedEntity.meta.risk !== 'none' && (
              <SeverityBadge severity={selectedEntity.meta.risk} />
            )}
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 p-3 space-y-2">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Entity Properties
            </div>
            {Object.entries(selectedEntity.meta || {}).map(([k, v]) => {
              if (v === null || v === undefined || v === '' || typeof v === 'object') return null;
              const strVal = k.includes('path') ? redactPath(String(v), maskPaths) : String(v);
              return (
                <div key={k} className="flex justify-between gap-2">
                  <span className="text-[var(--text-secondary)] capitalize">{k.replace(/_/g, ' ')}</span>
                  <span className="font-mono-tech text-[var(--text-primary)] text-right break-all max-w-[180px]">
                    {strVal}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="space-y-2 pt-1">
            <button
              disabled={creating}
              onClick={startInvestigation}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] border border-[var(--accent-cyan)]/35 hover:bg-[var(--accent-cyan)]/25 transition-colors font-medium disabled:opacity-50"
            >
              <span className="flex items-center gap-2"><Briefcase className="h-3.5 w-3.5" /> {creating ? 'Building evidence graph...' : 'Start Investigation'}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={explainWithAI}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-[var(--accent-blue)]/14 text-[var(--accent-blue)] border border-[var(--accent-blue)]/35 hover:bg-[var(--accent-blue)]/22 transition-colors font-medium"
            >
              <span className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5" /> Explain with Local AI Analyst</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={() => { setInspectorOpen(false); nav('/network'); }}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-cyan)]/45"
              >
                <Network className="h-3.5 w-3.5" /> 2D Graph
              </button>
              <button
                onClick={() => { setInspectorOpen(false); nav('/universe'); }}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--accent-cyan)]/45"
              >
                <Box className="h-3.5 w-3.5" /> 3D Focus
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
