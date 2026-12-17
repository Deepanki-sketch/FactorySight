import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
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
import { Factory3DScene, type CameraPreset } from "./components/Factory3DScene";
import type { ActionType, AssemblyLineId, DashboardState, IncidentRunRecord } from "./types";

const ACTION_LABELS: Record<ActionType, string> = {
  MAINTAIN: "Keep Running (100%)",
  DERATE_70: "Slow Line 1 to 70%",
  DERATE_85: "Slow Line 1 to 85%",
  CONTROLLED_SHUTDOWN: "Stop Line 1 Safely",
  ISOLATE_AND_REDISTRIBUTE: "Stop Line 1 + Shift Work to Lines 2 & 3",
  SAFE_HOLD: "Safety Hold (0% Speed)",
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

function formatIncidentId(id?: string | null): string {
  if (!id) return "Incident";
  return id.replace(/^INC-0*/i, "Incident ").replace(/-/g, " ");
}

function formatProviderInfo(
  provider?: string | null,
  groqConfigured?: boolean
): { text: string; badgeCls: string } {
  if (provider && provider.startsWith("groq/")) {
    return { text: `LLM: ${provider.slice(5)}`, badgeCls: "badge-nominal" };
  }
  if (provider === "deterministic-evaluator") {
    return {
      text: groqConfigured ? "Fallback: Deterministic Evaluator" : "Deterministic Evaluator",
      badgeCls: groqConfigured ? "badge-warn" : "badge-neutral",
    };
  }
  return {
    text: groqConfigured ? "Fallback: Deterministic Engine" : "Deterministic Engine",
    badgeCls: groqConfigured ? "badge-warn" : "badge-neutral",
  };
}

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string" && body.detail.trim()) {
      return `${fallback} (HTTP ${res.status}): ${body.detail}`;
    }
  } catch {
    // Non-JSON response body
  }
  return `${fallback} (HTTP ${res.status})`;
}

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
      return "badge-orange";
    default:
      return "badge-neutral";
  }
}

function lineStatusClass(status: string, stale: boolean): string {
  if (stale || status === "WARNING" || status === "DERATED") return "line-row-warning";
  if (status === "CRITICAL" || status === "SHUTDOWN") return "line-row-critical";
  return "line-row-nominal";
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values) - 1;
  const max = Math.max(...values) + 1;
  const w = 96;
  const h = 26;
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
  { step: 1, label: "1st Fault (New)" },
  { step: 2, label: "2nd Fault (Recall)" },
  { step: 3, label: "Severe Fault" },
  { step: 4, label: "Smart Shift + Compare" },
];

const TOUR_STOPS: {
  preset: CameraPreset;
  code: string;
  title: string;
  detail: string;
}[] = [
  {
    preset: "overview",
    code: "00",
    title: "Plant Floor",
    detail: "Three coupled assembly lines linked by an overhead Hindsight Relay Cabinet.",
  },
  {
    preset: "line1",
    code: "L1",
    title: "Line 1 — Main Assembly (Spindle)",
    detail: "Primary assembly line monitored for overheating and mechanical vibration.",
  },
  {
    preset: "line2",
    code: "L2",
    title: "Line 2 — Backup Line A (Drive)",
    detail: "Parallel drive line ready to absorb extra work safely when Line 1 stops.",
  },
  {
    preset: "line3",
    code: "L3",
    title: "Line 3 — Backup Line B (Packaging)",
    detail: "Packaging & quality inspection line checking delayed defect effects.",
  },
];

const LEARNING_STAGES = [
  {
    id: "01",
    name: "Experience",
    desc: "Three production lines stream telemetry across thermal, vibration, yield, and stock conditions.",
    accent: "#64866A",
  },
  {
    id: "02",
    name: "Retain",
    desc: "Actions, context conditions, and delayed 2-hour consequences commit to the shared Hindsight bank.",
    accent: "#E66A38",
  },
  {
    id: "03",
    name: "Recall",
    desc: "Executor pulls verified cross-functional precedents before proposing line changes.",
    accent: "#EAE6DC",
  },
  {
    id: "04",
    name: "Reflect",
    desc: "Reflector compares expected vs. actual outcomes and revises beliefs under hard safety caps.",
    accent: "#D9A441",
  },
];

const CINEMATIC_BEATS: {
  stage: number;
  preset: CameraPreset;
  durationMs: number;
  kicker: string;
  title: string;
  subtitle: string;
}[] = [
  {
    stage: 0,
    preset: "overview",
    durationMs: 1000,
    kicker: "01 / 06 · Standby Plant Floor",
    title: "FactorySight Manufacturing Cell",
    subtitle: "Dark operational standby across three coupled assembly lines.",
  },
  {
    stage: 1,
    preset: "line1",
    durationMs: 1200,
    kicker: "02 / 06 · Line 1 — Spindle",
    title: "Line 1 — Main Assembly (Spindle)",
    subtitle: "Primary production line under live thermal & vibration monitoring.",
  },
  {
    stage: 2,
    preset: "line2",
    durationMs: 1200,
    kicker: "03 / 06 · Line 2 — Drive",
    title: "Line 2 — Backup Line A (Drive)",
    subtitle: "Parallel line ready to absorb shifted workload safely.",
  },
  {
    stage: 3,
    preset: "line3",
    durationMs: 1200,
    kicker: "04 / 06 · Line 3 — Packaging",
    title: "Line 3 — Backup Line B (Packaging)",
    subtitle: "Inspection station tracking delayed product defect effects.",
  },
  {
    stage: 4,
    preset: "agents",
    durationMs: 1300,
    kicker: "05 / 06 · Connected Reasoning",
    title: "Executor · Reflector · Shared Hindsight Memory",
    subtitle: "Five factory departments report into one persistent memory bank with hard safety limits.",
  },
  {
    stage: 5,
    preset: "overview",
    durationMs: 1300,
    kicker: "06 / 06 · FactorySight",
    title: "Industrial Intelligence That Learns From Consequences.",
    subtitle: "Opening Plant Overview...",
  },
];

const INTRO_SEEN_KEY = "factorymind_intro_seen";

function shouldSkipCinematicOnBoot(): boolean {
  if (typeof window === "undefined") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return true;
  try {
    return window.sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export default function App() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [view, setView] = useState<"intro" | "console">("intro");
  const [introCompleted, setIntroCompleted] = useState<boolean>(shouldSkipCinematicOnBoot);
  const [cinematicIdx, setCinematicIdx] = useState<number>(0);
  const [tourIdx, setTourIdx] = useState(0);
  const [tourAuto, setTourAuto] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [injectStale, setInjectStale] = useState(false);
  const [simOutage, setSimOutage] = useState(false);
  const [showFaultLab, setShowFaultLab] = useState(false);
  const [activeTab, setActiveTab] = useState<"subsystems" | "memory">("subsystems");
  const [compareFocus, setCompareFocus] = useState<"split" | "stateless" | "hindsight">("split");

  const applyDashboardState = useCallback((json: DashboardState) => {
    setData(json);
    if (typeof json.simulate_outage === "boolean") {
      setSimOutage(json.simulate_outage);
    } else {
      setSimOutage(json.hindsight_mode === "UNAVAILABLE");
    }
  }, []);

  const fetchState = useCallback(
    async (retries = 4) => {
      try {
        const res = await fetch("/api/state");
        if (!res.ok) throw new Error(await readApiError(res, "State sync failed"));
        const json: DashboardState = await res.json();
        applyDashboardState(json);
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
            : "Failed to reach FactoryMind API"
        );
      }
    },
    [applyDashboardState]
  );

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  const finishIntro = useCallback(() => {
    setIntroCompleted(true);
    try {
      window.sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, []);

  const replayIntro = () => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    setCinematicIdx(0);
    setIntroCompleted(false);
    setView("intro");
  };

  // Timed ~7.2s cinematic sequence before the existing Overview (runs once, never blocks Console)
  useEffect(() => {
    if (view !== "intro" || introCompleted || !data) return;
    const beat = CINEMATIC_BEATS[cinematicIdx];
    const timer = window.setTimeout(() => {
      if (cinematicIdx + 1 < CINEMATIC_BEATS.length) {
        setCinematicIdx((i) => i + 1);
      } else {
        finishIntro();
      }
    }, beat.durationMs);
    return () => window.clearTimeout(timer);
  }, [view, introCompleted, data, cinematicIdx, finishIntro]);

  // Sequential camera reveal on the Overview after cinematic intro finishes
  useEffect(() => {
    if (view !== "intro" || !introCompleted || !tourAuto) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const timer = window.setInterval(() => {
      setTourIdx((prev) => (prev + 1) % TOUR_STOPS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [view, introCompleted, tourAuto]);

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = (((e.clientX - rect.left) / rect.width) * 100).toFixed(1);
    const yPct = (((e.clientY - rect.top) / rect.height) * 100).toFixed(1);
    e.currentTarget.style.setProperty("--mx", `${xPct}%`);
    e.currentTarget.style.setProperty("--my", `${yPct}%`);
  };

  const runStep = async (step: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/scenario/step/${step}?inject_stale=${injectStale}`, {
        method: "POST",
      });
      if (!res.ok) throw new Error(await readApiError(res, `Step ${step} failed`));
      const json = await res.json();
      if (json.state) applyDashboardState(json.state);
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
      if (!res.ok) throw new Error(await readApiError(res, "Seed failed"));
      const json: DashboardState = await res.json();
      applyDashboardState(json);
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
      if (!res.ok) throw new Error(await readApiError(res, "Repeat fault failed"));
      const json = await res.json();
      if (json.state) applyDashboardState(json.state);
      else await fetchState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Repeat fault error");
    } finally {
      setLoading(false);
    }
  };

  const handleApproval = async (incidentId: string, approved: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/incidents/${incidentId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved }),
      });
      if (!res.ok) throw new Error(await readApiError(res, "Approval request failed"));
      const json = await res.json();
      if (json.state) applyDashboardState(json.state);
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
    setError(null);
    try {
      const res = await fetch("/api/reset", { method: "POST" });
      if (!res.ok) throw new Error(await readApiError(res, "Shift reset failed"));
      const json: DashboardState = await res.json();
      applyDashboardState(json);
      setInjectStale(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Shift reset failed");
    } finally {
      setLoading(false);
    }
  };

  const handleMemoryReset = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/memory/reset", { method: "POST" });
      if (!res.ok) throw new Error(await readApiError(res, "Memory bank reset failed"));
      const json: DashboardState = await res.json();
      applyDashboardState(json);
      setInjectStale(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Memory bank reset failed");
    } finally {
      setLoading(false);
    }
  };

  const toggleOutage = async () => {
    const prev = simOutage;
    const next = !prev;
    setSimOutage(next);
    setError(null);
    try {
      const res = await fetch("/api/hindsight/outage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (!res.ok) throw new Error(await readApiError(res, "Outage toggle failed"));
      await fetchState(0);
    } catch (err) {
      setSimOutage(prev);
      setError(err instanceof Error ? err.message : "Failed to toggle Hindsight outage mode");
    }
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

  const hindsightBadgeText =
    data?.hindsight_mode === "HINDSIGHT_CLOUD"
      ? "Hindsight Cloud Live"
      : data?.hindsight_mode === "UNAVAILABLE"
      ? "Memory Offline"
      : "Memory Sandbox";

  const retainedMemories = (data?.incidents ?? []).filter((r) => !!r.reflection);
  const recalledCount = latestRecord?.recommendation.recalled_memories.length ?? 0;
  const recalledIds = new Set(
    (latestRecord?.recommendation.recalled_memories ?? [])
      .map((m) => m.incident_id)
      .filter(Boolean)
  );

  const activeTour = TOUR_STOPS[tourIdx];

  return (
    <div className="app-shell" onMouseMove={handleCanvasMouseMove}>
      {/* Frosted-Glass Sticky Navigation */}
      <header className="glass-nav">
        <div className="nav-inner">
          <div className="brand-group">
            <div className="brand-mark">FS</div>
            <div>
              <div className="brand-title">FactorySight</div>
              <div className="brand-sub">FactoryMind Architecture · Hack with Hyderabad 4.0 · Devnovate × Hindsight</div>
            </div>
          </div>

          <div className="nav-actions">
            <nav className="nav-tabs" role="tablist" aria-label="Workspace View">
              <button
                type="button"
                role="tab"
                aria-selected={view === "intro"}
                className={`nav-tab ${view === "intro" ? "nav-tab-active" : ""}`}
                onClick={() => setView("intro")}
              >
                Overview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "console"}
                className={`nav-tab ${view === "console" ? "nav-tab-active" : ""}`}
                onClick={() => {
                  finishIntro();
                  setView("console");
                }}
              >
                Operations Console
              </button>
            </nav>

            <div className="pill-row">
              <span className={`badge ${badgeClass(data?.hindsight_mode || "LOCAL_SANDBOX_FALLBACK")}`}>
                <Brain size={12} /> {hindsightBadgeText}
              </span>
              <span className="badge badge-neutral">
                <Cpu size={12} /> {data?.groq_configured ? data.groq_model : "Deterministic Fallback"}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="main-container">
        {error && (
          <div
            className="panel"
            style={{
              marginBottom: 16,
              borderColor: "var(--status-red)",
              borderLeftWidth: 4,
              color: "#f4b6b0",
            }}
          >
            <strong>API Error:</strong> {error}
          </div>
        )}

        {latestHindsightError && (
          <div
            className="panel"
            style={{
              marginBottom: 16,
              borderColor: "var(--status-amber)",
              borderLeftWidth: 4,
              color: "#f0ca7d",
              fontSize: 12.5,
            }}
          >
            <strong>Hindsight Warning ({latestHindsightError.incident_id ? formatIncidentId(latestHindsightError.incident_id) : "BANK"}):</strong>{" "}
            {latestHindsightError.summary.slice(0, 220)}
          </div>
        )}

        {/* ==================== VIEW 0: TIMED CINEMATIC INTRO BEFORE OVERVIEW ==================== */}
        {view === "intro" && !introCompleted && (
          <section className="cinematic-stage dither-reveal" aria-label="FactoryMind Cinematic Introduction">
            <div className="dither-overlay" aria-hidden="true" />

            {data ? (
              <Factory3DScene
                factoryState={data.factory_state}
                height={540}
                initialPreset="overview"
                externalPreset={CINEMATIC_BEATS[cinematicIdx].preset}
                cinematicStage={CINEMATIC_BEATS[cinematicIdx].stage}
                interactiveControls={false}
              />
            ) : (
              <div style={{ height: 540, display: "grid", placeItems: "center", background: "var(--bg-dark-navy)" }}>
                <span className="text-muted mono">Initializing manufacturing floor...</span>
              </div>
            )}

            <div className="cinematic-scrim" aria-hidden="true" />

            <div className="cinematic-top-bar">
              <span className="badge badge-orange mono">
                {CINEMATIC_BEATS[cinematicIdx].kicker}
              </span>
              <div className="pill-row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    finishIntro();
                    setView("console");
                  }}
                >
                  Operations Console <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-cream"
                  onClick={finishIntro}
                >
                  Skip Intro
                </button>
              </div>
            </div>

            {CINEMATIC_BEATS[cinematicIdx].stage === 5 ? (
              <div className="cinematic-headline-overlay">
                <div className="dither-overlay" aria-hidden="true" />
                <span className="section-kicker" style={{ marginBottom: 10 }}>
                  FactorySight · Hindsight Memory Engine
                </span>
                <h1
                  className="intro-headline"
                  style={{ maxWidth: "24ch", textAlign: "center", marginBottom: 12 }}
                >
                  Industrial Intelligence That Learns From Consequences.
                </h1>
                <p className="text-muted" style={{ fontSize: 13.5 }}>
                  {CINEMATIC_BEATS[cinematicIdx].subtitle}
                </p>
              </div>
            ) : (
              <div className="cinematic-caption-dock">
                <div key={cinematicIdx} className="cinematic-caption-card">
                  <div className="section-kicker" style={{ marginBottom: 4 }}>
                    {CINEMATIC_BEATS[cinematicIdx].kicker}
                  </div>
                  <h2 style={{ fontSize: 22, color: "var(--text-cream-bright)" }}>
                    {CINEMATIC_BEATS[cinematicIdx].title}
                  </h2>
                  <p style={{ fontSize: 13.5, color: "var(--text-cream)", marginTop: 4 }}>
                    {CINEMATIC_BEATS[cinematicIdx].subtitle}
                  </p>
                  {CINEMATIC_BEATS[cinematicIdx].stage === 4 && (
                    <div className="cinematic-arch-pills">
                      <span className="cinematic-arch-node">Executor</span>
                      <ArrowRight size={13} color="#E66A38" />
                      <span className="cinematic-arch-node">Reflector</span>
                      <ArrowRight size={13} color="#E66A38" />
                      <span className="cinematic-arch-node" style={{ borderColor: "var(--accent-orange)", color: "var(--accent-orange)" }}>
                        Shared Hindsight Memory
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="cinematic-progress-track">
              <div
                className="cinematic-progress-fill"
                style={{ width: `${((cinematicIdx + 1) / CINEMATIC_BEATS.length) * 100}%` }}
              />
            </div>
          </section>
        )}

        {/* ==================== VIEW 1: EXISTING OVERVIEW ==================== */}
        {view === "intro" && introCompleted && (
          <div className="intro-stack dither-reveal">
            <section className="intro-hero-grid">
              <div className="intro-copy-panel">
                <div className="dither-overlay" aria-hidden="true" />

                <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="pill-row">
                    <span className="badge badge-orange">Hindsight Memory Engine</span>
                    <span className="badge badge-neutral">3 Production Lines · 5 Subsystems</span>
                  </div>

                  <h1 className="intro-headline">
                    Industrial Intelligence That Learns From Consequences.
                  </h1>

                  <p className="intro-lead">
                    Standard factory agents repeat yesterday’s costly tradeoffs. FactorySight connects live 3-line telemetry with Executor and Reflector sharing one Hindsight bank—while hard safety rules always take precedence.
                  </p>
                </div>

                {/* Sequential 3-Line Camera Tour Controls */}
                <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="section-kicker">Interactive Plant Tour</span>
                    <span className="text-muted mono" style={{ fontSize: 11 }}>
                      {tourAuto ? "Auto-sequencing" : "Manual focus"} · {activeTour.code}
                    </span>
                  </div>

                  <div className="tour-steps" role="group" aria-label="Production line tour">
                    {TOUR_STOPS.map((stop, idx) => (
                      <button
                        key={stop.preset}
                        type="button"
                        className={`tour-step-btn ${tourIdx === idx ? "tour-step-btn-active" : ""}`}
                        onClick={() => {
                          setTourAuto(false);
                          setTourIdx(idx);
                        }}
                      >
                        <div className="mono" style={{ fontSize: 11, color: tourIdx === idx ? "var(--accent-orange)" : "var(--text-slate)", fontWeight: 600 }}>
                          {stop.code}
                        </div>
                        <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>{stop.title}</div>
                      </button>
                    ))}
                  </div>

                  <div className="panel-elevated" style={{ padding: "11px 14px", borderLeft: "3px solid var(--accent-orange)" }}>
                    <div style={{ fontSize: 13, color: "var(--text-cream-bright)" }}>{activeTour.detail}</div>
                  </div>

                  <div className="pill-row" style={{ paddingTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setView("console")}
                    >
                      Launch Operations Console <ArrowRight size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-cream"
                      onClick={() => setView("console")}
                    >
                      Run 4-Incident Progression
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={replayIntro}
                    >
                      Replay Intro
                    </button>
                  </div>
                </div>
              </div>

              {/* Hero Live 3D Factory Simulation */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {data ? (
                  <Factory3DScene
                    factoryState={data.factory_state}
                    height={490}
                    externalPreset={activeTour.preset}
                    activeAgentStep={
                      latestRecord
                        ? `${formatIncidentId(latestRecord.incident.incident_id)}: ${
                            ACTION_LABELS[latestRecord.recommendation.recommended_action]
                          }`
                        : `${activeTour.code} · ${activeTour.title}`
                    }
                  />
                ) : (
                  <div className="panel text-muted" style={{ height: 490, display: "grid", placeItems: "center" }}>
                    Connecting to live 3-line plant simulation...
                  </div>
                )}
              </div>
            </section>

            {/* Experience -> Retain -> Recall -> Reflect Architecture */}
            <section>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                <h2 style={{ fontSize: 15 }}>Cognitive Memory Loop · Experience → Retain → Recall → Reflect</h2>
                <span className="text-muted" style={{ fontSize: 12 }}>
                  Shared by five industrial subsystems across every incident
                </span>
              </div>
              <div className="loop-strip">
                {LEARNING_STAGES.map((st) => (
                  <div
                    key={st.id}
                    className="loop-cell"
                    style={{ borderTop: `3px solid ${st.accent}` }}
                  >
                    <div className="mono" style={{ fontSize: 12, fontWeight: 700, color: st.accent }}>
                      {st.id} · {st.name}
                    </div>
                    <p style={{ fontSize: 13, color: "var(--text-cream)", lineHeight: 1.5 }}>{st.desc}</p>
                  </div>
                ))}
              </div>
            </section>

            <footer style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingTop: 4, borderTop: "1px solid var(--border-subtle)" }}>
              <span className="text-muted mono" style={{ fontSize: 12 }}>© 2026 FactorySight · Hack with Hyderabad 4.0 · Devnovate × Hindsight</span>
              <span className="text-muted" style={{ fontSize: 12 }}>Simulated industrial telemetry, lot records, and delayed outcomes</span>
            </footer>
          </div>
        )}

        {/* ==================== VIEW 2: OPERATIONS CONSOLE ==================== */}
        {view === "console" && (
          <div className="console-stack">
            {/* Command Strip: 4-Step Learning Progression & Controls */}
            <section className="command-strip">
              <div className="scenario-bar" role="group" aria-label="Incident Learning Sequence">
                {SCENARIO_STEPS.map(({ step, label }) => {
                  const isDone = completedSteps >= step;
                  const isActive = currentStep === step && !isDone;
                  return (
                    <button
                      key={step}
                      type="button"
                      className={`scenario-btn ${isActive ? "scenario-btn-active" : isDone ? "scenario-btn-done" : ""}`}
                      disabled={loading || !!pendingId}
                      onClick={() => runStep(step)}
                    >
                      <span
                        className="mono"
                        style={{
                          width: 20,
                          height: 20,
                          display: "inline-grid",
                          placeItems: "center",
                          borderRadius: 2,
                          fontSize: 11,
                          fontWeight: 700,
                          background: isDone
                            ? "var(--status-green)"
                            : isActive || step === 4
                            ? "var(--accent-orange)"
                            : "var(--bg-elevated)",
                          color: isDone || isActive || step === 4 ? "var(--bg-dark-navy)" : "var(--text-cream)",
                        }}
                      >
                        {isDone ? <Check size={12} /> : step}
                      </span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pill-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={loading || !!pendingId}
                  onClick={runRepeatFault}
                  title="Trigger the next recurring Line 1 fault and watch Hindsight recall"
                >
                  <Repeat size={13} /> Repeat Fault
                </button>
                <button
                  type="button"
                  className={`btn ${showFaultLab || injectStale || simOutage ? "btn-active-toggle" : ""}`}
                  onClick={() => setShowFaultLab((v) => !v)}
                >
                  <SlidersHorizontal size={13} /> Demo Tools
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={loading}
                  onClick={handleReset}
                  title="Reset factory telemetry for a new shift without deleting Hindsight memories"
                >
                  <RefreshCw size={13} /> Reset Shift
                </button>
              </div>
            </section>

            {/* Reliability & Demo Shortcuts */}
            {showFaultLab && (
              <section
                className="panel-elevated"
                style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}
              >
                <span style={{ fontSize: 13, color: "var(--text-cream)" }}>
                  <strong>Demo Shortcuts & Safety Probes:</strong> Pre-load 3 past shift lessons to test immediate Hindsight recall, or simulate broken sensors / memory outage.
                </span>
                <div className="pill-row">
                  <button
                    type="button"
                    className="btn btn-cream"
                    disabled={loading || !!pendingId}
                    onClick={runSeedPast}
                  >
                    <History size={13} /> Load 3 Past Incidents
                  </button>
                  <button
                    type="button"
                    className={`btn ${injectStale ? "btn-danger" : ""}`}
                    onClick={() => setInjectStale((v) => !v)}
                  >
                    <AlertTriangle size={13} /> Broken Sensor: {injectStale ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    className={`btn ${simOutage ? "btn-danger" : ""}`}
                    onClick={toggleOutage}
                  >
                    <Database size={13} /> Memory Outage: {simOutage ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={loading}
                    onClick={handleMemoryReset}
                    title="Explicitly wipe all persistent Hindsight Cloud & sandbox memories"
                  >
                    <Database size={13} /> Wipe Memory Bank
                  </button>
                </div>
              </section>
            )}

            {/* Human Safety Gate Banner (Warm Cream Contrast Surface) */}
            {pendingId && latestRecord && (
              <section className="safety-banner" aria-live="polite">
                <div style={{ flex: "1 1 360px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 14, color: "var(--text-navy)" }}>
                    <ShieldAlert size={17} color="#C94B40" />
                    <span>Human Approval Needed ({formatIncidentId(pendingId)})</span>
                  </div>
                  <p style={{ marginTop: 4, fontSize: 13, color: "#223746" }}>
                    AI recommends <strong>{ACTION_LABELS[latestRecord.recommendation.recommended_action]}</strong>: {latestRecord.recommendation.rationale}
                  </p>
                </div>
                <div className="pill-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loading}
                    onClick={() => handleApproval(pendingId, true)}
                  >
                    <CheckCircle2 size={14} /> Approve & Run
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ color: "#8d261e", borderColor: "#C94B40", background: "rgba(201, 75, 64, 0.12)" }}
                    disabled={loading}
                    onClick={() => handleApproval(pendingId, false)}
                  >
                    Reject (Safe Hold)
                  </button>
                </div>
              </section>
            )}

            {/* Asymmetric Hero Grid: Large Live 3D Factory (Left) + 3-Line Telemetry Stack (Right) */}
            {data && (
              <section className="hero-console-grid">
                <div>
                  <Factory3DScene
                    factoryState={data.factory_state}
                    height={560}
                    activeAgentStep={
                      latestRecord
                        ? `${formatIncidentId(latestRecord.incident.incident_id)}: ${
                            ACTION_LABELS[latestRecord.recommendation.recommended_action]
                          }`
                        : "3-LINE LIVE OPERATIONS"
                    }
                  />
                </div>

                <div className="line-telemetry-stack">
                  {lineOrder.map((lid) => {
                    const line = data.factory_state.lines[lid];
                    const tel = line.telemetry;
                    const temp = tel.temperature_c ?? 0;
                    const tempPct = Math.min(100, Math.max(0, ((temp - 35) / (95 - 35)) * 100));
                    const strokeColor = tel.stale
                      ? "#D9A441"
                      : line.status === "CRITICAL"
                      ? "#C94B40"
                      : line.status === "WARNING" || line.status === "DERATED"
                      ? "#D9A441"
                      : line.status === "LOAD_BOOSTED" || line.status === "SHUTDOWN"
                      ? "#E66A38"
                      : "#64866A";

                    return (
                      <div key={lid} className={`line-row-card ${lineStatusClass(line.status, tel.stale)}`}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <strong style={{ fontSize: 13.5, fontFamily: "var(--font-display)" }}>{line.name}</strong>
                          <span className={`badge ${badgeClass(line.status)}`}>
                            {STATUS_LABELS[line.status] || line.status}
                          </span>
                        </div>

                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                          <div>
                            <div
                              className="mono"
                              style={{
                                fontSize: 22,
                                fontWeight: 700,
                                color: tel.temperature_c === null ? "#D9A441" : "var(--text-cream-bright)",
                              }}
                            >
                              {tel.temperature_c !== null ? `${tel.temperature_c.toFixed(1)}°C` : "MISSING"}
                            </div>
                            <div className="text-muted mono" style={{ fontSize: 11.5 }}>
                              Vib {tel.vibration_mms !== null ? `${tel.vibration_mms.toFixed(2)} mm/s` : "N/A"}
                              {tel.stale ? " · STALE SENSOR" : ""}
                            </div>
                          </div>
                          <Sparkline values={line.temperature_history} color={strokeColor} />
                        </div>

                        <div className="meter-track" title="Machine heat meter (safe limit 92°C)">
                          <div className="meter-fill" style={{ width: `${tempPct}%`, backgroundColor: strokeColor }} />
                        </div>

                        <div className="telemetry-metrics">
                          <div className="metric-cell">
                            <span className="metric-label">Output</span>
                            <span className="metric-value">{line.throughput_uph.toFixed(0)} units/hr</span>
                          </div>
                          <div className="metric-cell">
                            <span className="metric-label">Speed</span>
                            <span className="metric-value">{tel.speed_pct.toFixed(0)}%</span>
                          </div>
                          <div className="metric-cell">
                            <span className="metric-label">Work Share</span>
                            <span className="metric-value">{tel.load_share_pct.toFixed(0)}%</span>
                          </div>
                          <div className="metric-cell">
                            <span className="metric-label">Defects</span>
                            <span className="metric-value">{line.defect_rate_pct.toFixed(1)}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ALWAYS-VISIBLE Hindsight Shared Memory Bank Strip */}
            <section className="panel" style={{ borderTop: "3px solid var(--accent-orange)" }}>
              <div className="panel-header" style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Brain size={16} color="#E66A38" />
                  <h2 className="panel-title">
                    Hindsight Shared Memory Bank ({retainedMemories.length} Saved{" "}
                    {retainedMemories.length === 1 ? "Memory" : "Memories"})
                  </h2>
                </div>
                <div className="pill-row">
                  {recalledCount > 0 ? (
                    <span className="badge badge-orange">
                      <Sparkles size={11} /> Active Recall: Used {recalledCount} memories for{" "}
                      {formatIncidentId(latestRecord?.incident.incident_id)}
                    </span>
                  ) : (
                    <span className="badge badge-neutral">
                      {(data?.memory_bank_count ?? retainedMemories.length) === 0 && retainedMemories.length === 0
                        ? "Empty bank — run 1st Fault to save Memory #1"
                        : `${Math.max(retainedMemories.length, data?.memory_bank_count ?? 0)} persistent lessons ready`}
                    </span>
                  )}
                </div>
              </div>

              {retainedMemories.length === 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <span className="text-muted" style={{ fontSize: 13 }}>
                    No lessons saved yet. Click <strong style={{ color: "var(--text-cream-bright)" }}>1st Fault (New)</strong> to create Memory #1, or load 3 past shift incidents right away to test instant Hindsight recall.
                  </span>
                  <div className="pill-row">
                    <button type="button" className="btn btn-primary" disabled={loading} onClick={() => runStep(1)}>
                      Start 1st Fault
                    </button>
                    <button type="button" className="btn btn-cream" disabled={loading} onClick={runSeedPast}>
                      <History size={13} /> Load 3 Past Incidents
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid-3" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
                  {retainedMemories.map((rec, idx) => {
                    const incId = rec.incident.incident_id;
                    const recalledMatches = latestRecord?.recommendation.recalled_memories ?? [];
                    const wasRecalled =
                      recalledIds.has(incId) ||
                      recalledMatches.some(
                        (m) =>
                          !m.incident_id &&
                          `${m.summary} ${m.lesson || ""}`
                            .toLowerCase()
                            .includes(incId.toLowerCase())
                      );
                    return (
                      <div
                        key={rec.incident.incident_id}
                        className="panel-elevated"
                        style={{
                          borderLeft: wasRecalled ? "4px solid var(--accent-orange)" : "4px solid var(--status-green)",
                          padding: "12px 14px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                          <strong className="mono" style={{ fontSize: 12, color: "var(--text-cream-bright)" }}>
                            Memory #{idx + 1} · {formatIncidentId(rec.incident.incident_id)}
                          </strong>
                          <span className={`badge ${wasRecalled ? "badge-orange" : "badge-nominal"}`}>
                            {wasRecalled ? "RECALLED NOW" : "RETAINED"}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-cream-bright)", marginBottom: 4 }}>
                          Tried: {ACTION_LABELS[rec.recommendation.recommended_action]}
                        </div>
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          {rec.reflection?.revised_lesson}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Executor & Reflector Dual Reasoning Panels */}
            {latestRecord ? (
              <section className="dual-grid">
                <article className="panel" style={{ borderTop: "3px solid var(--surface-cream)" }}>
                  <div className="panel-header">
                    <div>
                      <span className="section-kicker">Action & Recall</span>
                      <h2 className="panel-title" style={{ marginTop: 2 }}>
                        Executor · {formatIncidentId(latestRecord.incident.incident_id)}
                      </h2>
                    </div>
                    <span className="badge badge-orange">
                      {ACTION_LABELS[latestRecord.recommendation.recommended_action]}
                    </span>
                  </div>

                  <p style={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--text-cream)", marginBottom: 12 }}>
                    {latestRecord.recommendation.rationale}
                  </p>

                  <div className="pill-row" style={{ marginBottom: 12 }}>
                    {(() => {
                      const sv = latestRecord.recommendation.safety_validation;
                      const badgeCls = sv.approved
                        ? "badge-nominal"
                        : sv.human_approved === false || sv.hard_limit_violations.length > 0
                        ? "badge-crit"
                        : "badge-warn";
                      const label = sv.approved
                        ? "Safety Validated"
                        : sv.human_approved === false
                        ? "Rejected -> Safe Hold"
                        : sv.hard_limit_violations.length > 0
                        ? "Safety Interlocked"
                        : sv.requires_human_approval
                        ? "Awaiting Operator Approval"
                        : "Awaiting / Interlocked";
                      return <span className={`badge ${badgeCls}`}>{label}</span>;
                    })()}
                    <span className="badge badge-orange">
                      Recalled {latestRecord.recommendation.recalled_memories.length} memories
                    </span>
                    {latestRecord.recommendation.hindsight_status === "UNAVAILABLE" && (
                      <span className="badge badge-crit">Hindsight Unavailable</span>
                    )}
                    {(() => {
                      const pInfo = formatProviderInfo(
                        latestRecord.recommendation.llm_provider,
                        data?.groq_configured
                      );
                      return <span className={`badge ${pInfo.badgeCls}`}>{pInfo.text}</span>;
                    })()}
                    <span className="badge badge-neutral mono">
                      Confidence {(latestRecord.recommendation.confidence * 100).toFixed(0)}%
                    </span>
                  </div>

                  {latestRecord.recommendation.reflect_synthesis && (
                    <div
                      className="panel-elevated"
                      style={{ borderLeft: "3px solid var(--accent-orange)", marginBottom: 12, padding: "10px 12px" }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent-orange)", marginBottom: 4 }}>
                        Hindsight Reflect Synthesis Incorporated
                      </div>
                      <div className="text-muted" style={{ fontSize: 12.5 }}>
                        {latestRecord.recommendation.reflect_synthesis}
                      </div>
                    </div>
                  )}

                  {latestRecord.recommendation.safety_validation.hard_limit_violations.length > 0 && (
                    <div
                      className="panel-elevated"
                      style={{ borderLeft: "3px solid var(--status-red)", marginBottom: 12, padding: "10px 12px" }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: "#f28b82", marginBottom: 4 }}>
                        Hard Safety Limit Violations
                      </div>
                      {latestRecord.recommendation.safety_validation.hard_limit_violations.map((v, idx) => (
                        <div key={idx} className="text-muted" style={{ fontSize: 12.5 }}>• {v}</div>
                      ))}
                    </div>
                  )}

                  {latestRecord.recommendation.uncertainty_notes.length > 0 && (
                    <div
                      className="panel-elevated"
                      style={{ borderLeft: "3px solid var(--status-amber)", marginBottom: 12, padding: "10px 12px" }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: "#f0ca7d", marginBottom: 4 }}>
                        Uncertainty & Safety Interlocks
                      </div>
                      {latestRecord.recommendation.uncertainty_notes.map((u, idx) => (
                        <div key={idx} className="text-muted" style={{ fontSize: 12.5 }}>• {u}</div>
                      ))}
                    </div>
                  )}

                  {latestRecord.recommendation.recalled_memories.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-cream-bright)" }}>
                        Hindsight Precedents Recalled
                      </div>
                      {latestRecord.recommendation.recalled_memories.map((m) => (
                        <div key={m.memory_id} className="memory-card-item">
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 3 }}>
                            <strong className="mono" style={{ fontSize: 11.5, color: "var(--text-cream-bright)" }}>
                              {m.incident_id ? formatIncidentId(m.incident_id) : m.memory_id}
                            </strong>
                            <span className="mono" style={{ fontSize: 11, color: "var(--accent-orange)" }}>
                              score {m.relevance_score}
                            </span>
                          </div>
                          <div className="text-muted" style={{ fontSize: 12.5 }}>{m.lesson || m.summary}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>

                <article className="panel" style={{ borderTop: "3px solid var(--accent-orange)" }}>
                  <div className="panel-header">
                    <div>
                      <span className="section-kicker">Outcome & Belief Revision</span>
                      <h2 className="panel-title" style={{ marginTop: 2 }}>Reflector Evaluation</h2>
                    </div>
                    {latestRecord.reflection && (
                      <span className={`badge ${badgeClass(latestRecord.reflection.outcome_classification)}`}>
                        {STATUS_LABELS[latestRecord.reflection.outcome_classification] ||
                          latestRecord.reflection.outcome_classification}
                      </span>
                    )}
                  </div>

                  {!latestRecord.reflection ? (
                    <p className="text-muted" style={{ fontSize: 13 }}>
                      Approve and execute the pending recommendation so Reflector can verify immediate and 2-hour delayed outcomes.
                    </p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div className="pill-row">
                        <span className="badge badge-orange">
                          Retained in Hindsight: {String(latestRecord.reflection.retained_in_hindsight)}
                        </span>
                        {(() => {
                          const rInfo = formatProviderInfo(
                            latestRecord.reflection.llm_provider,
                            data?.groq_configured
                          );
                          return <span className={`badge ${rInfo.badgeCls}`}>{rInfo.text}</span>;
                        })()}
                      </div>

                      <div className="panel-elevated" style={{ padding: "12px 14px" }}>
                        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: "var(--text-cream-bright)" }}>
                          Expected vs. Actual
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {Object.entries(latestRecord.reflection.expected_vs_actual).map(([k, v]) => (
                            <div
                              key={k}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 12,
                                fontSize: 12.5,
                                borderBottom: "1px solid rgba(57, 75, 86, 0.5)",
                                paddingBottom: 4,
                              }}
                            >
                              <span className="text-muted">{k}</span>
                              <span className="mono" style={{ textAlign: "right", color: "var(--text-cream-bright)" }}>{v}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div
                        className="panel-cream"
                        style={{ padding: "14px 16px", borderLeft: "4px solid var(--accent-orange)" }}
                      >
                        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", color: "var(--accent-orange)" }}>
                          REVISED CONDITIONAL LESSON
                        </div>
                        <p style={{ fontSize: 13.5, marginTop: 4, fontWeight: 500, color: "var(--text-navy)" }}>
                          {latestRecord.reflection.revised_lesson}
                        </p>
                        <p style={{ fontSize: 12, marginTop: 6, color: "#465763" }}>
                          Conditions: {latestRecord.reflection.lesson_applicability_conditions}
                        </p>
                      </div>
                    </div>
                  )}
                </article>
              </section>
            ) : (
              <section className="panel-elevated">
                <span className="text-muted" style={{ fontSize: 13 }}>
                  Select <strong style={{ color: "var(--text-cream-bright)" }}>1 · 1st Fault (New)</strong> above to run the first incident across all five factory departments, Executor, and Reflector.
                </span>
              </section>
            )}

            {/* Animated Stateless vs. Hindsight Comparison */}
            {latestRecord?.stateless_comparison && (
              <section className="panel">
                <div className="panel-header">
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <GitCompare size={16} color="#E66A38" />
                    <h2 className="panel-title">
                      Proof of Learning: Stateless vs. Hindsight ({formatIncidentId(latestRecord.incident.incident_id)})
                    </h2>
                  </div>

                  <div className="nav-tabs" role="group" aria-label="Comparison View Mode">
                    {(["split", "stateless", "hindsight"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`nav-tab ${compareFocus === mode ? "nav-tab-active" : ""}`}
                        onClick={() => setCompareFocus(mode)}
                      >
                        {mode === "split" ? "Split View" : mode === "stateless" ? "Stateless Only" : "Hindsight Only"}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  key={compareFocus}
                  className={`compare-grid ${compareFocus !== "split" ? "compare-grid-single" : ""}`}
                >
                  {compareFocus !== "hindsight" && (
                    <div className="compare-panel compare-stateless">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <h3 style={{ fontSize: 14 }}>Without Memory (Stateless AI)</h3>
                          {(() => {
                            const sInfo = formatProviderInfo(
                              latestRecord.stateless_comparison.llm_provider,
                              data?.groq_configured
                            );
                            return <span className={`badge ${sInfo.badgeCls}`}>{sInfo.text}</span>;
                          })()}
                        </div>
                        <span className="badge badge-crit">
                          {ACTION_LABELS[latestRecord.stateless_comparison.recommended_action]}
                        </span>
                      </div>
                      <p style={{ fontSize: 13, lineHeight: 1.55, color: "var(--text-cream)", marginBottom: 10 }}>
                        {latestRecord.stateless_comparison.rationale}
                      </p>
                      {latestRecord.stateless_outcome && (
                        <div
                          style={{
                            borderTop: "1px solid var(--border-subtle)",
                            paddingTop: 10,
                            marginTop: 8,
                            display: "grid",
                            gap: 6,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <span className="mono" style={{ fontSize: 10.5, letterSpacing: "0.06em", color: "var(--status-amber)", fontWeight: 600 }}>
                              COUNTERFACTUAL SIMULATION (ISOLATED SANDBOX)
                            </span>
                            <span className="mono text-muted" style={{ fontSize: 11 }}>
                              Action: {ACTION_LABELS[latestRecord.stateless_outcome.action_applied]}
                            </span>
                          </div>
                          <div className="mono" style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 6, fontSize: 11.5 }}>
                            <div><span className="text-muted">Temp</span><div>{latestRecord.stateless_outcome.post_line1_temp_c}°C</div></div>
                            <div><span className="text-muted">Vib</span><div>{latestRecord.stateless_outcome.post_line1_vibration_mms}</div></div>
                            <div><span className="text-muted">Output</span><div>{latestRecord.stateless_outcome.post_total_throughput_uph} UPH</div></div>
                            <div><span className="text-muted">Scrap</span><div>{latestRecord.stateless_outcome.post_scrap_rate_pct}%</div></div>
                            <div><span className="text-muted">Stop</span><div>{latestRecord.stateless_outcome.downtime_minutes}m</div></div>
                          </div>
                          <p className="text-muted" style={{ fontSize: 12, lineHeight: 1.45 }}>
                            {latestRecord.stateless_outcome.immediate_summary} {latestRecord.stateless_outcome.delayed_summary}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {compareFocus !== "stateless" && (
                    <div className="compare-panel compare-hindsight">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <h3 style={{ fontSize: 14 }}>
                            FactorySight ({latestRecord.recommendation.recalled_memories.length} Hindsight Memories)
                          </h3>
                          {(() => {
                            const mInfo = formatProviderInfo(
                              latestRecord.recommendation.llm_provider,
                              data?.groq_configured
                            );
                            const isFallback = mInfo.badgeCls === "badge-warn";
                            return (
                              <span
                                className={`badge ${mInfo.badgeCls}`}
                                style={{
                                  color: isFallback ? "#6e4706" : "#172A38",
                                  borderColor: isFallback ? "#b7791f" : "#394B56",
                                  background: isFallback ? "rgba(217, 164, 65, 0.22)" : "rgba(23, 42, 56, 0.08)",
                                }}
                              >
                                {mInfo.text}
                              </span>
                            );
                          })()}
                        </div>
                        <span className="badge badge-nominal" style={{ background: "#172A38", color: "#EAE6DC", borderColor: "#172A38" }}>
                          {ACTION_LABELS[latestRecord.recommendation.recommended_action]}
                        </span>
                      </div>
                      <p style={{ fontSize: 13, lineHeight: 1.55, color: "#172A38", marginBottom: 10 }}>
                        {latestRecord.recommendation.rationale}
                      </p>
                      {latestRecord.outcome ? (
                        <div
                          style={{
                            borderTop: "1px solid rgba(23, 42, 56, 0.18)",
                            paddingTop: 10,
                            marginTop: 8,
                            display: "grid",
                            gap: 6,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <span className="mono" style={{ fontSize: 10.5, letterSpacing: "0.06em", color: "#2d5a36", fontWeight: 700 }}>
                              OBSERVED PLANT OUTCOME
                            </span>
                            <span className="mono" style={{ fontSize: 11, color: "#394B56" }}>
                              Applied: {ACTION_LABELS[latestRecord.outcome.action_applied]}
                            </span>
                          </div>
                          <div className="mono" style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 6, fontSize: 11.5, color: "#172A38" }}>
                            <div><span style={{ color: "#4e616d" }}>Temp</span><div><strong>{latestRecord.outcome.post_line1_temp_c}°C</strong></div></div>
                            <div><span style={{ color: "#4e616d" }}>Vib</span><div><strong>{latestRecord.outcome.post_line1_vibration_mms}</strong></div></div>
                            <div><span style={{ color: "#4e616d" }}>Output</span><div><strong>{latestRecord.outcome.post_total_throughput_uph} UPH</strong></div></div>
                            <div><span style={{ color: "#4e616d" }}>Scrap</span><div><strong>{latestRecord.outcome.post_scrap_rate_pct}%</strong></div></div>
                            <div><span style={{ color: "#4e616d" }}>Stop</span><div><strong>{latestRecord.outcome.downtime_minutes}m</strong></div></div>
                          </div>
                          <p style={{ fontSize: 12, lineHeight: 1.45, color: "#223746" }}>
                            {latestRecord.outcome.immediate_summary} {latestRecord.outcome.delayed_summary}
                          </p>
                        </div>
                      ) : (
                        <div style={{ borderTop: "1px solid rgba(23, 42, 56, 0.18)", paddingTop: 8, fontSize: 12, color: "#394B56" }}>
                          Pending operator approval — projected {latestRecord.recommendation.expected_outcome.expected_throughput_uph} UPH,{" "}
                          {latestRecord.recommendation.expected_outcome.expected_scrap_rate_pct}% scrap,{" "}
                          {latestRecord.recommendation.expected_outcome.expected_downtime_minutes}m downtime.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {latestRecord.outcome && latestRecord.stateless_outcome && (() => {
                  const obs = latestRecord.outcome;
                  const sim = latestRecord.stateless_outcome;
                  const uphDelta = obs.post_total_throughput_uph - sim.post_total_throughput_uph;
                  const scrapDelta = +(obs.post_scrap_rate_pct - sim.post_scrap_rate_pct).toFixed(2);
                  const tempDelta = +(obs.post_line1_temp_c - sim.post_line1_temp_c).toFixed(1);
                  const vibDelta = +(obs.post_line1_vibration_mms - sim.post_line1_vibration_mms).toFixed(2);
                  const downDelta = obs.downtime_minutes - sim.downtime_minutes;
                  const fmtSigned = (v: number, unit: string) => `${v > 0 ? "+" : ""}${v}${unit}`;
                  return (
                    <div
                      className="panel-elevated mono"
                      style={{
                        marginTop: 12,
                        padding: "10px 14px",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 16,
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: 12,
                      }}
                    >
                      <span className="text-muted" style={{ fontSize: 11, fontWeight: 600 }}>
                        OBSERVED VS. COUNTERFACTUAL DELTA
                      </span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                        <span style={{ color: uphDelta > 0 ? "#8eb895" : uphDelta < 0 ? "#e27a71" : "var(--text-cream)" }}>
                          Throughput: {fmtSigned(uphDelta, " UPH")}
                        </span>
                        <span style={{ color: scrapDelta < 0 ? "#8eb895" : scrapDelta > 0 ? "#e27a71" : "var(--text-cream)" }}>
                          Scrap: {fmtSigned(scrapDelta, "%")}
                        </span>
                        <span style={{ color: tempDelta < 0 ? "#8eb895" : tempDelta > 0 ? "#e27a71" : "var(--text-cream)" }}>
                          Temp: {fmtSigned(tempDelta, "°C")}
                        </span>
                        <span style={{ color: vibDelta < 0 ? "#8eb895" : vibDelta > 0 ? "#e27a71" : "var(--text-cream)" }}>
                          Vib: {fmtSigned(vibDelta, " mm/s")}
                        </span>
                        <span style={{ color: downDelta < 0 ? "#8eb895" : downDelta > 0 ? "#e27a71" : "var(--text-cream)" }}>
                          Downtime: {fmtSigned(downDelta, "m")}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

            {/* Five Mandatory Subsystems & Hindsight Memory Bank Tabs */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div className="nav-tabs" role="tablist" aria-label="Operations Details">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "subsystems"}
                  className={`nav-tab ${activeTab === "subsystems" ? "nav-tab-active" : ""}`}
                  onClick={() => setActiveTab("subsystems")}
                >
                  Five Mandatory Subsystems {latestRecord ? `(${formatIncidentId(latestRecord.incident.incident_id)})` : ""}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "memory"}
                  className={`nav-tab ${activeTab === "memory" ? "nav-tab-active" : ""}`}
                  onClick={() => setActiveTab("memory")}
                >
                  Hindsight Memory & Timeline ({data?.hindsight_activity.length ?? 0})
                </button>
              </div>
              <span className="text-muted" style={{ fontSize: 12 }}>
                All telemetry, component lots, and delayed outcomes are simulated
              </span>
            </div>

            {activeTab === "subsystems" && (
              latestRecord ? (
                <section className="subsystems-grid">
                  <div className="subsystem-cell">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="subsystem-index">01 · MONITORING</span>
                      <Activity size={14} color="#64866A" />
                    </div>
                    <h3 style={{ fontSize: 14 }}>Machine Monitoring</h3>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <span className={`badge ${badgeClass(latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity)}`}>
                        {latestRecord.recommendation.subsystem_bundle.machine_monitoring.severity}
                      </span>
                      <span className="badge badge-muted">
                        {latestRecord.recommendation.subsystem_bundle.machine_monitoring.evidence_status}
                      </span>
                    </div>
                    <p className="text-muted" style={{ fontSize: 12.5 }}>
                      {latestRecord.recommendation.subsystem_bundle.machine_monitoring.trend_direction}
                    </p>
                    {latestRecord.recommendation.subsystem_bundle.machine_monitoring.anomalies_detected.map((a, i) => (
                      <div key={i} style={{ fontSize: 12, color: "var(--text-cream)" }}>• {a}</div>
                    ))}
                    {latestRecord.recommendation.subsystem_bundle.machine_monitoring.thresholds_crossed_or_approached.map((t, i) => (
                      <div key={i} className="mono text-muted" style={{ fontSize: 11.5 }}>▸ {t}</div>
                    ))}
                    {latestRecord.recommendation.subsystem_bundle.machine_monitoring.data_quality_flags.map((f, i) => (
                      <div key={i} style={{ color: "#f0ca7d", fontSize: 12 }}>⚠ {f}</div>
                    ))}
                  </div>

                  <div className="subsystem-cell">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="subsystem-index">02 · MAINTENANCE</span>
                      <Wrench size={14} color="#D9A441" />
                    </div>
                    <h3 style={{ fontSize: 14 }}>Predictive Maintenance</h3>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <span className="badge badge-warn">
                        Urgency: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.urgency}
                      </span>
                      <span className="badge badge-muted">
                        {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.evidence_status}
                      </span>
                    </div>
                    <p className="text-muted" style={{ fontSize: 12.5 }}>
                      Confidence: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.confidence_status}
                    </p>
                    {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.confirmed_diagnosis && (
                      <div style={{ fontSize: 12, color: "#8eb895" }}>
                        Diagnosis: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.confirmed_diagnosis}
                      </div>
                    )}
                    {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.suspected_faults.map((f, i) => (
                      <div key={i} style={{ fontSize: 12, color: "var(--text-cream)" }}>• {f}</div>
                    ))}
                    {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.supporting_evidence.map((e, i) => (
                      <div key={i} className="text-muted" style={{ fontSize: 11.5 }}>▸ {e}</div>
                    ))}
                    {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.recommended_inspection && (
                      <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                        Inspect: {latestRecord.recommendation.subsystem_bundle.predictive_maintenance.recommended_inspection}
                      </div>
                    )}
                  </div>

                  <div className="subsystem-cell">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="subsystem-index">03 · QUALITY</span>
                      <ShieldCheck size={14} color="#64866A" />
                    </div>
                    <h3 style={{ fontSize: 14 }}>Quality Control</h3>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      Defect {latestRecord.recommendation.subsystem_bundle.quality_control.defect_rate_pct}% · Yield{" "}
                      {latestRecord.recommendation.subsystem_bundle.quality_control.yield_pct}%
                    </div>
                    <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                      Rework {latestRecord.recommendation.subsystem_bundle.quality_control.rework_rate_pct}% · Scrap{" "}
                      {latestRecord.recommendation.subsystem_bundle.quality_control.scrap_units_last_hour} units/hr
                    </div>
                    {latestRecord.recommendation.subsystem_bundle.quality_control.before_after_delta && (
                      <p className="text-muted" style={{ fontSize: 12.5 }}>
                        {latestRecord.recommendation.subsystem_bundle.quality_control.before_after_delta}
                      </p>
                    )}
                    {latestRecord.recommendation.subsystem_bundle.quality_control.affected_batch_ids &&
                      latestRecord.recommendation.subsystem_bundle.quality_control.affected_batch_ids.length > 0 && (
                        <div className="mono text-muted" style={{ fontSize: 11.5 }}>
                          Batches: {latestRecord.recommendation.subsystem_bundle.quality_control.affected_batch_ids.join(", ")}
                        </div>
                      )}
                    {latestRecord.recommendation.subsystem_bundle.quality_control.delayed_quality_effects.map((d, i) => (
                      <div key={i} style={{ color: "#f0ca7d", fontSize: 12 }}>• {d}</div>
                    ))}
                  </div>

                  <div className="subsystem-cell">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="subsystem-index">04 · INVENTORY</span>
                      <Package size={14} color="#E66A38" />
                    </div>
                    <h3 style={{ fontSize: 14 }}>Inventory Management</h3>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="mono" style={{ fontSize: 12.5, color: "var(--text-cream-bright)" }}>
                        {latestRecord.recommendation.subsystem_bundle.inventory_management.required_part_id}
                      </span>
                      {latestRecord.recommendation.subsystem_bundle.inventory_management.shortage_warning && (
                        <span className="badge badge-crit">SHORTAGE</span>
                      )}
                    </div>
                    <div className="mono text-muted" style={{ fontSize: 12 }}>
                      Stock {latestRecord.recommendation.subsystem_bundle.inventory_management.available_quantity} ·{" "}
                      {latestRecord.recommendation.subsystem_bundle.inventory_management.batch_lot_id} · Lead{" "}
                      {latestRecord.recommendation.subsystem_bundle.inventory_management.lead_time_hours}h
                    </div>
                    <p className="text-muted" style={{ fontSize: 12 }}>
                      {latestRecord.recommendation.subsystem_bundle.inventory_management.storage_location} ·{" "}
                      {latestRecord.recommendation.subsystem_bundle.inventory_management.supplier_name}
                    </p>
                    {latestRecord.recommendation.subsystem_bundle.inventory_management.approved_substitute_part_id && (
                      <div className="mono" style={{ fontSize: 11.5, color: "var(--text-cream)" }}>
                        Substitute: {latestRecord.recommendation.subsystem_bundle.inventory_management.approved_substitute_part_id}
                      </div>
                    )}
                    {latestRecord.recommendation.subsystem_bundle.inventory_management.batch_reliability_notes.map((n, i) => (
                      <div key={i} style={{ fontSize: 11.5, color: "#f0ca7d" }}>• {n}</div>
                    ))}
                  </div>

                  <div className="subsystem-cell">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="subsystem-index">05 · PLANNING</span>
                      <Factory size={14} color="#EAE6DC" />
                    </div>
                    <h3 style={{ fontSize: 14 }}>Production Planning</h3>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      {latestRecord.recommendation.subsystem_bundle.production_planning.current_total_throughput_uph} /{" "}
                      {latestRecord.recommendation.subsystem_bundle.production_planning.target_total_throughput_uph} units/hr
                    </div>
                    <p className="text-muted" style={{ fontSize: 12 }}>
                      Backup capacity: Line 2 +{latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_2 ?? 0}, Line 3 +
                      {latestRecord.recommendation.subsystem_bundle.production_planning.spare_capacity_on_other_lines.LINE_3 ?? 0} units/hr · Est. recovery{" "}
                      {latestRecord.recommendation.subsystem_bundle.production_planning.estimated_recovery_minutes}m
                    </p>
                    {Object.entries(latestRecord.recommendation.subsystem_bundle.production_planning.action_tradeoffs).map(
                      ([act, info]) => (
                        <div key={act} className="mono text-muted" style={{ fontSize: 11.5 }}>
                          {act}: {info.projected_total_uph} UPH ({info.downtime_minutes}m stop)
                        </div>
                      )
                    )}
                    <p className="text-muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                      {latestRecord.recommendation.subsystem_bundle.production_planning.safety_precedence_note}
                    </p>
                  </div>
                </section>
              ) : (
                <div className="panel text-muted">
                  Trigger Incident 1 to inspect timestamped findings from all five mandatory subsystems.
                </div>
              )
            )}

            {activeTab === "memory" && data && (
              <section className="dual-grid">
                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">Hindsight Memory Bank (RETAIN / RECALL / REFLECT)</h2>
                    <Database size={15} color="#E66A38" />
                  </div>
                  {data.hindsight_activity.length === 0 ? (
                    <p className="text-muted">No Hindsight operations logged yet.</p>
                  ) : (
                    <div className="timeline-list">
                      {[...data.hindsight_activity].reverse().map((entry, idx) => (
                        <div
                          key={idx}
                          className="timeline-item"
                          style={{
                            borderLeft: entry.operation === "REFLECT" ? "3px solid var(--accent-orange)" : undefined,
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <span
                              className={`badge ${
                                entry.operation === "ERROR"
                                  ? "badge-crit"
                                  : entry.operation === "REFLECT"
                                  ? "badge-orange"
                                  : "badge-neutral"
                              }`}
                            >
                              {entry.operation} · {entry.mode}
                            </span>
                            <span className="mono text-muted" style={{ fontSize: 11 }}>{entry.incident_id ? formatIncidentId(entry.incident_id) : "BANK"}</span>
                          </div>
                          <div style={{ fontSize: 12.5, color: "var(--text-cream)" }}>{entry.summary}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">Incident Activity & Learning Timeline</h2>
                    <Layers size={15} color="#EAE6DC" />
                  </div>
                  {data.incidents.length === 0 ? (
                    <p className="text-muted">No incidents triggered yet.</p>
                  ) : (
                    <div className="timeline-list">
                      {[...data.incidents].reverse().map((rec) => (
                        <div key={rec.incident.incident_id} className="timeline-item">
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <strong style={{ fontSize: 13 }}>{formatIncidentId(rec.incident.incident_id)} — {rec.incident.title}</strong>
                            <span className={`badge ${badgeClass(rec.reflection?.outcome_classification || "NOMINAL")}`}>
                              {ACTION_LABELS[rec.recommendation.recommended_action]}
                            </span>
                          </div>
                          <div className="text-muted" style={{ fontSize: 12.5 }}>
                            {rec.outcome ? rec.outcome.delayed_summary : "Awaiting operator approval..."}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            <footer style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingTop: 6, borderTop: "1px solid var(--border-subtle)" }}>
              <span className="text-muted mono" style={{ fontSize: 12 }}>© 2026 FactorySight · Hack with Hyderabad 4.0 · Devnovate × Hindsight</span>
              <span className="text-muted" style={{ fontSize: 12 }}>Deterministic safety interlocks precede Hindsight memory</span>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}
