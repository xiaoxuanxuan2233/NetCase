# Dependency and license review

The [project license](../LICENSE) covers NetCase. Third-party components retain their own terms. Each release package has a matching `THIRD_PARTY_NOTICES.txt` download and contains the notices inside the application.

## What the build checks

- [Python](../backend/uv.lock) uses the locked production dependencies of FastAPI, Pydantic, SQLAlchemy and Uvicorn. The collector follows installed dependencies for the current platform and includes their license texts.
- [Browser](../frontend/package-lock.json) dependencies include React, React DOM, their runtime dependencies and Lucide. The collector checks installed versions against the lockfile. The Lucide text includes the ISC license and an MIT notice for icons derived from Feather.
- The build uses CPython 3.12 and includes incorporated software notices. macOS and Linux also ship Tcl/Tk. The [notice manifest](../packaging/licenses/sources.json) records upstream URLs, accepted runtime versions and SHA-256 digests. The reviewed 8.6, 9.0 and 9.1 Tcl/Tk notices have matching text for each component. The desktop build records the runtime versions and includes installed notices when available.
- The PyInstaller notices cover its GPL bootloader exception and Apache-2.0 runtime hooks.
- Linux ships the [AppImage type 2 runtime](../packaging/licenses/AppImage-runtime.txt), including notices for linked libraries such as libfuse. The build-only appimagetool stays outside the package. [The fetcher](../packaging/fetch_appimage_tools.py) verifies both downloads against pinned SHA-256 values.

## Updating dependencies

Use clean installs from both lockfiles. Run the tests, review dependency advisories and build on each target OS. [The notice collector](../packaging/third_party_notices.py) runs as part of packaging. Compare the generated notices with each package and the upstream distribution when a runtime changes. Review any changed download or license text before updating a digest or adding a runtime version.

These checks document the release inputs and their notices. They do not establish legal compliance for modified distributions.
