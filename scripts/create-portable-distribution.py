from __future__ import annotations

import sys
import zipfile
from pathlib import Path


PACKAGE_FILES = (
    "Blue Viral.exe",
    "blue-viral-runtime.zip",
    "README - Blue Viral Portable.txt",
)


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit("Usage: create-portable-distribution.py RELEASE_DIR OUTPUT_ZIP")
    release = Path(sys.argv[1]).resolve()
    output = Path(sys.argv[2]).resolve()
    for name in PACKAGE_FILES:
        if not (release / name).is_file():
            raise RuntimeError(f"Portable package file is missing: {release / name}")
    with zipfile.ZipFile(output, "w", allowZip64=True) as bundle:
        for name in PACKAGE_FILES:
            compression = zipfile.ZIP_STORED if name.endswith("-runtime.zip") else zipfile.ZIP_DEFLATED
            bundle.write(release / name, f"Blue Viral Portable/{name}", compress_type=compression)
    print(f"Distribution ZIP: {output} ({output.stat().st_size / 1024 / 1024:.2f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
