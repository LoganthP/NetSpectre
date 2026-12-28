import React from 'react';

export function Panel({
  children,
  className = '',
  innerClassName = '',
}: {
  children: React.ReactNode;
  className?: string;
  innerClassName?: string;
}) {
  return (
    <div className={`ns-shell ${className}`}>
      <div className={`ns-core h-full ${innerClassName}`}>{children}</div>
    </div>
  );
}

export function ProvenanceBadge({ type }: { type: string }) {
  const t = (type || 'unavailable').toLowerCase();
  const styles: Record<string, { bg: string; color: string; dot?: string; label: string }> = {
    live: { bg: 'rgba(71,227,161,0.12)', color: 'var(--accent-green)', dot: 'var(--accent-green)', label: 'LIVE' },
    polling: { bg: 'rgba(57,216,237,0.11)', color: 'var(--accent-cyan)', label: 'POLLING' },
    delayed: { bg: 'rgba(244,184,96,0.14)', color: 'var(--accent-amber)', dot: 'var(--accent-amber)', label: 'DELAYED' },
    historical: { bg: 'rgba(86,140,255,0.14)', color: 'var(--accent-blue)', label: 'HISTORICAL' },
    imported: { bg: 'rgba(139,92,246,0.15)', color: '#A78BFA', label: 'IMPORTED' },
    paused: { bg: 'rgba(244,184,96,0.14)', color: 'var(--accent-amber)', label: 'PAUSED' },
    offline: { bg: 'rgba(255,100,124,0.14)', color: 'var(--accent-coral)', label: 'OFFLINE' },
    requires_elevation: { bg: 'rgba(244,184,96,0.12)', color: 'var(--accent-amber)', label: 'REQUIRES ELEVATION' },
    limited: { bg: 'rgba(86,140,255,0.14)', color: 'var(--accent-blue)', label: 'LIMITED' },
    optional: { bg: 'rgba(57,216,237,0.12)', color: 'var(--accent-cyan)', label: 'OPTIONAL' },
    unsupported: { bg: 'rgba(143,163,184,0.14)', color: 'var(--text-secondary)', label: 'UNSUPPORTED' },
    unavailable: { bg: 'rgba(143,163,184,0.14)', color: 'var(--text-secondary)', label: 'UNAVAILABLE' },
    demo: { bg: 'rgba(244,184,96,0.18)', color: 'var(--accent-amber)', label: 'DEMO DATASET' },
  };
  const s = styles[t] || styles.unavailable;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] font-medium tracking-wider uppercase"
      style={{ backgroundColor: s.bg, color: s.color, border: `1px solid ${s.color}33` }}
    >
      {s.dot && (
        <span
          className={`h-1.5 w-1.5 rounded-full ${t === 'live' ? 'ns-pulse' : ''}`}
          style={{ backgroundColor: s.dot }}
        />
      )}
      {s.label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const s = (severity || 'informational').toLowerCase();
  const map: Record<string, string> = {
    critical: 'var(--accent-coral)',
    high: '#FF8A65',
    medium: 'var(--accent-amber)',
    low: 'var(--accent-blue)',
    informational: 'var(--accent-cyan)',
    insufficient_evidence: 'var(--text-secondary)',
  };
  const c = map[s] || map.informational;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-tech text-[10px] font-semibold uppercase tracking-wide"
      style={{ color: c, backgroundColor: `${c}1A`, border: `1px solid ${c}44` }}
    >
      {s.replace('_', ' ')}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      {icon && (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-cyan)]">
          {icon}
        </div>
      )}
      <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
