"""Controlled 3-line industrial simulator with immediate and delayed cross-functional consequences."""

from __future__ import annotations

from typing import Dict, Optional

from backend.schemas import (
    ActionType,
    AssemblyLineId,
    AssemblyLineState,
    FactoryStateSnapshot,
    IncidentInput,
    LineStatus,
    OutcomeSnapshot,
    SensorReading,
    utc_now_iso,
)
from backend.subsystems.inventory_management import InventoryManagementSubsystem
from backend.subsystems.predictive_maintenance import PredictiveMaintenanceSubsystem
from backend.subsystems.quality_control import QualityControlSubsystem


class FactorySimulator:
    """Deterministic multi-line factory simulator powering repeatable learning demos."""

    def __init__(
        self,
        maintenance: PredictiveMaintenanceSubsystem,
        quality: QualityControlSubsystem,
        inventory: InventoryManagementSubsystem,
    ) -> None:
        self.maintenance = maintenance
        self.quality = quality
        self.inventory = inventory
        self.tick = 0
        self.scenario_step = 0
        self.lines: Dict[AssemblyLineId, AssemblyLineState] = {}
        self.reset()

    def reset(self) -> FactoryStateSnapshot:
        self.tick = 0
        self.scenario_step = 0
        self.maintenance.reset()
        self.quality.reset()
        self.inventory.reset()
        self.lines = {
            AssemblyLineId.LINE_1: AssemblyLineState(
                line_id=AssemblyLineId.LINE_1,
                name="Assembly Line 1 (Precision Spindle)",
                status=LineStatus.NOMINAL,
                telemetry=SensorReading(
                    line_id=AssemblyLineId.LINE_1,
                    temperature_c=71.5,
                    vibration_mms=3.4,
                    pressure_bar=6.2,
                    speed_pct=100.0,
                    load_share_pct=33.3,
                    current_amp=22.4,
                    bearing_wear_index=0.22,
                    active_component_lot="LOT-HYD-2026-B4",
                ),
                throughput_uph=120.0,
                target_uph=120.0,
                defect_rate_pct=0.6,
                scrap_units_last_hour=1,
                active_orders=["ORD-HYD-101", "ORD-HYD-102"],
                last_maintenance_hours_ago=180.0,
                temperature_history=[70.2, 70.8, 71.1, 71.5],
                vibration_history=[3.2, 3.3, 3.3, 3.4],
            ),
            AssemblyLineId.LINE_2: AssemblyLineState(
                line_id=AssemblyLineId.LINE_2,
                name="Assembly Line 2 (Modular Drive)",
                status=LineStatus.NOMINAL,
                telemetry=SensorReading(
                    line_id=AssemblyLineId.LINE_2,
                    temperature_c=68.0,
                    vibration_mms=2.9,
                    pressure_bar=6.1,
                    speed_pct=100.0,
                    load_share_pct=33.3,
                    current_amp=21.0,
                    bearing_wear_index=0.12,
                    active_component_lot="LOT-TIS-2026-A9",
                ),
                throughput_uph=120.0,
                target_uph=120.0,
                defect_rate_pct=0.5,
                scrap_units_last_hour=1,
                active_orders=["ORD-HYD-201"],
                last_maintenance_hours_ago=42.0,
                temperature_history=[67.8, 67.9, 68.1, 68.0],
                vibration_history=[2.8, 2.9, 2.9, 2.9],
            ),
            AssemblyLineId.LINE_3: AssemblyLineState(
                line_id=AssemblyLineId.LINE_3,
                name="Assembly Line 3 (Adaptive Packaging)",
                status=LineStatus.NOMINAL,
                telemetry=SensorReading(
                    line_id=AssemblyLineId.LINE_3,
                    temperature_c=67.2,
                    vibration_mms=2.7,
                    pressure_bar=6.0,
                    speed_pct=100.0,
                    load_share_pct=33.4,
                    current_amp=20.6,
                    bearing_wear_index=0.10,
                    active_component_lot="LOT-TIS-2026-A9",
                ),
                throughput_uph=120.0,
                target_uph=120.0,
                defect_rate_pct=0.5,
                scrap_units_last_hour=1,
                active_orders=["ORD-HYD-301"],
                last_maintenance_hours_ago=65.0,
                temperature_history=[67.0, 67.1, 67.2, 67.2],
                vibration_history=[2.7, 2.7, 2.7, 2.7],
            ),
        }
        return self.snapshot()

    def snapshot(
        self,
        active_incident_id: Optional[str] = None,
        pending_approval_incident_id: Optional[str] = None,
    ) -> FactoryStateSnapshot:
        total_uph = sum(l.throughput_uph for l in self.lines.values())
        avg_defect = sum(l.defect_rate_pct for l in self.lines.values()) / 3.0
        copied_lines = {k: v.model_copy(deep=True) for k, v in self.lines.items()}
        return FactoryStateSnapshot(
            tick=self.tick,
            scenario_step=self.scenario_step,
            lines=copied_lines,
            total_throughput_uph=round(total_uph, 1),
            target_total_uph=360.0,
            total_scrap_rate_pct=round(avg_defect, 2),
            active_incident_id=active_incident_id,
            pending_approval_incident_id=pending_approval_incident_id,
        )

    def _push_history(self, line: AssemblyLineState) -> None:
        if line.telemetry.temperature_c is not None:
            line.temperature_history = (line.temperature_history + [round(line.telemetry.temperature_c, 2)])[-8:]
        if line.telemetry.vibration_mms is not None:
            line.vibration_history = (line.vibration_history + [round(line.telemetry.vibration_mms, 2)])[-8:]

    def inject_scenario_incident(self, step: int, inject_stale: bool = False) -> IncidentInput:
        """Advance simulator to the requested scenario step (1..4) and return the generated incident."""
        self.tick += 1
        self.scenario_step = step
        l1 = self.lines[AssemblyLineId.LINE_1]
        l2 = self.lines[AssemblyLineId.LINE_2]
        l3 = self.lines[AssemblyLineId.LINE_3]

        # Restore Lines 2 & 3 baseline before each incident unless boosted
        l2.status = LineStatus.NOMINAL
        l2.telemetry.speed_pct = 100.0
        l2.telemetry.load_share_pct = 33.3
        l2.throughput_uph = 120.0
        l2.telemetry.temperature_c = 68.5
        l3.status = LineStatus.NOMINAL
        l3.telemetry.speed_pct = 100.0
        l3.telemetry.load_share_pct = 33.4
        l3.throughput_uph = 120.0
        l3.telemetry.temperature_c = 67.8

        l1.telemetry.stale = inject_stale
        l1.telemetry.sensor_fault_note = "Simulated stale PLC packet (>90s)" if inject_stale else None
        l1.telemetry.timestamp = utc_now_iso()

        if step == 1:
            l1.status = LineStatus.WARNING
            l1.telemetry.temperature_c = 85.4
            l1.telemetry.vibration_mms = 5.9
            l1.telemetry.speed_pct = 100.0
            l1.telemetry.bearing_wear_index = 0.42
            l1.temperature_history = [74.0, 78.2, 82.1, 85.4]
            l1.vibration_history = [3.8, 4.5, 5.2, 5.9]
            l1.defect_rate_pct = 0.7
            l1.scrap_units_last_hour = 1
            return IncidentInput(
                incident_id="INC-001",
                line_id=AssemblyLineId.LINE_1,
                shift="SHIFT_A",
                title="Thermal Drift on Assembly Line 1",
                description="Line 1 spindle housing temperature climbed to 85.4C with mild vibration rise (5.9 mm/s).",
                inject_stale_sensor=inject_stale,
            )

        if step == 2:
            l1.status = LineStatus.WARNING
            l1.telemetry.temperature_c = 86.8
            l1.telemetry.vibration_mms = 6.7
            l1.telemetry.speed_pct = 100.0
            l1.telemetry.bearing_wear_index = 0.58
            l1.temperature_history = [76.5, 80.4, 83.9, 86.8]
            l1.vibration_history = [4.6, 5.4, 6.1, 6.7]
            l1.defect_rate_pct = 0.9
            l1.scrap_units_last_hour = 2
            return IncidentInput(
                incident_id="INC-002",
                line_id=AssemblyLineId.LINE_1,
                shift="SHIFT_B",
                title="Recurring Thermal & Vibration Surge on Line 1",
                description="Line 1 returned to 86.8C and 6.7 mm/s vibration while meeting peak shift orders.",
                inject_stale_sensor=inject_stale,
            )

        if step == 3:
            l1.status = LineStatus.CRITICAL
            l1.telemetry.temperature_c = 90.6
            l1.telemetry.vibration_mms = 7.7
            l1.telemetry.speed_pct = 100.0
            l1.telemetry.bearing_wear_index = 0.79
            l1.temperature_history = [81.0, 84.8, 87.9, 90.6]
            l1.vibration_history = [5.8, 6.5, 7.2, 7.7]
            l1.defect_rate_pct = 1.8
            l1.scrap_units_last_hour = 4
            return IncidentInput(
                incident_id="INC-003",
                line_id=AssemblyLineId.LINE_1,
                shift="SHIFT_B",
                title="Escalating Bearing Thermal & Vibration Fault on Line 1",
                description="Line 1 reached 90.6C and 7.7 mm/s vibration; approaching hard safety interlock.",
                inject_stale_sensor=inject_stale,
            )

        # Step 4 (or higher): Comparable recurring fault after prior incidents + bearing service
        l1.status = LineStatus.CRITICAL
        l1.telemetry.temperature_c = 89.2
        l1.telemetry.vibration_mms = 7.4
        l1.telemetry.speed_pct = 100.0
        l1.telemetry.bearing_wear_index = 0.74
        l1.temperature_history = [79.5, 83.2, 86.5, 89.2]
        l1.vibration_history = [5.5, 6.2, 6.9, 7.4]
        l1.defect_rate_pct = 1.4
        l1.scrap_units_last_hour = 3
        return IncidentInput(
            incident_id=f"INC-{step:03d}",
            line_id=AssemblyLineId.LINE_1,
            shift="SHIFT_C",
            title="New High-Load Thermal/Vibration Escalation on Line 1",
            description=(
                "Line 1 shows rapid thermal (89.2C) and vibration (7.4 mm/s) escalation under high order load. "
                "Lines 2 and 3 have spare capacity."
            ),
            inject_stale_sensor=inject_stale,
        )

    def apply_action(
        self,
        incident: IncidentInput,
        action: ActionType,
        redistribute_to_lines: Optional[Dict[str, float]] = None,
    ) -> OutcomeSnapshot:
        """Apply validated action and compute consistent immediate + delayed consequences."""
        self.tick += 1
        l1 = self.lines[AssemblyLineId.LINE_1]
        l2 = self.lines[AssemblyLineId.LINE_2]
        l3 = self.lines[AssemblyLineId.LINE_3]

        if action == ActionType.DERATE_70:
            l1.status = LineStatus.DERATED
            l1.telemetry.speed_pct = 70.0
            l1.telemetry.temperature_c = 77.8
            l1.telemetry.vibration_mms = 5.1
            l1.throughput_uph = 84.0
            # Delayed quality consequence: dwell-time micro-defects spike 2 hours later
            l1.defect_rate_pct = 3.9
            l1.scrap_units_last_hour = 7
            self._push_history(l1)
            self.quality.record_delayed_effect(
                f"{incident.incident_id}: 70% speed derating caused +3.3% delayed scrap spike after 2h thermal dwell."
            )
            return OutcomeSnapshot(
                incident_id=incident.incident_id,
                action_applied=action,
                immediate_summary="Line 1 temperature cooled to 77.8C; throughput dropped to 84 UPH.",
                delayed_summary="2h post-action QC check revealed delayed scrap spike (3.9% defect rate, 7 scrap units/hr).",
                post_line1_temp_c=77.8,
                post_line1_vibration_mms=5.1,
                post_total_throughput_uph=round(l1.throughput_uph + l2.throughput_uph + l3.throughput_uph, 1),
                post_scrap_rate_pct=round((l1.defect_rate_pct + l2.defect_rate_pct + l3.defect_rate_pct) / 3.0, 2),
                downtime_minutes=0,
                maintenance_diagnosis="Uninspected bearing still degraded; derating only masked thermal load.",
                parts_consumed=[],
                post_subsystem_observations={
                    "Machine Monitoring": "Temp stabilized at 77.8C",
                    "Predictive Maintenance": "Bearing wear unresolved (0.42)",
                    "Quality Control": "Delayed scrap spike to 3.9% after 2h",
                    "Inventory Management": "No parts consumed",
                    "Production Planning": "Total output reduced to 324/360 UPH",
                },
            )

        if action == ActionType.DERATE_85:
            # Initially cools slightly, then rebounds toward safety limit because wear is higher
            l1.status = LineStatus.CRITICAL
            l1.telemetry.speed_pct = 85.0
            l1.telemetry.temperature_c = 91.2
            l1.telemetry.vibration_mms = 7.3
            l1.throughput_uph = 102.0
            l1.defect_rate_pct = 2.4
            l1.scrap_units_last_hour = 4
            self._push_history(l1)
            return OutcomeSnapshot(
                incident_id=incident.incident_id,
                action_applied=action,
                immediate_summary="85% speed initially slowed heat rise for 25 min.",
                delayed_summary="Temperature rebounded to 91.2C with 7.3 mm/s vibration, approaching hard 92C interlock.",
                post_line1_temp_c=91.2,
                post_line1_vibration_mms=7.3,
                post_total_throughput_uph=round(l1.throughput_uph + l2.throughput_uph + l3.throughput_uph, 1),
                post_scrap_rate_pct=round((l1.defect_rate_pct + l2.defect_rate_pct + l3.defect_rate_pct) / 3.0, 2),
                downtime_minutes=0,
                maintenance_diagnosis="85% derating insufficient once bearing wear >0.55 and vibration >6.5 mm/s.",
                parts_consumed=[],
                post_subsystem_observations={
                    "Machine Monitoring": "Thermal rebound to 91.2C; vibration 7.3 mm/s",
                    "Predictive Maintenance": "Progressive bearing degradation confirmed likely",
                    "Quality Control": "Moderate defect elevation (2.4%)",
                    "Inventory Management": "No parts consumed yet",
                    "Production Planning": "342 UPH temporary, high risk of forced emergency trip",
                },
            )

        if action == ActionType.CONTROLLED_SHUTDOWN:
            l1.status = LineStatus.SHUTDOWN
            l1.telemetry.speed_pct = 0.0
            l1.telemetry.load_share_pct = 0.0
            l1.telemetry.temperature_c = 42.0
            l1.telemetry.vibration_mms = 0.2
            l1.throughput_uph = 0.0
            l1.defect_rate_pct = 0.0
            l1.scrap_units_last_hour = 0
            l1.telemetry.bearing_wear_index = 0.08
            l1.telemetry.active_component_lot = "LOT-TIS-2026-A9"
            self._push_history(l1)

            part_msg = self.inventory.consume_part(
                "BRG-PRO-442",
                f"{incident.incident_id}: Replaced failed LOT-HYD-2026-B4 bearing on LINE_1.",
            )
            self.inventory.flag_batch_issue(
                "LOT-HYD-2026-B4",
                "Early thermal/vibration wear confirmed on LOT-HYD-2026-B4 during LINE_1 shutdown.",
            )
            self.maintenance.record_maintenance_action(
                f"{incident.incident_id}: Controlled shutdown + replaced spindle bearing with BRG-PRO-442.",
                confirmed_fault="Confirmed inner-race spalling on bearing batch LOT-HYD-2026-B4.",
            )
            return OutcomeSnapshot(
                incident_id=incident.incident_id,
                action_applied=action,
                immediate_summary="Line 1 safely stopped; zero thermal runaway or safety interlock trip.",
                delayed_summary="45-min unbuffered stoppage caused 120 UPH plant loss (240/360 UPH) and delayed ORD-HYD-101.",
                post_line1_temp_c=42.0,
                post_line1_vibration_mms=0.2,
                post_total_throughput_uph=240.0,
                post_scrap_rate_pct=0.33,
                downtime_minutes=45,
                maintenance_diagnosis="Confirmed bearing inner-race spalling on LOT-HYD-2026-B4; replaced with Grade-A BRG-PRO-442.",
                parts_consumed=["BRG-PRO-442 (1 unit)", part_msg],
                post_subsystem_observations={
                    "Machine Monitoring": "Line 1 safely cooled to 42.0C / 0.2 mm/s",
                    "Predictive Maintenance": "Confirmed bearing fault & completed repair",
                    "Quality Control": "Zero defective units produced on Line 1",
                    "Inventory Management": part_msg,
                    "Production Planning": "Heavy throughput deficit (240/360 UPH) because Lines 2 & 3 stayed at baseline 100%",
                },
            )

        if action == ActionType.ISOLATE_AND_REDISTRIBUTE:
            l1.status = LineStatus.SHUTDOWN
            l1.telemetry.speed_pct = 0.0
            l1.telemetry.load_share_pct = 0.0
            l1.telemetry.temperature_c = 41.5
            l1.telemetry.vibration_mms = 0.2
            l1.throughput_uph = 0.0
            l1.defect_rate_pct = 0.0
            l1.scrap_units_last_hour = 0
            l1.telemetry.bearing_wear_index = 0.05
            self._push_history(l1)

            share_l2 = (redistribute_to_lines or {}).get("LINE_2", 50.0)
            share_l3 = (redistribute_to_lines or {}).get("LINE_3", 50.0)

            l2.status = LineStatus.LOAD_BOOSTED
            l2.telemetry.speed_pct = 114.0
            l2.telemetry.load_share_pct = share_l2
            l2.telemetry.temperature_c = 76.2
            l2.telemetry.vibration_mms = 3.5
            l2.throughput_uph = 165.0
            l2.defect_rate_pct = 0.6
            self._push_history(l2)

            l3.status = LineStatus.LOAD_BOOSTED
            l3.telemetry.speed_pct = 114.0
            l3.telemetry.load_share_pct = share_l3
            l3.telemetry.temperature_c = 75.4
            l3.telemetry.vibration_mms = 3.3
            l3.throughput_uph = 165.0
            l3.defect_rate_pct = 0.6
            self._push_history(l3)

            part_msg = self.inventory.consume_part(
                "BRG-PRO-442",
                f"{incident.incident_id}: Preventive bearing swap during coordinated Line 1 isolation.",
            )
            self.maintenance.record_maintenance_action(
                f"{incident.incident_id}: Isolated Line 1 while balancing load to Lines 2 & 3.",
                confirmed_fault="Confirmed lubrication seal fatigue caught early before severe spalling.",
            )
            return OutcomeSnapshot(
                incident_id=incident.incident_id,
                action_applied=action,
                immediate_summary="Line 1 isolated safely; Lines 2 & 3 absorbed +90 UPH (330/360 UPH sustained).",
                delayed_summary="Orders delivered on schedule with 0.4% plant scrap and safe thermal margin on Lines 2 & 3 (<=76.2C).",
                post_line1_temp_c=41.5,
                post_line1_vibration_mms=0.2,
                post_total_throughput_uph=330.0,
                post_scrap_rate_pct=0.40,
                downtime_minutes=20,
                maintenance_diagnosis="Early seal/bearing intervention on Line 1 without unbuffered plant stoppage.",
                parts_consumed=["BRG-PRO-442 (1 unit)", part_msg],
                post_subsystem_observations={
                    "Machine Monitoring": "L1 cooled (41.5C); L2 (76.2C) & L3 (75.4C) stable under boosted load",
                    "Predictive Maintenance": "Proactive Line 1 repair completed in 20 min",
                    "Quality Control": "Plant scrap held at 0.40% (no slow-speed dwell defects)",
                    "Inventory Management": part_msg,
                    "Production Planning": "330/360 UPH achieved (91.7% capacity) — SLA orders protected",
                },
            )

        # MAINTAIN
        l1.status = LineStatus.CRITICAL
        l1.telemetry.temperature_c = min(98.0, (l1.telemetry.temperature_c or 85.0) + 5.5)
        l1.telemetry.vibration_mms = min(9.8, (l1.telemetry.vibration_mms or 6.0) + 1.1)
        self._push_history(l1)
        return OutcomeSnapshot(
            incident_id=incident.incident_id,
            action_applied=action,
            immediate_summary="Continued full-speed operation without intervention.",
            delayed_summary="Thermal & vibration surged past safe operating thresholds.",
            post_line1_temp_c=l1.telemetry.temperature_c or 95.0,
            post_line1_vibration_mms=l1.telemetry.vibration_mms or 8.8,
            post_total_throughput_uph=360.0,
            post_scrap_rate_pct=2.8,
            downtime_minutes=0,
            maintenance_diagnosis="Unmitigated mechanical wear escalation.",
            parts_consumed=[],
            safety_violation_occurred=(l1.telemetry.temperature_c or 0) >= 92.0,
        )
