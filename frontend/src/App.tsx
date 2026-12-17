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
  History,
  Layers,
  Package,
  RefreshCw,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Factory3DScene } from "./components/Factory3DScene";
import type { ActionType, AssemblyLineId, DashboardState, IncidentRunRecord } from "./types";

const ACTION_LABELS: Record<ActionType, string> = {
  MAINTAIN: "Keep Running (100%)",
  DERATE_70: "Slow Line 1 to 70%",
  DERATE_85: "Slow Line 1 to 85%",
  CONTROLLED_SHUTDOWN: "Stop Line 1 Safely",
  ISOLATE_AND_REDISTRIBUTE: "Stop Line 1 + Shift Work to Lines 2 & 3",
};

const STATUS_LABELS: Record<string, string> = {
  NOMINAL: "Running Smoothly",
  WARNING: "Overheating Warning",
  CRITICAL: "Critical Fault",
  DERATED: "Slowed Down",
  SHUTDOWN: "Stopped Safely",
  LOAD_BOOSTED: "Taking Extra Work",
  SUCCESS: "Worked Well",
  MIXED: "Mixed Result",
  FAILURE: "Failed",
};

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

function Sparkline({ values, color }: { values: number[]; color: string }) {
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

function formatIncidentName(incidentId?: string | null): string {
  if (!incidentId) return "Incident";
  const match = incidentId.match(/INC-0*(\d+)/i);
  return match ? `Incident #${match[1]}` : incidentId;
}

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

  const runSeedPast = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/scenario/seed", { method: "POST" });
      if (!res.ok) throw new Error(`Seed failed (HTTP ${res.status})`);
      const json: DashboardState = await res.json();
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Seed error");
    } finally {
      setLoading(false);
    }
  };

  const runRepeatFault = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/scenario/repeat", { method: "POST" });
      if (!res.ok) throw new Error(`Repeat fault failed (HTTP ${res.status})`);
      const json = await res.json();
      if (json.state) setData(json.state);
      else await fetchState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Repeat fault error");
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
  const latestHindsightError = data?.hindsight_activity
    ? [...data.hindsight_activity].reverse().find((e) => e.operation === "ERROR")
    : undefined;
  const pendingId = data?.factory_state.pending_approval_incident_id;
  const completedSteps = data?.incidents.filter((r) => !!r.outcome).length ?? 0;
  const currentStep = data?.factory_state.scenario_step ?? 0;
  const lineOrder: AssemblyLineId[] = ["LINE_1", "LINE_2", "LINE_3"];

  const retainedMemories = (data?.incidents ?? []).filter((r) => !!r.reflection);
  const recalledIds = new Set(
    (latestRecord?.recommendation.recalled_memories ?? [])
      .map((m) => m.incident_id)
      .filter(Boolean)
  );
  const recalledCount = latestRecord?.recommendation.recalled_memories.length ?? 0;

  return (
    <div className="app-shell">
      {/* Unified Header + Simple 4-Step Pipeline */}
      <header className="card nav-shell">
        <div className="brand-wrap">
          <div className="brand-mark">FS</div>
          <div>
            <h1 className="brand-title">FactorySight</h1>
            <p className="brand-sub">Hack with Hyderabad 4.0 · Devnovate × Hindsight</p>
          </div>
        </div>

        <nav className="stepper" aria-label="Learning Progression">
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
            <Brain size={12} />{" "}
            {data?.hindsight_mode === "HINDSIGHT_CLOUD"
              ? "Hindsight Cloud Live"
              : data?.hindsight_mode === "UNAVAILABLE"
              ? "Hindsight Offline"
              : "Memory Sandbox"}
          </span>
          <button
            className="btn btn-accent"
            disabled={loading || !!pendingId}
            onClick={runRepeatFault}
            title="Trigger the next fault on Line 1 and watch Hindsight recall past lessons"
          >
            <Repeat size={12} /> Repeat Fault
          </button>
          <button className="btn" onClick={() => setShowFaultLab((v) => !v)}>
            <SlidersHorizontal size={12} /> Tools
          </button>
          <button className="btn" disabled={loading} onClick={handleReset}>
            <RefreshCw size={12} /> Reset
          </button>
        </div>
      </header>

      {/* Optional Demo Tools Bar */}
      {showFaultLab && (
        <div
          className="card"
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            padding: "10px 16px",
            background: "#faf9f6",
          }}
        >
          <span className="muted">
            <strong>Demo Shortcuts & Safety Checks:</strong> Pre-load 3 past incidents to test immediate recall, or simulate sensor/memory failures.
          </span>
          <div className="pill-row">
            <button className="btn" disabled={loading || !!pendingId} onClick={runSeedPast}>
              <History size={12} /> Load 3 Past Incidents
            </button>
            <button className={`btn ${injectStale ? "btn-danger" : ""}`} onClick={() => setInjectStale((v) => !v)}>
              <AlertTriangle size={12} /> Broken Sensor: {injectStale ? "ON" : "OFF"}
            </button>
            <button className={`btn ${simOutage ? "btn-danger" : ""}`} onClick={toggleOutage}>
              <Database size={12} /> Memory Outage: {simOutage ? "ON" : "OFF"}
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

      {/* Hero Split: 3D Factory Studio (Left) + Live AI Decision & Learning (Right) */}
      {data && (
        <section className="hero-split">
          <div className="card" style={{ padding: 12 }}>
            <Factory3DScene
              factoryState={data.factory_state}
              activeAgentStep={
                latestRecord
                  ? `${formatIncidentName(latestRecord.incident.incident_id)}: ${
                      ACTION_LABELS[latestRecord.recommendation.recommended_action]
                    }`
                  : undefined
              }
            />
          </div>

          <aside className="card copilot-panel">
            {pendingId && latestRecord && (
              <div className="approval-box">
                <div style={{ fontWeight: 700, fontSize: 13, color: "#92400e", display: "flex", alignItems: "center", gap: 6 }}>
                  <ShieldAlert size={16} /> Human Approval Needed
                </div>
                <div className="muted">
                  The AI wants to{" "}
                  <strong>{ACTION_LABELS[latestRecord.recommendation.recommended_action]}</strong>. Approve to run?
                </div>
                <div className="pill-row">
                  <button className="btn btn-accent" disabled={loading} onClick={() => handleApproval(pendingId, true)}>
                    <CheckCircle2 size={14} /> Approve & Run
                  </button>
                  <button className="btn btn-danger" disabled={loading} onClick={() => handleApproval(pendingId, false)}>
                    Reject
                  </button>
                </div>
              </div>
            )}

            {!latestRecord ? (
              <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "100%", gap: 12 }}>
                <div className="section-title"><Brain size={14} /> How FactorySight Learns</div>
                <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>
                  Start from scratch or load past shift memories.
                </p>
                <p className="muted" style={{ margin: 0 }}>
                  Click <strong>1. Thermal Drift</strong> to see how the AI handles a new problem, then click{" "}
                  <strong>Repeat Fault</strong> (or Steps 2–4) to watch Hindsight recall past consequences and pick a smarter path.
                </p>
                <div className="pill-row">
                  <button className="btn btn-accent" disabled={loading} onClick={() => runStep(1)}>
                    1. Start Thermal Drift
                  </button>
                  <button className="btn" disabled={loading} onClick={runSeedPast}>
                    <History size={13} /> Load 3 Past Incidents
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span className="section-title" style={{ margin: 0 }}>
                      <Cpu size={13} /> AI Decision ({formatIncidentName(latestRecord.incident.incident_id)})
                    </span>
                    <span className="badge badge-blue">
                      {ACTION_LABELS[latestRecord.recommendation.recommended_action]}
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: "6px 0 8px" }}>
                    {latestRecord.recommendation.rationale}
                  </p>
                  <div className="pill-row">
                    <span className="badge badge-nominal">Safety Checked</span>
                    <span className={`badge ${recalledCount > 0 ? "badge-blue" : "badge-neutral"}`}>
                      <Sparkles size={11} />{" "}
                      {recalledCount > 0
                        ? `Recalled ${recalledCount} Past ${recalledCount === 1 ? "Memory" : "Memories"}`
                        : "New Fault (0 Past Memories)"}
                    </span>
                  </div>
                </div>

                {/* Digital Twin 3-Path Comparison + Hindsight Check */}
                <div className="subcard-soft">
                  <div className="section-title" style={{ marginBottom: 6 }}>
                    Digital Twin: 3 Simulated Paths vs. Hindsight
                  </div>
                  <div className="metric-row">
                    <span className="muted">Path A · Slow Line 1 (70–85%)</span>
                    <span className="mono" style={{ fontSize: 11 }}>
                      324–342 units/hr {recalledCount > 0 ? "⚠ Past scrap/reheat" : "· Looks OK virtually"}
                    </span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Path B · Stop Line 1 Cold</span>
                    <span className="mono" style={{ fontSize: 11 }}>
                      240 units/hr {recalledCount >= 2 ? "⚠ Past 120/hr loss" : "· Safe fallback"}
                    </span>
                  </div>
                  <div className="metric-row">
                    <span className="muted">Path C · Stop + Shift to Lines 2 & 3</span>
                    <span className="mono" style={{ fontSize: 11, color: "#0f766e", fontWeight: 700 }}>
                      330 units/hr · 0.4% scrap
                    </span>
                  </div>
                </div>

                {latestRecord.reflection && (
                  <div style={{ padding: "10px 12px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                      <strong style={{ fontSize: 12, color: "#065f46", display: "flex", alignItems: "center", gap: 5 }}>
                        <Brain size={13} /> Saved Lesson to Hindsight
                      </strong>
                      <span className={`badge ${badgeClass(latestRecord.reflection.outcome_classification)}`}>
                        {STATUS_LABELS[latestRecord.reflection.outcome_classification] ||
                          latestRecord.reflection.outcome_classification}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: "#064e3b", lineHeight: 1.45 }}>
                      {latestRecord.reflection.revised_lesson}
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </section>
      )}

      {/* ALWAYS-VISIBLE Hindsight Memory Bank Strip */}
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            <Brain size={14} /> Hindsight Shared Memory Bank ({retainedMemories.length} Saved{" "}
            {retainedMemories.length === 1 ? "Memory" : "Memories"})
          </h2>
          <div className="pill-row">
            {recalledCount > 0 ? (
              <span className="badge badge-blue">
                <Sparkles size={11} /> Active Recall: Used {recalledCount} saved memories for{" "}
                {formatIncidentName(latestRecord?.incident.incident_id)}
              </span>
            ) : (
              <span className="badge badge-neutral">
                {retainedMemories.length === 0
                  ? "Empty bank — run 1st Fault to save Memory #1"
                  : "Memories ready for next repeat fault"}
              </span>
            )}
          </div>
        </div>

        {retainedMemories.length === 0 ? (
          <div className="muted">
            No lessons saved yet. Run <strong>1st Fault</strong> (or click <strong>Load 3 Past Incidents</strong> in Tools) to populate Hindsight, then trigger a repeat fault to watch Hindsight recall it live.
          </div>
        ) : (
          <div className="grid-3">
            {retainedMemories.map((rec, idx) => {
              const wasRecalled =
                recalledIds.has(rec.incident.incident_id) ||
                (recalledCount > 0 && rec.incident.incident_id !== latestRecord?.incident.incident_id);
              return (
                <div
                  key={rec.incident.incident_id}
                  className="subcard-soft"
                  style={{
                    borderColor: wasRecalled ? "#2563eb" : undefined,
                    background: wasRecalled ? "#eff6ff" : undefined,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <strong style={{ fontSize: 12 }}>
                      Memory #{idx + 1} · {formatIncidentName(rec.incident.incident_id)}
                    </strong>
                    <span className={`badge ${wasRecalled ? "badge-blue" : "badge-nominal"}`}>
                      {wasRecalled ? "RECALLED NOW" : "RETAINED"}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 3 }}>
                    Tried: {ACTION_LABELS[rec.recommendation.recommended_action]}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    {rec.reflection?.revised_lesson}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Stateless vs FactorySight Comparison (Step 4) */}
      {latestRecord?.stateless_comparison && (
        <section className="card" style={{ borderColor: "#a7f3d0" }}>
          <h2 className="section-title">
            <GitCompare size={14} /> Proof of Learning: Without Memory vs. With Hindsight ({formatIncidentName(latestRecord.incident.incident_id)})
          </h2>
          <div className="grid-2">
            <div style={{ padding: 12, borderRadius: 10, background: "#fff1f2", border: "1px solid #fecdd3" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Without Memory (Stateless AI)</strong>
                <span className="badge badge-crit">
                  {ACTION_LABELS[latestRecord.stateless_comparison.recommended_action]}
                </span>
              </div>
              <p className="muted" style={{ margin: "6px 0 0", color: "#4c0519" }}>
                {latestRecord.stateless_comparison.rationale}
              </p>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>
                  With Hindsight ({recalledCount} Memories Used)
                </strong>
                <span className="badge badge-nominal">
                  {ACTION_LABELS[latestRecord.recommendation.recommended_action]}
                </span>
              </div>
              <p className="muted" style={{ margin: "6px 0 0", color: "#064e3b" }}>
                {latestRecord.recommendation.rationale}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 3 Assembly Lines Live Strip */}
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
                  <span className={`badge ${badgeClass(line.status)}`}>
                    {STATUS_LABELS[line.status] || line.status}
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <div>
                    <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                      {tel.temperature_c !== null ? `${tel.temperature_c.toFixed(1)}°C` : "MISSING"}
                    </div>
                    <div className="muted">
                      Vibration {tel.vibration_mms !== null ? `${tel.vibration_mms.toFixed(2)} mm/s` : "N/A"} ·{" "}
                      {line.throughput_uph.toFixed(0)} units/hr
                    </div>
                  </div>
                  <Sparkline values={line.temperature_history} color={strokeColor} />
                </div>

                <div className="meter-track" title="Machine heat meter (safe limit 92°C)">
                  <div className="meter-fill" style={{ width: `${tempPct}%`, backgroundColor: strokeColor }} />
                </div>

                <div className="metric-row" style={{ marginTop: 8 }}>
                  <span className="muted">Speed · Work Share · Defects</span>
                  <span className="mono">
                    {tel.speed_pct.toFixed(0)}% · {tel.load_share_pct.toFixed(0)}% · {line.defect_rate_pct.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Bottom Tabs: 5 Factory Departments & Live Hindsight Logs */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div className="tabs-bar">
          <button className={`tab-btn ${activeTab === "subsystems" ? "active" : ""}`} onClick={() => setActiveTab("subsystems")}>
            5 Factory Departments {latestRecord ? `(${formatIncidentName(latestRecord.incident.incident_id)})` : ""}
          </button>
          <button className={`tab-btn ${activeTab === "memory" ? "active" : ""}`} onClick={() => setActiveTab("memory")}>
            Hindsight Raw Log & Timeline ({data?.hindsight_activity.length ?? 0})
          </button>
        </div>
        <span className="muted">Simulated factory readings for demonstration</span>
      </div>

      {activeTab === "subsystems" && (
        latestRecord ? (
          <section className="grid-5">
            <div className="card">
              <div className="section-title"><Activity size={13} /> 1. Machine Sensors</div>
              <span className={`badge ${badgeClass(latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity)}`}>
                {latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity}
              </span>
              <p className="muted">{latestRecord.recommendation.subsystem_bundle.machine_monitoring.trend_direction}</p>
            </div>

            <div className="card">
              <div className="section-title"><Wrench size={13} /> 2. Maintenance</div>
              <span className="badge badge-warn">
                Urgency: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.urgency}
              </span>
              <p className="muted">
                {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.suspected_faults[0] ||
                  "Bearing wear check"}
              </p>
            </div>

            <div className="card">
              <div className="section-title"><ShieldCheck size={13} /> 3. Product Quality</div>
              <div className="metric-row">
                <span className="muted">Defects / Good Yield</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.quality_control.defect_rate_pct}% /{" "}
                  {latestRecord.recommendation.subsystem_bundle.quality_control.yield_pct}%
                </span>
              </div>
              <p className="muted">{latestRecord.recommendation.subsystem_bundle.quality_control.before_after_delta}</p>
            </div>

            <div className="card">
              <div className="section-title"><Package size={13} /> 4. Spare Parts</div>
              <div className="metric-row">
                <span className="muted">Bearing Stock</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.inventory_management.available_quantity} in stock
                </span>
              </div>
              <p className="muted">
                Supplier: {latestRecord.recommendation.subsystem_bundle.inventory_management.supplier_name}
              </p>
            </div>

            <div className="card">
              <div className="section-title"><Factory size={13} /> 5. Production Plan</div>
              <div className="metric-row">
                <span className="muted">Factory Output</span>
                <span className="mono">
                  {latestRecord.recommendation.subsystem_bundle.production_planning.current_total_throughput_uph} /{" "}
                  {latestRecord.recommendation.subsystem_bundle.production_planning.target_total_throughput_uph} units/hr
                </span>
              </div>
              <p className="muted">
                Backup space: Line 2 (+{latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_2 ?? 0}), Line 3 (+
                {latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_3 ?? 0})
              </p>
            </div>
          </section>
        ) : (
          <div className="card muted">
            Trigger <strong>1st Fault</strong> above to see live checks from all 5 factory departments.
          </div>
        )
      )}

      {activeTab === "memory" && data && (
        <section className="grid-2">
          <div className="card" style={{ maxHeight: 320, overflowY: "auto" }}>
            <h2 className="section-title"><Database size={13} /> Hindsight API Calls (RETAIN / RECALL / REFLECT)</h2>
            {data.hindsight_activity.length === 0 ? (
              <p className="muted">No Hindsight calls logged yet.</p>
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
            <h2 className="section-title"><Layers size={13} /> Incident History</h2>
            {data.incidents.length === 0 ? (
              <p className="muted">No incidents triggered yet.</p>
            ) : (
              [...data.incidents].reverse().map((rec) => (
                <div key={rec.incident.incident_id} className="metric-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  <div style={{ display: "flex", width: "100%", justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 12 }}>
                      {formatIncidentName(rec.incident.incident_id)} — {rec.incident.title}
                    </strong>
                    <span className={`badge ${badgeClass(rec.reflection?.outcome_classification || "NOMINAL")}`}>
                      {ACTION_LABELS[rec.recommendation.recommended_action]}
                    </span>
                  </div>
                  <div className="muted">{rec.outcome ? rec.outcome.delayed_summary : "Waiting for approval..."}</div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
