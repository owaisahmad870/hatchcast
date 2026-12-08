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


def dataset(out="build/dataset", open_vault=False, label_usd="500"):
    """Build the training table from a clean export of the published data branch plus the private checkout."""
    import pathlib, shutil, tarfile, io
    exp = pathlib.Path("build/export")
    shutil.rmtree(exp, ignore_errors=True); exp.mkdir(parents=True)
    sh("git", "-C", "data", "fetch", "-q")
    tables = ["launches", "trades_index", "features_T", "labels_y1", "labels_y2", "labels_y5", "labels_y6", "labels_r"]
    tar = subprocess.run(["git", "-C", "data", "archive", "origin/data", *tables], check=True, capture_output=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(exp)
    sh("git", "-C", "private", "pull", "-q", "--rebase")
    sh(sys.executable, "-m", "lt.dataset", "--data", str(exp), "--private", "private", "--out", out, "--fetch-sol",
       *(["--open-vault"] if open_vault else []), "--label-usd", str(label_usd))


def train(data="build/dataset", out="build/train"):
    """Local walk-forward run (the same script Kaggle runs)."""
    sh(sys.executable, "kaggle/train.py", "--data", data, "--out", out)


def open_vault(out="build/vault_v1"):
    """Open model v1's vault ONCE (prereg/model_v1.md): build with --open-vault, score, write the public copy + result.
    Refuses if a result already exists locally or on the data branch. Publishing to the data branch is a separate step."""
    import pathlib, shutil
    out = pathlib.Path(out)
    sh("git", "-C", "data", "fetch", "-q")
    published = subprocess.run(["git", "-C", "data", "cat-file", "-e", "origin/data:vault_v1/result.json"]).returncode == 0
    if published or (out / "result.json").exists():
        raise SystemExit("the vault has already been opened: use reproduce-vault")
    src = pathlib.Path("build/vault_v1_src")
    shutil.rmtree(src, ignore_errors=True)
    dataset(str(src), open_vault=True)                    # the decision dataset's builder, vault labels included
    sys.path.insert(0, "kaggle"); import vault
    vault.public_table(src, out)
    sh(sys.executable, "kaggle/vault.py", "--data", str(out), "--out", str(out / "result.json"))
    # the same single opening scores v2 on the same rows at $1,000 (prereg/labels_v1_4.md section 5, model_v2.md)
    src2, out2 = pathlib.Path("build/vault_v2_src"), out.parent / "vault_v2"
    shutil.rmtree(src2, ignore_errors=True)
    dataset(str(src2), open_vault=True, label_usd="1000")
    vault.public_table(src2, out2)
    sh(sys.executable, "kaggle/vault.py", "--data", str(out2), "--model", "models/v2/model.json", "--out", str(out2 / "result.json"))


def vault_ready(out="build/vault_ready"):
    """Before the one opening: how many LIVE@T vault rows still lack each label. Reads which mints have a label, never its value."""
    import pandas as pd
    from lt.capture import read_all
    dataset(out)                                          # closed vault: labels hidden
    df = pd.read_parquet(f"{out}/v1.parquet")
    sys.path.insert(0, "kaggle"); import vault
    live = set(df.loc[df["live_at_T"].astype(bool) & df["t0"].between(*vault.VAULT), "mint"])
    for t, table in (("y5", "labels_y5"), ("y6", "labels_y6"), ("r1/r1b", "labels_r")):
        have = {r["mint"] for r in read_all(pathlib.Path("build/export") / table, ["mint"])}
        print(f"{t}: {len(live - have)} of {len(live)} LIVE@T vault rows have no label yet")


def reproduce_vault(out="build/vault_v1_check"):
    """Fresh-clone check: score the published vault table with models/v1 and compare with the published result."""
    import io, json, pathlib, shutil, tarfile
    out = pathlib.Path(out)
    shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
    sh("git", "-C", "data", "fetch", "-q")
    tar = subprocess.run(["git", "-C", "data", "archive", "origin/data", "vault_v1"], check=True, capture_output=True).stdout
    tarfile.open(fileobj=io.BytesIO(tar)).extractall(out)
    d = out / "vault_v1"
    sh(sys.executable, "kaggle/vault.py", "--data", str(d), "--out", str(out / "result.json"))
    a, b = json.loads((d / "result.json").read_text()), json.loads((out / "result.json").read_text())
    diff = [t for t in a["targets"] if a["targets"][t]["LIVE@T"] != b["targets"][t]["LIVE@T"]]
    if a["model_sha256"] != b["model_sha256"] or diff:
        sys.exit(f"reproduce-vault MISMATCH: model {a['model_sha256'][:8]} vs {b['model_sha256'][:8]}, targets {diff}")
    print("reproduce-vault OK: every target's metrics match the published result")


def kaggle_train(data="build/dataset", out="build/kaggle_out", dataset=None, kernel=None, script="kaggle/train.py"):
    """Upload the training table as a private Kaggle dataset version, run the kernel (CPU, internet off), pull outputs."""
    import json, pathlib, shutil, time
    d, env = pathlib.Path(data), _env()
    dataset, kernel = dataset or KAGGLE_DATASET, kernel or KAGGLE_KERNEL
    ref = f"{KAGGLE_USER}/{dataset}"
    (d / "dataset-metadata.json").write_text(json.dumps({"title": dataset, "id": ref, "licenses": [{"name": "other"}]}))
    exists = subprocess.run(["kaggle", "datasets", "status", ref], env=env, capture_output=True).returncode == 0
    subprocess.run(["kaggle", "datasets", "version", "-p", str(d), "-m", "pipeline build", "-q"] if exists
                   else ["kaggle", "datasets", "create", "-p", str(d), "-q"], env=env, check=True)
    for _ in range(40):                                # wait until Kaggle has processed the new version
        if "ready" in subprocess.run(["kaggle", "datasets", "status", ref], env=env, capture_output=True, text=True).stdout:
            break
        time.sleep(10)
    k = pathlib.Path("build/kernel")
    shutil.rmtree(k, ignore_errors=True); k.mkdir(parents=True)
    shutil.copy(script, k / "train.py")
    (k / "kernel-metadata.json").write_text(json.dumps({
        "id": f"{KAGGLE_USER}/{kernel}", "title": kernel, "code_file": "train.py", "language": "python",
        "kernel_type": "script", "is_private": True, "enable_gpu": False, "enable_internet": False,
        "dataset_sources": [ref], "competition_sources": [], "kernel_sources": []}))
    subprocess.run(["kaggle", "kernels", "push", "-p", str(k)], env=env, check=True)
    status = ""
    for _ in range(90):
        status = subprocess.run(["kaggle", "kernels", "status", f"{KAGGLE_USER}/{kernel}"], env=env, capture_output=True, text=True).stdout
        if any(w in status.lower() for w in ("complete", "error", "cancel")):
            break
        time.sleep(20)
    print(status.strip())
    shutil.rmtree(out, ignore_errors=True)
    subprocess.run(["kaggle", "kernels", "output", f"{KAGGLE_USER}/{kernel}", "-p", out], env=env, check=True)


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
         "dataset": dataset, "train": train, "kaggle-train": kaggle_train, "open-vault": open_vault, "reproduce-vault": reproduce_vault, "vault-ready": vault_ready}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in TASKS:
        sys.exit("tasks: " + ", ".join(TASKS))
    TASKS[sys.argv[1]](*sys.argv[2:])
