import React from 'react';
import { Download, FileText } from 'lucide-react';
import { Panel } from '../components/ui';

const EXPORTS = [
  { title: 'Network Activity Summary', desc: 'Overview metrics, provenance, top apps, and measurement limitations.', url: '/api/v1/exports/summary?fmt=html', fmt: 'HTML' },
  { title: 'Network Activity Summary (JSON)', desc: 'Machine-readable snapshot of current host telemetry.', url: '/api/v1/exports/summary?fmt=json', fmt: 'JSON' },
  { title: 'Applications Report (CSV)', desc: 'Observed applications, connection counts, and timestamps.', url: '/api/v1/exports/applications?fmt=csv', fmt: 'CSV' },
  { title: 'Connections Export (CSV)', desc: 'Full observed TCP/UDP endpoints with lifecycle status.', url: '/api/v1/exports/connections?fmt=csv', fmt: 'CSV' },
  { title: 'Connections Export (JSON)', desc: 'Structured connection records with provenance.', url: '/api/v1/exports/connections?fmt=json', fmt: 'JSON' },
  { title: 'Security Findings Report (CSV)', desc: 'All explainable findings, severities, and rules.', url: '/api/v1/exports/findings?fmt=csv', fmt: 'CSV' },
];

export function ReportsPage() {
  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div>
        <h1 className="font-display text-xl font-bold">Reports & Export Studio</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          All exports are generated directly from real PostgreSQL records with explicit provenance and limitations.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {EXPORTS.map((ex) => (
          <Panel key={ex.url} innerClassName="p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between">
                <FileText className="h-5 w-5 text-[var(--accent-cyan)]" />
                <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]">{ex.fmt}</span>
              </div>
              <h2 className="font-display text-sm font-semibold mt-3">{ex.title}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">{ex.desc}</p>
            </div>
            <a
              href={ex.url}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--accent-cyan)]/14 border border-[var(--accent-cyan)]/35 text-[var(--accent-cyan)] text-xs font-medium hover:bg-[var(--accent-cyan)]/22"
            >
              <Download className="h-3.5 w-3.5" /> Download {ex.fmt}
            </a>
          </Panel>
        ))}
      </div>
    </div>
  );
}
