"""Catalog every cT unit without changing the supplied source."""

import csv
import hashlib
import io
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "AVOW1.0(2.5)"
data = SOURCE.read_bytes()
source = data.decode("mac_roman").replace("\r\n", "\n").replace("\r", "\n")
# Keep offsets into the original while joining cT's physical continuations.
characters = []
offsets = []
position = 0
while position < len(source):
    if source[position : position + 2] == "@\n":
        position += 2
        continue
    characters.append(source[position])
    offsets.append(position)
    position += 1
normalized = re.sub(
    r"@1[a-z]{2}[ 0-9a-f]{4}", lambda m: " " * len(m[0]), "".join(characters)
)
units = list(re.finditer(r"\bunit[\t ]+(\w+)", normalized))

groups = {
    "circuit editing": """ChangeType SetResType SetSourceType NameResistors SetUpCircuit ResetResistor
 SetResistorValue SetResistorValue2 FindResistorValue EditResistorValue FindResistor
 ProcessMouseDownInCircuitArea CheckSelectedJoin DragLink SelectJoin DeSelectJoin SelectRes DeSelectRes
 FindJoin ExistsJoin FindEmptyPoint AddPoint DeletePoint GetResEnd OKToJoin AddJoin SwapNetRefs DeleteJoin
 CollectResistorJoins CollectResistorJoinsEnd RecalcResistorJoins DeleteResistorJoins GetResistorEnd
 FindResistorEnd DragResistor DragPoint ReleasePoint RotateResistor SwapJoin SnapToGridResistor
 SnapToGridPoint SnapToGrid MarkGrid UnMarkGrid MarkGrid2 CheckGrid CheckGrid2""",
    "circuit topology": """EqualNets EmptyNet CopyNet AddNetNoDup JoinNets PropogateNets PropogateChange
 InitNet BreakNet ReduceNet InNet ResInNet ShortingNets RebuildNet TestNet CheckFreeEnd CollectLoops
 AddResult ShowLoops ProcessLooseEnd CheckElement FindResSrcLoop IsLoopIsolated1 IsLoopIsolated2
 IsLoopIsolated ValNoSrcLoop MarkErrorLoop ValSrcLoop ValidateLoops ValSingleResistor AnalyseCircuit""",
    "AVOW geometry": """SetUpAVOW ResetAVOWRes FindAVOWRes ProcessMouseDownInAVOWArea FindAVOWVoltage
 FindAVOWCurrent EditAVOWVoltage EditAVOWCurrent RescaleAVOW DragAVOWRes FitAVOWResGeneral
 FitConstantDimension FitConstantArea SnapToGridAVOW SnapToGridAVOWhw SelectAVOW DeSelectAVOW
 FindAVOWSelection DragAVOWSelection RestrictStretchAVOW FitAVOWRes RescaleAVOWRes RescaleAVOWPwr
 FindAVOWResValue FindAVOWVoltValue FindAVOWAmpValue FindAVOWWattValue EditAVOWResValue
 EditAVOWVoltValue EditAVOWAmpValue EditAVOWWattValue SetAVOWResValue""",
    "consistency analysis": """GenerateAVOWGrid MarkSpace CouldAVOWConnectTo ScanGridNotEqLines
 FindHorizConnExtent VerifyConnections CompareNetWithGrid CompareGridWithNet AnalyseAVOW
 CompareResistors CompareResistorValues""",
    "legacy conversion and persistence": """EnsureFileNamePostfix NewCircuit LoadCircuit SaveCircuit
 WriteCircuit ReadCircuit WriteResistor WriteJoin ReadResistor ReadJoin NewAVOW LoadAVOW SaveAVOW
 WriteAVOW ReadAVOW WriteAVOWRes ReadAVOWRes LoadTutorial SaveTutorial ReadTutorial WriteTutorial
 WriteSelectedTutorial ReadSelectedTutorial DoesFileExist RemoveFile""",
    "tutorial authoring": """QuerySaveTutorial NewTutorial NewTutorial2 NewTutorialElement MoveTutorialElement
 DeleteTutorialElement SetUpTutorial DrawTutorial HideTutorial AddTutorial DeleteTutorial BinaryFlags
 UpdateTutorialText EditLabel FlagButtonPressed GetExtraText SetTutorial ChangeTutorial""",
    "tutorial execution": """SetUpHints CheckTextAnswer EmptyCircuit EmptyAVOW SkipTutorialElement RunTutorial
 NoTutorialRunning StartTutorialElement NextTutorialElement NextHint ShowHint ShowScore SummaryScreen""",
    "rendering and controls": """Go TitleScreen QuerySaveChanged SetUpButtons HideButtons SetUpMenus ClearMenus
 ShowRVals ShowSolder ShowLRVals ShowVolts ShowAmps ShowWatts ShowV ShowC ChangeType RedrawScreen
 SetUpScreen ClearCircuitArea ClearAVOWArea DrawCircuit DrawResistor DrawResistor2 DrawResSolder
 DrawResSolder1 DrawAllSolder DrawResistorValues DrawResistorValue DrawResistorValue2 DrawJoin
 DrawJoinVector DrawSource DrawSource2 Play DrawPoint DrawResistorJoins GetEndLabel GetLabel
 DrawLooseEnd DrawLooseEndMark ClearErrors ShowErrors MarkError DrawAVOWRes DrawAVOWResValues
 DrawAVOWResValue DrawAVOWVoltValues DrawAVOWVoltValue DrawAVOWAmpValues DrawAVOWAmpValue
 DrawAVOWWattValues DrawAVOWWattValue DrawAVOWResETC DrawAVOW DrawAVOWAxes DrawBoundary DrawRtTriangle
 DrawUpTriangle ClearBoundaries DrawAVOWVoltage DrawCctVoltage DrawAVOWCurrent DrawCctCurrent
 DrawSqMark DrawRdMark DrawLargerRdMark DrawFillRdMark DrawSelectedAVOW DrawGridDivisions DrawClippedAVOW
 ToggleTextVisibility PutText PutText2 Error EditNumber EditText EditFlags Query RecoverBackground
 DrawSpecialSymbol DrawSkipArrow DrawFileIcon DrawLargeCross ForceUpper GetResponse DrawButton
 ButtonPressed SetUpIconButtons MakeIconButton DrawIconButtons DecodeIconButton HighlightIconButton2
 HighlightIconButton ProcessIconButtonPress DoIconButtonPress DrawLogo DrawA DrawV DrawO DrawW""",
    "native data utilities": """AddToOrdered FindInArray Clear2DArray Fill2DArray Exchange""",
    "obsolete diagnostic/runtime operation": """Test Null Show2DArray ShowArray filecheck debug debugm OpenSave""",
}
destinations = {
    "circuit editing": (
        "frontend/App.tsx; frontend/geometry.ts",
        "frontend/geometry.test.ts; e2e/workflows.spec.ts",
    ),
    "circuit topology": (
        "backend/domain.py:nets,circuit_issues",
        "tests/test_domain.py",
    ),
    "AVOW geometry": (
        "frontend/geometry.ts:fitBox,scaleDiagram; frontend/App.tsx:AvowEditor",
        "frontend/geometry.test.ts; e2e/workflows.spec.ts",
    ),
    "consistency analysis": (
        "backend/domain.py:grid,avow_neighbours,analyze",
        "tests/test_domain.py",
    ),
    "legacy conversion and persistence": (
        "backend/legacy.py; backend/storage.py; backend/app.py; frontend/App.tsx",
        "tests/test_legacy.py; tests/test_api.py",
    ),
    "tutorial authoring": (
        "frontend/App.tsx; backend/models.py:Exercise,Tutorial",
        "e2e/workflows.spec.ts",
    ),
    "tutorial execution": (
        "backend/tutorial.py; frontend/App.tsx",
        "tests/test_tutorial.py; e2e/workflows.spec.ts",
    ),
    "rendering and controls": (
        "frontend/App.tsx; frontend/styles.css",
        "e2e/workflows.spec.ts",
    ),
    "native data utilities": (
        "Python lists, dictionaries, sets, sorting; backend/domain.py",
        "tests/test_domain.py",
    ),
    "obsolete diagnostic/runtime operation": (
        "Removed cT debugging, empty units, sample file probe and platform dialogs",
        "Not a retained user feature",
    ),
}
lookup = {}
for group, names in groups.items():
    for name in names.split():
        lookup.setdefault(name, group)
missing = {u[1] for u in units} - lookup.keys()
assert not missing, f"Unmapped source units: {sorted(missing)}"
assert len(units) == 289 and len({u[1] for u in units}) == 289
out = io.StringIO()
writer = csv.writer(out)
writer.writerow(
    ["unit", "original_line", "disposition", "feature", "replacement", "verification"]
)
for unit in units:
    name = unit[1]
    group = lookup[name]
    replacement, test = destinations[group]
    disposition = (
        "obsolete"
        if group.startswith("obsolete")
        else "replaced runtime operation"
        if group in ("rendering and controls", "native data utilities")
        else "retained behavior"
    )
    writer.writerow(
        [
            name,
            source[: offsets[unit.start()]].count("\n") + 1,
            disposition,
            group,
            replacement,
            test,
        ]
    )
(ROOT / "docs").mkdir(exist_ok=True)
(ROOT / "docs/source-unit-map.csv").write_text(out.getvalue())
(ROOT / "docs/original-source.sha256").write_text(
    hashlib.sha256(data).hexdigest() + "  AVOW1.0(2.5)\n"
)
print(
    f"Mapped {len(units)} unique source units; original source SHA-256: {hashlib.sha256(data).hexdigest()}"
)
