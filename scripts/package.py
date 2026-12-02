"""Create a load-unpacked ZIP from the extension directory."""
import json
import tempfile
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = root / "extension"
version = json.loads((source / "manifest.json").read_text(encoding="utf-8"))["version"]
target = root / "dist" / f"Page-Accessibility-Checker-{version}.zip"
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
    archive.replace(target)
print(target)
