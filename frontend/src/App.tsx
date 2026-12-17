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

function badgeClass(status: string): string {
  switch (status) {
    case "NOMINAL":
    case "SUCCESS":
      return "badge-nominal";
    case "WARNING":
    case "DERATED":
    case "MIXED":
      return "badge-warn";
    case "CRITICAL":
    case "FAILURE":
    case "UNAVAILABLE":
      return "badge-crit";
    case "LOAD_BOOSTED":
    case "SHUTDOWN":
    case "HINDSIGHT_CLOUD":
      return "badge-blue";
    default:
      return "badge-neutral";
  }
}

export default function App() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [injectStale, setInjectStale] = useState(false);
  const [simOutage, setSimOutage] = useState(false);
  const [activeTab, setActiveTab] = useState<"decision" | "subsystems" | "memory">("decision");

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/state");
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
      const res = await fetch(`/api/scenario/step/${step}?inject_stale=${injectStale}`, {
        method: "POST",
      });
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
      const res = await fetch(`/api/incidents/${incidentId}/approve`, {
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
      const res = await fetch("/api/reset", { method: "POST" });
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
    await fetch("/api/hindsight/outage", {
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
      {/* Clean Minimalist Header */}
      <header className="card top-bar">
        <div>
          <h1 className="brand-title">FactorySight</h1>
          <p className="brand-sub">
            Hack with Hyderabad 4.0 • Devnovate × Hindsight • Consequence-Aware Decision Intelligence
          </p>
        </div>
        <div className="pill-row">
          <span className={`badge ${badgeClass(data?.hindsight_mode || "LOCAL_SANDBOX_FALLBACK")}`}>
            <Brain size={12} /> {data?.hindsight_mode || "CONNECTING"}
          </span>
          <span className="badge badge-neutral">
            <Cpu size={12} /> {data?.groq_configured ? data.groq_model : "Deterministic Engine"}
          </span>
          <span className="badge badge-neutral">Simulated Data</span>
        </div>
      </header>

      {/* Scenario Stepper */}
      <section className="card controls-bar">
        <div className="btn-group">
          <button className="btn btn-dark" disabled={loading || !!pendingId} onClick={() => runStep(1)}>
            1. Thermal Drift
          </button>
          <button className="btn btn-dark" disabled={loading || !!pendingId} onClick={() => runStep(2)}>
            2. Recurring Surge
          </button>
          <button className="btn btn-dark" disabled={loading || !!pendingId} onClick={() => runStep(3)}>
            3. Bearing Fault
          </button>
          <button className="btn btn-accent" disabled={loading || !!pendingId} onClick={() => runStep(4)}>
            4. Memory vs. Stateless
          </button>
        </div>
        <div className="btn-group">
          <button className={`btn ${injectStale ? "btn-danger" : ""}`} onClick={() => setInjectStale((v) => !v)}>
            <AlertTriangle size={12} /> Stale Sensor: {injectStale ? "ON" : "OFF"}
          </button>
          <button className={`btn ${simOutage ? "btn-danger" : ""}`} onClick={toggleOutage}>
            <Database size={12} /> Outage: {simOutage ? "ON" : "OFF"}
          </button>
          <button className="btn" disabled={loading} onClick={handleReset}>
            <RefreshCw size={12} /> Reset
          </button>
        </div>
      </section>

      {error && (
        <div className="card" style={{ borderColor: "#fecdd3", background: "#fff1f2", color: "#9f1239" }}>
          <strong>API Error:</strong> {error}
        </div>
      )}

      {/* Human Approval Gate */}
      {pendingId && latestRecord && (
        <div className="approval-banner">
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, color: "#92400e", display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldAlert size={16} /> Human Approval Required — {pendingId}
            </div>
            <div className="muted" style={{ marginTop: 3 }}>
              Executor recommends <strong>{latestRecord.recommendation.recommended_action}</strong>:{" "}
              {latestRecord.recommendation.rationale}
            </div>
          </div>
          <div className="btn-group">
            <button className="btn btn-accent" disabled={loading} onClick={() => handleApproval(pendingId, true)}>
              <CheckCircle2 size={14} /> Approve & Execute
            </button>
            <button className="btn btn-danger" disabled={loading} onClick={() => handleApproval(pendingId, false)}>
              Reject
            </button>
          </div>
        </div>
      )}

      {/* 3D Architectural Factory View */}
      {data && (
        <section className="card" style={{ padding: 12 }}>
          <Factory3DScene
            factoryState={data.factory_state}
            activeAgentStep={
              latestRecord
                ? `${latestRecord.incident.incident_id}: ${latestRecord.recommendation.recommended_action}`
                : undefined
            }
          />
        </section>
      )}

      {/* 3 Assembly Lines Strip */}
      {data && (
        <section className="grid-3">
          {lineOrder.map((lid) => {
            const line = data.factory_state.lines[lid];
            const tel = line.telemetry;
            return (
              <div key={lid} className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>{line.name}</strong>
                  <span className={`badge ${badgeClass(line.status)}`}>{line.status}</span>
                </div>
                <div className="metric-row">
                  <span className="muted">Temp / Vibration</span>
                  <span className="mono">
                    {tel.temperature_c !== null ? `${tel.temperature_c.toFixed(1)}°C` : "MISSING"} ·{" "}
                    {tel.vibration_mms !== null ? `${tel.vibration_mms.toFixed(2)} mm/s` : "MISSING"}
                  </span>
                </div>
                <div className="metric-row">
                  <span className="muted">Speed / Load Share</span>
                  <span className="mono">{tel.speed_pct.toFixed(0)}% · {tel.load_share_pct.toFixed(1)}%</span>
                </div>
                <div className="metric-row">
                  <span className="muted">Throughput / Defect</span>
                  <span className="mono">{line.throughput_uph.toFixed(0)} UPH · {line.defect_rate_pct.toFixed(1)}%</span>
                </div>
                <div className="metric-row">
                  <span className="muted">Bearing Lot</span>
                  <span className="mono">{tel.active_component_lot} {tel.stale ? "⚠ STALE" : ""}</span>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Minimalist Tab Navigation */}
      <div className="tabs-bar">
        <button className={`tab-btn ${activeTab === "decision" ? "active" : ""}`} onClick={() => setActiveTab("decision")}>
          Decision & Learning
        </button>
        <button className={`tab-btn ${activeTab === "subsystems" ? "active" : ""}`} onClick={() => setActiveTab("subsystems")}>
          5 Subsystems ({latestRecord ? latestRecord.incident.incident_id : "Ready"})
        </button>
        <button className={`tab-btn ${activeTab === "memory" ? "active" : ""}`} onClick={() => setActiveTab("memory")}>
          Hindsight & Timeline ({data?.hindsight_activity.length ?? 0})
        </button>
      </div>

      {/* TAB 1: Executor + Reflector + Comparison */}
      {activeTab === "decision" && (
        <>
          {!latestRecord ? (
            <div className="card muted">
              Click <strong>1. Thermal Drift</strong> above to trigger Incident 1 and watch Executor, the 5 subsystems, Reflector, and Hindsight learn across the 3 assembly lines.
            </div>
          ) : (
            <div className="grid-2">
              <div className="card">
                <h2 className="section-title"><Cpu size={14} /> Executor Decision & Recall</h2>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <span className="badge badge-blue">{latestRecord.recommendation.recommended_action}</span>
                  <span className="badge badge-nominal">Safety Validated: {String(latestRecord.recommendation.safety_validation.approved)}</span>
                </div>
                <p style={{ fontSize: 13, lineHeight: 1.55, margin: "0 0 12px" }}>
                  {latestRecord.recommendation.rationale}
                </p>
                <div className="section-title" style={{ marginTop: 8 }}>
                  Recalled Memories ({latestRecord.recommendation.recalled_memories.length})
                </div>
                {latestRecord.recommendation.recalled_memories.length === 0 ? (
                  <p className="muted">No prior memories recalled yet.</p>
                ) : (
                  latestRecord.recommendation.recalled_memories.map((m) => (
                    <div key={m.memory_id} style={{ padding: "8px 10px", marginBottom: 6, background: "#f6f5f1", borderRadius: 8, border: "1px solid #e4e1d8", fontSize: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <strong>{m.incident_id || m.memory_id}</strong>
                        <span className="mono muted">score {m.relevance_score}</span>
                      </div>
                      <div className="muted">{m.summary}</div>
                      {m.lesson && <div style={{ color: "#0f766e", marginTop: 3, fontWeight: 600 }}>Lesson: {m.lesson}</div>}
                    </div>
                  ))
                )}
              </div>

              <div className="card">
                <h2 className="section-title"><Brain size={14} /> Reflector Outcome Evaluation</h2>
                {!latestRecord.reflection ? (
                  <p className="muted">Awaiting operator approval before Reflector evaluates post-action outcomes.</p>
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                      <span className={`badge ${badgeClass(latestRecord.reflection.outcome_classification)}`}>
                        {latestRecord.reflection.outcome_classification}
                      </span>
                      <span className="badge badge-blue">
                        Retained: {String(latestRecord.reflection.retained_in_hindsight)}
                      </span>
                    </div>
                    {Object.entries(latestRecord.reflection.expected_vs_actual).map(([k, v]) => (
                      <div key={k} className="metric-row">
                        <span className="muted">{k}</span>
                        <span className="mono" style={{ textAlign: "right" }}>{v}</span>
                      </div>
                    ))}
                    <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
                      <strong style={{ fontSize: 12, color: "#065f46" }}>Revised Conditional Lesson</strong>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{latestRecord.reflection.revised_lesson}</div>
                      <div className="muted" style={{ marginTop: 4 }}>
                        Applies when: {latestRecord.reflection.lesson_applicability_conditions}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {latestRecord?.stateless_comparison && (
            <div className="card">
              <h2 className="section-title">
                <GitCompare size={14} /> Stateless Baseline vs. Hindsight-Enabled FactorySight
              </h2>
              <div className="grid-2">
                <div style={{ padding: 14, borderRadius: 10, background: "#fff1f2", border: "1px solid #fecdd3" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>Stateless Baseline (0 Memories)</strong>
                    <span className="badge badge-crit">{latestRecord.stateless_comparison.recommended_action}</span>
                  </div>
                  <p className="muted" style={{ marginTop: 8, color: "#4c0519" }}>
                    {latestRecord.stateless_comparison.rationale}
                  </p>
                </div>
                <div style={{ padding: 14, borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>FactorySight ({latestRecord.recommendation.recalled_memories.length} Memories)</strong>
                    <span className="badge badge-nominal">{latestRecord.recommendation.recommended_action}</span>
                  </div>
                  <p className="muted" style={{ marginTop: 8, color: "#064e3b" }}>
                    {latestRecord.recommendation.rationale}
                  </p>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2: Five Mandatory Industrial Subsystems */}
      {activeTab === "subsystems" && latestRecord && (
        <section className="grid-5">
          <div className="card">
            <div className="section-title"><Activity size={13} /> 1. Monitoring</div>
            <span className={`badge ${badgeClass(latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity)}`}>
              {latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity}
            </span>
            <p className="muted">{latestRecord.recommendation.subsystem_bundle.machine_monitoring.trend_direction}</p>
            {latestRecord.recommendation.subsystem_bundle.machine_monitoring.data_quality_flags.map((f, i) => (
              <div key={i} style={{ color: "#e11d48", fontSize: 11 }}>⚠ {f}</div>
            ))}
          </div>

          <div className="card">
            <div className="section-title"><Wrench size={13} /> 2. Maintenance</div>
            <span className="badge badge-warn">
              {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.urgency}
            </span>
            <p className="muted">
              Confidence: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.confidence_status}
            </p>
            {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.suspected_faults.map((f, i) => (
              <div key={i} className="muted">• {f}</div>
            ))}
          </div>

          <div className="card">
            <div className="section-title"><ShieldCheck size={13} /> 3. Quality</div>
            <div className="metric-row">
              <span className="muted">Defect / Yield</span>
              <span className="mono">
                {latestRecord.recommendation.subsystem_bundle.quality_control.defect_rate_pct}% /{" "}
                {latestRecord.recommendation.subsystem_bundle.quality_control.yield_pct}%
              </span>
            </div>
            <p className="muted">{latestRecord.recommendation.subsystem_bundle.quality_control.before_after_delta}</p>
          </div>

          <div className="card">
            <div className="section-title"><Package size={13} /> 4. Inventory</div>
            <div className="metric-row">
              <span className="muted">Part</span>
              <span className="mono">{latestRecord.recommendation.subsystem_bundle.inventory_management.required_part_id}</span>
            </div>
            <div className="metric-row">
              <span className="muted">Qty / Lot</span>
              <span className="mono">
                {latestRecord.recommendation.subsystem_bundle.inventory_management.available_quantity} ·{" "}
                {latestRecord.recommendation.subsystem_bundle.inventory_management.batch_lot_id}
              </span>
            </div>
          </div>

          <div className="card">
            <div className="section-title"><Factory size={13} /> 5. Planning</div>
            <div className="metric-row">
              <span className="muted">Output</span>
              <span className="mono">
                {latestRecord.recommendation.subsystem_bundle.production_planning.current_total_throughput_uph} /{" "}
                {latestRecord.recommendation.subsystem_bundle.production_planning.target_total_throughput_uph} UPH
              </span>
            </div>
            <p className="muted">
              Spare: L2 +{latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_2 ?? 0}, L3 +
              {latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_3 ?? 0} UPH
            </p>
          </div>
        </section>
      )}

      {/* TAB 3: Hindsight Memory Stream & Timeline */}
      {activeTab === "memory" && data && (
        <section className="grid-2">
          <div className="card" style={{ maxHeight: 340, overflowY: "auto" }}>
            <h2 className="section-title"><Database size={14} /> Hindsight Operations</h2>
            {data.hindsight_activity.length === 0 ? (
              <p className="muted">No Hindsight operations logged yet.</p>
            ) : (
              [...data.hindsight_activity].reverse().map((entry, idx) => (
                <div key={idx} className="metric-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  <div style={{ display: "flex", width: "100%", justifyContent: "space-between" }}>
                    <span className={`badge ${entry.operation === "ERROR" ? "badge-crit" : "badge-blue"}`}>
                      {entry.operation} · {entry.mode}
                    </span>
                    <span className="mono muted">{entry.incident_id || "BANK"}</span>
                  </div>
                  <div className="muted">{entry.summary}</div>
                </div>
              ))
            )}
          </div>

          <div className="card" style={{ maxHeight: 340, overflowY: "auto" }}>
            <h2 className="section-title"><Layers size={14} /> Incident Timeline</h2>
            {data.incidents.length === 0 ? (
              <p className="muted">No incidents triggered yet.</p>
            ) : (
              [...data.incidents].reverse().map((rec) => (
                <div key={rec.incident.incident_id} className="metric-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  <div style={{ display: "flex", width: "100%", justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 12 }}>{rec.incident.incident_id} — {rec.incident.title}</strong>
                    <span className={`badge ${badgeClass(rec.reflection?.outcome_classification || "NOMINAL")}`}>
                      {rec.recommendation.recommended_action}
                    </span>
                  </div>
                  <div className="muted">{rec.outcome ? rec.outcome.delayed_summary : "Awaiting operator approval..."}</div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
