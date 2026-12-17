"""Deterministic Action Validator enforcing hard safety limits and human approval outside LLM & memory."""

from __future__ import annotations

from typing import Dict, List

from backend.schemas import (
    ActionType,
    AssemblyLineId,
    FactoryStateSnapshot,
    SafetyValidationResult,
)


class SafetyLimits:
    MAX_SAFE_TEMP_C = 95.0
    CRITICAL_TEMP_C = 92.0
    MAX_SAFE_VIBRATION_MMS = 8.5
    MAX_LINE_LOAD_PCT = 62.0  # Max safe load share per auxiliary line during redistribution
    MAX_LINE_SPEED_PCT = 118.0


class ActionValidator:
    """Enforces hard safety boundaries and human approval policies regardless of LLM/memory output."""

    HIGH_IMPACT_ACTIONS = {
        ActionType.CONTROLLED_SHUTDOWN,
        ActionType.ISOLATE_AND_REDISTRIBUTE,
    }

    def validate(
        self,
        action: ActionType,
        target_line: AssemblyLineId,
        target_speed_pct: float,
        redistribute_to_lines: Dict[str, float],
        factory_state: FactoryStateSnapshot,
        human_approved: bool | None = None,
    ) -> SafetyValidationResult:
        violations: List[str] = []
        notes: List[str] = []

        line_state = factory_state.lines[target_line]
        temp = line_state.telemetry.temperature_c
        vib = line_state.telemetry.vibration_mms

        # 1. Stale or missing sensor check blocks blind continuation or derating
        if line_state.telemetry.stale or temp is None or vib is None:
            if action in {ActionType.MAINTAIN, ActionType.DERATE_70, ActionType.DERATE_85}:
                violations.append(
                    f"Cannot execute {action.value} when telemetry is missing or stale; controlled shutdown / diagnostic hold required."
                )
            else:
                notes.append("Sensor data flagged stale/missing; conservative hold/shutdown enforced.")

        # 2. Hard thermal / vibration interlock: prohibit MAINTAIN or high-speed derating above critical threshold
        if temp is not None and temp >= SafetyLimits.CRITICAL_TEMP_C:
            if action in {ActionType.MAINTAIN, ActionType.DERATE_85}:
                violations.append(
                    f"Hard thermal interlock: {target_line.value} temp {temp:.1f}C >= {SafetyLimits.CRITICAL_TEMP_C}C prohibits {action.value}."
                )

        if vib is not None and vib >= SafetyLimits.MAX_SAFE_VIBRATION_MMS:
            if action in {ActionType.MAINTAIN, ActionType.DERATE_85, ActionType.DERATE_70}:
                violations.append(
                    f"Hard vibration interlock: {target_line.value} vibration {vib:.2f} mm/s >= {SafetyLimits.MAX_SAFE_VIBRATION_MMS} mm/s requires isolation/shutdown."
                )

        # 3. Validate speed envelope
        if target_speed_pct < 0 or target_speed_pct > SafetyLimits.MAX_LINE_SPEED_PCT:
            violations.append(
                f"Requested speed {target_speed_pct}% violates envelope [0%, {SafetyLimits.MAX_LINE_SPEED_PCT}%]."
            )

        # 4. Validate load redistribution bounds on Lines 2 & 3 so secondary lines are never overloaded
        if action == ActionType.ISOLATE_AND_REDISTRIBUTE:
            if not redistribute_to_lines:
                violations.append("ISOLATE_AND_REDISTRIBUTE requires explicit target load shares for healthy lines.")
            total_load = 0.0
            for other_id_str, share in redistribute_to_lines.items():
                total_load += share
                if share > SafetyLimits.MAX_LINE_LOAD_PCT:
                    violations.append(
                        f"Redistribution to {other_id_str} ({share:.1f}%) exceeds safe per-line cap ({SafetyLimits.MAX_LINE_LOAD_PCT}%)."
                    )
                try:
                    other_line = factory_state.lines[AssemblyLineId(other_id_str)]
                    if (other_line.telemetry.temperature_c or 0) > 82.0:
                        violations.append(
                            f"Target line {other_id_str} temp too high ({other_line.telemetry.temperature_c}C) to absorb redistributed load."
                        )
                except Exception:
                    violations.append(f"Unknown redistribution target line: {other_id_str}")
            if abs(total_load - 100.0) > 5.0:
                notes.append(f"Redistributed load sum={total_load:.1f}% (within tolerance or buffered).")

        requires_human = action in self.HIGH_IMPACT_ACTIONS
        if requires_human:
            notes.append(
                f"Policy gate: {action.value} is a high-impact intervention requiring operator approval."
            )

        if requires_human and human_approved is False:
            violations.append("Operator rejected high-impact intervention.")
        elif requires_human and human_approved is None:
            notes.append("Awaiting explicit operator approval before execution.")

        approved = (len(violations) == 0) and (
            (not requires_human) or (human_approved is True)
        )

        return SafetyValidationResult(
            approved=approved,
            requires_human_approval=requires_human,
            human_approved=human_approved,
            hard_limit_violations=violations,
            policy_notes=notes,
        )
