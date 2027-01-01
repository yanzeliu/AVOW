# AVOW behavioral specification

## Evidence and coverage

The authoritative supplied files are `AVOW1.0(2.5)`, `Manual`, and `Tech Notes 1`. The cT source contains 289 unique units. `source-unit-map.csv` accounts for every one, identifying its original line, retained behavior or replacement runtime operation, implementation location and verification suite. The reproducible catalog generator is `scripts/source_map.py`; `original-source.sha256` records the unmodified input digest. Legacy Word files were inspected through their embedded MacRoman text; original documents remain intact.

The source map describes functional coverage. Related cT units become a smaller set of pure graph/geometry operations, React rendering components and browser events. Drawing, XOR erasing, blocking input loops, fixed-screen menus and operating-system file dialogs become SVG, React state, asynchronous actions, file inputs and downloads. Debug dumps, no-op units, the Test Net debug toggle and sample file probes are obsolete runtime/diagnostic operations.

## Circuit

Nine fixed component slots R1–R9, an implicit source, at most 15 junction slots and 30 joins reproduce MAXRES=9, MAXELEMENTS=25 and MAXJOINS=30. Unplaced resistor slots remain in the palette and preserve their resistance, type and orientation on removal. Components and junctions use a 9 by 11 logical placement grid. Wires bind element/end identifiers, not pixel coordinates; moving or rotating does not change terminal references.

Connected nets are computed from current wires using union-find. Circuit checking reports shorted components, loose ends and source-free isolated loops. A component must lie on a closed path through the source. An isolated cycle attached to a powered circuit by one shared net still fails. Removing a wire or branching junction naturally rebuilds net membership. The source `ReleasePoint` rule reconnects the remaining ends when deleting a junction of degree two. Interactive wiring prevents creating short circuits (displaying `"Short!"`, matching `OKToJoin`/`ShortingNets`), supports tapping a wire directly to auto-insert a junction (`DragLink`), and provides endpoint handles on selected wires to detach and re-route ends (`CheckSelectedJoin`).

Source code AC maps to constant current, DC to constant voltage. Source ends are fixed; resistor terminal orientation can be reversed during consistency checking. Diodes retain their orientation/type metadata and symbol without introducing an additional simulation model. Known circuit resistance is 0.01–50 ohms; legacy zero means unknown.

## AVOW geometry

Logical bounds are W=354, H=224, derived from the source screen constants and the Technical Notes example. Origin is the lower left. Original AVOW coordinates convert as `x = legacy_x - 256`, `y = 318 - legacy_y`. Circuit grid coordinates convert from the original one-based indexes. Circuit and AVOW coordinates are separate.

For a box of width w and height h, axis maxima V and I:

```text
voltage    = h × V / H
current    = w × I / W
resistance = voltage / current
power      = voltage × current
```

Voltage/current axes accept fractional values from 0.1 to 10. A box holds either resistance, voltage, current, power or no property. Holding R preserves slope, V preserves height, I preserves width and P preserves area. Each constraint renders its original visual box indicator (double diagonal for R, double left edge for V, double bottom edge for I, double inner border for P), bolds the held value, and exposes constraint-appropriate resize handles with opposite-corner anchoring. Fitting translates or adjusts free dimensions against diagram bounds and other boxes; impossible fits are refused with the previous model retained. Axis changes recalculate constrained geometry atomically. Overlap is allowed in imported/native educational work so it can be highlighted and repaired, but normal editor manipulations prevent it. AVOW pointer snapping aligns box edges to adaptive electrical V/A grid increments (matching labeled axis ticks) and magnetically to boundaries, midpoints, and neighboring box edges (with `Shift` temporarily bypassing snap); boxes can also be sized directly in Volts and Amps from Inspect & Adjust. Circuit movement snaps to integral grid positions.

## Consistency checks and intentional corrections

The first failed enabled check determines feedback: text answer (when enabled), then complete rectangle, matching components, resistance values, and matching connections. Empty spaces or overlaps are identified with logical highlight regions. Completion touches both axes; held boundaries add their full extents to the checking grid. With boundaries released, a smaller filled rectangle is valid. AVOW analysis returns and displays the composite rectangle's bounding lines and measured total voltage, current, resistance and power (matching `AnalyseAVOW`).

Resistance agreement uses the original absolute tolerance of 0.01 ohm. Unknown circuit resistance is not compared. A held AVOW resistance uses its stored property value as in `CompareResistorValues`. Connections compare circuit nets against the AVOW box boundary grid, including horizontal connection extents and source boundaries. Both missing and extra connections fail; independent terminal orientation is tried for each resistor. Prerequisite grids/nets are computed regardless of disabled earlier checks.

The web implementation merges grid edges within 0.0000001 logical units to avoid phantom gaps from floating-point contact. This numerical guard is far below the original integer-pixel grid resolution and does not change the resistance tolerance.

Intentional fixes and web-specific safeguards:

1. `EditAVOWVoltage` compared against `int(result)` and could suppress a fractional change sharing an integer part. Floating-point voltage is retained and compared directly.
2. `EditAVOWWattValue` began with unconditional `outunit`, disabling its documented operation. Power editing and area-preserving fitting are enabled.
3. `AnalyseAVOW` generated the AVOW grid only when the completeness check ran. The new engine always computes prerequisites, allowing any combination of grading flags.
4. Imported malformed or missing companion data fails atomically; no partially replaced project is committed.
5. Analysis revisions and tutorial event revisions prevent outdated responses or duplicated requests from overwriting newer state or applying repeated penalties.
6. Authored starting diagrams and active run diagrams are separate snapshots, and permissions are enforced by the API as well as the interface.
7. Fractional geometry in native/legacy exports is retained instead of silently truncating it to integers. Original cT may quantize display geometry when reading it; compatibility here is established by the documented file semantics and source-derived fixtures.

## Tutorials

Up to 30 exercises. Each snapshots its starting diagrams, question, hints, five check flags, four check-specific feedback strings, accepted text answers and two editing permissions. Native projects can also embed a separate reference solution. Reference solutions illustrate correctness; grading evaluates the configured checks, not the sequence of editing gestures or an exact reference geometry.

Score begins at 10, loses 2 on an incorrect submission and 1 for a newly revealed hint, and never goes below zero. Repeated requests after all hints are shown do not deduct points. Success or zero score completes the exercise. Submission results wait for acknowledgement, matching the original feedback screen; elapsed time is captured at submission rather than after feedback acknowledgement. Exhaustion by hints advances immediately. Skip/quit records zero and the current elapsed time. Starting from a selected exercise records results for the attempted exercises onward. Answer matching is exact and case-sensitive for a single word/number after trimming surrounding whitespace.

The eight lessons are new content, explicitly identified in the app. They have mathematical reference solutions verified in Python and completed through Playwright's editor workflow. Original unavailable lessons are not reconstructed or claimed as recovered.

## Files and persistence

`Project.schema_version=1` is the native migration boundary; unsupported versions fail validation. SQLite `user_version=1` stores project and tutorial-run JSON documents with update times, and creates its tables at first launch. Browser drafts preserve unsaved edits independently. The API accepts pedagogically wrong work that is structurally valid.

Legacy converters preserve resistor IDs, labels, source modes, orientations, unknown values, constraint codes 0–4, axis holds, grading/permission flags and reserved bits/spares. Canonical circuit exports always contain all nine resistor slots and source slot 10; joins refer to source -1. Text lengths are interpreted before line-ending normalization. CR, LF and CRLF transfers, including expanded CRLF inside length-prefixed tutorial text, are supported. Technical Notes' zero-length strings without a trailing space are accepted. Legacy tutorial exports emit cT's `-1`/`0` `no_cct`/`no_avow` flags, allow exercises with identical diagrams to share a label and companion files (disambiguating only conflicting duplicates), and use deterministic ZIP entry names.

The AVOW fixture appends the `End` marker emitted by `WriteAVOW`; Technical Notes figure 5 shows only the example records. All other example content follows the printed tables, with line endings normalized for repository readability.

Legacy MacRoman export rejects unsupported characters. Unsafe or duplicate ZIP entries, oversized bundles and truncated records are rejected. Native-only metadata is described in the export notice and README. The original question/hint line-block convention applies to legacy tutorials. ASCII/MacRoman source-derived fixtures establish compatibility; undocumented cT runtime behavior is outside the acceptance boundary.
