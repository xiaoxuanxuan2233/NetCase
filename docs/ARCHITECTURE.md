# NetCase architecture and acceptance

## Scope and flow

A single explicit target per diagnosis. The local React UI sends validated JSON to FastAPI on loopback; a bounded async job executes selected probes, generates deterministic conclusions, persists one SQLite record, and returns its ID. The UI polls progress and displays summary, metrics and raw evidence. No arbitrary shell input, bulk targets, cloud account, telemetry, or LLM dependency.

```mermaid
flowchart TD
  UI[React form] --> API[FastAPI validation]
  API --> JOB[Bounded diagnosis job]
  JOB --> PROBE[DNS / TCP / TLS / HTTP / ICMP]
  PROBE --> RULE[Evidence-based rules]
  RULE --> DB[SQLite record]
  DB --> VIEW[Result / history / report]
```

## Modules and data

| Area | Responsibility |
| --- | --- |
| `core/targets.py`, `models/schemas.py` | URL/host/port/timeouts and shape validation; reject credentials |
| `diagnostics/` | platform DNS discovery, direct DNS packets, socket/TLS/HTTP probes, bounded OS commands, orchestration |
| `analyzers/rules.py` | deterministic Chinese explanations with observed evidence, confidence category, next steps |
| `storage/database.py` | SQLite records and user preferences, favorites, drafts |
| `reports/export.py` | redact and render shareable reports |
| `frontend/src/pages/`, `App.tsx` | direct diagnosis form, result, history, comparison, settings, saved targets |
| `frontend/src/i18n.tsx`, `components/ChoiceSelect.tsx` | persistent language switch, keyboard navigation and plain-language descriptions of checks |

`DiagnosisRecord` has ID, timezone-aware UTC timestamp, normalized target, mode, overall status, elapsed time, module results, conclusions, rule version, environment, note, context and provenance (`runtime` or `imported`). `ModuleResult` has status, elapsed time, error type, human summary and bounded evidence. Historical differences are observations only; network label, resolver, address families, port, selected modules and time are compared separately.

## API (same-origin, local only)

| Method/path | Purpose |
| --- | --- |
| `GET /api/health`, `GET /api/dashboard` | service status and history statistics |
| `GET /api/dashboard?saved_only=true` | favorites and drafts without loading history for statistics |
| `POST /api/diagnoses`, `GET /api/diagnoses/{id}` | start and poll up to two bounded concurrent jobs |
| `GET /api/records`, `GET/PATCH/DELETE /api/records/{id}`, `DELETE /api/records` | history, notes and deletion |
| `GET /api/records/compare?left=&right=` | two-record evidence comparison |
| `GET /api/records/{id}/report?format=json` | redacted export in `json`, `markdown` or `html` |
| `GET /api/records/export`, `POST /api/records/import` | redacted bulk export and explicitly imported JSON |
| `GET/PUT /api/settings`, `PATCH /api/settings` | read and save preferences, or update only the language |
| `POST /api/favorites`, `POST /api/drafts`, `DELETE /api/favorites/{id}`, `DELETE /api/drafts/{id}` | saved targets and drafts |

Mutation requests require `X-NetCase-Client: dashboard`, Origin must be local on supported ports, Host must be loopback, and CORS is not enabled. This is browser isolation, not authentication against local processes. See `SECURITY.md`.

`POST /api/records/import?validate_only=true` applies the same validation without writing. The UI limits files to 64 MiB, splits UTF-8 JSON requests at 500 records / 2 MiB, validates every batch, then writes them sequentially. Duplicate IDs in a file are rejected before requests; existing database IDs are skipped. Interrupted writes report confirmed progress and can be retried, but are not an atomic transaction across batches. UI labels support Chinese and English; stored probe evidence and rule conclusions retain their original language.

## Evidence and preferences

New records use `rules-3`. Local address protection and unavailable system tools produce explicit skipped or incomplete results. The analyzer distinguishes partial DNS failures from confirmed differences between resolvers. Existing records retain their original rule version and conclusions. The import validator accepts the corresponding earlier status rules.

The header reads the language from browser storage for the first render. A saved SQLite preference also works when the launcher picks another port. A manual switch takes precedence over a delayed settings response. The settings form omits language on save to avoid reverting a header change.

See the [release acceptance record](RELEASE_ACCEPTANCE.md) for the checks and their limits.

## Tradeoffs and risks

Windows first reads configured IPv4 DNS servers through `GetNetworkParams` and falls back to PowerShell discovery when needed. Other systems read `/etc/resolv.conf`. If discovery yields no servers, the native resolver provides limited address evidence with an explicit warning. Direct DNS queries validate the response source, question and matching aliases. The bounded parser extracts A, AAAA, CNAME and RCODE, retrying truncated packets over TCP. It avoids another dependency but is less capable than a full resolver, and Windows/macOS DNS configurations may vary. Address policy checks the full DNS answer set before selecting up to four addresses per family for connection tests. TLS uses strict certificate validation. HTTP uses a header-only HTTP/1.1 socket to pin each hop to a validated address, preventing a second DNS resolution from silently changing to a private address; this excludes HTTP/2 and content checks. DNS, TCP and TLS timings come from independent probes, not an invented decomposition of an HTTP request. ICMP tools vary by OS, permissions, locale and environment. SQLite is local and synchronous for short queries; this is intended for small personal histories, not a monitoring server. Active jobs exist in process memory and do not survive restarts.

## Learning path and small exercises

1. Change one rule in `analyzers/rules.py` to explain `HTTP_429`; add a mock test that checks its evidence and next step.
2. Extend `diagnostics/dns.py` with one more RCODE test using a local fake response packet; keep timeout and size limits.
3. Add a history filter for one existing module status and verify both empty and populated states.
