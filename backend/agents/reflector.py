"""Reflector Agent — evaluates expected vs actual outcomes across all 5 domains and retains lessons in Hindsight."""

from __future__ import annotations

from typing import Dict, List

from backend.memory.hindsight_service import HindsightService
from backend.schemas import (
    ActionType,
    ExecutorRecommendation,
    IncidentInput,
    OutcomeSnapshot,
    ReflectorEvaluation,
)


class ReflectorAgent:
    """Evaluates cross-functional outcomes and updates shared Hindsight Memory Bank."""

    def __init__(self, hindsight: HindsightService) -> None:
        self.hindsight = hindsight

    def evaluate_and_learn(
        self,
        incident: IncidentInput,
        recommendation: ExecutorRecommendation,
        outcome: OutcomeSnapshot,
    ) -> ReflectorEvaluation:
        expected = recommendation.expected_outcome
        action = outcome.action_applied

        expected_vs_actual: Dict[str, str] = {
            "temperature": f"Expected {expected.expected_temp_trend} vs Actual Line 1={outcome.post_line1_temp_c:.1f}C",
            "throughput_uph": f"Expected {expected.expected_throughput_uph:.1f} units/hr vs Actual {outcome.post_total_throughput_uph:.1f} units/hr",
            "scrap_rate_pct": f"Expected {expected.expected_scrap_rate_pct:.2f}% vs Actual {outcome.post_scrap_rate_pct:.2f}%",
            "downtime_min": f"Expected {expected.expected_downtime_minutes} min vs Actual {outcome.downtime_minutes} min",
        }

        cross_domain = dict(outcome.post_subsystem_observations)
        immediate_effects = [outcome.immediate_summary]
        delayed_side_effects = [outcome.delayed_summary]
        contradictions: List[str] = []
        confirmed_facts: List[str] = [
            f"Action executed: {action.value} on {incident.line_id.value}.",
            f"Post-action plant throughput={outcome.post_total_throughput_uph:.1f} units/hr, avg scrap={outcome.post_scrap_rate_pct:.2f}%.",
        ]
        hypotheses: List[str] = []

        if action == ActionType.DERATE_70:
            classification = "MIXED"
            contradictions.append(
                "Expected temperature stabilization without quality penalty, but QC observed delayed +3.3% scrap spike after 2h."
            )
            hypotheses.append(
                "Hypothesis: Slowing Line 1 to 70% alters thermal dwell time, elevating surface defects while masking bearing wear."
            )
            revised_lesson = (
                "70% speed derating temporarily cools Line 1 but causes delayed scrap spikes (~3.9%) and leaves mechanical wear unresolved."
            )
            conditions = "Applies when Line 1 temp is 83-88C and 70% derate is run >90 minutes."
            short_summary = "Incident-1 (70% derate): cooled temp to 77.8C, but caused delayed 3.9% QC scrap spike."
            tags = ["line_1", "derate_70", "quality_scrap", "delayed_effect"]

        elif action == ActionType.DERATE_85:
            classification = "FAILURE"
            contradictions.append(
                "Expected 85% speed to stabilize below 83C; actual temp rebounded to 91.2C with 7.3 mm/s vibration."
            )
            hypotheses.append(
                "Hypothesis: Once bearing wear >0.55 and vibration >6.5 mm/s, 85% speed cannot overcome frictional heating."
            )
            revised_lesson = (
                "85% speed derating is insufficient to prevent thermal rebound when vibration >=6.5 mm/s on worn bearing lot; escalate to isolation."
            )
            conditions = "Conditional: applies when vibration >=6.5 mm/s and bearing wear index >0.55 (not all 85% cases)."
            short_summary = "Incident-2 (85% derate): temp rebounded to 91.2C, vibration 7.3 mm/s; insufficient cooling margin."
            tags = ["line_1", "derate_85", "thermal_rebound", "vibration"]

        elif action == ActionType.CONTROLLED_SHUTDOWN:
            classification = "MIXED"
            contradictions.append(
                "Controlled shutdown prevented safety failure and confirmed faulty LOT-HYD-2026-B4 bearing, "
                "but unbuffered stoppage dropped total output to 240/360 units/hr and delayed ORD-HYD-101."
            )
            confirmed_facts.append(outcome.maintenance_diagnosis)
            revised_lesson = (
                "Unbuffered Line 1 controlled shutdown protects equipment and catches faulty bearing lot LOT-HYD-2026-B4, "
                "but drops plant output to 240 units/hr. Next comparable surge should isolate Line 1 AND redistribute load to Lines 2 & 3."
            )
            conditions = "Applies when Line 2 & Line 3 are healthy (<80C) with spare capacity >=70 units/hr."
            short_summary = "Incident-3 (Controlled Shutdown): stopped safely, replaced LOT-HYD-2026-B4, but lost 120 units/hr without load redistribution."
            tags = ["line_1", "shutdown", "bearing_lot_b4", "throughput_loss", "redistribute"]

        elif action == ActionType.ISOLATE_AND_REDISTRIBUTE:
            classification = "SUCCESS"
            confirmed_facts.append(
                "Proactive Line 1 isolation + 50/50 load redistribution to Lines 2 & 3 sustained 330/360 units/hr (91.7%) with 0.40% scrap."
            )
            revised_lesson = (
                "Reinforced: When Line 1 escalates (temp >=88C, vib >=7.0 mm/s) and Lines 2 & 3 have spare capacity, "
                "ISOLATE_AND_REDISTRIBUTE outperforms both derating (avoids scrap/rebound) and unbuffered shutdown (avoids 120 units/hr loss)."
            )
            conditions = "Valid only while Lines 2 & 3 remain <=82C and <=62% plant load share per line."
            short_summary = "Incident-4 (Isolate + Redistribute): Line 1 stopped safely; Lines 2 & 3 held 330/360 units/hr and 0.40% scrap."
            tags = ["line_1", "isolate_and_redistribute", "line_2", "line_3", "load_balancing", "success"]

        else:
            classification = "FAILURE"
            contradictions.append("Continuing full speed caused unsafe thermal/vibration escalation.")
            revised_lesson = "Maintaining 100% speed during co-rising temp and vibration violates thermal safety limits."
            conditions = "Applies whenever Line 1 temp >=85C and vibration >=6.0 mm/s."
            short_summary = f"{incident.incident_id} (MAINTAIN): unsafe thermal escalation."
            tags = ["line_1", "maintain", "safety_risk"]

        # Store rich cross-functional experience in Hindsight
        memory_document = (
            f"Incident {incident.incident_id} ({incident.title}) on {incident.line_id.value} [{incident.shift}]. "
            f"Action: {action.value}. Immediate: {outcome.immediate_summary} "
            f"Delayed: {outcome.delayed_summary} Diagnosis: {outcome.maintenance_diagnosis} "
            f"Cross-domain: {cross_domain}. Revised Lesson: {revised_lesson} "
            f"Conditions: {conditions}"
        )
        retained, _mode = self.hindsight.retain(
            content=memory_document,
            context=f"FactorySight Reflector evaluation for {incident.incident_id}",
            incident_id=incident.incident_id,
            tags=tags,
            metadata={
                "short_summary": short_summary,
                "revised_lesson": revised_lesson,
                "classification": classification,
                "action": action.value,
            },
        )
        synthesis, _ = self.hindsight.reflect(
            query=(
                f"Given {incident.incident_id} ({action.value} -> {classification}), "
                "what operational strategy should Executor prioritize on Line 1 thermal and vibration surges?"
            ),
            incident_id=incident.incident_id,
        )

        return ReflectorEvaluation(
            incident_id=incident.incident_id,
            outcome_classification=classification,
            expected_vs_actual=expected_vs_actual,
            cross_domain_consequences=cross_domain,
            immediate_effects=immediate_effects,
            delayed_side_effects=delayed_side_effects,
            contradictions_found=contradictions,
            confirmed_facts=confirmed_facts,
            hypotheses=hypotheses,
            revised_lesson=revised_lesson,
            lesson_applicability_conditions=conditions,
            retained_in_hindsight=retained,
            reflect_synthesis=synthesis,
        )
