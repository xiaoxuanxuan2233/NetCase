"""Fetch upstream build tools, refusing changed release binaries."""

import hashlib
import urllib.request
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1] / "build" / "appimage-tools"
FILES = (
    (
        "appimagetool.AppImage",
        "https://github.com/AppImage/appimagetool/releases/download/continuous/"
        "appimagetool-x86_64.AppImage",
        "e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03",
    ),
    (
        "runtime-x86_64",
        "https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64",
        "617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46",
    ),
)


def fetch() -> None:
    TOOLS.mkdir(parents=True, exist_ok=True)
    for name, url, expected in FILES:
        with urllib.request.urlopen(url, timeout=60) as response:  # noqa: S310
            data = response.read(64 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != expected:
            raise RuntimeError(
                f"Upstream checksum changed; review the new release before using {name}"
            )
        destination = TOOLS / name
        destination.write_bytes(data)
        destination.chmod(0o755)
        print(f"Verified upstream SHA-256: {name}", flush=True)


if __name__ == "__main__":
    fetch()
