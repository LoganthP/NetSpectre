"""Safe metadata-only capture parser (PCAP, PCAPNG, NetSpectre JSON, CSV, and safe ZIP archives).

Extracts timestamps, TCP flags, IPv4 & IPv6 metadata, normalized transport protocols,
and parent/child archive structure strictly in memory. Never retains packet payloads.
"""
from __future__ import annotations

import csv
import io
import ipaddress
import json
import re
import struct
import time
import zipfile
from collections import Counter
from datetime import datetime, timezone
from typing import Any

MAX_ZIP_FILES = 50
MAX_ZIP_FILE_BYTES = 25 * 1024 * 1024
MAX_ZIP_TOTAL_BYTES = 80 * 1024 * 1024
_IPV4_RE = re.compile(r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b")
_SUPPORTED_INNER = (".pcap", ".cap", ".pcapng", ".json", ".csv")
_TEXT_EXTS = (".log", ".txt", ".cfg", ".conf", ".yml", ".yaml", ".xml", ".ndjson")


def _normalize_ip(raw_ip: str) -> str:
    s = str(raw_ip or "").strip()
    if not s:
        return ""
    try:
        return str(ipaddress.ip_address(s))
    except ValueError:
        return ""


def _parse_bool_flag(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    return str(val or "").strip().lower() in ("1", "true", "yes", "y", "on")


def _validate_geo_fixture(
    raw_ip: str,
    lat: Any,
    lon: Any,
    city: str = "",
    country: str = "",
    geo_source: str = "",
    test_fixture: Any = False,
    origin_file: str = "",
) -> dict[str, Any] | None:
    ip = _normalize_ip(raw_ip)
    if not ip:
        return None
    if lat in (None, "") or lon in (None, ""):
        return None
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        return None
    if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0):
        return None
    is_synth = _parse_bool_flag(test_fixture) or str(geo_source or "").strip().lower() in (
        "synthetic_test_fixture",
        "test_fixture",
        "synthetic",
    )
    if not is_synth:
        return None
    return {
        "ip": ip,
        "ip_version": 6 if ":" in ip else 4,
        "latitude": round(lat_f, 6),
        "longitude": round(lon_f, 6),
        "city": str(city or "").strip(),
        "country": str(country or "").strip(),
        "geo_source": str(geo_source or "synthetic_test_fixture").strip() or "synthetic_test_fixture",
        "test_fixture": True,
        "origin_file": origin_file,
    }


def _merge_geo_fixture(
    fixture_map: dict[str, dict[str, Any]],
    conflicts: list[dict[str, Any]],
    rec: dict[str, Any] | None,
) -> None:
    if not rec:
        return
    ip = rec["ip"]
    existing = fixture_map.get(ip)
    if not existing:
        fixture_map[ip] = rec
        return
    # Detect conflicting coordinates (> 0.01 deg delta)
    if abs(existing["latitude"] - rec["latitude"]) > 0.01 or abs(existing["longitude"] - rec["longitude"]) > 0.01:
        conflicts.append({
            "ip": ip,
            "existing": {"latitude": existing["latitude"], "longitude": existing["longitude"], "city": existing["city"], "origin_file": existing["origin_file"]},
            "conflicting": {"latitude": rec["latitude"], "longitude": rec["longitude"], "city": rec["city"], "origin_file": rec["origin_file"]},
        })
        return
    # Fill missing city/country metadata if duplicate agrees on coordinates
    if not existing.get("city") and rec.get("city"):
        existing["city"] = rec["city"]
    if not existing.get("country") and rec.get("country"):
        existing["country"] = rec["country"]


def _normalize_proto(proto: str, src_ip: str = "", dst_ip: str = "") -> tuple[str, int]:
    p = (proto or "other").strip().lower()
    is_v6 = (":" in (src_ip or "")) or (":" in (dst_ip or "")) or p.endswith("6")
    ip_ver = 6 if is_v6 else 4
    if p.startswith("tcp"):
        return f"tcp{ip_ver}", ip_ver
    if p.startswith("udp"):
        return f"udp{ip_ver}", ip_ver
    if p.startswith("icmp"):
        return f"icmp{ip_ver}", ip_ver
    if p in ("ip_ref", "text_ip_ref"):
        return "ip_ref", ip_ver
    return p if p else "other", ip_ver


def _decode_tcp_flags(byte_val: int) -> list[str]:
    flags = []
    if byte_val & 0x02:
        flags.append("SYN")
    if byte_val & 0x10:
        flags.append("ACK")
    if byte_val & 0x01:
        flags.append("FIN")
    if byte_val & 0x04:
        flags.append("RST")
    if byte_val & 0x08:
        flags.append("PSH")
    return flags


def parse_capture(filename: str, content: bytes) -> dict[str, Any]:
    t0 = time.perf_counter()
    lower = filename.lower()
    if lower.endswith(".zip"):
        res = _parse_zip(content)
    elif lower.endswith(".json"):
        res = _parse_json(content)
    elif lower.endswith(".csv"):
        res = _parse_csv(content)
    elif lower.endswith(".pcap") or lower.endswith(".cap"):
        res = _parse_pcap(content)
    elif lower.endswith(".pcapng"):
        res = _parse_pcapng(content)
    else:
        raise ValueError("Unsupported file format. Accepted: .pcap, .pcapng, .cap, .json, .csv, .zip")
    res["import_duration_ms"] = max(1, int((time.perf_counter() - t0) * 1000))
    return res


def _parse_text_ips(member_name: str, raw: bytes) -> tuple[Counter, list[dict[str, Any]]]:
    text = raw.decode("utf-8", errors="ignore")
    ips = Counter(_IPV4_RE.findall(text))
    proto_counts = Counter()
    flows = []
    if ips:
        proto_counts["ip_ref"] += sum(ips.values())
        for ip, cnt in ips.most_common(120):
            flows.append({
                "protocol": "ip_ref",
                "src_ip": "",
                "src_port": 0,
                "dst_ip": ip,
                "dst_port": 0,
                "packets": cnt,
                "ip_version": 4,
                "source_file": member_name,
                "record_kind": "endpoint_ref",
                "process_attribution": "unavailable_in_capture",
            })
    return proto_counts, flows


def _parse_zip(content: bytes) -> dict[str, Any]:
    if not zipfile.is_zipfile(io.BytesIO(content)):
        raise ValueError("Invalid or corrupted .zip archive")

    total_packets = 0
    total_flows = 0
    proto_counts: Counter = Counter()
    all_flows: list[dict[str, Any]] = []
    files_analyzed: list[str] = []
    files_skipped: list[str] = []
    warnings: list[str] = []
    children: list[dict[str, Any]] = []
    ext_counts: Counter = Counter()
    fixture_map: dict[str, dict[str, Any]] = {}
    fixture_conflicts: list[dict[str, Any]] = []
    total_uncompressed = 0

    with zipfile.ZipFile(io.BytesIO(content), "r") as zf:
        members = zf.infolist()
        if not members:
            raise ValueError("ZIP archive is empty")

        for info in members:
            if len(files_analyzed) + len(files_skipped) >= MAX_ZIP_FILES:
                warnings.append(f"Entry limit reached ({MAX_ZIP_FILES}); remaining files skipped.")
                break
            name = info.filename
            if info.is_dir() or name.startswith("__MACOSX/") or name.endswith(".DS_Store"):
                continue
            if name.startswith("/") or name.startswith("\\") or ".." in name.replace("\\", "/").split("/"):
                files_skipped.append(f"{name} (unsafe path)")
                warnings.append(f"Skipped unsafe path: {name}")
                continue
            if info.flag_bits & 0x1:
                files_skipped.append(f"{name} (encrypted)")
                warnings.append(f"Skipped encrypted entry: {name}")
                continue
            if info.file_size > MAX_ZIP_FILE_BYTES:
                files_skipped.append(f"{name} (exceeds 25 MB cap)")
                continue
            if total_uncompressed + info.file_size > MAX_ZIP_TOTAL_BYTES:
                files_skipped.append(f"{name} (exceeds 80 MB total cap)")
                break

            lower = name.lower()
            ext = "." + lower.rsplit(".", 1)[-1] if "." in lower else "(no ext)"
            ext_counts[ext] += 1

            try:
                raw = zf.read(info)
                total_uncompressed += len(raw)
                if lower.endswith(_SUPPORTED_INNER):
                    sub = parse_capture(name, raw)
                    sub_flows = [dict(f, source_file=name) for f in (sub.get("flows") or [])[:400]]
                    sub_meta = sub.get("archive_meta") or {}
                    for fx in (sub_meta.get("geo_fixtures") or []):
                        fx_copy = dict(fx)
                        if not fx_copy.get("origin_file"):
                            fx_copy["origin_file"] = name
                        _merge_geo_fixture(fixture_map, fixture_conflicts, fx_copy)
                    fixture_conflicts.extend(sub_meta.get("geo_fixture_conflicts") or [])
                    total_packets += int(sub.get("packet_count", 0))
                    total_flows += int(sub.get("flow_count", 0))
                    proto_counts.update(sub.get("protocol_summary") or {})
                    all_flows.extend(sub_flows)
                    files_analyzed.append(name)
                    children.append({
                        "filename": name,
                        "file_format": sub["file_format"],
                        "size_bytes": len(raw),
                        "packet_count": sub["packet_count"],
                        "flow_count": sub["flow_count"],
                        "protocol_summary": sub["protocol_summary"],
                        "flows": sub_flows,
                        "import_duration_ms": sub.get("import_duration_ms", 1),
                        "archive_meta": {
                            "parent_archive": True,
                            "geo_fixtures": sub_meta.get("geo_fixtures") or [],
                            "geo_fixture_conflicts": sub_meta.get("geo_fixture_conflicts") or [],
                            "has_synthetic_geo_fixtures": bool(sub_meta.get("geo_fixtures")),
                            "is_geo_sidecar": bool(sub_meta.get("is_geo_sidecar")),
                            "warnings": sub_meta.get("warnings") or [],
                        },
                    })
                elif lower.endswith(_TEXT_EXTS):
                    pc, tf = _parse_text_ips(name, raw)
                    if tf:
                        proto_counts.update(pc)
                        total_flows += len(tf)
                        total_packets += sum(pc.values())
                        all_flows.extend(tf)
                    files_analyzed.append(name)
                    children.append({
                        "filename": name,
                        "file_format": "log",
                        "size_bytes": len(raw),
                        "packet_count": sum(pc.values()),
                        "flow_count": len(tf),
                        "protocol_summary": dict(pc) or {"text_log": 1},
                        "flows": tf,
                        "import_duration_ms": 1,
                    })
                else:
                    files_skipped.append(f"{name} (unsupported extension)")
            except Exception as exc:
                files_skipped.append(f"{name} ({str(exc)[:60]})")
                warnings.append(f"Failed parsing {name}: {str(exc)[:80]}")

    if fixture_conflicts:
        warnings.append(f"Detected {len(fixture_conflicts)} conflicting synthetic geo fixture coordinate mapping(s).")

    return {
        "file_format": "zip",
        "packet_count": total_packets,
        "flow_count": total_flows,
        "protocol_summary": dict(proto_counts),
        "flows": all_flows[:1000],
        "children": children,
        "archive_meta": {
            "files_analyzed": files_analyzed,
            "files_skipped": files_skipped,
            "extensions": dict(ext_counts),
            "uncompressed_bytes": total_uncompressed,
            "warnings": warnings,
            "geo_fixtures": list(fixture_map.values()),
            "geo_fixture_conflicts": fixture_conflicts[:50],
            "has_synthetic_geo_fixtures": bool(fixture_map),
        },
    }


def _parse_json(content: bytes) -> dict[str, Any]:
    data = json.loads(content.decode("utf-8"))
    fixture_map: dict[str, dict[str, Any]] = {}
    fixture_conflicts: list[dict[str, Any]] = []
    warnings: list[str] = []
    is_geo_sidecar = False

    def _ingest_fixture_records(records: Any, default_synth: bool = False) -> None:
        if not isinstance(records, list):
            return
        for rec in records[:2000]:
            if not isinstance(rec, dict):
                continue
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    raw_ip=rec.get("ip", ""),
                    lat=rec.get("latitude", rec.get("lat")),
                    lon=rec.get("longitude", rec.get("lon")),
                    city=rec.get("city", ""),
                    country=rec.get("country", ""),
                    geo_source=rec.get("geo_source", "synthetic_test_fixture" if default_synth else ""),
                    test_fixture=rec.get("test_fixture", default_synth),
                ),
            )

    if isinstance(data, dict):
        # Extract embedded geo_enrichment.records if present
        ge = data.get("geo_enrichment")
        if isinstance(ge, dict):
            ge_synth = str(ge.get("mode", "")).lower() in ("test_fixture", "synthetic")
            _ingest_fixture_records(ge.get("records"), default_synth=ge_synth)
        # Detect pure geo fixture sidecar JSON: {"mode": "test_fixture", "synthetic": true, "records": [...]}
        top_records = data.get("records")
        has_flow_key = any(isinstance(data.get(k), list) for k in ("observations", "connections", "flows"))
        if isinstance(top_records, list) and not has_flow_key:
            is_geo_sidecar = True
            ds = _parse_bool_flag(data.get("synthetic")) or str(data.get("mode", "")).lower() in ("test_fixture", "synthetic")
            _ingest_fixture_records(top_records, default_synth=ds)
            return {
                "file_format": "json",
                "packet_count": 0,
                "flow_count": 0,
                "protocol_summary": {"geo_fixture": len(fixture_map)} if fixture_map else {},
                "flows": [],
                "archive_meta": {
                    "invalid_records": 0,
                    "warnings": warnings,
                    "is_geo_sidecar": is_geo_sidecar,
                    "geo_fixtures": list(fixture_map.values()),
                    "geo_fixture_conflicts": fixture_conflicts[:50],
                    "has_synthetic_geo_fixtures": bool(fixture_map),
                },
            }

        conns = data.get("observations") if isinstance(data.get("observations"), list) else (
            data.get("connections") if isinstance(data.get("connections"), list) else (
                data.get("flows") if isinstance(data.get("flows"), list) else []
            )
        )
    elif isinstance(data, list):
        conns = data
    else:
        raise ValueError("JSON capture must contain a list or 'observations'/'connections'/'flows'/'records' array")

    proto_counts = Counter()
    flows = []
    invalid = 0
    for item in conns[:2000]:
        if not isinstance(item, dict):
            invalid += 1
            continue
        sip = _normalize_ip(item.get("local_ip", item.get("src_ip", ""))) or str(item.get("local_ip", item.get("src_ip", "")))
        dip = _normalize_ip(item.get("remote_ip", item.get("dst_ip", ""))) or str(item.get("remote_ip", item.get("dst_ip", "")))
        proto, ipv = _normalize_proto(str(item.get("protocol", "unknown")), sip, dip)
        pkts_raw = item.get("packets")
        if pkts_raw is not None:
            pkts = int(pkts_raw or 1)
        else:
            pkts = int(item.get("packets_sent", 0) or 0) + int(item.get("packets_received", 0) or 0)
            if pkts <= 0:
                pkts = int(item.get("observation_count", 1) or 1)
        is_fx = _parse_bool_flag(item.get("geo_test_fixture")) or str(item.get("geo_source", "")).lower() == "synthetic_test_fixture"
        if is_fx:
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    sip,
                    item.get("src_lat"),
                    item.get("src_lon"),
                    city=item.get("src_geo_city", ""),
                    country=item.get("src_geo_country", ""),
                    geo_source=item.get("geo_source", "synthetic_test_fixture"),
                    test_fixture=True,
                ),
            )
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    dip,
                    item.get("dst_lat"),
                    item.get("dst_lon"),
                    city=item.get("dst_geo_city", ""),
                    country=item.get("dst_geo_country", ""),
                    geo_source=item.get("geo_source", "synthetic_test_fixture"),
                    test_fixture=True,
                ),
            )
        app_name = str(item.get("app_name") or item.get("process_name") or "").strip()
        proto_counts[proto] += 1
        flows.append({
            "protocol": proto,
            "ip_version": ipv,
            "src_ip": sip,
            "src_port": int(item.get("local_port", item.get("src_port", 0)) or 0),
            "dst_ip": dip,
            "dst_port": int(item.get("remote_port", item.get("dst_port", 0)) or 0),
            "packets": pkts,
            "bytes_sent": int(item.get("bytes_sent", 0) or 0),
            "bytes_received": int(item.get("bytes_received", 0) or 0),
            "state": str(item.get("connection_state", item.get("state", ""))),
            "direction": str(item.get("direction", "")),
            "timestamp": str(item.get("timestamp", item.get("ts", ""))),
            "app_name": app_name if (app_name and is_fx) else "",
            "geo_source": str(item.get("geo_source", "")),
            "geo_test_fixture": is_fx,
            "record_kind": "synthetic_observation" if is_fx else "flow",
            "process_attribution": "synthetic_fixture_metadata" if (app_name and is_fx) else "unavailable_in_capture",
        })
    return {
        "file_format": "json",
        "packet_count": sum(f["packets"] for f in flows),
        "flow_count": len(flows),
        "protocol_summary": dict(proto_counts),
        "flows": flows,
        "archive_meta": {
            "invalid_records": invalid,
            "warnings": warnings,
            "geo_fixtures": list(fixture_map.values()),
            "geo_fixture_conflicts": fixture_conflicts[:50],
            "has_synthetic_geo_fixtures": bool(fixture_map),
        },
    }


def _parse_csv(content: bytes) -> dict[str, Any]:
    text = content.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    headers = {h.strip().lower() for h in (reader.fieldnames or []) if h}
    fixture_map: dict[str, dict[str, Any]] = {}
    fixture_conflicts: list[dict[str, Any]] = []

    # Detect pure geo sidecar CSV (ip, latitude, longitude without src_ip/dst_ip)
    is_geo_sidecar = (
        "ip" in headers
        and ("latitude" in headers or "lat" in headers)
        and ("longitude" in headers or "lon" in headers)
        and not ({"src_ip", "dst_ip", "local_ip", "remote_ip"} & headers)
    )
    if is_geo_sidecar:
        for i, row in enumerate(reader):
            if i >= 2000:
                break
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    raw_ip=row.get("ip", ""),
                    lat=row.get("latitude") or row.get("lat"),
                    lon=row.get("longitude") or row.get("lon"),
                    city=row.get("city", ""),
                    country=row.get("country", ""),
                    geo_source=row.get("geo_source", ""),
                    test_fixture=row.get("test_fixture", False),
                ),
            )
        return {
            "file_format": "csv",
            "packet_count": 0,
            "flow_count": 0,
            "protocol_summary": {"geo_fixture": len(fixture_map)} if fixture_map else {},
            "flows": [],
            "archive_meta": {
                "invalid_records": 0,
                "warnings": [],
                "is_geo_sidecar": True,
                "geo_fixtures": list(fixture_map.values()),
                "geo_fixture_conflicts": fixture_conflicts[:50],
                "has_synthetic_geo_fixtures": bool(fixture_map),
            },
        }

    proto_counts = Counter()
    flows = []
    for i, row in enumerate(reader):
        if i >= 2000:
            break
        raw_s = row.get("local_ip") or row.get("src_ip") or row.get("Source") or ""
        raw_d = row.get("remote_ip") or row.get("dst_ip") or row.get("Destination") or ""
        sip = _normalize_ip(raw_s) or raw_s
        dip = _normalize_ip(raw_d) or raw_d
        raw_p = row.get("protocol") or row.get("Protocol") or "unknown"
        proto, ipv = _normalize_proto(raw_p, sip, dip)
        pkts_field = row.get("packets") or row.get("Packets")
        if pkts_field:
            pkts = int(pkts_field or 1)
        else:
            ps = int((row.get("packets_sent") or 0) or 0)
            pr = int((row.get("packets_received") or 0) or 0)
            pkts = (ps + pr) if (ps + pr) > 0 else int((row.get("observation_count") or 1) or 1)
        is_fx = _parse_bool_flag(row.get("geo_test_fixture")) or str(row.get("geo_source") or "").strip().lower() == "synthetic_test_fixture"
        if is_fx:
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    sip,
                    row.get("src_lat"),
                    row.get("src_lon"),
                    city=row.get("src_geo_city", ""),
                    country=row.get("src_geo_country", ""),
                    geo_source=row.get("geo_source", "synthetic_test_fixture"),
                    test_fixture=True,
                ),
            )
            _merge_geo_fixture(
                fixture_map,
                fixture_conflicts,
                _validate_geo_fixture(
                    dip,
                    row.get("dst_lat"),
                    row.get("dst_lon"),
                    city=row.get("dst_geo_city", ""),
                    country=row.get("dst_geo_country", ""),
                    geo_source=row.get("geo_source", "synthetic_test_fixture"),
                    test_fixture=True,
                ),
            )
        app_name = str(row.get("app_name") or row.get("process_name") or "").strip()
        proto_counts[proto] += 1
        flows.append({
            "protocol": proto,
            "ip_version": ipv,
            "src_ip": sip,
            "src_port": int((row.get("local_port") or row.get("src_port") or 0) or 0),
            "dst_ip": dip,
            "dst_port": int((row.get("remote_port") or row.get("dst_port") or 0) or 0),
            "packets": pkts,
            "bytes_sent": int((row.get("bytes_sent") or 0) or 0),
            "bytes_received": int((row.get("bytes_received") or 0) or 0),
            "state": row.get("connection_state") or row.get("state") or row.get("State") or "",
            "direction": row.get("direction") or "",
            "timestamp": row.get("timestamp") or row.get("Time") or "",
            "app_name": app_name if (app_name and is_fx) else "",
            "geo_source": row.get("geo_source") or "",
            "geo_test_fixture": is_fx,
            "record_kind": "synthetic_observation" if is_fx else "flow",
            "process_attribution": "synthetic_fixture_metadata" if (app_name and is_fx) else "unavailable_in_capture",
        })
    return {
        "file_format": "csv",
        "packet_count": sum(f["packets"] for f in flows),
        "flow_count": len(flows),
        "protocol_summary": dict(proto_counts),
        "flows": flows,
        "archive_meta": {
            "invalid_records": 0,
            "warnings": [],
            "geo_fixtures": list(fixture_map.values()),
            "geo_fixture_conflicts": fixture_conflicts[:50],
            "has_synthetic_geo_fixtures": bool(fixture_map),
        },
    }


def _parse_ip_frame(pkt: bytes) -> tuple[str, int, str, int, str, int, list[str]] | None:
    if len(pkt) < 34:
        return None
    eth_type = struct.unpack("!H", pkt[12:14])[0]
    if eth_type == 0x0800:  # IPv4
        ip = pkt[14:]
        ihl = (ip[0] & 0x0F) * 4
        if len(ip) < ihl or ihl < 20:
            return None
        proto_num = ip[9]
        src_ip = ".".join(str(b) for b in ip[12:16])
        dst_ip = ".".join(str(b) for b in ip[16:20])
        l4 = ip[ihl:]
        sport, dport = 0, 0
        flags: list[str] = []
        if proto_num == 6 and len(l4) >= 4:
            proto = "tcp4"
            sport, dport = struct.unpack("!HH", l4[:4])
            if len(l4) >= 14:
                flags = _decode_tcp_flags(l4[13])
        elif proto_num == 17 and len(l4) >= 4:
            proto = "udp4"
            sport, dport = struct.unpack("!HH", l4[:4])
        elif proto_num == 1:
            proto = "icmp4"
        else:
            proto = f"ip/{proto_num}"
        return proto, 4, src_ip, sport, dst_ip, dport, flags

    if eth_type == 0x86DD and len(pkt) >= 54:  # IPv6
        ip = pkt[14:]
        next_hdr = ip[6]
        src_ip = str(ipaddress.IPv6Address(ip[8:24]))
        dst_ip = str(ipaddress.IPv6Address(ip[24:40]))
        l4 = ip[40:]
        sport, dport = 0, 0
        flags = []
        if next_hdr == 6 and len(l4) >= 4:
            proto = "tcp6"
            sport, dport = struct.unpack("!HH", l4[:4])
            if len(l4) >= 14:
                flags = _decode_tcp_flags(l4[13])
        elif next_hdr == 17 and len(l4) >= 4:
            proto = "udp6"
            sport, dport = struct.unpack("!HH", l4[:4])
        elif next_hdr == 58:
            proto = "icmp6"
        else:
            proto = f"ip6/{next_hdr}"
        return proto, 6, src_ip, sport, dst_ip, dport, flags
    return None


def _parse_pcap(content: bytes) -> dict[str, Any]:
    if len(content) < 24:
        raise ValueError("Invalid PCAP file: truncated global header")
    magic = content[:4]
    if magic in (b"\xd4\xc3\xb2\xa1", b"\x4d\x3c\xb2\xa1"):
        endian = "<"
    elif magic in (b"\xa1\xb2\xc3\xd4", b"\xa1\xb2\x3c\x4d"):
        endian = ">"
    else:
        raise ValueError("Invalid PCAP magic bytes")

    is_ns = magic in (b"\x4d\x3c\xb2\xa1", b"\xa1\xb2\x3c\x4d")
    offset = 24
    pkt_count = 0
    proto_counts = Counter()
    flow_map: dict[tuple, dict[str, Any]] = {}

    while offset + 16 <= len(content) and pkt_count < 25000:
        ts_sec, ts_sub, incl_len, _ = struct.unpack(f"{endian}IIII", content[offset : offset + 16])
        offset += 16
        if incl_len > 65535 or offset + incl_len > len(content):
            break
        frame = content[offset : offset + incl_len]
        offset += incl_len
        pkt_count += 1
        ts_iso = ""
        try:
            frac = ts_sub / (1e9 if is_ns else 1e6)
            ts_iso = datetime.fromtimestamp(ts_sec + frac, tz=timezone.utc).isoformat()
        except Exception:
            pass
        parsed = _parse_ip_frame(frame)
        if parsed:
            proto, ipv, sip, sp, dip, dp, flags = parsed
            proto_counts[proto] += 1
            key = (proto, ipv, sip, sp, dip, dp)
            entry = flow_map.get(key)
            if not entry:
                flow_map[key] = {"packets": 1, "flags": set(flags), "first_ts": ts_iso, "last_ts": ts_iso}
            else:
                entry["packets"] += 1
                entry["flags"].update(flags)
                if ts_iso:
                    entry["last_ts"] = ts_iso
        else:
            proto_counts["other"] += 1

    flows = [
        {
            "protocol": k[0],
            "ip_version": k[1],
            "src_ip": k[2],
            "src_port": k[3],
            "dst_ip": k[4],
            "dst_port": k[5],
            "packets": v["packets"],
            "tcp_flags": sorted(v["flags"]),
            "timestamp": v["first_ts"],
            "last_seen_at": v["last_ts"],
            "record_kind": "flow",
            "process_attribution": "unavailable_in_capture",
        }
        for k, v in sorted(flow_map.items(), key=lambda x: x[1]["packets"], reverse=True)[:500]
    ]
    return {
        "file_format": "pcap",
        "packet_count": pkt_count,
        "flow_count": len(flow_map),
        "protocol_summary": dict(proto_counts),
        "flows": flows,
        "archive_meta": {"warnings": []},
    }


def _parse_pcapng(content: bytes) -> dict[str, Any]:
    if len(content) < 12 or content[:4] != b"\x0a\x0d\x0d\x0a":
        raise ValueError("Invalid PCAPNG Section Header Block")
    offset = 0
    pkt_count = 0
    proto_counts = Counter()
    flow_map: dict[tuple, dict[str, Any]] = {}
    while offset + 12 <= len(content) and pkt_count < 25000:
        block_type, block_len = struct.unpack("<II", content[offset : offset + 8])
        if block_len < 12 or offset + block_len > len(content):
            break
        if block_type == 6 and block_len >= 32:
            ts_high, ts_low, cap_len = struct.unpack("<III", content[offset + 12 : offset + 24])
            frame = content[offset + 28 : offset + 28 + cap_len]
            pkt_count += 1
            ts_iso = ""
            try:
                ts_us = (ts_high << 32) | ts_low
                if ts_us > 1_000_000_000_000:
                    ts_iso = datetime.fromtimestamp(ts_us / 1e6, tz=timezone.utc).isoformat()
            except Exception:
                pass
            parsed = _parse_ip_frame(frame)
            if parsed:
                proto, ipv, sip, sp, dip, dp, flags = parsed
                proto_counts[proto] += 1
                key = (proto, ipv, sip, sp, dip, dp)
                entry = flow_map.get(key)
                if not entry:
                    flow_map[key] = {"packets": 1, "flags": set(flags), "first_ts": ts_iso}
                else:
                    entry["packets"] += 1
                    entry["flags"].update(flags)
            else:
                proto_counts["other"] += 1
        offset += block_len

    flows = [
        {
            "protocol": k[0],
            "ip_version": k[1],
            "src_ip": k[2],
            "src_port": k[3],
            "dst_ip": k[4],
            "dst_port": k[5],
            "packets": v["packets"],
            "tcp_flags": sorted(v["flags"]),
            "timestamp": v["first_ts"],
            "record_kind": "flow",
            "process_attribution": "unavailable_in_capture",
        }
        for k, v in sorted(flow_map.items(), key=lambda x: x[1]["packets"], reverse=True)[:500]
    ]
    return {
        "file_format": "pcapng",
        "packet_count": pkt_count,
        "flow_count": len(flow_map),
        "protocol_summary": dict(proto_counts),
        "flows": flows,
        "archive_meta": {"warnings": []},
    }
