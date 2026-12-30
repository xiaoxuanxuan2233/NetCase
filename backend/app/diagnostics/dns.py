"""Bounded DNS wire queries with system-first resolver discovery.

No third-party query is sent unless requested in DiagnosisInput. The tiny wire
reader handles A, AAAA and CNAME including compressed labels and TCP fallback.
"""

import asyncio
import ctypes
import ipaddress
import json
import os
import re
import secrets
import socket
import struct
import subprocess
import time
from pathlib import Path

from app.models.schemas import ModuleResult

PUBLIC_RESOLVERS = {"cloudflare": "1.1.1.1", "google": "8.8.8.8"}
QTYPE = {"A": 1, "AAAA": 28, "CNAME": 5}
TYPE = {value: key for key, value in QTYPE.items()}


class _IPAddrString(ctypes.Structure):
    pass


_IPAddrString._fields_ = [
    ("next", ctypes.POINTER(_IPAddrString)),
    ("address", ctypes.c_char * 16),
    ("mask", ctypes.c_char * 16),
    ("context", ctypes.c_uint32),
]


class _FixedInfo(ctypes.Structure):
    # FIXED_INFO / IP_ADDR_STRING from iptypes.h. DWORD/UINT remain 32 bits on x64.
    _fields_ = [
        ("host_name", ctypes.c_char * 132),
        ("domain_name", ctypes.c_char * 132),
        ("current_dns_server", ctypes.POINTER(_IPAddrString)),
        ("dns_servers", _IPAddrString),
        ("node_type", ctypes.c_uint32),
        ("scope_id", ctypes.c_char * 260),
        ("enable_routing", ctypes.c_uint32),
        ("enable_proxy", ctypes.c_uint32),
        ("enable_dns", ctypes.c_uint32),
    ]


def _windows_nameservers() -> list[str]:
    """Read configured IPv4 DNS servers without spawning PowerShell or querying DNS.

    These servers can answer A and AAAA queries. IPv6-only DNS configurations use
    the existing PowerShell discovery path when this API returns no IPv4 server.
    """
    api = ctypes.WinDLL("iphlpapi.dll", winmode=0x800).GetNetworkParams
    api.argtypes = [ctypes.POINTER(_FixedInfo), ctypes.POINTER(ctypes.c_uint32)]
    api.restype = ctypes.c_uint32
    size = ctypes.c_uint32(ctypes.sizeof(_FixedInfo))
    for _ in range(3):
        if not ctypes.sizeof(_FixedInfo) <= size.value <= 64 * 1024:
            raise ValueError("Unexpected Windows DNS configuration size")
        buffer = ctypes.create_string_buffer(size.value)
        code = api(ctypes.cast(buffer, ctypes.POINTER(_FixedInfo)), ctypes.byref(size))
        if code == 111:  # ERROR_BUFFER_OVERFLOW: configuration can grow between calls.
            continue
        if code == 232:  # ERROR_NO_DATA
            return []
        if code:
            raise OSError(code, "Windows DNS configuration discovery failed")
        break
    else:
        raise OSError("Windows DNS configuration changed during discovery")
    base = ctypes.addressof(buffer)
    position = base + _FixedInfo.dns_servers.offset
    visited: set[int] = set()
    servers: list[str] = []
    while position and len(servers) < 4:
        offset = position - base
        if position in visited or not 0 <= offset <= len(buffer) - ctypes.sizeof(_IPAddrString):
            raise ValueError("Invalid Windows DNS configuration list")
        visited.add(position)
        node = _IPAddrString.from_buffer(buffer, offset)
        try:
            address = ipaddress.IPv4Address(node.address.decode("ascii"))
        except ValueError:
            pass
        else:
            if not address.is_unspecified and str(address) not in servers:
                servers.append(str(address))
        position = ctypes.cast(node.next, ctypes.c_void_p).value
    return servers


def system_nameservers() -> list[str]:
    if os.name == "nt":
        try:
            servers = _windows_nameservers()
        except (OSError, ValueError):
            servers = []
        if servers:
            return servers
        command = (
            "Get-DnsClientServerAddress | Where-Object {$_.ServerAddresses.Count -gt 0} "
            "| Select-Object -ExpandProperty ServerAddresses | Sort-Object -Unique "
            "| ConvertTo-Json -Compress"
        )
        # Fixed PowerShell program; target names never enter the command.
        result = subprocess.run(  # noqa: S603
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", command],  # noqa: S607
            capture_output=True,
            text=True,
            timeout=4,
            check=True,
        )
        parsed = json.loads(result.stdout)
        candidates = (
            [parsed] if isinstance(parsed, str) else parsed if isinstance(parsed, list) else []
        )
    else:
        if os.uname().sysname == "Darwin":
            value = subprocess.run(
                ["scutil", "--dns"],  # noqa: S607
                capture_output=True,
                text=True,
                timeout=4,
                check=True,
            ).stdout
            candidates = re.findall(r"nameserver\[\d+\]\s*:\s*(\S+)", value)
        else:
            value = Path("/etc/resolv.conf").read_text(encoding="utf-8")
            candidates = re.findall(r"^\s*nameserver\s+(\S+)", value, flags=re.M)
    servers = []
    for candidate in candidates:
        try:
            address = str(ipaddress.ip_address(str(candidate)))
        except ValueError:
            continue
        if address not in servers:
            servers.append(address)
    return servers[:4]


def _name(message: bytes, start: int) -> tuple[str, int]:
    labels: list[str] = []
    position = start
    next_position: int | None = None
    visited: set[int] = set()
    for _ in range(128):
        if position in visited or position >= len(message):
            raise ValueError("Invalid DNS name compression")
        visited.add(position)
        length = message[position]
        if length & 0xC0 == 0xC0:
            if position + 1 >= len(message):
                raise ValueError("Short DNS pointer")
            pointer = ((length & 0x3F) << 8) | message[position + 1]
            if next_position is None:
                next_position = position + 2
            position = pointer
            continue
        if length & 0xC0 or length > 63:
            raise ValueError("Invalid DNS label")
        position += 1
        if length == 0:
            return ".".join(labels), next_position or position
        if position + length > len(message):
            raise ValueError("Short DNS label")
        labels.append(message[position : position + length].decode("ascii"))
        position += length
    raise ValueError("DNS compression depth exceeded")


def _decode(
    message: bytes, transaction: int, host: str | None = None, qtype: str | None = None
) -> tuple[int, dict[str, list[str]], bool]:
    if len(message) < 12:
        raise ValueError("Short DNS response")
    ident, flags, questions, answers, _, _ = struct.unpack_from("!HHHHHH", message)
    if ident != transaction or not flags & 0x8000 or flags & 0x7800 or questions != 1:
        raise ValueError("Unexpected DNS response")
    found: dict[str, list[str]] = {name: [] for name in QTYPE}
    if flags & 0x200:
        # TC permits an incomplete question/answer. Retry over TCP before parsing it.
        return flags & 0xF, found, True
    position = 12
    question, position = _name(message, position)
    if position + 4 > len(message):
        raise ValueError("Short DNS question")
    query_kind, query_class = struct.unpack_from("!HH", message, position)
    if (
        query_class != 1
        or (host is not None and question.lower() != host.lower())
        or (qtype is not None and query_kind != QTYPE[qtype])
    ):
        raise ValueError("DNS question did not match the query")
    position += 4
    if answers > 64:
        raise ValueError("Too many DNS answers")
    aliases: dict[str, str] = {}
    addresses = []
    for _ in range(answers):
        owner, position = _name(message, position)
        owner = owner.lower()
        if position + 10 > len(message):
            raise ValueError("Short DNS record")
        kind, record_class, _, length = struct.unpack_from("!HHIH", message, position)
        position += 10
        if position + length > len(message):
            raise ValueError("Short DNS record data")
        if record_class == 1 and kind in TYPE:
            data = message[position : position + length]
            if kind in (1, 28):
                if length != (4 if kind == 1 else 16):
                    raise ValueError("Invalid DNS address length")
                if kind == query_kind:
                    addresses.append((owner, TYPE[kind], str(ipaddress.ip_address(data))))
            elif kind == 5:
                name, end = _name(message, position)
                if end != position + length:
                    raise ValueError("Invalid CNAME length")
                aliases[owner] = name.lower()
        position += length
    # Answers can arrive out of order. Only follow aliases rooted at the requested host.
    owner = question.lower()
    related = {owner}
    while owner in aliases:
        owner = aliases[owner]
        if owner in related:
            raise ValueError("Cyclic DNS aliases")
        related.add(owner)
        found["CNAME"].append(owner)
    if not flags & 0xF:
        for owner, record_type, address in addresses:
            if owner in related:
                found[record_type].append(address)
    return flags & 0xF, found, False


def _wire_query(host: str, qtype: str, server: str, timeout: float) -> tuple[int, dict, float]:
    transaction = secrets.randbits(16)
    wire = b"".join(bytes([len(label)]) + label.encode("ascii") for label in host.split("."))
    packet = struct.pack("!HHHHHH", transaction, 0x100, 1, 0, 0, 0) + wire
    packet += b"\0" + struct.pack("!HH", QTYPE[qtype], 1)
    family = socket.AF_INET6 if ":" in server else socket.AF_INET
    started = time.perf_counter()
    with socket.socket(family, socket.SOCK_DGRAM) as sock:
        sock.settimeout(timeout)
        sock.sendto(packet, (server, 53))
        message, source = sock.recvfrom(4096)
        if source[0] != server.split("%", 1)[0] or source[1] != 53:
            raise ValueError("Unexpected DNS sender")
    code, records, truncated = _decode(message, transaction, host, qtype)
    if truncated:
        with socket.socket(family, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout)
            sock.connect((server, 53))
            sock.sendall(struct.pack("!H", len(packet)) + packet)

            def read_exact(n: int) -> bytes:
                result = b""
                while len(result) < n:
                    chunk = sock.recv(n - len(result))
                    if not chunk:
                        raise ValueError("Truncated DNS/TCP reply")
                    result += chunk
                return result

            size = struct.unpack("!H", read_exact(2))[0]
            if size > 4096:
                raise ValueError("DNS reply too large")
            code, records, truncated = _decode(read_exact(size), transaction, host, qtype)
            if truncated:
                raise ValueError("Truncated DNS/TCP reply")
    return code, records, (time.perf_counter() - started) * 1000


async def _resolve(host: str, servers: list[str], timeout: float) -> dict:
    if not servers:
        return await _system_fallback(host, timeout)
    errors: list[str] = []
    attempts: list[dict] = []
    for server in servers:
        try:
            results = await asyncio.gather(
                *(
                    asyncio.to_thread(_wire_query, host, record_type, server, timeout)
                    for record_type in QTYPE
                ),
                return_exceptions=True,
            )
            records: dict[str, list[str]] = {kind: [] for kind in QTYPE}
            codes: list[int] = []
            times: list[float] = []
            queries: dict[str, dict] = {}
            query_errors: list[str] = []
            for kind, result in zip(QTYPE, results, strict=True):
                if isinstance(result, BaseException):
                    errors.append(type(result).__name__)
                    query_errors.append(kind)
                    queries[kind] = {"error_type": type(result).__name__}
                else:
                    code, values, ms = result
                    queries[kind] = {"rcode": code, "response_ms": round(ms, 1)}
                    if code != 0:
                        query_errors.append(kind)
                    codes.append(code)
                    times.append(ms)
                    for kind in QTYPE:
                        records[kind].extend(values[kind])
            attempts.append({"server": server, "queries": queries})
            if codes:
                return {
                    "server": server,
                    "records": {k: sorted(set(v)) for k, v in records.items()},
                    "rcode": codes[0] if len(set(codes)) == 1 else None,
                    "response_ms": round(max(times), 1),
                    "errors": errors,
                    "query_errors": query_errors,
                    "attempts": attempts,
                }
        except (OSError, ValueError) as exc:
            errors.append(type(exc).__name__)
    return {
        "server": servers[0],
        "records": {},
        "rcode": None,
        "response_ms": None,
        "errors": errors,
        "attempts": attempts,
    }


async def _system_fallback(host: str, timeout: float) -> dict:
    """Native OS resolution can lack CNAME/RCODE information. Disclose the limit."""
    started = time.perf_counter()
    try:
        infos = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM),
            timeout=timeout,
        )
        a = sorted({info[4][0] for info in infos if info[0] == socket.AF_INET})
        aaaa = sorted({info[4][0] for info in infos if info[0] == socket.AF_INET6})
        return {
            "server": "system-native",
            "records": {"A": a, "AAAA": aaaa, "CNAME": []},
            "rcode": None,
            "response_ms": round((time.perf_counter() - started) * 1000, 1),
            "errors": [],
            "limit": "CNAME/RCODE unavailable via native resolver; "
            "address families may be filtered by OS policy",
        }
    except (OSError, TimeoutError) as exc:
        return {
            "server": "system-native",
            "records": {},
            "rcode": None,
            "response_ms": None,
            "errors": [type(exc).__name__],
            "limit": "System resolver error does not identify authoritative RCODE",
        }


async def diagnose(
    host: str, is_ip: bool, resolver: str, compare: str | None, timeout: float
) -> ModuleResult:
    if is_ip:
        return ModuleResult(
            name="dns",
            status="unsupported",
            detail="输入是 IP 地址，无需 DNS 解析。",
            evidence={"address": host},
        )
    discovery: dict = {}
    if resolver == "system":
        started = time.perf_counter()
        try:
            servers = await asyncio.to_thread(system_nameservers)
            discovery = {
                "status": "configured" if servers else "empty",
                "server_count": len(servers),
            }
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            servers = []
            discovery = {"status": "failed", "error_type": type(exc).__name__}
        discovery["duration_ms"] = round((time.perf_counter() - started) * 1000, 1)
    else:
        servers = [PUBLIC_RESOLVERS[resolver]]
    primary = await _resolve(host, servers, timeout)
    evidence = {"resolver": resolver, **primary}
    if discovery:
        evidence["discovery"] = discovery
        evidence["resolution_method"] = "dns-wire" if servers else "system-native"
    if compare and compare != resolver:
        secondary = await _resolve(host, [PUBLIC_RESOLVERS[compare]], timeout)
        primary_ips = set(
            primary.get("records", {}).get("A", []) + primary.get("records", {}).get("AAAA", [])
        )
        secondary_ips = set(
            secondary.get("records", {}).get("A", []) + secondary.get("records", {}).get("AAAA", [])
        )
        comparable = bool(
            primary_ips
            and secondary_ips
            and not primary.get("query_errors")
            and not secondary.get("query_errors")
            and primary.get("server") != "system-native"
            and secondary.get("server") != "system-native"
        )
        evidence["comparison"] = {
            "resolver": compare,
            **secondary,
            "comparable": comparable,
            "different_addresses": comparable and primary_ips != secondary_ips,
        }
    records = primary.get("records", {})
    addresses = records.get("A", []) + records.get("AAAA", [])
    code = primary.get("rcode")
    if addresses:
        detail = (
            f"获得 {len(records.get('A', []))} 条 A、{len(records.get('AAAA', []))} 条 AAAA 记录。"
        )
        if evidence.get("comparison", {}).get("different_addresses"):
            detail += "不同解析器返回了不同地址，可能与 CDN 或调度策略有关。"
        native_resolution = primary.get("server") == "system-native"
        partial = bool(primary.get("query_errors")) or native_resolution
        comparison_incomplete = bool(
            compare and compare != resolver and not evidence["comparison"]["comparable"]
        )
        if primary.get("query_errors"):
            detail += "部分记录查询未完成或返回错误，请查看逐项证据。"
        if native_resolution:
            detail += (
                "未能读取系统 DNS 服务器，已降级使用系统原生解析；"
                "无法验证 CNAME、RCODE 和完整地址族。"
            )
        if comparison_incomplete:
            detail += "对比解析未获得可比较地址，无法判断地址差异。"
        return ModuleResult(
            name="dns",
            status="warning" if partial or comparison_incomplete else "success",
            error_type="DNS_PARTIAL"
            if partial
            else "DNS_COMPARISON_FAILED"
            if comparison_incomplete
            else None,
            duration_ms=primary["response_ms"],
            detail=detail,
            evidence=evidence,
        )
    if code == 3:
        reason, detail = "DNS_NXDOMAIN", "解析器返回 NXDOMAIN：此域名不存在。"
    elif code == 2:
        reason, detail = "DNS_SERVFAIL", "解析器返回 SERVFAIL：此次查询未能得到有效答复。"
    elif code is None and primary.get("query_errors"):
        reason = "DNS_RESOLUTION_FAILED"
        detail = "各项 DNS 查询的结果不一致，无法确认目标没有 A 或 AAAA 记录。"
    elif code is None:
        errors = set(primary.get("errors", []))
        if errors == {"TimeoutError"}:
            reason, detail = "DNS_TIMEOUT", "本次 DNS 解析超过等待时间，无法仅凭超时判断原因。"
        elif errors == {"ValueError"}:
            reason, detail = "DNS_INVALID_RESPONSE", "收到的 DNS 数据无法通过报文校验。"
        else:
            reason, detail = "DNS_RESOLUTION_FAILED", "DNS 解析未完成，请查看解析方式和错误类别。"
    elif code == 0 and primary.get("query_errors"):
        reason = "DNS_RESOLUTION_FAILED"
        detail = (
            "部分 DNS 查询未完成或返回错误，尚未获得可连接地址，无法确认目标没有 A 或 AAAA 记录。"
        )
    elif code == 0:
        reason, detail = "DNS_NO_ADDRESS", "查询成功，但没有获得 A 或 AAAA 地址。"
    else:
        reason, detail = "DNS_ERROR", f"解析器返回错误代码 {code}。"
    return ModuleResult(
        name="dns",
        status="warning" if reason == "DNS_NO_ADDRESS" else "failed",
        duration_ms=primary["response_ms"],
        error_type=reason,
        detail=detail,
        evidence=evidence,
    )
