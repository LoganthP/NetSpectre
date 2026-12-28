"""Evidence-based analytics engine for imported capture metadata (strictly isolated from live telemetry)."""
from __future__ import annotations

import ipaddress
from collections import Counter, defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CaptureImport, DestinationIntel

_DOC_NETWORKS = (
    ipaddress.ip_network("192.0.2.0/24"),
    ipaddress.ip_network("198.51.100.0/24"),
    ipaddress.ip_network("203.0.113.0/24"),
    ipaddress.ip_network("2001:db8::/32"),
)

_CONVENTIONAL_PORTS = {
    20: "FTP-Data",
    21: "FTP",
    22: "SSH",
    23: "Telnet",
    25: "SMTP",
    53: "DNS",
    67: "DHCP",
    68: "DHCP",
    80: "HTTP",
    110: "POP3",
    123: "NTP",
    143: "IMAP",
    161: "SNMP",
    443: "HTTPS / QUIC",
    445: "SMB",
    465: "SMTPS",
    587: "SMTP-Sub",
    993: "IMAPS",
    995: "POP3S",
    1433: "MSSQL",
    3306: "MySQL",
    3389: "RDP",
    5432: "PostgreSQL",
    6379: "Redis",
    7844: "Cloudflare Tunnel",
    8080: "HTTP-Alt",
    8443: "HTTPS-Alt",
}


def classify_capture_ip(ip_str: str) -> tuple[str, int]:
    """Classify IP accurately including RFC 5737 / 3849 documentation-only blocks."""
    s = (ip_str or "").strip()
    if not s or s in ("*", "0.0.0.0", "::"):
        return "unresolved", 4
    try:
        ip = ipaddress.ip_address(s)
    except ValueError:
        return "unresolved", 4
    ver = ip.version
    if any(ip in net for net in _DOC_NETWORKS if net.version == ver):
        return "documentation", ver
    if ip.is_loopback:
        return "loopback", ver
    if ip.is_link_local:
        return "link_local", ver
    if ip.is_multicast:
        return "multicast", ver
    if ip.is_private:
        return "private", ver
    if ip.is_reserved or ip.is_unspecified:
        return "reserved", ver
    return "public", ver


def _transport_of(proto: str) -> str:
    p = (proto or "").lower()
    if p.startswith("tcp"):
        return "TCP"
    if p.startswith("udp"):
        return "UDP"
    if p.startswith("icmp"):
        return "ICMP"
    if p in ("ip_ref", "text_ip_ref"):
        return "IP_REF"
    return "OTHER"


_COUNTRY_TO_REGION = {
    "united states": "North America",
    "canada": "North America",
    "mexico": "North America",
    "brazil": "South America",
    "argentina": "South America",
    "chile": "South America",
    "colombia": "South America",
    "united kingdom": "Europe",
    "germany": "Europe",
    "netherlands": "Europe",
    "france": "Europe",
    "spain": "Europe",
    "sweden": "Europe",
    "ireland": "Europe",
    "italy": "Europe",
    "poland": "Europe",
    "switzerland": "Europe",
    "united arab emirates": "Middle East",
    "israel": "Middle East",
    "saudi arabia": "Middle East",
    "qatar": "Middle East",
    "india": "India",
    "singapore": "Southeast Asia",
    "malaysia": "Southeast Asia",
    "indonesia": "Southeast Asia",
    "thailand": "Southeast Asia",
    "vietnam": "Southeast Asia",
    "japan": "East Asia",
    "south korea": "East Asia",
    "china": "East Asia",
    "taiwan": "East Asia",
    "hong kong": "East Asia",
    "australia": "Oceania",
    "new zealand": "Oceania",
    "south africa": "Africa",
    "nigeria": "Africa",
    "kenya": "Africa",
    "egypt": "Africa",
}


def _country_to_region(country: str) -> str:
    return _COUNTRY_TO_REGION.get((country or "").strip().lower(), "Other")


def _norm_ip_key(raw: str) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    try:
        return str(ipaddress.ip_address(s))
    except ValueError:
        return s


def compute_capture_analytics(
    db: Session,
    ci: CaptureImport,
    transport_filter: str = "",
    ip_ver_filter: str = "",
    origin_filter: str = "",
    search: str = "",
    synthetic_geo: bool = False,
) -> dict[str, Any]:
    raw_flows: list[dict[str, Any]] = list(ci.flows_json or [])
    q = (search or "").strip().lower()
    tf = (transport_filter or "").strip().upper()
    ivf = (ip_ver_filter or "").strip()
    of = (origin_filter or "").strip()

    # Collect origin files before filtering
    origin_files = sorted({str(f.get("source_file") or ci.filename) for f in raw_flows})

    flows: list[dict[str, Any]] = []
    for f in raw_flows:
        tr = _transport_of(f.get("protocol", ""))
        sip = str(f.get("src_ip") or "")
        dip = str(f.get("dst_ip") or "")
        s_cls, s_ver = classify_capture_ip(sip)
        d_cls, d_ver = classify_capture_ip(dip)
        ipv = 6 if (":" in sip or ":" in dip or str(f.get("protocol", "")).endswith("6")) else 4
        orig = str(f.get("source_file") or ci.filename)

        if tf and tr != tf:
            continue
        if ivf and str(ipv) != ivf:
            continue
        if of and orig != of:
            continue
        if q:
            hay = f"{sip} {dip} {f.get('src_port', '')} {f.get('dst_port', '')} {f.get('protocol', '')} {orig}".lower()
            if q not in hay:
                continue

        flows.append({
            **f,
            "transport": tr,
            "ip_version": ipv,
            "src_class": s_cls,
            "dst_class": d_cls,
            "source_file": orig,
            "packets": int(f.get("packets", 1) or 1),
        })

    transport_counts = Counter()
    proto_counts = Counter()
    ip_ver_counts = Counter()
    state_counts = Counter()
    port_counts = Counter()
    port_transport: dict[str, set[str]] = defaultdict(set)
    src_counts = Counter()
    src_dests: dict[str, set[str]] = defaultdict(set)
    dst_counts = Counter()
    dst_ports: dict[str, set[int]] = defaultdict(set)
    dst_protos: dict[str, set[str]] = defaultdict(set)
    dst_sources: dict[str, set[str]] = defaultdict(set)
    class_counts = Counter()
    unique_endpoints: set[str] = set()
    public_ips: set[str] = set()
    doc_ips: set[str] = set()
    matrix_map: Counter = Counter()
    edge_protos: dict[tuple[str, str], set[str]] = defaultdict(set)
    flow_key_seen: Counter = Counter()
    timeline_buckets: Counter = Counter()
    timeline_tcp: Counter = Counter()
    timeline_udp: Counter = Counter()
    total_packets = 0
    has_timestamps = False

    for f in flows:
        pkts = f["packets"]
        total_packets += pkts
        tr = f["transport"]
        transport_counts[tr] += pkts
        proto_counts[f"{tr}{f['ip_version']}" if tr in ("TCP", "UDP", "ICMP") else str(f.get("protocol", "other")).upper()] += pkts
        ip_ver_counts[f"IPv{f['ip_version']}"] += pkts

        st = str(f.get("state") or "")
        if st:
            state_counts[st] += 1
        elif f.get("tcp_flags"):
            for fl in f["tcp_flags"]:
                state_counts[fl] += 1

        sip = f.get("src_ip") or ""
        dip = f.get("dst_ip") or ""
        fkey = (sip, dip, int(f.get("src_port") or 0), int(f.get("dst_port") or 0), str(f.get("protocol") or ""))
        flow_key_seen[fkey] += 1
        if sip:
            src_counts[sip] += pkts
            unique_endpoints.add(sip)
            if dip:
                src_dests[sip].add(dip)
                matrix_map[(sip, dip)] += pkts
                edge_protos[(sip, dip)].add(tr)
            if f["src_class"] == "documentation":
                doc_ips.add(sip)
            elif f["src_class"] == "public":
                public_ips.add(sip)
        if dip:
            dst_counts[dip] += pkts
            unique_endpoints.add(dip)
            dst_protos[dip].add(tr)
            if sip:
                dst_sources[dip].add(sip)
            class_counts[f["dst_class"]] += 1
            if f["dst_class"] == "documentation":
                doc_ips.add(dip)
            elif f["dst_class"] == "public":
                public_ips.add(dip)

        dp = int(f.get("dst_port") or 0)
        if dp > 0:
            port_counts[str(dp)] += pkts
            port_transport[str(dp)].add(tr)
            if dip:
                dst_ports[dip].add(dp)

        ts = str(f.get("timestamp") or "")
        if ts and len(ts) >= 16:
            has_timestamps = True
            bucket = ts[:19].replace("T", " ")
            timeline_buckets[bucket] += pkts
            if tr == "TCP":
                timeline_tcp[bucket] += pkts
            elif tr == "UDP":
                timeline_udp[bucket] += pkts

    # Cross-reference ONLY genuinely public IPs with cached DestinationIntel
    geo_markers: list[dict[str, Any]] = []
    if public_ips:
        dis = db.execute(
            select(DestinationIntel).where(
                DestinationIntel.ip.in_(list(public_ips)),
                DestinationIntel.is_public.is_(True),
                DestinationIntel.latitude.is_not(None),
                DestinationIntel.longitude.is_not(None),
            )
        ).scalars().all()
        for d in dis:
            geo_markers.append({
                "ip": d.ip,
                "latitude": d.latitude,
                "longitude": d.longitude,
                "city": d.city or "",
                "country_code": d.country_code or "",
                "country_name": d.country_name or "",
                "organization": d.organization or "",
                "asn": d.asn or "",
                "geo_source": d.geo_source or "",
                "total_observations": dst_counts.get(d.ip, 0) + src_counts.get(d.ip, 0),
                "protocols": sorted(dst_protos.get(d.ip, set())),
                "active_connections": 0,  # imported capture is NOT live
            })

    # Parsing completeness score (honestly NOT a security score!)
    am = ci.archive_meta_json or {}
    parsed_files = len(am.get("files_analyzed") or []) or max(1, len(origin_files))
    skipped_list = list(am.get("files_skipped") or [])
    skipped_files = len(skipped_list)
    duplicate_observations = sum(c - 1 for c in flow_key_seen.values() if c > 1)
    completeness_pct = round((parsed_files / max(parsed_files + skipped_files, 1)) * 100)

    # Load explicit synthetic geo fixtures (from this import or parent archive if inspecting a child)
    raw_fixtures: list[dict[str, Any]] = list(am.get("geo_fixtures") or [])
    raw_conflicts: list[dict[str, Any]] = list(am.get("geo_fixture_conflicts") or [])
    if not raw_fixtures and ci.parent_id:
        parent = db.execute(select(CaptureImport).where(CaptureImport.id == ci.parent_id)).scalar_one_or_none()
        if parent and parent.archive_meta_json:
            raw_fixtures = list(parent.archive_meta_json.get("geo_fixtures") or [])
            raw_conflicts = list(parent.archive_meta_json.get("geo_fixture_conflicts") or [])

    fixture_map: dict[str, dict[str, Any]] = {}
    for fx in raw_fixtures:
        k = _norm_ip_key(fx.get("ip", ""))
        if k and isinstance(fx.get("latitude"), (int, float)) and isinstance(fx.get("longitude"), (int, float)):
            fixture_map[k] = fx

    # Build Synthetic Geo markers, arcs, and analytics ONLY when synthetic_geo=True (opt-in!)
    synth_host: dict[str, Any] | None = None
    synth_markers: list[dict[str, Any]] = []
    synth_paths: list[dict[str, Any]] = []
    geo_analytics: dict[str, Any] | None = None
    mapped_fixture_ips: set[str] = set()
    excluded_reserved_ips: set[str] = set()
    unresolved_ips: set[str] = set()

    if synthetic_geo and fixture_map:
        dst_stats: dict[str, dict[str, Any]] = {}
        arc_stats: dict[tuple[str, str, str], dict[str, Any]] = {}
        country_pkts: Counter = Counter()
        country_region: dict[str, str] = {}
        region_stats: dict[str, dict[str, Any]] = {}
        ipver_geo: Counter = Counter()
        region_matrix_map: Counter = Counter()
        region_matrix_srcs: set[str] = set()
        geo_tl_buckets: Counter = Counter()
        geo_tl_tcp: Counter = Counter()
        geo_tl_udp: Counter = Counter()

        for f in flows:
            sip = _norm_ip_key(f.get("src_ip") or "")
            dip = _norm_ip_key(f.get("dst_ip") or "")
            pkts = f["packets"]
            tr = f["transport"]
            ipv = f["ip_version"]
            sfx = fixture_map.get(sip)
            dfx = fixture_map.get(dip)
            orig = f["source_file"]
            app = str(f.get("app_name") or "").strip()

            if sfx and not synth_host:
                synth_host = {
                    "ip": sip,
                    "latitude": sfx["latitude"],
                    "longitude": sfx["longitude"],
                    "city": sfx.get("city", ""),
                    "country": sfx.get("country", ""),
                    "label": f"{sfx.get('city', 'Origin')}, {sfx.get('country', '')} (Synthetic Source · {sip})",
                    "geo_source": sfx.get("geo_source", "synthetic_test_fixture"),
                    "synthetic": True,
                }
            if dfx:
                mapped_fixture_ips.add(dip)
                if sfx:
                    mapped_fixture_ips.add(sip)
                city = dfx.get("city", "")
                country = dfx.get("country", "Unknown")
                region = _country_to_region(country)
                st = dst_stats.setdefault(dip, {
                    "ip": dip,
                    "latitude": dfx["latitude"],
                    "longitude": dfx["longitude"],
                    "city": city,
                    "country_name": country,
                    "country_code": country[:2].upper() if country else "",
                    "region": region,
                    "ip_version": ipv,
                    "geo_source": dfx.get("geo_source", "synthetic_test_fixture"),
                    "synthetic": True,
                    "total_observations": 0,
                    "packets": 0,
                    "connections": 0,
                    "protocols": set(),
                    "apps": set(),
                    "origin_files": set(),
                    "active_connections": 0,
                })
                st["total_observations"] += pkts
                st["packets"] += pkts
                st["connections"] += 1
                st["protocols"].add(tr)
                if app:
                    st["apps"].add(app)
                st["origin_files"].add(orig)

                country_pkts[country] += pkts
                country_region[country] = region
                ipver_geo[f"IPv{ipv}"] += pkts
                rs = region_stats.setdefault(region, {"name": region, "value": 0, "tcp": 0, "udp": 0, "ipv4": 0, "ipv6": 0})
                rs["value"] += pkts
                if tr == "TCP":
                    rs["tcp"] += pkts
                elif tr == "UDP":
                    rs["udp"] += pkts
                if ipv == 6:
                    rs["ipv6"] += pkts
                else:
                    rs["ipv4"] += pkts

                src_label = f"{sfx.get('city', sip)}" if sfx else (sip or "Unknown")
                region_matrix_srcs.add(src_label)
                region_matrix_map[(src_label, region)] += pkts

                ts = str(f.get("timestamp") or "")
                if ts and len(ts) >= 16:
                    bucket = ts[:16].replace("T", " ")
                    geo_tl_buckets[bucket] += pkts
                    if tr == "TCP":
                        geo_tl_tcp[bucket] += pkts
                    elif tr == "UDP":
                        geo_tl_udp[bucket] += pkts

                if sfx and (sfx["latitude"] != dfx["latitude"] or sfx["longitude"] != dfx["longitude"]):
                    akey = (sip, dip, tr)
                    ac = arc_stats.setdefault(akey, {
                        "from": [sfx["longitude"], sfx["latitude"]],
                        "to": [dfx["longitude"], dfx["latitude"]],
                        "src_ip": sip,
                        "dst_ip": dip,
                        "src_city": sfx.get("city", ""),
                        "dst_city": city,
                        "dst_country": country,
                        "dst_region": region,
                        "protocol": tr,
                        "ip_version": ipv,
                        "packets": 0,
                        "connections": 0,
                        "synthetic": True,
                        "active": 1,
                    })
                    ac["packets"] += pkts
                    ac["connections"] += 1

        # If flows were filtered out (e.g. origin filter to pcap with no inline src fixture), still place Bengaluru source if present
        if not synth_host:
            for fx in fixture_map.values():
                if "bengaluru" in str(fx.get("city", "")).lower():
                    synth_host = {
                        "ip": fx["ip"],
                        "latitude": fx["latitude"],
                        "longitude": fx["longitude"],
                        "city": fx.get("city", ""),
                        "country": fx.get("country", ""),
                        "label": f"{fx.get('city', 'Origin')}, {fx.get('country', '')} (Synthetic Source · {fx['ip']})",
                        "geo_source": fx.get("geo_source", "synthetic_test_fixture"),
                        "synthetic": True,
                    }
                    break

        for st in sorted(dst_stats.values(), key=lambda x: -x["packets"]):
            synth_markers.append({
                **st,
                "protocols": sorted(st["protocols"]),
                "apps": sorted(st["apps"]),
                "origin_files": sorted(st["origin_files"]),
            })
        for ac in sorted(arc_stats.values(), key=lambda x: -x["packets"]):
            synth_paths.append({**ac, "weight": ac["packets"]})

        region_list = sorted(region_stats.values(), key=lambda x: -x["value"])
        region_names = [r["name"] for r in region_list]
        rm_srcs = sorted(region_matrix_srcs)
        geo_analytics = {
            "top_countries": [{"name": k, "value": v, "region": country_region.get(k, "Other")} for k, v in country_pkts.most_common(12)],
            "regions": region_list,
            "destination_ranking": synth_markers[:20],
            "ip_version_geo": [{"name": k, "value": v} for k, v in ipver_geo.most_common()],
            "region_matrix": {
                "sources": rm_srcs,
                "regions": region_names,
                "cells": [
                    {"src": s, "region": r, "packets": region_matrix_map.get((s, r), 0)}
                    for s in rm_srcs
                    for r in region_names
                    if region_matrix_map.get((s, r), 0) > 0
                ],
            },
            "timeline": [
                {"bucket": b, "packets": geo_tl_buckets[b], "tcp": geo_tl_tcp.get(b, 0), "udp": geo_tl_udp.get(b, 0)}
                for b in sorted(geo_tl_buckets.keys())
            ],
        }

    # Compute accurate separate endpoint counts (never hides excluded vs unresolved!)
    real_geo_ips = {m["ip"] for m in geo_markers}
    for ep in unique_endpoints:
        ne = _norm_ip_key(ep)
        cls, _ = classify_capture_ip(ep)
        if ne in real_geo_ips:
            continue
        if synthetic_geo and ne in mapped_fixture_ips:
            continue
        if cls in ("documentation", "private", "loopback", "link_local", "multicast", "reserved"):
            excluded_reserved_ips.add(ne)
        else:
            unresolved_ips.add(ne)

    # Build 3D Endpoint Graph (strictly endpoints — NEVER fabricates application nodes!)
    graph_nodes: list[dict[str, Any]] = []
    graph_edges: list[dict[str, Any]] = []
    seen_ep = set()
    top_eps = [ip for ip, _ in (src_counts + dst_counts).most_common(32)]
    for ip in top_eps:
        if ip in seen_ep:
            continue
        seen_ep.add(ip)
        cls, ver = classify_capture_ip(ip)
        is_src = src_counts.get(ip, 0) >= dst_counts.get(ip, 0)
        graph_nodes.append({
            "id": f"ep:{ip}",
            "label": ip,
            "role": "source" if is_src else "destination",
            "classification": cls,
            "ip_version": ver,
            "packets": src_counts.get(ip, 0) + dst_counts.get(ip, 0),
        })
    for (sip, dip), cnt in matrix_map.most_common(60):
        if sip in seen_ep and dip in seen_ep:
            graph_edges.append({
                "id": f"{sip}->{dip}",
                "source": f"ep:{sip}",
                "target": f"ep:{dip}",
                "packets": cnt,
                "protocols": sorted(edge_protos.get((sip, dip), set())),
            })

    # Full unique endpoint classification summary for Geographic Intelligence tab
    endpoints_classified = []
    for ip in sorted(unique_endpoints, key=lambda x: -(src_counts.get(x, 0) + dst_counts.get(x, 0))):
        cls, ver = classify_capture_ip(ip)
        role = "both" if (src_counts.get(ip, 0) > 0 and dst_counts.get(ip, 0) > 0) else ("source" if src_counts.get(ip, 0) > 0 else "destination")
        endpoints_classified.append({
            "ip": ip,
            "role": role,
            "classification": cls,
            "ip_version": ver,
            "packets": src_counts.get(ip, 0) + dst_counts.get(ip, 0),
        })

    # Evidence-based Capture Intelligence Insights
    insights: list[dict[str, Any]] = []
    total_pkts_safe = max(total_packets, 1)
    if dst_counts:
        top_dst, top_dc = dst_counts.most_common(1)[0]
        share = round((top_dc / total_pkts_safe) * 100, 1)
        insights.append({
            "title": f"Top destination concentration: {top_dst}",
            "explanation": f"Accounts for {share}% ({top_dc}/{total_packets}) of imported packet/reference observations across {len(dst_sources.get(top_dst, set()))} source endpoint(s).",
            "confidence": "High (exact imported count)",
            "endpoints": [top_dst],
            "metrics": {"share_pct": share, "packets": top_dc, "distinct_sources": len(dst_sources.get(top_dst, set()))},
            "action": "Filter flow table by this destination or inspect its port profile.",
        })
    if port_counts:
        top_p, top_pc = port_counts.most_common(1)[0]
        svc = _CONVENTIONAL_PORTS.get(int(top_p), "Unassigned / custom")
        insights.append({
            "title": f"Dominant destination port: :{top_p} ({svc})",
            "explanation": f"Observed {top_pc} packet/reference count(s) on port {top_p}. '{svc}' is a conventional port association, not proof of the actual application protocol.",
            "confidence": "High (metadata observation)",
            "endpoints": [f":{top_p}"],
            "metrics": {"port": int(top_p), "packets": top_pc, "share_pct": round((top_pc / total_pkts_safe) * 100, 1)},
            "action": "Verify whether this port matches expected services for the capture scope.",
        })
    if ip_ver_counts.get("IPv6", 0) > 0:
        v6_pct = round((ip_ver_counts["IPv6"] / total_pkts_safe) * 100, 1)
        insights.append({
            "title": f"IPv6 traffic share: {v6_pct}%",
            "explanation": f"{ip_ver_counts['IPv6']} IPv6 observations vs {ip_ver_counts.get('IPv4', 0)} IPv4 observations.",
            "confidence": "High (header/address version)",
            "endpoints": [],
            "metrics": {"ipv6": ip_ver_counts["IPv6"], "ipv4": ip_ver_counts.get("IPv4", 0), "share_pct": v6_pct},
            "action": "Use the IPv6 filter to isolate dual-stack or tunnel behavior.",
        })
    if doc_ips:
        insights.append({
            "title": f"{len(doc_ips)} RFC 5737/3849 documentation-only IP(s) detected",
            "explanation": "Reserved example/documentation addresses (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32) cannot be geolocated and are honestly excluded from the map.",
            "confidence": "Exact (RFC range match)",
            "endpoints": sorted(doc_ips)[:6],
            "metrics": {"documentation_ips": len(doc_ips), "geolocated": len(geo_markers)},
            "action": "Expected for synthetic/sample captures. Upload a capture with real public IPs to plot geographic markers.",
        })
    multi_src = [(ip, len(srcs)) for ip, srcs in dst_sources.items() if len(srcs) >= 2]
    if multi_src:
        multi_src.sort(key=lambda x: x[1], reverse=True)
        dip, sc = multi_src[0]
        insights.append({
            "title": f"Shared destination contacted by {sc} sources",
            "explanation": f"Endpoint {dip} received traffic from {sc} distinct source addresses inside this capture.",
            "confidence": "High (exact flow count)",
            "endpoints": [dip],
            "metrics": {"distinct_sources": sc, "packets": dst_counts.get(dip, 0)},
            "action": "Inspect the Communication Matrix to trace each source relationship.",
        })
    if not insights:
        insights.append({
            "title": "Minimal structured flow metadata available",
            "explanation": "Upload PCAP/PCAPNG/JSON/CSV files with endpoint metadata to generate richer statistical observations.",
            "confidence": "Informational",
            "endpoints": [],
            "action": "Check the Imported Files tab for skipped or unsupported entries.",
        })

    # Top sources & destinations formatted
    top_dest_rows = [
        {
            "ip": ip,
            "packets": cnt,
            "classification": classify_capture_ip(ip)[0],
            "unique_ports": len(dst_ports.get(ip, set())),
            "ports": sorted(dst_ports.get(ip, set()))[:6],
            "protocols": sorted(dst_protos.get(ip, set())),
            "source_count": len(dst_sources.get(ip, set())),
        }
        for ip, cnt in dst_counts.most_common(12)
    ]
    top_src_rows = [
        {
            "ip": ip,
            "packets": cnt,
            "classification": classify_capture_ip(ip)[0],
            "destination_count": len(src_dests.get(ip, set())),
        }
        for ip, cnt in src_counts.most_common(12)
    ]
    port_rows = [
        {
            "port": int(p),
            "service_hint": _CONVENTIONAL_PORTS.get(int(p), "Custom / Unregistered"),
            "packets": cnt,
            "protocols": sorted(port_transport.get(p, set())),
            "standard": int(p) in _CONVENTIONAL_PORTS,
        }
        for p, cnt in port_counts.most_common(16)
    ]

    matrix_srcs = [ip for ip, _ in src_counts.most_common(8)]
    matrix_dsts = [ip for ip, _ in dst_counts.most_common(8)]
    matrix_cells = [
        {"src": s, "dst": d, "packets": matrix_map.get((s, d), 0)}
        for s in matrix_srcs
        for d in matrix_dsts
        if matrix_map.get((s, d), 0) > 0
    ]

    timeline = [
        {"bucket": b, "packets": timeline_buckets[b], "tcp": timeline_tcp.get(b, 0), "udp": timeline_udp.get(b, 0)}
        for b in sorted(timeline_buckets.keys())
    ]

    # Endpoint activity heatmap (top 8 dsts × origin file / time slot)
    heatmap_rows = [
        {"endpoint": d["ip"], "file": f["source_file"].split("/")[-1], "packets": f["packets"]}
        for d in top_dest_rows[:8]
        for f in flows
        if f.get("dst_ip") == d["ip"]
    ][:120]

    return {
        "id": ci.id,
        "filename": ci.display_name or ci.filename,
        "original_filename": ci.filename,
        "file_format": ci.file_format,
        "provenance": "imported",
        "origin_files": origin_files,
        "kpis": {
            "total_packets": total_packets,
            "unique_flows": len(flows),
            "unique_sources": len(src_counts),
            "unique_destinations": len(dst_counts),
            "unique_endpoints": len(unique_endpoints),
            "tcp_observations": transport_counts.get("TCP", 0),
            "udp_observations": transport_counts.get("UDP", 0),
            "ipv4_observations": ip_ver_counts.get("IPv4", 0),
            "ipv6_observations": ip_ver_counts.get("IPv6", 0),
            "unique_ports": len(port_counts),
            "process_attribution": "Unavailable in capture",
            "geolocated_destinations": len(synth_markers) if (synthetic_geo and fixture_map) else len(geo_markers),
            "verified_real_geo": len(real_geo_ips),
            "synthetic_fixture_count": len(synth_markers) if (synthetic_geo and fixture_map) else 0,
            "documentation_ips": len(doc_ips),
            "excluded_reserved_count": len(excluded_reserved_ips),
            "unresolved_public": len(unresolved_ips),
        },
        "health": {
            "files_parsed": parsed_files,
            "files_skipped": skipped_files,
            "files_skipped_list": skipped_list[:20],
            "duplicate_observations": duplicate_observations,
            "unsupported_formats": sum(1 for s in skipped_list if "unsupported" in str(s).lower()),
            "invalid_records": am.get("invalid_records", 0),
            "warnings": am.get("warnings", []),
            "import_duration_ms": ci.import_duration_ms or 0,
            "completeness_score": completeness_pct,
            "score_note": "Parsing completeness based on parsed vs skipped entries — not a security score.",
        },
        "distributions": {
            "transport": [{"name": k, "value": v} for k, v in transport_counts.most_common()],
            "ip_version": [{"name": k, "value": v} for k, v in ip_ver_counts.most_common()],
            "protocols": [{"name": k, "value": v} for k, v in proto_counts.most_common()],
            "states_flags": [{"name": k, "value": v} for k, v in state_counts.most_common(10)],
            "classification": [{"name": k.replace("_", " ").upper(), "value": v} for k, v in class_counts.most_common()],
        },
        "timeline": timeline,
        "has_timestamps": has_timestamps,
        "top_destinations": top_dest_rows,
        "top_sources": top_src_rows,
        "ports": port_rows,
        "matrix": {"sources": matrix_srcs, "destinations": matrix_dsts, "cells": matrix_cells},
        "heatmap": heatmap_rows,
        "graph_3d": {"nodes": graph_nodes, "edges": graph_edges},
        "geo": {
            "host": synth_host if (synthetic_geo and fixture_map) else None,
            "markers": synth_markers if (synthetic_geo and fixture_map) else geo_markers,
            "paths": synth_paths if (synthetic_geo and fixture_map) else [],
            "synthetic_mode": bool(synthetic_geo and fixture_map),
            "fixture_available": bool(fixture_map),
            "fixture_count": len(fixture_map),
            "fixture_conflicts": raw_conflicts[:20],
            "counts": {
                "verified_real_geo": len(real_geo_ips),
                "synthetic_fixture_count": len(synth_markers) if (synthetic_geo and fixture_map) else 0,
                "unresolved_count": len(unresolved_ips),
                "excluded_reserved_count": len(excluded_reserved_ips),
            },
            "geo_analytics": geo_analytics,
            "documentation_count": len(doc_ips),
            "documentation_samples": sorted(doc_ips)[:8],
            "endpoints_classified": endpoints_classified[:100],
            "provider": {
                "active_provider": (
                    "synthetic_test_fixture"
                    if (synthetic_geo and fixture_map)
                    else ("rfc-excluded" if (doc_ips and not public_ips) else "capture-crossref")
                ),
                "geolocated_count": len(synth_markers) if (synthetic_geo and fixture_map) else len(geo_markers),
                "unresolved_public_count": len(unresolved_ips),
                "enrichment_available": bool(public_ips and len(geo_markers) > 0),
                "synthetic_mode": bool(synthetic_geo and fixture_map),
            },
            "note": (
                f"SYNTHETIC TEST DATA — Plotting {len(synth_markers)} synthetic destination(s) and {len(synth_paths)} arc(s) using explicit test fixture coordinates (provenance: synthetic_test_fixture). Never treated as real IP geolocation."
                if (synthetic_geo and fixture_map)
                else (
                    f"Capture contains {len(doc_ips)} RFC 5737/3849 reserved documentation address(es) which cannot be geolocated and are excluded by default."
                    + (f" This capture includes {len(fixture_map)} explicit synthetic test fixture mapping(s) — enable Synthetic Geo Fixture Mode above to visualize them." if fixture_map else "")
                    if doc_ips and not geo_markers
                    else "Source host location inside imported captures is unknown; destination markers plot independently without fabricated arcs."
                )
            ),
        },
        "insights": insights,
        "flows": flows[:500],
    }


def compare_captures(db: Session, a: CaptureImport, b: CaptureImport) -> dict[str, Any]:
    aa = compute_capture_analytics(db, a)
    ab = compute_capture_analytics(db, b)
    da = {d["ip"] for d in aa["top_destinations"]}
    db_set = {d["ip"] for d in ab["top_destinations"]}
    shared = sorted(da & db_set)
    only_a = sorted(da - db_set)
    only_b = sorted(db_set - da)
    return {
        "a": {"id": a.id, "name": a.display_name or a.filename, "kpis": aa["kpis"], "protocols": aa["distributions"]["transport"]},
        "b": {"id": b.id, "name": b.display_name or b.filename, "kpis": ab["kpis"], "protocols": ab["distributions"]["transport"]},
        "destination_overlap": {"shared": shared, "only_a": only_a, "only_b": only_b},
        "delta": {
            "packets": ab["kpis"]["total_packets"] - aa["kpis"]["total_packets"],
            "flows": ab["kpis"]["unique_flows"] - aa["kpis"]["unique_flows"],
            "unique_destinations": ab["kpis"]["unique_destinations"] - aa["kpis"]["unique_destinations"],
        },
    }
