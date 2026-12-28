import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';

const SCREENS = [
  {
    id: 'overview',
    tab: 'Overview',
    badge: 'Live Command Center',
    route: '/',
    src: '/showcase/overview.png',
    caption: 'Integrated 6-metric telemetry strip, instant Natural Earth world map with 68 live curved paths, activity rail, throughput & protocol charts.',
  },
  {
    id: 'universe',
    tab: '3D Universe',
    badge: 'Three.js Spatial Graph',
    route: '/network',
    src: '/showcase/universe.png',
    caption: 'True X/Y/Z spatial network environment separating central host, application clusters, public/private destinations, and finding indicators.',
  },
  {
    id: 'atlas',
    tab: 'Global Atlas',
    badge: 'Geographic Intelligence',
    route: '/atlas',
    src: '/showcase/atlas.png',
    caption: 'Instant bundled Natural Earth 110m map with ipwho.is / MMDB enrichment, country breakdown chips, and glowing logical connection arcs.',
  },
  {
    id: 'fingerprints',
    tab: 'Fingerprints',
    badge: 'Behavioral Analytics',
    route: '/fingerprints',
    src: '/showcase/fingerprints.png',
    caption: 'Strictly separates Baseline Learning Progress from Anomaly Confidence, with radar signature, protocols, ports, 24h strip, churn & insights.',
  },
  {
    id: 'investigations',
    tab: 'Investigations',
    badge: '5-Stage Case Studio',
    route: '/investigations',
    src: '/showcase/investigations.png',
    caption: 'Auto-populated evidence canvas linked to PostgreSQL, suggested next steps, facts vs hypotheses separation, and exportable Markdown reports.',
  },
  {
    id: 'policies',
    tab: 'Policies',
    badge: 'Observation-Only Rules',
    route: '/policies',
    src: '/showcase/policies.png',
    caption: 'KPI dashboard, progressive-disclosure rule builder across 8 evaluable types, suppression windows, historical dry-run testing & templates.',
  },
  {
    id: 'time-machine',
    tab: 'Time Machine',
    badge: 'Historical Replay',
    route: '/time-machine',
    src: '/showcase/time-machine.png',
    caption: 'Synchronized snapshot scrubber with rolling RX/TX throughput, top applications, socket states, and delta-vs-start metrics.',
  },
  {
    id: 'ai-analyst',
    tab: 'Local AI',
    badge: 'Ollama Streaming',
    route: '/ai-analyst',
    src: '/showcase/ai-analyst.png',
    caption: '3-tier query routing pairs <50ms direct PostgreSQL answers with bounded-context streamed analysis via local Ollama.',
  },
];

export function ProductShowcase({ onOpenRoute }: { onOpenRoute: (route: string) => void }) {
  const [idx, setIdx] = useState(0);
  const current = SCREENS[idx];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIdx((i) => (i + 1) % SCREENS.length);
      if (e.key === 'ArrowLeft') setIdx((i) => (i - 1 + SCREENS.length) % SCREENS.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="space-y-6">
      {/* Tab pills */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {SCREENS.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIdx(i)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all border ${
              i === idx
                ? 'bg-[#39D8ED] text-[#050b14] border-[#39D8ED] shadow-[0_0_24px_-6px_rgba(57,216,237,0.75)]'
                : 'bg-[#08121f]/80 text-[#9cb1c7] border-white/10 hover:text-white hover:border-white/25'
            }`}
          >
            {s.tab}
          </button>
        ))}
      </div>

      {/* Browser / Device Frame */}
      <div className="rounded-2xl border border-white/15 bg-[#060c15] shadow-[0_30px_100px_-25px_rgba(0,0,0,0.85)] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#0b1524] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff647c]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#f4b860]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#47e3a1]/80" />
            <span className="ml-3 px-3 py-0.5 rounded bg-black/40 border border-white/10 font-mono-tech text-[10.5px] text-[#9cb1c7] hidden sm:inline">
              netspectre://observatory{current.route}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#39D8ED] hidden sm:inline">
              {current.badge}
            </span>
            <button
              onClick={() => setIdx((i) => (i - 1 + SCREENS.length) % SCREENS.length)}
              aria-label="Previous screenshot"
              className="p-1 rounded hover:bg-white/10 text-[#9cb1c7] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setIdx((i) => (i + 1) % SCREENS.length)}
              aria-label="Next screenshot"
              className="p-1 rounded hover:bg-white/10 text-[#9cb1c7] hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative aspect-[16/10] bg-[#040810] overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.img
              key={current.id}
              src={current.src}
              alt={`NetSpectre ${current.tab} — ${current.badge}`}
              initial={{ opacity: 0, scale: 1.015 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.28 }}
              className="w-full h-full object-cover object-top"
              loading="lazy"
            />
          </AnimatePresence>
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 bg-[#08111e] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#c2d4e7] max-w-3xl">
            <span className="font-semibold text-white mr-2">{current.tab}</span>
            {current.caption}
          </div>
          <button
            onClick={() => onOpenRoute(current.route)}
            className="text-xs font-medium text-[#39D8ED] flex items-center gap-1 hover:underline shrink-0"
          >
            Open Live Module <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
