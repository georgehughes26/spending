"""The model's Storage files (history and models), kept in a folder that GitHub's cache carries between runs, as the
greyhound job does with its database. A run asks Storage for each file's version (a HEAD request, no download) and
only downloads a file that changed, so the 30 MB history isn't fetched for every pick time: Supabase's free plan
allows 5 GB of downloads a month.

The workflows restore the folder before the job and save it after, when the job says it changed something.
"""
import os
import shutil
from pathlib import Path

DIR = Path(os.environ.get("HORSES_STORED") or Path(__file__).resolve().parent / "work" / "stored")
BUCKET = "horses"
_changed = False


def _tag(p):
    return p.with_name(p.name + ".version")


def get(store, name):
    """Local path of the Storage file `name`, downloaded only if Storage's copy changed; None if it isn't there."""
    global _changed
    v = store.file_version(BUCKET, name)
    if v is None:
        return None
    p = DIR / name
    if p.exists() and _tag(p).exists() and _tag(p).read_text() == v:
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    if not store.download(BUCKET, name, str(p)):
        return None
    _tag(p).write_text(v)
    _changed = True
    return p


def put(store, name, src, content_type="application/octet-stream"):
    """Uploads `src` as `name`, and keeps it as the local copy with its new version."""
    global _changed
    store.upload(BUCKET, name, str(src), content_type)
    p = DIR / name
    p.parent.mkdir(parents=True, exist_ok=True)
    if Path(src).resolve() != p.resolve():
        shutil.copyfile(src, p)
    _tag(p).write_text(store.file_version(BUCKET, name) or "")
    _changed = True


def report():
    """Tells the workflow to save the folder to GitHub's cache, if anything in it changed."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path and _changed:
        with open(path, "a") as f:
            f.write("stored=changed\n")
    return _changed
