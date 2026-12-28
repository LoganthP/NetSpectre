import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Film, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { api } from '../services/api';
import { EmptyState, Panel, ProvenanceBadge } from '../components/ui';
import { TrafficAreaChart } from '../components/Charts';

export function StoryModePage() {
  const nav = useNavigate();
  const { data } = useQuery({ queryKey: ['network-story'], queryFn: () => api.networkStory() });
  const scenes = data?.scenes || [];
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || scenes.length === 0) return;
    const t = setInterval(() => {
      setIdx((i) => {
        if (i + 1 >= scenes.length) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 5200);
    return () => clearInterval(t);
  }, [playing, scenes.length]);

  const scene = scenes[idx];

  return (
    <div className="p-4 lg:p-5 space-y-4 min-h-[calc(100vh-56px)] flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-xl font-bold">Network Story Mode</h1>
            <ProvenanceBadge type={data?.available ? 'historical' : 'unavailable'} />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Guided chronological narrative generated strictly from real recorded PostgreSQL sessions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button onClick={() => setIdx((i) => Math.max(0, i - 1))} className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" title="Previous chapter"><SkipBack className="h-4 w-4" /></button>
          <button onClick={() => setPlaying((v) => !v)} className="px-4 py-2 rounded-lg bg-[var(--accent-cyan)] text-[#080D14] font-semibold text-xs flex items-center gap-1.5">
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Pause Story' : 'Play Story'}
          </button>
          <button onClick={() => setIdx((i) => Math.min(scenes.length - 1, i + 1))} className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" title="Next chapter"><SkipForward className="h-4 w-4" /></button>
        </div>
      </div>

      {!scene ? (
        <Panel>
          <EmptyState icon={<Film className="h-6 w-6" />} title="No recorded session available" description="Record live host telemetry first to generate a factual chronological story." />
        </Panel>
      ) : (
        <>
          {/* Chapter Progress Scrubber */}
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            {scenes.map((s: any, i: number) => (
              <button
                key={s.id}
                onClick={() => { setIdx(i); setPlaying(false); }}
                className={`p-2 rounded-xl border text-left transition-all ${
                  i === idx
                    ? 'bg-[var(--accent-cyan)]/14 border-[var(--accent-cyan)]/45 text-[var(--accent-cyan)]'
                    : i < idx
                      ? 'bg-[var(--bg-surface)]/70 border-[var(--accent-green)]/30 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                }`}
              >
                <div className="font-mono-tech text-[9px] uppercase tracking-widest">{s.chapter}</div>
                <div className="text-[11px] font-medium truncate mt-0.5">{s.title}</div>
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={scene.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1"
            >
              <Panel innerClassName="p-6 lg:p-8 space-y-6 bg-gradient-to-br from-[var(--bg-elevated)] via-[var(--bg-elevated)] to-[var(--bg-surface)]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-2xl">
                    <div className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--accent-cyan)]">
                      {scene.chapter} · {new Date(scene.timestamp).toLocaleString()}
                    </div>
                    <h2 className="font-display text-3xl font-bold text-[var(--text-primary)] mt-1.5">{scene.title}</h2>
                    <div className="text-sm text-[var(--text-secondary)] mt-1">{scene.subtitle}</div>
                    <p className="text-sm leading-relaxed text-[var(--text-primary)]/90 mt-4">{scene.narrative}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 min-w-[240px]">
                    {(scene.stats || []).map((st: any) => (
                      <div key={st.label} className="p-3 rounded-xl bg-[var(--bg-base)]/60 border border-[var(--border-subtle)]">
                        <div className="text-[10px] text-[var(--text-muted)] uppercase font-mono-tech truncate">{st.label}</div>
                        <div className="font-mono-tech text-xl font-bold text-[var(--accent-cyan)] mt-0.5">{st.value}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {scene.id === 'traffic_peaks' && data?.timeline?.length > 0 && (
                  <TrafficAreaChart
                    series={data.timeline.map((t: any) => ({ timestamp: t.ts, rx_rate_bps: t.rx_kbps * 8192, tx_rate_bps: t.tx_kbps * 8192 }))}
                    height={210}
                  />
                )}

                {scene.items?.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {scene.items.map((it: any, i: number) => (
                      <button
                        key={i}
                        onClick={() => nav(it.route)}
                        className="p-3 rounded-xl bg-[var(--bg-base)]/55 border border-[var(--border-subtle)] hover:border-[var(--accent-cyan)]/45 text-left flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="font-mono-tech text-xs text-[var(--text-primary)] truncate">{it.label}</div>
                          <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">{it.detail}</div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-[var(--accent-cyan)] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}
