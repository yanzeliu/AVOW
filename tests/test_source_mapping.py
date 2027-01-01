import csv
import hashlib
from pathlib import Path


def test_all_source_units_are_accounted_for_and_original_digest_matches():
    root = Path(__file__).parent.parent
    rows = list(csv.DictReader((root / "docs/source-unit-map.csv").open()))
    assert len(rows) == 289 and len({r["unit"] for r in rows}) == 289
    assert all(r["replacement"] and r["verification"] for r in rows)
    expected = (root / "docs/original-source.sha256").read_text().split()[0]
    assert hashlib.sha256((root / "AVOW1.0(2.5)").read_bytes()).hexdigest() == expected
