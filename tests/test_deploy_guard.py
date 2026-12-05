"""The Vercel deploy must only ever upload site/ (incident of 5 Dec 2026: .env and private/ were uploaded)."""
import importlib.util, pathlib, pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("tasks", ROOT / "tasks.py")
tasks = importlib.util.module_from_spec(spec); spec.loader.exec_module(tasks)


def test_the_committed_vercelignore_passes_the_guard():
    tasks.deploy_guard(ROOT)


def test_guard_refuses_a_missing_or_loose_vercelignore_and_secrets_in_site(tmp_path):
    (tmp_path / "site").mkdir()
    with pytest.raises(SystemExit):
        tasks.deploy_guard(tmp_path)                                   # no .vercelignore
    (tmp_path / ".vercelignore").write_text("node_modules\n")
    with pytest.raises(SystemExit):
        tasks.deploy_guard(tmp_path)                                   # not the whitelist
    (tmp_path / ".vercelignore").write_text("\n".join(tasks.VERCELIGNORE))
    tasks.deploy_guard(tmp_path)
    (tmp_path / "site" / ".env").write_text("X=1")
    with pytest.raises(SystemExit):
        tasks.deploy_guard(tmp_path)                                   # secret-looking file inside site/
