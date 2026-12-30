import importlib.util
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

spec = importlib.util.spec_from_file_location(
    "netcase_unix_packages", Path(__file__).resolve().parents[2] / "packaging" / "unix_packages.py"
)
assert spec is not None and spec.loader is not None
packages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packages)
packaging_dir = Path(__file__).resolve().parents[2] / "packaging"
notice_spec = importlib.util.spec_from_file_location(
    "netcase_notices", packaging_dir / "third_party_notices.py"
)
assert notice_spec is not None and notice_spec.loader is not None
notices = importlib.util.module_from_spec(notice_spec)
notice_spec.loader.exec_module(notices)


@pytest.mark.parametrize(
    ("messages", "expected_calls", "fails"),
    [
        (["hdiutil: create failed - Resource busy", "created"], 2, False),
        (["hdiutil: create failed - Resource busy"] * 3, 3, True),
        (["hdiutil: create failed - Invalid argument"], 1, True),
    ],
)
def test_disk_image_retries_only_transient_busy_errors(
    monkeypatch, messages, expected_calls, fails
):
    calls = []

    def run(command, *, stdout, **kwargs):
        message = messages[len(calls)]
        calls.append(command)
        stdout.write(message)
        return subprocess.CompletedProcess(command, 0 if message == "created" else 1)

    monkeypatch.setattr(packages.subprocess, "run", run)
    monkeypatch.setattr(packages.time, "sleep", lambda _: None)
    if fails:
        with pytest.raises(subprocess.CalledProcessError):
            packages.disk_image(["/usr/bin/hdiutil", "create"])
    else:
        packages.disk_image(["/usr/bin/hdiutil", "create"])
    assert len(calls) == expected_calls


def test_notice_dependencies_follow_production_extras_and_markers(tmp_path, monkeypatch):
    project = tmp_path / "pyproject.toml"
    project.write_text(
        '[project]\ndependencies=["core[web]>=1"]\n[dependency-groups]\ndev=["pytest"]'
    )
    installed = {
        "core": SimpleNamespace(
            version="1.0", requires=['other; extra == "web"', 'skip; python_version < "3"']
        ),
        "other": SimpleNamespace(version="2", requires=["core"]),
    }
    deps = notices.python_dependencies(project, lookup=installed.__getitem__)
    assert set(deps) == {"core", "other"}
    monkeypatch.setattr(
        notices.metadata,
        "packages_distributions",
        lambda: {"shared": ["other", "dev"], "app": ["netcase"], "tests": ["dev"]},
    )
    assert notices.excluded_modules(deps, "netcase") == ["tests"]
    installed["core"].version = "0.9"
    with pytest.raises(RuntimeError, match="does not satisfy"):
        notices.python_dependencies(project, lookup=installed.__getitem__)


def test_notice_collection_rejects_missing_license():
    with pytest.raises(RuntimeError, match="No license text"):
        notices.distribution_notices(SimpleNamespace(files=[], metadata={"Name": "missing"}))


def test_desktop_notices_accept_only_reviewed_tcl_tk_pairs():
    for version in ("8.6", "9.0", "9.1"):
        notices.check_desktop_runtime(packaging_dir / "licenses", version, version)
    for tcl, tk in (("8.6", "9.0"), ("9.2", "9.2")):
        with pytest.raises(RuntimeError, match="Review notices"):
            notices.check_desktop_runtime(packaging_dir / "licenses", tcl, tk)


def test_browser_notices_follow_locked_production_tree(tmp_path):
    root = {"dependencies": {"lib": "1"}, "devDependencies": {"linter": "1"}}
    (tmp_path / "package.json").write_text(json.dumps(root))
    lock = {"node_modules/lib": {"version": "1"}, "node_modules/peer": {"version": "2"}}
    (tmp_path / "package-lock.json").write_text(json.dumps({"packages": lock}))
    for name, info in lock.items():
        folder = tmp_path / name
        folder.mkdir(parents=True)
        (folder / "package.json").write_text(
            json.dumps({**info, "name": folder.name, "peerDependencies": {"peer": "2"}})
        )
    assert [pkg["name"] for _, pkg in notices.browser_dependencies(tmp_path)] == ["lib", "peer"]
    (folder / "package.json").write_text('{"name":"peer","version":"3"}')
    with pytest.raises(RuntimeError, match="differs from package-lock"):
        notices.browser_dependencies(tmp_path)


def test_upstream_notices_are_versioned_and_digest_checked(tmp_path, monkeypatch):
    monkeypatch.setattr(
        notices, "sys", SimpleNamespace(version_info=SimpleNamespace(major=3, minor=12))
    )
    sources = notices.pinned_notices(packaging_dir / "licenses")
    assert len(sources) == 3 and all(text.strip() for _, text in sources)
    (tmp_path / "license").write_text("changed")
    (tmp_path / "sources.json").write_text(
        json.dumps(
            {
                "python_minor": "3.12",
                "sources": [{"file": "license", "sha256": "unexpected"}],
            }
        )
    )
    with pytest.raises(RuntimeError, match="snapshot has changed"):
        notices.pinned_notices(tmp_path)
