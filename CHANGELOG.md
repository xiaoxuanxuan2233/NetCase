# Changelog

## v0.1.0

- Open directly to a focused address field. Press Enter to start, clear an address in one click or change language at the top. Adapt the controls and results to narrow screens.
- Keep the selected mode and individual check descriptions visible. Move optional controls under More options.
- Let users edit a locally measured target without starting a new check. Imported reports open a blank form.
- Remember the language across local service ports without overwriting unsaved settings.
- Restore bulk JSON reports in validated batches, with duplicate skipping and interruption recovery.
- Record system DNS discovery and per-query failures; distinguish incomplete resolution and comparison from verified address differences.
- Read Windows DNS configuration through the native API and mark native resolver fallback as incomplete evidence.
- Check DNS reply sources, questions and alias chains. Preserve partial results when a query fails.
- Validate the full set of DNS answers before limiting connection attempts. Reject multicast, unspecified and limited broadcast targets even with local access enabled.
- Report observed IPv4 and IPv6 outcomes separately and distinguish blocked redirects from missing HTTP responses.
- Distinguish skipped checks and unavailable system tools from success in rules-3. Preserve earlier rule versions in historical records.
- Redact copied summaries, private IPv6 addresses and sensitive redirect details. Keep bounded redacted fields importable.
- Refresh locked dependencies and verify third-party notices and package checksums across four native builds.
- Show unsaved settings and lock controls while saving.
- Correct host-and-port parsing without changing IPv6 literal handling.
- Encode Unicode HTTP paths and queries while preserving existing URL escapes.
- Retry truncated DNS replies over TCP before parsing incomplete records.
- Decode Windows command output with the OEM code page, including Chinese Ping replies.
- Require destination evidence before marking traceroute successful.
- Render Markdown reports safely when imported optional context has unexpected JSON types.
- Preserve draft ports and modes, refresh drafts on return, and allow retrying job progress reads.
- Correct outdated draft copy and extend backend CI to Windows, macOS, and Python 3.14.
- Add loopback integration and release regression tests; record release acceptance evidence.

## v0.1.0-preview.2

- Apply local-address access checks to all connection modules, including custom TLS checks.
- Make redacted JSON exports importable and explain that removed data cannot be recovered.
- Use the diagnosis DNS answers for the first HTTP connection; document redirect resolution conditions.
- Publish updated Windows, Linux, and macOS portable packages.
- Add a standalone Windows EXE download, verified from an isolated directory without adjacent support files.
- Add macOS DMG downloads for Intel and Apple Silicon, and a Linux x64 AppImage.
- Add a macOS/Linux desktop controller with explicit service start and exit, plus native GUI lifecycle checks.

## v0.1.0-preview.1

- Local FastAPI / React diagnosis workflow: DNS A/AAAA/CNAME, TCP, strict TLS, header-only HTTP, Ping and traceroute.
- Deterministic Chinese evidence-based explanations, SQLite history, comparisons, notes, favorites and drafts.
- Working settings, local data deletion, redacted Markdown / JSON / HTML reports and import provenance.
- Backend and frontend automated tests, lint, build and GitHub Actions workflow.
