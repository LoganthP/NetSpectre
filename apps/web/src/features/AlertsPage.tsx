import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, Check, Plus, Trash2 } from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel, SeverityBadge } from '../components/ui';

export function AlertsPage() {
  const { data, refetch } = useQuery({ queryKey: ['alerts'], queryFn: api.alerts, refetchInterval: 5000 });
  const [name, setName] = useState('');
  const [ruleType, setRuleType] = useState('port_match');
  const [value, setValue] = useState('8083');
  const [severity, setSeverity] = useState('informational');

  const addRule = async () => {
    if (!name.trim()) return;
    const condition =
      ruleType === 'port_match' ? { port: Number(value) } :
      ruleType === 'app_match' ? { app_name: value } :
      ruleType === 'bandwidth_threshold' ? { threshold_mbps: Number(value) } : {};
    await api.createAlertRule({ name: name.trim(), rule_type: ruleType, condition, severity, cooldown_seconds: 120 });
    setName('');
    refetch();
  };

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <h1 className="font-display text-xl font-bold">Smart Alert Center</h1>

      <Panel innerClassName="p-4 space-y-3">
        <div className="font-display text-sm font-semibold">Create Alert Rule</div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name..." className="px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
          <select value={ruleType} onChange={(e) => setRuleType(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
            <option value="port_match">Port Match</option>
            <option value="app_match">Application Name</option>
            <option value="new_destination">New Public Destination</option>
            <option value="new_app">New Application</option>
            <option value="bandwidth_threshold">Bandwidth Threshold (Mbps)</option>
          </select>
          <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Port / App / Mbps" className="px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none font-mono-tech" />
          <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs">
            <option value="informational">Informational</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <button onClick={addRule} className="px-3 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#080D14] font-semibold text-xs flex items-center justify-center gap-1">
            <Plus className="h-3.5 w-3.5" /> Add Rule
          </button>
        </div>
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-7" innerClassName="divide-y divide-[var(--border-subtle)]/60">
          <div className="px-4 py-3 font-display text-sm font-semibold">Alert History ({data?.alerts?.length || 0})</div>
          {(data?.alerts || []).length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              <Bell className="h-5 w-5 mx-auto mb-2 opacity-50" /> No alerts triggered yet.
            </div>
          ) : (
            data!.alerts.map((a: any) => (
              <div key={a.id} className="p-4 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2"><SeverityBadge severity={a.severity} /><span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{relativeTime(a.created_at)}</span></div>
                  <div className="text-xs font-semibold mt-1">{a.title}</div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">{a.reason}</div>
                </div>
                {!a.acknowledged && (
                  <button onClick={async () => { await api.ackAlert(a.id); refetch(); }} className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] flex items-center gap-1">
                    <Check className="h-3 w-3 text-[var(--accent-green)]" /> Ack
                  </button>
                )}
              </div>
            ))
          )}
        </Panel>

        <Panel className="xl:col-span-5" innerClassName="divide-y divide-[var(--border-subtle)]/60">
          <div className="px-4 py-3 font-display text-sm font-semibold">Active Rules ({data?.rules?.length || 0})</div>
          {(data?.rules || []).map((r: any) => (
            <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-medium">{r.name}</div>
                <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">{r.rule_type} · {JSON.stringify(r.condition)}</div>
              </div>
              <button onClick={async () => { await api.deleteAlertRule(r.id); refetch(); }} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-coral)]">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </Panel>
      </div>
    </div>
  );
}
