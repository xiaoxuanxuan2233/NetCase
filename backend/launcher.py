"""Desktop entry point. Opens the local web UI on an ephemeral loopback port."""

import argparse
import asyncio
import json
import re
import socket
import sys
import urllib.request
import webbrowser
from pathlib import Path

import uvicorn

from app.main import create_app


def loopback_socket(port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", port))
    sock.listen(128)
    sock.setblocking(False)
    return sock


def smoke(url: str) -> None:
    with urllib.request.urlopen(f"{url}/api/health", timeout=5) as response:  # noqa: S310
        health = json.load(response)
    if not health.get("engine_available"):
        raise RuntimeError("Health check failed")
    with urllib.request.urlopen(url, timeout=5) as response:  # noqa: S310
        page = response.read(128_000)
    if b'id="root"' not in page:
        raise RuntimeError("Frontend assets missing from package")
    assets = re.findall(rb'(?:src|href)="(/assets/[a-zA-Z0-9._-]+)"', page)
    if not all(any(path.endswith(ext) for path in assets) for ext in (b".js", b".css")):
        raise RuntimeError("Frontend script or stylesheet missing from package")
    for path in assets:
        with urllib.request.urlopen(url + path.decode("ascii"), timeout=5) as response:  # noqa: S310
            if not response.read(1):
                raise RuntimeError("Empty frontend resource")
    bundle = getattr(sys, "_MEIPASS", None)
    if bundle:
        notices = (Path(bundle) / "THIRD_PARTY_NOTICES.txt").read_text(encoding="utf-8")
        if not (Path(bundle) / "LICENSE").is_file() or not all(
            name in notices for name in ("fastapi ", "Browser dependency: react ", "PyInstaller ")
        ):
            raise RuntimeError("Missing license or third-party notices")


async def launch(port: int, self_test: bool, no_browser: bool) -> None:
    sock = loopback_socket(port)
    address = f"http://127.0.0.1:{sock.getsockname()[1]}"
    config = uvicorn.Config(
        create_app(),
        log_level="warning",
        access_log=False,
        loop="asyncio",
        http="h11",
        ws="none",
        lifespan="on",
    )
    server = uvicorn.Server(config)
    task = asyncio.create_task(server.serve(sockets=[sock]))
    try:
        for _ in range(100):
            if task.done():
                await task
                raise RuntimeError("Local server failed to start")
            if server.started:
                break
            await asyncio.sleep(0.1)
        else:
            raise RuntimeError("Local server startup timed out")
        if self_test:
            await asyncio.to_thread(smoke, address)
            print("NetCase package self-test passed", flush=True)
        else:
            print(f"NetCase running at {address}; press Ctrl+C to quit", flush=True)
            if not no_browser:
                webbrowser.open(address)
            await task
    finally:
        server.should_exit = True
        if not task.done():
            await task
        sock.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="NetCase local network diagnostics")
    parser.add_argument(
        "--port", type=int, default=0, help="Local port; assigned automatically by default"
    )
    parser.add_argument("--self-test", action="store_true", help="Verify packaged API and UI")
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Port must be between 0 and 65535")
    try:
        asyncio.run(launch(args.port, args.self_test, args.no_browser))
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError) as exc:
        print(f"NetCase could not start: {ascii(str(exc))}", file=sys.stderr, flush=True)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
