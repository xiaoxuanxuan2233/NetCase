"""Import validation must enforce the write API boundary without mutating history."""

import asyncio
import copy
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.main import MAX_BODY_BYTES, create_app
from app.models.schemas import DiagnosisRecord, ModuleResult

HEADERS = {"x-netcase-client": "dashboard"}
IMPORT_PATHS = ("/api/records/import?validate_only=true", "/api/records/import")


def record_payload(record_id="saved"):
    return DiagnosisRecord(
        id=record_id,
        created_at=datetime.now(UTC),
        target="example.com",
        mode="quick",
        status="success",
        duration_ms=12,
        summary="DNS returned an address.",
        notes="Keep this user's original note.",
        modules=[ModuleResult(name="dns", status="success")],
    ).model_dump(mode="json")


def test_preflight_preserves_existing_history_and_never_runs_probes(tmp_path, monkeypatch):
    async def must_not_probe(*args, **kwargs):
        raise AssertionError("Report validation must not execute a diagnostic")

    monkeypatch.setattr("app.main.run", must_not_probe)
    app = create_app(f"sqlite:///{tmp_path / 'preflight.db'}")

    async def exercise():
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client:
                original = record_payload()
                payload = {"schema_version": 1, "records": [original]}
                assert (
                    await client.post("/api/records/import", headers=HEADERS, json=payload)
                ).status_code == 201
                snapshot = (await client.get("/api/records/export")).json()
                changed = {**original, "notes": "Replace this note", "target": "other.example"}
                checked = await client.post(
                    IMPORT_PATHS[0],
                    headers=HEADERS,
                    json={"schema_version": 1, "records": [changed, record_payload("new")]},
                )
                assert checked.status_code == 200
                assert checked.json() == {"validated": 2, "imported": 0, "skipped": 0}
                assert (await client.get("/api/records/export")).json() == snapshot
                stored = (await client.get("/api/records/saved")).json()
                assert stored["notes"] == original["notes"]
                assert stored["target"] == original["target"]
                assert (await client.get("/api/records/new")).status_code == 404

    asyncio.run(exercise())


@pytest.mark.parametrize(
    "mutation",
    ["future", "naive_time", "status", "unknown_field", "target", "duplicate", "count"],
)
def test_invalid_report_never_imports_a_valid_prefix(tmp_path, mutation):
    app = create_app(f"sqlite:///{tmp_path / 'invalid.db'}")
    good = record_payload("valid-prefix")
    invalid = record_payload("invalid-last")
    if mutation == "future":
        invalid["created_at"] = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    elif mutation == "naive_time":
        invalid["created_at"] = "2026-01-01T00:00:00"
    elif mutation == "status":
        invalid["status"] = "failed"
    elif mutation == "unknown_field":
        invalid["unexpected"] = True
    elif mutation == "target":
        invalid["target"] = "file:///etc/passwd"
    elif mutation == "duplicate":
        invalid["id"] = good["id"]
    records = [good, invalid]
    if mutation == "count":
        records = [{**copy.deepcopy(good), "id": f"record-{i}"} for i in range(501)]

    async def exercise():
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client:
                for path in IMPORT_PATHS:
                    rejected = await client.post(
                        path, headers=HEADERS, json={"schema_version": 1, "records": records}
                    )
                    assert rejected.status_code == 422, rejected.text
                    assert (await client.get("/api/records")).json()["total"] == 0

    asyncio.run(exercise())


@pytest.mark.parametrize(
    "headers,expected",
    [
        ({}, 403),
        ({**HEADERS, "origin": "https://untrusted.example"}, 403),
        ({**HEADERS, "host": "untrusted.example"}, 400),
    ],
)
def test_preflight_uses_local_api_security_boundary(tmp_path, headers, expected):
    app = create_app(f"sqlite:///{tmp_path / 'security.db'}")

    async def exercise():
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client:
                response = await client.post(
                    IMPORT_PATHS[0],
                    headers=headers,
                    json={"schema_version": 1, "records": [record_payload()]},
                )
                assert response.status_code == expected
                assert (await client.get("/api/records")).json()["total"] == 0

    asyncio.run(exercise())


def test_preflight_bounds_chunked_body_without_content_length(tmp_path):
    app = create_app(f"sqlite:///{tmp_path / 'body.db'}")

    async def exercise():
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8000"
            ) as client:
                payload = json.dumps({"schema_version": 1, "records": [record_payload()]}).encode()

                async def chunks():
                    yield payload
                    yield b" " * (MAX_BODY_BYTES - len(payload))
                    yield b" "

                response = await client.post(
                    IMPORT_PATHS[0],
                    headers={**HEADERS, "content-type": "application/json"},
                    content=chunks(),
                )
                assert "content-length" not in response.request.headers
                assert response.status_code == 413
                assert (await client.get("/api/records")).json()["total"] == 0

    asyncio.run(exercise())
