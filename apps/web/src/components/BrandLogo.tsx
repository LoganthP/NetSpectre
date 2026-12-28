import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg viewBox="0 0 64 64" className="h-7 w-7 shrink-0" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="ns-logo-g" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--accent-cyan)" />
            <stop offset="55%" stopColor="var(--accent-blue)" />
            <stop offset="100%" stopColor="var(--accent-green)" />
          </linearGradient>
        </defs>
        <polygon points="32,4 56,18 56,46 32,60 8,46 8,18" stroke="url(#ns-logo-g)" strokeWidth="3" fill="var(--bg-elevated)" />
        <path d="M15 32 L26 24 L38 40 L49 32" stroke="url(#ns-logo-g)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="26" cy="24" r="3.4" fill="var(--accent-cyan)" />
        <circle cx="38" cy="40" r="3.4" fill="var(--accent-blue)" />
        <circle cx="15" cy="32" r="2.7" fill="var(--accent-green)" />
        <circle cx="49" cy="32" r="2.7" fill="var(--accent-cyan)" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="font-display text-[15px] font-bold text-[var(--text-primary)] tracking-tight">
            Net<span className="text-[var(--accent-cyan)]">Spectre</span>
          </div>
          <div className="font-mono-tech text-[9px] tracking-[0.18em] text-[var(--text-muted)] uppercase mt-0.5">
            Observatory
          </div>
        </div>
      )}
    </div>
  );
}

export function StartupSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [phase, setPhase] = useState<'active' | 'exit'>('active');

  useEffect(() => {
    if (!ready) return;
    const t1 = setTimeout(() => setPhase('exit'), 360);
    const t2 = setTimeout(() => onDone(), 650);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [ready, onDone]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: phase === 'exit' ? 0 : 1 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center observatory-bg pointer-events-none"
    >
      <motion.svg
        viewBox="0 0 64 64"
        className="h-20 w-20"
        fill="none"
        initial={{ scale: 0.86, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <defs>
          <linearGradient id="ns-splash-g" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#39D8ED" />
            <stop offset="55%" stopColor="#568CFF" />
            <stop offset="100%" stopColor="#47E3A1" />
          </linearGradient>
        </defs>
        <motion.polygon
          points="32,4 56,18 56,46 32,60 8,46 8,18"
          stroke="url(#ns-splash-g)"
          strokeWidth="2.4"
          fill="#0B131E"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45 }}
        />
        <motion.path
          d="M15 32 L26 24 L38 40 L49 32"
          stroke="url(#ns-splash-g)"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.12 }}
        />
        <circle cx="26" cy="24" r="3" fill="#39D8ED" />
        <circle cx="38" cy="40" r="3" fill="#568CFF" />
      </motion.svg>
      <div className="mt-5 font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
        Net<span className="text-[var(--accent-cyan)]">Spectre</span>
      </div>
      <div className="mt-1 font-mono-tech text-[11px] tracking-[0.2em] uppercase text-[var(--text-secondary)]">
        {ready ? 'Telemetry Channel Ready' : 'Verifying Local API & Agent Health'}
      </div>
    </motion.div>
  );
}
