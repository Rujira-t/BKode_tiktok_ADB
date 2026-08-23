from __future__ import annotations

import os
import sys
import zipfile
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: create-portable-archive.py SOURCE_DIR OUTPUT_ZIP")
    source = Path(sys.argv[1]).resolve()
    output = Path(sys.argv[2]).resolve()
    if not source.is_dir():
        raise RuntimeError(f"Portable stage is missing: {source}")
    output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as bundle:
        for current_root, directories, files in os.walk(source):
            directories.sort()
            files.sort()
            current = Path(current_root)
            for filename in files:
                path = current / filename
                relative = path.relative_to(source).as_posix()
                bundle.write(path, relative)
                count += 1
    print(f"Portable runtime archive: {output} ({count} files, {output.stat().st_size / 1024 / 1024:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
