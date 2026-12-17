"""Shared data contracts for FactorySight (Executor, Reflector, 5 Subsystems, Simulator, Hindsight)."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).isoformat()


class AssemblyLineId(str, Enum):
    LINE_1 = "LINE_1"
    LINE_2 = "LINE_2"
    LINE_3 = "LINE_3"


class LineStatus(str, Enum):
    NOMINAL = "NOMINAL"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"
    DERATED = "DERATED"
    SHUTDOWN = "SHUTDOWN"
    LOAD_BOOSTED = "LOAD_BOOSTED"


class ActionType(str, Enum):
    MAINTAIN = "MAINTAIN"
    DERATE_70 = "DERATE_70"
    DERATE_85 = "DERATE_85"
    CONTROLLED_SHUTDOWN = "CONTROLLED_SHUTDOWN"
    ISOLATE_AND_REDISTRIBUTE = "ISOLATE_AND_REDISTRIBUTE"
    SAFE_HOLD = "SAFE_HOLD"


class EvidenceStatus(str, Enum):
    CONFIRMED_FACT = "CONFIRMED_FACT"
    OBSERVATION = "OBSERVATION"
    HYPOTHESIS = "HYPOTHESIS"
    LEARNED_CORRELATION = "LEARNED_CORRELATION"
    MISSING_DATA = "MISSING_DATA"


class SensorReading(BaseModel):
    line_id: AssemblyLineId
    timestamp: str = Field(default_factory=utc_now_iso)
    temperature_c: Optional[float] = None
    vibration_mms: Optional[float] = None
    pressure_bar: Optional[float] = None
    speed_pct: float = 100.0
    load_share_pct: float = 33.3
    current_amp: Optional[float] = None
    bearing_wear_index: float = 0.15
    active_component_lot: str = "LOT-HYD-2026-B4"
    stale: bool = False
    sensor_fault_note: Optional[str] = None


class AssemblyLineState(BaseModel):
    line_id: AssemblyLineId
    name: str
    status: LineStatus = LineStatus.NOMINAL
    telemetry: SensorReading
    throughput_uph: float = 120.0
    target_uph: float = 120.0
    defect_rate_pct: float = 0.6
    scrap_units_last_hour: int = 1
    active_orders: List[str] = Field(default_factory=list)
    last_maintenance_hours_ago: float = 180.0
    temperature_history: List[float] = Field(default_factory=list)
    vibration_history: List[float] = Field(default_factory=list)


class FactoryStateSnapshot(BaseModel):
    tick: int = 0
    scenario_step: int = 0
    simulated_mode_label: str = "SIMULATED_CONTROLLED_FACTORY"
    plant_banner: str = "FACTORYSIGHT // HACK WITH HYDERABAD 4.0 // DEVNOVATE x HINDSIGHT"
    lines: Dict[AssemblyLineId, AssemblyLineState]
    total_throughput_uph: float
    target_total_uph: float = 360.0
    total_scrap_rate_pct: float
    active_incident_id: Optional[str] = None
    pending_approval_incident_id: Optional[str] = None


# ---- Five Mandatory Subsystem Output Contracts ----


class MachineMonitoringOutput(BaseModel):
    subsystem: str = "Machine Monitoring"
    queried_at: str = Field(default_factory=utc_now_iso)
    line_id: AssemblyLineId
    current_readings: Dict[str, Any]
    anomalies_detected: List[str] = Field(default_factory=list)
    severity: str = "NORMAL"
    trend_direction: str = "STABLE"
    thresholds_crossed_or_approached: List[str] = Field(default_factory=list)
    data_quality_flags: List[str] = Field(default_factory=list)
    data_missing: bool = False
    evidence_status: EvidenceStatus = EvidenceStatus.OBSERVATION


class PredictiveMaintenanceOutput(BaseModel):
    subsystem: str = "Predictive Maintenance"
    queried_at: str = Field(default_factory=utc_now_iso)
    line_id: AssemblyLineId
    suspected_faults: List[str] = Field(default_factory=list)
    supporting_evidence: List[str] = Field(default_factory=list)
    confidence_status: str = "LOW"
    relevant_maintenance_history: List[str] = Field(default_factory=list)
    recommended_inspection: Optional[str] = None
    urgency: str = "ROUTINE"
    confirmed_diagnosis: Optional[str] = None
    data_missing: bool = False
    evidence_status: EvidenceStatus = EvidenceStatus.HYPOTHESIS


class QualityControlOutput(BaseModel):
    subsystem: str = "Quality Control"
    queried_at: str = Field(default_factory=utc_now_iso)
    line_id: AssemblyLineId
    defect_rate_pct: float
    scrap_units_last_hour: int
    rework_rate_pct: float
    yield_pct: float
    before_after_delta: Optional[str] = None
    delayed_quality_effects: List[str] = Field(default_factory=list)
    affected_batch_ids: List[str] = Field(default_factory=list)
    uncertainty_note: str = "Correlation observed; causal link requires post-action inspection."
    data_missing: bool = False
    evidence_status: EvidenceStatus = EvidenceStatus.OBSERVATION


class InventoryManagementOutput(BaseModel):
    subsystem: str = "Inventory Management"
    queried_at: str = Field(default_factory=utc_now_iso)
    required_part_id: str
    part_description: str
    available_quantity: int
    storage_location: str
    supplier_name: str
    batch_lot_id: str
    lead_time_hours: float
    shortage_warning: bool = False
    batch_reliability_notes: List[str] = Field(default_factory=list)
    approved_substitute_part_id: Optional[str] = None
    data_missing: bool = False
    evidence_status: EvidenceStatus = EvidenceStatus.CONFIRMED_FACT


class ProductionPlanningOutput(BaseModel):
    subsystem: str = "Production Planning"
    queried_at: str = Field(default_factory=utc_now_iso)
    affected_line_id: AssemblyLineId
    current_total_throughput_uph: float
    target_total_throughput_uph: float
    action_tradeoffs: Dict[str, Dict[str, Any]] = Field(default_factory=dict)
    spare_capacity_on_other_lines: Dict[str, float] = Field(default_factory=dict)
    affected_orders: List[str] = Field(default_factory=list)
    estimated_recovery_minutes: int = 0
    safety_precedence_note: str = "Production targets never override safety interlocks."
    data_missing: bool = False
    evidence_status: EvidenceStatus = EvidenceStatus.CONFIRMED_FACT


class SubsystemBundle(BaseModel):
    machine_monitoring: MachineMonitoringOutput
    predictive_maintenance: PredictiveMaintenanceOutput
    quality_control: QualityControlOutput
    inventory_management: InventoryManagementOutput
    production_planning: ProductionPlanningOutput


# ---- Memory, Safety, Executor & Reflector Contracts ----


class MemoryReference(BaseModel):
    memory_id: str
    incident_id: Optional[str] = None
    summary: str
    lesson: Optional[str] = None
    relevance_score: float = 0.0
    why_relevant: str
    source_mode: str = "HINDSIGHT"


class HindsightActivityEntry(BaseModel):
    timestamp: str = Field(default_factory=utc_now_iso)
    operation: str  # RETAIN | RECALL | REFLECT | ERROR
    bank_id: str
    mode: str  # HINDSIGHT_CLOUD | LOCAL_SANDBOX_FALLBACK | UNAVAILABLE
    incident_id: Optional[str] = None
    summary: str
    details: Dict[str, Any] = Field(default_factory=dict)


class SafetyValidationResult(BaseModel):
    approved: bool
    requires_human_approval: bool
    human_approved: Optional[bool] = None
    hard_limit_violations: List[str] = Field(default_factory=list)
    policy_notes: List[str] = Field(default_factory=list)
    validated_at: str = Field(default_factory=utc_now_iso)


class IncidentInput(BaseModel):
    incident_id: str
    line_id: AssemblyLineId = AssemblyLineId.LINE_1
    shift: str = "SHIFT_B"
    title: str
    description: str
    triggered_at: str = Field(default_factory=utc_now_iso)
    inject_stale_sensor: bool = False


class ExpectedOutcome(BaseModel):
    expected_temp_trend: str
    expected_throughput_uph: float
    expected_scrap_rate_pct: float
    expected_downtime_minutes: int
    key_risks: List[str] = Field(default_factory=list)


class ExecutorRecommendation(BaseModel):
    incident_id: str
    mode: str = "MEMORY_ENABLED"  # MEMORY_ENABLED | STATELESS_BASELINE
    llm_provider: str = "deterministic-fallback"
    recommended_action: ActionType
    target_speed_pct: float = 100.0
    redistribute_to_lines: Dict[str, float] = Field(default_factory=dict)
    rationale: str
    confidence: float
    uncertainty_notes: List[str] = Field(default_factory=list)
    recalled_memories: List[MemoryReference] = Field(default_factory=list)
    hindsight_status: str = "LOCAL_SANDBOX_FALLBACK"
    reflect_synthesis: Optional[str] = None
    subsystem_bundle: SubsystemBundle
    expected_outcome: ExpectedOutcome
    safety_validation: SafetyValidationResult
    agent_trace: List[Dict[str, str]] = Field(default_factory=list)


class OutcomeSnapshot(BaseModel):
    incident_id: str
    action_applied: ActionType
    immediate_summary: str
    delayed_summary: str
    post_line1_temp_c: float
    post_line1_vibration_mms: float
    post_total_throughput_uph: float
    post_scrap_rate_pct: float
    downtime_minutes: int
    maintenance_diagnosis: str
    parts_consumed: List[str] = Field(default_factory=list)
    post_subsystem_observations: Dict[str, Any] = Field(default_factory=dict)
    safety_violation_occurred: bool = False


class ReflectorEvaluation(BaseModel):
    incident_id: str
    evaluated_at: str = Field(default_factory=utc_now_iso)
    outcome_classification: str  # SUCCESS | MIXED | FAILURE
    expected_vs_actual: Dict[str, str]
    cross_domain_consequences: Dict[str, str]
    immediate_effects: List[str]
    delayed_side_effects: List[str]
    contradictions_found: List[str] = Field(default_factory=list)
    confirmed_facts: List[str]
    hypotheses: List[str]
    revised_lesson: str
    lesson_applicability_conditions: str
    retained_in_hindsight: bool
    llm_provider: str = "deterministic-evaluator"
    reflect_synthesis: Optional[str] = None


class IncidentRunRecord(BaseModel):
    incident: IncidentInput
    recommendation: ExecutorRecommendation
    outcome: Optional[OutcomeSnapshot] = None
    reflection: Optional[ReflectorEvaluation] = None
    stateless_comparison: Optional[ExecutorRecommendation] = None
    stateless_outcome: Optional[OutcomeSnapshot] = None
