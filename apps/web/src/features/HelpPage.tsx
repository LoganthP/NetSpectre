import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield, Terminal, Cpu, Globe, Clock, Briefcase } from 'lucide-react';
import { Panel } from '../components/ui';

export function HelpPage() {
  const nav = useNavigate();
  const steps = [
    { icon: Terminal, title: '1. Pair Your Native Host Agent', desc: 'Go to Agents & Pairing, generate a one-time code, and run netspectre-agent.exe on your Windows host.' },
    { icon: Cpu, title: '2. Inspect Real Processes & Sockets', desc: 'Explore owning applications, IPv4/IPv6 TCP connections, UDP endpoints, and deduplicated interface counters.' },
    { icon: Globe, title: '3. Visualize in 2D, 3D & Atlas', desc: 'Switch seamlessly between Sigma.js 2D Topology, Three.js 3D Network Universe, and Global Network Atlas.' },
    { icon: Clock, title: '4. Replay via Time Machine', desc: 'Revisit recorded network snapshots using the synchronized timeline scrubber.' },
    { icon: Briefcase, title: '5. Investigate & Export', desc: 'Promote entities into Investigation Studio cases, add notes with provenance, and export CSV/JSON/HTML reports.' },
  ];

  return (
    <div className="p-4 lg:p-5 space-y-4 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Getting Started with NetSpectre</h1>
          <p className="text-xs text-[var(--text-secondary)]">Transparent, local-first network observability. No cloud account required.</p>
        </div>
        <button onClick={() => nav('/agents')} className="px-4 py-2 rounded-full bg-[var(--accent-cyan)] text-[#080D14] font-semibold text-xs">
          Open Agent Pairing →
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <Panel key={s.title} innerClassName="p-5 flex gap-3.5">
              <Icon className="h-5 w-5 text-[var(--accent-cyan)] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-sm font-semibold">{s.title}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{s.desc}</p>
              </div>
            </Panel>
          );
        })}
      </div>

      <Panel innerClassName="p-5 space-y-2 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--text-primary)]">
          <Shield className="h-4 w-4 text-[var(--accent-green)]" /> Honest Measurement Limitations
        </div>
        <p>• Standard user privileges expose real processes, TCP/UDP IPv4+IPv6 endpoints, PID attribution, and 64-bit host interface byte counters.</p>
        <p>• Per-application and per-connection byte totals require elevated ETW / Npcap drivers and are intentionally shown as unavailable rather than invented.</p>
        <p>• External IP reputation & RDAP enrichment and local Ollama AI are optional and disabled by default.</p>
      </Panel>
    </div>
  );
}
