import asyncio
import socket
import struct
import subprocess
import threading
from types import SimpleNamespace

import pytest

from app.analyzers.rules import analyze
from app.diagnostics import dns


def test_wire_reads_only_the_requested_alias_chain_even_when_answers_are_reordered():
    question = b"\x07example\x03com\x00" + struct.pack("!HH", 1, 1)
    alias = b"\x05alias\xc0\x0c"

    def rr(owner, kind, value):
        return owner + struct.pack("!HHIH", kind, 1, 60, len(value)) + value

    packet = (
        struct.pack("!HHHHHH", 111, 0x8180, 1, 3, 0, 0)
        + question
        + rr(alias, 1, bytes([93, 184, 215, 14]))
        + rr(b"\x05other\xc0\x0c", 1, bytes([192, 0, 2, 42]))
        + rr(b"\xc0\x0c", 5, alias)
    )
    _, records, _ = dns._decode(packet, 111, "EXAMPLE.com", "A")
    assert records == {"A": ["93.184.215.14"], "AAAA": [], "CNAME": ["alias.example.com"]}
    for host, kind in [("another.example", "A"), ("example.com", "AAAA")]:
        with pytest.raises(ValueError, match="question"):
            dns._decode(packet, 111, host, kind)
    with pytest.raises(ValueError, match="Cyclic"):
        dns._decode(
            struct.pack("!HHHHHH", 111, 0x8180, 1, 1, 0, 0)
            + question
            + rr(b"\xc0\x0c", 5, b"\xc0\x0c"),
            111,
        )


def test_inconsistent_rcodes_do_not_claim_authoritative_nonexistence(monkeypatch):
    def wire(host, kind, server, timeout):
        return (3 if kind == "A" else 0), {"A": [], "AAAA": [], "CNAME": []}, 1

    monkeypatch.setattr(dns, "_wire_query", wire)
    result = asyncio.run(dns.diagnose("example.com", False, "cloudflare", None, 1))
    assert result.error_type == "DNS_RESOLUTION_FAILED"
    assert result.evidence["rcode"] is None


@pytest.mark.parametrize(
    "output,expected",
    [
        ('"192.0.2.53"', ["192.0.2.53"]),
        ('["bad",null,"192.0.2.53","192.0.2.53","2001:db8::53"]', ["192.0.2.53", "2001:db8::53"]),
        ("null", []),
        ("[]", []),
    ],
)
def test_windows_resolver_discovery_handles_real_json_shapes(monkeypatch, output, expected):
    monkeypatch.setattr(dns, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(dns, "_windows_nameservers", lambda: [])
    monkeypatch.setattr(
        dns.subprocess, "run", lambda *args, **kwargs: SimpleNamespace(stdout=output)
    )
    assert dns.system_nameservers() == expected


def test_discovery_failure_is_visible_and_uses_native_resolution_in_worker(monkeypatch):
    main_thread = threading.get_ident()

    def discover():
        assert threading.get_ident() != main_thread
        raise subprocess.TimeoutExpired("powershell", 4)

    async def resolve(host, servers, timeout):
        assert servers == []
        return {
            "server": "system-native",
            "records": {"A": ["93.184.215.14"]},
            "rcode": None,
            "response_ms": 12,
            "errors": [],
        }

    monkeypatch.setattr(dns, "system_nameservers", discover)
    monkeypatch.setattr(dns, "_resolve", resolve)
    result = asyncio.run(dns.diagnose("example.com", False, "system", None, 1))
    assert result.status == "warning"
    assert result.error_type == "DNS_PARTIAL"
    assert "降级" in result.detail
    assert result.evidence["resolution_method"] == "system-native"
    assert result.evidence["discovery"]["error_type"] == "TimeoutExpired"


@pytest.mark.parametrize(
    "error,reason",
    [(TimeoutError(), "DNS_TIMEOUT"), (socket.gaierror(-2, "not found"), "DNS_RESOLUTION_FAILED")],
)
def test_native_resolution_failure_does_not_invent_timeout(monkeypatch, error, reason):
    async def lookup(*args, **kwargs):
        raise error

    async def exercise():
        monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", lookup)
        return await dns.diagnose("example.invalid", False, "system", None, 1)

    monkeypatch.setattr(dns, "system_nameservers", lambda: [])
    result = asyncio.run(exercise())
    assert result.error_type == reason
    assert result.evidence["rcode"] is None
    assert result.evidence["errors"] == [type(error).__name__]


def test_native_success_does_not_invent_authoritative_rcode(monkeypatch):
    async def lookup(*args, **kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.215.14", 0))]

    async def exercise():
        monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", lookup)
        return await dns.diagnose("example.com", False, "system", None, 1)

    monkeypatch.setattr(dns, "system_nameservers", lambda: [])
    result = asyncio.run(exercise())
    assert result.status == "warning"
    assert result.error_type == "DNS_PARTIAL"
    assert result.evidence["rcode"] is None
    assert "unavailable" in result.evidence["limit"]
    assert "address families" in result.evidence["limit"]


def test_partial_dns_preserves_failed_query_and_allows_observed_address(monkeypatch):
    def wire(host, kind, server, timeout):
        if kind == "AAAA":
            raise TimeoutError()
        return 0, {"A": ["93.184.215.14"] if kind == "A" else [], "AAAA": [], "CNAME": []}, 12

    monkeypatch.setattr(dns, "_wire_query", wire)
    result = asyncio.run(dns.diagnose("example.com", False, "cloudflare", None, 1))
    assert result.status == "warning"
    assert result.error_type == "DNS_PARTIAL"
    assert result.evidence["records"]["A"] == ["93.184.215.14"]
    assert result.evidence["query_errors"] == ["AAAA"]
    assert result.evidence["attempts"][0]["queries"]["AAAA"]["error_type"] == "TimeoutError"
    summary, _ = analyze([result])
    assert "部分结果" in summary
    assert "没有得到" not in summary


def test_failed_comparison_is_not_reported_as_different_answers(monkeypatch):
    async def resolve(host, servers, timeout):
        failed = servers == ["8.8.8.8"]
        return {
            "server": servers[0],
            "records": {"A": [] if failed else ["93.184.215.14"]},
            "rcode": None if failed else 0,
            "response_ms": None if failed else 12,
            "errors": ["TimeoutError"] if failed else [],
        }

    monkeypatch.setattr(dns, "_resolve", resolve)
    result = asyncio.run(dns.diagnose("example.com", False, "cloudflare", "google", 1))
    assert result.status == "warning"
    assert result.error_type == "DNS_COMPARISON_FAILED"
    assert result.evidence["comparison"]["comparable"] is False
    assert result.evidence["comparison"]["different_addresses"] is False
    _, conclusions = analyze([result])
    assert all("不同的 IP" not in c.title for c in conclusions)
    assert all("没有得到可连接" not in c.title for c in conclusions)


@pytest.mark.parametrize("failure", [TimeoutError(), ValueError(), 2, 3])
def test_incomplete_empty_dns_result_does_not_confirm_missing_addresses(monkeypatch, failure):
    def wire(host, kind, server, timeout):
        if kind == "AAAA":
            if isinstance(failure, Exception):
                raise failure
            return failure, {"A": [], "AAAA": [], "CNAME": []}, 12
        return 0, {"A": [], "AAAA": [], "CNAME": []}, 12

    monkeypatch.setattr(dns, "_wire_query", wire)
    result = asyncio.run(dns.diagnose("example.com", False, "cloudflare", None, 1))
    assert result.status == "failed"
    assert result.error_type == "DNS_RESOLUTION_FAILED"
    assert "无法确认" in result.detail
    assert result.evidence["query_errors"] == ["AAAA"]
    assert not any(result.evidence["records"].values())
    summary, conclusions = analyze([result])
    assert summary == "本次 DNS 解析未完成。"
    assert "无法确认" in conclusions[0].evidence[0]


@pytest.mark.parametrize("failed_side", ["primary", "secondary", "both"])
@pytest.mark.parametrize("failure", [TimeoutError(), 2])
def test_partial_address_queries_are_not_compared_as_complete_answers(
    monkeypatch, failed_side, failure
):
    def wire(host, kind, server, timeout):
        incomplete = failed_side == "both" or server == (
            "1.1.1.1" if failed_side == "primary" else "8.8.8.8"
        )
        if kind == "AAAA" and incomplete:
            if isinstance(failure, Exception):
                raise failure
            return failure, {"A": [], "AAAA": [], "CNAME": []}, 12
        return (
            0,
            {
                "A": ["93.184.215.14"] if kind == "A" else [],
                "AAAA": ["2001:4860:4860::8888"] if kind == "AAAA" else [],
                "CNAME": [],
            },
            12,
        )

    monkeypatch.setattr(dns, "_wire_query", wire)
    result = asyncio.run(dns.diagnose("example.com", False, "cloudflare", "google", 1))
    assert result.status == "warning"
    assert result.error_type == (
        "DNS_COMPARISON_FAILED" if failed_side == "secondary" else "DNS_PARTIAL"
    )
    assert result.evidence["records"]["A"] == ["93.184.215.14"]
    comparison = result.evidence["comparison"]
    assert comparison["records"]["A"] == ["93.184.215.14"]
    assert comparison["comparable"] is False
    assert comparison["different_addresses"] is False
    incomplete = comparison if failed_side == "secondary" else result.evidence
    assert incomplete["query_errors"] == ["AAAA"]
    assert "对比解析未获得可比较地址" in result.detail
    summary, conclusions = analyze([result])
    assert "不同的 IP" not in summary
    assert all("不同的 IP" not in conclusion.title for conclusion in conclusions)
