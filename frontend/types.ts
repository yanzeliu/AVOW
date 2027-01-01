import type { components } from "./api-types";
type S = components["schemas"];
export type Component = Required<S["Component"]>;
export type Circuit = Required<
  Omit<S["Circuit"], "components" | "palette" | "wires" | "junctions">
> & {
  components: Component[];
  palette: Component[];
  wires: Required<S["Wire"]>[];
  junctions: S["Junction"][];
};
export type Box = Required<S["AvowBox"]>;
export type Diagram = Required<Omit<S["AvowDiagram"], "boxes">> & {
  boxes: Box[];
};
export type Checks = Required<S["Checks"]>;
export type Display = Required<S["DisplaySettings"]>;
export type Exercise = Required<
  Omit<
    S["Exercise"],
    "circuit" | "avow" | "checks" | "solution_circuit" | "solution_avow"
  >
> & {
  circuit: Circuit;
  avow: Diagram;
  checks: Checks;
  solution_circuit: Circuit | null;
  solution_avow: Diagram | null;
};
export type Tutorial = Required<Omit<S["Tutorial"], "exercises">> & {
  exercises: Exercise[];
};
export type Project = Required<
  Omit<S["Project"], "circuit" | "avow" | "tutorial" | "display">
> & { circuit: Circuit; avow: Diagram; tutorial: Tutorial; display: Display };
export type AvowSummary = S["AvowSummary"];
export type Analysis = Omit<Required<S["AnalysisResult"]>, "summary"> & {
  summary?: AvowSummary | null;
};
export type Run = Required<
  Omit<S["TutorialRun"], "circuit" | "avow" | "tutorial" | "analysis">
> & {
  circuit: Circuit;
  avow: Diagram;
  tutorial: Tutorial;
  analysis: Analysis | null;
};
export type Terminal = S["Terminal"];
export type Constraint = S["Constraint"];

export const W = 354,
  H = 224;
export const checks: Checks = {
  complete: true,
  components: true,
  values: true,
  connections: true,
  text: false,
};
export const emptyCircuit = (): Circuit => ({
  components: [],
  palette: [],
  junctions: [],
  wires: [],
  source_kind: "voltage",
});
export const emptyDiagram = (): Diagram => ({
  boxes: [],
  voltage: 1,
  current: 1.5,
  hold_voltage: false,
  hold_current: false,
});
export const blankProject = (): Project => ({
  id: crypto.randomUUID(),
  schema_version: 1,
  name: "Untitled exploration",
  revision: 0,
  circuit: emptyCircuit(),
  avow: emptyDiagram(),
  tutorial: { title: "My tutorial", description: "", exercises: [] },
  display: {
    resistance: true,
    solder: true,
    volts: true,
    amps: true,
    ohms: false,
    watts: false,
    snap: true,
  },
});
export const blankExercise = (): Exercise => ({
  id: crypto.randomUUID(),
  label: "New exercise",
  question: "Build an AVOW diagram that matches this circuit.",
  hints: [],
  answers: [],
  checks: { ...checks },
  feedback: {},
  modify_circuit: true,
  modify_avow: true,
  circuit: emptyCircuit(),
  avow: emptyDiagram(),
  solution_circuit: null,
  solution_avow: null,
  legacy_flags: null,
  legacy_spares: [0, 0, 0, 0, 0],
  no_cct: false,
  no_avow: false,
});
