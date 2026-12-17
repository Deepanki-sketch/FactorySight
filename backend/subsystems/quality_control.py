"""Subsystem 3: Quality Control — defect rates, scrap/rework, and delayed quality side effects."""

from __future__ import annotations

from typing import Dict, List

from backend.schemas import (
    AssemblyLineId,
    EvidenceStatus,
    FactoryStateSnapshot,
    QualityControlOutput,
)


class QualityControlSubsystem:
    def __init__(self) -> None:
        self.baseline_defect_by_line: Dict[AssemblyLineId, float] = {
            AssemblyLineId.LINE_1: 0.6,
            AssemblyLineId.LINE_2: 0.5,
            AssemblyLineId.LINE_3: 0.5,
        }
        self.delayed_notes: List[str] = []

    def reset(self) -> None:
        self.__init__()

    def record_delayed_effect(self, note: str) -> None:
        self.delayed_notes.append(note)

    def inspect(
        self,
        factory_state: FactoryStateSnapshot,
        line_id: AssemblyLineId = AssemblyLineId.LINE_1,
    ) -> QualityControlOutput:
        line = factory_state.lines[line_id]
        baseline = self.baseline_defect_by_line.get(line_id, 0.6)
        current_defect = round(line.defect_rate_pct, 2)
        rework = round(current_defect * 1.4, 2)
        yield_pct = round(max(0.0, 100.0 - current_defect - rework * 0.4), 2)
        delta_val = current_defect - baseline
        before_after = (
            f"+{delta_val:.2f}% above baseline ({baseline:.2f}% -> {current_defect:.2f}%)"
            if delta_val > 0.2
            else f"Within baseline ({current_defect:.2f}% vs {baseline:.2f}%)"
        )

        delayed = list(self.delayed_notes[-3:])
        if line.telemetry.speed_pct <= 75.0 and line.status.value != "SHUTDOWN":
            delayed.append(
                "Observed correlation: Derating speed <=75% alters thermal dwell time, elevating surface micro-defect risk."
            )

        return QualityControlOutput(
            line_id=line_id,
            defect_rate_pct=current_defect,
            scrap_units_last_hour=line.scrap_units_last_hour,
            rework_rate_pct=rework,
            yield_pct=yield_pct,
            before_after_delta=before_after,
            delayed_quality_effects=delayed,
            affected_batch_ids=line.active_orders or [f"BATCH-{line_id.value}-01"],
            uncertainty_note=(
                "Quality shifts are reported as timestamped correlations; causal attribution requires Reflector post-action verification."
            ),
            data_missing=False,
            evidence_status=EvidenceStatus.OBSERVATION,
        )
