"""Source-derived geometry and topology checks, independent of presentation."""

from collections import defaultdict

from .models import *


def quantities(box: AvowBox, diagram: AvowDiagram) -> dict[str, float]:
    v = box.height * diagram.voltage / HEIGHT
    i = box.width * diagram.current / WIDTH
    return {"voltage": v, "current": i, "resistance": v / i, "power": v * i}


def nets(circuit: Circuit):
    parent = {}

    def find(t):
        parent.setdefault(t, t)
        if parent[t] != t:
            parent[t] = find(parent[t])
        return parent[t]

    def union(a, b):
        parent[find(a)] = find(b)

    for c in [SOURCE, *[x.id for x in circuit.components]]:
        find((c, 1))
        find((c, 2))
    for j in circuit.junctions:
        find((j.id, 1))
    for w in circuit.wires:
        union((w.a.component, w.a.end), (w.b.component, w.b.end))
    groups = defaultdict(set)
    for t in list(parent):
        groups[find(t)].add(t)
    return find, groups


def circuit_issues(circuit: Circuit) -> list[Issue]:
    find, groups = nets(circuit)
    ids = [SOURCE, *[c.id for c in circuit.components]]
    adjacency = defaultdict(list)
    for cid in ids:
        a, b = find((cid, 1)), find((cid, 2))
        adjacency[a].append((b, cid))
        adjacency[b].append((a, cid))
    issues = []
    for cid in ids:
        a, b = find((cid, 1)), find((cid, 2))
        if a == b:
            issues.append(
                Issue(
                    check="circuit", message=f"{cid} is shorted out.", components=[cid]
                )
            )
            continue
        if len(adjacency[a]) < 2 or len(adjacency[b]) < 2:
            issues.append(
                Issue(
                    check="circuit", message=f"{cid} has a loose end.", components=[cid]
                )
            )
            continue

        def walk(node, seen, used_source):
            if node == b:
                return used_source or cid == SOURCE
            return any(
                walk(other, seen | {other}, used_source or edge == SOURCE)
                for other, edge in adjacency[node]
                if edge != cid and other not in seen
            )

        if not walk(a, {a}, False):
            issues.append(
                Issue(
                    check="circuit",
                    message=f"{cid} is isolated from a source loop.",
                    components=[cid],
                )
            )
    return issues


def grid(diagram: AvowDiagram):
    xs = {0.0}
    ys = {0.0}
    for b in diagram.boxes:
        xs.update((b.x, b.x + b.width))
        ys.update((b.y, b.y + b.height))
    if diagram.hold_current:
        xs.add(WIDTH)
    if diagram.hold_voltage:
        ys.add(HEIGHT)

    def edges(values):
        result = []
        for value in sorted(values):
            if not result or value - result[-1] > 1e-7:
                result.append(value)
        return result

    xs, ys = edges(xs), edges(ys)
    cells = []
    for y0, y1 in zip(ys, ys[1:]):
        row = []
        for x0, x1 in zip(xs, xs[1:]):
            inside = [
                b.component
                for b in diagram.boxes
                if b.x <= (x0 + x1) / 2 < b.x + b.width
                and b.y <= (y0 + y1) / 2 < b.y + b.height
            ]
            row.append(inside)
        cells.append(row)
    return xs, ys, cells


def avow_neighbours(diagram: AvowDiagram):
    """Port GenerateAVOWGrid / FindHorizConnExtent in bottom-up coordinates."""
    xs, ys, cells = grid(diagram)
    result = {}
    if not cells or not cells[0]:
        return {(SOURCE, 1): set(), (SOURCE, 2): set()}

    def labels(row, lo, hi):
        return {c for cell in row[lo:hi] for c in cell}

    result[SOURCE, 1] = labels(cells[-1], 0, len(xs) - 1)
    result[SOURCE, 2] = labels(cells[0], 0, len(xs) - 1)
    for b in diagram.boxes:

        def index(edges, value):
            return min(range(len(edges)), key=lambda i: abs(edges[i] - value))

        left, right = index(xs, b.x), index(xs, b.x + b.width)
        bottom, top = index(ys, b.y), index(ys, b.y + b.height)
        for end, row_index, adjacent in [(1, top, top - 1), (2, bottom - 1, bottom)]:
            if row_index < 0 or row_index >= len(cells):
                result[b.component, end] = {SOURCE} | (
                    labels(cells[adjacent], 0, len(xs) - 1) - {b.component}
                )
                continue
            lo, hi = left, right
            while lo > 0 and cells[row_index][lo - 1] != cells[adjacent][lo - 1]:
                lo -= 1
            while hi < len(xs) - 1 and cells[row_index][hi] != cells[adjacent][hi]:
                hi += 1
            result[b.component, end] = (
                labels(cells[row_index], lo, hi) | labels(cells[adjacent], lo, hi)
            ) - {b.component}
    return result


def avow_summary(
    diagram: AvowDiagram, xs: list[float], ys: list[float]
) -> AvowSummary | None:
    if not diagram.boxes or len(xs) < 2 or len(ys) < 2:
        return None
    x_max = xs[-1]
    y_max = ys[-1]
    voltage = y_max * diagram.voltage / HEIGHT
    current = x_max * diagram.current / WIDTH
    return AvowSummary(
        x_max=x_max,
        y_max=y_max,
        voltage=voltage,
        current=current,
        resistance=(voltage / current) if current > 0 else None,
        power=voltage * current,
    )


def analyze(req: AnalysisRequest) -> AnalysisResult:
    xs, ys, cells = grid(req.avow)
    summary = avow_summary(req.avow, xs, ys)

    def done(check, issues):
        return AnalysisResult(
            revision=req.revision,
            passed=not issues,
            failed_check=check if issues else None,
            issues=issues,
            summary=summary,
        )

    if req.checks.text:
        words = req.answer.split()
        if not req.answers:
            return done(
                "text",
                [
                    Issue(
                        check="text",
                        message="This question has no accepted answers. Ask the author to configure it.",
                    )
                ],
            )
        if len(words) != 1 or words[0] not in req.answers:
            return done(
                "text",
                [
                    Issue(
                        check="text",
                        message="Your answer is incorrect. Enter one word or number.",
                    )
                ],
            )
    if req.checks.complete:
        issues = [
            Issue(
                check="complete",
                message="Fill the rectangle without gaps or overlapping boxes; touch both axes and held boundaries.",
                components=cell,
                region=[xs[x], ys[y], xs[x + 1] - xs[x], ys[y + 1] - ys[y]],
            )
            for y, row in enumerate(cells)
            for x, cell in enumerate(row)
            if len(cell) != 1
        ]
        if not req.avow.boxes or not cells or not cells[0]:
            issues = [
                Issue(
                    check="complete",
                    message="Add an AVOW box to build a complete rectangle.",
                )
            ]
        if issues:
            return done("complete", issues)
    components = {c.id: c for c in req.circuit.components}
    boxes = {b.component: b for b in req.avow.boxes}
    if req.checks.components:
        missing, extra = (
            components.keys() - boxes.keys(),
            boxes.keys() - components.keys(),
        )
        issues = [
            Issue(
                check="components", message=f"Missing AVOW box for {c}.", components=[c]
            )
            for c in sorted(missing)
        ]
        issues += [
            Issue(
                check="components", message=f"Extra AVOW box for {c}.", components=[c]
            )
            for c in sorted(extra)
        ]
        if issues:
            return done("components", issues)
    if req.checks.values:
        issues = []
        for cid, c in components.items():
            if cid not in boxes or c.resistance is None:
                continue
            b = boxes[cid]
            r = (
                b.constraint.value
                if b.constraint and b.constraint.kind == "resistance"
                else quantities(b, req.avow)["resistance"]
            )
            if abs(c.resistance - r) > 0.01 + 1e-10:
                issues.append(
                    Issue(
                        check="values",
                        message=f"{cid}: expected {c.resistance:g} Ω, diagram gives {r:.3f} Ω.",
                        components=[cid],
                    )
                )
        if issues:
            return done("values", issues)
    if req.checks.connections:
        find, groups = nets(req.circuit)
        neighbours = avow_neighbours(req.avow)
        junction_ids = {j.id for j in req.circuit.junctions}

        def actual(cid, end):
            return {
                c
                for c, _ in groups[find((cid, end))]
                if c != cid and c not in junction_ids
            }

        issues = []
        for cid in [SOURCE, *components]:
            wanted = [neighbours.get((cid, e), set()) for e in (1, 2)]
            options = [(1, 2)] if cid == SOURCE else [(1, 2), (2, 1)]
            delta = min(
                [
                    sum(len(actual(cid, e) ^ wanted[i]) for i, e in enumerate(order))
                    for order in options
                ]
            )
            if delta:
                issues.append(
                    Issue(
                        check="connections",
                        message=f"Connections around {cid} do not match its AVOW box arrangement.",
                        components=[cid],
                    )
                )
        if issues:
            return done("connections", issues)
    return done(None, [])
