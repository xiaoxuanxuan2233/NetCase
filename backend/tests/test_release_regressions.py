"""Release boundaries, including actual loopback sockets and OS command fixtures."""

import asyncio
import struct
import sys

import pytest

from app.diagnostics import commands, dns, http
from app.diagnostics.target import parse_target
from app.models.schemas import DiagnosisInput


@pytest.mark.parametrize(
    "value,host,port",
    [
        ("example.com:8443", "example.com", 8443),
        ("127.0.0.1:8080", "127.0.0.1", 8080),
        ("[::1]:8443", "::1", 8443),
        ("2001:db8::1", "2001:db8::1", 443),
    ],
)
def test_target_port_and_ipv6_are_not_confused(value, host, port):
    target = parse_target(DiagnosisInput(target=value))
    assert (target.host, target.port) == (host, port)
    override = parse_target(DiagnosisInput(target=value, port=9443))
    assert (override.host, override.port) == (host, 9443)
    assert ":9443" in override.url


def test_http_unicode_path_uses_percent_encoding_on_real_socket():
    async def exercise():
        requests = []

        async def serve(reader, writer):
            try:
                requests.append(await reader.readuntil(b"\r\n\r\n"))
                writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n")
                await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()

        async with await asyncio.start_server(serve, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            result = await http.diagnose(
                f"http://127.0.0.1:{port}/网络/%E4%B8%AD?q=测试&x=%2F",
                1,
                True,
                "127.0.0.1",
                ["127.0.0.1"],
            )
            assert result.status == "success", result
            assert requests[0].startswith(
                b"GET /%E7%BD%91%E7%BB%9C/%E4%B8%AD?q=%E6%B5%8B%E8%AF%95&x=%2F HTTP/1.1\r\n"
            )

    asyncio.run(exercise())


def test_truncated_udp_dns_does_not_parse_incomplete_answers():
    # A real truncated UDP answer may end halfway through a resource record.
    question = b"\x07example\x03com\0" + struct.pack("!HH", 1, 1)
    packet = struct.pack("!HHHHHH", 123, 0x8380, 1, 1, 0, 0) + question + b"\xc0"
    _, records, truncated = dns._decode(packet, 123)
    assert truncated is True
    assert not any(records.values())


def test_dns_truncation_retries_tcp_and_reads_fragmented_reply(monkeypatch):
    question = b"\x07example\x03com\0" + struct.pack("!HH", 1, 1)
    truncated = struct.pack("!HHHHHH", 123, 0x8380, 1, 1, 0, 0) + question + b"\xc0"
    answer = b"\xc0\x0c" + struct.pack("!HHIH", 1, 1, 60, 4) + bytes([93, 184, 215, 14])
    reply = struct.pack("!HHHHHH", 123, 0x8180, 1, 1, 0, 0) + question + answer
    connections = []

    class Socket:
        def __init__(self, _family, kind):
            connections.append(kind)
            self.remaining = struct.pack("!H", len(reply)) + reply

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def settimeout(self, _):
            pass

        def sendto(self, *_):
            pass

        def recvfrom(self, _):
            return truncated, ("192.0.2.53", 53)

        def connect(self, _):
            pass

        def sendall(self, _):
            pass

        def recv(self, size):
            part, self.remaining = self.remaining[: min(size, 3)], self.remaining[min(size, 3) :]
            return part

    monkeypatch.setattr(dns.secrets, "randbits", lambda _: 123)
    monkeypatch.setattr(dns.socket, "socket", Socket)
    code, records, _ = dns._wire_query("example.com", "A", "192.0.2.53", 1)
    assert code == 0
    assert records["A"] == ["93.184.215.14"]
    assert connections == [dns.socket.SOCK_DGRAM, dns.socket.SOCK_STREAM]


@pytest.mark.parametrize(
    "hop,reached",
    [
        ("  2  * 192.0.2.1 reports: Destination net unreachable.\n", False),
        ("  2  12 ms  13 ms  12 ms  203.0.113.8\n", True),
        ("  2  203.0.113.8  12 ms !H\n", False),
        ("  2  * 203.0.113.8 reports: Destination net unreachable.\n", False),
    ],
)
def test_route_requires_destination_evidence(monkeypatch, hop, reached):
    class Process:
        returncode = 0

        async def communicate(self):
            text = "  1  1 ms  1 ms  1 ms  192.0.2.1\n" + hop
            return text.encode(), b""

    async def spawn(*_, **__):
        return Process()

    monkeypatch.setattr(commands.shutil, "which", lambda _: "tool")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    result = asyncio.run(commands.diagnose("traceroute", "203.0.113.8"))
    assert result.status == ("success" if reached else "warning")
    assert result.evidence["destination_reached"] is reached
    assert result.error_type == (None if reached else "ROUTE_INCOMPLETE")


@pytest.mark.skipif(sys.platform != "win32", reason="Windows OEM command encoding")
def test_windows_ping_decodes_oem_output(monkeypatch):
    class Process:
        returncode = 0

        async def communicate(self):
            return ("来自 127.0.0.1 的回复: 字节=32 时间<1ms TTL=128\n" * 3).encode("cp936"), b""

    async def spawn(*_, **__):
        return Process()

    monkeypatch.setattr(commands.shutil, "which", lambda _: "ping")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    monkeypatch.setattr(commands, "_output_encoding", lambda: "cp936", raising=False)
    result = asyncio.run(commands.diagnose("ping", "127.0.0.1"))
    assert result.status == "success", result
    assert result.evidence["received"] == 3
    assert "时间" in result.evidence["raw_excerpt"]
