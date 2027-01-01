"""AVOW 1.0 ASCII/MacRoman data files. No cT runtime or code execution."""

import io
import re
import zipfile

from .models import *

KINDS = [None, "resistance", "voltage", "current", "power"]
CHECK_NAMES = ["complete", "components", "values", "connections", "text"]


def text(data):
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("mac_roman")


def parse_cct(data):
    lines = text(data).splitlines()
    m = re.fullmatch(r"Resistors\s+(\d+)", lines[0]) if lines else None
    if not m or not 1 <= int(m[1]) <= 9:
        raise ValueError("Expected a .cct file beginning 'Resistors 1…9'")
    n = int(m[1])
    components = []
    palette = []
    junctions = []
    joins = []
    mode = "components"
    kind = "voltage"

    def cid(i):
        return SOURCE if i in (-1, n + 1) else f"R{i}" if i <= n else f"J{i}"

    declared_joins = None
    ended = False
    for line in lines[1:]:
        if not line.strip():
            continue
        if line.startswith("Joins "):
            mode = "joins"
            declared_joins = int(line.split()[1])
            continue
        if line.strip() == "End":
            ended = True
            break
        tokens = line.split()
        if not tokens or tokens[0] != ">":
            raise ValueError("Malformed circuit record")
        if mode == "joins":
            if len(tokens) != 5:
                raise ValueError("A join needs two element/end pairs")
            a, ea, b, eb = map(int, tokens[1:])
            joins.append(
                Wire(
                    a=Terminal(component=cid(a), end=ea),
                    b=Terminal(component=cid(b), end=eb),
                )
            )
        else:
            i = int(tokens[1])
            if i <= n:
                if len(tokens) != 7:
                    raise ValueError(
                        "A resistor record needs index, label, resistance, position and orientation"
                    )
                label = tokens[2]
                r = float(tokens[3])
                x, y, o = map(int, tokens[4:])
                c = Component(
                    id=cid(i),
                    label=label,
                    resistance=r or None,
                    x=max(0, x - 1),
                    y=max(0, y - 1),
                    orientation=o,
                    kind="diode"
                    if label.startswith("D")
                    else "variable"
                    if label.startswith("r")
                    else "resistor",
                )
                (palette if x == -1 else components).append(c)
            elif i == n + 1:
                if len(tokens) != 7 or tokens[2] not in ("AC", "DC"):
                    raise ValueError("Invalid source record")
                kind = "current" if tokens[2] == "AC" else "voltage"
            else:
                if len(tokens) != 5 or int(tokens[4]) != 4:
                    raise ValueError("Invalid junction record")
                junctions.append(
                    Junction(id=cid(i), x=int(tokens[2]) - 1, y=int(tokens[3]) - 1)
                )
    if not ended or declared_joins != len(joins):
        raise ValueError("Circuit file is truncated or its join count is incorrect")
    return Circuit(
        components=components,
        palette=palette,
        junctions=junctions,
        wires=joins,
        source_kind=kind,
    )


def parse_avo(data):
    lines = text(data).splitlines()
    if (
        len(lines) < 4
        or not lines[0].startswith("Voltage ")
        or not lines[1].startswith("Current ")
    ):
        raise ValueError("Expected an .avo file beginning 'Voltage' and 'Current'")
    _, v, hv = lines[0].split()
    _, i, hi = lines[1].split()
    if (
        not lines[2].startswith("AVOW Resistors ")
        or not 1 <= int(lines[2].split()[-1]) <= 9
    ):
        raise ValueError("Invalid AVOW component count")
    boxes = []
    ended = False
    for line in lines[3:]:
        if not line.strip():
            continue
        if line.strip() == "End":
            ended = True
            break
        t = line.split()
        if len(t) != 9 or t[0] != ">":
            raise ValueError("Malformed AVOW box record")
        _, index, label, kind, value, x, y, w, h = t
        k = int(kind)
        if k not in range(5):
            raise ValueError("Unknown AVOW constraint code")
        boxes.append(
            AvowBox(
                component=f"R{int(index)}",
                label=label,
                x=float(x) - 256,
                y=318 - float(y),
                width=float(w),
                height=float(h),
                constraint=Constraint(kind=KINDS[k], value=float(value)) if k else None,
            )
        )
    if not ended:
        raise ValueError("AVOW file is truncated")
    return AvowDiagram(
        voltage=float(v),
        current=float(i),
        hold_voltage=bool(int(hv)),
        hold_current=bool(int(hi)),
        boxes=boxes,
    )


class Reader:
    def __init__(self, data):
        self.data = data
        self.pos = 0

    def space(self):
        while (
            self.pos < len(self.data)
            and self.data[self.pos : self.pos + 1] in b" \t\r\n"
        ):
            self.pos += 1

    def integer(self):
        self.space()
        m = re.match(rb"-?\d+", self.data[self.pos :])
        if not m:
            raise ValueError("Missing integer in tutorial file")
        self.pos += len(m[0])
        return int(m[0])

    def string(self):
        n = self.integer()
        if n == 0 and self.data[self.pos : self.pos + 1] in (b"\r", b"\n", b""):
            return ""  # Technical Notes figure 6 omits the space for empty strings.
        if n < 0 or n > 2_000_000 or self.data[self.pos : self.pos + 1] != b" ":
            raise ValueError("Invalid tutorial text length")
        self.pos += 1
        raw = self.data[self.pos : self.pos + n]
        if len(raw) != n:
            raise ValueError("Truncated tutorial text")
        # Text-mode transfers can expand CR into CRLF without updating cT's
        # character counts. Accept that variant when the raw byte count ends
        # in the middle of a record; canonical exports always use CR.
        if self.data[self.pos + n : self.pos + n + 1] not in (b"\r", b"\n", b""):
            end = self.pos
            count = 0
            while count < n and end < len(self.data):
                end += 2 if self.data[end : end + 2] == b"\r\n" else 1
                count += 1
            if count == n and self.data[end : end + 1] in (b"\r", b"\n", b""):
                raw = self.data[self.pos : end]
                n = end - self.pos
        self.pos += n
        # Parse lengths BEFORE normalizing line endings.
        return text(raw).replace("\r\n", "\n").replace("\r", "\n")


def parse_tut(data, files):
    if data.startswith(b"\xef\xbb\xbf"):
        data = data[3:]
    header = b"Tutorial sections "
    if not data.startswith(header):
        raise ValueError("Expected 'Tutorial sections ' in .tut file")
    r = Reader(data)
    r.pos = len(header)
    n = r.integer()
    if not 0 <= n <= 30:
        raise ValueError("Tutorials support up to 30 exercises")
    exercises = []
    missing = []
    for _ in range(n):
        label = r.string()
        question_hints = r.string().split("\n")
        extras = [r.string() for _ in range(5)]
        no_cct, no_avow = r.integer(), r.integer()
        flags = r.integer()
        spares = [r.integer() for _ in range(5)]
        if "/" in label or "\\" in label or label in (".", ".."):
            raise ValueError("Tutorial labels must be safe filenames")
        cp = f"cct/{label}.cct"
        ap = f"avow/{label}.avo"
        if not no_cct and cp not in files:
            missing.append(cp)
        if not no_avow and ap not in files:
            missing.append(ap)
        e = Exercise(
            label=label,
            question=question_hints[0],
            hints=question_hints[1:],
            answers=extras[4].split(),
            feedback={
                name: value for name, value in zip(CHECK_NAMES[:4], extras[:4]) if value
            },
            checks=Checks(
                **{name: bool(flags & (1 << i)) for i, name in enumerate(CHECK_NAMES)}
            ),
            modify_circuit=bool(flags & 32),
            modify_avow=bool(flags & 64),
            legacy_flags=flags,
            legacy_spares=spares,
            no_cct=bool(no_cct),
            no_avow=bool(no_avow),
        )
        if not no_cct and cp in files:
            e.circuit = parse_cct(files[cp])
        if not no_avow and ap in files:
            e.avow = parse_avo(files[ap])
        exercises.append(e)
    if missing:
        raise ValueError(
            "Missing tutorial companion files: "
            + ", ".join(missing)
            + ". Import the complete ZIP bundle or select all companion files."
        )
    return Tutorial(exercises=exercises, title="Imported AVOW tutorial")


def encode(s):
    try:
        return s.encode("mac_roman")
    except UnicodeEncodeError as e:
        raise ValueError(
            "Legacy AVOW files use MacRoman: some text cannot be represented. Use native JSON export or replace the unsupported characters."
        ) from e


def export_cct(circuit):
    # Source file codes reserve 10 for the source and -1 in join records.
    slots = {
        f"R{i}": Component(id=f"R{i}", label="Ri" if i == 9 else f"R{i}", x=0, y=0)
        for i in range(1, 10)
    }
    for c in [*circuit.palette, *circuit.components]:
        if c.id not in slots:
            raise ValueError("Legacy component identifiers must be R1…R9")
        slots[c.id] = c
    active = {c.id for c in circuit.components}
    lines = ["Resistors 9"]
    for i, c in enumerate(slots.values(), 1):
        if any(ch.isspace() for ch in c.label) or len(c.label) != 2:
            raise ValueError(
                "Legacy component labels must contain exactly two characters without spaces"
            )
        lines.append(
            f"> {i} {c.label} {c.resistance or 0:.15g} {c.x + 1 if c.id in active else -1} {c.y + 1} {c.orientation}"
        )
    lines.append(f"> 10 {'AC' if circuit.source_kind == 'current' else 'DC'} 0 0 0 1")
    js = {j.id: i for i, j in enumerate(circuit.junctions, 11)}
    for j in circuit.junctions:
        lines.append(f"> {js[j.id]} {j.x + 1} {j.y + 1} 4")

    def code(cid):
        if cid == SOURCE:
            return -1
        return js[cid] if cid in js else int(cid[1:])

    lines.append(f"Joins {len(circuit.wires)}")
    for w in circuit.wires:
        lines.append(
            f"> {code(w.a.component)} {w.a.end} {code(w.b.component)} {w.b.end}"
        )
    return encode("\r".join([*lines, "End", ""]))


def export_avo(diagram, circuit):
    labels = {c.id: c.label for c in [*circuit.palette, *circuit.components]}
    lines = [
        f"Voltage {diagram.voltage:.15g} {int(diagram.hold_voltage)}",
        f"Current {diagram.current:.15g} {int(diagram.hold_current)}",
        "AVOW Resistors 9",
    ]
    for b in diagram.boxes:
        if not re.fullmatch(r"R[1-9]", b.component):
            raise ValueError("Legacy AVOW boxes must reference R1…R9")
        label = b.label or labels.get(b.component, b.component)
        if len(label) != 2 or any(c.isspace() for c in label):
            raise ValueError("Legacy box labels need exactly two characters")
        k = KINDS.index(b.constraint.kind) if b.constraint else 0
        v = b.constraint.value if b.constraint else 0
        lines.append(
            f"> {b.component[1:]} {label} {k} {v:.15g} {b.x + 256:.15g} {318 - b.y:.15g} {b.width:.15g} {b.height:.15g}"
        )
    return encode("\r".join([*lines, "End", ""]))


def export_bundle(project):
    files = {
        "exploration.cct": export_cct(project.circuit),
        "exploration.avo": export_avo(project.avow, project.circuit),
    }
    out = bytearray(encode(f"Tutorial sections {len(project.tutorial.exercises)}\r"))
    used_labels: set[str] = set()
    exported_cct: dict[str, bytes] = {}
    exported_avo: dict[str, bytes] = {}

    def string(s):
        raw = encode(s.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\r"))
        out.extend(str(len(raw)).encode() + b" " + raw + b"\r")

    for i, e in enumerate(project.tutorial.exercises, 1):
        no_cct = e.no_cct and e.circuit == Circuit()
        no_avow = e.no_avow and e.avow == AvowDiagram()
        cct_bytes = None if no_cct else export_cct(e.circuit)
        avo_bytes = None if no_avow else export_avo(e.avow, e.circuit)
        label = e.label
        invalid = (
            not label
            or any(ch in label for ch in "/\\\x00")
            or label in (".", "..")
        )
        conflict = not invalid and (
            (
                cct_bytes is not None
                and label in exported_cct
                and exported_cct[label] != cct_bytes
            )
            or (
                avo_bytes is not None
                and label in exported_avo
                and exported_avo[label] != avo_bytes
            )
        )
        if invalid or conflict:
            candidate = f"exercise-{i:02}"
            suffix = 1
            while candidate in used_labels:
                suffix += 1
                candidate = f"exercise-{i:02}-{suffix}"
            label = candidate
        used_labels.add(label)
        string(label)
        string("\n".join([e.question, *e.hints]))
        for name in CHECK_NAMES[:4]:
            string(e.feedback.get(name, ""))
        string(" ".join(e.answers))
        flags = (
            sum(
                (1 << i)
                for i, name in enumerate(CHECK_NAMES)
                if getattr(e.checks, name)
            )
            | (32 if e.modify_circuit else 0)
            | (64 if e.modify_avow else 0)
        )
        if e.legacy_flags is not None:
            flags |= e.legacy_flags & ~127
        out.extend(
            encode(
                f"{-1 if no_cct else 0} {-1 if no_avow else 0}\r{flags} "
                + " ".join(map(str, e.legacy_spares))
                + "\r"
            )
        )
        if cct_bytes is not None:
            exported_cct[label] = cct_bytes
            files[f"cct/{label}.cct"] = cct_bytes
        if avo_bytes is not None:
            exported_avo[label] = avo_bytes
            files[f"avow/{label}.avo"] = avo_bytes
    files["tutorial.tut"] = bytes(out)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for path, data in sorted(files.items()):
            z.writestr(path, data)
    return stream.getvalue()


def import_files(uploads, project=None, max_bytes=20_000_000):
    files = {}
    limit_mb = f"{max_bytes / 1_000_000:g} MB"
    for filename, data in uploads:
        if len(data) > max_bytes:
            raise ValueError(f"Import is limited to {limit_mb}")
        if filename.lower().endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if (
                    sum(i.file_size for i in z.infolist()) > max_bytes
                    or len(z.infolist()) > 150
                ):
                    raise ValueError(f"Legacy bundle is too large (limit {limit_mb})")
                for info in z.infolist():
                    if info.is_dir():
                        continue
                    path = info.filename
                    if path.startswith("/") or ".." in path.split("/"):
                        raise ValueError("Unsafe path in bundle")
                    if path in files:
                        raise ValueError("Duplicate filename in bundle")
                    files[path] = z.read(info)
        else:
            if filename in files:
                raise ValueError("Duplicate import filename")
            files[filename] = data
    native = [p for p in files if p.lower().endswith(".json")]
    if native:
        if len(native) != 1:
            raise ValueError("Import one native project at a time")
        return Project.model_validate_json(files[native[0]])
    # Multi-file selection drops directory names; reconstruct companions by extension.
    for name, data in list(files.items()):
        if "/" not in name and name.endswith((".cct", ".avo")):
            files[("cct/" if name.endswith(".cct") else "avow/") + name] = data
    p = (project or Project()).model_copy(deep=True)
    tuts = [n for n in files if n.endswith(".tut")]
    if len(tuts) > 1:
        raise ValueError("Import one tutorial bundle at a time")
    if tuts:
        p.tutorial = parse_tut(files[tuts[0]], files)
        if p.tutorial.exercises:
            p.circuit = p.tutorial.exercises[0].circuit.model_copy(deep=True)
            p.avow = p.tutorial.exercises[0].avow.model_copy(deep=True)
    else:
        ccts = [n for n in files if n.endswith(".cct") and "/" not in n]
        avos = [n for n in files if n.endswith(".avo") and "/" not in n]
        if len(ccts) > 1 or len(avos) > 1:
            raise ValueError("Select one circuit and/or AVOW diagram")
        if not ccts and not avos:
            raise ValueError(
                "Select .avow.json, .cct, .avo, .tut, or a legacy ZIP bundle"
            )
        if ccts:
            p.circuit = parse_cct(files[ccts[0]])
        if avos:
            p.avow = parse_avo(files[avos[0]])
    p.revision += 1
    return p
