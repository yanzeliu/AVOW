"""Eight new lessons, with source-derived rules and independently checked solutions."""

from .models import *


def component(i, x, y, resistance=None, kind="resistor"):
    return Component(
        id=f"R{i}", label=f"R{i}", x=x, y=y, resistance=resistance, kind=kind
    )


def junction(i, x, y):
    return Junction(id=f"J{i}", x=x, y=y)


def wire(a, ea, b, eb):
    return Wire(a=Terminal(component=a, end=ea), b=Terminal(component=b, end=eb))


def example(topology="single", unknown=False):
    if topology == "series":
        circuit = Circuit(
            components=[component(1, 4, 3), component(2, 4, 7)],
            junctions=[junction(11, 4, 0), junction(12, 4, 10)],
            wires=[
                wire(SOURCE, 1, "J11", 1),
                wire("J11", 1, "R1", 1),
                wire("R1", 2, "R2", 1),
                wire("R2", 2, "J12", 1),
                wire("J12", 1, SOURCE, 2),
            ],
        )
        boxes = [
            AvowBox(component="R1", x=0, y=112, width=WIDTH, height=112),
            AvowBox(component="R2", x=0, y=0, width=WIDTH, height=112),
        ]
    elif topology == "parallel":
        circuit = Circuit(
            components=[component(1, 3, 5), component(2, 6, 5)],
            junctions=[
                junction(11, 3, 0),
                junction(12, 6, 0),
                junction(13, 3, 10),
                junction(14, 6, 10),
            ],
            wires=[
                wire(SOURCE, 1, "J11", 1),
                wire("J11", 1, "J12", 1),
                wire("J11", 1, "R1", 1),
                wire("J12", 1, "R2", 1),
                wire("R1", 2, "J13", 1),
                wire("R2", 2, "J14", 1),
                wire("J13", 1, "J14", 1),
                wire("J13", 1, SOURCE, 2),
            ],
        )
        boxes = [
            AvowBox(component="R1", x=0, y=0, width=177, height=HEIGHT),
            AvowBox(component="R2", x=177, y=0, width=177, height=HEIGHT),
        ]
    elif topology == "mixed":
        circuit = Circuit(
            components=[
                component(1, 4, 2),
                component(2, 2, 7),
                component(3, 6, 7),
            ],
            junctions=[
                junction(11, 4, 0),
                junction(12, 2, 4),
                junction(13, 4, 4),
                junction(14, 6, 4),
                junction(15, 2, 10),
                junction(16, 6, 10),
            ],
            wires=[
                wire(SOURCE, 1, "J11", 1),
                wire("J11", 1, "R1", 1),
                wire("R1", 2, "J13", 1),
                wire("J13", 1, "J12", 1),
                wire("J13", 1, "J14", 1),
                wire("J12", 1, "R2", 1),
                wire("J14", 1, "R3", 1),
                wire("R2", 2, "J15", 1),
                wire("R3", 2, "J16", 1),
                wire("J15", 1, "J16", 1),
                wire("J15", 1, SOURCE, 2),
            ],
        )
        boxes = [
            AvowBox(component="R1", x=0, y=112, width=WIDTH, height=112),
            AvowBox(component="R2", x=0, y=0, width=177, height=112),
            AvowBox(component="R3", x=177, y=0, width=177, height=112),
        ]
    else:
        circuit = Circuit(
            components=[component(1, 4, 5)],
            junctions=[junction(11, 4, 0), junction(12, 4, 10)],
            wires=[
                wire(SOURCE, 1, "J11", 1),
                wire("J11", 1, "R1", 1),
                wire("R1", 2, "J12", 1),
                wire("J12", 1, SOURCE, 2),
            ],
        )
        boxes = [
            AvowBox(component="R1", x=0, y=0, width=WIDTH, height=HEIGHT),
        ]
    diagram = AvowDiagram(
        boxes=boxes, voltage=6, current=2, hold_voltage=True, hold_current=True
    )
    from .domain import quantities

    if not unknown:
        for c, b in zip(circuit.components, boxes):
            c.resistance = quantities(b, diagram)["resistance"]
    return circuit, diagram


def starter_project():
    definitions = [
        (
            "A box tells a story",
            "single",
            "Build a box for R1. Its height shows 6 V and its width shows 2 A. Fill the held boundaries.",
            [
                "Drag R1 from the AVOW palette.",
                "Use Fill bounds, or resize the box to both held boundaries.",
            ],
        ),
        (
            "Share the voltage",
            "series",
            "Represent two equal resistors in series. Both carry the same current; each receives half the voltage.",
            [
                "Series boxes stack vertically.",
                "Each box occupies the full width and half the height.",
            ],
        ),
        (
            "Share the current",
            "parallel",
            "Represent two equal resistors in parallel. Both receive the same voltage; each carries half the current.",
            [
                "Parallel boxes sit side by side.",
                "Each box occupies half the width and the full height.",
            ],
        ),
        (
            "One circuit, two patterns",
            "mixed",
            "R1 is in series with the parallel pair R2 and R3. Build the matching diagram.",
            ["Place R1 across the top half.", "Place R2 and R3 side by side below it."],
        ),
        (
            "A different source",
            "single",
            "Switch the circuit to a constant-current source, then construct its AVOW diagram. The representation rules remain the same.",
            [
                "Select Current in the source controls.",
                "Fill the held voltage and current boundaries.",
            ],
        ),
        (
            "Hold a property",
            "single",
            "Set R1’s AVOW power constraint to 12 W. Build its full rectangle: 6 V times 2 A = 12 W.",
            [
                "Add R1, then choose Power in the property panel.",
                "Set 12 W and use Fill bounds. The area stays fixed when resized.",
            ],
        ),
        (
            "Find the inconsistency",
            "parallel",
            "This AVOW diagram has a gap. Repair the geometry so both boxes fill the rectangle and match the circuit.",
            [
                "Look for the strip between the boxes.",
                "R1 needs half the full width, 177 logical units.",
            ],
        ),
        (
            "Read the resistance",
            "single",
            "A resistor has 6 V across it and carries 2 A. What is its resistance in ohms? Enter one number.",
            ["Ohm’s law is R = V / I.", "Divide 6 by 2."],
        ),
    ]
    exercises = []
    for i, (label, topology, question, hints) in enumerate(definitions):
        circuit, solution = example(topology, unknown=(i == 7))
        start = solution.model_copy(deep=True)
        if i < 6:
            start.boxes = []
        if i == 6:
            start.boxes[0].width = 147
        if i == 4:
            circuit.source_kind = "voltage"
        if i == 5:
            solution.boxes[0].constraint = Constraint(kind="power", value=12)
        solution_circuit = circuit.model_copy(deep=True)
        if i == 4:
            solution_circuit.source_kind = "current"
        exercises.append(
            Exercise(
                id=f"starter-{i + 1}",
                label=label,
                question=question,
                hints=hints,
                circuit=circuit,
                avow=start,
                solution_circuit=solution_circuit,
                solution_avow=solution,
                modify_circuit=(i == 4),
                modify_avow=(i != 7),
                answers=["3"] if i == 7 else [],
                checks=Checks(
                    complete=i != 7,
                    components=i != 7,
                    values=i != 7,
                    connections=i != 7,
                    text=i == 7,
                ),
            )
        )
    circuit, diagram = example("mixed")
    return Project(
        id="starter",
        name="Circuit learning studio",
        circuit=circuit,
        avow=diagram,
        tutorial=Tutorial(
            title="The AVOW essentials",
            description="Eight newly authored exercises based on the AVOW manual. These are not the original lesson collection.",
            exercises=exercises,
        ),
    )
