from pathlib import Path
import tempfile
import unittest

from app_version import (
    APP_VERSION,
    DEFAULT_APP_VERSION,
    DEFAULT_BUILD_NUMBER,
    GITHUB_REPO_URL,
    format_version_label,
    load_version_info,
)


class AppVersionTests(unittest.TestCase):
    def test_loads_version_and_build_number_from_pyproject(self):
        version, build_number = load_version_info()
        self.assertEqual(version, "1.4.0")
        self.assertEqual(build_number, 11)
        self.assertEqual(APP_VERSION, "1.4.0")
        self.assertEqual(
            GITHUB_REPO_URL,
            "https://github.com/Toru8u/AntigravityEinkaufsliste",
        )

    def test_format_version_label(self):
        self.assertEqual(format_version_label("1.0"), "Version 1.0")
        self.assertEqual(format_version_label("1.0", 2), "Version 1.0 (Build 2)")

    def test_fallbacks_when_pyproject_missing_or_invalid(self):
        missing = Path(__file__).resolve().parent / "nonexistent.toml"
        self.assertEqual(
            load_version_info(missing),
            (DEFAULT_APP_VERSION, DEFAULT_BUILD_NUMBER),
        )

        with tempfile.TemporaryDirectory() as tmpdir:
            bad_file = Path(tmpdir) / "pyproject.toml"
            bad_file.write_text("not = [valid toml", encoding="utf-8")
            self.assertEqual(
                load_version_info(bad_file),
                (DEFAULT_APP_VERSION, DEFAULT_BUILD_NUMBER),
            )

    def test_flet_cli_reads_pyproject_metadata(self):
        try:
            from flet_cli.utils.pyproject_toml import load_pyproject_toml
        except ImportError:
            self.skipTest("flet_cli nicht installiert (Flet eingefroren)")

        project_dir = Path(__file__).resolve().parent
        get_pyproject = load_pyproject_toml(project_dir)
        self.assertEqual(get_pyproject("project.name"), "Einkaufsliste")
        self.assertEqual(get_pyproject("project.version"), "1.4.0")
        self.assertEqual(get_pyproject("tool.flet.build_number"), 11)


if __name__ == "__main__":
    unittest.main()
