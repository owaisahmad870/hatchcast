"""Task runner (cross-platform, no Makefile). Usage: python tasks.py <task> [args]"""
import pathlib, subprocess, sys


def sh(*cmd, check=True, cwd=None):
    return subprocess.run(cmd, check=check, cwd=cwd).returncode


def setup():
    sh(sys.executable, "-m", "pip", "install", "--require-hashes", "-r", "requirements.txt")
    sh("git", "config", "core.hooksPath", ".githooks")


def capture_once(*args):
    sh(sys.executable, "-m", "lt.capture", *args)


def test():
    sh(sys.executable, "tools/secret_scan.py")
    sh(sys.executable, "-m", "pytest", "-q")


def push(*dirs):
    """Commit and push each nested checkout (data branch, private repo); rebase and retry on a race."""
    for d in dirs:
        sh("git", "add", "-A", cwd=d)
        if sh("git", "diff", "--cached", "--quiet", cwd=d, check=False) == 0:
            continue
        sh("git", "-c", "user.name=pipeline", "-c", "user.email=pipeline@users.noreply.github.com",
           "commit", "-q", "-m", "pipeline update", cwd=d)
        for _ in range(5):
            if sh("git", "push", "-q", cwd=d, check=False) == 0:
                break
            sh("git", "-c", "user.name=pipeline", "-c", "user.email=pipeline@users.noreply.github.com",
               "pull", "-q", "--rebase", cwd=d)
        else:
            sys.exit(f"push failed for {d}")


def backup_notes():
    """Copy the local-only working notes into the private repo checkout (pushed by the next `push private`)."""
    import shutil
    shutil.copytree("notes", "private/_notes/notes", dirs_exist_ok=True)
    shutil.copy("CLAUDE.md", "private/_notes/CLAUDE.md")


KAGGLE_USER, KAGGLE_DATASET, KAGGLE_KERNEL = "owaisahmat", "hatchcast-v1", "hatchcast-train"


def _env():
    """Environment with the Kaggle token from .env (never printed)."""
    import os, pathlib
    env = dict(os.environ)
    for ln in pathlib.Path(".env").read_text().splitlines():
        if ln.startswith("KAGGLE_API_TOKEN="):
            env["KAGGLE_API_TOKEN"] = ln.split("=", 1)[1].strip()
    return env


def dataset(out="build/dataset"):
    """Build the training table from a clean export of the published data branch plus the private checkout."""
    import pathlib, shutil, tarfile, io
    exp = pathlib.Path("build/export")
    shutil.rmtree(exp, ignore_errors=True); exp.mkdir(parents=True)
    sh("git", "-C", "data", "fetch", "-q")
    tables = ["launches", "trades_index", "features_T", "labels_y1", "labels_y2", "labels_y5", "labels_y6", "labels_r"]
    tar = subprocess.run(["git", "-C", "data", "archive", "origin/data", *tables], check=True, capture_output=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(exp)
    sh("git", "-C", "private", "pull", "-q", "--rebase")
    sh(sys.executable, "-m", "lt.dataset", "--data", str(exp), "--private", "private", "--out", out, "--fetch-sol")


def train(data="build/dataset", out="build/train"):
    """Local walk-forward run (the same script Kaggle runs)."""
    sh(sys.executable, "kaggle/train.py", "--data", data, "--out", out)


def kaggle_train(data="build/dataset", out="build/kaggle_out"):
    """Upload the training table as a private Kaggle dataset version, run the kernel (CPU, internet off), pull outputs."""
    import json, pathlib, shutil, time
    d, env = pathlib.Path(data), _env()
    ref = f"{KAGGLE_USER}/{KAGGLE_DATASET}"
    (d / "dataset-metadata.json").write_text(json.dumps({"title": KAGGLE_DATASET, "id": ref, "licenses": [{"name": "other"}]}))
    exists = subprocess.run(["kaggle", "datasets", "status", ref], env=env, capture_output=True).returncode == 0
    subprocess.run(["kaggle", "datasets", "version", "-p", str(d), "-m", "pipeline build", "-q"] if exists
                   else ["kaggle", "datasets", "create", "-p", str(d), "-q"], env=env, check=True)
    for _ in range(40):                                # wait until Kaggle has processed the new version
        if "ready" in subprocess.run(["kaggle", "datasets", "status", ref], env=env, capture_output=True, text=True).stdout:
            break
        time.sleep(10)
    k = pathlib.Path("build/kernel")
    shutil.rmtree(k, ignore_errors=True); k.mkdir(parents=True)
    shutil.copy("kaggle/train.py", k / "train.py")
    (k / "kernel-metadata.json").write_text(json.dumps({
        "id": f"{KAGGLE_USER}/{KAGGLE_KERNEL}", "title": KAGGLE_KERNEL, "code_file": "train.py", "language": "python",
        "kernel_type": "script", "is_private": True, "enable_gpu": False, "enable_internet": False,
        "dataset_sources": [ref], "competition_sources": [], "kernel_sources": []}))
    subprocess.run(["kaggle", "kernels", "push", "-p", str(k)], env=env, check=True)
    status = ""
    for _ in range(90):
        status = subprocess.run(["kaggle", "kernels", "status", f"{KAGGLE_USER}/{KAGGLE_KERNEL}"], env=env, capture_output=True, text=True).stdout
        if any(w in status.lower() for w in ("complete", "error", "cancel")):
            break
        time.sleep(20)
    print(status.strip())
    shutil.rmtree(out, ignore_errors=True)
    subprocess.run(["kaggle", "kernels", "output", f"{KAGGLE_USER}/{KAGGLE_KERNEL}", "-p", out], env=env, check=True)


def site_deploy():
    """Deploy site/ to Vercel production (the project is linked in .vercel/; needs `npx vercel login` once)."""
    import shutil
    deploy_guard()
    sh(shutil.which("npx") or "npx", "--yes", "vercel", "deploy", "--prod", "--yes", "--archive=tgz")   # .vercelignore: site/ only


VERCELIGNORE = ["/*", "!/site", "!/vercel.json", "/site/_data"]


def deploy_guard(root=pathlib.Path(".")):
    """Refuse to deploy unless only site/ can be uploaded: .vercelignore must be exactly the whitelist, and site/
    must hold no secret-looking file. (5 Dec 2026: a deploy without it uploaded .env and private/ to Vercel.)"""
    rules = [ln.strip() for ln in (root / ".vercelignore").read_text().splitlines() if ln.strip() and not ln.startswith("#")]         if (root / ".vercelignore").exists() else []
    if rules != VERCELIGNORE:
        raise SystemExit(f"deploy refused: .vercelignore must be exactly {VERCELIGNORE}, found {rules}")
    bad = [str(f) for f in (root / "site").rglob("*") if f.is_file() and (f.name.startswith(".env") or f.suffix in (".pem", ".key")
                                                                         or "secret" in f.name.lower())]
    if bad:
        raise SystemExit(f"deploy refused: secret-looking files in site/: {bad}")


TASKS = {"site-deploy": site_deploy, "setup": setup, "capture-once": capture_once, "test": test, "push": push, "backup-notes": backup_notes,
         "dataset": dataset, "train": train, "kaggle-train": kaggle_train}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in TASKS:
        sys.exit("tasks: " + ", ".join(TASKS))
    TASKS[sys.argv[1]](*sys.argv[2:])
