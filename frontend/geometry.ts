import {
  W,
  H,
  type Box,
  type Circuit,
  type Component,
  type Diagram,
  type Terminal,
} from "./types";
export const clamp = (n: number, a: number, b: number) =>
  Math.min(b, Math.max(a, n));
export function quantities(b: Box, d: Diagram) {
  const voltage = (b.height * d.voltage) / H,
    current = (b.width * d.current) / W;
  return {
    voltage,
    current,
    resistance: voltage / current,
    power: voltage * current,
  };
}
export function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.width - 1e-7 &&
    a.x + a.width > b.x + 1e-7 &&
    a.y < b.y + b.height - 1e-7 &&
    a.y + a.height > b.y + 1e-7
  );
}
export function fitBox(
  candidate: Box,
  diagram: Diagram,
  resize = false,
): Box | null {
  let b = { ...candidate };
  const c = b.constraint;
  if (c) {
    if (c.kind === "voltage") b.height = (c.value * H) / diagram.voltage;
    if (c.kind === "current") b.width = (c.value * W) / diagram.current;
    if (c.kind === "resistance")
      b.height =
        (b.width * c.value * H * diagram.current) / (W * diagram.voltage);
    if (c.kind === "power")
      b.height =
        (c.value * W * H) / (b.width * diagram.voltage * diagram.current);
  }
  if (!Number.isFinite(b.width + b.height) || b.width <= 0 || b.height <= 0)
    return null;
  if (b.width > W || b.height > H) {
    if (c?.kind === "resistance") {
      const scale = Math.min(1, W / b.width, H / b.height);
      b.width *= scale;
      b.height *= scale;
    } else if (c?.kind === "power") {
      const area = (c.value * W * H) / (diagram.voltage * diagram.current);
      b.width = Math.min(W, Math.max(b.width, area / H));
      b.height = area / b.width;
    } else if (c?.kind === "voltage" && b.height <= H)
      b.width = Math.min(W, b.width);
    else if (c?.kind === "current" && b.width <= W)
      b.height = Math.min(H, b.height);
    else if (!c) {
      b.width = Math.min(W, b.width);
      b.height = Math.min(H, b.height);
    } else return null;
  }
  if (b.width > W || b.height > H || b.width <= 0 || b.height <= 0) return null;
  b.x = clamp(b.x, 0, W - b.width);
  b.y = clamp(b.y, 0, H - b.height);
  const others = diagram.boxes.filter((o) => o.component !== b.component);
  if (others.every((o) => !overlaps(b, o))) return b;
  // Try translating the intact constrained box against available edges first.
  const xs = [
    b.x,
    0,
    W - b.width,
    ...others.flatMap((o) => [o.x - b.width, o.x + o.width]),
  ];
  const ys = [
    b.y,
    0,
    H - b.height,
    ...others.flatMap((o) => [o.y - b.height, o.y + o.height]),
  ];
  const options = xs
    .flatMap((x) => ys.map((y) => ({ ...b, x, y })))
    .filter(
      (o) =>
        o.x >= 0 &&
        o.y >= 0 &&
        o.x + o.width <= W + 1e-7 &&
        o.y + o.height <= H + 1e-7 &&
        others.every((t) => !overlaps(o, t)),
    );
  options.sort(
    (a, z) =>
      Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(z.x - b.x, z.y - b.y),
  );
  if (options.length) return options[0];
  if (resize || c) {
    // Search spaces bounded by obstacle edges. Fit the held physical property
    // inside each space, then choose the smallest change from the user's drag.
    const fitted: Box[] = [];
    for (const x of [b.x, 0, ...others.map((o) => o.x + o.width)])
      for (const y of [b.y, 0, ...others.map((o) => o.y + o.height)])
        for (const right of [W, ...others.map((o) => o.x)])
          for (const top of [H, ...others.map((o) => o.y)]) {
            const maxWidth = right - x,
              maxHeight = top - y;
            if (maxWidth <= 0 || maxHeight <= 0) continue;
            let width = b.width,
              height = b.height;
            if (c?.kind === "resistance") {
              const ratio = b.height / b.width;
              width = Math.min(width, maxWidth, maxHeight / ratio);
              height = width * ratio;
            } else if (c?.kind === "power") {
              const area =
                (c.value * W * H) / (diagram.voltage * diagram.current);
              width = clamp(width, area / maxHeight, maxWidth);
              height = area / width;
            } else if (c?.kind === "voltage") width = Math.min(width, maxWidth);
            else if (c?.kind === "current")
              height = Math.min(height, maxHeight);
            else {
              width = Math.min(width, maxWidth);
              height = Math.min(height, maxHeight);
            }
            const o = { ...b, x, y, width, height };
            if (
              width > 0 &&
              height > 0 &&
              width <= maxWidth + 1e-7 &&
              height <= maxHeight + 1e-7 &&
              others.every((t) => !overlaps(o, t))
            )
              fitted.push(o);
          }
    const cost = (o: Box) =>
      Math.hypot(o.x - b.x, o.y - b.y) +
      Math.abs(o.width - b.width) +
      Math.abs(o.height - b.height);
    fitted.sort((a, z) => cost(a) - cost(z));
    if (fitted.length) return fitted[0];
  }
  return null;
}
export function axisGrid(max: number): {
  step: number;
  majorStep: number;
  minorTicks: number[];
  majorTicks: number[];
} {
  const step =
    max <= 0.5 ? 0.05 : max <= 2 ? 0.1 : max <= 5 ? 0.25 : 0.5;
  const majorStep =
    max <= 0.5 ? 0.1 : max <= 1 ? 0.2 : max <= 2.5 ? 0.5 : max <= 6 ? 1 : 2;
  const round = (n: number) => Number(n.toFixed(6));
  const minorTicks: number[] = [];
  for (let k = 1; k * step < max - 1e-6; k++) minorTicks.push(round(k * step));
  const majorTicks: number[] = [];
  for (let k = 1; k * majorStep < max - majorStep * 0.35; k++)
    majorTicks.push(round(k * majorStep));
  majorTicks.push(round(max));
  return { step, majorStep, minorTicks, majorTicks };
}
export function snapCoordinate(
  value: number,
  extent: number,
  max: number,
  magnetic: number[] = [],
): number {
  const clamped = clamp(value, 0, extent);
  const targets = [0, extent / 2, extent, ...magnetic];
  let bestTarget: number | null = null;
  let bestDist = 7;
  for (const t of targets) {
    const dist = Math.abs(clamped - t);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = t;
    }
  }
  if (bestTarget !== null) return clamp(bestTarget, 0, extent);
  const stepPx = (axisGrid(max).step * extent) / max;
  return clamp(Math.round(clamped / stepPx) * stepPx, 0, extent);
}
export function defaultBoxSize(diagram: Diagram): {
  width: number;
  height: number;
} {
  const pick = (max: number) => {
    const { step, majorStep } = axisGrid(max);
    const unit = majorStep <= max / 2 + 1e-6 ? majorStep : step;
    const raw = Math.round(max / 3 / unit) * unit;
    return clamp(raw || unit, step, max / 2);
  };
  return {
    width: (pick(diagram.current) * W) / diagram.current,
    height: (pick(diagram.voltage) * H) / diagram.voltage,
  };
}
export function moveBox(
  box: Box,
  diagram: Diagram,
  dx: number,
  dy: number,
  snap = false,
): Box | null {
  let x = box.x + dx;
  let y = box.y + dy;
  if (snap) {
    const others = diagram.boxes.filter((o) => o.component !== box.component);
    const magX = others.flatMap((o) => [o.x, o.x + o.width]);
    const magY = others.flatMap((o) => [o.y, o.y + o.height]);
    const pickEdge = (
      start: number,
      size: number,
      extent: number,
      max: number,
      mag: number[],
    ) => {
      const byStart = clamp(
        snapCoordinate(start, extent, max, mag),
        0,
        extent - size,
      );
      const byEnd = clamp(
        snapCoordinate(start + size, extent, max, mag) - size,
        0,
        extent - size,
      );
      return Math.abs(byEnd - start) < Math.abs(byStart - start)
        ? byEnd
        : byStart;
    };
    x = pickEdge(x, box.width, W, diagram.current, magX);
    y = pickEdge(y, box.height, H, diagram.voltage, magY);
  }
  return fitBox({ ...box, x, y }, diagram, false);
}
export function handlesFor(box: Box): readonly string[] {
  switch (box.constraint?.kind) {
    case "resistance":
      return ["sw", "ne"];
    case "voltage":
      return ["w", "e"];
    case "current":
      return ["n", "s"];
    case "power":
      return ["sw", "se", "nw", "ne"];
    default:
      return ["sw", "se", "nw", "ne", "w", "e", "n", "s"];
  }
}
export function resizeBox(
  box: Box,
  diagram: Diagram,
  handle: string,
  dx: number,
  dy: number,
  snap = false,
): Box | null {
  const origRight = box.x + box.width;
  const origTop = box.y + box.height;
  let left = box.x;
  let right = origRight;
  let bottom = box.y;
  let top = origTop;
  if (handle.includes("e")) right += dx;
  if (handle.includes("w")) left += dx;
  if (handle.includes("n")) top += dy;
  if (handle.includes("s")) bottom += dy;
  if (snap) {
    const others = diagram.boxes.filter((o) => o.component !== box.component);
    const magX = others.flatMap((o) => [o.x, o.x + o.width]);
    const magY = others.flatMap((o) => [o.y, o.y + o.height]);
    if (handle.includes("e"))
      right = snapCoordinate(right, W, diagram.current, magX);
    if (handle.includes("w"))
      left = snapCoordinate(left, W, diagram.current, magX);
    if (handle.includes("n"))
      top = snapCoordinate(top, H, diagram.voltage, magY);
    if (handle.includes("s"))
      bottom = snapCoordinate(bottom, H, diagram.voltage, magY);
  }
  let x = left;
  let y = bottom;
  let width = right - left;
  let height = top - bottom;
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0) return null;
  const c = box.constraint;
  if (c?.kind === "resistance") {
    const ratio = (c.value * H * diagram.current) / (W * diagram.voltage);
    const hasHoriz = handle.includes("e") || handle.includes("w");
    const hasVert = handle.includes("n") || handle.includes("s");
    if (hasHoriz && hasVert) {
      const wFromH = height / ratio;
      const hFromW = width * ratio;
      if (wFromH * height < width * hFromW) width = wFromH;
      else height = hFromW;
    } else if (hasVert) {
      width = height / ratio;
    } else {
      height = width * ratio;
    }
    if (handle.includes("w")) x = origRight - width;
    if (handle.includes("s")) y = origTop - height;
  } else if (c?.kind === "power") {
    const area = (c.value * W * H) / (diagram.voltage * diagram.current);
    const hasHoriz = handle.includes("e") || handle.includes("w");
    const hasVert = handle.includes("n") || handle.includes("s");
    if (hasHoriz && hasVert) {
      if (Math.abs(dx) >= Math.abs(dy)) height = area / width;
      else width = area / height;
    } else if (hasVert) {
      width = area / height;
    } else {
      height = area / width;
    }
    if (handle.includes("w")) x = origRight - width;
    if (handle.includes("s")) y = origTop - height;
  } else if (c?.kind === "voltage") {
    height = box.height;
    y = box.y;
    if (handle.includes("w")) x = origRight - width;
  } else if (c?.kind === "current") {
    width = box.width;
    x = box.x;
    if (handle.includes("s")) y = origTop - height;
  }
  return fitBox({ ...box, x, y, width, height }, diagram, true);
}
export function scaleDiagram(
  d: Diagram,
  voltage: number,
  current: number,
): Diagram {
  const next = { ...d, voltage, current, boxes: [] as Box[] };
  for (const old of d.boxes) {
    const b = fitBox(old, next);
    if (b) next.boxes.push(b);
    else
      throw new Error(
        `The held property of ${old.component} cannot fit at this scale. Release its constraint first.`,
      );
  }
  return next;
}
export function terminalPoint(circuit: Circuit, t: Terminal): [number, number] {
  if (t.component === "source") return [18, t.end === 1 ? 24 : 264];
  const j = circuit.junctions.find((j) => j.id === t.component);
  if (j) return [48 + j.x * 28, 24 + j.y * 24];
  const c = circuit.components.find((c) => c.id === t.component);
  if (!c) return [0, 0];
  const x = 48 + c.x * 28,
    y = 24 + c.y * 24,
    dir = t.end === 1 ? -1 : 1;
  return c.orientation % 2 ? [x, y + dir * 24] : [x + dir * 28, y];
}
export function moveComponent(
  c: Circuit,
  id: string,
  x: number,
  y: number,
): Circuit {
  const old = c.components.find((c) => c.id === id);
  if (!old) return c;
  x = Math.round(clamp(x, 0, 8));
  y = Math.round(clamp(y, 0, 10));
  if (
    c.components.some((o) => o.id !== id && o.x === x && o.y === y) ||
    c.junctions.some((j) => j.x === x && j.y === y)
  )
    return c;
  return {
    ...c,
    components: c.components.map((o) => (o.id === id ? { ...o, x, y } : o)),
  };
}
export function removeElement(c: Circuit, id: string): Circuit {
  const old = c.components.find((c) => c.id === id);
  const touching = c.wires.filter(
    (w) => w.a.component === id || w.b.component === id,
  );
  const wires = c.wires.filter(
    (w) => w.a.component !== id && w.b.component !== id,
  );
  // ReleasePoint joins the two remaining ends when removing a degree-two junction.
  if (c.junctions.some((j) => j.id === id) && touching.length === 2) {
    const ends = touching.map((w) => (w.a.component === id ? w.b : w.a));
    if (
      ends.every((t) => t.component !== id) &&
      !(ends[0].component === ends[1].component && ends[0].end === ends[1].end)
    )
      wires.push({ id: crypto.randomUUID(), a: ends[0], b: ends[1] });
  }
  return {
    ...c,
    components: c.components.filter((c) => c.id !== id),
    palette: old ? [...c.palette.filter((c) => c.id !== id), old] : c.palette,
    junctions: c.junctions.filter((j) => j.id !== id),
    wires,
  };
}
export function addComponent(c: Circuit, id: string): Circuit {
  if (c.components.length >= 9 || c.components.some((o) => o.id === id))
    return c;
  let position: [number, number] | null = null;
  for (let y = 2; y <= 8 && !position; y += 2)
    for (let x = 2; x <= 7 && !position; x += 2)
      if (
        !c.components.some((o) => o.x === x && o.y === y) &&
        !c.junctions.some((j) => j.x === x && j.y === y)
      )
        position = [x, y];
  if (!position)
    throw new Error(
      "No free component position. Move an existing component first.",
    );
  const base = c.palette.find((o) => o.id === id);
  const component: Component = {
    id,
    label: id === "R9" ? "Ri" : id,
    kind: "resistor",
    resistance: null,
    orientation: 1,
    ...base,
    x: position[0],
    y: position[1],
  };
  return {
    ...c,
    components: [...c.components, component],
    palette: c.palette.filter((o) => o.id !== id),
  };
}
function netFinder(circuit: Circuit) {
  const parent = new Map<string, string>();
  const key = (t: Terminal) => `${t.component}:${t.end}`;
  const find = (k: string): string => {
    const p = parent.get(k);
    if (!p) {
      parent.set(k, k);
      return k;
    }
    if (p !== k) {
      const root = find(p);
      parent.set(k, root);
      return root;
    }
    return k;
  };
  const union = (a: string, b: string) => {
    parent.set(find(a), find(b));
  };
  for (const id of ["source", ...circuit.components.map((c) => c.id)]) {
    find(`${id}:1`);
    find(`${id}:2`);
  }
  for (const j of circuit.junctions) find(`${j.id}:1`);
  for (const w of circuit.wires) union(key(w.a), key(w.b));
  return { key, find, union };
}
export function wouldShort(
  circuit: Circuit,
  a: Terminal,
  b: Terminal,
): string[] {
  const before = netFinder(circuit);
  const ka = before.key(a);
  const kb = before.key(b);
  if (before.find(ka) === before.find(kb)) return [];
  const after = netFinder(circuit);
  after.union(ka, kb);
  const ids = ["source", ...circuit.components.map((c) => c.id)];
  return ids.filter(
    (id) =>
      before.find(`${id}:1`) !== before.find(`${id}:2`) &&
      after.find(`${id}:1`) === after.find(`${id}:2`),
  );
}
export function tapWire(
  circuit: Circuit,
  from: Terminal,
  wireId: string,
  gx: number,
  gy: number,
): { circuit: Circuit; junctionId: string } | { error: string; shorted?: string[] } {
  const w = circuit.wires.find((wire) => wire.id === wireId);
  if (!w) return { error: "Wire not found." };
  const sameTerminal = (t: Terminal) =>
    t.component === from.component && t.end === from.end;
  if (sameTerminal(w.a) || sameTerminal(w.b))
    return { error: "That terminal is already on this wire." };
  const shorted = wouldShort(circuit, from, w.a);
  if (shorted.length) return { error: "Short!", shorted };
  if (circuit.junctions.length >= 15)
    return { error: "The circuit supports 15 junctions." };
  if (circuit.wires.length > 28)
    return { error: "The circuit supports 30 wires." };
  const occupied = (x: number, y: number) =>
    circuit.components.some((c) => c.x === x && c.y === y) ||
    circuit.junctions.some((j) => j.x === x && j.y === y);
  const targetX = Math.round(clamp(gx, 0, 8));
  const targetY = Math.round(clamp(gy, 0, 10));
  let chosen: [number, number] | null = null;
  let bestDist = Infinity;
  for (let y = 0; y <= 10; y++) {
    for (let x = 0; x <= 8; x++) {
      if (occupied(x, y)) continue;
      const dist = Math.hypot(x - targetX, y - targetY);
      if (dist < bestDist) {
        bestDist = dist;
        chosen = [x, y];
      }
    }
  }
  if (!chosen) return { error: "No free grid point for a new junction." };
  const junctionId = `J${crypto.randomUUID().slice(0, 8)}`;
  const t: Terminal = { component: junctionId, end: 1 };
  return {
    junctionId,
    circuit: {
      ...circuit,
      junctions: [...circuit.junctions, { id: junctionId, x: chosen[0], y: chosen[1] }],
      wires: [
        ...circuit.wires.filter((wire) => wire.id !== wireId),
        { id: crypto.randomUUID(), a: w.a, b: t },
        { id: crypto.randomUUID(), a: t, b: w.b },
        { id: crypto.randomUUID(), a: from, b: t },
      ],
    },
  };
}
