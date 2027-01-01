import itertools
import sys

import pytest
from pydantic import ValidationError

from backend.domain import analyze, circuit_issues, quantities
from backend.lessons import example, starter_project, wire, component
from backend.models import *


def evaluate(circuit, diagram, **flags):
    return analyze(
        AnalysisRequest(
            revision=41, circuit=circuit, avow=diagram, checks=Checks(**flags)
        )
    )


def test_required_interpreter():
    assert sys.version_info[:2] == (3, 14)
    assert sys.prefix != sys.base_prefix
    assert sys.prefix.endswith("/AVOW/.venv")


@pytest.mark.parametrize("topology", ["single", "series", "parallel", "mixed"])
@pytest.mark.parametrize("source_kind", ["voltage", "current"])
def test_reference_topologies(topology, source_kind):
    c, d = example(topology)
    c.source_kind = source_kind
    assert circuit_issues(c) == []
    result = evaluate(c, d)
    assert result.passed, result
    assert result.revision == 41


def test_loose_short_and_isolated_loop():
    c, _ = example("single")
    c.wires.pop()
    assert any("loose" in x.message for x in circuit_issues(c))
    c, _ = example("single")
    c.wires.append(wire("R1", 1, "R1", 2))
    assert any("shorted" in x.message for x in circuit_issues(c))
    c, _ = example("single")
    c.components.extend([component(2, 2, 2), component(3, 6, 6)])
    c.wires.extend([wire("R2", 1, "R3", 1), wire("R2", 2, "R3", 2)])
    assert {x.components[0] for x in circuit_issues(c) if "isolated" in x.message} == {
        "R2",
        "R3",
    }


def test_source_free_loop_attached_to_one_net_is_isolated():
    c, _ = example("single")
    c.components.extend([component(2, 2, 2), component(3, 6, 6)])
    c.wires.extend(
        [wire("R2", 1, "R3", 1), wire("R2", 2, "R3", 2), wire("source", 1, "R2", 1)]
    )
    assert any("isolated" in x.message for x in circuit_issues(c))


def test_completeness_gaps_overlap_and_holds():
    c, d = example("parallel")
    d.boxes[0].width -= 1
    r = evaluate(c, d)
    assert r.failed_check == "complete"
    assert r.issues[0].region is not None
    d.boxes[0].width += 2
    assert evaluate(c, d).failed_check == "complete"
    c, d = example("single")
    d.boxes[0].width /= 2
    d.hold_current = False
    assert evaluate(c, d, components=False, values=False, connections=False).passed
    d.hold_current = True
    assert evaluate(c, d).failed_check == "complete"
    d.boxes[0].x = 10
    assert evaluate(c, d).failed_check == "complete"


def test_extra_missing_and_unknown_values():
    c, d = example("parallel")
    d.boxes[1].component = "R3"
    result = evaluate(c, d)
    assert result.failed_check == "components"
    assert {i.components[0] for i in result.issues} == {"R2", "R3"}
    c, d = example("single")
    c.components[0].resistance = None
    d.voltage = 7.25
    assert evaluate(c, d).passed


@pytest.mark.parametrize(
    "difference,passed",
    [(0.0099, True), (0.01, True), (0.0101, False), (-0.0101, False)],
)
def test_absolute_resistance_tolerance(difference, passed):
    c, d = example("single")
    c.components[0].resistance += difference
    assert evaluate(c, d).passed == passed


def test_fractional_voltage_and_all_quantities():
    c, d = example("single")
    d.voltage = 1.25
    d.current = 0.5
    c.components[0].resistance = 2.5
    assert quantities(d.boxes[0], d) == {
        "voltage": 1.25,
        "current": 0.5,
        "resistance": 2.5,
        "power": 0.625,
    }
    assert evaluate(c, d).passed


def test_floating_point_contact_does_not_create_a_phantom_gap():
    c, d = example("series")
    d.boxes[0].y += 1e-12
    d.boxes[0].height -= 1e-12
    assert evaluate(c, d).passed
    d.boxes[0].y += 1e-4
    d.boxes[0].height -= 1e-4
    assert evaluate(c, d).failed_check == "complete"


def test_terminal_orientation_and_bidirectional_connections():
    c, d = example("mixed")
    for w in c.wires:
        for t in (w.a, w.b):
            if t.component == "R2":
                t.end = 3 - t.end
    c.components[1].orientation = 3
    assert evaluate(c, d).passed
    c.wires.append(wire("R1", 1, "R2", 1))
    assert (
        evaluate(c, d, complete=False, components=False, values=False).failed_check
        == "connections"
    )
    c, d = example("series")
    c.wires.pop()
    assert (
        evaluate(c, d, complete=False, components=False, values=False).failed_check
        == "connections"
    )


@pytest.mark.parametrize("flags", list(itertools.product([False, True], repeat=4)))
def test_every_check_combination_computes_its_prerequisites(flags):
    c, d = example("mixed")
    assert evaluate(
        c, d, **dict(zip(["complete", "components", "values", "connections"], flags))
    ).passed


def test_first_failure_and_text_matching():
    c, d = example("single")
    d.boxes = []
    assert evaluate(c, d).failed_check == "complete"
    assert evaluate(c, d, complete=False).failed_check == "components"
    c, d = example("single")
    for answer, passed in [
        ("3", True),
        (" 3 ", True),
        ("03", False),
        ("three", False),
        ("3 ohms", False),
    ]:
        r = analyze(
            AnalysisRequest(
                circuit=c,
                avow=d,
                checks=Checks(text=True),
                answer=answer,
                answers=["3"],
            )
        )
        assert r.passed == passed
    assert (
        analyze(
            AnalysisRequest(circuit=c, avow=d, checks=Checks(text=True), answer="3")
        ).failed_check
        == "text"
    )


def test_model_capacity_and_invalid_references():
    c, d = example("single")
    with pytest.raises(ValidationError):
        Circuit(components=c.components, wires=[wire("missing", 1, "source", 1)])
    with pytest.raises(ValidationError):
        Circuit(components=[component(i, 0, 0) for i in range(10)])
    with pytest.raises(ValidationError):
        Circuit(junctions=[Junction(id=f"J{i}", x=0, y=0) for i in range(16)])
    with pytest.raises(ValidationError):
        Circuit(wires=[wire("source", 1, "source", 2) for _ in range(31)])
    with pytest.raises(ValidationError):
        Tutorial(exercises=[Exercise() for _ in range(31)])
    with pytest.raises(ValidationError):
        AvowBox(component="R1", x=353, y=0, width=2, height=1)
    with pytest.raises(ValidationError):
        AvowDiagram(voltage=float("nan"))


def test_all_eight_authored_solutions():
    project = starter_project()
    assert len(project.tutorial.exercises) == 8
    for e in project.tutorial.exercises:
        req = AnalysisRequest(
            circuit=e.solution_circuit,
            avow=e.solution_avow,
            checks=e.checks,
            answer="3",
            answers=e.answers,
        )
        assert analyze(req).passed, e.label
        assert not circuit_issues(e.solution_circuit)
        assert e.hints and e.question


def test_avow_summary_full_partial_and_empty():
    c, d = example("mixed")
    full = evaluate(c, d)
    assert full.summary is not None
    assert full.summary.x_max == pytest.approx(WIDTH)
    assert full.summary.y_max == pytest.approx(HEIGHT)
    assert full.summary.voltage == pytest.approx(6.0)
    assert full.summary.current == pytest.approx(2.0)
    assert full.summary.resistance == pytest.approx(3.0)
    assert full.summary.power == pytest.approx(12.0)

    c_single, d_single = example("single")
    d_single.hold_voltage = False
    d_single.hold_current = False
    d_single.boxes[0].width = WIDTH / 2
    d_single.boxes[0].height = HEIGHT / 2
    partial = evaluate(c_single, d_single)
    assert partial.passed and partial.summary is not None
    assert partial.summary.x_max == pytest.approx(WIDTH / 2)
    assert partial.summary.y_max == pytest.approx(HEIGHT / 2)
    assert partial.summary.voltage == pytest.approx(3.0)
    assert partial.summary.current == pytest.approx(1.0)
    assert partial.summary.resistance == pytest.approx(3.0)
    assert partial.summary.power == pytest.approx(3.0)

    d_single.boxes = []
    empty = evaluate(c_single, d_single)
    assert not empty.passed and empty.summary is None


def test_all_starter_circuit_layouts_are_orthogonal_and_non_overlapping():
    def terminal_xy(circuit: Circuit, t: Terminal) -> tuple[int, int]:
        if t.component == SOURCE:
            return (18, 24 if t.end == 1 else 264)
        for j in circuit.junctions:
            if j.id == t.component:
                return (48 + j.x * 28, 24 + j.y * 24)
        c = next(c for c in circuit.components if c.id == t.component)
        x, y = 48 + c.x * 28, 24 + c.y * 24
        d = -1 if t.end == 1 else 1
        return (x, y + d * 24) if c.orientation % 2 else (x + d * 28, y)

    project = starter_project()
    assert project.tutorial.exercises[7].circuit.components[0].resistance is None
    circuits = [
        project.circuit,
        *[e.circuit for e in project.tutorial.exercises],
        *[e.solution_circuit for e in project.tutorial.exercises if e.solution_circuit],
    ]
    for c in circuits:
        assert circuit_issues(c) == []
        coords = [(x.x, x.y) for x in [*c.components, *c.junctions]]
        assert len(coords) == len(set(coords)), f"Overlapping grid items: {coords}"
        segments = [(terminal_xy(c, w.a), terminal_xy(c, w.b)) for w in c.wires]
        for (x1, y1), (x2, y2) in segments:
            assert (x1 == x2) ^ (y1 == y2), f"Non-orthogonal wire: {(x1, y1)} -> {(x2, y2)}"
            for comp in c.components:
                cx, cy = 48 + comp.x * 28, 24 + comp.y * 24
                if x1 == x2 == cx:
                    assert not (min(y1, y2) < cy < max(y1, y2))
                if y1 == y2 == cy:
                    assert not (min(x1, x2) < cx < max(x1, x2))
        for i, ((ax1, ay1), (ax2, ay2)) in enumerate(segments):
            for (bx1, by1), (bx2, by2) in segments[i + 1 :]:
                if ay1 == ay2 and bx1 == bx2:
                    assert not (
                        min(ax1, ax2) < bx1 < max(ax1, ax2)
                        and min(by1, by2) < ay1 < max(by1, by2)
                    )
                if ax1 == ax2 and by1 == by2:
                    assert not (
                        min(bx1, bx2) < ax1 < max(bx1, bx2)
                        and min(ay1, ay2) < by1 < max(ay1, ay2)
                    )
