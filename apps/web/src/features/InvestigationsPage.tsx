import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Download,
  FileText,
  LayoutGrid,
  Link2,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { api, relativeTime } from '../services/api';
import { Panel } from '../components/ui';

type BoardNode = { id: string; type: string; label: string; x: number; y: number; provenance?: string };
type BoardEdge = { from: string; to: string; label?: string };

const NODE_COLORS: Record<string, string> = {
  application: '#5B8FFF',
  destination: '#42E8A3',
  finding: '#F7BE63',
  hypothesis: '#9D7DFF',
  host: '#38DCF2',
};

const STAGES = [
  { id: 'define', label: '1. Define Objective' },
  { id: 'collect', label: '2. Collect Evidence' },
  { id: 'analyze', label: '3. Analyze Relationships' },
  { id: 'conclude', label: '4. Record Conclusions' },
  { id: 'report', label: '5. Produce Report' },
] as const;

export function InvestigationsPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { data, refetch } = useQuery({ queryKey: ['investigations'], queryFn: api.investigations });
  const { data: appsData } = useQuery({ queryKey: ['apps-inv'], queryFn: () => api.applications('', true, false) });
  const list = data?.investigations || [];
  const [selectedId, setSelectedId] = useState<string>(params.get('case') || '');

  useEffect(() => {
    const cid = params.get('case');
    if (cid) setSelectedId(cid);
  }, [params]);

  const active = list.find((i: any) => i.id === selectedId) || list[0];
  const nodes: BoardNode[] = active?.board?.nodes || [];
  const edges: BoardEdge[] = active?.board?.edges || [];

  const { data: suggData } = useQuery({
    queryKey: ['inv-sugg', active?.id],
    queryFn: () => api.investigationSuggestions(active.id),
    enabled: !!active?.id,
  });

  const [newTitle, setNewTitle] = useState('');
  const [nodeType, setNodeType] = useState('application');
  const [nodeLabel, setNodeLabel] = useState('');
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteKind, setNoteKind] = useState('observed_fact');
  const [saveMsg, setSaveMsg] = useState('');
  const [dragState, setDragState] = useState<{ id: string; ox: number; oy: number } | null>(null);
  const [reportMd, setReportMd] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [objDraft, setObjDraft] = useState('');
  const [scopeDraft, setScopeDraft] = useState('');
  const canvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (active) {
      setObjDraft(active.objective || active.description || '');
      setScopeDraft(active.scope || '');
      setSelectedNodeId(null);
      setLinkFrom(null);
    }
  }, [active?.id]);

  const flashSaved = (msg = 'Saved to PostgreSQL') => {
    setSaveMsg(msg);
    setTimeout(() => setSaveMsg(''), 2000);
  };

  const startTemplate = async (label: string) => {
    const topApp = appsData?.applications?.[0]?.name || 'chrome.exe';
    const res = await api.createInvestigationFromEntity('application', topApp);
    setSelectedId(res.id);
    flashSaved(`Created from ${label}`);
    refetch();
  };

  const create = async () => {
    if (!newTitle.trim()) return;
    const res = await api.createInvestigation({
      title: newTitle.trim(),
      objective: 'Define investigation objective and collect supporting evidence.',
      stage: 'define',
      priority: 'medium',
      board: {
        nodes: [{ id: `host-${Date.now()}`, type: 'host', label: 'Primary Host', x: 70, y: 150, provenance: 'live' }],
        edges: [],
      },
    });
    setNewTitle('');
    setSelectedId(res.id);
    refetch();
  };

  const saveBoard = async (nextNodes: BoardNode[], nextEdges: BoardEdge[]) => {
    if (!active) return;
    await api.updateInvestigation(active.id, { board: { nodes: nextNodes, edges: nextEdges } });
    flashSaved('Board saved');
    refetch();
  };

  const addNode = async () => {
    if (!active || !nodeLabel.trim()) return;
    const n: BoardNode = {
      id: `${nodeType}-${Date.now()}`,
      type: nodeType,
      label: nodeLabel.trim(),
      x: 120 + (nodes.length % 4) * 175,
      y: 60 + Math.floor(nodes.length / 4) * 95,
      provenance: nodeType === 'hypothesis' ? 'hypothesis' : 'observed',
    };
    setNodeLabel('');
    await saveBoard([...nodes, n], edges);
  };

  const removeNode = async (id: string) => {
    await saveBoard(
      nodes.filter((n) => n.id !== id),
      edges.filter((e) => e.from !== id && e.to !== id)
    );
    setSelectedNodeId(null);
  };

  const autoLayout = async () => {
    const hosts = nodes.filter((n) => n.type === 'host');
    const apps = nodes.filter((n) => n.type === 'application');
    const rest = nodes.filter((n) => n.type !== 'host' && n.type !== 'application');
    const laid: BoardNode[] = [
      ...hosts.map((n, i) => ({ ...n, x: 56, y: 140 + i * 90 })),
      ...apps.map((n, i) => ({ ...n, x: 290, y: 80 + i * 90 })),
      ...rest.map((n, i) => ({ ...n, x: 540, y: 40 + i * 74 })),
    ];
    await saveBoard(laid, edges);
  };

  const handleNodeClick = async (id: string) => {
    if (linkFrom) {
      if (linkFrom === id) {
        setLinkFrom(null);
        return;
      }
      const exists = edges.some((e) => (e.from === linkFrom && e.to === id) || (e.from === id && e.to === linkFrom));
      if (!exists) {
        await saveBoard(nodes, [...edges, { from: linkFrom, to: id, label: 'linked' }]);
      }
      setLinkFrom(null);
      return;
    }
    setSelectedNodeId(id);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragState || !canvasRef.current || !active) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(12, Math.min(rect.width - 160, e.clientX - rect.left - dragState.ox));
    const ny = Math.max(12, Math.min(rect.height - 60, e.clientY - rect.top - dragState.oy));
    const el = document.getElementById(`ev-node-${dragState.id}`);
    if (el) {
      el.style.left = `${nx}px`;
      el.style.top = `${ny}px`;
    }
  };

  const onPointerUp = async (e: React.PointerEvent) => {
    if (!dragState || !canvasRef.current || !active) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = Math.max(12, Math.min(rect.width - 160, e.clientX - rect.left - dragState.ox));
    const ny = Math.max(12, Math.min(rect.height - 60, e.clientY - rect.top - dragState.oy));
    const updated = nodes.map((n) => (n.id === dragState.id ? { ...n, x: Math.round(nx), y: Math.round(ny) } : n));
    setDragState(null);
    await saveBoard(updated, edges);
  };

  const addNote = async () => {
    if (!active || !noteText.trim()) return;
    const nextNotes = [...(active.notes || []), { kind: noteKind, text: noteText.trim(), ts: new Date().toISOString() }];
    await api.updateInvestigation(active.id, { notes: nextNotes });
    setNoteText('');
    flashSaved('Note saved');
    refetch();
  };

  const openReport = async () => {
    if (!active) return;
    const rep = await api.investigationReport(active.id);
    setReportMd(rep.markdown || '');
    setReportOpen(true);
    await api.updateInvestigation(active.id, { stage: 'report' });
    refetch();
  };

  const downloadReport = () => {
    const blob = new Blob([reportMd], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `netspectre-case-${(active?.title || 'report').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const stage = active?.stage || 'collect';
  const suggestions: any[] = suggData?.suggestions || [];

  return (
    <div className="p-4 lg:p-5 space-y-3.5 max-w-[1680px] mx-auto">
      {/* Header & Purpose */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-xl font-semibold">Investigation Studio</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            Investigations allow you to collect network observations, applications, destinations and security findings into one evidence-based case. Explore relationships, document observations vs hypotheses, and produce a structured report.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {saveMsg && <span className="font-mono-tech text-[10px] text-[var(--accent-green)] flex items-center gap-1"><Save className="h-3 w-3" /> {saveMsg}</span>}
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New case title..." className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs w-44 outline-none" />
          <button onClick={create} className="px-3 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] font-semibold text-xs flex items-center gap-1">
            <Plus className="h-3.5 w-3.5" /> New Case
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <Panel innerClassName="p-8 space-y-6">
          <div className="max-w-2xl mx-auto text-center">
            <Briefcase className="h-8 w-8 mx-auto text-[var(--accent-cyan)] mb-3" />
            <h2 className="font-display text-lg font-bold">Start an Evidence-Based Case</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              Investigations allow you to collect network observations, applications, destinations and security findings into one evidence-based case. You can explore their relationships, document observations, evaluate hypotheses and produce an investigation report.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 max-w-3xl mx-auto">
            {[
              ['Application Behavior', 'Auto-loads the top active app, its host link, contacted IPs, and findings.'],
              ['Suspicious Destination', 'Start from any IP in Atlas/Graph to trace owning processes and ports.'],
              ['Security Finding Review', 'Correlate observation-only findings with application history.'],
            ].map(([title, desc]) => (
              <button
                key={title}
                onClick={() => startTemplate(title)}
                className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 hover:border-[var(--accent-cyan)]/45 text-left transition-colors"
              >
                <div className="font-display text-sm font-semibold text-[var(--text-primary)]">{title}</div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-1">{desc}</div>
                <div className="mt-3 text-[11px] font-mono-tech text-[var(--accent-cyan)]">Launch template →</div>
              </button>
            ))}
          </div>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5">
          {/* Cases list */}
          <Panel className="xl:col-span-3 max-h-[680px]" innerClassName="divide-y divide-[var(--border-subtle)]/50 overflow-y-auto">
            {list.map((inv: any) => (
              <div
                key={inv.id}
                onClick={() => setSelectedId(inv.id)}
                className={`p-3 cursor-pointer flex items-start justify-between gap-2 ${active?.id === inv.id ? 'bg-[var(--accent-cyan)]/12' : 'hover:bg-[var(--bg-surface)]/45'}`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{inv.title}</div>
                  <div className="font-mono-tech text-[9.5px] text-[var(--text-muted)] uppercase mt-0.5">
                    {inv.status} · {(inv.board?.nodes || []).length} nodes · {relativeTime(inv.updated_at)}
                  </div>
                </div>
                {confirmDelete === inv.id ? (
                  <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                    <button onClick={async () => { await api.deleteInvestigation(inv.id); setConfirmDelete(null); setSelectedId(''); refetch(); }} className="px-1.5 py-0.5 rounded text-[9px] bg-[var(--accent-coral)] text-white">Del</button>
                    <button onClick={() => setConfirmDelete(null)} className="px-1.5 py-0.5 rounded text-[9px] bg-[var(--bg-surface)]">No</button>
                  </div>
                ) : (
                  <button onClick={(e) => { e.stopPropagation(); setConfirmDelete(inv.id); }} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-coral)]" title="Delete case">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </Panel>

          {/* Active Guided Investigation Workspace */}
          {active && (
            <div className="xl:col-span-9 space-y-3">
              {/* 5-Stage Guided Workflow Stepper */}
              <Panel innerClassName="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {STAGES.map((st) => (
                    <button
                      key={st.id}
                      onClick={async () => {
                        await api.updateInvestigation(active.id, { stage: st.id });
                        if (st.id === 'report') openReport();
                        else refetch();
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-medium flex items-center gap-1 transition-colors ${
                        stage === st.id
                          ? 'bg-[var(--accent-cyan)]/16 text-[var(--accent-cyan)] border border-[var(--accent-cyan)]/40'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {stage === st.id && <CheckCircle2 className="h-3 w-3" />}
                      {st.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <select value={active.status} onChange={async (e) => { await api.updateInvestigation(active.id, { status: e.target.value }); refetch(); }} className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-tech text-[10px] uppercase">
                    <option value="open">Open</option>
                    <option value="investigating">Investigating</option>
                    <option value="monitoring">Monitoring</option>
                    <option value="resolved">Resolved</option>
                    <option value="archived">Archived</option>
                  </select>
                  <button onClick={openReport} className="px-2.5 py-1 rounded-lg bg-[var(--accent-blue)] text-white text-[11px] font-medium flex items-center gap-1">
                    <FileText className="h-3 w-3" /> Report
                  </button>
                </div>
              </Panel>

              {/* Stage 1 Objective editor (compact inline when on define stage) */}
              {stage === 'define' && (
                <Panel innerClassName="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-5">
                    <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Objective</label>
                    <input value={objDraft} onChange={(e) => setObjDraft(e.target.value)} placeholder="What question should this case answer?" className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
                  </div>
                  <div className="md:col-span-4">
                    <label className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Scope</label>
                    <input value={scopeDraft} onChange={(e) => setScopeDraft(e.target.value)} placeholder="Apps, IPs, time window…" className="mt-1 w-full px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
                  </div>
                  <div className="md:col-span-3 flex gap-2">
                    <button onClick={async () => { await api.updateInvestigation(active.id, { objective: objDraft, scope: scopeDraft, stage: 'collect' }); flashSaved('Objective saved'); refetch(); }} className="flex-1 py-1.5 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] text-xs font-semibold">
                      Save & Next →
                    </button>
                  </div>
                </Panel>
              )}

              {/* Evidence Canvas Toolbar */}
              <Panel innerClassName="p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select value={nodeType} onChange={(e) => setNodeType(e.target.value)} className="px-2 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] font-mono-tech text-[10px]">
                    <option value="application">Application</option>
                    <option value="destination">Destination IP</option>
                    <option value="finding">Finding</option>
                    <option value="hypothesis">Hypothesis</option>
                  </select>
                  <input value={nodeLabel} onChange={(e) => setNodeLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNode()} placeholder="Add evidence card..." className="px-2.5 py-1 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none w-44" />
                  <button onClick={addNode} className="px-2.5 py-1 rounded-lg bg-[var(--accent-cyan)]/16 border border-[var(--accent-cyan)]/40 text-[var(--accent-cyan)] text-[11px] font-medium">
                    + Add Node
                  </button>
                  <button onClick={autoLayout} className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1">
                    <LayoutGrid className="h-3 w-3" /> Auto-Layout
                  </button>
                  {linkFrom && <span className="font-mono-tech text-[10px] text-[var(--accent-green)]">Click target card to link…</span>}
                </div>
                <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{nodes.length} entities · {edges.length} links</span>
              </Panel>

              {/* Main Evidence Board + Next Steps Sidebar */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div
                  ref={canvasRef}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  className="lg:col-span-9 relative h-[360px] rounded-2xl border border-[var(--border-bright)] overflow-hidden select-none"
                  style={{
                    backgroundColor: 'var(--bg-base)',
                    backgroundImage: 'radial-gradient(rgba(56,220,242,0.14) 1px, transparent 1px)',
                    backgroundSize: '24px 24px',
                  }}
                >
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    {edges.map((e, i) => {
                      const a = nodes.find((n) => n.id === e.from);
                      const b = nodes.find((n) => n.id === e.to);
                      if (!a || !b) return null;
                      const x1 = a.x + 76, y1 = a.y + 26;
                      const x2 = b.x + 76, y2 = b.y + 26;
                      const cx = (x1 + x2) / 2;
                      return (
                        <path
                          key={i}
                          d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke={a.type === 'hypothesis' || b.type === 'hypothesis' ? '#9D7DFF' : '#38DCF2'}
                          strokeOpacity="0.6"
                          strokeWidth="1.8"
                          strokeDasharray={a.type === 'hypothesis' || b.type === 'hypothesis' ? '5 4' : undefined}
                        />
                      );
                    })}
                  </svg>

                  {nodes.map((n) => {
                    const col = NODE_COLORS[n.type] || '#38DCF2';
                    return (
                      <div
                        id={`ev-node-${n.id}`}
                        key={n.id}
                        style={{ left: n.x, top: n.y, borderColor: linkFrom === n.id ? '#42E8A3' : selectedNodeId === n.id ? col : `${col}66` }}
                        onPointerDown={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          setDragState({ id: n.id, ox: e.clientX - rect.left, oy: e.clientY - rect.top });
                        }}
                        onClick={() => handleNodeClick(n.id)}
                        className="absolute w-[156px] rounded-xl border bg-[var(--bg-elevated)]/95 px-3 py-2 cursor-grab active:cursor-grabbing shadow-lg"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono-tech text-[9px] uppercase tracking-wider" style={{ color: col }}>{n.type}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); setLinkFrom(linkFrom === n.id ? null : n.id); }}
                            className="text-[var(--text-muted)] hover:text-[var(--accent-green)]"
                            title="Link to another node"
                          >
                            <Link2 className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="text-[11.5px] font-semibold text-[var(--text-primary)] truncate mt-0.5">{n.label}</div>
                      </div>
                    );
                  })}
                </div>

                {/* Contextual Next Steps & Selected Node Inspector */}
                <Panel className="lg:col-span-3 h-[360px]" innerClassName="p-3 flex flex-col overflow-hidden">
                  {selectedNode ? (
                    <div className="space-y-2.5 text-xs flex-1 overflow-y-auto">
                      <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-2">
                        <div className="min-w-0">
                          <div className="font-mono-tech text-[9px] uppercase text-[var(--accent-cyan)]">{selectedNode.type}</div>
                          <div className="font-semibold break-all mt-0.5">{selectedNode.label}</div>
                        </div>
                        <button onClick={() => setSelectedNodeId(null)} className="text-[var(--text-muted)]"><X className="h-3.5 w-3.5" /></button>
                      </div>
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">Provenance: {selectedNode.provenance || 'observed'}</div>
                      <button onClick={() => setLinkFrom(selectedNode.id)} className="w-full py-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] hover:border-[var(--accent-green)]/45">
                        Link Relationship
                      </button>
                      <button onClick={() => removeNode(selectedNode.id)} className="w-full py-1.5 rounded border border-[var(--accent-coral)]/40 text-[var(--accent-coral)] text-[11px] hover:bg-[var(--accent-coral)]/10">
                        Remove Card
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col h-full overflow-y-auto">
                      <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--accent-cyan)] mb-2">
                        Suggested Next Steps
                      </div>
                      <div className="space-y-2">
                        {suggestions.map((s, i) => (
                          <div key={i} className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] space-y-1">
                            <div className="text-[11px] font-semibold text-[var(--text-primary)]">{s.title}</div>
                            <div className="text-[10px] text-[var(--text-secondary)]">{s.reason}</div>
                            {s.action_url && (
                              <button onClick={() => nav(s.action_url)} className="text-[10px] font-mono-tech text-[var(--accent-cyan)] flex items-center gap-0.5 hover:underline">
                                Open <ArrowRight className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Panel>
              </div>

              {/* Observations & Hypotheses Log */}
              <Panel innerClassName="p-3.5 space-y-2">
                <div className="flex gap-2">
                  <select value={noteKind} onChange={(e) => setNoteKind(e.target.value)} className="px-2 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] font-mono-tech text-[10px]">
                    <option value="observed_fact">Observed Fact</option>
                    <option value="external_intel">External Intel</option>
                    <option value="hypothesis">Hypothesis</option>
                  </select>
                  <input value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} placeholder="Log evidence note or hypothesis..." className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none" />
                  <button onClick={addNote} className="px-3 py-1.5 rounded-lg bg-[var(--accent-blue)] text-white text-xs font-medium">Save Note</button>
                </div>
                <div className="max-h-[120px] overflow-y-auto space-y-1.5">
                  {(active.notes || []).map((n: any, idx: number) => (
                    <div key={idx} className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)] text-[11px] flex justify-between gap-2">
                      <span>
                        <strong className="font-mono-tech text-[9.5px] uppercase mr-2" style={{ color: n.kind === 'hypothesis' ? '#9D7DFF' : 'var(--accent-cyan)' }}>
                          {(n.kind || 'note').replace('_', ' ')}
                        </strong>
                        {n.text}
                      </span>
                      <span className="font-mono-tech text-[9.5px] text-[var(--text-muted)] shrink-0">{n.ts ? new Date(n.ts).toLocaleTimeString() : ''}</span>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      {/* Structured Report Preview Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] rounded-2xl border border-[var(--border-bright)] bg-[var(--bg-elevated)] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="font-display text-sm font-semibold">Structured Investigation Report</div>
              <div className="flex items-center gap-2">
                <button onClick={downloadReport} className="px-3 py-1 rounded-lg bg-[var(--accent-cyan)] text-[#060A10] text-xs font-semibold flex items-center gap-1">
                  <Download className="h-3.5 w-3.5" /> Export .md
                </button>
                <button onClick={() => setReportOpen(false)} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <pre className="flex-1 overflow-y-auto p-5 text-xs font-mono-tech whitespace-pre-wrap text-[var(--text-primary)] leading-relaxed">
              {reportMd}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
