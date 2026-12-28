import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowDown,
  ArrowRight,
  Box,
  Briefcase,
  CheckCircle2,
  Cpu,
  Database,
  Fingerprint,
  Globe,
  Lock,
  Menu,
  Network,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { CURRENT_VERSION, RELEASES } from '../config/releases';
import { StoryNetworkCanvas } from '../components/landing/StoryNetworkCanvas';
import { ProductShowcase } from '../components/landing/ProductShowcase';

const HeroUniverseCanvas = lazy(() =>
  import('../components/landing/HeroUniverseCanvas').then((m) => ({ default: m.HeroUniverseCanvas }))
);

const WORKFLOW_STEPS = [
  { num: '01', title: 'Observe', desc: 'Collect real application-attributed TCP/UDP endpoints and host interface counters via an unprivileged Go agent.' },
  { num: '02', title: 'Understand', desc: 'Explore communication clusters in 2D Sigma, 3D Spatial Universe, and the instant Natural Earth Global Atlas.' },
  { num: '03', title: 'Investigate', desc: 'Auto-populate PostgreSQL evidence boards, link entities, separate facts from hypotheses, and track findings.' },
  { num: '04', title: 'Learn', desc: 'Build honest behavioral baselines separating maturity from anomaly confidence, plus compare apps side-by-side.' },
  { num: '05', title: 'Act on Insight', desc: 'Run observation-only monitoring policies, query local Ollama AI, and export structured Markdown/HTML reports.' },
];

const ARCH_LAYERS = [
  {
    id: 'agent',
    title: 'Native Endpoint Agent',
    subtitle: 'Go · Win32 / Linux /proc',
    icon: Cpu,
    color: '#39D8ED',
    detail: 'Reads OS socket tables, start-time-keyed process metadata, and deduplicated interface byte counters directly on the authorized host. Never uses privileged Docker containers.',
  },
  {
    id: 'ingest',
    title: 'Authenticated Telemetry',
    subtitle: 'HTTPS / Outbound WS',
    icon: Network,
    color: '#568CFF',
    detail: 'SHA-256 hashed Bearer tokens protect both batch HTTP ingestion (/api/v1/ingest/batch) and the Render-ready outbound WebSocket gateway (/api/v1/ws/agent) with instant revocation.',
  },
  {
    id: 'enrich',
    title: 'Processing & Enrichment',
    subtitle: 'FastAPI · GeoIP · Policies',
    icon: Globe,
    color: '#47E3A1',
    detail: 'Performs lifecycle diffing, classification (public vs private/loopback), optional GeoLite2 MMDB or ipwho.is + RDAP lookup, and observation-only policy evaluation with suppression.',
  },
  {
    id: 'store',
    title: 'PostgreSQL 16 Persistence',
    subtitle: 'Time-Series & Cases',
    icon: Database,
    color: '#8B5CF6',
    detail: 'Stores durable history for snapshots, connection events, destination intelligence cache, policies, findings, and investigation evidence boards.',
  },
  {
    id: 'studio',
    title: 'Analytics & Investigation',
    subtitle: '3D · Atlas · Local AI',
    icon: Sparkles,
    color: '#F4B860',
    detail: 'Powers real-time UI updates over WebSockets, behavioral fingerprints, 5-stage investigation reports, and optional 3-tier local Ollama streaming.',
  },
];

export function LandingPage() {
  const nav = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [activeArch, setActiveArch] = useState(ARCH_LAYERS[0].id);
  const { scrollYProgress } = useScroll();
  const heroShift = useTransform(scrollYProgress, [0, 0.2], [0, -40]);

  useEffect(() => {
    document.title = `NetSpectre ${CURRENT_VERSION} — See Beyond Every Connection`;
    const onScroll = () => setScrolled(window.scrollY > 36);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const archNode = ARCH_LAYERS.find((a) => a.id === activeArch) || ARCH_LAYERS[0];

  const NAV_LINKS = [
    { href: '#story', label: 'Product' },
    { href: '#capabilities', label: 'Capabilities' },
    { href: '#showcase', label: 'Showcase' },
    { href: '#architecture', label: 'Technology' },
    { href: '#changelog', label: "What's New" },
  ];

  return (
    <div className="min-h-screen bg-[#03070e] text-[#eef4fb] relative overflow-x-hidden selection:bg-[#39D8ED]/30 selection:text-white">
      {/* Subtle atmospheric spectral backdrop + film grain + spatial grid */}
      <div
        className="pointer-events-none fixed inset-0 z-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.85\' numOctaves=\'3\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")',
        }}
      />
      <div
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(60% 45% at 72% 18%, rgba(57,216,237,0.16), transparent 60%), radial-gradient(48% 40% at 15% 12%, rgba(86,140,255,0.14), transparent 62%), radial-gradient(45% 40% at 50% 95%, rgba(139,92,246,0.10), transparent 65%)',
        }}
      />

      {/* Floating Glass Pill Navigation Bar */}
      <div className="fixed top-4 inset-x-0 z-40 px-4 lg:px-8 flex justify-center">
        <header
          className={`w-full max-w-[1340px] h-14 px-4 sm:px-5 rounded-full flex items-center justify-between gap-4 border transition-all duration-300 ${
            scrolled
              ? 'bg-[#07111e]/88 backdrop-blur-xl border-white/15 shadow-[0_12px_40px_-10px_rgba(0,0,0,0.75)]'
              : 'bg-[#07111e]/55 backdrop-blur-md border-white/10'
          }`}
        >
          <div className="flex items-center gap-3">
            <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="focus-visible:outline-none">
              <BrandLogo />
            </button>
            <a
              href="#changelog"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#39D8ED]/12 border border-[#39D8ED]/35 font-mono-tech text-[9.5px] uppercase tracking-[0.14em] text-[#39D8ED] hover:bg-[#39D8ED]/20"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#47E3A1] ns-pulse" />
              OBSERVATORY {CURRENT_VERSION}
            </a>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-[12.5px] text-[#9fb5cb]" aria-label="Landing navigation">
            {NAV_LINKS.map((l) => (
              <a key={l.href} href={l.href} className="hover:text-white transition-colors">
                {l.label}
              </a>
            ))}
            <button onClick={() => nav('/help')} className="hover:text-white transition-colors">
              Documentation
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              onClick={() => nav('/')}
              className="px-3.5 sm:px-4 py-1.5 rounded-full bg-[#39D8ED] text-[#040a12] font-semibold text-xs flex items-center gap-1.5 hover:brightness-110 transition-all shadow-[0_0_24px_-6px_rgba(57,216,237,0.7)] whitespace-nowrap shrink-0"
            >
              <span>Open</span><span className="hidden sm:inline">Observatory</span> <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setMobileNav((v) => !v)}
              aria-label="Toggle menu"
              className="lg:hidden p-1.5 text-[#9fb5cb] hover:text-white"
            >
              {mobileNav ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </header>
      </div>

      {/* Mobile Dropdown */}
      {mobileNav && (
        <div className="fixed top-20 inset-x-4 z-40 rounded-2xl border border-white/15 bg-[#07111e]/95 backdrop-blur-xl p-4 space-y-2 lg:hidden">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setMobileNav(false)} className="block px-3 py-2 rounded-lg text-sm text-[#c7d7e8] hover:bg-white/10">
              {l.label}
            </a>
          ))}
          <button onClick={() => nav('/help')} className="block w-full text-left px-3 py-2 rounded-lg text-sm text-[#c7d7e8] hover:bg-white/10">
            Documentation
          </button>
        </div>
      )}

      {/* 1. CINEMATIC FULL-SCREEN HERO */}
      <section className="relative z-10 min-h-[100svh] pt-28 pb-12 px-5 lg:px-10 flex flex-col justify-center max-w-[1440px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center flex-1">
          <motion.div
            style={{ y: heroShift }}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/12 font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#39D8ED]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#39D8ED]" />
              NetSpectre · Observatory {CURRENT_VERSION}
            </div>

            <h1 className="font-display text-5xl sm:text-6xl xl:text-[68px] font-bold leading-[0.98] tracking-[-0.03em]">
              See Beyond{' '}
              <span className="bg-gradient-to-r from-[#39D8ED] via-[#568CFF] to-[#47E3A1] bg-clip-text text-transparent">
                Every Connection.
              </span>
            </h1>

            <p className="text-[15.5px] sm:text-base leading-relaxed text-[#9fb5cb] max-w-lg">
              Discover how applications communicate, understand network behavior and investigate destinations through an intelligent, local-first network observatory.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={() => nav('/')}
                className="px-6 py-3 rounded-full bg-[#39D8ED] text-[#040a12] font-semibold text-sm flex items-center gap-2 hover:brightness-110 transition-all shadow-[0_0_36px_-8px_rgba(57,216,237,0.85)]"
              >
                Explore Observatory <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="#capabilities"
                className="px-6 py-3 rounded-full border border-white/15 bg-white/[0.03] text-sm font-medium text-[#e7eff7] hover:border-[#39D8ED]/50 hover:bg-white/[0.06] transition-all"
              >
                Discover Capabilities
              </a>
            </div>

            <div className="pt-4 grid grid-cols-3 gap-4 max-w-md border-t border-white/10 font-mono-tech">
              <div>
                <div className="text-lg font-semibold text-white">3D + 2D</div>
                <div className="text-[10px] text-[#7f96ad] uppercase mt-0.5">Spatial Graphs</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[#47E3A1]">100%</div>
                <div className="text-[10px] text-[#7f96ad] uppercase mt-0.5">Local Telemetry</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[#39D8ED]">0</div>
                <div className="text-[10px] text-[#7f96ad] uppercase mt-0.5">Payload Capture</div>
              </div>
            </div>
          </motion.div>

          {/* Interactive 3D Hero Stage */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 h-[380px] sm:h-[460px] lg:h-[560px] rounded-3xl border border-white/12 bg-[#040810]/90 relative overflow-hidden shadow-[0_32px_100px_-24px_rgba(57,216,237,0.22)]"
          >
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center font-mono-tech text-xs text-[#39D8ED]">
                  Initializing 3D Observatory…
                </div>
              }
            >
              <HeroUniverseCanvas onNavigate={(route) => nav(route)} />
            </Suspense>
            <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 px-3 py-1 rounded-full bg-[#07111e]/80 border border-white/10 backdrop-blur-md font-mono-tech text-[10px] text-[#9fb5cb]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#47E3A1] ns-pulse" />
              Hover nodes to inspect · Click to explore
            </div>
            <div className="pointer-events-none absolute bottom-4 right-4 px-3 py-1 rounded-full bg-[#07111e]/80 border border-white/10 backdrop-blur-md font-mono-tech text-[9.5px] text-[#7f96ad]">
              Illustrative demo dataset · Zero private host telemetry exposed
            </div>
          </motion.div>
        </div>

        {/* Scroll cue */}
        <a
          href="#story"
          className="hidden sm:flex items-center gap-2 mx-auto mt-6 font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#7f96ad] hover:text-[#39D8ED] transition-colors"
        >
          Scroll to explore <ArrowDown className="h-3.5 w-3.5 animate-bounce" />
        </a>
      </section>

      {/* 2. CINEMATIC NETWORK EXPERIENCE */}
      <section id="story" className="relative z-10 px-5 lg:px-10 py-24 max-w-[1400px] mx-auto space-y-10">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55 }}
          className="max-w-2xl"
        >
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#39D8ED]">
            Interactive Telemetry Story
          </div>
          <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight mt-2">
            Every Connection Tells a Story.
          </h2>
          <p className="text-sm sm:text-base text-[#9fb5cb] mt-3 leading-relaxed">
            Follow a single socket from an authorized host process to its remote endpoint, geographic context, and explainable finding.
          </p>
        </motion.div>
        <StoryNetworkCanvas />
      </section>

      {/* 3. ASYMMETRIC BENTO CAPABILITIES */}
      <section id="capabilities" className="relative z-10 px-5 lg:px-10 py-24 max-w-[1400px] mx-auto space-y-10">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          className="flex flex-wrap items-end justify-between gap-4"
        >
          <div>
            <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#47E3A1]">
              Capabilities
            </div>
            <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight mt-2">
              Built for Deep Inspection.
            </h2>
          </div>
          <button
            onClick={() => nav('/network')}
            className="text-xs font-medium text-[#39D8ED] flex items-center gap-1.5 hover:underline"
          >
            Launch live 3D Universe <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Bento 1: Wide 3D Network Universe */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/network')}
            className="md:col-span-7 p-7 rounded-3xl border border-white/12 bg-[radial-gradient(circle_at_85%_20%,rgba(57,216,237,0.16),rgba(8,16,28,0.94)_60%)] cursor-pointer flex flex-col justify-between min-h-[260px] group"
          >
            <div className="flex items-center justify-between">
              <Box className="h-6 w-6 text-[#39D8ED]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#39D8ED] group-hover:translate-x-0.5 transition-transform">Open /network →</span>
            </div>
            <div className="mt-8 space-y-2 max-w-lg">
              <h3 className="font-display text-2xl font-bold">3D Network Universe</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                Explore true X/Y/Z spatial clusters separating the monitored host, owning applications, public/private/loopback destinations, and risk indicators with active-only pulses and smooth focus flight.
              </p>
            </div>
          </motion.div>

          {/* Bento 2: Application Intelligence */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/applications')}
            className="md:col-span-5 p-7 rounded-3xl border border-white/12 bg-[#08121f]/90 cursor-pointer flex flex-col justify-between min-h-[260px] group"
          >
            <div className="flex items-center justify-between">
              <Cpu className="h-6 w-6 text-[#568CFF]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#568CFF]">Open /applications →</span>
            </div>
            <div className="mt-6 space-y-2">
              <h3 className="font-display text-xl font-bold">Application Intelligence</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                Inspect owning executable paths, connection counts, protocol mixes, and side-by-side Application Compare without PID-reuse confusion.
              </p>
            </div>
          </motion.div>

          {/* Bento 3: Global Network Atlas */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/atlas')}
            className="md:col-span-5 p-7 rounded-3xl border border-white/12 bg-[radial-gradient(circle_at_20%_85%,rgba(71,227,161,0.14),rgba(8,16,28,0.95)_60%)] cursor-pointer flex flex-col justify-between min-h-[250px]"
          >
            <div className="flex items-center justify-between">
              <Globe className="h-6 w-6 text-[#47E3A1]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#47E3A1]">Open /atlas →</span>
            </div>
            <div className="mt-6 space-y-2">
              <h3 className="font-display text-xl font-bold">Global Network Atlas</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                Instant bundled Natural Earth 110m map with glowing curved logical paths powered by local GeoLite2 MMDB or ipwho.is + RDAP enrichment.
              </p>
            </div>
          </motion.div>

          {/* Bento 4: Behavioral Fingerprints */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/fingerprints')}
            className="md:col-span-7 p-7 rounded-3xl border border-white/12 bg-[radial-gradient(circle_at_90%_80%,rgba(139,92,246,0.15),rgba(8,16,28,0.95)_60%)] cursor-pointer flex flex-col justify-between min-h-[250px]"
          >
            <div className="flex items-center justify-between">
              <Fingerprint className="h-6 w-6 text-[#A78BFA]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#A78BFA]">Open /fingerprints →</span>
            </div>
            <div className="mt-6 space-y-2 max-w-lg">
              <h3 className="font-display text-2xl font-bold">Behavioral Fingerprints</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                Multi-axis radar signatures, protocol & port distributions, destination churn, 24-hour UTC activity strips, and factual insights — strictly separating baseline learning from anomaly confidence.
              </p>
            </div>
          </motion.div>

          {/* Bento 5: Investigation Studio */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/investigations')}
            className="md:col-span-6 p-7 rounded-3xl border border-white/12 bg-[#08121f]/90 cursor-pointer flex flex-col justify-between min-h-[220px]"
          >
            <div className="flex items-center justify-between">
              <Briefcase className="h-6 w-6 text-[#F4B860]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#F4B860]">Open /investigations →</span>
            </div>
            <div className="mt-6 space-y-2">
              <h3 className="font-display text-xl font-bold">Investigation Studio</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                5-stage evidence workflow auto-populating real related nodes and edges from PostgreSQL with next-step guidance and exportable Markdown reports.
              </p>
            </div>
          </motion.div>

          {/* Bento 6: Local AI Analyst */}
          <motion.div
            whileHover={{ y: -3 }}
            onClick={() => nav('/ai-analyst')}
            className="md:col-span-6 p-7 rounded-3xl border border-white/12 bg-[radial-gradient(circle_at_15%_20%,rgba(57,216,237,0.12),rgba(8,16,28,0.95)_62%)] cursor-pointer flex flex-col justify-between min-h-[220px]"
          >
            <div className="flex items-center justify-between">
              <Sparkles className="h-6 w-6 text-[#39D8ED]" />
              <span className="font-mono-tech text-[10px] uppercase text-[#39D8ED]">Open /ai-analyst →</span>
            </div>
            <div className="mt-6 space-y-2">
              <h3 className="font-display text-xl font-bold">Optional Local AI Analyst</h3>
              <p className="text-sm text-[#9fb5cb] leading-relaxed">
                3-tier fast query routing pairs instant PostgreSQL lookups (~20ms) with bounded-context streamed analysis via local Ollama — zero cloud LLM calls.
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 4. REAL PRODUCT DEMONSTRATION SHOWCASE */}
      <section id="showcase" className="relative z-10 px-5 lg:px-10 py-24 max-w-[1360px] mx-auto space-y-10">
        <div className="text-center max-w-2xl mx-auto">
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#39D8ED]">
            Inside the Observatory
          </div>
          <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-tight mt-2">
            Real Interface. Zero Mockups.
          </h2>
          <p className="text-sm sm:text-base text-[#9fb5cb] mt-3">
            Every screenshot below was captured directly from a live running NetSpectre instance. Use tabs or arrow keys to switch workspaces.
          </p>
        </div>
        <ProductShowcase onOpenRoute={(r) => nav(r)} />
      </section>

      {/* 5. NETWORK INTELLIGENCE IN MOTION */}
      <section className="relative z-10 px-5 lg:px-10 py-20 max-w-[1400px] mx-auto space-y-10">
        <div>
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#568CFF]">
            Workflow
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mt-2">
            Network Intelligence in Motion.
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {WORKFLOW_STEPS.map((st, idx) => (
            <motion.div
              key={st.num}
              initial={{ opacity: 0.9, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.05 }}
              transition={{ delay: idx * 0.05, duration: 0.4 }}
              className="p-5 border-t-2 border-[#39D8ED]/45 bg-gradient-to-b from-white/[0.03] to-transparent"
            >
              <div className="font-mono-tech text-xs text-[#39D8ED]">{st.num}</div>
              <h3 className="font-display text-lg font-semibold text-white mt-2">{st.title}</h3>
              <p className="text-xs text-[#9fb5cb] leading-relaxed mt-2">{st.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* 6. INTERACTIVE ARCHITECTURE & TECHNOLOGY */}
      <section id="architecture" className="relative z-10 px-5 lg:px-10 py-24 max-w-[1400px] mx-auto space-y-8">
        <div>
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#47E3A1]">
            System Architecture
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mt-2">
            Hybrid Native + Cloud-Ready Design.
          </h2>
        </div>

        <div className="rounded-3xl border border-white/12 bg-[#07101c]/90 p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {ARCH_LAYERS.map((layer) => {
              const Icon = layer.icon;
              const isAct = layer.id === activeArch;
              return (
                <button
                  key={layer.id}
                  onClick={() => setActiveArch(layer.id)}
                  className={`p-4 rounded-2xl border text-left transition-all ${
                    isAct
                      ? 'bg-[#0e1e30] border-[#39D8ED]/60 shadow-[0_0_24px_-12px_rgba(57,216,237,0.65)]'
                      : 'bg-[#050b14] border-white/10 hover:border-white/25'
                  }`}
                >
                  <Icon className="h-5 w-5 mb-3" style={{ color: layer.color }} />
                  <div className="font-display text-sm font-semibold text-white">{layer.title}</div>
                  <div className="font-mono-tech text-[10px] text-[#7f96ad] mt-1">{layer.subtitle}</div>
                </button>
              );
            })}
          </div>
          <div className="p-5 rounded-2xl bg-[#040810] border border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <div className="font-mono-tech text-[10px] uppercase tracking-wider" style={{ color: archNode.color }}>
                {archNode.title} · {archNode.subtitle}
              </div>
              <p className="text-sm text-[#c7d7e8] leading-relaxed">{archNode.detail}</p>
            </div>
            <button onClick={() => nav('/agents')} className="px-4 py-2 rounded-full border border-white/15 text-xs hover:border-[#39D8ED]/50 text-[#e7eff7]">
              Inspect Agent Setup →
            </button>
          </div>
        </div>
      </section>

      {/* 7. VERSIONED RELEASE TIMELINE (#changelog) */}
      <section id="changelog" className="relative z-10 px-5 lg:px-10 py-24 max-w-[1200px] mx-auto space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#39D8ED]">
              What's New · Release History
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mt-2">
              Continuously Engineered.
            </h2>
          </div>
          <span className="font-mono-tech text-xs px-3 py-1 rounded-full border border-[#47E3A1]/40 bg-[#47E3A1]/10 text-[#47E3A1]">
            Current Release: v{CURRENT_VERSION}
          </span>
        </div>

        <div className="relative border-l border-white/15 pl-6 sm:pl-10 space-y-10">
          {RELEASES.map((rel) => (
            <motion.article
              key={rel.version}
              initial={{ opacity: 0, x: -10 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              className="relative"
            >
              <span
                className="absolute -left-[31px] sm:-left-[47px] top-1.5 h-3 w-3 rounded-full border-2 border-[#03070e]"
                style={{ backgroundColor: rel.badge === 'LATEST' ? '#47E3A1' : rel.badge === 'MAJOR' ? '#39D8ED' : '#568CFF' }}
              />
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="font-display text-xl font-bold text-white">v{rel.version} — {rel.codename}</h3>
                <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded bg-white/10 text-[#c7d7e8]">{rel.date}</span>
                <span
                  className="font-mono-tech text-[9.5px] uppercase px-2 py-0.5 rounded border"
                  style={{
                    color: rel.badge === 'LATEST' ? '#47E3A1' : '#39D8ED',
                    borderColor: rel.badge === 'LATEST' ? 'rgba(71,227,161,0.4)' : 'rgba(57,216,237,0.35)',
                  }}
                >
                  {rel.badge}
                </span>
              </div>
              <p className="text-sm text-[#9fb5cb] mt-2 max-w-3xl">{rel.summary}</p>
              <ul className="mt-3 space-y-1.5 text-xs text-[#c7d7e8]">
                {rel.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#47E3A1] shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </motion.article>
          ))}
        </div>
      </section>

      {/* 8. SECURITY, PRIVACY & TRUST */}
      <section id="privacy" className="relative z-10 px-5 lg:px-10 py-20 max-w-[1400px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-8 rounded-3xl border border-white/12 bg-[#07111e]/90 space-y-4">
          <Lock className="h-6 w-6 text-[#47E3A1]" />
          <h2 className="font-display text-2xl sm:text-3xl font-bold">Privacy & Security by Design</h2>
          <p className="text-sm text-[#9fb5cb] leading-relaxed">
            NetSpectre collects OS endpoint metadata — never passwords, cookies, form contents, TLS keys, or packet payloads. Agent tokens are stored solely as SHA-256 hashes, external enrichment & Ollama stay strictly opt-in, and every view discloses its exact evidence provenance.
          </p>
        </div>
        <div className="lg:col-span-5 p-8 rounded-3xl border border-white/12 bg-[#07111e]/90 space-y-4">
          <Shield className="h-6 w-6 text-[#F4B860]" />
          <h2 className="font-display text-2xl font-bold">Honest Boundaries</h2>
          <p className="text-sm text-[#9fb5cb] leading-relaxed">
            Basic socket-table enumeration is never disguised as per-application bandwidth. DNS capture, packet payload inspection, and guaranteed threat detection are explicitly not claimed without authorized elevated drivers.
          </p>
        </div>
      </section>

      {/* 9. CINEMATIC FINAL CTA */}
      <section className="relative z-10 px-5 lg:px-10 py-28 text-center max-w-4xl mx-auto">
        <div
          className="rounded-[2.5rem] border border-white/12 p-10 sm:p-16 space-y-6 overflow-hidden relative"
          style={{
            background:
              'radial-gradient(ellipse at center, rgba(57,216,237,0.18), rgba(6,13,24,0.96) 65%)',
          }}
        >
          <h2 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">
            Your Network Has a Story.{' '}
            <span className="text-[#39D8ED]">Discover It.</span>
          </h2>
          <p className="text-sm sm:text-base text-[#a9bed4] max-w-xl mx-auto leading-relaxed">
            Explore the relationships, understand the activity and turn network observations into meaningful intelligence.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={() => nav('/')}
              className="px-8 py-3.5 rounded-full bg-[#39D8ED] text-[#040a12] font-semibold text-sm flex items-center gap-2 hover:brightness-110 transition-all shadow-[0_0_40px_-8px_rgba(57,216,237,0.85)]"
            >
              Open NetSpectre <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={() => nav('/help')}
              className="px-7 py-3.5 rounded-full border border-white/20 bg-white/[0.04] text-sm font-medium text-white hover:border-[#39D8ED]/55 transition-colors"
            >
              Explore Documentation
            </button>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/10 px-6 lg:px-12 py-8 text-xs text-[#7f96ad] flex flex-wrap items-center justify-between gap-4 max-w-[1400px] mx-auto">
        <div className="font-mono-tech">NetSpectre v{CURRENT_VERSION} · See Beyond Every Connection.</div>
        <div className="flex flex-wrap gap-6">
          <a href="#changelog" className="hover:text-white">Changelog</a>
          <button onClick={() => nav('/help')} className="hover:text-white">Documentation</button>
          <button onClick={() => nav('/settings')} className="hover:text-white">Privacy & Diagnostics</button>
          <button onClick={() => nav('/')} className="hover:text-white">Observatory</button>
        </div>
      </footer>
    </div>
  );
}
