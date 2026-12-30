"""Real loopback API and probe integration; no public network and no mocked engine."""

import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx

from desktop import LocalService


def test_real_api_diagnosis_storage_reports_and_isolation(tmp_path, monkeypatch):
    contacted = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            contacted.append(self.path)
            self.send_response(503)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *_):
            pass

    target = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=target.serve_forever, daemon=True)
    worker.start()
    monkeypatch.setenv("NETCASE_DATA_DIR", str(tmp_path))
    service = LocalService()
    service.start()
    try:
        deadline = time.monotonic() + 5
        while not service.address and not service.error and time.monotonic() < deadline:
            time.sleep(0.02)
        assert service.error is None
        assert service.address
        with httpx.Client(base_url=service.address, trust_env=False, timeout=5) as client:
            headers = {"X-NetCase-Client": "dashboard"}
            assert client.get("/api/records").json()["total"] == 0
            assert client.get("/api/health", headers={"Host": "evil.invalid"}).status_code == 400
            assert (
                client.get("/api/health", headers={"Origin": "https://evil.invalid"}).status_code
                == 403
            )
            assert client.post("/api/diagnoses", json={"target": "127.0.0.1"}).status_code == 403

            def diagnose(allow_local):
                started = client.post(
                    "/api/diagnoses",
                    json={
                        "target": f"http://127.0.0.1:{target.server_port}/unavailable",
                        "mode": "custom",
                        "modules": ["http"],
                        "allow_local": allow_local,
                    },
                    headers=headers,
                )
                assert started.status_code == 202, started.text
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    job = client.get(f"/api/diagnoses/{started.json()['id']}").json()
                    if job["status"] in {"completed", "failed"}:
                        break
                    time.sleep(0.02)
                assert job["status"] == "completed", job
                return client.get(f"/api/records/{job['record_id']}").json()

            blocked = diagnose(False)
            assert blocked["status"] == "unsupported"
            assert contacted == []
            record = diagnose(True)
            assert record["status"] == "warning"
            assert record["modules"][0]["evidence"]["status_code"] == 503
            assert contacted == ["/unavailable"]
            record_id = record["id"]
            assert (
                client.patch(
                    f"/api/records/{record_id}",
                    headers=headers,
                    json={"notes": "token=fixture-secret 192.168.1.2 <script>alert(1)</script>"},
                ).status_code
                == 200
            )
            for format_name in ("json", "markdown", "html"):
                report = client.get(f"/api/records/{record_id}/report?format={format_name}")
                assert report.status_code == 200
                assert "fixture-secret" not in report.text
                assert "192.168.1.2" not in report.text
                if format_name == "html":
                    assert "<script>" not in report.text
                    assert "&lt;script&gt;" in report.text
            exported = client.get(f"/api/records/{record_id}/report?format=json").json()
            exported["records"][0]["id"] = "imported-snapshot"
            assert (
                client.post("/api/records/import", headers=headers, json=exported).status_code
                == 201
            )
            assert client.get("/api/records/imported-snapshot").json()["source"] == "imported"
            assert client.get("/api/records").json()["total"] == 3
    finally:
        service.stop()
        service.thread.join(timeout=5)
        target.shutdown()
        target.server_close()
        worker.join(timeout=5)
    assert not service.thread.is_alive()
