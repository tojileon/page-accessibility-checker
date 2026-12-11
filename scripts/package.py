"""Create a reproducible load-unpacked ZIP and its SHA-256 checksum."""
import hashlib
import json
import tempfile
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = root / "extension"
version = json.loads((source / "manifest.json").read_text(encoding="utf-8"))["version"]
package_meta = json.loads((root / "package.json").read_text(encoding="utf-8"))
lock = json.loads((root / "package-lock.json").read_text(encoding="utf-8"))
if not version == package_meta["version"] == lock["version"] == lock["packages"][""]["version"]:
    raise SystemExit("Version mismatch between manifest.json, package.json and package-lock.json.")
target = root / "dist" / f"Page-Accessibility-Checker-{version}.zip"
checksum = target.with_suffix(".zip.sha256")
target.parent.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=target.parent) as work:
    archive = Path(work) / target.name
    with zipfile.ZipFile(archive, "w") as package:
        for entry in sorted(source.rglob("*")):
            relative = entry.relative_to(source)
            if entry.is_file() and all(not part.startswith(".") for part in relative.parts):
                info = zipfile.ZipInfo(relative.as_posix())
                info.external_attr = 0o100644 << 16
                package.writestr(info, entry.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    sidecar = Path(work) / checksum.name
    sidecar.write_bytes(f"{digest}  {target.name}\n".encode("ascii"))
    archive.replace(target)
    sidecar.replace(checksum)
print(target)
print(checksum)
