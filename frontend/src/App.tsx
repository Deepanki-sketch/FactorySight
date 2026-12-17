import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  Database,
  Factory,
  GitCompare,
  Layers,
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { Factory3DScene } from "./components/Factory3DScene";
import type { AssemblyLineId, DashboardState, IncidentRunRecord } from "./types";

const API_BASE = "";

function statusBadgeClass(status: string): string {
  switch (status) {
    case "NOMINAL":
    case "SUCCESS":
      return "badge-emerald";
    case "WARNING":
    case "DERATED":
    case "MIXED":
      return "badge-amber";
    case "CRITICAL":
    case "FAILURE":
    case "UNAVAILABLE":
      return "badge-rose";
    case "LOAD_BOOSTED":
    case "SHUTDOWN":
    case "HINDSIGHT_CLOUD":
      return "badge-sky";
    default:
      return "badge-slate";
  }
}

export default function App() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [injectStale, setInjectStale] = useState(false);
  const [simOutage, setSimOutage] = useState(false);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/state`);
      if (!res.ok) throw new Error(`Backend HTTP ${res.status}`);
      const json: DashboardState = await res.json();
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach FactorySight API");
    }
  }, []);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  const runStep = async (step: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/scenario/step/${step}?inject_stale=${injectStale}`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error(`Step ${step} failed (HTTP ${res.status})`);
      const json = await res.json();
      if (json.state) setData(json.state);
      else await fetchState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scenario error");
    } finally {
      setLoading(false);
    }
  };

  const handleApproval = async (incidentId: string, approved: boolean) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/incidents/${incidentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved }),
      });
      const json = await res.json();
      if (json.state) setData(json.state);
      else await fetchState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/reset`, { method: "POST" });
      const json: DashboardState = await res.json();
      setData(json);
      setSimOutage(false);
      setInjectStale(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setLoading(false);
    }
  };

  const toggleOutage = async () => {
    const next = !simOutage;
    setSimOutage(next);
    await fetch(`${API_BASE}/api/hindsight/outage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    });
    await fetchState();
  };

  const latestRecord: IncidentRunRecord | undefined =
    data?.incidents[data.incidents.length - 1];
  const pendingId = data?.factory_state.pending_approval_incident_id;
  const lineOrder: AssemblyLineId[] = ["LINE_1", "LINE_2", "LINE_3"];

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="glass-panel top-bar">
        <div>
          <h1 className="brand-title">FactorySight — Consequence-Aware Industrial Intelligence</h1>
          <p className="brand-sub">
            Hack with Hyderabad 4.0 • Devnovate × Hindsight • Executor + Reflector + 5 Mandatory Subsystems
          </p>
        </div>
        <div className="pill-row">
          <span className={`badge ${statusBadgeClass(data?.hindsight_mode || "LOCAL_SANDBOX_FALLBACK")}`}>
            <Brain size={13} /> Hindsight: {data?.hindsight_mode || "CONNECTING..."}
          </span>
          <span className="badge badge-violet">
            <Cpu size={13} /> LLM: {data?.groq_configured ? data.groq_model : "Deterministic Fallback"}
          </span>
          <span className="badge badge-slate">Simulated Plant Data</span>
        </div>
      </header>

      {/* Scenario Progression Controls */}
      <section className="glass-panel controls-bar">
        <div className="btn-group">
          <button className="btn btn-primary" disabled={loading || !!pendingId} onClick={() => runStep(1)}>
            1. Incident 1 (Thermal Drift)
          </button>
          <button className="btn btn-primary" disabled={loading || !!pendingId} onClick={() => runStep(2)}>
            2. Incident 2 (Recurring Surge)
          </button>
          <button className="btn btn-primary" disabled={loading || !!pendingId} onClick={() => runStep(3)}>
            3. Incident 3 (Bearing Fault)
          </button>
          <button className="btn btn-success" disabled={loading || !!pendingId} onClick={() => runStep(4)}>
            4. Incident 4 (Memory vs Stateless)
          </button>
        </div>
        <div className="btn-group">
          <button className={`btn ${injectStale ? "btn-danger" : ""}`} onClick={() => setInjectStale((v) => !v)}>
            <AlertTriangle size={13} /> Stale Sensor: {injectStale ? "ON" : "OFF"}
          </button>
          <button className={`btn ${simOutage ? "btn-danger" : ""}`} onClick={toggleOutage}>
            <Database size={13} /> Hindsight Outage: {simOutage ? "ON" : "OFF"}
          </button>
          <button className="btn" disabled={loading} onClick={handleReset}>
            <RefreshCw size={13} /> Reset Demo
          </button>
        </div>
      </section>

      {error && (
        <div className="glass-panel" style={{ borderColor: "#f43f5e", color: "#fda4af" }}>
          <strong>API Error:</strong> {error}
        </div>
      )}

      {/* Human Approval Policy Gate */}
      {pendingId && latestRecord && (
        <div className="approval-banner">
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: "#fde68a", display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldAlert size={18} /> Action Validator: Human Approval Required for {pendingId}
            </div>
            <div className="muted" style={{ marginTop: 4 }}>
              Executor proposes <strong style={{ color: "#fff" }}>{latestRecord.recommendation.recommended_action}</strong>{" "}
              ({latestRecord.recommendation.rationale})
            </div>
          </div>
          <div className="btn-group">
            <button className="btn btn-success" disabled={loading} onClick={() => handleApproval(pendingId, true)}>
              <CheckCircle2 size={14} /> Approve & Execute
            </button>
            <button className="btn btn-danger" disabled={loading} onClick={() => handleApproval(pendingId, false)}>
              Reject Action
            </button>
          </div>
        </div>
      )}

      {/* 3D Interactive Factory Floor */}
      {data && (
        <section className="glass-panel" style={{ padding: 12 }}>
          <Factory3DScene
            factoryState={data.factory_state}
            hindsightMode={data.hindsight_mode}
            activeAgentStep={
              latestRecord
                ? `${latestRecord.incident.incident_id}: ${latestRecord.recommendation.recommended_action}`
                : undefined
            }
          />
        </section>
      )}

      {/* A. Live Machine Monitoring (3 Assembly Lines) */}
      {data && (
        <section>
          <h2 className="section-title">
            <Factory size={15} /> Live 3-Line Factory Telemetry (Simulated)
          </h2>
          <div className="grid-3">
            {lineOrder.map((lid) => {
              const line = data.factory_state.lines[lid];
              const tel = line.telemetry;
              return (
                <div key={lid} className="glass-panel">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <strong>{line.name}</strong>
                    <span className={`badge ${statusBadgeClass(line.status)}`}>{line.status}</span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Temperature</span>
                    <span className="mono">{tel.temperature_c !== null ? `${tel.temperature_c.toFixed(1)} °C` : "MISSING"}</span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Vibration</span>
                    <span className="mono">{tel.vibration_mms !== null ? `${tel.vibration_mms.toFixed(2)} mm/s` : "MISSING"}</span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Speed / Load Share</span>
                    <span className="mono">{tel.speed_pct.toFixed(0)}% / {tel.load_share_pct.toFixed(1)}%</span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Throughput / Defect</span>
                    <span className="mono">{line.throughput_uph.toFixed(0)} UPH / {line.defect_rate_pct.toFixed(1)}%</span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Bearing Lot / Data Quality</span>
                    <span className="mono">{tel.active_component_lot} {tel.stale ? "⚠ STALE" : "✓ OK"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* B. Five Mandatory Industrial Subsystems */}
      {latestRecord && (
        <section>
          <h2 className="section-title">
            <Layers size={15} /> Five Mandatory Industrial Subsystems — {latestRecord.incident.incident_id}
          </h2>
          <div className="grid-5">
            <div className="glass-panel">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>1. Machine Monitoring</strong>
                <Activity size={15} color="#38bdf8" />
              </div>
              <span className={`badge ${statusBadgeClass(latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity)}`}>
                {latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity}
              </span>
              <p className="muted">{latestRecord.recommendation.subsystem_bundle.machine_monitoring.trend_direction}</p>
              {latestRecord.recommendation.subsystem_bundle.machine_monitoring.anomalies_detected.map((a, i) => (
                <div key={i} className="muted">• {a}</div>
              ))}
              {latestRecord.recommendation.subsystem_bundle.machine_monitoring.data_quality_flags.map((f, i) => (
                <div key={i} style={{ color: "#fda4af", fontSize: 11 }}>⚠ {f}</div>
              ))}
            </div>

            <div className="glass-panel">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>2. Predictive Maint.</strong>
                <Wrench size={15} color="#fbbf24" />
              </div>
              <span className="badge badge-amber">
                Urgency: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.urgency}
              </span>
              <p className="muted">
                Confidence: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.confidence_status}
              </p>
              {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.suspected_faults.map((f, i) => (
                <div key={i} className="muted">• {f}</div>
              ))}
            </div>

            <div className="glass-panel">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>3. Quality Control</strong>
                <ShieldCheck size={15} color="#34d399" />
              </div>
              <div className="metric-row">
                <span className="muted">Defect / Yield</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.quality_control.defect_rate_pct}% /{" "}
                  {latestRecord.recommendation.subsystem_bundle.quality_control.yield_pct}%
                </span>
              </div>
              <p className="muted">{latestRecord.recommendation.subsystem_bundle.quality_control.before_after_delta}</p>
              {latestRecord.recommendation.subsystem_bundle.quality_control.delayed_quality_effects.map((d, i) => (
                <div key={i} style={{ color: "#fcd34d", fontSize: 11 }}>• {d}</div>
              ))}
            </div>

            <div className="glass-panel">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>4. Inventory Mgmt.</strong>
                <Package size={15} color="#a78bfa" />
              </div>
              <div className="metric-row">
                <span className="muted">Part</span>
                <span className="mono">{latestRecord.recommendation.subsystem_bundle.inventory_management.required_part_id}</span>
              </div>
              <div className="metric-row">
                <span className="muted">Stock / Lot</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.inventory_management.available_quantity} ({latestRecord.recommendation.subsystem_bundle.inventory_management.batch_lot_id})
                </span>
              </div>
              <p className="muted">
                Supplier: {latestRecord.recommendation.subsystem_bundle.inventory_management.supplier_name}
              </p>
            </div>

            <div className="glass-panel">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>5. Production Planning</strong>
                <Factory size={15} color="#22d3ee" />
              </div>
              <div className="metric-row">
                <span className="muted">Current / Target</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.production_planning.current_total_throughput_uph} /{" "}
                  {latestRecord.recommendation.subsystem_bundle.production_planning.target_total_throughput_uph} UPH
                </span>
              </div>
              <div className="muted" style={{ marginTop: 6 }}>
                Spare Cap: L2 +{latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_2 ?? 0} UPH, L3 +
                {latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_3 ?? 0} UPH
              </div>
            </div>
          </div>
        </section>
      )}

      {/* C. Executor Decision & D. Reflector Learning */}
      {latestRecord && (
        <section className="grid-2">
          <div className="glass-panel">
            <h2 className="section-title">
              <Cpu size={15} /> Executor Recommendation & Hindsight Recall
            </h2>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span className="badge badge-sky" style={{ fontSize: 13 }}>
                Action: {latestRecord.recommendation.recommended_action}
              </span>
              <span className="badge badge-emerald">
                Safety Approved: {String(latestRecord.recommendation.safety_validation.approved)}
              </span>
            </div>
            <p style={{ fontSize: 13, lineHeight: 1.5 }}>{latestRecord.recommendation.rationale}</p>

            <div style={{ marginTop: 10 }}>
              <strong style={{ fontSize: 12, color: "#93c5fd" }}>
                Recalled Hindsight Memories ({latestRecord.recommendation.recalled_memories.length})
              </strong>
              {latestRecord.recommendation.recalled_memories.length === 0 ? (
                <p className="muted">No prior memories recalled for this incident.</p>
              ) : (
                latestRecord.recommendation.recalled_memories.map((m) => (
                  <div key={m.memory_id} style={{ padding: "8px 10px", marginTop: 6, background: "rgba(30, 41, 59, 0.7)", borderRadius: 8, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{m.incident_id || m.memory_id}</strong>
                      <span className="mono" style={{ color: "#7dd3fc" }}>score {m.relevance_score}</span>
                    </div>
                    <div className="muted" style={{ marginTop: 2 }}>{m.summary}</div>
                    {m.lesson && <div style={{ color: "#6ee7b7", marginTop: 4 }}>Lesson: {m.lesson}</div>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="glass-panel">
            <h2 className="section-title">
              <Brain size={15} /> Reflector Evaluation & Lesson Revision
            </h2>
            {!latestRecord.reflection ? (
              <p className="muted">Waiting for human approval / simulator execution before Reflector evaluates outcomes.</p>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span className={`badge ${statusBadgeClass(latestRecord.reflection.outcome_classification)}`}>
                    Outcome: {latestRecord.reflection.outcome_classification}
                  </span>
                  <span className="badge badge-violet">
                    Retained in Hindsight: {String(latestRecord.reflection.retained_in_hindsight)}
                  </span>
                </div>
                {Object.entries(latestRecord.reflection.expected_vs_actual).map(([k, v]) => (
                  <div key={k} className="metric-row">
                    <span className="muted">{k}</span>
                    <span className="mono" style={{ textAlign: "right" }}>{v}</span>
                  </div>
                ))}
                <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "rgba(16, 185, 129, 0.12)", border: "1px solid rgba(16, 185, 129, 0.35)" }}>
                  <strong style={{ fontSize: 12, color: "#6ee7b7" }}>Revised Conditional Lesson:</strong>
                  <div style={{ fontSize: 13, marginTop: 4 }}>{latestRecord.reflection.revised_lesson}</div>
                  <div className="muted" style={{ marginTop: 4 }}>
                    Conditions: {latestRecord.reflection.lesson_applicability_conditions}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* Stateless vs FactorySight Comparison (Visible on Incident 4+) */}
      {latestRecord?.stateless_comparison && (
        <section className="glass-panel" style={{ borderColor: "rgba(52, 211, 153, 0.45)" }}>
          <h2 className="section-title">
            <GitCompare size={15} /> Stateless Baseline vs. Memory-Enabled FactorySight ({latestRecord.incident.incident_id})
          </h2>
          <div className="grid-2">
            <div style={{ padding: 12, borderRadius: 10, background: "rgba(244, 63, 94, 0.08)", border: "1px solid rgba(244, 63, 94, 0.3)" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>Stateless Baseline (Zero Memory)</strong>
                <span className="badge badge-rose">{latestRecord.stateless_comparison.recommended_action}</span>
              </div>
              <p style={{ fontSize: 12, marginTop: 8 }}>{latestRecord.stateless_comparison.rationale}</p>
              <div className="muted">Recalled Memories: 0 (repeats prior derate mistake)</div>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.35)" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>FactorySight (Hindsight-Enabled)</strong>
                <span className="badge badge-emerald">{latestRecord.recommendation.recommended_action}</span>
              </div>
              <p style={{ fontSize: 12, marginTop: 8 }}>{latestRecord.recommendation.rationale}</p>
              <div className="muted">
                Recalled Memories: {latestRecord.recommendation.recalled_memories.length} • Post-Action Plant Output:{" "}
                {latestRecord.outcome?.post_total_throughput_uph ?? 330} UPH
              </div>
            </div>
          </div>
        </section>
      )}

      {/* E. Hindsight Activity Log & F. Incident Timeline */}
      {data && (
        <section className="grid-2">
          <div className="glass-panel" style={{ maxHeight: 290, overflowY: "auto" }}>
            <h2 className="section-title">
              <Database size={15} /> Hindsight Activity Stream (RETAIN / RECALL / REFLECT)
            </h2>
            {data.hindsight_activity.length === 0 ? (
              <p className="muted">Run Incident 1 to watch Hindsight memory operations live.</p>
            ) : (
              [...data.hindsight_activity].reverse().map((entry, idx) => (
                <div key={idx} className="metric-row" style={{ flexDirection: "column", gap: 2 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span className={`badge ${entry.operation === "ERROR" ? "badge-rose" : "badge-violet"}`}>
                      {entry.operation} • {entry.mode}
                    </span>
                    <span className="mono muted">{entry.incident_id || "BANK"}</span>
                  </div>
                  <div style={{ fontSize: 12 }}>{entry.summary}</div>
                </div>
              ))
            )}
          </div>

          <div className="glass-panel" style={{ maxHeight: 290, overflowY: "auto" }}>
            <h2 className="section-title">
              <Activity size={15} /> Incident Learning Timeline
            </h2>
            {data.incidents.length === 0 ? (
              <p className="muted">No incidents triggered yet. Start with Incident 1 above.</p>
            ) : (
              [...data.incidents].reverse().map((rec) => (
                <div key={rec.incident.incident_id} className="metric-row" style={{ flexDirection: "column", gap: 3 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{rec.incident.incident_id} — {rec.incident.title}</strong>
                    <span className={`badge ${statusBadgeClass(rec.reflection?.outcome_classification || "NOMINAL")}`}>
                      {rec.recommendation.recommended_action}
                    </span>
                  </div>
                  <div className="muted">
                    {rec.outcome ? rec.outcome.delayed_summary : "Awaiting operator approval..."}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
