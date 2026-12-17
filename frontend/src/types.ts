export type LineStatus =
  | "NOMINAL"
  | "WARNING"
  | "CRITICAL"
  | "DERATED"
  | "SHUTDOWN"
  | "LOAD_BOOSTED";

export type AssemblyLineId = "LINE_1" | "LINE_2" | "LINE_3";

export type ActionType =
  | "MAINTAIN"
  | "DERATE_70"
  | "DERATE_85"
  | "CONTROLLED_SHUTDOWN"
  | "ISOLATE_AND_REDISTRIBUTE"
  | "SAFE_HOLD";

export interface SensorReading {
  line_id: AssemblyLineId;
  timestamp: string;
  temperature_c: number | null;
  vibration_mms: number | null;
  pressure_bar: number | null;
  speed_pct: number;
  load_share_pct: number;
  current_amp: number | null;
  bearing_wear_index: number;
  active_component_lot: string;
  stale: boolean;
  sensor_fault_note?: string | null;
}

export interface AssemblyLineState {
  line_id: AssemblyLineId;
  name: string;
  status: LineStatus;
  telemetry: SensorReading;
  throughput_uph: number;
  target_uph: number;
  defect_rate_pct: number;
  scrap_units_last_hour: number;
  active_orders: string[];
  last_maintenance_hours_ago: number;
  temperature_history: number[];
  vibration_history: number[];
}

export interface FactoryStateSnapshot {
  tick: number;
  scenario_step: number;
  simulated_mode_label: string;
  plant_banner: string;
  lines: Record<AssemblyLineId, AssemblyLineState>;
  total_throughput_uph: number;
  target_total_uph: number;
  total_scrap_rate_pct: number;
  active_incident_id?: string | null;
  pending_approval_incident_id?: string | null;
}

export interface SubsystemBundle {
  machine_monitoring: {
    subsystem: string;
    queried_at: string;
    severity: string;
    trend_direction: string;
    anomalies_detected: string[];
    thresholds_crossed_or_approached: string[];
    data_quality_flags: string[];
    data_missing: boolean;
    evidence_status: string;
  };
  predictive_maintenance: {
    subsystem: string;
    queried_at: string;
    suspected_faults: string[];
    supporting_evidence: string[];
    confidence_status: string;
    relevant_maintenance_history: string[];
    recommended_inspection?: string | null;
    urgency: string;
    confirmed_diagnosis?: string | null;
    data_missing: boolean;
    evidence_status: string;
  };
  quality_control: {
    subsystem: string;
    queried_at: string;
    defect_rate_pct: number;
    scrap_units_last_hour: number;
    rework_rate_pct: number;
    yield_pct: number;
    before_after_delta?: string | null;
    delayed_quality_effects: string[];
    affected_batch_ids?: string[];
    uncertainty_note: string;
    data_missing: boolean;
  };
  inventory_management: {
    subsystem: string;
    queried_at: string;
    required_part_id: string;
    part_description: string;
    available_quantity: number;
    storage_location: string;
    supplier_name: string;
    batch_lot_id: string;
    lead_time_hours: number;
    shortage_warning: boolean;
    batch_reliability_notes: string[];
    approved_substitute_part_id?: string | null;
  };
  production_planning: {
    subsystem: string;
    queried_at: string;
    current_total_throughput_uph: number;
    target_total_throughput_uph: number;
    spare_capacity_on_other_lines: Record<string, number>;
    action_tradeoffs: Record<string, { projected_total_uph: number; downtime_minutes: number; note: string }>;
    affected_orders: string[];
    estimated_recovery_minutes: number;
    safety_precedence_note: string;
  };
}

export interface MemoryReference {
  memory_id: string;
  incident_id?: string | null;
  summary: string;
  lesson?: string | null;
  relevance_score: number;
  why_relevant: string;
  source_mode: string;
}

export interface ExecutorRecommendation {
  incident_id: string;
  mode: string;
  llm_provider: string;
  recommended_action: ActionType;
  target_speed_pct: number;
  redistribute_to_lines: Record<string, number>;
  rationale: string;
  confidence: number;
  uncertainty_notes: string[];
  recalled_memories: MemoryReference[];
  hindsight_status?: string;
  reflect_synthesis?: string | null;
  subsystem_bundle: SubsystemBundle;
  expected_outcome: {
    expected_temp_trend: string;
    expected_throughput_uph: number;
    expected_scrap_rate_pct: number;
    expected_downtime_minutes: number;
    key_risks: string[];
  };
  safety_validation: {
    approved: boolean;
    requires_human_approval: boolean;
    human_approved?: boolean | null;
    hard_limit_violations: string[];
    policy_notes: string[];
  };
  agent_trace: { agent: string; step: string }[];
}

export interface OutcomeSnapshot {
  incident_id: string;
  action_applied: ActionType;
  immediate_summary: string;
  delayed_summary: string;
  post_line1_temp_c: number;
  post_line1_vibration_mms: number;
  post_total_throughput_uph: number;
  post_scrap_rate_pct: number;
  downtime_minutes: number;
  maintenance_diagnosis: string;
  parts_consumed: string[];
  post_subsystem_observations: Record<string, string>;
}

export interface ReflectorEvaluation {
  incident_id: string;
  evaluated_at: string;
  outcome_classification: "SUCCESS" | "MIXED" | "FAILURE";
  expected_vs_actual: Record<string, string>;
  cross_domain_consequences: Record<string, string>;
  immediate_effects: string[];
  delayed_side_effects: string[];
  contradictions_found: string[];
  confirmed_facts: string[];
  hypotheses: string[];
  revised_lesson: string;
  lesson_applicability_conditions: string;
  retained_in_hindsight: boolean;
  llm_provider?: string;
  reflect_synthesis?: string | null;
}

export interface IncidentRunRecord {
  incident: {
    incident_id: string;
    line_id: AssemblyLineId;
    shift: string;
    title: string;
    description: string;
    triggered_at: string;
    inject_stale_sensor: boolean;
  };
  recommendation: ExecutorRecommendation;
  outcome?: OutcomeSnapshot | null;
  reflection?: ReflectorEvaluation | null;
  stateless_comparison?: ExecutorRecommendation | null;
  stateless_outcome?: OutcomeSnapshot | null;
}

export interface HindsightActivityEntry {
  timestamp: string;
  operation: string;
  bank_id: string;
  mode: string;
  incident_id?: string | null;
  summary: string;
  details: Record<string, unknown>;
}

export interface DashboardState {
  hindsight_mode: string;
  hindsight_bank_id: string;
  simulate_outage?: boolean;
  memory_bank_count?: number;
  latest_reflect_synthesis?: string | null;
  groq_configured: boolean;
  groq_model: string;
  factory_state: FactoryStateSnapshot;
  incidents: IncidentRunRecord[];
  hindsight_activity: HindsightActivityEntry[];
}
