# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.5"]
# ///
"""Reproduce only the two map arrays used in Cellglass's 10M rendering trial."""

from pathlib import Path
from zlib import crc32

import numpy as np


def main() -> None:
    # Match the sequence of draws in arshamg/cellglass Tests/fixtures.py at
    # 2581c40. Sample codes consume random values between groups and positions.
    stream = np.random.default_rng(44)
    centers = stream.normal(0, 3, (16, 2)).astype("<f4")
    groups = np.empty(10_000_000, dtype=np.int8)
    points = np.empty((groups.size, 2), dtype="<f4")
    for start in range(0, groups.size, 100_000):
        block = slice(start, start + 100_000)
        groups[block] = stream.integers(16, size=100_000, dtype=np.int8)
        stream.integers(8, size=100_000, dtype=np.int8)
        noise = stream.standard_normal((100_000, 2), dtype=np.float32)
        points[block] = centers[groups[block]] + noise * 0.4

    if (crc32(points), crc32(groups.astype("<f4"))) != (3631270508, 2967830386):
        raise ValueError("Coordinates or group codes differ from the Mac benchmark.")

    path = Path(__file__).resolve().parents[1] / "scale10000000.bin"
    with path.open("wb") as out:
        points.tofile(out)
        groups.tofile(out)
    print(f"Verified and wrote {len(points):,} clustered points to {path.name}")


if __name__ == "__main__":
    main()
