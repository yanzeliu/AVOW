import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  GraduationCap,
  Info,
  Link2,
  MousePointer2,
  Play,
  Plus,
  RotateCw,
  Save,
  Settings2,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { api, apiUrl, download, readError, unavailable } from "./api";
import {
  addComponent,
  axisGrid,
  clamp,
  defaultBoxSize,
  fitBox,
  handlesFor,
  moveBox,
  moveComponent,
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
  blankExercise,
  blankProject,
  checks,
  emptyCircuit,
  emptyDiagram,
  type Analysis,
  type Box,
  type Circuit,
  type Component,
  type Diagram,
  type Exercise,
  type Project,
  type Run,
  type Terminal,
} from "./types";

const clone = <T,>(x: T): T => structuredClone(x);
const fmt = (n: number) => Number(n.toFixed(3)).toString();
const slots = Array.from({ length: 9 }, (_, i) => `R${i + 1}`);

function Numeric({
  label,
  value,
  onChange,
  min = 0,
  max = Infinity,
  disabled = false,
}: {
  label: string;
  value: number | null;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  useEffect(() => setDraft(value === null ? "" : String(value)), [value]);
  function commit() {
    const n = Number(draft);
    if (draft.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(n);
    else setDraft(value === null ? "" : String(value));
  }
  return (
    <label className="field">
      <span>{label}</span>
      <input
        aria-label={label}
        type="number"
        step="any"
        min={min}
        max={Number.isFinite(max) ? max : undefined}
        value={draft}
        placeholder={value === null ? "Unknown" : undefined}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}
function Toggle({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onChange: (b: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
      <span>{label}</span>
    </label>
  );
}
function Button({
  children,
  onClick,
  disabled = false,
  title,
  ariaLabel,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}
function svgPoint(svg: SVGSVGElement, x: number, y: number): [number, number] {
  const point = new DOMPoint(x, y);
  const matrix = svg.getScreenCTM();
  if (!matrix) return [0, 0];
  const p = point.matrixTransform(matrix.inverse());
  return [p.x, p.y];
}
function labelFor(circuit: Circuit, id: string) {
  return (
    [...circuit.components, ...circuit.palette].find((c) => c.id === id)
      ?.label ?? (id === "R9" ? "Ri" : id)
  );
}

function CircuitEditor({
  circuit,
  diagram,
  display,
  selected,
  onSelect,
  onChange,
  onDelete,
  locked,
  issues,
}: {
  circuit: Circuit;
  diagram: Diagram;
  display: Project["display"];
  selected: string;
  onSelect: (s: string) => void;
  onChange: (c: Circuit) => void;
  onDelete: () => void;
  locked: boolean;
  issues: Analysis | null;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{
    id: string;
    x: number;
    y: number;
    start: [number, number];
    junction: boolean;
  } | null>(null);
  const [wiring, setWiring] = useState<Terminal | null>(null);
  const [wireMode, setWireMode] = useState(false);
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    if (locked) {
      setWiring(null);
      setWireMode(false);
      setWarning(false);
    }
  }, [locked]);
  useEffect(() => {
    if (!wiring) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setWiring(null);
        setMessage("");
        setWarning(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wiring]);
  useEffect(() => {
    if (
      wiring &&
      wiring.component !== "source" &&
      ![...circuit.components, ...circuit.junctions].some(
        (item) => item.id === wiring.component,
      )
    ) {
      setWiring(null);
      setMessage("");
      setWarning(false);
    }
  }, [circuit, wiring]);
  const canDelete =
    circuit.components.some((c) => selected === "c:" + c.id) ||
    circuit.junctions.some((j) => selected === "j:" + j.id) ||
    circuit.wires.some((w) => selected === "w:" + w.id);
  const errorIds = new Set(
    issues?.issues.flatMap((i) => i.components ?? []) ?? [],
  );
  function formatIds(ids: string[]) {
    return ids
      .map((id) => (id === "source" ? "source" : labelFor(circuit, id)))
      .join(", ");
  }
  function connect(t: Terminal) {
    if (locked) return;
    if (!wiring) {
      setWiring(t);
      setWarning(false);
      setMessage("Choose another terminal or click a wire to branch.");
      return;
    }
    if (wiring.component === t.component && wiring.end === t.end) {
      setWiring(null);
      setMessage("");
      setWarning(false);
      return;
    }
    const shorted = wouldShort(circuit, wiring, t);
    if (shorted.length) {
      setWiring(null);
      setWarning(true);
      setMessage(
        `Short! Connecting those terminals would short-circuit ${formatIds(shorted)}.`,
      );
      return;
    }
    if (circuit.wires.length >= 30) {
      setWarning(true);
      setMessage("The circuit supports 30 wires.");
      return;
    }
    const key = (t: Terminal) => `${t.component}:${t.end}`;
    if (
      !circuit.wires.some(
        (w) =>
          (key(w.a) === key(wiring) && key(w.b) === key(t)) ||
          (key(w.b) === key(wiring) && key(w.a) === key(t)),
      )
    )
      onChange({
        ...circuit,
        wires: [...circuit.wires, { id: crypto.randomUUID(), a: wiring, b: t }],
      });
    setWiring(null);
    setMessage("");
    setWarning(false);
  }
  function connectToWire(wireId: string, e: ReactPointerEvent<SVGGElement>) {
    if (locked || !wiring) return;
    const [px, py] = svgPoint(svg.current!, e.clientX, e.clientY);
    const result = tapWire(
      circuit,
      wiring,
      wireId,
      (px - 48) / 28,
      (py - 24) / 24,
    );
    if ("error" in result) {
      setWiring(null);
      setWarning(true);
      setMessage(
        result.shorted?.length
          ? `Short! Connecting to that wire would short-circuit ${formatIds(result.shorted)}.`
          : result.error,
      );
      return;
    }
    onChange(result.circuit);
    onSelect("j:" + result.junctionId);
    setWiring(null);
    setMessage("");
    setWarning(false);
  }
  function detachWireEnd(wireId: string, keepEnd: "a" | "b") {
    if (locked) return;
    const w = circuit.wires.find((wire) => wire.id === wireId);
    if (!w) return;
    onChange({
      ...circuit,
      wires: circuit.wires.filter((wire) => wire.id !== wireId),
    });
    onSelect("");
    setWiring(keepEnd === "a" ? w.a : w.b);
    setWarning(false);
    setMessage(
      "Re-attach wire to another terminal or wire (click empty board or press Esc to discard).",
    );
  }
  function down(
    e: ReactPointerEvent<SVGGElement>,
    id: string,
    junction = false,
  ) {
    e.stopPropagation();
    onSelect((junction ? "j:" : "c:") + id);
    if (locked || wireMode) return;
    const obj = junction
      ? circuit.junctions.find((j) => j.id === id)
      : circuit.components.find((c) => c.id === id);
    if (!obj) return;
    const s = svg.current!;
    drag.current = {
      id,
      x: obj.x,
      y: obj.y,
      start: svgPoint(s, e.clientX, e.clientY),
      junction,
    };
    s.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || locked) return;
    const [x, y] = svgPoint(e.currentTarget, e.clientX, e.clientY);
    const gx = Math.round(clamp(d.x + (x - d.start[0]) / 28, 0, 8)),
      gy = Math.round(clamp(d.y + (y - d.start[1]) / 24, 0, 10));
    if (d.junction) {
      if (
        circuit.components.some((c) => c.x === gx && c.y === gy) ||
        circuit.junctions.some((j) => j.id !== d.id && j.x === gx && j.y === gy)
      )
        return;
      onChange({
        ...circuit,
        junctions: circuit.junctions.map((j) =>
          j.id === d.id ? { ...j, x: gx, y: gy } : j,
        ),
      });
    } else onChange(moveComponent(circuit, d.id, gx, gy));
  }
  function junction() {
    if (circuit.junctions.length >= 15) return;
    for (let y = 1; y < 10; y++)
      for (let x = 1; x < 8; x++)
        if (
          ![...circuit.components, ...circuit.junctions].some(
            (o) => o.x === x && o.y === y,
          )
        ) {
          const id = `J${crypto.randomUUID().slice(0, 8)}`;
          onChange({
            ...circuit,
            junctions: [...circuit.junctions, { id, x, y }],
          });
          onSelect("j:" + id);
          return;
        }
  }
  function splitWire(id: string, e: React.MouseEvent) {
    if (locked || circuit.junctions.length >= 15) return;
    const w = circuit.wires.find((w) => w.id === id)!;
    const [px, py] = svgPoint(svg.current!, e.clientX, e.clientY);
    const x = Math.round(clamp((px - 48) / 28, 0, 8)),
      y = Math.round(clamp((py - 24) / 24, 0, 10));
    if (
      [...circuit.components, ...circuit.junctions].some(
        (o) => o.x === x && o.y === y,
      )
    )
      return;
    const jid = `J${crypto.randomUUID().slice(0, 8)}`,
      t: Terminal = { component: jid, end: 1 };
    if (circuit.wires.length >= 30) return;
    onChange({
      ...circuit,
      junctions: [...circuit.junctions, { id: jid, x, y }],
      wires: [
        ...circuit.wires.filter((w) => w.id !== id),
        { id: crypto.randomUUID(), a: w.a, b: t },
        { id: crypto.randomUUID(), a: t, b: w.b },
      ],
    });
    onSelect("j:" + jid);
  }
  function terminal(t: Terminal) {
    const [x, y] = terminalPoint(circuit, t);
    return (
      <g
        key={`${t.component}-${t.end}`}
        className="terminal"
        aria-disabled={locked}
        role="button"
        tabIndex={0}
        aria-label={`Connect ${t.component} terminal ${t.end}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            connect(t);
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          connect(t);
        }}
      >
        <circle cx={x} cy={y} r="9" fill="transparent" />
        <circle
          cx={x}
          cy={y}
          r={display.solder ? 3.2 : 2}
          fill={
            wiring?.component === t.component && wiring.end === t.end
              ? "#cb723b"
              : "#fafaf6"
          }
          stroke="#477b69"
          strokeWidth="1.4"
        />
        <title>
          {t.component} terminal {t.end}
        </title>
      </g>
    );
  }
  return (
    <section className="editor-card">
      <div className="editor-heading">
        <div>
          <span className="eyebrow">01 / THE CIRCUIT</span>
          <h2>Build the connection</h2>
        </div>
        <span className="badge">
          {circuit.components.length} / 9 components
        </span>
      </div>
      <div className="board-toolbar">
        <Button
          className={wireMode ? "active" : ""}
          disabled={locked}
          onClick={() => {
            setWireMode(!wireMode);
            setWiring(null);
            setMessage("");
          }}
        >
          <Link2 size={14} />
          Wire
        </Button>
        <Button
          onClick={junction}
          disabled={locked || circuit.junctions.length >= 15}
        >
          <Plus size={14} />
          Junction
        </Button>
        <span className="toolbar-spacer" />
        <Button
          ariaLabel="Delete selected circuit item"
          title={
            canDelete
              ? "Delete the selected component, wire or junction"
              : "Select a component, wire or junction to delete"
          }
          disabled={locked || !canDelete}
          onClick={() => {
            setWiring(null);
            setMessage("");
            onDelete();
          }}
        >
          <Trash2 size={14} />
          Delete selected
        </Button>
        <Button
          title="Clear circuit"
          ariaLabel="Clear circuit"
          disabled={locked}
          onClick={() => {
            onChange({
              ...emptyCircuit(),
              palette: [...circuit.palette, ...circuit.components],
            });
            setWiring(null);
          }}
        >
          <Trash2 size={14} />
          Clear all
        </Button>
      </div>
      <svg
        ref={svg}
        className="circuit-board"
        viewBox="-16 -6 342 304"
        role="group"
        aria-label="Circuit editor"
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onPointerDown={() => {
          onSelect("");
          setWiring(null);
          setMessage("");
          setWarning(false);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (locked) return;
          const id = e.dataTransfer.getData("avow-component");
          if (!slots.includes(id)) return;
          const [x, y] = svgPoint(e.currentTarget, e.clientX, e.clientY);
          onChange(
            moveComponent(
              addComponent(circuit, id),
              id,
              (x - 48) / 28,
              (y - 24) / 24,
            ),
          );
          onSelect("c:" + id);
        }}
      >
        <defs>
          <pattern
            id="dots"
            x="48"
            y="24"
            width="28"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <circle r="1.35" fill="#d1d9d1" />
          </pattern>
        </defs>
        <rect x="42" y="18" width="240" height="252" fill="url(#dots)" />
        {circuit.wires.map((w) => {
          const [x1, y1] = terminalPoint(circuit, w.a),
            [x2, y2] = terminalPoint(circuit, w.b);
          return (
            <g
              key={w.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (wiring && !locked) connectToWire(w.id, e);
                else onSelect("w:" + w.id);
              }}
              onDoubleClick={(e) => splitWire(w.id, e)}
              className="wire"
              role="button"
              tabIndex={0}
              aria-label={`Wire ${w.id}`}
              onFocus={() => onSelect("w:" + w.id)}
            >
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="transparent"
                strokeWidth="12"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={selected === "w:" + w.id ? "#ca733c" : "#477b69"}
                strokeWidth={selected === "w:" + w.id ? 3 : 2}
              />
            </g>
          );
        })}
        <g
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect("s:source");
          }}
          className={`source-symbol ${errorIds.has("source") ? "error-component" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Circuit source"
          onFocus={() => onSelect("s:source")}
        >
          <line x1="18" y1="24" x2="18" y2="128" />
          <line x1="18" y1="155" x2="18" y2="264" />
          {circuit.source_kind === "voltage" ? (
            <>
              <line x1="6" y1="137" x2="30" y2="137" />
              <line x1="11" y1="148" x2="25" y2="148" />
            </>
          ) : (
            <>
              <circle cx="18" cy="143" r="12" />
              <path d="M18 150V135M14 140l4-5 4 5" />
            </>
          )}
          <text x="2" y="124" className="symbol-label">
            {circuit.source_kind === "voltage" ? "V" : "I"}
          </text>
          {diagram.hold_voltage && (
            <text x="34" y="138" className="value-label">
              {fmt(diagram.voltage)} V
            </text>
          )}
          {diagram.hold_current && (
            <text x="34" y="153" className="value-label">
              {fmt(diagram.current)} A
            </text>
          )}
        </g>
        {circuit.components.map((c) => {
          const x = 48 + c.x * 28,
            y = 24 + c.y * 24,
            vertical = c.orientation % 2 === 1;
          return (
            <g
              key={c.id}
              className={`component ${selected === "c:" + c.id ? "selected" : ""} ${errorIds.has(c.id) ? "error-component" : ""}`}
              onPointerDown={(e) => down(e, c.id)}
              role="button"
              aria-label={`Component ${c.label}`}
              tabIndex={0}
              onFocus={() => onSelect("c:" + c.id)}
            >
              <rect
                x={x - 22}
                y={y - 26}
                width="44"
                height="52"
                fill="transparent"
              />
              <g
                transform={`translate(${x} ${y}) rotate(${vertical ? 0 : 90})`}
                className="resistor-symbol"
              >
                <line x1="0" y1="-24" x2="0" y2="-15" />
                <line x1="0" y1="15" x2="0" y2="24" />
                {c.kind === "diode" ? (
                  <g transform={c.orientation >= 2 ? "rotate(180)" : ""}>
                    <path d="M-9 -11H9L0 11Z" />
                    <line x1="-9" y1="12" x2="9" y2="12" />
                  </g>
                ) : (
                  <>
                    <rect x="-7" y="-15" width="14" height="30" rx="1" />
                    {c.kind === "variable" && (
                      <path d="M-14 13L14 -13M7 -13H14V-6" />
                    )}
                  </>
                )}
              </g>
              <text x={x + 14} y={y - 4} className="symbol-label">
                {c.label}
              </text>
              {display.resistance && (
                <text x={x + 14} y={y + 10} className="value-label">
                  {c.resistance == null ? "?" : fmt(c.resistance)} Ω
                </text>
              )}
            </g>
          );
        })}
        {circuit.junctions.map((j) => (
          <g
            key={j.id}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (wireMode || wiring) connect({ component: j.id, end: 1 });
              else down(e, j.id, true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                connect({ component: j.id, end: 1 });
              }
            }}
            className="junction"
            role="button"
            tabIndex={0}
            aria-label={`Junction ${j.id}`}
            onFocus={() => onSelect("j:" + j.id)}
          >
            <circle
              cx={48 + j.x * 28}
              cy={24 + j.y * 24}
              r={selected === "j:" + j.id ? 6 : 4}
              fill={selected === "j:" + j.id ? "#ca733c" : "#477b69"}
            />
          </g>
        ))}
        {[
          { component: "source", end: 1 as const },
          { component: "source", end: 2 as const },
          ...circuit.components.flatMap((c) => [
            { component: c.id, end: 1 as const },
            { component: c.id, end: 2 as const },
          ]),
        ].map(terminal)}
        {!locked &&
          selected.startsWith("w:") &&
          (() => {
            const w = circuit.wires.find((wire) => "w:" + wire.id === selected);
            if (!w) return null;
            const [ax, ay] = terminalPoint(circuit, w.a),
              [bx, by] = terminalPoint(circuit, w.b),
              len = Math.hypot(bx - ax, by - ay);
            if (len < 6) return null;
            const inset = Math.min(12, len / 3),
              ux = ((bx - ax) / len) * inset,
              uy = ((by - ay) / len) * inset;
            return (
              <g className="wire-handles">
                {(
                  [
                    [1, ax + ux, ay + uy, "b"],
                    [2, bx - ux, by - uy, "a"],
                  ] as const
                ).map(([endNo, hx, hy, keep]) => (
                  <g
                    key={endNo}
                    role="button"
                    tabIndex={0}
                    aria-label={`Detach wire end ${endNo}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      detachWireEnd(w.id, keep);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        detachWireEnd(w.id, keep);
                      }
                    }}
                  >
                    <circle cx={hx} cy={hy} r="9" fill="transparent" />
                    <circle
                      cx={hx}
                      cy={hy}
                      r="4.2"
                      className="wire-end-handle"
                    />
                  </g>
                ))}
              </g>
            );
          })()}
      </svg>
      <div className={`board-caption ${warning ? "warning" : ""}`}>
        <MousePointer2 size={13} />
        {message ||
          "Drag to move · click two terminals (or a wire) to wire · select a wire to re-route or delete"}
      </div>
      <div className="palette">
        <span className="palette-label">COMPONENTS</span>
        <div className="palette-items">
          {slots.map((id) => (
            <button
              key={id}
              draggable={!locked}
              onDragStart={(e) => e.dataTransfer.setData("avow-component", id)}
              disabled={locked || circuit.components.some((c) => c.id === id)}
              onClick={() => {
                onChange(addComponent(circuit, id));
                onSelect("c:" + id);
              }}
              aria-label={`Add circuit ${id}`}
            >
              <span className="tiny-resistor" />
              {labelFor(circuit, id)}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function AvowEditor({
  diagram,
  circuit,
  display,
  selected,
  onSelect,
  onChange,
  onDelete,
  locked,
  issues,
  showSummary,
}: {
  diagram: Diagram;
  circuit: Circuit;
  display: Project["display"];
  selected: string;
  onSelect: (s: string) => void;
  onChange: (d: Diagram) => void;
  onDelete: () => void;
  locked: boolean;
  issues: Analysis | null;
  showSummary: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{
    box: Box;
    start: [number, number];
    handle: string;
  } | null>(null);
  const [liveReadout, setLiveReadout] = useState("");
  const vGrid = axisGrid(diagram.voltage);
  const iGrid = axisGrid(diagram.current);
  const errorIds = new Set(
    issues?.issues.flatMap((i) => i.components ?? []) ?? [],
  );
  function add(id: string, location?: [number, number]) {
    if (locked || diagram.boxes.some((b) => b.component === id)) return;
    const { width, height } = defaultBoxSize(diagram);
    const x =
      location != null
        ? display.snap
          ? snapCoordinate(location[0], W, diagram.current)
          : location[0]
        : 0;
    const y =
      location != null
        ? display.snap
          ? snapCoordinate(location[1], H, diagram.voltage)
          : location[1]
        : 0;
    const b: Box = {
      component: id,
      label: null,
      x,
      y,
      width,
      height,
      constraint: null,
    };
    const fitted = fitBox(b, diagram);
    if (fitted) {
      onChange({ ...diagram, boxes: [...diagram.boxes, fitted] });
      onSelect("a:" + id);
    }
  }
  function down(e: ReactPointerEvent, id: string, handle = "move") {
    e.stopPropagation();
    onSelect("a:" + id);
    if (locked) return;
    const s = svg.current!;
    const box = clone(diagram.boxes.find((b) => b.component === id)!);
    drag.current = {
      box,
      start: svgPoint(s, e.clientX, e.clientY),
      handle,
    };
    const q = quantities(box, diagram);
    setLiveReadout(
      `${labelFor(circuit, id)}: ${fmt(q.voltage)} V × ${fmt(q.current)} A · ${fmt(q.resistance)} Ω · ${fmt(q.power)} W`,
    );
    s.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || locked) return;
    const [px, py] = svgPoint(e.currentTarget, e.clientX, e.clientY);
    const dx = px - d.start[0],
      dy = d.start[1] - py;
    const snap = display.snap && !e.shiftKey;
    const handle = d.handle;
    const fitted =
      handle === "move"
        ? moveBox(d.box, diagram, dx, dy, snap)
        : resizeBox(d.box, diagram, handle, dx, dy, snap);
    if (fitted) {
      const q = quantities(fitted, diagram);
      setLiveReadout(
        `${labelFor(circuit, fitted.component)}: ${fmt(q.voltage)} V × ${fmt(q.current)} A · ${fmt(q.resistance)} Ω · ${fmt(q.power)} W`,
      );
      onChange({
        ...diagram,
        boxes: diagram.boxes.map((o) =>
          o.component === d.box.component ? fitted : o,
        ),
      });
    }
  }
  function endDrag() {
    drag.current = null;
    setLiveReadout("");
  }
  return (
    <section className="editor-card avow-card">
      <div className="editor-heading">
        <div>
          <span className="eyebrow">02 / THE REPRESENTATION</span>
          <h2>See the relationship</h2>
        </div>
        <span className="badge amber">AVOW diagram</span>
      </div>
      <div className="board-toolbar">
        <span className="axis-readout">
          {fmt(diagram.voltage)} V <span>×</span> {fmt(diagram.current)} A
        </span>
        <span className="toolbar-spacer" />
        <Button
          ariaLabel="Delete selected AVOW box"
          title="Select an AVOW box to delete it"
          disabled={
            locked ||
            !diagram.boxes.some((b) => selected === "a:" + b.component)
          }
          onClick={onDelete}
        >
          <Trash2 size={14} />
          Delete selected
        </Button>
        <Button
          disabled={locked}
          title="Clear AVOW diagram"
          ariaLabel="Clear AVOW diagram"
          onClick={() => onChange({ ...diagram, boxes: [] })}
        >
          <Trash2 size={14} />
          Clear all
        </Button>
      </div>
      <svg
        className="avow-board"
        ref={svg}
        viewBox="-44 -30 448 290"
        role="group"
        aria-label="AVOW editor"
        onPointerMove={move}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerDown={() => onSelect("")}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("avow-box");
          if (!slots.includes(id)) return;
          const [x, y] = svgPoint(e.currentTarget, e.clientX, e.clientY);
          add(id, [x, H - y]);
        }}
      >
        <g className="avow-grid-lines" pointerEvents="none">
          {iGrid.minorTicks.map((val) => {
            const x = (val * W) / diagram.current;
            return (
              <line
                key={`ix-${val}`}
                x1={x}
                y1={0}
                x2={x}
                y2={H}
                className="grid-minor"
              />
            );
          })}
          {vGrid.minorTicks.map((val) => {
            const y = H - (val * H) / diagram.voltage;
            return (
              <line
                key={`vy-${val}`}
                x1={0}
                y1={y}
                x2={W}
                y2={y}
                className="grid-minor"
              />
            );
          })}
          {iGrid.majorTicks.map((val) => {
            const x = (val * W) / diagram.current;
            return (
              <line
                key={`imx-${val}`}
                x1={x}
                y1={0}
                x2={x}
                y2={H}
                className="grid-major"
              />
            );
          })}
          {vGrid.majorTicks.map((val) => {
            const y = H - (val * H) / diagram.voltage;
            return (
              <line
                key={`vmy-${val}`}
                x1={0}
                y1={y}
                x2={W}
                y2={y}
                className="grid-major"
              />
            );
          })}
        </g>
        {diagram.hold_voltage && <path d={`M0 0H${W}`} className="boundary" />}
        {diagram.hold_current && (
          <path d={`M${W} 0V${H}`} className="boundary" />
        )}
        <path d={`M0 -8V${H}H${W + 8}`} className="axis" />
        <text
          x="-28"
          y="105"
          transform="rotate(-90 -28 105)"
          className="axis-label"
        >
          VOLTAGE · V
        </text>
        <text x={W / 2} y={H + 26} textAnchor="middle" className="axis-label">
          CURRENT · A
        </text>
        {vGrid.majorTicks.map((val) => {
          const y = H - (val * H) / diagram.voltage;
          return (
            <g key={`vt-${val}`}>
              <line x1="-3" y1={y} x2="0" y2={y} className="axis" />
              <text
                x="-7"
                y={y + 3}
                textAnchor="end"
                className="axis-number"
                data-testid="avow-tick-v"
              >
                {fmt(val)}
              </text>
            </g>
          );
        })}
        {iGrid.majorTicks.map((val) => {
          const x = (val * W) / diagram.current;
          return (
            <g key={`it-${val}`}>
              <line x1={x} y1={H} x2={x} y2={H + 3} className="axis" />
              <text
                x={x}
                y={H + 14}
                textAnchor="middle"
                className="axis-number"
                data-testid="avow-tick-i"
              >
                {fmt(val)}
              </text>
            </g>
          );
        })}
        <text x="-7" y={H + 3} textAnchor="end" className="axis-number">
          0
        </text>
        {diagram.boxes.length === 0 && (
          <g className="empty-board">
            <text x={W / 2} y="105" textAnchor="middle">
              Every resistor has a story.
            </text>
            <text x={W / 2} y="126" textAnchor="middle" className="empty-small">
              Add a box below to start telling it.
            </text>
          </g>
        )}
        {diagram.boxes.map((b, index) => {
          const y = H - b.y - b.height,
            q = quantities(b, diagram),
            isSelected = selected === "a:" + b.component,
            kind = b.constraint?.kind ?? "none",
            handleCoords: Record<string, [number, number]> = {
              sw: [b.x, y + b.height],
              se: [b.x + b.width, y + b.height],
              nw: [b.x, y],
              ne: [b.x + b.width, y],
              w: [b.x, y + b.height / 2],
              e: [b.x + b.width, y + b.height / 2],
              n: [b.x + b.width / 2, y],
              s: [b.x + b.width / 2, y + b.height],
            };
          return (
            <g
              key={b.component}
              data-constraint={kind}
              className={`avow-box color-${index % 4} ${isSelected ? "selected" : ""} ${errorIds.has(b.component) ? "error-box" : ""}`}
              role="button"
              aria-label={`AVOW box ${b.component}`}
              tabIndex={0}
              onFocus={() => onSelect("a:" + b.component)}
              onPointerDown={(e) => down(e, b.component)}
            >
              <rect x={b.x} y={y} width={b.width} height={b.height} rx="1" />
              {kind === "resistance" && b.width > 5 && b.height > 5 ? (
                <g
                  className="constraint-mark"
                  data-testid="constraint-mark-resistance"
                >
                  <line
                    x1={b.x + 2.5}
                    y1={y + b.height}
                    x2={b.x + b.width}
                    y2={y + 2.5}
                  />
                  <line
                    x1={b.x}
                    y1={y + b.height - 2.5}
                    x2={b.x + b.width - 2.5}
                    y2={y}
                  />
                </g>
              ) : (
                <line
                  x1={b.x}
                  y1={y + b.height}
                  x2={b.x + b.width}
                  y2={y}
                  className="diagonal"
                />
              )}
              {kind === "voltage" && b.width > 6 && (
                <line
                  x1={b.x + 3.5}
                  y1={y + 1}
                  x2={b.x + 3.5}
                  y2={y + b.height - 1}
                  className="constraint-mark"
                  data-testid="constraint-mark-voltage"
                />
              )}
              {kind === "current" && b.height > 6 && (
                <line
                  x1={b.x + 1}
                  y1={y + b.height - 3.5}
                  x2={b.x + b.width - 1}
                  y2={y + b.height - 3.5}
                  className="constraint-mark"
                  data-testid="constraint-mark-current"
                />
              )}
              {kind === "power" && b.width > 9 && b.height > 9 && (
                <rect
                  x={b.x + 3.5}
                  y={y + 3.5}
                  width={b.width - 7}
                  height={b.height - 7}
                  className="constraint-mark"
                  data-testid="constraint-mark-power"
                />
              )}
              {b.width > 22 && b.height > 18 && (
                <text x={b.x + 7} y={y + 15} className="box-label">
                  {labelFor(circuit, b.component)}
                </text>
              )}
              {b.width > 30 && b.height > 26 && (
                <>
                  {display.volts && (
                    <text
                      x={b.x + 7}
                      y={y + b.height - 7}
                      className={`box-value ${kind === "voltage" ? "held" : ""}`}
                    >
                      {fmt(q.voltage)} V
                    </text>
                  )}
                  {display.amps && (
                    <text
                      x={b.x + b.width - 6}
                      y={y + 15}
                      textAnchor="end"
                      className={`box-value ${kind === "current" ? "held" : ""}`}
                    >
                      {fmt(q.current)} A
                    </text>
                  )}
                  {display.ohms && (
                    <text
                      x={b.x + b.width / 2}
                      y={y + b.height / 2 + 3}
                      textAnchor="middle"
                      className={`box-value ${kind === "resistance" ? "held" : ""}`}
                    >
                      {fmt(q.resistance)} Ω
                    </text>
                  )}
                  {display.watts && (
                    <text
                      x={b.x + b.width - 6}
                      y={y + b.height - 7}
                      textAnchor="end"
                      className={`box-value ${kind === "power" ? "held" : ""}`}
                    >
                      {fmt(q.power)} W
                    </text>
                  )}
                </>
              )}
              {isSelected &&
                !locked &&
                handlesFor(b).map((name) => {
                  const [hx, hy] = handleCoords[name];
                  return (
                    <circle
                      key={name}
                      className={`resize-handle ${name}`}
                      cx={hx}
                      cy={hy}
                      r="4"
                      onPointerDown={(e) => down(e, b.component, name)}
                    />
                  );
                })}
            </g>
          );
        })}
        {showSummary &&
          issues?.summary &&
          (() => {
            const sx = issues.summary.x_max,
              sy = H - issues.summary.y_max;
            return (
              <g
                className="avow-summary-bounds"
                aria-label="Composite AVOW totals"
                pointerEvents="none"
              >
                <line x1={sx} y1={H + 4} x2={sx} y2={sy - 4} />
                <line x1={-4} y1={sy} x2={sx + 4} y2={sy} />
                <text
                  x={sx + 5}
                  y={(H + sy) / 2 + 3}
                  className="summary-label"
                  data-testid="summary-voltage"
                >
                  {fmt(issues.summary.voltage)} V
                </text>
                <text
                  x={sx / 2}
                  y={sy - 7}
                  textAnchor="middle"
                  className="summary-label"
                  data-testid="summary-current"
                >
                  {fmt(issues.summary.current)} A
                </text>
              </g>
            );
          })()}
        {issues?.issues
          .filter((i) => i.region)
          .map((i, index) => {
            const [x, y, w, h] = i.region!;
            return (
              <rect
                key={index}
                x={x}
                y={H - y - h}
                width={w}
                height={h}
                fill="#df715066"
                stroke="#bc5736"
                strokeDasharray="3 2"
                pointerEvents="none"
              />
            );
          })}
      </svg>
      <div className={`board-caption ${liveReadout ? "live-readout" : ""}`}>
        <MousePointer2 size={13} />
        {liveReadout
          ? `${liveReadout} · hold Shift for freehand`
          : "Drag boxes · resize with handles (snaps to V/A grid, hold Shift for freehand)"}
      </div>
      <div className="palette">
        <span className="palette-label">AVOW BOXES</span>
        <div className="palette-items">
          {slots.map((id) => (
            <button
              key={id}
              draggable={!locked}
              onDragStart={(e) => e.dataTransfer.setData("avow-box", id)}
              disabled={locked || diagram.boxes.some((b) => b.component === id)}
              aria-label={`Add AVOW ${id}`}
              onClick={() => add(id)}
            >
              <span className="tiny-box" />
              {labelFor(circuit, id)}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const [project, setProjectState] = useState<Project | null>(null),
    [mode, setMode] = useState<"explore" | "learn" | "author">(() => {
      const saved = localStorage.getItem("avow-mode");
      if (saved === "explore" || saved === "learn" || saved === "author")
        return saved;
      return localStorage.getItem("avow-active-run") ? "learn" : "explore";
    }),
    [selected, setSelected] = useState(""),
    [analysis, setAnalysis] = useState<Analysis | null>(null),
    [analysisKind, setAnalysisKind] = useState<"circuit" | "avow">("avow"),
    [run, setRunState] = useState<Run | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("Connecting…"),
    [notice, setNotice] = useState(""),
    [offline, setOffline] = useState(false),
    [help, setHelp] = useState(false),
    [filesOpen, setFilesOpen] = useState(false),
    [savedProjects, setSavedProjects] = useState<
      { id: string; name: string; updated: number }[]
    >([]),
    [exerciseIndex, setExerciseIndex] = useState(0),
    [answer, setAnswer] = useState("");
  const projectRef = useRef(project),
    runRef = useRef(run),
    modeRef = useRef(mode),
    revisionRef = useRef(0),
    queue = useRef(Promise.resolve()),
    importInput = useRef<HTMLInputElement>(null),
    saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    ready = useRef(false);
  projectRef.current = project;
  modeRef.current = mode;
  revisionRef.current = project?.revision ?? 0;
  function setProject(update: SetStateAction<Project | null>) {
    const prior = projectRef.current,
      next = typeof update === "function" ? update(prior) : update;
    if (prior && next?.id !== prior.id) {
      try {
        localStorage.setItem("avow-project-" + prior.id, JSON.stringify(prior));
      } catch {
        setNotice("Browser storage is full. Download a backup.");
      }
    }
    projectRef.current = next;
    revisionRef.current = next?.revision ?? 0;
    setProjectState(next);
  }
  function browserProject(id: string): Project | null {
    try {
      return JSON.parse(localStorage.getItem("avow-project-" + id) ?? "null");
    } catch {
      return null;
    }
  }

  function setRun(r: Run | null) {
    runRef.current = r;
    setRunState(r);
    try {
      if (r && !r.completed) {
        localStorage.setItem("avow-active-run", r.id);
        localStorage.setItem("avow-run-draft", JSON.stringify(r));
      } else {
        localStorage.removeItem("avow-active-run");
        localStorage.removeItem("avow-run-draft");
      }
    } catch {
      setNotice("Browser draft storage is full. Download a backup.");
    }
  }
  useEffect(() => {
    try {
      localStorage.setItem("avow-mode", mode);
    } catch {}
  }, [mode]);
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      let draft: Project | null = null;
      try {
        draft = JSON.parse(localStorage.getItem("avow-draft") ?? "null");
      } catch {}
      try {
        const starter = await api<Project>("/starter");
        if (cancelled) return;
        setProject(draft ?? { ...starter, id: crypto.randomUUID() });
        setStatus("Ready");
        setOffline(false);
        const runId = localStorage.getItem("avow-active-run");
        if (runId) {
          try {
            const r = await api<Run>(`/runs/${runId}`);
            if (cancelled) return;
            if (!r.completed) {
              let rd;
              try {
                rd = JSON.parse(
                  localStorage.getItem("avow-run-draft") ?? "null",
                );
              } catch {}
              if (
                rd?.id === r.id &&
                rd.index === r.index &&
                !r.pending_completion
              ) {
                r.circuit = rd.circuit;
                r.avow = rd.avow;
              }
              setRun(r);
            } else localStorage.removeItem("avow-active-run");
          } catch {
            setNotice(
              "The saved tutorial run could not be restored. Your project draft is still available.",
            );
          }
        }
      } catch (e) {
        if (cancelled) return;
        setProject(draft ?? blankProject());
        try {
          const rd = JSON.parse(
            localStorage.getItem("avow-run-draft") ?? "null",
          );
          if (rd?.id === localStorage.getItem("avow-active-run")) {
            setRun(rd);
          }
        } catch {}
        setOffline(true);
        setStatus("Browser draft only");
        setNotice(
          "The Python backend is unavailable. Editing and native backup remain available. Start the local server to save and check work.",
        );
      }
      ready.current = true;
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!offline) return;
    let cancelled = false;
    const timer = setInterval(() => {
      void (async () => {
        try {
          await api("/health");
          if (cancelled) return;
          const local = runRef.current;
          if (local && !local.completed) {
            const saved = await api<Run>(`/runs/${local.id}`);
            if (cancelled) return;
            if (saved.index === local.index && !saved.pending_completion) {
              saved.circuit = local.circuit;
              saved.avow = local.avow;
            }
            setRun(saved);
          }
          setOffline(false);
          setNotice(
            "The backend is available again. Saving your browser draft.",
          );
          setProject((p) => (p ? { ...p, revision: p.revision + 1 } : p));
        } catch {}
      })();
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [offline]);

  async function runAction(action: string) {
    if (!runRef.current || runRef.current.completed) return;
    if (action !== "draft") setBusy(true);
    const task = async () => {
      const r = runRef.current,
        p = projectRef.current;
      if (!r || !p) return;
      const sentRevision = p.revision;
      try {
        const updated = await api<Run>(`/runs/${r.id}/events`, {
          action,
          expected_revision: r.event_revision,
          circuit: r.circuit,
          avow: r.avow,
          answer,
          revision: sentRevision,
        });
        if (
          action === "draft" &&
          revisionRef.current !== sentRevision &&
          runRef.current
        ) {
          updated.circuit = runRef.current.circuit;
          updated.avow = runRef.current.avow;
        }
        setRun(updated);
        setOffline(false);
        setStatus("Saved locally");
        if (action !== "draft") {
          setAnalysisKind("avow");
          if (
            revisionRef.current === sentRevision &&
            modeRef.current === "learn"
          )
            setAnalysis(updated.analysis);
          if (updated.index !== r.index) {
            setSelected("");
            setAnswer("");
          }
        }
      } catch (e) {
        if (unavailable(e)) {
          setOffline(true);
          setStatus("Browser draft only");
        } else setStatus("Save needs attention");
        setNotice((e as Error).message);
      } finally {
        if (action !== "draft") setBusy(false);
      }
    };
    const chained = queue.current.then(task);
    queue.current = chained.catch(() => {});
    await chained;
  }

  useEffect(() => {
    if (!project || !ready.current) return;
    try {
      localStorage.setItem("avow-draft", JSON.stringify(project));
      localStorage.setItem(
        "avow-project-" + project.id,
        JSON.stringify(project),
      );
      if (run && !run.completed)
        localStorage.setItem("avow-run-draft", JSON.stringify(run));
    } catch {
      setNotice(
        "Browser draft storage is full. Download a native backup to preserve your work.",
      );
    }
    setStatus("Unsaved changes");
    saveTimer.current = setTimeout(() => {
      setStatus("Saving…");
      const snapshot = project;
      void api<Project>(`/projects/${snapshot.id}`, snapshot, "PUT")
        .then(async () => {
          setOffline(false);
          if (mode === "learn" && runRef.current && !runRef.current.completed)
            await runAction("draft");
          else if (revisionRef.current === snapshot.revision)
            setStatus("Saved locally");
        })
        .catch((e) => {
          if (unavailable(e)) {
            setOffline(true);
            setStatus("Browser draft only");
          } else setStatus("Save needs attention");
          setNotice((e as Error).message);
        });
    }, 700);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [project?.revision, project?.id, run?.id, run?.index, mode]);

  const unfinishedRun = run && !run.completed ? run : null;
  const activeRun = mode === "learn" ? unfinishedRun : null;
  const circuit = activeRun?.circuit ?? project?.circuit ?? emptyCircuit(),
    diagram = activeRun?.avow ?? project?.avow ?? emptyDiagram();
  const exercise = activeRun
    ? activeRun.tutorial.exercises[activeRun.index]
    : project?.tutorial.exercises[exerciseIndex];
  const circuitLocked =
      !!activeRun &&
      (!exercise?.modify_circuit || activeRun.pending_completion || busy),
    avowLocked =
      !!activeRun &&
      (!exercise?.modify_avow || activeRun.pending_completion || busy);

  function updateWorkspace(fn: (p: Project) => Project) {
    const p = projectRef.current;
    if (!p) return;
    try {
      const current = {
        ...p,
        circuit:
          mode === "learn" && runRef.current && !runRef.current.completed
            ? runRef.current.circuit
            : p.circuit,
        avow:
          mode === "learn" && runRef.current && !runRef.current.completed
            ? runRef.current.avow
            : p.avow,
      };
      const next = fn(clone(current));
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      if (mode === "learn" && runRef.current && !runRef.current.completed) {
        setRun({ ...runRef.current, circuit: next.circuit, avow: next.avow });
        setProject({ ...p, display: next.display, revision: p.revision + 1 });
      } else setProject({ ...next, revision: p.revision + 1 });
      setAnalysis(null);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  function editBox(fn: (b: Box) => Box) {
    if (avowLocked) return;
    updateWorkspace((p) => {
      const b = p.avow.boxes.find((b) => "a:" + b.component === selected);
      if (!b) return p;
      const next = fitBox(fn(b), p.avow, true);
      if (!next)
        throw new Error(
          "That held property cannot fit without overlapping. Move a box or release its constraint.",
        );
      return {
        ...p,
        avow: {
          ...p.avow,
          boxes: p.avow.boxes.map((o) =>
            o.component === b.component ? next : o,
          ),
        },
      };
    });
  }
  function editComponent(fn: (c: Component) => Component) {
    if (circuitLocked) return;
    updateWorkspace((p) => ({
      ...p,
      circuit: {
        ...p.circuit,
        components: p.circuit.components.map((c) =>
          "c:" + c.id === selected ? fn(c) : c,
        ),
      },
    }));
  }
  function removeSelected() {
    if (selected.startsWith("a:") && !avowLocked)
      updateWorkspace((p) => ({
        ...p,
        avow: {
          ...p.avow,
          boxes: p.avow.boxes.filter((b) => "a:" + b.component !== selected),
        },
      }));
    if (
      (selected.startsWith("c:") || selected.startsWith("j:")) &&
      !circuitLocked
    )
      updateWorkspace((p) => ({
        ...p,
        circuit: removeElement(p.circuit, selected.slice(2)),
      }));
    if (selected.startsWith("w:") && !circuitLocked)
      updateWorkspace((p) => ({
        ...p,
        circuit: {
          ...p.circuit,
          wires: p.circuit.wires.filter((w) => "w:" + w.id !== selected),
        },
      }));
    setSelected("");
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement).matches(
          "input,textarea,select,[contenteditable]",
        ) ||
        !selected
      )
        return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
      }
      if (e.key === "Escape") setSelected("");
      if (e.key.toLowerCase() === "r" && selected.startsWith("c:"))
        editComponent((c) => ({ ...c, orientation: (c.orientation + 1) % 4 }));
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0,
          dy = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
        if (selected.startsWith("a:")) {
          const stepX = project?.display.snap
            ? (axisGrid(diagram.current).step * W) / diagram.current
            : 1;
          const stepY = project?.display.snap
            ? (axisGrid(diagram.voltage).step * H) / diagram.voltage
            : 1;
          editBox((b) => ({
            ...b,
            x: b.x + dx * stepX,
            y: b.y + dy * stepY,
          }));
        }
        if (selected.startsWith("c:") && !circuitLocked)
          updateWorkspace((p) => {
            const c = p.circuit.components.find(
              (c) => "c:" + c.id === selected,
            )!;
            return {
              ...p,
              circuit: moveComponent(p.circuit, c.id, c.x + dx, c.y - dy),
            };
          });
        if (selected.startsWith("j:") && !circuitLocked)
          updateWorkspace((p) => {
            const j = p.circuit.junctions.find(
              (j) => "j:" + j.id === selected,
            )!;
            const x = clamp(j.x + dx, 0, 8),
              y = clamp(j.y - dy, 0, 10);
            if (
              [...p.circuit.components, ...p.circuit.junctions].some(
                (o) => o.id !== j.id && o.x === x && o.y === y,
              )
            )
              return p;
            return {
              ...p,
              circuit: {
                ...p.circuit,
                junctions: p.circuit.junctions.map((o) =>
                  o.id === j.id ? { ...o, x, y } : o,
                ),
              },
            };
          });
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [selected, project?.revision, run?.pending_completion, busy, mode]);

  async function check(kind: "circuit" | "avow") {
    if (activeRun && kind === "avow") {
      await runAction("submit");
      return;
    }
    if (!project) return;
    setBusy(true);
    const rev = project.revision;
    const checkedMode = mode;
    try {
      const result = await api<Analysis>(`/analyze/${kind}`, {
        revision: rev,
        circuit,
        avow: diagram,
        checks,
      });
      if (revisionRef.current === rev && modeRef.current === checkedMode) {
        setAnalysisKind(kind);
        setAnalysis(result);
      }
      setOffline(false);
    } catch (e) {
      if (unavailable(e)) setOffline(true);
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function start(index = 0) {
    if (!project) return;
    setBusy(true);
    try {
      const r = await api<Run>("/runs", { project, index });
      setRun(r);
      setMode("learn");
      setSelected("");
      setAnalysis(null);
      setOffline(false);
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function backup(format = "native") {
    if (!project) return;
    const snapshot = { ...project, circuit, avow: diagram };
    if (format === "native") {
      download(
        new Blob([JSON.stringify(snapshot, null, 2)], {
          type: "application/json",
        }),
        "project.avow.json",
      );
      return;
    }
    try {
      const response = await fetch(apiUrl(`/export/${format}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshot),
      });
      if (!response.ok) throw new Error(await readError(response));
      download(
        await response.blob(),
        format === "legacy" ? "avow-tutorial.zip" : `exploration.${format}`,
      );
      if (format === "legacy")
        setNotice(
          "Legacy bundles preserve starting diagrams and original checks. Keep a native copy for course titles, reference solutions, and display settings.",
        );
    } catch (e) {
      setNotice((e as Error).message);
    }
  }
  async function importFiles(list: FileList | null) {
    if (!list?.length || unfinishedRun) return;
    setBusy(true);
    const body = new FormData();
    Array.from(list).forEach((f) => body.append("files", f));
    body.append("base", JSON.stringify(project));
    try {
      const response = await fetch(apiUrl("/import"), {
        method: "POST",
        credentials: "same-origin",
        body,
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      const next = data as Project;
      setProject({
        ...next,
        revision: Math.max(next.revision, project?.revision ?? 0) + 1,
      });
      setAnalysis(null);
      setSelected("");
      setExerciseIndex(0);
      setNotice("Imported successfully. Original files remain unchanged.");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
      if (importInput.current) importInput.current.value = "";
    }
  }
  function updateExercise(fn: (e: Exercise) => Exercise) {
    if (!project || !exercise) return;
    setProject({
      ...project,
      revision: project.revision + 1,
      tutorial: {
        ...project.tutorial,
        exercises: project.tutorial.exercises.map((e, i) =>
          i === exerciseIndex ? fn(clone(e)) : e,
        ),
      },
    });
  }
  function loadExercise(index: number) {
    if (!project) return;
    const e = project.tutorial.exercises[index];
    setExerciseIndex(index);
    setProject({
      ...project,
      circuit: clone(e.circuit),
      avow: clone(e.avow),
      revision: project.revision + 1,
    });
    setSelected("");
    setAnalysis(null);
  }
  function moveExercise(delta: number) {
    if (!project) return;
    const es = [...project.tutorial.exercises],
      to = exerciseIndex + delta;
    if (to < 0 || to >= es.length) return;
    [es[to], es[exerciseIndex]] = [es[exerciseIndex], es[to]];
    setProject({
      ...project,
      revision: project.revision + 1,
      tutorial: { ...project.tutorial, exercises: es },
    });
    setExerciseIndex(to);
  }
  async function openProjects() {
    setFilesOpen(!filesOpen);
    const drafts: Record<
      string,
      { id: string; name: string; updated: number }
    > = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (key.startsWith("avow-project-")) {
        const p = browserProject(key.slice(13));
        if (p) drafts[p.id] = { id: p.id, name: p.name, updated: 0 };
      }
    }
    try {
      for (const p of await api<
        { id: string; name: string; updated: number }[]
      >("/projects"))
        drafts[p.id] ??= p;
    } catch (e) {
      setNotice("The backend is unavailable. Showing browser drafts.");
    }
    setSavedProjects(Object.values(drafts));
  }
  async function openSavedProject(id: string) {
    let next = browserProject(id);
    try {
      const saved = await api<Project>(`/projects/${id}`);
      if (!next || saved.revision > next.revision) next = saved;
    } catch (e) {
      if (!next) {
        setNotice((e as Error).message);
        return;
      }
    }
    if (next) {
      setProject(next);
      setExerciseIndex(0);
      setFilesOpen(false);
      setSelected("");
      setAnalysis(null);
    }
  }
  if (!project)
    return (
      <div className="loading">
        <Zap />
        <p>Opening your circuit studio…</p>
      </div>
    );
  const chosenBox = diagram.boxes.find((b) => "a:" + b.component === selected),
    chosenComponent = circuit.components.find((c) => "c:" + c.id === selected);
  const selectedQuantities = chosenBox ? quantities(chosenBox, diagram) : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(e) => e.preventDefault()}>
          <span className="brand-mark">
            <Zap size={20} />
          </span>
          <span>
            AVOW<span className="brand-sub">CIRCUIT LEARNING STUDIO</span>
          </span>
        </a>
        <nav aria-label="Workspace mode">
          {[
            ["explore", "Explore"],
            ["learn", "Learn"],
            ["author", "Author"],
          ].map(([key, label]) => (
            <button
              key={key}
              className={mode === key ? "active" : ""}
              onClick={() => {
                if (key === mode) return;
                if (activeRun) void runAction("draft");
                setMode(key as typeof mode);
                setSelected("");
                setAnalysis(null);
                if (key === "author" && project.tutorial.exercises.length)
                  loadExercise(exerciseIndex);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="top-actions">
          <span className={`save-status ${offline ? "offline" : ""}`}>
            <span />
            {status}
          </span>
          <Button title="Help" onClick={() => setHelp(true)}>
            <Info size={17} />
          </Button>
        </div>
      </header>
      <main>
        <div className="page-heading">
          <div>
            <span className="eyebrow">AMPS · VOLTS · OHMS · WATTS</span>
            <h1>
              Make electricity <em>make sense.</em>
            </h1>
            <p>
              Build a circuit. Shape its diagram. Discover how the two connect.
            </p>
          </div>
          <div className="document-actions">
            <Button
              disabled={!!unfinishedRun}
              onClick={() => {
                setProject(blankProject());
                setSelected("");
                setAnalysis(null);
                setExerciseIndex(0);
              }}
            >
              <FilePlus2 size={15} />
              New
            </Button>
            <Button disabled={!!unfinishedRun} onClick={openProjects}>
              <FolderOpen size={15} />
              Open
            </Button>
            <Button onClick={() => void backup()}>
              <Download size={15} />
              Save a copy
            </Button>
          </div>
        </div>
        <div className="document-row">
          <input
            className="project-name"
            aria-label="Project name"
            value={project.name}
            disabled={!!activeRun}
            onChange={(e) =>
              setProject({
                ...project,
                name: e.target.value,
                revision: project.revision + 1,
              })
            }
          />
          <span className="local-tag">LOCAL WORKSPACE</span>
          <span className="mobile-save-status">{status}</span>
          <div className="spacer" />
          <Button
            className="text-button"
            disabled={!!unfinishedRun}
            onClick={() => importInput.current?.click()}
          >
            Import files
          </Button>
          <select
            aria-label="Export format"
            value=""
            onChange={(e) => {
              void backup(e.target.value);
              e.target.value = "";
            }}
          >
            <option value="" disabled>
              Export…
            </option>
            <option value="cct">Circuit (.cct)</option>
            <option value="avo">AVOW (.avo)</option>
            <option value="legacy">Tutorial bundle (.zip)</option>
          </select>
          <input
            hidden
            ref={importInput}
            type="file"
            multiple
            accept=".json,.zip,.cct,.avo,.tut"
            onChange={(e) => void importFiles(e.target.files)}
          />
        </div>
        {filesOpen && (
          <div className="file-drawer">
            <h3>Saved projects</h3>
            {savedProjects.length === 0 && (
              <p>No saved projects yet. Your current work autosaves locally.</p>
            )}
            {savedProjects.map((p) => (
              <div key={p.id}>
                <Button
                  onClick={() => {
                    void openSavedProject(p.id);
                  }}
                >
                  <FolderOpen size={14} />
                  {p.name}
                </Button>
                <Button
                  disabled={offline}
                  title={`Delete ${p.name}`}
                  onClick={() => {
                    void api(`/projects/${p.id}`, undefined, "DELETE")
                      .then(() => {
                        localStorage.removeItem("avow-project-" + p.id);
                        setSavedProjects(
                          savedProjects.filter((x) => x.id !== p.id),
                        );
                      })
                      .catch((e) => setNotice((e as Error).message));
                  }}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            <Info size={16} />
            <span>{notice}</span>
            <button aria-label="Dismiss notice" onClick={() => setNotice("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {mode !== "learn" && unfinishedRun && (
          <section className="course-banner">
            <div className="course-icon">
              <GraduationCap size={28} />
            </div>
            <div>
              <span className="eyebrow">TUTORIAL IN PROGRESS</span>
              <h2>{unfinishedRun.tutorial.title}</h2>
              <p>
                Your exercise and score are preserved. Return to Learn to
                continue, or quit to open a different project.
              </p>
            </div>
            <Button
              onClick={() => void runAction("quit")}
              disabled={busy || offline}
            >
              Quit tutorial
            </Button>
            <Button
              className="primary"
              onClick={() => {
                setMode("learn");
                setSelected("");
                setAnalysis(null);
              }}
            >
              Resume tutorial
            </Button>
          </section>
        )}
        {mode === "learn" && !activeRun && (!run || !run.completed) && (
          <section className="course-banner">
            <div className="course-icon">
              <GraduationCap size={28} />
            </div>
            <div>
              <span className="eyebrow">A GUIDED PLACE TO START</span>
              <h2>{project.tutorial.title}</h2>
              <p>
                {project.tutorial.description ||
                  "Practice with the exercises in this project."}
              </p>
            </div>
            <Button
              className="primary"
              disabled={!project.tutorial.exercises.length || busy || offline}
              onClick={() => void start(0)}
            >
              <Play size={15} />
              Start tutorial
            </Button>
          </section>
        )}
        {run?.completed && (
          <section className="results">
            <div className="result-heading">
              <div>
                <span className="eyebrow">YOUR LEARNING JOURNEY</span>
                <h2>Tutorial results</h2>
              </div>
              <Button
                onClick={() => {
                  setRun(null);
                  setAnalysis(null);
                  setMode("explore");
                }}
              >
                Back to exploration
              </Button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Exercise</th>
                  <th>Hints</th>
                  <th>Time</th>
                  <th>Score</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {run.results.map((r) => (
                  <tr key={r.exercise_id}>
                    <td>{r.label}</td>
                    <td>{r.hints}</td>
                    <td>{Math.round(r.seconds)}s</td>
                    <td>{r.score}/10</td>
                    <td>{r.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Button
              onClick={() =>
                download(
                  new Blob([JSON.stringify(run.results, null, 2)], {
                    type: "application/json",
                  }),
                  "avow-results.json",
                )
              }
            >
              <Download size={14} />
              Download results
            </Button>
          </section>
        )}
        <div className="workspace">
          <aside className="sidebar">
            {mode === "explore" && (
              <section className="intro-card">
                <div className="circle-icon">
                  <Zap size={18} />
                </div>
                <span className="eyebrow">THINK IN DIAGRAMS</span>
                <h2>
                  A different way
                  <br />
                  to see a circuit.
                </h2>
                <p>
                  An AVOW box turns four electrical properties into one picture.
                </p>
                <div className="property-key">
                  <div>
                    <i className="key-vertical" />
                    <span>Height</span>
                    <strong>Voltage</strong>
                  </div>
                  <div>
                    <i className="key-horizontal" />
                    <span>Width</span>
                    <strong>Current</strong>
                  </div>
                  <div>
                    <i className="key-slope" />
                    <span>Slope</span>
                    <strong>Resistance</strong>
                  </div>
                  <div>
                    <i className="key-area" />
                    <span>Area</span>
                    <strong>Power</strong>
                  </div>
                </div>
                <Button className="link-button" onClick={() => setHelp(true)}>
                  How AVOW works <ChevronRight size={14} />
                </Button>
              </section>
            )}
            {mode === "learn" && activeRun && exercise && (
              <section className="tutorial-card">
                <div className="tutorial-top">
                  <span className="eyebrow">
                    EXERCISE {activeRun.index + 1} /{" "}
                    {activeRun.tutorial.exercises.length}
                  </span>
                  <span className="score">
                    {activeRun.score}
                    <small>/10</small>
                  </span>
                </div>
                <h2>{exercise.label}</h2>
                <p>{exercise.question}</p>
                {exercise.checks.text && (
                  <label className="field">
                    <span>Your answer</span>
                    <input
                      aria-label="Your answer"
                      value={answer}
                      onChange={(e) => setAnswer(e.target.value)}
                      disabled={busy || activeRun.pending_completion}
                    />
                  </label>
                )}
                {exercise.hints
                  .slice(0, activeRun.hints_shown)
                  .map((hint, i) => (
                    <div className="hint" key={i}>
                      <BookOpen size={15} />
                      <span>{hint}</span>
                    </div>
                  ))}
                <Button
                  className="wide"
                  disabled={
                    busy ||
                    offline ||
                    activeRun.pending_completion ||
                    activeRun.hints_shown >= exercise.hints.length
                  }
                  onClick={() => void runAction("hint")}
                >
                  <BookOpen size={14} />
                  Show hint <span className="cost">−1 point</span>
                </Button>
                <div className="tutorial-options">
                  <Button
                    disabled={busy || offline || activeRun.pending_completion}
                    onClick={() => void runAction("skip")}
                  >
                    Skip exercise
                  </Button>
                  <Button
                    disabled={busy || offline}
                    onClick={() => void runAction("quit")}
                  >
                    Quit
                  </Button>
                </div>
                <p className="small-text">
                  {exercise.modify_circuit
                    ? "Circuit editing enabled"
                    : "Circuit locked"}{" "}
                  ·{" "}
                  {exercise.modify_avow
                    ? "AVOW editing enabled"
                    : "AVOW locked"}
                </p>
              </section>
            )}
            {mode === "learn" && !activeRun && (
              <section className="lesson-list">
                <span className="eyebrow">THE COURSE</span>
                {project.tutorial.exercises.map((e, i) => (
                  <button
                    key={e.id}
                    disabled={busy || offline}
                    onClick={() => void start(i)}
                  >
                    <span>{String(i + 1).padStart(2, "0")}</span>
                    <div>{e.label}</div>
                    <ChevronRight size={14} />
                  </button>
                ))}
                <p className="small-text">
                  Newly authored lessons, based on the AVOW manual.
                </p>
              </section>
            )}
            {mode === "author" && (
              <section className="author-card">
                <div className="section-title">
                  <span className="eyebrow">TUTORIAL AUTHORING</span>
                  <Button
                    disabled={project.tutorial.exercises.length >= 30}
                    title="Add exercise"
                    onClick={() => {
                      const e = blankExercise();
                      e.circuit = clone(circuit);
                      e.avow = clone(diagram);
                      setProject({
                        ...project,
                        revision: project.revision + 1,
                        tutorial: {
                          ...project.tutorial,
                          exercises: [...project.tutorial.exercises, e],
                        },
                      });
                      setExerciseIndex(project.tutorial.exercises.length);
                    }}
                  >
                    <Plus size={15} />
                  </Button>
                </div>
                <Button
                  className="wide"
                  disabled={!!unfinishedRun}
                  onClick={() => {
                    const next = blankProject();
                    next.name = "My tutorial";
                    next.circuit = clone(circuit);
                    next.avow = clone(diagram);
                    setProject(next);
                    setExerciseIndex(0);
                    setSelected("");
                    setAnalysis(null);
                  }}
                >
                  <FilePlus2 size={14} />
                  New tutorial
                </Button>
                <label className="field">
                  <span>Course title</span>
                  <input
                    aria-label="Course title"
                    value={project.tutorial.title}
                    onChange={(e) =>
                      setProject({
                        ...project,
                        revision: project.revision + 1,
                        tutorial: {
                          ...project.tutorial,
                          title: e.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Course description</span>
                  <textarea
                    aria-label="Course description"
                    rows={2}
                    value={project.tutorial.description}
                    onChange={(e) =>
                      setProject({
                        ...project,
                        revision: project.revision + 1,
                        tutorial: {
                          ...project.tutorial,
                          description: e.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span>Exercise</span>
                  <select
                    aria-label="Selected exercise"
                    value={exerciseIndex}
                    onChange={(e) => loadExercise(Number(e.target.value))}
                  >
                    {project.tutorial.exercises.map((e, i) => (
                      <option key={e.id} value={i}>
                        {i + 1}. {e.label}
                      </option>
                    ))}
                  </select>
                </label>
                {exercise ? (
                  <>
                    <div className="author-actions">
                      <Button
                        title="Move exercise up"
                        disabled={exerciseIndex === 0}
                        onClick={() => moveExercise(-1)}
                      >
                        <ArrowUp size={14} />
                      </Button>
                      <Button
                        title="Move exercise down"
                        disabled={
                          exerciseIndex ===
                          project.tutorial.exercises.length - 1
                        }
                        onClick={() => moveExercise(1)}
                      >
                        <ArrowDown size={14} />
                      </Button>
                      <Button
                        title="Delete exercise"
                        onClick={() => {
                          const es = project.tutorial.exercises.filter(
                              (_, i) => i !== exerciseIndex,
                            ),
                            index = Math.max(0, exerciseIndex - 1),
                            next = es[index];
                          setProject({
                            ...project,
                            revision: project.revision + 1,
                            tutorial: { ...project.tutorial, exercises: es },
                            circuit: clone(next?.circuit ?? emptyCircuit()),
                            avow: clone(next?.avow ?? emptyDiagram()),
                          });
                          setExerciseIndex(index);
                          setSelected("");
                          setAnalysis(null);
                        }}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    <label className="field">
                      <span>Exercise name</span>
                      <input
                        aria-label="Exercise name"
                        value={exercise.label}
                        onChange={(e) =>
                          updateExercise((x) => ({
                            ...x,
                            label: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Question</span>
                      <textarea
                        aria-label="Question"
                        rows={3}
                        value={exercise.question}
                        onChange={(e) =>
                          updateExercise((x) => ({
                            ...x,
                            question: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Hints · one per line</span>
                      <textarea
                        aria-label="Hints"
                        rows={3}
                        value={exercise.hints.join("\n")}
                        onChange={(e) =>
                          updateExercise((x) => ({
                            ...x,
                            hints: e.target.value
                              .split("\n")
                              .filter((line) => line.trim()),
                          }))
                        }
                      />
                    </label>
                    <div className="field">
                      <span>Checks</span>
                      {Object.entries(exercise.checks).map(([name, value]) => (
                        <Toggle
                          key={name}
                          label={
                            {
                              complete: "Complete rectangle",
                              components: "Matching components",
                              values: "Resistance values",
                              connections: "Matching connections",
                              text: "Text answer",
                            }[name]!
                          }
                          value={value}
                          onChange={(v) =>
                            updateExercise((x) => ({
                              ...x,
                              checks: { ...x.checks, [name]: v },
                            }))
                          }
                        />
                      ))}
                    </div>
                    <label className="field">
                      <span>Accepted answers · space separated</span>
                      <input
                        aria-label="Accepted answers"
                        value={exercise.answers.join(" ")}
                        onChange={(e) =>
                          updateExercise((x) => ({
                            ...x,
                            answers: e.target.value
                              .split(/\s+/)
                              .filter(Boolean),
                          }))
                        }
                      />
                    </label>
                    <Toggle
                      label="Allow circuit editing"
                      value={exercise.modify_circuit}
                      onChange={(v) =>
                        updateExercise((x) => ({ ...x, modify_circuit: v }))
                      }
                    />
                    <Toggle
                      label="Allow AVOW editing"
                      value={exercise.modify_avow}
                      onChange={(v) =>
                        updateExercise((x) => ({ ...x, modify_avow: v }))
                      }
                    />
                    <Toggle
                      label="Omit circuit in legacy export (no_cct)"
                      value={exercise.no_cct}
                      onChange={(v) => {
                        updateExercise((x) => ({
                          ...x,
                          no_cct: v,
                          circuit: v ? emptyCircuit() : x.circuit,
                        }));
                        if (v)
                          updateWorkspace((p) => ({
                            ...p,
                            circuit: emptyCircuit(),
                          }));
                      }}
                    />
                    <Toggle
                      label="Omit AVOW diagram in legacy export (no_avow)"
                      value={exercise.no_avow}
                      onChange={(v) => {
                        updateExercise((x) => ({
                          ...x,
                          no_avow: v,
                          avow: v ? emptyDiagram() : x.avow,
                        }));
                        if (v)
                          updateWorkspace((p) => ({
                            ...p,
                            avow: emptyDiagram(),
                          }));
                      }}
                    />
                    <details>
                      <summary>Feedback for each failed check</summary>
                      {["complete", "components", "values", "connections"].map(
                        (name) => (
                          <label className="field" key={name}>
                            <span>{name}</span>
                            <textarea
                              aria-label={`${name} feedback`}
                              rows={2}
                              value={exercise.feedback[name] ?? ""}
                              onChange={(e) =>
                                updateExercise((x) => ({
                                  ...x,
                                  feedback: {
                                    ...x.feedback,
                                    [name]: e.target.value,
                                  },
                                }))
                              }
                            />
                          </label>
                        ),
                      )}
                    </details>
                    <Button
                      className="wide"
                      onClick={() => {
                        const emptyCct =
                          circuit.components.length === 0 &&
                          circuit.junctions.length === 0 &&
                          circuit.wires.length === 0;
                        const emptyAvow = diagram.boxes.length === 0;
                        updateExercise((e) => ({
                          ...e,
                          circuit: clone(circuit),
                          avow: clone(diagram),
                          no_cct: emptyCct,
                          no_avow: emptyAvow,
                        }));
                        setNotice(
                          "This workspace is now the exercise’s starting state.",
                        );
                      }}
                    >
                      <Save size={14} />
                      Capture starting diagrams
                    </Button>
                    <p className="small-text">
                      Diagram edits stay in the workspace until you capture
                      them.
                    </p>
                    {exercise.solution_avow && exercise.solution_circuit && (
                      <Button
                        className="wide"
                        onClick={() => {
                          updateWorkspace((p) => ({
                            ...p,
                            circuit: clone(exercise.solution_circuit!),
                            avow: clone(exercise.solution_avow!),
                          }));
                          setSelected("");
                        }}
                      >
                        Load reference solution
                      </Button>
                    )}
                    <Button
                      className="wide"
                      onClick={() =>
                        updateExercise((e) => ({
                          ...e,
                          solution_circuit: clone(circuit),
                          solution_avow: clone(diagram),
                        }))
                      }
                    >
                      Capture reference solution
                    </Button>
                    <Button
                      className="wide"
                      disabled={busy || offline || !!unfinishedRun}
                      title={
                        unfinishedRun
                          ? "Quit the current tutorial before starting another preview"
                          : undefined
                      }
                      onClick={() => void start(exerciseIndex)}
                    >
                      <Play size={14} />
                      Preview this exercise
                    </Button>
                  </>
                ) : (
                  <p>Add an exercise to start authoring.</p>
                )}
              </section>
            )}
            <section className="settings-card">
              <div className="section-title">
                <span className="eyebrow">SOURCE & SCALES</span>
                <Settings2 size={15} />
              </div>
              <label className="field">
                <span>Source type</span>
                <select
                  aria-label="Source type"
                  value={circuit.source_kind}
                  disabled={circuitLocked}
                  onChange={(e) =>
                    updateWorkspace((p) => ({
                      ...p,
                      circuit: {
                        ...p.circuit,
                        source_kind: e.target.value as Circuit["source_kind"],
                      },
                    }))
                  }
                >
                  <option value="voltage">Constant voltage</option>
                  <option value="current">Constant current</option>
                </select>
              </label>
              <div className="two-fields">
                <Numeric
                  label="Voltage · V"
                  value={diagram.voltage}
                  min={0.1}
                  max={10}
                  disabled={avowLocked}
                  onChange={(v) =>
                    updateWorkspace((p) => ({
                      ...p,
                      avow: scaleDiagram(p.avow, v, p.avow.current),
                    }))
                  }
                />
                <Numeric
                  label="Current · A"
                  value={diagram.current}
                  min={0.1}
                  max={10}
                  disabled={avowLocked}
                  onChange={(i) =>
                    updateWorkspace((p) => ({
                      ...p,
                      avow: scaleDiagram(p.avow, p.avow.voltage, i),
                    }))
                  }
                />
              </div>
              <Toggle
                label="Hold voltage boundary"
                value={diagram.hold_voltage}
                disabled={avowLocked}
                onChange={(hold_voltage) =>
                  updateWorkspace((p) => ({
                    ...p,
                    avow: { ...p.avow, hold_voltage },
                  }))
                }
              />
              <Toggle
                label="Hold current boundary"
                value={diagram.hold_current}
                disabled={avowLocked}
                onChange={(hold_current) =>
                  updateWorkspace((p) => ({
                    ...p,
                    avow: { ...p.avow, hold_current },
                  }))
                }
              />
              <Toggle
                label="Snap AVOW to grid"
                value={project.display.snap}
                onChange={(snap) =>
                  updateWorkspace((p) => ({
                    ...p,
                    display: { ...p.display, snap },
                  }))
                }
              />
            </section>
          </aside>
          <div className="workspace-main">
            <div className="editors">
              <CircuitEditor
                circuit={circuit}
                diagram={diagram}
                display={project.display}
                selected={selected}
                onSelect={setSelected}
                onDelete={removeSelected}
                onChange={(circuit) =>
                  updateWorkspace((p) => ({ ...p, circuit }))
                }
                locked={circuitLocked}
                issues={analysis}
              />
              <AvowEditor
                diagram={diagram}
                circuit={circuit}
                display={project.display}
                selected={selected}
                onSelect={setSelected}
                onDelete={removeSelected}
                onChange={(avow) => updateWorkspace((p) => ({ ...p, avow }))}
                locked={avowLocked}
                issues={analysis}
                showSummary={analysisKind === "avow"}
              />
            </div>
            <div className="display-row">
              <span>Show in circuit</span>
              <Toggle
                label="Ohms"
                value={project.display.resistance}
                onChange={(resistance) =>
                  updateWorkspace((p) => ({
                    ...p,
                    display: { ...p.display, resistance },
                  }))
                }
              />
              <Toggle
                label="Solder"
                value={project.display.solder}
                onChange={(solder) =>
                  updateWorkspace((p) => ({
                    ...p,
                    display: { ...p.display, solder },
                  }))
                }
              />
              <i />
              <span>Show in AVOW</span>
              {(["volts", "amps", "ohms", "watts"] as const).map((name) => (
                <Toggle
                  key={name}
                  label={name[0].toUpperCase() + name.slice(1)}
                  value={project.display[name]}
                  onChange={(v) =>
                    updateWorkspace((p) => ({
                      ...p,
                      display: { ...p.display, [name]: v },
                    }))
                  }
                />
              ))}
            </div>
            <section className="properties-panel">
              <div className="properties-head">
                <div>
                  <span className="eyebrow">INSPECT & ADJUST</span>
                  <h3>
                    {chosenBox
                      ? `${labelFor(circuit, chosenBox.component)} · AVOW box`
                      : chosenComponent
                        ? `${chosenComponent.label} · Circuit component`
                        : selected.startsWith("j:")
                          ? "Circuit junction"
                          : selected.startsWith("w:")
                            ? "Circuit wire"
                            : "The details are in the diagram."}
                  </h3>
                </div>
                {selected && selected !== "s:source" && (
                  <Button
                    disabled={
                      selected.startsWith("a:") ? avowLocked : circuitLocked
                    }
                    onClick={removeSelected}
                  >
                    <Trash2 size={14} />
                    {selected.startsWith("a:") || selected.startsWith("c:")
                      ? "Return to palette"
                      : "Delete"}
                  </Button>
                )}
              </div>
              {chosenBox && selectedQuantities ? (
                <>
                  <div className="quantity-grid">
                    {Object.entries(selectedQuantities).map(([name, value]) => (
                      <div key={name}>
                        <span>{name}</span>
                        <strong>
                          {fmt(value)}{" "}
                          <small>
                            {
                              {
                                voltage: "V",
                                current: "A",
                                resistance: "Ω",
                                power: "W",
                              }[name]
                            }
                          </small>
                        </strong>
                      </div>
                    ))}
                  </div>
                  <div className="box-properties">
                    <label className="field">
                      <span>Hold a property</span>
                      <select
                        aria-label="Hold a property"
                        value={chosenBox.constraint?.kind ?? "none"}
                        disabled={avowLocked}
                        onChange={(e) =>
                          editBox((b) => ({
                            ...b,
                            constraint:
                              e.target.value === "none"
                                ? null
                                : {
                                    kind: e.target.value as NonNullable<
                                      Box["constraint"]
                                    >["kind"],
                                    value:
                                      selectedQuantities[
                                        e.target
                                          .value as keyof typeof selectedQuantities
                                      ],
                                  },
                          }))
                        }
                      >
                        <option value="none">Free box</option>
                        <option value="resistance">Resistance · Ω</option>
                        <option value="voltage">Voltage · V</option>
                        <option value="current">Current · A</option>
                        <option value="power">Power · W</option>
                      </select>
                    </label>
                    {chosenBox.constraint && (
                      <Numeric
                        label="Held value"
                        value={chosenBox.constraint.value}
                        min={0.01}
                        max={
                          {
                            resistance: 50,
                            voltage: diagram.voltage,
                            current: diagram.current,
                            power: diagram.voltage * diagram.current,
                          }[chosenBox.constraint.kind]
                        }
                        disabled={avowLocked}
                        onChange={(value) =>
                          editBox((b) => ({
                            ...b,
                            constraint: { ...b.constraint!, value },
                          }))
                        }
                      />
                    )}
                    <Numeric
                      label="Box voltage · V"
                      value={Number(selectedQuantities.voltage.toFixed(4))}
                      min={0.01}
                      max={diagram.voltage}
                      disabled={
                        avowLocked || chosenBox.constraint?.kind === "voltage"
                      }
                      onChange={(v) =>
                        editBox((b) => {
                          const height = (v * H) / diagram.voltage;
                          if (b.constraint?.kind === "resistance")
                            return {
                              ...b,
                              height,
                              width:
                                (height * diagram.voltage * W) /
                                (H * diagram.current * b.constraint.value),
                            };
                          if (b.constraint?.kind === "power")
                            return {
                              ...b,
                              height,
                              width:
                                (b.constraint.value * W * H) /
                                (height * diagram.voltage * diagram.current),
                            };
                          return { ...b, height };
                        })
                      }
                    />
                    <Numeric
                      label="Box current · A"
                      value={Number(selectedQuantities.current.toFixed(4))}
                      min={0.01}
                      max={diagram.current}
                      disabled={
                        avowLocked || chosenBox.constraint?.kind === "current"
                      }
                      onChange={(i) =>
                        editBox((b) => ({
                          ...b,
                          width: (i * W) / diagram.current,
                        }))
                      }
                    />
                    <Numeric
                      label="Box width"
                      value={chosenBox.width}
                      min={0.01}
                      max={W}
                      disabled={
                        avowLocked || chosenBox.constraint?.kind === "current"
                      }
                      onChange={(width) => editBox((b) => ({ ...b, width }))}
                    />
                    <Numeric
                      label="Box height"
                      value={chosenBox.height}
                      min={0.01}
                      max={H}
                      disabled={
                        avowLocked ||
                        ["voltage", "resistance", "power"].includes(
                          chosenBox.constraint?.kind ?? "",
                        )
                      }
                      onChange={(height) => editBox((b) => ({ ...b, height }))}
                    />
                    <Numeric
                      label="Box x"
                      value={chosenBox.x}
                      min={0}
                      max={W}
                      disabled={avowLocked}
                      onChange={(x) => editBox((b) => ({ ...b, x }))}
                    />
                    <Numeric
                      label="Box y"
                      value={chosenBox.y}
                      min={0}
                      max={H}
                      disabled={avowLocked}
                      onChange={(y) => editBox((b) => ({ ...b, y }))}
                    />
                  </div>
                  <div className="preset-row">
                    <Button
                      disabled={avowLocked}
                      onClick={() =>
                        editBox((b) => ({
                          ...b,
                          x: 0,
                          y: 0,
                          width: W,
                          height: H,
                        }))
                      }
                    >
                      Fill bounds
                    </Button>
                    <Button
                      disabled={avowLocked}
                      onClick={() =>
                        editBox((b) => ({ ...b, width: W / 2, height: H }))
                      }
                    >
                      Half width
                    </Button>
                    <Button
                      disabled={avowLocked}
                      onClick={() =>
                        editBox((b) => ({ ...b, width: W, height: H / 2 }))
                      }
                    >
                      Half height
                    </Button>
                  </div>
                </>
              ) : chosenComponent ? (
                <div className="component-properties">
                  <label className="field">
                    <span>Component type</span>
                    <select
                      aria-label="Component type"
                      value={chosenComponent.kind}
                      disabled={circuitLocked || chosenComponent.id === "R9"}
                      onChange={(e) =>
                        editComponent((c) => ({
                          ...c,
                          kind: e.target.value as Component["kind"],
                          label:
                            (e.target.value === "diode"
                              ? "D"
                              : e.target.value === "variable"
                                ? "r"
                                : "R") + c.id.slice(1),
                        }))
                      }
                    >
                      <option value="resistor">Fixed resistor</option>
                      <option value="variable">Variable resistor</option>
                      <option value="diode">Diode</option>
                    </select>
                  </label>
                  <Numeric
                    label="Resistance · Ω"
                    min={0.01}
                    max={50}
                    value={chosenComponent.resistance}
                    disabled={circuitLocked}
                    onChange={(resistance) =>
                      editComponent((c) => ({ ...c, resistance }))
                    }
                  />
                  <Toggle
                    label="Resistance unknown"
                    value={chosenComponent.resistance === null}
                    disabled={circuitLocked}
                    onChange={(v) =>
                      editComponent((c) => ({ ...c, resistance: v ? null : 5 }))
                    }
                  />
                  <Button
                    disabled={circuitLocked}
                    onClick={() =>
                      editComponent((c) => ({
                        ...c,
                        orientation: (c.orientation + 1) % 4,
                      }))
                    }
                  >
                    <RotateCw size={14} />
                    Rotate
                  </Button>
                </div>
              ) : (
                <p className="property-empty">
                  Select a component or an AVOW box to see its properties. Use
                  arrow keys to move, R to rotate, and Delete to return it to
                  the palette.
                </p>
              )}
            </section>
            <section
              className={`feedback-panel ${analysis ? (analysis.passed ? "success" : "failure") : ""}`}
            >
              <div className="feedback-copy">
                <div className="feedback-icon">
                  {analysis?.passed ? <Check size={20} /> : <Link2 size={20} />}
                </div>
                <div>
                  <span className="eyebrow">CONNECT THE TWO</span>
                  <h3>
                    {analysis
                      ? analysis.passed
                        ? analysisKind === "circuit"
                          ? "Your circuit is connected."
                          : "Your diagrams agree."
                        : analysisKind === "circuit"
                          ? "The circuit needs a connection."
                          : "There’s a relationship to revisit."
                      : "Does your diagram match your circuit?"}
                  </h3>
                  <p>
                    {analysis
                      ? analysis.passed
                        ? analysisKind === "circuit"
                          ? "No loose ends, shorts, or isolated loops were found."
                          : "The enabled checks passed."
                        : exercise?.feedback[analysis.failed_check ?? ""] ||
                          analysis.issues[0]?.message
                      : "Check completeness, components, values, and connections."}
                  </p>
                  {analysis &&
                    analysisKind === "avow" &&
                    analysis.summary && (
                      <p className="summary-readout" data-testid="avow-summary">
                        Composite AVOW: {fmt(analysis.summary.voltage)} V ·{" "}
                        {fmt(analysis.summary.current)} A ·{" "}
                        {analysis.summary.resistance != null
                          ? `${fmt(analysis.summary.resistance)} Ω`
                          : "—"}{" "}
                        · {fmt(analysis.summary.power)} W
                      </p>
                    )}
                </div>
              </div>
              <div className="check-actions">
                {activeRun?.pending_completion ? (
                  <Button
                    className="primary"
                    disabled={busy || offline}
                    onClick={() => void runAction("acknowledge")}
                  >
                    Continue
                    <ChevronRight size={16} />
                  </Button>
                ) : (
                  <>
                    <Button
                      disabled={
                        busy || offline || !!activeRun?.pending_completion
                      }
                      onClick={() => void check("circuit")}
                    >
                      Check circuit
                    </Button>
                    <Button
                      className="primary"
                      disabled={busy || offline}
                      onClick={() => void check("avow")}
                    >
                      <Check size={15} />
                      {busy
                        ? "Checking…"
                        : activeRun
                          ? "Submit answer"
                          : "Check AVOW"}
                    </Button>
                  </>
                )}
              </div>
            </section>
            {analysis && !analysis.passed && analysis.issues.length > 1 && (
              <ul className="issue-list">
                {analysis.issues.slice(1).map((i, n) => (
                  <li key={n}>{i.message}</li>
                ))}
              </ul>
            )}
            <div className="learning-note">
              <span className="note-symbol">V = I × R</span>
              <p>
                One rectangle. Four properties.
                <br />
                <span>
                  In series, boxes stack. In parallel, they sit side by side.
                </span>
              </p>
              <Button
                className="text-button"
                onClick={() => {
                  setMode("learn");
                }}
              >
                Try a guided exercise <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        </div>
      </main>
      <footer>
        <span>AVOW · A visual language for electricity</span>
        <span>Based on AVOW Tutor by Peter Cheng & Sean Wallis, 1995</span>
      </footer>
      {help && (
        <div className="modal-backdrop" onClick={() => setHelp(false)}>
          <section
            className="help-modal"
            role="dialog"
            aria-modal="true"
            aria-label="How AVOW works"
            onClick={(e) => e.stopPropagation()}
          >
            <Button title="Close help" onClick={() => setHelp(false)}>
              <X size={18} />
            </Button>
            <span className="eyebrow">THE LANGUAGE OF AVOW</span>
            <h2>
              Four properties.
              <br />
              One picture.
            </h2>
            <p>
              Height represents voltage V. Width represents current I. The
              diagonal’s slope is resistance R = V/I. The rectangle’s area is
              power P = V×I.
            </p>
            <p>
              Series components stack vertically; parallel components sit side
              by side. A complete diagram forms a filled rectangle touching both
              axes and any held boundaries.
            </p>
            <p>
              Click two circuit terminals to wire them. Double-click a wire to
              insert a junction. Select a component and press R to rotate it.
              Select an AVOW box to adjust dimensions or hold a property.
            </p>
            <p>
              Unknown circuit resistance is excluded from value checks. The
              source symbols and diodes retain the original tutor’s diagram
              rules; this app does not add a general device simulation.
            </p>
            <p>
              During tutorials, incorrect submissions cost two points, new hints
              cost one, and each exercise starts with ten. Editing restrictions
              are enforced by the backend.
            </p>
            <p className="small-text">
              Save a native copy for portable backups. For old lessons, import a
              ZIP containing the .tut file plus cct/ and avow/ companion
              directories. Original lesson files are not included.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
