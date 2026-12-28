import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Check,
  Copy,
  Database,
  Gauge,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Zap,
} from 'lucide-react';
import { api } from '../services/api';
import { Panel, ProvenanceBadge } from '../components/ui';

const INSTANT_PROMPTS = [
  'How many active connections are there?',
  'Which application has the most connections?',
  'What is the current download rate?',
  'Which destinations did chrome contact?',
  'How many open findings are there?',
];

const LLM_PROMPTS = [
  'Briefly explain the top active applications and what deserves review.',
  'Summarize the current informational findings and their limitations.',
  'Compare chrome.exe vs brave.exe activity based on recorded counts.',
];

export function AIAnalystPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: health, refetch: recheck, isFetching } = useQuery({
    queryKey: ['ai-health'],
    queryFn: api.aiHealth,
    refetchInterval: 15000,
  });

  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [loadingAction, setLoadingAction] = useState('');
  const [bench, setBench] = useState<any>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [activeContext, setActiveContext] = useState<any>(null);
  const autoTriggeredRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);

  const activeModel = model || health?.selected_model || health?.recommended_model || '';

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const ask = async (text?: string, contextEntity?: any) => {
    const q = (text ?? prompt).trim();
    if (!q || streaming) return;
    setPrompt('');
    setStreaming(true);

    const userMsg = { role: 'user', content: q };
    let assistantIdx = 0;
    setMessages((m) => {
      assistantIdx = m.length + 1;
      return [
        ...m,
        userMsg,
        { role: 'assistant', content: '', category: '', model: '', provenance: '', refs: [], metrics: null, error: '', streaming: true },
      ];
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await fetch('/api/v1/ai/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ prompt: q, model: activeModel, context_entity: contextEntity || activeContext || undefined }),
      });
      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const ev = JSON.parse(line);
            setMessages((prev) => {
              const copy = [...prev];
              const target = { ...copy[assistantIdx] };
              if (ev.type === 'meta') {
                target.category = ev.category;
                target.model = ev.model;
                target.provenance = ev.provenance;
                target.refs = ev.references || [];
              } else if (ev.type === 'token') {
                target.content = (target.content || '') + ev.text;
              } else if (ev.type === 'done') {
                target.metrics = ev.metrics;
                target.streaming = false;
              } else if (ev.type === 'error') {
                target.error = ev.message;
                if (ev.fallback && !target.content) target.content = ev.fallback;
                target.streaming = false;
                target.provenance = 'unavailable';
              }
              copy[assistantIdx] = target;
              return copy;
            });
          } catch {
            /* ignore malformed line */
          }
        }
      }
    } catch (err: any) {
      setMessages((prev) => {
        const copy = [...prev];
        if (copy[assistantIdx]) {
          copy[assistantIdx] = {
            ...copy[assistantIdx],
            streaming: false,
            error: err.name === 'AbortError' ? 'Generation cancelled by user.' : err.message,
          };
        }
        return copy;
      });
    } finally {
      abortRef.current = null;
      setStreaming(false);
      recheck();
    }
  };

  const handleLoad = async (load: boolean) => {
    if (!activeModel) return;
    setLoadingAction(load ? 'loading' : 'unloading');
    try {
      await (load ? api.aiLoadModel(activeModel) : api.aiUnloadModel(activeModel));
      await recheck();
    } finally {
      setLoadingAction('');
    }
  };

  const handleBenchmark = async () => {
    setLoadingAction('benchmark');
    try {
      const res = await api.aiBenchmark(activeModel);
      setBench(res);
      await recheck();
    } finally {
      setLoadingAction('');
    }
  };

  const isLoaded = health?.loaded_models?.some((lm: any) => lm.name === activeModel);

  // Automatic contextual analysis when navigated via Inspector -> "Explain with Local AI Analyst"
  useEffect(() => {
    const target = searchParams.get('analyze');
    const type = searchParams.get('type') || 'application';
    if (!target || autoTriggeredRef.current === `${type}:${target}`) return;
    autoTriggeredRef.current = `${type}:${target}`;

    (async () => {
      try {
        const ctx = await api.aiEntityContext(type, target);
        setActiveContext(ctx);
        const autoPrompt =
          `Analyze ${type} '${target}' using its recorded network observations. ` +
          `Summarize behavior, key destinations, protocols/ports, findings requiring review, and measurement limitations.`;
        setSearchParams({}, { replace: true });
        await ask(autoPrompt, ctx);
      } catch {
        setSearchParams({}, { replace: true });
      }
    })();
  }, [searchParams]);

  return (
    <div className="p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold">Local AI Analyst & Ollama Health Center</h1>
            <ProvenanceBadge type={health?.available ? 'live' : 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            3-tier routing: sub-50ms instant PostgreSQL lookups + bounded-context token streaming with Ollama. Zero cloud calls.
          </p>
        </div>

        <button onClick={() => recheck()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs hover:border-[var(--accent-cyan)]/40">
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh Health
        </button>
      </div>

      {/* Ollama Health Center Panel */}
      <Panel innerClassName="p-4 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 font-mono-tech text-xs">
          <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">Endpoint</div>
            <div className="text-[11px] truncate text-[var(--accent-cyan)] mt-0.5">{health?.url || '—'}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">Ollama Version</div>
            <div className="text-sm font-semibold mt-0.5">{health?.version ? `v${health.version}` : 'Offline'}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">Loaded Model</div>
            <div className="text-[11px] font-semibold mt-0.5" style={{ color: isLoaded ? 'var(--accent-green)' : 'var(--accent-amber)' }}>
              {isLoaded ? activeModel : 'Unloaded (cold)'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">Last TTFT</div>
            <div className="text-sm font-semibold mt-0.5">{health?.metrics?.last_ttft_ms ? `${health.metrics.last_ttft_ms} ms` : '—'}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">Throughput</div>
            <div className="text-sm font-semibold mt-0.5">{health?.metrics?.last_tok_per_sec ? `${health.metrics.last_tok_per_sec} tok/s` : '—'}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {health?.models?.length > 0 && (
              <select
                value={activeModel}
                onChange={(e) => setModel(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] font-mono-tech text-xs"
              >
                {health.models.map((m: any) => (
                  <option key={m.name} value={m.name}>
                    {m.name} ({m.size_gb} GB · {m.quantization || 'gguf'}){m.loaded ? ' ● LOADED' : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              disabled={!health?.available || !!loadingAction}
              onClick={() => handleLoad(true)}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent-green)]/14 border border-[var(--accent-green)]/35 text-[var(--accent-green)] text-xs font-medium disabled:opacity-40 flex items-center gap-1"
            >
              <Play className="h-3 w-3" /> {loadingAction === 'loading' ? 'Loading...' : 'Warm / Load'}
            </button>
            <button
              disabled={!health?.available || !isLoaded || !!loadingAction}
              onClick={() => handleLoad(false)}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs disabled:opacity-40"
            >
              Unload
            </button>
            <button
              disabled={!!loadingAction}
              onClick={handleBenchmark}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent-blue)]/14 border border-[var(--accent-blue)]/35 text-[var(--accent-blue)] text-xs font-medium flex items-center gap-1 disabled:opacity-40"
            >
              <Gauge className="h-3.5 w-3.5" /> {loadingAction === 'benchmark' ? 'Benchmarking...' : 'Run Benchmark'}
            </button>
          </div>
          {health?.config && (
            <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
              ctx={health.config.num_ctx} · max_tok={health.config.num_predict} · keep_alive={health.config.keep_alive}
            </div>
          )}
        </div>

        {health?.error && (
          <div className="px-3 py-2 rounded-lg bg-[var(--accent-coral)]/10 border border-[var(--accent-coral)]/30 text-xs text-[var(--accent-coral)]">
            {health.error} — Instant PostgreSQL queries below still operate immediately.
          </div>
        )}

        {bench && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-base)]/60 overflow-x-auto">
            <table className="w-full text-left font-mono-tech text-[11px]">
              <thead className="bg-[var(--bg-surface)]/40 text-[9px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="py-1.5 px-3">Benchmark</th>
                  <th className="py-1.5 px-3">Route</th>
                  <th className="py-1.5 px-3">Model</th>
                  <th className="py-1.5 px-3">TTFT</th>
                  <th className="py-1.5 px-3">Total</th>
                  <th className="py-1.5 px-3">Speed</th>
                  <th className="py-1.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]/40">
                {bench.results.map((r: any, i: number) => (
                  <tr key={i}>
                    <td className="py-1.5 px-3">{r.test}</td>
                    <td className="py-1.5 px-3 text-[var(--accent-cyan)]">{r.category}</td>
                    <td className="py-1.5 px-3">{r.model}</td>
                    <td className="py-1.5 px-3">{r.ttft_ms != null ? `${r.ttft_ms} ms` : '—'}</td>
                    <td className="py-1.5 px-3">{r.total_ms} ms</td>
                    <td className="py-1.5 px-3">{r.tok_per_sec ? `${r.tok_per_sec} tok/s` : '—'}</td>
                    <td className="py-1.5 px-3" style={{ color: r.ok ? 'var(--accent-green)' : 'var(--accent-coral)' }}>
                      {r.ok ? 'PASS' : r.error}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Streaming Chat Workspace */}
      <Panel innerClassName="flex flex-col h-[480px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-4">
              <Sparkles className="h-7 w-7 text-[var(--accent-cyan)]" />
              <div className="space-y-2 max-w-2xl">
                <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--accent-green)] flex items-center justify-center gap-1">
                  <Zap className="h-3 w-3" /> Instant Database Queries (&lt;50ms · No LLM Needed)
                </div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {INSTANT_PROMPTS.map((s) => (
                    <button key={s} onClick={() => ask(s)} className="px-3 py-1 rounded-full text-[11px] bg-[var(--accent-green)]/10 border border-[var(--accent-green)]/30 hover:border-[var(--accent-green)]/60 text-[var(--text-primary)]">
                      {s}
                    </button>
                  ))}
                </div>
                <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--accent-cyan)] flex items-center justify-center gap-1 pt-2">
                  <Activity className="h-3 w-3" /> Analytical Ollama Streaming ({activeModel || 'no model'})
                </div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {LLM_PROMPTS.map((s) => (
                    <button key={s} onClick={() => ask(s)} className="px-3 py-1 rounded-full text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-cyan)]/45 text-[var(--text-primary)]">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[84%] rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[var(--accent-cyan)]/16 border border-[var(--accent-cyan)]/35'
                    : 'bg-[var(--bg-base)]/80 border border-[var(--border-subtle)]'
                }`}>
                  {m.role === 'assistant' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        {m.category === 'instant_db' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-green)]/14 text-[var(--accent-green)] font-mono-tech text-[9px] uppercase">
                            <Database className="h-2.5 w-2.5" /> INSTANT DB
                          </span>
                        ) : m.model ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-cyan)]/14 text-[var(--accent-cyan)] font-mono-tech text-[9px] uppercase">
                            <Sparkles className="h-2.5 w-2.5" /> {m.model}
                          </span>
                        ) : null}
                        {m.metrics && (
                          <span className="font-mono-tech text-[9px] text-[var(--text-muted)]">
                            {m.metrics.ttft_ms != null ? `TTFT ${m.metrics.ttft_ms}ms · ` : ''}
                            {m.metrics.total_ms}ms
                            {m.metrics.tok_per_sec ? ` · ${m.metrics.tok_per_sec} tok/s` : ''}
                          </span>
                        )}
                      </div>
                      {m.content && (
                        <button
                          onClick={() => { navigator.clipboard.writeText(m.content); setCopiedIdx(i); setTimeout(() => setCopiedIdx(null), 1400); }}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          title="Copy answer"
                        >
                          {copiedIdx === i ? <Check className="h-3.5 w-3.5 text-[var(--accent-green)]" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </div>
                  )}
                  {m.content || (m.streaming ? <span className="font-mono-tech text-[11px] text-[var(--accent-cyan)] animate-pulse">Streaming tokens...</span> : null)}
                  {m.error && <div className="mt-2 font-mono-tech text-[10px] text-[var(--accent-amber)]">{m.error}</div>}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] p-3 flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ask()}
            placeholder="Ask an instant lookup or analytical question..."
            className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-xs outline-none"
          />
          {streaming ? (
            <button onClick={stopGeneration} className="px-4 py-2 rounded-lg bg-[var(--accent-coral)]/20 border border-[var(--accent-coral)]/45 text-[var(--accent-coral)] font-semibold text-xs flex items-center gap-1.5">
              <Square className="h-3.5 w-3.5" /> Stop
            </button>
          ) : (
            <button onClick={() => ask()} className="px-4 py-2 rounded-lg bg-[var(--accent-cyan)] text-[#080D14] font-semibold text-xs flex items-center gap-1.5">
              <Send className="h-3.5 w-3.5" /> Ask
            </button>
          )}
        </div>
      </Panel>
    </div>
  );
}
