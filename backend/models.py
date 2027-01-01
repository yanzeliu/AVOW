from __future__ import annotations

from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator

WIDTH, HEIGHT = 354.0, 224.0
SOURCE = "source"


def uid() -> str:
    return str(uuid4())


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Component(Model):
    id: str = Field(pattern=r"^R[1-9]$")
    label: str = Field(min_length=1, max_length=16)
    kind: Literal["resistor", "variable", "diode"] = "resistor"
    resistance: float | None = Field(default=None, ge=0.01, le=50)
    x: int = Field(ge=0, le=8)
    y: int = Field(ge=0, le=10)
    orientation: int = Field(default=1, ge=0, le=3)


class Junction(Model):
    id: str = Field(min_length=1, max_length=128)
    x: int = Field(ge=0, le=8)
    y: int = Field(ge=0, le=10)


class Terminal(Model):
    component: str = Field(min_length=1, max_length=128)
    end: Literal[1, 2] = 1


class Wire(Model):
    id: str = Field(default_factory=uid, min_length=1, max_length=128)
    a: Terminal
    b: Terminal


class Circuit(Model):
    components: list[Component] = Field(default_factory=list, max_length=9)
    palette: list[Component] = Field(default_factory=list, max_length=9)
    junctions: list[Junction] = Field(default_factory=list, max_length=15)
    wires: list[Wire] = Field(default_factory=list, max_length=30)
    source_kind: Literal["voltage", "current"] = "voltage"

    @model_validator(mode="after")
    def references(self):
        ids = [x.id for x in [*self.components, *self.junctions]]
        if len(set(ids)) != len(ids) or SOURCE in ids:
            raise ValueError("Circuit identifiers must be unique; 'source' is reserved")
        idle = [x.id for x in self.palette]
        if len(set(idle)) != len(idle) or set(idle) & set(ids) or SOURCE in idle:
            raise ValueError(
                "Palette identifiers must be unique and absent from the circuit"
            )
        if len(self.components) + len(self.palette) > 9:
            raise ValueError("There are nine component slots including the palette")
        if len(ids) + 1 > 25:
            raise ValueError(
                "A circuit supports at most 25 elements including the source"
            )
        junctions = {x.id for x in self.junctions}
        if junctions & {f"R{i}" for i in range(1, 10)}:
            raise ValueError(
                "Junctions cannot use the reserved resistor slot identifiers"
            )
        for wire in self.wires:
            for t in (wire.a, wire.b):
                if t.component not in ids and t.component != SOURCE:
                    raise ValueError(f"Unknown wire endpoint: {t.component}")
                if t.component in junctions and t.end != 1:
                    raise ValueError("Junctions have one terminal")
        if len({w.id for w in self.wires}) != len(self.wires):
            raise ValueError("Wire identifiers must be unique")
        return self


class Constraint(Model):
    kind: Literal["resistance", "voltage", "current", "power"]
    value: float = Field(gt=0)


class AvowBox(Model):
    component: str = Field(pattern=r"^R[1-9]$")
    label: str | None = Field(default=None, max_length=16)
    x: float = Field(ge=0, le=WIDTH)
    y: float = Field(ge=0, le=HEIGHT)
    width: float = Field(gt=0, le=WIDTH)
    height: float = Field(gt=0, le=HEIGHT)
    constraint: Constraint | None = None

    @model_validator(mode="after")
    def bounds(self):
        if self.x + self.width > WIDTH + 1e-6 or self.y + self.height > HEIGHT + 1e-6:
            raise ValueError("AVOW box lies outside the diagram")
        return self


class AvowDiagram(Model):
    boxes: list[AvowBox] = Field(default_factory=list, max_length=9)
    voltage: float = Field(default=1, ge=0.1, le=10)
    current: float = Field(default=1.5, ge=0.1, le=10)
    hold_voltage: bool = False
    hold_current: bool = False

    @model_validator(mode="after")
    def unique(self):
        if len({b.component for b in self.boxes}) != len(self.boxes):
            raise ValueError("Each component has at most one AVOW box")
        return self


class Checks(Model):
    complete: bool = True
    components: bool = True
    values: bool = True
    connections: bool = True
    text: bool = False


class Exercise(Model):
    id: str = Field(default_factory=uid, min_length=1, max_length=128)
    label: str = Field(default="New exercise", max_length=120)
    question: str = Field(
        default="Build an AVOW diagram that matches this circuit.", max_length=2000
    )
    hints: list[Annotated[str, Field(max_length=500)]] = Field(
        default_factory=list, max_length=20
    )
    answers: list[Annotated[str, Field(max_length=100)]] = Field(
        default_factory=list, max_length=20
    )
    checks: Checks = Field(default_factory=Checks)
    feedback: dict[str, str] = Field(default_factory=dict)
    modify_circuit: bool = True
    modify_avow: bool = True
    circuit: Circuit = Field(default_factory=Circuit)
    avow: AvowDiagram = Field(default_factory=AvowDiagram)
    solution_circuit: Circuit | None = None
    solution_avow: AvowDiagram | None = None
    legacy_flags: int | None = None
    legacy_spares: list[int] = Field(
        default_factory=lambda: [0] * 5, min_length=5, max_length=5
    )
    no_cct: bool = False
    no_avow: bool = False

    @field_validator("feedback")
    @classmethod
    def check_feedback(cls, value: dict[str, str]):
        if len(value) > 8:
            raise ValueError("Too many feedback entries")
        for k, v in value.items():
            if len(k) > 32 or len(v) > 1000:
                raise ValueError("Feedback entry exceeds length limit")
        return value


class Tutorial(Model):
    title: str = Field(default="My tutorial", max_length=200)
    description: str = Field(default="", max_length=2000)
    exercises: list[Exercise] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def unique(self):
        if len({x.id for x in self.exercises}) != len(self.exercises):
            raise ValueError("Exercise identifiers must be unique")
        return self


class DisplaySettings(Model):
    resistance: bool = True
    solder: bool = True
    volts: bool = True
    amps: bool = True
    ohms: bool = False
    watts: bool = False
    snap: bool = True


class Project(Model):
    schema_version: Literal[1] = 1
    id: str = Field(default_factory=uid, min_length=1, max_length=128)
    name: str = Field(default="Untitled exploration", max_length=200)
    revision: int = Field(default=0, ge=0)
    circuit: Circuit = Field(default_factory=Circuit)
    avow: AvowDiagram = Field(default_factory=AvowDiagram)
    tutorial: Tutorial = Field(default_factory=Tutorial)
    display: DisplaySettings = Field(default_factory=DisplaySettings)


class Issue(Model):
    check: str
    message: str
    components: list[str] = Field(default_factory=list)
    region: list[float] | None = None


class AvowSummary(Model):
    x_max: float = Field(ge=0, le=WIDTH)
    y_max: float = Field(ge=0, le=HEIGHT)
    voltage: float = Field(ge=0)
    current: float = Field(ge=0)
    resistance: float | None = None
    power: float = Field(ge=0)


class AnalysisResult(Model):
    revision: int
    passed: bool
    failed_check: str | None = None
    issues: list[Issue] = Field(default_factory=list)
    summary: AvowSummary | None = None


class AnalysisRequest(Model):
    revision: int = 0
    circuit: Circuit
    avow: AvowDiagram
    checks: Checks = Field(default_factory=Checks)
    answer: str = Field(default="", max_length=200)
    answers: list[Annotated[str, Field(max_length=100)]] = Field(
        default_factory=list, max_length=20
    )


class ExerciseResult(Model):
    exercise_id: str = Field(max_length=128)
    label: str = Field(max_length=120)
    score: int
    hints: int
    seconds: float
    outcome: Literal["passed", "exhausted", "skipped", "quit"]


class TutorialRun(Model):
    id: str = Field(default_factory=uid, min_length=1, max_length=128)
    project_id: str = Field(min_length=1, max_length=128)
    tutorial: Tutorial
    index: int = 0
    score: int = 10
    hints_shown: int = 0
    started_at: float
    completed: bool = False
    pending_completion: bool = False
    pending_outcome: Literal["passed", "exhausted"] | None = None
    pending_seconds: float = 0
    results: list[ExerciseResult] = Field(default_factory=list)
    circuit: Circuit
    avow: AvowDiagram
    analysis: AnalysisResult | None = None
    event_revision: int = 0


class RunStart(Model):
    project: Project
    index: int = Field(default=0, ge=0)


class RunEvent(Model):
    action: Literal["submit", "hint", "acknowledge", "skip", "quit", "draft"]
    expected_revision: int
    circuit: Circuit | None = None
    avow: AvowDiagram | None = None
    answer: str = Field(default="", max_length=200)
    revision: int = 0
