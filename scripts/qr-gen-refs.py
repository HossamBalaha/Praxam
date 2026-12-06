#!/usr/bin/env python3
"""Regenerate the pinned reference matrices in src/lib/__tests__/qr.test.ts.

Every reference case is generated with the `qrcode` Python package
(byte mode FORCED through a QRData wrapper — the plain add_data()
default runs the segment optimizer, which would split digit runs into
NUMERIC segments and produce matrices the pure byte-mode encoder can
never match), with the version + error-correction level + mask forced.
The spec is deterministic, so any compliant encoder must agree
bit-for-bit.

Usage:
    pip install qrcode
    python3 scripts/qr-gen-refs.py

The printed "hex" values paste straight into the REFS table in
src/lib/__tests__/qr.test.ts (matrixToHex reproduces the same packing:
row-major bits, 8 per byte, lowercase hex).
"""

from __future__ import annotations

import sys

try:
    import qrcode
    from qrcode.constants import (
        ERROR_CORRECT_H,
        ERROR_CORRECT_L,
        ERROR_CORRECT_M,
        ERROR_CORRECT_Q,
    )
    from qrcode.util import MODE_8BIT_BYTE, QRData
except ImportError:
    sys.exit("The reference generator needs the `qrcode` package: pip install qrcode")

# The pinned cases — keep in sync with the REFS table in the test file.
CASES = [
    ("HELLO", ERROR_CORRECT_M, 1, 0),
    ("A" * 30, ERROR_CORRECT_H, 4, 2),
    ("D" * 80, ERROR_CORRECT_L, 7, 0),
    ("E" * 100, ERROR_CORRECT_L, 10, 3),
    ("Multi-block Q level", ERROR_CORRECT_Q, 9, 7),
    ("v9-level-L regression payload — ISO table row was wrong", ERROR_CORRECT_L, 9, 4),
    ("v14 extended tables reference payload — " + "d" * 316, ERROR_CORRECT_M, 14, 1),
    ("https://praxam.app/#praxam=C" + "x" * 2870, ERROR_CORRECT_L, 40, 3),
]


def main() -> None:
    for text, ecc, version, mask in CASES:
        data = text.encode("utf-8")
        qr = qrcode.QRCode(
            version=version,
            error_correction=ecc,
            mask_pattern=mask,
            border=0,
        )
        # Force byte mode — see the module docstring for why.
        qr.add_data(QRData(data, mode=MODE_8BIT_BYTE, check_data=False))
        qr.make(fit=False)
        matrix = qr.get_matrix()
        bits = "".join("1" if cell else "0" for row in matrix for cell in row)
        hexed = "".join(
            format(int(bits[i : i + 8].ljust(8, "0"), 2), "02x")
            for i in range(0, len(bits), 8)
        )
        print(f"--- text={len(data)} bytes, version={version}, mask={mask}, size={len(matrix)}")
        print(hexed)


if __name__ == "__main__":
    main()
