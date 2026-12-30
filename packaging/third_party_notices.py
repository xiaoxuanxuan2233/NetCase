"""Collect notices from the exact production install, without installing or fetching anything."""

import argparse
import hashlib
import importlib.metadata as metadata
import json
import platform
import re
import sys
import sysconfig
import tomllib
from pathlib import Path

from packaging.markers import default_environment
from packaging.requirements import Requirement


def normalized(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def python_dependencies(project: Path, lookup=metadata.distribution, environment=None) -> dict:
    """Follow required distributions and active extras/markers, never the dev dependency group."""
    data = tomllib.loads(project.read_text(encoding="utf-8"))
    environment = environment or default_environment()
    pending = [
        requirement
        for value in data["project"]["dependencies"]
        if (requirement := Requirement(value)).marker is None
        or requirement.marker.evaluate({**environment, "extra": ""})
    ]
    found = {}
    extras = {}
    while pending:
        requirement = pending.pop()
        name = normalized(requirement.name)
        distribution = lookup(requirement.name)
        if requirement.specifier and distribution.version not in requirement.specifier:
            raise RuntimeError(
                f"Installed {name} {distribution.version} does not satisfy {requirement}"
            )
        active_extras = extras.get(name, set()) | requirement.extras
        if name in found and active_extras == extras[name]:
            continue
        found[name] = distribution
        extras[name] = active_extras
        for value in distribution.requires or []:
            dependency = Requirement(value)
            if dependency.marker is None or any(
                dependency.marker.evaluate({**environment, "extra": extra})
                for extra in {"", *active_extras}
            ):
                pending.append(dependency)
    return dict(sorted(found.items()))


def excluded_modules(dependencies: dict, project_name: str) -> list[str]:
    """Do not let optional imports accidentally bundle packages installed only for development."""
    allowed = {*dependencies, normalized(project_name)}
    return sorted(
        module
        for module, owners in metadata.packages_distributions().items()
        if owners and not any(normalized(owner) in allowed for owner in owners)
    )


def distribution_notices(distribution) -> list[tuple[str, bytes]]:
    files = [
        file
        for file in distribution.files or []
        if any(part.lower() in {"licenses", "licences"} for part in file.parts)
        or file.name.lower().startswith(("license", "licence", "copying", "notice"))
    ]
    if not files:
        raise RuntimeError(f"No license text installed for {distribution.metadata['Name']}")
    return [
        (
            str(file).replace("\\", "/"),
            Path(distribution.locate_file(file)).read_bytes(),
        )
        for file in sorted(files)
    ]


def node_package(name: str, requester: Path, frontend: Path) -> Path:
    current = requester
    while current.is_relative_to(frontend):
        candidate = current / "node_modules" / name
        if (candidate / "package.json").is_file():
            return candidate
        current = current.parent
    raise RuntimeError(f"Production browser dependency is not installed: {name}")


def browser_dependencies(frontend: Path) -> list[tuple[Path, dict]]:
    """Resolve production dependencies and required peers, checking the exact npm lock version."""
    frontend = frontend.resolve()
    package = json.loads((frontend / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((frontend / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    pending = [(name, frontend) for name in package.get("dependencies", {})]
    found = {}
    while pending:
        name, requester = pending.pop()
        directory = node_package(name, requester, frontend)
        if directory in found:
            continue
        info = json.loads((directory / "package.json").read_text(encoding="utf-8"))
        locked = lock.get(directory.relative_to(frontend).as_posix(), {})
        if locked.get("version") != info["version"]:
            raise RuntimeError(f"Installed {name} {info['version']} differs from package-lock.json")
        found[directory] = info
        required = set(info.get("dependencies", {}))
        required.update(
            peer
            for peer in info.get("peerDependencies", {})
            if not info.get("peerDependenciesMeta", {}).get(peer, {}).get("optional")
        )
        pending.extend((dependency, directory) for dependency in required)
        for dependency in info.get("optionalDependencies", {}):
            try:
                node_package(dependency, directory, frontend)
            except RuntimeError:
                continue
            pending.append((dependency, directory))
    return sorted(found.items(), key=lambda item: item[1]["name"])


def installed_python_license() -> tuple[str, bytes]:
    roots = [Path(sys.base_prefix), Path(sysconfig.get_path("stdlib"))]
    for directory in roots:
        for filename in ("LICENSE.txt", "LICENSE", "LICENSE.rst"):
            candidate = directory / filename
            if candidate.is_file():
                return f"CPython install/{filename}", candidate.read_bytes()
    # Some standalone Python installs only ship the license inside the source
    # distribution. The verified full CPython license below covers this build.
    for source, data in pinned_notices(Path(__file__).parent / "licenses"):
        if "cpython" in source and b"PYTHON SOFTWARE FOUNDATION LICENSE" in data:
            return source, data
    raise RuntimeError("No matching CPython license text")


def pinned_notices(directory: Path) -> list[tuple[str, bytes]]:
    """Offline upstream snapshots supplement Python's short installed LICENSE file."""
    manifest = json.loads((directory / "sources.json").read_text(encoding="utf-8"))
    minor = f"{sys.version_info.major}.{sys.version_info.minor}"
    if minor != manifest["python_minor"]:
        raise RuntimeError(
            f"Audit incorporated-software notices for Python {minor} before packaging"
        )
    notices = []
    for source in manifest["sources"]:
        data = (directory / source["file"]).read_bytes()
        digest = hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()
        if digest != source["sha256"]:
            raise RuntimeError(f"Upstream notice snapshot has changed: {source['file']}")
        notices.append((source["source"], data))
    return notices


def check_desktop_runtime(directory: Path, tcl: str, tk: str) -> None:
    manifest = json.loads((directory / "sources.json").read_text(encoding="utf-8"))
    if tcl != tk or tcl not in manifest["tcl_tk_minors"]:
        raise RuntimeError(f"Review notices for Tcl {tcl} / Tk {tk} before packaging")


def write_notices(root: Path, destination: Path, *, desktop: bool) -> tuple[Path, list[str]]:
    project = tomllib.loads((root / "backend" / "pyproject.toml").read_text(encoding="utf-8"))
    dependencies = python_dependencies(root / "backend" / "pyproject.toml")
    sections = []

    def add(component: str, license_name: str, files: list[tuple[str, bytes]]) -> None:
        for source, data in files:
            if not data.strip():
                raise RuntimeError(f"Empty notice for {component}: {source}")
            sections.append(
                f"\n{'=' * 72}\n{component}\nLicense: {license_name}\nSource: {source}\n"
                f"SHA-256: {hashlib.sha256(data).hexdigest()}\n{'-' * 72}\n"
                + data.decode("utf-8-sig")
            )

    add(
        "NetCase " + project["project"]["version"],
        "MIT",
        [("LICENSE", (root / "LICENSE").read_bytes())],
    )
    for distribution in dependencies.values():
        info = distribution.metadata
        add(
            f"Python dependency: {info['Name']} {distribution.version}",
            info.get("License-Expression") or info.get("License") or "See original text",
            distribution_notices(distribution),
        )
    for directory, info in browser_dependencies(root / "frontend"):
        files = [
            file
            for file in directory.iterdir()
            if file.is_file()
            and file.name.lower().startswith(("license", "licence", "copying", "notice"))
        ]
        if not files:
            raise RuntimeError(f"No license text installed for browser dependency {info['name']}")
        add(
            f"Browser dependency: {info['name']} {info['version']}",
            info.get("license", "See original text") + " (complete notices below govern)",
            [
                (
                    f"frontend/{file.relative_to(root / 'frontend').as_posix()}",
                    file.read_bytes(),
                )
                for file in sorted(files)
            ],
        )
    python_license = installed_python_license()
    add(
        f"CPython {platform.python_version()}",
        "PSF-2.0 and incorporated notices",
        [python_license],
    )
    runtime_notices = pinned_notices(root / "packaging" / "licenses")
    for source, data in runtime_notices:
        if "cpython" in source and source != python_license[0]:
            add("CPython incorporated software", "See original text", [(source, data)])
        elif desktop and "tcltk" in source:
            add("Tcl / Tk", "See original text", [(source, data)])
    if desktop:
        import tkinter

        check_desktop_runtime(
            root / "packaging" / "licenses", str(tkinter.TclVersion), str(tkinter.TkVersion)
        )
        interpreter = tkinter.Tcl()
        print(
            f"Verified desktop notices for Tcl {interpreter.eval('info patchlevel')} "
            f"and Tk {tkinter.TkVersion}",
            flush=True,
        )
        sections.append(
            f"\nDesktop Tcl runtime: {interpreter.eval('info patchlevel')}\n"
            f"Tk: {tkinter.TkVersion}\n"
        )
        library = Path(interpreter.eval("info library"))
        for candidate in (
            library / "license.terms",
            library.parent / f"tk{tkinter.TkVersion}" / "license.terms",
        ):
            if candidate.is_file():
                add(
                    "Installed Tcl/Tk notice",
                    "See original text",
                    [
                        (
                            f"Tcl/Tk install/{candidate.parent.name}/{candidate.name}",
                            candidate.read_bytes(),
                        )
                    ],
                )
    bundler = metadata.distribution("pyinstaller")
    add(
        f"PyInstaller {bundler.version} bootloader / runtime hooks",
        "GPL with Bootloader Exception; Apache-2.0 runtime hooks",
        distribution_notices(bundler),
    )
    if sys.platform == "linux":
        add(
            "AppImage type2 runtime",
            "See upstream notice",
            [
                (
                    "packaging/licenses/AppImage-runtime.txt",
                    (root / "packaging" / "licenses" / "AppImage-runtime.txt").read_bytes(),
                )
            ],
        )
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(
        "NetCase — Third-party licenses and notices\n"
        "Includes the installed production dependencies and the PyInstaller runtime.\n"
        "Python is redistributed without source modifications.\n"
        "The original notices below take precedence over package metadata.\n" + "\n".join(sections),
        encoding="utf-8",
        newline="\n",
    )
    return destination, excluded_modules(dependencies, project["project"]["name"])


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description="Collect the exact installed production licenses")
    parser.add_argument("--output", type=Path, default=root / "build" / "THIRD_PARTY_NOTICES.txt")
    parser.add_argument(
        "--desktop",
        action="store_true",
        help="Also verify the installed Tcl/Tk runtime",
    )
    args = parser.parse_args()
    notices, excluded = write_notices(root, args.output, desktop=args.desktop)
    print(f"Collected notices: {notices}; excluded non-runtime modules: {len(excluded)}")
