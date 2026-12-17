"""Subsystem 2: Predictive Maintenance — fault hypotheses, service history, and diagnostics."""

from __future__ import annotations

from typing import List

from backend.schemas import (
    AssemblyLineId,
    EvidenceStatus,
    FactoryStateSnapshot,
    PredictiveMaintenanceOutput,
)


class PredictiveMaintenanceSubsystem:
    def __init__(self) -> None:
        self.maintenance_logs: List[str] = [
            "LINE_1: Spindle bearing replaced 180h ago using batch LOT-HYD-2026-B4.",
            "LINE_2: Scheduled lubrication completed 42h ago; nominal alignment.",
            "LINE_3: Drive belt tensioned 65h ago; healthy baseline.",
        ]
        self.confirmed_faults: List[str] = []

    def reset(self) -> None:
        self.__init__()

    def record_maintenance_action(self, entry: str, confirmed_fault: str | None = None) -> None:
        self.maintenance_logs.append(entry)
        if confirmed_fault:
            self.confirmed_faults.append(confirmed_fault)

    def inspect(
        self,
        factory_state: FactoryStateSnapshot,
        line_id: AssemblyLineId = AssemblyLineId.LINE_1,
    ) -> PredictiveMaintenanceOutput:
        line = factory_state.lines[line_id]
        tel = line.telemetry
        suspected: List[str] = []
        evidence: List[str] = []
        confidence = "LOW"
        urgency = "ROUTINE"
        recommended_inspection = None
        data_missing = tel.stale or tel.temperature_c is None or tel.vibration_mms is None

        if data_missing:
            return PredictiveMaintenanceOutput(
                line_id=line_id,
                suspected_faults=["Sensor fault or telemetry dropout cannot be ruled out"],
                supporting_evidence=["Telemetry flagged stale/missing by Machine Monitoring."],
                confidence_status="INDETERMINATE (MISSING_DATA)",
                relevant_maintenance_history=[
                    log for log in self.maintenance_logs if line_id.value in log
                ],
                recommended_inspection="Verify PLC sensor bus and physical thermocouple before restart.",
                urgency="ELEVATED",
                data_missing=True,
                evidence_status=EvidenceStatus.MISSING_DATA,
            )

        temp = tel.temperature_c or 0.0
        vib = tel.vibration_mms or 0.0

        if temp >= 84.0 and vib >= 6.4:
            suspected.append("Hypothesis: Spindle bearing inner-race wear / lubrication breakdown")
            evidence.append(
                f"Co-rising thermal ({temp:.1f}C) and vibration ({vib:.2f} mm/s) on lot {tel.active_component_lot}."
            )
            evidence.append(f"Wear index at {tel.bearing_wear_index:.2f} ({line.last_maintenance_hours_ago:.0f}h since service).")
            confidence = "HIGH" if vib >= 7.2 else "MEDIUM"
            urgency = "IMMEDIATE" if (temp >= 89.0 or vib >= 7.6) else "HIGH"
            recommended_inspection = (
                "Isolate drive, inspect spindle bearing assembly, and check grease/raceway pitting."
            )
        elif temp >= 81.0:
            suspected.append("Hypothesis: Transient thermal load buildup (cooling or high cycle rate)")
            evidence.append(f"Temperature elevated ({temp:.1f}C) while vibration ({vib:.2f} mm/s) remains moderate.")
            confidence = "MEDIUM"
            urgency = "ELEVATED"
            recommended_inspection = "Check coolant flow and monitor vibration trend."
        else:
            evidence.append("Telemetry within nominal mechanical wear envelope.")

        confirmed_diag = self.confirmed_faults[-1] if self.confirmed_faults else None

        return PredictiveMaintenanceOutput(
            line_id=line_id,
            suspected_faults=suspected,
            supporting_evidence=evidence,
            confidence_status=confidence,
            relevant_maintenance_history=[
                log for log in self.maintenance_logs if line_id.value in log
            ][-4:],
            recommended_inspection=recommended_inspection,
            urgency=urgency,
            confirmed_diagnosis=confirmed_diag,
            data_missing=False,
            evidence_status=(
                EvidenceStatus.CONFIRMED_FACT if confirmed_diag else EvidenceStatus.HYPOTHESIS
            ),
        )
