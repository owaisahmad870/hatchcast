"""Fail if a tracked or staged file contains something shaped like a secret.

Runs as the pre-commit hook and in CI. Locally it also matches the exact values in .env.
"""
import pathlib, re, subprocess, sys

PATTERNS = {
    "coingecko key": re.compile(r"CG-[A-Za-z0-9]{24}"),
    "kaggle token": re.compile(r"KGAT_[A-Za-z0-9]{20,}"),
    "private key block": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "solana keypair array": re.compile(r"\[\s*\d{1,3}(\s*,\s*\d{1,3}){63}\s*\]"),
    "github token": re.compile(r"gh[opsu]_[A-Za-z0-9]{36}"),
}


def files():
    out = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                         capture_output=True, check=True).stdout.decode()
    return [f for f in out.split("\0") if f]


def main():
    exact = []
    env = pathlib.Path(".env")
    if env.exists():
        exact = [v.strip() for ln in env.read_text().splitlines() if "=" in ln
                 for v in [ln.split("=", 1)[1]] if len(v.strip()) >= 12]
    bad = []
    for f in files():
        p = pathlib.Path(f)
        if not p.is_file() or p.suffix in {".parquet", ".png", ".gz", ".jpg", ".webp"}:
            continue
        text = p.read_text(errors="ignore")
        bad += [(f, name) for name, rx in PATTERNS.items() if rx.search(text)]
        bad += [(f, "exact value from .env") for v in exact if v in text]
    for f, name in bad:
        print(f"SECRET SCAN: {f}: {name}")  # never prints the value
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
