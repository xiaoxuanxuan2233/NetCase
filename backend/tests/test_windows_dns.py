"""Exercise the Win32 ABI and fallback without depending on a CI host's DNS settings."""

import asyncio
import ctypes
from types import SimpleNamespace

import pytest

from app.analyzers.rules import analyze
from app.diagnostics import dns


def install_api(monkeypatch, implementation):
    def load(name, *, winmode):
        assert name == "iphlpapi.dll"
        assert winmode == 0x800  # Load the trusted system DLL, not a local copy.
        return SimpleNamespace(GetNetworkParams=implementation)

    monkeypatch.setattr(dns.ctypes, "WinDLL", load, raising=False)


def test_network_params_reads_growing_linked_list_and_preserves_order(monkeypatch):
    addresses = ["0.0.0.0", "bad", "192.0.2.53", "192.0.2.53", "198.51.100.53"]  # noqa: S104
    calls = []

    def api(info, size_pointer):
        size = ctypes.cast(size_pointer, ctypes.POINTER(ctypes.c_uint32)).contents
        calls.append(size.value)
        needed = ctypes.sizeof(dns._FixedInfo) + (len(addresses) - 1) * ctypes.sizeof(
            dns._IPAddrString
        )
        if size.value < needed:
            size.value = needed
            return 111
        base = ctypes.addressof(info.contents)
        offsets = [dns._FixedInfo.dns_servers.offset] + [
            ctypes.sizeof(dns._FixedInfo) + i * ctypes.sizeof(dns._IPAddrString)
            for i in range(len(addresses) - 1)
        ]
        for index, (offset, address) in enumerate(zip(offsets, addresses, strict=True)):
            node = dns._IPAddrString.from_address(base + offset)
            node.address = address.encode("ascii")
            if index + 1 < len(offsets):
                node.next = ctypes.cast(
                    base + offsets[index + 1], ctypes.POINTER(dns._IPAddrString)
                )
        return 0

    install_api(monkeypatch, api)
    assert dns._windows_nameservers() == ["192.0.2.53", "198.51.100.53"]
    assert len(calls) == 2
    assert calls[1] > calls[0]


@pytest.mark.parametrize("code", [50, 87])
def test_network_params_reports_win32_failure(monkeypatch, code):
    def api(info, size):
        return code

    install_api(monkeypatch, api)
    with pytest.raises(OSError):
        dns._windows_nameservers()


def test_network_params_no_data_is_empty_not_a_server(monkeypatch):
    def api(info, size):
        return 232

    install_api(monkeypatch, api)
    assert dns._windows_nameservers() == []


@pytest.mark.parametrize("invalid", ["cycle", "outside_buffer", "oversized", "keeps_growing"])
def test_network_params_rejects_invalid_or_unbounded_native_data(monkeypatch, invalid):
    calls = []

    def api(info, size_pointer):
        calls.append(True)
        size = ctypes.cast(size_pointer, ctypes.POINTER(ctypes.c_uint32)).contents
        if invalid in {"oversized", "keeps_growing"}:
            size.value = 128 * 1024 if invalid == "oversized" else size.value + 100
            return 111
        base = ctypes.addressof(info.contents)
        pointer = base + (
            dns._FixedInfo.dns_servers.offset if invalid == "cycle" else size.value + 100
        )
        info.contents.dns_servers.next = ctypes.cast(pointer, ctypes.POINTER(dns._IPAddrString))
        return 0

    install_api(monkeypatch, api)
    with pytest.raises((OSError, ValueError)):
        dns._windows_nameservers()
    assert len(calls) <= 3


def test_windows_native_discovery_does_not_spawn_powershell(monkeypatch):
    monkeypatch.setattr(dns, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(dns, "_windows_nameservers", lambda: ["192.0.2.53"])

    def must_not_spawn(*args, **kwargs):
        raise AssertionError("A successful native read must not start PowerShell")

    monkeypatch.setattr(dns.subprocess, "run", must_not_spawn)
    assert dns.system_nameservers() == ["192.0.2.53"]


@pytest.mark.parametrize("unavailable", [False, True])
def test_windows_keeps_ipv6_dns_server_fallback(monkeypatch, unavailable):
    monkeypatch.setattr(dns, "os", SimpleNamespace(name="nt"))

    def native():
        if unavailable:
            raise OSError("not supported")
        return []

    monkeypatch.setattr(dns, "_windows_nameservers", native)
    monkeypatch.setattr(
        dns.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(stdout='"2001:db8::53"')
    )
    assert dns.system_nameservers() == ["2001:db8::53"]


def test_native_address_fallback_warns_and_cannot_claim_full_dns_comparison(monkeypatch):
    async def resolve(host, servers, timeout):
        native = not servers
        return {
            "server": "system-native" if native else servers[0],
            "records": {"A": ["93.184.215.14"], "AAAA": [], "CNAME": []},
            "rcode": None if native else 0,
            "response_ms": 10,
            "errors": [],
        }

    monkeypatch.setattr(dns, "system_nameservers", lambda: [])
    monkeypatch.setattr(dns, "_resolve", resolve)
    result = asyncio.run(dns.diagnose("example.com", False, "system", "cloudflare", 1))
    assert result.status == "warning"
    assert result.error_type == "DNS_PARTIAL"
    assert "降级" in result.detail
    assert "完整地址族" in result.detail
    assert result.evidence["records"]["A"] == ["93.184.215.14"]
    assert result.evidence["comparison"]["records"]["A"] == ["93.184.215.14"]
    assert result.evidence["comparison"]["comparable"] is False
    assert result.evidence["comparison"]["different_addresses"] is False
    summary, conclusions = analyze([result])
    assert summary == "本次 DNS 查询只得到部分结果。"
    assert "不能据此确认目标没有 AAAA" in conclusions[0].knowledge
