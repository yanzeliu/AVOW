import io
from pathlib import Path
import zipfile

import pytest
from backend.legacy import *
from backend.lessons import starter_project, example
from backend.domain import analyze


@pytest.mark.parametrize("ending", [b"\r", b"\n", b"\r\n"])
def test_legacy_circuit_and_avow_round_trip(ending):
    c, d = example("mixed")
    c.source_kind = "current"
    c.components[0].orientation = 3
    c.components[1].label = "D2"
    c.components[1].kind = "diode"
    for kind in KINDS:
        d.boxes[0].constraint = Constraint(kind=kind, value=1.25) if kind else None
        d.voltage = 1.25
        cc = parse_cct(export_cct(c).replace(b"\r", ending))
        dd = parse_avo(export_avo(d, c).replace(b"\r", ending))
        assert cc.components == c.components and cc.source_kind == c.source_kind
        assert [(w.a, w.b) for w in cc.wires] == [(w.a, w.b) for w in c.wires]
        assert dd.voltage == 1.25 and dd.boxes[0].constraint == d.boxes[0].constraint
        assert [(b.x, b.y, b.width, b.height) for b in dd.boxes] == [
            (b.x, b.y, b.width, b.height) for b in d.boxes
        ]


def test_multiline_length_prefixed_text_macroman_and_flags():
    p = starter_project()
    e = p.tutorial.exercises[0]
    e.label = "Café"
    e.question = "First line\nsecond line"
    e.hints = ["A hint", "Another hint"]
    e.feedback = {"complete": "Fill it.\nTry again."}
    e.legacy_flags = 256
    e.legacy_spares = [1, 2, 3, 4, 5]
    result = import_files([("course.zip", export_bundle(p))])
    ee = result.tutorial.exercises[0]
    assert ee.label == e.label
    assert ee.question == "First line" and ee.hints == ["second line", *e.hints]
    # The original format stores question and hints in one line-delimited text block.
    assert ee.feedback == e.feedback and ee.checks == e.checks
    assert ee.legacy_flags & 256 and ee.legacy_spares == e.legacy_spares
    assert ee.modify_circuit == e.modify_circuit and ee.modify_avow == e.modify_avow
    assert import_files([("project.avow.json", p.model_dump_json().encode())]) == p


def test_bundle_missing_companions_is_atomic_and_multiselect_works():
    p = starter_project()
    snapshot = p.model_dump_json()
    with zipfile.ZipFile(io.BytesIO(export_bundle(p))) as z:
        tut = z.read("tutorial.tut")
        with pytest.raises(ValueError, match="Missing tutorial companion files: cct/"):
            import_files([("tutorial.tut", tut)], p)
        assert p.model_dump_json() == snapshot
        uploads = [
            (name.rsplit("/", 1)[-1], z.read(name))
            for name in z.namelist()
            if name == "tutorial.tut" or name.startswith(("cct/", "avow/"))
        ]
        restored = import_files(uploads, p)
        assert len(restored.tutorial.exercises) == 8


def test_rejects_encoding_loss_unsafe_paths_and_truncation():
    p = starter_project()
    p.tutorial.exercises[0].question = "电路"
    with pytest.raises(ValueError, match="MacRoman"):
        export_bundle(p)
    c, d = example("single")
    with pytest.raises(ValueError):
        parse_cct(export_cct(c).replace(b"End", b""))
    with pytest.raises(ValueError):
        parse_avo(export_avo(d, c).replace(b"End", b""))
    with pytest.raises(ValueError):
        parse_tut(b"Tutorial sections 1\r999 broken", {})
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w") as z:
        z.writestr("../bad.cct", b"bad")
    with pytest.raises(ValueError, match="Unsafe"):
        import_files([("bad.zip", raw.getvalue())])


def test_unfinished_work_is_saveable():
    p = starter_project()
    p.avow.boxes[0].width = 5
    assert not analyze(AnalysisRequest(circuit=p.circuit, avow=p.avow)).passed
    assert import_files([("draft.avow.json", p.model_dump_json().encode())]) == p


def test_fractional_geometry_and_utf8_bom_round_trip():
    c, d = example("single")
    d.voltage = 1.23456789123
    d.boxes[0].width = 123.456789123
    d.boxes[0].height = 98.765432189
    restored = parse_avo(b"\xef\xbb\xbf" + export_avo(d, c))
    assert restored.voltage == pytest.approx(d.voltage, abs=1e-12)
    assert restored.boxes[0].width == pytest.approx(d.boxes[0].width, abs=1e-12)


def test_documented_legacy_fixtures():
    root = Path(__file__).parent / "fixtures"
    c = parse_cct((root / "technical-notes.cct").read_bytes())
    d = parse_avo((root / "technical-notes.avo").read_bytes())
    assert len(c.components) == 3 and len(c.junctions) == 1 and len(c.wires) == 6
    assert c.components[0].orientation == 3 and c.components[0].resistance is None
    assert len(d.boxes) == 5 and d.boxes[0].x == 0 and d.boxes[0].y == 0
    assert d.boxes[2].y == 168
    tut = (root / "technical-notes.tut").read_bytes()
    t = parse_tut(
        tut, {"cct/first.cct": export_cct(c), "avow/second.avo": export_avo(d, c)}
    )
    assert len(t.exercises) == 2 and t.exercises[0].answers == ["yes"]
    assert t.exercises[0].checks.complete and not t.exercises[0].checks.text
    assert t.exercises[1].no_cct and t.exercises[1].modify_avow


@pytest.mark.parametrize("ending", [b"\r", b"\n", b"\r\n"])
def test_tutorial_text_line_ending_conversion(ending):
    p = starter_project()
    with zipfile.ZipFile(io.BytesIO(export_bundle(p))) as z:
        files = {name: z.read(name) for name in z.namelist()}
    converted = files["tutorial.tut"].replace(b"\r", ending)
    restored = parse_tut(converted, files)
    assert restored.exercises[0].question == p.tutorial.exercises[0].question
    assert restored.exercises[0].hints == p.tutorial.exercises[0].hints


def test_legacy_export_negative_one_flags_and_shared_labels():
    c1, d1 = example("single")
    c2, d2 = example("series")
    p = Project(
        tutorial=Tutorial(
            exercises=[
                Exercise(
                    label="NoCct",
                    question="No circuit here.",
                    no_cct=True,
                    no_avow=False,
                    circuit=Circuit(),
                    avow=d1,
                ),
                Exercise(
                    label="Shared",
                    question="First question on shared diagram.",
                    circuit=c1,
                    avow=d1,
                ),
                Exercise(
                    label="Shared",
                    question="Second question on same shared diagram.",
                    circuit=c1.model_copy(deep=True),
                    avow=d1.model_copy(deep=True),
                ),
                Exercise(
                    label="Shared",
                    question="Conflicting circuit with duplicate label.",
                    circuit=c2,
                    avow=d2,
                ),
            ]
        )
    )
    bundle = export_bundle(p)
    with zipfile.ZipFile(io.BytesIO(bundle)) as z:
        names = set(z.namelist())
        tut_text = z.read("tutorial.tut").decode("mac_roman")
    assert "cct/NoCct.cct" not in names and "avow/NoCct.avo" in names
    assert "\r-1 0\r" in tut_text
    assert "cct/Shared.cct" in names and "avow/Shared.avo" in names
    assert "cct/exercise-04.cct" in names and "avow/exercise-04.avo" in names

    restored = import_files([("shared.zip", bundle)])
    es = restored.tutorial.exercises
    assert es[0].no_cct is True and es[0].no_avow is False
    assert es[1].label == "Shared" and es[2].label == "Shared"
    assert es[1].circuit.components == es[2].circuit.components
    assert [(w.a, w.b) for w in es[1].circuit.wires] == [
        (w.a, w.b) for w in es[2].circuit.wires
    ]
    assert es[1].avow == es[2].avow
    assert es[3].label == "exercise-04" and len(es[3].circuit.components) == 2
