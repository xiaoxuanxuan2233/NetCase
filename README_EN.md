<h1 align="center"><img src="frontend/public/favicon.svg" width="36" height="36" align="center" alt=""> NetCase</h1>

<p align="center">
  <strong>Understand your network, not just test it.</strong><br>
  Enter a website to check its DNS, connection and certificate. Get a next step based on the results.<br>
  No account needed. Your history stays on your device.
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="https://github.com/xiaoxuanxuan2233/NetCase/releases/tag/v0.1.0">Release notes</a> ·
  <a href="#your-first-check">Get started</a> ·
  <a href="#run-from-source">Run from source</a>
</p>

<p align="center">
  <strong>Download v0.1.0</strong><br>
  <a href="https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-windows-x64.exe">Windows x64</a> &nbsp;·&nbsp;
  <a href="https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-macos-arm64.dmg">macOS Apple Silicon</a> &nbsp;·&nbsp;
  <a href="https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-macos-x64.dmg">macOS Intel</a> &nbsp;·&nbsp;
  <a href="https://github.com/xiaoxuanxuan2233/NetCase/releases/download/v0.1.0/NetCase-0.1.0-linux-x64.AppImage">Linux x64</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/diagnosis-en-dark.jpg">
  <img src="docs/images/diagnosis-en.jpg" width="100%" alt="NetCase quick check with a website field, check selector and Start check button">
</picture>

## Your first check

1. **Launch NetCase.** Open the EXE on Windows. On macOS, open the DMG and drag NetCase to Applications. On Linux, make the AppImage executable and open it. The app opens in your browser.
2. **Enter a domain, IP address or URL.** Try `example.com`, leave **Quick check** selected and press Enter.
3. **Read the findings.** Expand a check for measurements and evidence. You can add a note, export a report or compare two runs in History.

The language selector at the top remembers your choice. The interface supports English and Chinese. Diagnostic evidence and findings remain in Chinese.

<details>
<summary>Startup, file verification and how to quit</summary>

The downloads include the runtime. You do not need Python, Node.js or Docker. NetCase listens only on `127.0.0.1`. On Windows, allow time for the EXE to unpack before the browser opens.

- **Windows** — Close the launch terminal or press `Ctrl+C` in it to stop NetCase.
- **macOS and Linux** — Close the desktop controller or click its quit button.

Closing the browser alone leaves the service running. On Linux you can also launch from a terminal.

```bash
chmod +x NetCase-0.1.0-linux-x64.AppImage
./NetCase-0.1.0-linux-x64.AppImage
```

Windows builds are unsigned. macOS builds use an ad-hoc signature and have no Developer ID signature or Apple notarization. Linux builds target Ubuntu 22.04 with compatible glibc and a desktop environment. Use `--appimage-extract-and-run` if FUSE is unavailable.

[SHA-256 files and third-party notices](https://github.com/xiaoxuanxuan2233/NetCase/releases/tag/v0.1.0) · [Verification commands](docs/NATIVE_PACKAGES.md#核对下载)

</details>

## Choose a check

| Mode | Checks |
| --- | --- |
| Quick | DNS, TCP, TLS |
| Full | Adds HTTP, Ping, and traceroute |
| Custom | Select modules; domain-based connection checks also run DNS |

Open **More options** to change the port, timeout or DNS resolver, label the network or allow a local target. System DNS is the default. Find favorites and drafts under **Saved**.

## What it checks

| Module | Results |
| --- | --- |
| DNS | A, AAAA, CNAME records, response times, errors, and resolver differences |
| TCP | Connectivity, timing, and errors for individual IPv4 / IPv6 addresses |
| TLS | Handshake, protocol version, certificate dates, and validation errors |
| HTTP | Status, redirects, final URL, selected headers, and request time |
| Ping | ICMP replies, latency, and packet loss |
| Traceroute | Hops and timeouts |

History supports target and time filters and two-record comparisons. Reports are available as Markdown, JSON, and HTML. Settings control the theme, timeout, and default modules.

## Reading the results

In [one test](docs/RELEASE_ACCEPTANCE.md), two IPv4 connections succeeded, both IPv6 attempts failed and the server returned HTTP 200. The site responded over IPv4. To investigate the IPv6 failures, repeat the check on another network.

Each module checks a different step. If DNS and TCP succeed but TLS fails, the HTTPS connection was not established. HTTP 503 means a server response was received and the website's service state needs further investigation.

Conclusions distinguish observations (确认), supported possibilities (较可能), and insufficient evidence (无法判断). Different DNS answers can come from CDNs or load balancing. A timeout alone does not prove firewall filtering, and a silent intermediate hop does not mean the destination is unreachable.

Initial HTTP requests use the addresses from the diagnosis's DNS results. Redirects to another hostname are resolved and checked separately. When comparing records, consider the network, resolver, address family, port, and time of each check.

## Data and privacy

History, notes, favorites, drafts, and settings stay in a local SQLite database. There is no telemetry or automatic upload.

| Platform | Default database |
| --- | --- |
| Windows | `%LOCALAPPDATA%\NetCase\netcase.db` |
| macOS / Linux | `~/.local/share/netcase/netcase.db`, honoring `XDG_DATA_HOME` |

Set `NETCASE_DATA_DIR` to change the directory. Settings provides data export and history deletion.

Exports remove or replace URL queries, common sensitive fields, and non-public IP addresses. Review targets and notes before sharing. **Redaction is irreversible:** importing JSON stores only the redacted snapshot and marks it as imported. Hidden IP targets become `redacted.invalid`; importing does not restore the original data or run a new diagnosis.

Restore bulk reports from History in batches: up to 64 MiB per file, 500 records and 2 MiB per request. All batches are validated before writing. If writing is interrupted, retry the same file; existing IDs are skipped without overwriting notes. Writes are not one transaction across batches.

## Run from source

Requires Python **3.12+**, [uv](https://docs.astral.sh/uv/getting-started/installation/), Node.js, and npm. We recommend **Node.js 24.x from 24.15**. The supported ranges are `^22.22.2 || ^24.15.0 || >=26.0.0`. The first install requires internet access.

Download or clone the source, then run from the repository root:

**Windows PowerShell**

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

**macOS / Linux**

```bash
bash scripts/start.sh
```

Open `http://127.0.0.1:8000`. If the port is in use, add `-Port 8001` on Windows or run `bash scripts/start.sh 8001` on macOS / Linux.

<details>
<summary>Development and test commands</summary>

Backend:

```bash
cd backend
uv sync --locked
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log
```

Frontend, in a separate terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite forwards `/api` requests to the local backend.

Backend checks:

```bash
cd backend
uv run --no-sync ruff check app tests
uv run --no-sync ruff format --check app tests
uv run --no-sync pytest -q
```

Frontend checks:

```bash
cd frontend
npm run lint
npm test
npm run build
```

Tests use mocks and local requests without depending on public network access. GitHub Actions runs the lint, tests, type check, and build.

</details>

## Current limits

- One target per diagnosis, up to two concurrent jobs, and a 90-second limit per job.
- HTTP checks HTTP/1.1 response headers and follows at most five redirects. Timing ends at the response headers; it does not provide per-stage timings or simulate a browser.
- Ping and traceroute depend on system tools and permissions. Behavior varies by operating system and network.
- Periodic monitoring, subnet scanning, bulk port checks, AI analysis, and MCP are not included.

## Development and contributions

The frontend uses React, TypeScript, and Vite. The backend uses FastAPI, Pydantic, asyncio, and SQLite/SQLAlchemy. Probes, analysis rules, and report exports live in separate modules.

[Architecture and API](docs/ARCHITECTURE.md) · [Learning guide](docs/LEARNING.md) · [Native packages](docs/NATIVE_PACKAGES.md) · [Acceptance record](docs/RELEASE_ACCEPTANCE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Dependencies and licenses](docs/DEPENDENCIES.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
