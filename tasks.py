"""Task runner (cross-platform, no Makefile). Usage: python tasks.py <task> [args]"""
import subprocess, sys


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


TASKS = {"setup": setup, "capture-once": capture_once, "test": test, "push": push, "backup-notes": backup_notes}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in TASKS:
        sys.exit("tasks: " + ", ".join(TASKS))
    TASKS[sys.argv[1]](*sys.argv[2:])
