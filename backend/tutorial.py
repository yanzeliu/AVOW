import time

from .models import *
from .domain import analyze


class EventConflict(ValueError):
    pass


def start_run(request: RunStart, now=None):
    if request.index >= len(request.project.tutorial.exercises):
        raise ValueError("Choose an existing exercise")
    e = request.project.tutorial.exercises[request.index]
    return TutorialRun(
        project_id=request.project.id,
        tutorial=request.project.tutorial.model_copy(deep=True),
        index=request.index,
        started_at=time.time() if now is None else now,
        circuit=e.circuit.model_copy(deep=True),
        avow=e.avow.model_copy(deep=True),
    )


def event(run: TutorialRun, ev: RunEvent, now=None):
    now = time.time() if now is None else now
    if ev.expected_revision != run.event_revision:
        raise EventConflict(
            "This tutorial changed in another request. Reload its latest state."
        )
    if run.completed:
        raise ValueError("This tutorial is already complete")
    run = run.model_copy(deep=True)
    e = run.tutorial.exercises[run.index]
    if run.pending_completion and (
        (ev.circuit is not None and ev.circuit != run.circuit)
        or (ev.avow is not None and ev.avow != run.avow)
    ):
        raise ValueError("The submitted result is locked until it is acknowledged")
    if ev.circuit is not None:
        if not e.modify_circuit and ev.circuit != e.circuit:
            raise ValueError("Circuit editing is locked for this exercise")
        run.circuit = ev.circuit
    if ev.avow is not None:
        if not e.modify_avow and ev.avow != e.avow:
            raise ValueError("AVOW editing is locked for this exercise")
        run.avow = ev.avow

    def finish(outcome, seconds=None):
        run.results.append(
            ExerciseResult(
                exercise_id=e.id,
                label=e.label,
                score=run.score,
                hints=run.hints_shown,
                seconds=max(0, now - run.started_at) if seconds is None else seconds,
                outcome=outcome,
            )
        )
        run.index += 1
        run.pending_completion = False
        run.pending_outcome = None
        run.analysis = None
        if run.index >= len(run.tutorial.exercises) or outcome == "quit":
            run.completed = True
        else:
            new = run.tutorial.exercises[run.index]
            run.circuit = new.circuit.model_copy(deep=True)
            run.avow = new.avow.model_copy(deep=True)
            run.score = 10
            run.hints_shown = 0
            run.started_at = now

    if run.pending_completion and ev.action not in ("acknowledge", "quit", "draft"):
        raise ValueError("Acknowledge the completed exercise before continuing")
    if ev.action == "submit":
        run.analysis = analyze(
            AnalysisRequest(
                revision=ev.revision,
                circuit=run.circuit,
                avow=run.avow,
                checks=e.checks,
                answer=ev.answer,
                answers=e.answers,
            )
        )
        if not run.analysis.passed:
            run.score = max(0, run.score - 2)
        if run.analysis.passed or run.score == 0:
            run.pending_completion = True
            run.pending_outcome = "passed" if run.analysis.passed else "exhausted"
            run.pending_seconds = max(0, now - run.started_at)
    elif ev.action == "hint":
        if run.hints_shown < len(e.hints):
            run.hints_shown += 1
            run.score = max(0, run.score - 1)
            if run.score == 0:
                finish("exhausted")
    elif ev.action == "acknowledge":
        if not run.pending_completion:
            raise ValueError("There is no result to acknowledge")
        finish(run.pending_outcome, run.pending_seconds)
    elif ev.action in ("skip", "quit"):
        run.score = 0
        finish("skipped" if ev.action == "skip" else "quit")
    run.event_revision += 1
    return run
