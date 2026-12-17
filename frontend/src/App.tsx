import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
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
  SlidersHorizontal,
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

function Sparkline({
  values,
  color,
}: {
  values: number[];
  color: string;
}) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values) - 1;
  const max = Math.max(...values) + 1;
  const w = 110;
  const h = 28;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / Math.max(0.01, max - min)) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block" }}>
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

const SCENARIO_STEPS = [
  { step: 1, label: "Thermal Drift" },
  { step: 2, label: "Recurring Surge" },
  { step: 3, label: "Bearing Fault" },
  { step: 4, label: "Memory vs. Stateless" },
];

export default function App() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [injectStale, setInjectStale] = useState(false);
  const [simOutage, setSimOutage] = useState(false);
  const [showFaultLab, setShowFaultLab] = useState(false);
  const [activeTab, setActiveTab] = useState<"subsystems" | "memory">("subsystems");

  const fetchState = useCallback(async (retries = 4) => {
    try {
      const res = await fetch("/api/state");
      if (!res.ok) throw new Error(`Backend HTTP ${res.status}`);
      const json: DashboardState = await res.json();
      setData(json);
      setError(null);
    } catch (err) {
      if (retries > 0) {
        setTimeout(() => {
          fetchState(retries - 1);
        }, 1200);
        return;
      }
      setError(
        err instanceof Error
          ? `${err.message} — ensure backend is running on port 8000`
          : "Failed to reach FactorySight API"
      );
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
      if (injectStale) setInjectStale(false);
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
      if (injectStale) setInjectStale(false);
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
  const latestHindsightError = data?.hindsight_activity
    ? [...data.hindsight_activity].reverse().find((e) => e.operation === "ERROR")
    : undefined;
  const pendingId = data?.factory_state.pending_approval_incident_id;
  const completedSteps = data?.incidents.filter((r) => !!r.outcome).length ?? 0;
  const currentStep = data?.factory_state.scenario_step ?? 0;
  const lineOrder: AssemblyLineId[] = ["LINE_1", "LINE_2", "LINE_3"];

  return (
    <div className="app-shell">
      {/* Unified Command Header + 4-Step Incident Pipeline */}
      <header className="card nav-shell">
        <div className="brand-wrap">
          <div className="brand-mark">FS</div>
          <div>
            <h1 className="brand-title">FactorySight</h1>
            <p className="brand-sub">Hack with Hyderabad 4.0 · Devnovate × Hindsight</p>
          </div>
        </div>

        <nav className="stepper" aria-label="Incident Learning Sequence">
          {SCENARIO_STEPS.map(({ step, label }) => {
            const isDone = completedSteps >= step;
            const isActive = currentStep === step && !isDone;
            const cls =
              step === 4 && !isDone
                ? "step-btn step-final"
                : isDone
                ? "step-btn step-done"
                : isActive
                ? "step-btn step-active"
                : "step-btn";
            return (
              <button
                key={step}
                className={cls}
                disabled={loading || !!pendingId}
                onClick={() => runStep(step)}
              >
                <span className="step-num">{isDone ? <Check size={11} /> : step}</span>
                {label}
              </button>
            );
          })}
        </nav>

        <div className="pill-row">
          <span className={`badge ${badgeClass(data?.hindsight_mode || "LOCAL_SANDBOX_FALLBACK")}`}>
            <Brain size={12} /> {data?.hindsight_mode === "HINDSIGHT_CLOUD" ? "Hindsight Cloud" : data?.hindsight_mode === "UNAVAILABLE" ? "Memory Offline" : "Memory Sandbox"}
          </span>
          <button className="btn" onClick={() => setShowFaultLab((v) => !v)}>
            <SlidersHorizontal size={12} /> Test Lab
          </button>
          <button className="btn" disabled={loading} onClick={handleReset}>
            <RefreshCw size={12} /> Reset
          </button>
        </div>
      </header>

      {/* Collapsible Reliability Test Controls */}
      {showFaultLab && (
        <div className="card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 16px", background: "#faf9f6" }}>
          <span className="muted">
            <strong>Reliability & Safety Probes:</strong> Test stale sensor interlocks, Hindsight outage non-fabrication, and LLM mode ({data?.groq_configured ? data.groq_model : "Deterministic Fallback"}).
          </span>
          <div className="pill-row">
            <button className={`btn ${injectStale ? "btn-danger" : ""}`} onClick={() => setInjectStale((v) => !v)}>
              <AlertTriangle size={12} /> Stale Sensor: {injectStale ? "ON" : "OFF"}
            </button>
            <button className={`btn ${simOutage ? "btn-danger" : ""}`} onClick={toggleOutage}>
              <Database size={12} /> Hindsight Outage: {simOutage ? "ON" : "OFF"}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="card" style={{ borderColor: "#fecdd3", background: "#fff1f2", color: "#9f1239" }}>
          <strong>API Error:</strong> {error}
        </div>
      )}

      {latestHindsightError && (
        <div className="card" style={{ borderColor: "#fecdd3", background: "#fff1f2", color: "#9f1239", fontSize: 12 }}>
          <strong>Hindsight Warning ({latestHindsightError.incident_id || "BANK"}):</strong>{" "}
          {latestHindsightError.summary.slice(0, 220)}
        </div>
      )}

      {/* Hero Split: 3D Factory Studio (Left) + Live AI Decision & Reflection Co-Pilot (Right) */}
      {data && (
        <section className="hero-split">
          <div className="card" style={{ padding: 12 }}>
            <Factory3DScene
              factoryState={data.factory_state}
              activeAgentStep={
                latestRecord
                  ? `${latestRecord.incident.incident_id}: ${latestRecord.recommendation.recommended_action}`
                  : undefined
              }
            />
          </div>

          <aside className="card copilot-panel">
            {pendingId && latestRecord && (
              <div className="approval-box">
                <div style={{ fontWeight: 700, fontSize: 13, color: "#92400e", display: "flex", alignItems: "center", gap: 6 }}>
                  <ShieldAlert size={16} /> Operator Approval Required ({pendingId})
                </div>
                <div className="muted">
                  Action Validator paused <strong>{latestRecord.recommendation.recommended_action}</strong> for human confirmation.
                </div>
                <div className="pill-row">
                  <button className="btn btn-accent" disabled={loading} onClick={() => handleApproval(pendingId, true)}>
                    <CheckCircle2 size={14} /> Approve & Execute
                  </button>
                  <button className="btn btn-danger" disabled={loading} onClick={() => handleApproval(pendingId, false)}>
                    Reject
                  </button>
                </div>
              </div>
            )}

            {!latestRecord ? (
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "100%", gap: 10 }}>
                <div className="section-title"><Brain size={14} /> AI Decision & Reflection Loop</div>
                <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>
                  Click Step 1 (Thermal Drift) above to begin.
                </p>
                <p className="muted" style={{ margin: 0 }}>
                  Watch Executor query all 5 industrial subsystems, recall prior Hindsight experiences, validate safety limits, and let Reflector store cross-functional lessons across the 3 assembly lines.
                </p>
              </div>
            ) : (
              <>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span className="section-title" style={{ margin: 0 }}><Cpu size={13} /> Executor · {latestRecord.incident.incident_id}</span>
                    <span className="badge badge-blue">{latestRecord.recommendation.recommended_action}</span>
                  </div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: "6px 0 8px" }}>
                    {latestRecord.recommendation.rationale}
                  </p>
                  <div className="pill-row">
                    <span className="badge badge-nominal">Safety Validated</span>
                    <span className="badge badge-neutral">
                      Recalled {latestRecord.recommendation.recalled_memories.length} memories
                    </span>
                  </div>
                </div>

                {latestRecord.recommendation.recalled_memories.length > 0 && (
                  <div className="subcard-soft">
                    <div className="section-title" style={{ marginBottom: 6 }}>Hindsight Precedents</div>
                    {latestRecord.recommendation.recalled_memories.slice(0, 3).map((m) => (
                      <div key={m.memory_id} style={{ fontSize: 11.5, marginBottom: 6, paddingBottom: 6, borderBottom: "1px solid #ece9e0" }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <strong>{m.incident_id || m.memory_id}</strong>
                          <span className="mono muted">score {m.relevance_score}</span>
                        </div>
                        <div className="muted">{m.lesson || m.summary}</div>
                      </div>
                    ))}
                  </div>
                )}

                {latestRecord.reflection && (
                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <strong style={{ fontSize: 12, color: "#065f46", display: "flex", alignItems: "center", gap: 5 }}>
                        <Brain size={13} /> Reflector Lesson
                      </strong>
                      <span className={`badge ${badgeClass(latestRecord.reflection.outcome_classification)}`}>
                        {latestRecord.reflection.outcome_classification}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: "#064e3b", lineHeight: 1.45 }}>
                      {latestRecord.reflection.revised_lesson}
                    </div>
                    <div className="muted" style={{ marginTop: 4, fontSize: 11 }}>
                      Expected vs Actual: {latestRecord.reflection.expected_vs_actual.throughput_uph} · {latestRecord.reflection.expected_vs_actual.scrap_rate_pct}
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </section>
      )}

      {/* Stateless vs FactorySight Spotlight (Step 4+) */}
      {latestRecord?.stateless_comparison && (
        <section className="card" style={{ borderColor: "#a7f3d0" }}>
          <h2 className="section-title">
            <GitCompare size={14} /> Proof of Learning: Stateless Baseline vs. Hindsight-Enabled FactorySight ({latestRecord.incident.incident_id})
          </h2>
          <div className="grid-2">
            <div style={{ padding: 12, borderRadius: 10, background: "#fff1f2", border: "1px solid #fecdd3" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: 13 }}>Stateless Baseline (0 Memories)</strong>
                <span className="badge badge-crit">{latestRecord.stateless_comparison.recommended_action}</span>
              </div>
              <p className="muted" style={{ margin: "6px 0 0", color: "#4c0519" }}>
                {latestRecord.stateless_comparison.rationale}
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: 13 }}>FactorySight ({latestRecord.recommendation.recalled_memories.length} Hindsight Memories)</strong>
                <span className="badge badge-nominal">{latestRecord.recommendation.recommended_action}</span>
              </div>
              <p className="muted" style={{ margin: "6px 0 0", color: "#064e3b" }}>
                {latestRecord.recommendation.rationale}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 3 Assembly Lines Telemetry Strip with Live Trend Sparklines */}
      {data && (
        <section className="grid-3">
          {lineOrder.map((lid) => {
            const line = data.factory_state.lines[lid];
            const tel = line.telemetry;
            const temp = tel.temperature_c ?? 0;
            const tempPct = Math.min(100, Math.max(0, ((temp - 35) / (95 - 35)) * 100));
            const strokeColor =
              line.status === "CRITICAL"
                ? "#be123c"
                : line.status === "WARNING" || line.status === "DERATED"
                ? "#b45309"
                : line.status === "LOAD_BOOSTED"
                ? "#2563eb"
                : "#0f766e";

            return (
              <div key={lid} className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>{line.name}</strong>
                  <span className={`badge ${badgeClass(line.status)}`}>{line.status}</span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div>
                    <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                      {tel.temperature_c !== null ? `${tel.temperature_c.toFixed(1)}°C` : "MISSING"}
                    </div>
                    <div className="muted">
                      Vib {tel.vibration_mms !== null ? `${tel.vibration_mms.toFixed(2)} mm/s` : "N/A"} · {line.throughput_uph.toFixed(0)} UPH
                    </div>
                  </div>
                  <Sparkline values={line.temperature_history} color={strokeColor} />
                </div>

                <div className="meter-track" title="Thermal envelope (35°C – 95°C safety ceiling)">
                  <div className="meter-fill" style={{ width: `${tempPct}%`, backgroundColor: strokeColor }} />
                </div>

                <div className="metric-row" style={{ marginTop: 8 }}>
                  <span className="muted">Speed / Load / Scrap</span>
                  <span className="mono">
                    {tel.speed_pct.toFixed(0)}% · {tel.load_share_pct.toFixed(1)}% · {line.defect_rate_pct.toFixed(1)}%
                  </span>
                </div>
                <div className="metric-row">
                  <span className="muted">Component Lot</span>
                  <span className="mono">{tel.active_component_lot} {tel.stale ? "⚠ STALE" : ""}</span>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Bottom Workspace Tabs */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div className="tabs-bar">
          <button className={`tab-btn ${activeTab === "subsystems" ? "active" : ""}`} onClick={() => setActiveTab("subsystems")}>
            5 Mandatory Subsystems {latestRecord ? `(${latestRecord.incident.incident_id})` : ""}
          </button>
          <button className={`tab-btn ${activeTab === "memory" ? "active" : ""}`} onClick={() => setActiveTab("memory")}>
            Hindsight Memory & Timeline ({data?.hindsight_activity.length ?? 0})
          </button>
        </div>
        <span className="muted">All telemetry & outcomes are controlled simulation data</span>
      </div>

      {activeTab === "subsystems" && (
        latestRecord ? (
          <section className="grid-5">
            <div className="card">
              <div className="section-title"><Activity size={13} /> 1. Monitoring</div>
              <span className={`badge ${badgeClass(latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity)}`}>
                {latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity}
              </span>
              <p className="muted">{latestRecord.recommendation.subsystem_bundle.machine_monitoring.trend_direction}</p>
              {latestRecord.recommendation.subsystem_bundle.machine_monitoring.data_quality_flags.map((f, i) => (
                <div key={i} style={{ color: "#be123c", fontSize: 11 }}>⚠ {f}</div>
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
                <span className="muted">Stock / Lot</span>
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
        ) : (
          <div className="card muted">
            Trigger Incident 1 to inspect timestamped findings from all five mandatory subsystems.
          </div>
        )
      )}

      {activeTab === "memory" && data && (
        <section className="grid-2">
          <div className="card" style={{ maxHeight: 320, overflowY: "auto" }}>
            <h2 className="section-title"><Database size={13} /> Hindsight Operations (RETAIN / RECALL / REFLECT)</h2>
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

          <div className="card" style={{ maxHeight: 320, overflowY: "auto" }}>
            <h2 className="section-title"><Layers size={13} /> Incident Learning Timeline</h2>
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
