"""Subsystem 4: Inventory Management — spare parts, supplier/lot provenance, and consumption tracking."""

from __future__ import annotations

from typing import Dict, List

from backend.schemas import (
    AssemblyLineId,
    EvidenceStatus,
    FactoryStateSnapshot,
    InventoryManagementOutput,
)


class InventoryManagementSubsystem:
    def __init__(self) -> None:
        self.stock: Dict[str, Dict] = {
            "BRG-HYD-440": {
                "description": "High-Speed Precision Spindle Bearing (Ceramic Hybrid)",
                "quantity": 3,
                "location": "Hyderabad Plant Store - Rack B2",
                "supplier": "Deccan Precision Bearings",
                "batch_lot_id": "LOT-HYD-2026-B4",
                "lead_time_hours": 18.0,
                "substitute": "BRG-PRO-442",
                "reliability_notes": [
                    "Installed batch LOT-HYD-2026-B4 currently running on LINE_1 (180h).",
                ],
            },
            "BRG-PRO-442": {
                "description": "Heavy-Duty Thermal-Rated Spindle Bearing (Grade A)",
                "quantity": 4,
                "location": "Hyderabad Plant Store - Rack A1",
                "supplier": "Telangana Industrial Systems",
                "batch_lot_id": "LOT-TIS-2026-A9",
                "lead_time_hours": 6.0,
                "substitute": None,
                "reliability_notes": [
                    "Zero early-wear anomalies recorded across 1,200 operating hours on LINE_2 & LINE_3.",
                ],
            },
        }

    def reset(self) -> None:
        self.__init__()

    def consume_part(self, part_id: str, note: str) -> str:
        item = self.stock.get(part_id)
        if not item or item["quantity"] <= 0:
            return f"Part {part_id} unavailable."
        item["quantity"] -= 1
        item["reliability_notes"].append(note)
        return f"Consumed 1x {part_id} (Batch {item['batch_lot_id']}); remaining={item['quantity']}."

    def flag_batch_issue(self, batch_lot_id: str, note: str) -> None:
        for item in self.stock.values():
            if item["batch_lot_id"] == batch_lot_id:
                item["reliability_notes"].append(note)

    def inspect(
        self,
        factory_state: FactoryStateSnapshot,
        line_id: AssemblyLineId = AssemblyLineId.LINE_1,
    ) -> InventoryManagementOutput:
        tel = factory_state.lines[line_id].telemetry
        active_lot = tel.active_component_lot
        # Use Grade-A BRG-PRO-442 consistently once wear develops, LOT-HYD-2026-B4 is flagged, or line already upgraded
        primary = self.stock["BRG-HYD-440"]
        use_substitute = (
            active_lot == "LOT-TIS-2026-A9"
            or tel.bearing_wear_index >= 0.55
            or any(
                k in n.lower()
                for n in primary["reliability_notes"]
                for k in ("early", "wear", "fatigue")
            )
        )
        part_id = "BRG-PRO-442" if use_substitute else "BRG-HYD-440"
        item = self.stock[part_id]

        notes: List[str] = list(item["reliability_notes"][-3:])
        if active_lot == "LOT-HYD-2026-B4":
            notes.append("Active unit on LINE_1 uses supplier batch LOT-HYD-2026-B4.")

        return InventoryManagementOutput(
            required_part_id=part_id,
            part_description=item["description"],
            available_quantity=item["quantity"],
            storage_location=item["location"],
            supplier_name=item["supplier"],
            batch_lot_id=item["batch_lot_id"],
            lead_time_hours=item["lead_time_hours"],
            shortage_warning=item["quantity"] <= 1,
            batch_reliability_notes=notes,
            approved_substitute_part_id=item["substitute"],
            data_missing=False,
            evidence_status=EvidenceStatus.CONFIRMED_FACT,
        )
