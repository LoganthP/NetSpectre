import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cable } from 'lucide-react';
import { api, formatBps, formatBytes } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';

export function InterfacesPage() {
  const { data } = useQuery({ queryKey: ['interfaces'], queryFn: api.interfaces, refetchInterval: 4000 });
  const ifs = data?.interfaces || [];

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div>
        <h1 className="font-display text-xl font-bold">Network Interface Monitor</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Deduplicated host adapters from Win32 GetIfTable2 / Linux /proc/net/dev (NDIS filter shims excluded).
        </p>
      </div>

      {ifs.length === 0 ? (
        <Panel><EmptyState icon={<Cable className="h-6 w-6" />} title="No interfaces reported yet" description="Connect your native host agent to monitor adapters." /></Panel>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {ifs.map((i: any) => (
            <Panel key={i.id} innerClassName="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold truncate">{i.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{i.description}</div>
                </div>
                <ProvenanceBadge type={i.status === 'up' ? 'live' : 'offline'} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono-tech">
                <div className="p-2 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                  <div className="text-[9px] text-[var(--text-muted)] uppercase">Download</div>
                  <div className="text-[var(--accent-green)] mt-0.5">{formatBps(i.rx_rate_bps)}</div>
                  <div className="text-[10px] text-[var(--text-secondary)]">{formatBytes(i.rx_bytes)}</div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                  <div className="text-[9px] text-[var(--text-muted)] uppercase">Upload</div>
                  <div className="text-[var(--accent-cyan)] mt-0.5">{formatBps(i.tx_rate_bps)}</div>
                  <div className="text-[10px] text-[var(--text-secondary)]">{formatBytes(i.tx_bytes)}</div>
                </div>
              </div>
              <div className="text-[10px] font-mono-tech text-[var(--text-secondary)] space-y-0.5">
                <div>Type: {i.interface_type} · MTU: {i.mtu || '—'} · MAC: {i.mac || '—'}</div>
                <div className="truncate">IPs: {(i.ips || []).join(', ') || 'none'}</div>
                <div>Packets RX/TX: {i.rx_packets} / {i.tx_packets} · Errors: {i.rx_errors}/{i.tx_errors}</div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
