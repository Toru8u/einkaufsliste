from __future__ import annotations

from pathlib import Path
import tomllib

DEFAULT_APP_VERSION = "1.3.0"
DEFAULT_BUILD_NUMBER = 10
GITHUB_REPO_URL = "https://github.com/Toru8u/AntigravityEinkaufsliste"


def load_version_info(pyproject_path: Path | None = None) -> tuple[str, int]:
    """Read app version and build number from pyproject.toml with safe defaults."""
    path = pyproject_path or (Path(__file__).resolve().parent / "pyproject.toml")
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return DEFAULT_APP_VERSION, DEFAULT_BUILD_NUMBER

    project = data.get("project")
    raw_version = project.get("version") if isinstance(project, dict) else None
    version = (
        raw_version.strip()
        if isinstance(raw_version, str) and raw_version.strip()
        else DEFAULT_APP_VERSION
    )

    tool = data.get("tool")
    flet_cfg = tool.get("flet") if isinstance(tool, dict) else None
    raw_build = flet_cfg.get("build_number") if isinstance(flet_cfg, dict) else None
    build_number = (
        raw_build
        if isinstance(raw_build, int) and not isinstance(raw_build, bool)
        else DEFAULT_BUILD_NUMBER
    )
    return version, build_number


APP_VERSION, APP_BUILD_NUMBER = load_version_info()


def format_version_label(
    version: str = APP_VERSION,
    build_number: int | None = None,
) -> str:
    """Format a user-facing version label."""
    if build_number is not None:
        return f"Version {version} (Build {build_number})"
    return f"Version {version}"
