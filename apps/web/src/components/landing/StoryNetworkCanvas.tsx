import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Cpu, Box, Globe, ShieldCheck } from 'lucide-react';

const STAGES = [
  {
    id: 'host',
    label: '01 · Host',
    title: 'Authorized Endpoint Collection',
    desc: 'A lightweight Go native agent reads OS TCP/UDP endpoint tables, start-time-keyed process metadata, and deduplicated interface counters — without privileged Docker hacks or payload capture.',
    metric: 'Unprivileged OS Telemetry',
    color: '#39D8ED',
    icon: Cpu,
  },
  {
    id: 'apps',
    label: '02 · Applications',
    title: 'Process-to-Socket Attribution',
    desc: 'Every socket is tied to its real owning application and executable path. Residual kernel TIME_WAIT sockets (PID 0) are accurately separated instead of misattributed to idle processes.',
    metric: 'PID Reuse Safe',
    color: '#568CFF',
    icon: Box,
  },
  {
    id: 'dests',
    label: '03 · Destinations',
    title: 'Global & Infrastructure Context',
    desc: 'Public IPv4/IPv6 destinations are separated from private/loopback space and enriched on-demand via local GeoLite2 MMDB or ipwho.is + RDAP, rendering glowing logical paths.',
    metric: 'Zero Fabricated Coords',
    color: '#47E3A1',
    icon: Globe,
  },
  {
    id: 'intel',
    label: '04 · Intelligence',
    title: 'Evidence-Grounded Findings & Cases',
    desc: 'Observation-only policies, behavioral fingerprints, and optional local Ollama analysis turn raw connections into traceable findings and 5-stage investigation reports.',
    metric: 'Provenance Verified',
    color: '#F4B860',
    icon: ShieldCheck,
  },
];

export function StoryNetworkCanvas() {
  const [activeIdx, setActiveIdx] = useState(0);
  const active = STAGES[activeIdx];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
      {/* Left interactive stage rail */}
      <div className="lg:col-span-5 space-y-2.5">
        {STAGES.map((st, idx) => {
          const isAct = idx === activeIdx;
          const Icon = st.icon;
          return (
            <button
              key={st.id}
              onClick={() => setActiveIdx(idx)}
              className={`w-full text-left p-4 rounded-xl border transition-all ${
                isAct
                  ? 'bg-[#0d1928]/90 border-[#39D8ED]/55 shadow-[0_0_28px_-12px_rgba(57,216,237,0.5)]'
                  : 'bg-[#08101a]/60 border-white/8 hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-[0.18em]" style={{ color: st.color }}>
                  {st.label}
                </span>
                <Icon className="h-4 w-4" style={{ color: isAct ? st.color : '#64748b' }} />
              </div>
              <div className="font-display text-sm font-semibold text-white mt-1">{st.title}</div>
              {isAct && (
                <motion.p
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="text-xs leading-relaxed text-[#9cb1c7] mt-1.5"
                >
                  {st.desc}
                </motion.p>
              )}
            </button>
          );
        })}
      </div>

      {/* Right synchronized visual flow canvas */}
      <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[radial-gradient(ellipse_at_top_right,rgba(57,216,237,0.12),rgba(5,10,18,0.95)_55%)] p-6 sm:p-8 min-h-[360px] flex flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-25 pointer-events-none"
          style={{
            backgroundImage: 'linear-gradient(rgba(57,216,237,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(57,216,237,0.12) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />

        <div className="relative flex items-center justify-between">
          <span className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#9cb1c7]">
            Illustrative Pipeline Flow
          </span>
          <span
            className="px-2.5 py-1 rounded-full font-mono-tech text-[10px] uppercase border"
            style={{ color: active.color, borderColor: `${active.color}55`, backgroundColor: `${active.color}14` }}
          >
            {active.metric}
          </span>
        </div>

        {/* Interactive SVG Pipeline Diagram */}
        <svg viewBox="0 0 640 180" className="relative w-full h-auto my-6 overflow-visible">
          {STAGES.slice(0, 3).map((st, i) => {
            const x1 = 90 + i * 155;
            const x2 = x1 + 155;
            const lit = i < activeIdx;
            const pulse = i === activeIdx - 1 || (activeIdx === 0 && i === 0);
            return (
              <g key={`link-${st.id}`}>
                <line
                  x1={x1 + 32}
                  y1={90}
                  x2={x2 - 32}
                  y2={90}
                  stroke={lit ? STAGES[i + 1].color : '#1e354d'}
                  strokeWidth={lit ? 2.5 : 1.5}
                  strokeDasharray={lit ? undefined : '5 5'}
                />
                {pulse && (
                  <circle r="4.5" fill={STAGES[i + 1].color}>
                    <animateMotion dur="1.8s" repeatCount="indefinite" path={`M ${x1 + 32} 90 L ${x2 - 32} 90`} />
                  </circle>
                )}
              </g>
            );
          })}

          {STAGES.map((st, i) => {
            const cx = 90 + i * 155;
            const isAct = i === activeIdx;
            const done = i <= activeIdx;
            return (
              <g key={st.id} onClick={() => setActiveIdx(i)} style={{ cursor: 'pointer' }}>
                {isAct && (
                  <circle cx={cx} cy={90} r={44} fill={st.color} fillOpacity="0.14">
                    <animate attributeName="r" values="38;48;38" dur="2.6s" repeatCount="indefinite" />
                  </circle>
                )}
                <circle
                  cx={cx}
                  cy={90}
                  r={30}
                  fill="#07111e"
                  stroke={done ? st.color : '#22364c'}
                  strokeWidth={isAct ? 2.8 : 1.6}
                />
                <text x={cx} y={94} textAnchor="middle" fill={done ? '#ffffff' : '#64748b'} fontSize="12" fontFamily="JetBrains Mono" fontWeight="600">
                  {`0${i + 1}`}
                </text>
                <text x={cx} y={142} textAnchor="middle" fill={isAct ? st.color : '#9cb1c7'} fontSize="11.5" fontFamily="Plus Jakarta Sans" fontWeight="600">
                  {st.label.split(' · ')[1]}
                </text>
              </g>
            );
          })}
        </svg>

        <AnimatePresence mode="wait">
          <motion.div
            key={active.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="relative flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10"
          >
            <div className="text-xs text-[#c7d7e8] max-w-lg">{active.desc}</div>
            <div className="flex gap-1.5">
              <button
                onClick={() => setActiveIdx((i) => (i + 3) % 4)}
                className="px-3 py-1 rounded-full border border-white/15 text-[11px] text-[#c7d7e8] hover:border-[#39D8ED]/50"
              >
                Prev
              </button>
              <button
                onClick={() => setActiveIdx((i) => (i + 1) % 4)}
                className="px-3 py-1 rounded-full bg-[#39D8ED]/18 border border-[#39D8ED]/45 text-[11px] text-[#39D8ED] font-medium"
              >
                Next Stage →
              </button>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
