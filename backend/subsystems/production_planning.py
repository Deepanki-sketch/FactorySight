"""Subsystem 5: Production Planning — throughput, multi-line capacity, downtime & schedule trade-offs."""

from __future__ import annotations

from typing import Dict

from backend.schemas import (
    AssemblyLineId,
    EvidenceStatus,
    FactoryStateSnapshot,
    ProductionPlanningOutput,
)


class ProductionPlanningSubsystem:
    MAX_SAFE_LINE_UPH = 165.0  # Safe max capacity per healthy assembly line during load redistribution

    def inspect(
        self,
        factory_state: FactoryStateSnapshot,
        line_id: AssemblyLineId = AssemblyLineId.LINE_1,
    ) -> ProductionPlanningOutput:
        affected = factory_state.lines[line_id]
        other_lines = {
            lid: lstate
            for lid, lstate in factory_state.lines.items()
            if lid != line_id
        }

        spare_capacity: Dict[str, float] = {}
        total_spare_uph = 0.0
        for lid, lstate in other_lines.items():
            if lstate.status.value != "SHUTDOWN":
                spare = max(0.0, self.MAX_SAFE_LINE_UPH - lstate.throughput_uph)
            else:
                spare = 0.0
            spare_capacity[lid.value] = round(spare, 1)
            total_spare_uph += spare

        base_other_uph = sum(l.throughput_uph for l in other_lines.values())
        tradeoffs = {
            "DERATE_70": {
                "projected_total_uph": round(base_other_uph + affected.target_uph * 0.70, 1),
                "downtime_minutes": 0,
                "note": "Preserves partial Line 1 flow (~84 units/hr) but risks thermal dwell quality loss.",
            },
            "DERATE_85": {
                "projected_total_uph": round(base_other_uph + affected.target_uph * 0.85, 1),
                "downtime_minutes": 0,
                "note": "Higher immediate output (~102 units/hr on Line 1) but insufficient thermal relief under load.",
            },
            "CONTROLLED_SHUTDOWN": {
                "projected_total_uph": round(base_other_uph, 1),
                "downtime_minutes": 45,
                "note": "Zero Line 1 output (240/360 units/hr plant total) causing order delay unless load is rebalanced.",
            },
            "ISOLATE_AND_REDISTRIBUTE": {
                "projected_total_uph": round(min(factory_state.target_total_uph, base_other_uph + total_spare_uph), 1),
                "downtime_minutes": 20,
                "note": "Safely stops Line 1 for service while routing +90 units/hr across Lines 2 & 3 (330/360 units/hr sustained).",
            },
        }

        return ProductionPlanningOutput(
            affected_line_id=line_id,
            current_total_throughput_uph=round(factory_state.total_throughput_uph, 1),
            target_total_throughput_uph=factory_state.target_total_uph,
            action_tradeoffs=tradeoffs,
            spare_capacity_on_other_lines=spare_capacity,
            affected_orders=affected.active_orders,
            estimated_recovery_minutes=20 if total_spare_uph >= 70 else 45,
            safety_precedence_note="Safety interlocks and human approval strictly override production targets.",
            data_missing=False,
            evidence_status=EvidenceStatus.CONFIRMED_FACT,
        )
