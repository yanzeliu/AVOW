import { describe, it, expect } from "vitest";
import {
  addComponent,
  axisGrid,
  defaultBoxSize,
  fitBox,
  handlesFor,
  moveBox,
  moveComponent,
  overlaps,
  quantities,
  removeElement,
  resizeBox,
  scaleDiagram,
  snapCoordinate,
  tapWire,
  terminalPoint,
  wouldShort,
} from "./geometry";
import {
  W,
  H,
  emptyDiagram,
  emptyCircuit,
  type Box,
  type Diagram,
  type Circuit,
} from "./types";

const box = (overrides: Partial<Box> = {}): Box => ({
  component: "R1",
  label: null,
  x: 0,
  y: 0,
  width: 100,
  height: 80,
  constraint: null,
  ...overrides,
});
const diagram = (boxes: Box[] = []): Diagram => ({
  ...emptyDiagram(),
  voltage: 6,
  current: 2,
  boxes,
});

describe("physical geometry", () => {
  it.each(["voltage", "current", "resistance", "power"] as const)(
    "preserves %s during fitting and scale changes",
    (kind) => {
      const value = { voltage: 2, current: 0.5, resistance: 3, power: 2 }[kind];
      const b = box({ constraint: { kind, value } }),
        d = diagram();
      const fit = fitBox(b, d, true)!;
      expect(quantities(fit, d)[kind]).toBeCloseTo(value, 9);
      const scaled = scaleDiagram({ ...d, boxes: [fit] }, 3, 1.5);
      expect(quantities(scaled.boxes[0], scaled)[kind]).toBeCloseTo(value, 9);
      expect(scaled.boxes[0].x + scaled.boxes[0].width).toBeLessThanOrEqual(W);
    },
  );
  it("allows the original minimum power without forcing a three-unit box height", () => {
    const d = diagram();
    const b = fitBox(
      box({ constraint: { kind: "power", value: 0.01 } }),
      d,
      true,
    )!;
    expect(b.height).toBeGreaterThan(0);
    expect(quantities(b, d).power).toBeCloseTo(0.01, 10);
  });
  it("retains fractional voltage", () => {
    const d = { ...diagram(), voltage: 1.25, current: 0.5 };
    expect(quantities(box({ width: W, height: H }), d)).toEqual({
      voltage: 1.25,
      current: 0.5,
      resistance: 2.5,
      power: 0.625,
    });
  });
  it("rejects impossible power instead of silently releasing the hold", () => {
    expect(
      fitBox(box({ constraint: { kind: "power", value: 13 } }), diagram()),
    ).toBeNull();
    expect(() =>
      scaleDiagram(
        diagram([box({ constraint: { kind: "power", value: 12 } })]),
        1,
        1,
      ),
    ).toThrow();
  });
  it("fits against an obstacle and prevents overlap", () => {
    const other = box({ component: "R2", x: 150, width: 100, height: H });
    const d = diagram([other]);
    const fit = fitBox(box({ x: 130, width: 80 }), d)!;
    expect(fit).not.toBeNull();
    expect(overlaps(fit, other)).toBe(false);
    expect(fit.x).toBe(70);
  });
  it("shrinks a free box against a collision when there is no translation that fits", () => {
    const other = box({ component: "R2", x: 177, width: 177, height: H });
    const fitted = fitBox(
      box({ width: W, height: H }),
      diagram([other]),
      true,
    )!;
    expect(fitted.width).toBe(177);
    expect(overlaps(fitted, other)).toBe(false);
  });
  it.each(["voltage", "current", "resistance", "power"] as const)(
    "fits around collisions while retaining held %s",
    (kind) => {
      const side = kind === "voltage" || kind === "power";
      const other = box({
        component: "R2",
        x: side ? 177 : 0,
        y: side ? 0 : 112,
        width: side ? 177 : W,
        height: side ? H : 112,
      });
      const value = { voltage: 6, current: 2, resistance: 3, power: 6 }[kind];
      const d = diagram([other]);
      const fit = fitBox(
        box({ width: W, height: H, constraint: { kind, value } }),
        d,
        true,
      )!;
      expect(fit).not.toBeNull();
      expect(overlaps(fit, other)).toBe(false);
      expect(quantities(fit, d)[kind]).toBeCloseTo(value, 8);
    },
  );
  it("clamps movement inside logical bounds and retains dimensions", () => {
    const fitted = fitBox(box({ x: 1000, y: -50 }), diagram())!;
    expect(fitted.x).toBe(W - 100);
    expect(fitted.y).toBe(0);
    expect(fitted.width).toBe(100);
  });
});

describe("circuit graph editing", () => {
  const circuit = (): Circuit => {
    const c = addComponent(emptyCircuit(), "R1");
    c.wires = [
      {
        id: "w1",
        a: { component: "source", end: 1 },
        b: { component: "R1", end: 1 },
      },
      {
        id: "w2",
        a: { component: "R1", end: 2 },
        b: { component: "source", end: 2 },
      },
    ];
    return c;
  };
  it("keeps terminal references when moving and rotating", () => {
    const old = circuit(),
      moved = moveComponent(old, "R1", 3.7, 5.2);
    moved.components[0].orientation = 0;
    expect(moved.wires).toEqual(old.wires);
    expect(moved.components[0].x).toBe(4);
    const a = terminalPoint(moved, { component: "R1", end: 1 }),
      b = terminalPoint(moved, { component: "R1", end: 2 });
    expect(a[0]).toBeLessThan(b[0]);
    expect(a[1]).toBe(b[1]);
  });
  it("refuses occupied locations", () => {
    const c = addComponent(circuit(), "R2");
    expect(moveComponent(c, "R1", c.components[1].x, c.components[1].y)).toBe(
      c,
    );
  });
  it("returns a component with its properties to the palette and removes its wires", () => {
    const c = circuit();
    c.components[0].resistance = 7.5;
    c.components[0].kind = "diode";
    c.components[0].label = "D1";
    const removed = removeElement(c, "R1");
    expect(removed.wires).toHaveLength(0);
    expect(removed.components).toHaveLength(0);
    const restored = addComponent(removed, "R1");
    expect(restored.components[0].resistance).toBe(7.5);
    expect(restored.components[0].kind).toBe("diode");
  });
  it("reconnects the ends of a deleted two-wire junction", () => {
    const c = circuit();
    c.junctions = [{ id: "J1", x: 1, y: 1 }];
    c.wires = [
      {
        id: "a",
        a: { component: "source", end: 1 },
        b: { component: "J1", end: 1 },
      },
      {
        id: "b",
        a: { component: "J1", end: 1 },
        b: { component: "R1", end: 1 },
      },
      c.wires[1],
    ];
    const removed = removeElement(c, "J1");
    expect(removed.junctions).toHaveLength(0);
    expect(removed.wires).toHaveLength(2);
    expect(removed.wires[1].a).toEqual({ component: "source", end: 1 });
    expect(removed.wires[1].b).toEqual({ component: "R1", end: 1 });
  });
  it("deleting a branching junction separates its net", () => {
    const c = circuit();
    c.junctions = [{ id: "J1", x: 1, y: 1 }];
    c.wires = [
      ...c.wires,
      {
        id: "a",
        a: { component: "source", end: 1 },
        b: { component: "J1", end: 1 },
      },
      {
        id: "b",
        a: { component: "J1", end: 1 },
        b: { component: "R1", end: 1 },
      },
      {
        id: "c",
        a: { component: "J1", end: 1 },
        b: { component: "R1", end: 2 },
      },
    ];
    expect(removeElement(c, "J1").wires).toHaveLength(2);
  });
  it("detects direct, source, and indirect short circuits before wiring", () => {
    const c = addComponent(circuit(), "R2");
    expect(
      wouldShort(c, { component: "R1", end: 1 }, { component: "R1", end: 2 }),
    ).toEqual(["source", "R1"]);
    expect(
      wouldShort(
        c,
        { component: "source", end: 1 },
        { component: "source", end: 2 },
      ),
    ).toEqual(["source", "R1"]);
    expect(
      wouldShort(c, { component: "R2", end: 1 }, { component: "source", end: 1 }),
    ).toEqual([]);
    const series: Circuit = {
      ...c,
      wires: [
        {
          id: "w1",
          a: { component: "source", end: 1 },
          b: { component: "R1", end: 1 },
        },
        {
          id: "w2",
          a: { component: "R1", end: 2 },
          b: { component: "R2", end: 1 },
        },
        {
          id: "w3",
          a: { component: "R2", end: 2 },
          b: { component: "source", end: 2 },
        },
      ],
    };
    expect(
      wouldShort(
        series,
        { component: "source", end: 1 },
        { component: "R2", end: 1 },
      ),
    ).toEqual(["R1"]);
  });
  it("splits an existing wire with a junction when tapping, and blocks shorting taps", () => {
    const c = addComponent(circuit(), "R2");
    const tapped = tapWire(c, { component: "R2", end: 1 }, "w1", 2, 1);
    expect("circuit" in tapped).toBe(true);
    if ("circuit" in tapped) {
      expect(tapped.circuit.junctions).toHaveLength(1);
      expect(tapped.circuit.wires).toHaveLength(4);
      expect(
        tapped.circuit.wires.some(
          (w) =>
            w.a.component === "R2" && w.b.component === tapped.junctionId,
        ),
      ).toBe(true);
    }
    const shorted = tapWire(c, { component: "R1", end: 2 }, "w1", 2, 1);
    expect("error" in shorted && shorted.shorted).toContain("R1");
  });
});

describe("constraint handles and anchored resizing", () => {
  it("returns constraint-specific resize handles matching AVOW 1.0", () => {
    expect(handlesFor(box())).toEqual([
      "sw",
      "se",
      "nw",
      "ne",
      "w",
      "e",
      "n",
      "s",
    ]);
    expect(
      handlesFor(box({ constraint: { kind: "resistance", value: 3 } })),
    ).toEqual(["sw", "ne"]);
    expect(
      handlesFor(box({ constraint: { kind: "voltage", value: 2 } })),
    ).toEqual(["w", "e"]);
    expect(
      handlesFor(box({ constraint: { kind: "current", value: 1 } })),
    ).toEqual(["n", "s"]);
    expect(
      handlesFor(box({ constraint: { kind: "power", value: 2 } })),
    ).toEqual(["sw", "se", "nw", "ne"]);
  });
  it("keeps opposite corner anchored when dragging sw on fixed resistance and power", () => {
    const d = diagram();
    const rb = fitBox(
      box({
        x: 100,
        y: 60,
        width: 100,
        height: 80,
        constraint: { kind: "resistance", value: 3 },
      }),
      d,
      true,
    )!;
    const right = rb.x + rb.width;
    const top = rb.y + rb.height;
    const resizedR = resizeBox(rb, d, "sw", 20, 10)!;
    expect(resizedR.x + resizedR.width).toBeCloseTo(right, 6);
    expect(resizedR.y + resizedR.height).toBeCloseTo(top, 6);
    expect(quantities(resizedR, d).resistance).toBeCloseTo(3, 6);

    const pb = fitBox(
      box({
        x: 100,
        y: 60,
        width: 120,
        height: 80,
        constraint: { kind: "power", value: 2 },
      }),
      d,
      true,
    )!;
    const pRight = pb.x + pb.width;
    const pTop = pb.y + pb.height;
    const resizedP = resizeBox(pb, d, "sw", 20, 5)!;
    expect(resizedP.x + resizedP.width).toBeCloseTo(pRight, 6);
    expect(resizedP.y + resizedP.height).toBeCloseTo(pTop, 6);
    expect(quantities(resizedP, d).power).toBeCloseTo(2, 6);
  });
});

describe("electrical grid and magnetic snapping", () => {
  it("computes clean minor steps and major ticks across axis scales", () => {
    expect(axisGrid(6).step).toBe(0.5);
    expect(axisGrid(6).majorTicks).toEqual([1, 2, 3, 4, 5, 6]);
    expect(axisGrid(2).step).toBe(0.1);
    expect(axisGrid(2).majorTicks).toEqual([0.5, 1, 1.5, 2]);
    expect(axisGrid(1.5).majorTicks).toEqual([0.5, 1, 1.5]);
    expect(axisGrid(10).step).toBe(0.5);
    expect(axisGrid(10).majorTicks).toEqual([2, 4, 6, 8, 10]);
  });
  it("creates round default box dimensions and snaps resize to exact 3 V and 1 A", () => {
    const d = diagram();
    const def = defaultBoxSize(d);
    const dq = quantities(box({ width: def.width, height: def.height }), d);
    expect(dq.voltage).toBeCloseTo(2, 6);
    expect(dq.current).toBeCloseTo(0.5, 6);

    const start = box({ x: 0, y: 0, width: 60, height: 60 });
    // Drag near 3 V (112) and 1 A (177) with slight imprecision; snap hits exact values.
    const resized = resizeBox(start, d, "ne", 114, 50, true)!;
    expect(resized.width).toBeCloseTo(177, 6);
    expect(resized.height).toBeCloseTo(112, 6);
    const q = quantities(resized, d);
    expect(q.voltage).toBeCloseTo(3, 6);
    expect(q.current).toBeCloseTo(1, 6);
  });
  it("magnetically aligns moving boxes flush to neighboring edges without gaps", () => {
    const left = box({ component: "R2", x: 0, y: 0, width: 177, height: H });
    const d = diagram([left]);
    const candidate = box({ component: "R1", x: 185, y: 0, width: 177, height: H });
    const moved = moveBox(candidate, d, -4, 0, true)!;
    expect(moved.x).toBeCloseTo(177, 6);
    expect(overlaps(moved, left)).toBe(false);
    expect(snapCoordinate(173, W, 2, [177])).toBe(177);
  });
});
