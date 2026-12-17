"""Reflector Agent — evaluates expected vs actual outcomes across all 5 domains and retains lessons in Hindsight."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from backend.config import settings
from backend.memory.hindsight_service import HindsightService
from backend.schemas import (
    ActionType,
    ExecutorRecommendation,
    IncidentInput,
    OutcomeSnapshot,
    ReflectorEvaluation,
)

try:
    from groq import Groq  # type: ignore
except Exception:  # pragma: no cover
    Groq = None  # type: ignore


class ReflectorAgent:
    """Evaluates cross-functional outcomes and updates shared Hindsight Memory Bank."""

    def __init__(self, hindsight: HindsightService, enable_llm: bool = False) -> None:
        self.hindsight = hindsight
        self._groq_client: Any = None
        if enable_llm and settings.groq_api_key and Groq is not None:
            try:
                self._groq_client = Groq(
                    api_key=settings.groq_api_key,
                    timeout=settings.llm_timeout_seconds,
                )
            except Exception:
                self._groq_client = None

    def _try_groq_reflection(
        self,
        incident: IncidentInput,
        recommendation: ExecutorRecommendation,
        outcome: OutcomeSnapshot,
        expected_vs_actual: Dict[str, str],
    ) -> Optional[Dict[str, Any]]:
        """Synthesize outcome evaluation via Groq when enabled, with bounded retries."""
        if self._groq_client is None:
            return None

        system_prompt = (
            "You are Reflector, a post-incident industrial evaluator for FactorySight. "
            "Compare expected_outcome against actual outcome across thermal, vibration, throughput, scrap, and downtime. "
            "Respond ONLY with valid JSON containing keys: "
            "outcome_classification (SUCCESS | MIXED | FAILURE), "
            "contradictions_found (list of strings), "
            "hypotheses (list of strings), "
            "revised_lesson (string stating exact metrics and actionable takeaway), "
            "lesson_applicability_conditions (string), "
            "short_summary (concise 1-line summary referencing incident_id and action_applied), "
            "tags (list of 3-5 lowercase string tags)."
        )
        payload = {
            "incident": incident.model_dump(),
            "action_applied": outcome.action_applied.value,
            "recommended_action": recommendation.recommended_action.value,
            "expected_outcome": recommendation.expected_outcome.model_dump(),
            "actual_outcome": outcome.model_dump(),
            "expected_vs_actual": expected_vs_actual,
            "active_lot": recommendation.subsystem_bundle.inventory_management.batch_lot_id,
            "spare_capacity": recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines,
        }
        for _ in range(settings.llm_max_retries + 1):
            try:
                completion = self._groq_client.chat.completions.create(
                    model=settings.groq_model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": json.dumps(payload)},
                    ],
                    temperature=0.1,
                    response_format={"type": "json_object"},
                )
                parsed = json.loads(completion.choices[0].message.content or "{}")
                cls = str(parsed["outcome_classification"]).upper()
                if cls not in {"SUCCESS", "MIXED", "FAILURE"}:
                    continue
                if not parsed.get("revised_lesson"):
                    continue
                parsed["outcome_classification"] = cls
                return parsed
            except Exception:
                continue
        return None

    def _compute_outcome_evaluation(
        self,
        incident: IncidentInput,
        recommendation: ExecutorRecommendation,
        outcome: OutcomeSnapshot,
    ) -> Dict[str, Any]:
        """Compute contradictions, hypotheses, and conditional lessons from actual numeric outcome deltas."""
        expected = recommendation.expected_outcome
        action = outcome.action_applied
        temp_c = outcome.post_line1_temp_c
        vib_mms = outcome.post_line1_vibration_mms
        actual_uph = outcome.post_total_throughput_uph
        expected_uph = expected.expected_throughput_uph
        uph_gap = expected_uph - actual_uph
        target_uph_loss = max(0.0, 360.0 - actual_uph)
        actual_scrap = outcome.post_scrap_rate_pct
        expected_scrap = expected.expected_scrap_rate_pct
        scrap_delta = actual_scrap - expected_scrap
        downtime = outcome.downtime_minutes
        active_lot = recommendation.subsystem_bundle.inventory_management.batch_lot_id
        spare_total = sum(
            recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.values()
        )
        speed_label = f"{recommendation.target_speed_pct:.0f}%"

        contradictions: List[str] = []
        confirmed_facts: List[str] = [
            f"Action executed: {action.value} on {incident.line_id.value}.",
            f"Post-action plant throughput={actual_uph:.1f} units/hr, avg scrap={actual_scrap:.2f}%, Line 1 temp={temp_c:.1f}C.",
        ]
        hypotheses: List[str] = []

        if action == ActionType.SAFE_HOLD:
            classification = "MIXED"
            contradictions.append(
                f"Operator rejected {recommendation.recommended_action.value}; engaged safe containment hold at 0% speed "
                f"(throughput {actual_uph:.1f} vs expected {expected_uph:.1f} units/hr)."
            )
            confirmed_facts.append(
                f"{incident.incident_id}: {incident.line_id.value} safely cooled to {temp_c:.1f}C ({vib_mms:.2f} mm/s) under manual inspection hold."
            )
            revised_lesson = (
                f"{incident.incident_id}: Rejecting {recommendation.recommended_action.value} engaged SAFE_HOLD "
                f"(Line 1 at {temp_c:.1f}C), sacrificing {target_uph_loss:.0f} units/hr while avoiding unapproved restart."
            )
            conditions = (
                f"Applies when operator overrides {recommendation.recommended_action.value}; "
                f"requires physical inspection before restarting {incident.line_id.value}."
            )
            short_summary = (
                f"{incident.incident_id} (SAFE_HOLD): operator rejected {recommendation.recommended_action.value}; "
                f"Line 1 held safely at {temp_c:.1f}C ({actual_uph:.0f} units/hr)."
            )
            tags = [incident.line_id.value.lower(), "safe_hold", "operator_rejected", active_lot.lower()]

        elif (
            outcome.safety_violation_occurred
            or temp_c >= 90.0
            or (vib_mms >= 7.0 and temp_c >= 85.0)
            or (action == ActionType.MAINTAIN and temp_c >= 86.0)
        ):
            classification = "FAILURE"
            contradictions.append(
                f"Expected {expected.expected_temp_trend}, but actual post-action telemetry reached "
                f"{temp_c:.1f}C and {vib_mms:.2f} mm/s vibration."
            )
            hypotheses.append(
                f"Hypothesis: {action.value} ({speed_label} speed) cannot arrest frictional heating once vibration "
                f"reaches {vib_mms:.2f} mm/s on component lot {active_lot}."
            )
            revised_lesson = (
                f"{incident.incident_id}: {action.value} ({speed_label}) failed to prevent thermal rebound "
                f"(reached {temp_c:.1f}C at {vib_mms:.2f} mm/s vibration); escalate to isolation or shutdown."
            )
            conditions = (
                f"Conditional: applies when {incident.line_id.value} temp >=85C and vibration "
                f">={max(6.5, vib_mms - 0.8):.1f} mm/s on lot {active_lot}."
            )
            short_summary = (
                f"{incident.incident_id} ({action.value} {speed_label}): thermal rebound to {temp_c:.1f}C, "
                f"vibration {vib_mms:.2f} mm/s; insufficient cooling margin."
            )
            tags = [incident.line_id.value.lower(), action.value.lower(), "thermal_rebound", "vibration"]

        elif scrap_delta >= 0.4 or actual_scrap >= 1.4:
            classification = "MIXED"
            contradictions.append(
                f"Line temperature stabilized at {temp_c:.1f}C, but scrap jumped from expected {expected_scrap:.2f}% "
                f"to {actual_scrap:.2f}% plant avg ({outcome.delayed_summary})."
            )
            hypotheses.append(
                f"Hypothesis: Running {action.value} ({speed_label}) changes thermal dwell time, elevating quality scrap "
                f"without resolving mechanical fault ({outcome.maintenance_diagnosis})."
            )
            revised_lesson = (
                f"{incident.incident_id}: {action.value} ({speed_label}) cooled {incident.line_id.value} to {temp_c:.1f}C "
                f"but caused +{max(0.0, scrap_delta):.2f}% delayed scrap ({actual_scrap:.2f}% plant avg); avoid repeating {speed_label} derating."
            )
            conditions = (
                f"Applies when {incident.line_id.value} runs {action.value} ({speed_label}) under thermal drift >82C."
            )
            short_summary = (
                f"{incident.incident_id} ({action.value} {speed_label}): cooled to {temp_c:.1f}C, "
                f"but incurred delayed quality scrap spike ({actual_scrap:.2f}% avg)."
            )
            tags = [incident.line_id.value.lower(), action.value.lower(), "quality_scrap", "delayed_effect"]

        elif downtime >= 30 or uph_gap >= 40.0 or actual_uph <= 260.0:
            classification = "MIXED"
            contradictions.append(
                f"{action.value} secured equipment ({temp_c:.1f}C; {outcome.maintenance_diagnosis}), but unbuffered stoppage "
                f"reduced throughput to {actual_uph:.1f} units/hr over {downtime} min ({outcome.delayed_summary})."
            )
            confirmed_facts.append(outcome.maintenance_diagnosis)
            revised_lesson = (
                f"{incident.incident_id}: Unbuffered {action.value} prevented damage and diagnosed {active_lot} "
                f"({temp_c:.1f}C), but lost {target_uph_loss:.0f} units/hr ({actual_uph:.0f}/360 units/hr). "
                f"Next surge should isolate Line 1 and redistribute load across Lines 2 & 3 ({spare_total:.0f} units/hr spare)."
            )
            conditions = (
                "Applies when Lines 2 & 3 remain healthy (<82C) with spare capacity >=70 units/hr."
            )
            short_summary = (
                f"{incident.incident_id} ({action.value}): stopped safely at {temp_c:.1f}C, "
                f"but dropped plant output to {actual_uph:.0f}/360 units/hr without load redistribution."
            )
            tags = [incident.line_id.value.lower(), action.value.lower(), "throughput_loss", "redistribute"]

        else:
            classification = "SUCCESS"
            confirmed_facts.append(
                f"{outcome.immediate_summary} Sustained {actual_uph:.1f}/360 units/hr with {actual_scrap:.2f}% scrap."
            )
            revised_lesson = (
                f"{incident.incident_id}: {action.value} cooled {incident.line_id.value} to {temp_c:.1f}C "
                f"({downtime} min downtime) while maintaining {actual_uph:.0f}/360 units/hr and {actual_scrap:.2f}% scrap."
            )
            conditions = "Valid only while Lines 2 & 3 remain <=82C and <=62% plant load share per line."
            short_summary = (
                f"{incident.incident_id} ({action.value}): stabilized Line 1 ({temp_c:.1f}C) at "
                f"{actual_uph:.0f}/360 units/hr and {actual_scrap:.2f}% scrap."
            )
            tags = [incident.line_id.value.lower(), action.value.lower(), "load_balancing", "success"]

        return {
            "outcome_classification": classification,
            "contradictions_found": contradictions,
            "confirmed_facts": confirmed_facts,
            "hypotheses": hypotheses,
            "revised_lesson": revised_lesson,
            "lesson_applicability_conditions": conditions,
            "short_summary": short_summary,
            "tags": tags,
        }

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
            "vibration": f"Actual Line 1={outcome.post_line1_vibration_mms:.2f} mm/s",
            "throughput_uph": f"Expected {expected.expected_throughput_uph:.1f} units/hr vs Actual {outcome.post_total_throughput_uph:.1f} units/hr",
            "scrap_rate_pct": f"Expected {expected.expected_scrap_rate_pct:.2f}% vs Actual {outcome.post_scrap_rate_pct:.2f}%",
            "downtime_min": f"Expected {expected.expected_downtime_minutes} min vs Actual {outcome.downtime_minutes} min",
        }

        cross_domain = dict(outcome.post_subsystem_observations)
        immediate_effects = [outcome.immediate_summary]
        delayed_side_effects = [outcome.delayed_summary]

        llm_eval = self._try_groq_reflection(incident, recommendation, outcome, expected_vs_actual)
        computed = self._compute_outcome_evaluation(incident, recommendation, outcome)

        if llm_eval is not None:
            reflect_llm_provider = f"groq/{settings.groq_model}"
            classification = llm_eval["outcome_classification"]
            contradictions = list(llm_eval.get("contradictions_found") or computed["contradictions_found"])
            hypotheses = list(llm_eval.get("hypotheses") or computed["hypotheses"])
            revised_lesson = str(llm_eval["revised_lesson"])
            conditions = str(
                llm_eval.get("lesson_applicability_conditions")
                or computed["lesson_applicability_conditions"]
            )
            short_summary = str(llm_eval.get("short_summary") or computed["short_summary"])
            tags = [str(t) for t in (llm_eval.get("tags") or computed["tags"])]
        else:
            reflect_llm_provider = "deterministic-evaluator"
            classification = computed["outcome_classification"]
            contradictions = computed["contradictions_found"]
            hypotheses = computed["hypotheses"]
            revised_lesson = computed["revised_lesson"]
            conditions = computed["lesson_applicability_conditions"]
            short_summary = computed["short_summary"]
            tags = computed["tags"]

        confirmed_facts = computed["confirmed_facts"]

        memory_document = (
            f"Incident {incident.incident_id} ({incident.title}) on {incident.line_id.value} [{incident.shift}]. "
            f"Action: {action.value}. Immediate: {outcome.immediate_summary} "
            f"Delayed: {outcome.delayed_summary} Diagnosis: {outcome.maintenance_diagnosis} "
            f"Metrics: temp={outcome.post_line1_temp_c:.1f}C, vib={outcome.post_line1_vibration_mms:.2f} mm/s, "
            f"throughput={outcome.post_total_throughput_uph:.1f} units/hr, scrap={outcome.post_scrap_rate_pct:.2f}%. "
            f"Cross-domain: {cross_domain}. Revised Lesson: {revised_lesson} "
            f"Conditions: {conditions}"
        )
        retained, _mode = self.hindsight.retain(
            content=memory_document,
            context=f"FactorySight Reflector evaluation for {incident.incident_id}",
            incident_id=incident.incident_id,
            tags=tags,
            metadata={
                "incident_id": incident.incident_id,
                "short_summary": short_summary,
                "revised_lesson": revised_lesson,
                "classification": classification,
                "action": action.value,
            },
        )
        synthesis, _ = self.hindsight.reflect(
            query=(
                f"Given {incident.incident_id} ({action.value} -> {classification}, "
                f"temp={outcome.post_line1_temp_c:.1f}C, output={outcome.post_total_throughput_uph:.1f} units/hr), "
                "what operational strategy should Executor prioritize on subsequent thermal and vibration surges?"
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
            llm_provider=reflect_llm_provider,
            reflect_synthesis=synthesis,
        )
