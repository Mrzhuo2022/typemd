"""Create a tarball with POSIX executable bits when cross-building on Windows."""
from pathlib import Path
import json
import tarfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
src = root / "release" / version / "linux-unpacked"
dest = src.parent / f"TypeMD-{version}-linux-x64.tar.gz"


def modes(entry):
    executable = Path(entry.name).name in ("typemd", "chrome-sandbox", "chrome_crashpad_handler")
    entry.mode = 0o755 if entry.isdir() or executable else 0o644
    return entry


with tarfile.open(dest, "w:gz", compresslevel=5) as tar:
    tar.add(src, arcname="TypeMD", filter=modes)
with tarfile.open(dest) as tar:
    assert tar.getmember("TypeMD/typemd").mode == 0o755
    assert tar.getmember("TypeMD/resources/app.asar").size > 0
print(dest)
