"""Comprehensive test suite for FactorySight subsystems, simulator, safety, Hindsight, and learning loop."""

from __future__ import annotations

from pathlib import Path

from backend.agents.executor import ExecutorAgent
from backend.agents.reflector import ReflectorAgent
from backend.memory.hindsight_service import HindsightService
from backend.safety_validator import ActionValidator
from backend.schemas import ActionType, AssemblyLineId
from backend.simulator import FactorySimulator
from backend.subsystems import (
    InventoryManagementSubsystem,
    MachineMonitoringSubsystem,
    PredictiveMaintenanceSubsystem,
    ProductionPlanningSubsystem,
    QualityControlSubsystem,
)


def _build_stack(tmp_path: Path):
    hs = HindsightService(mode="local_sandbox", sandbox_path=tmp_path / "mem.json")
    mon = MachineMonitoringSubsystem()
    maint = PredictiveMaintenanceSubsystem()
    qc = QualityControlSubsystem()
    inv = InventoryManagementSubsystem()
    plan = ProductionPlanningSubsystem()
    val = ActionValidator()
    sim = FactorySimulator(maintenance=maint, quality=qc, inventory=inv)
    exe = ExecutorAgent(hs, mon, maint, qc, inv, plan, val, enable_llm=False)
    ref = ReflectorAgent(hs)
    return hs, mon, maint, qc, inv, plan, val, sim, exe, ref


def test_five_subsystems_return_structured_evidence(tmp_path: Path) -> None:
    _, mon, maint, qc, inv, plan, _, sim, _, _ = _build_stack(tmp_path)
    inc = sim.inject_scenario_incident(1)
    snap = sim.snapshot(active_incident_id=inc.incident_id)

    m_out = mon.inspect(snap, AssemblyLineId.LINE_1)
    pm_out = maint.inspect(snap, AssemblyLineId.LINE_1)
    qc_out = qc.inspect(snap, AssemblyLineId.LINE_1)
    inv_out = inv.inspect(snap, AssemblyLineId.LINE_1)
    pp_out = plan.inspect(snap, AssemblyLineId.LINE_1)

    assert m_out.severity == "WARNING"
    assert "RISING" in m_out.trend_direction
    assert pm_out.line_id == AssemblyLineId.LINE_1
    assert qc_out.yield_pct > 90.0
    assert inv_out.available_quantity >= 1
    assert "ISOLATE_AND_REDISTRIBUTE" in pp_out.action_tradeoffs


def test_learning_progression_changes_incident4_recommendation(tmp_path: Path) -> None:
    hs, _, _, _, _, _, _, sim, exe, ref = _build_stack(tmp_path)

    # Incident 1 -> 70% derate -> delayed scrap
    inc1 = sim.inject_scenario_incident(1)
    rec1 = exe.analyze_and_propose(inc1, sim.snapshot(), stateless=False)
    assert rec1.recommended_action == ActionType.DERATE_70
    out1 = sim.apply_action(inc1, rec1.recommended_action)
    eval1 = ref.evaluate_and_learn(inc1, rec1, out1)
    assert eval1.retained_in_hindsight is True
    assert "scrap" in eval1.revised_lesson.lower()

    # Incident 2 -> recalls 70% scrap -> tries 85% -> thermal rebound
    inc2 = sim.inject_scenario_incident(2)
    rec2 = exe.analyze_and_propose(inc2, sim.snapshot(), stateless=False)
    assert rec2.recommended_action == ActionType.DERATE_85
    assert len(rec2.recalled_memories) >= 1
    out2 = sim.apply_action(inc2, rec2.recommended_action)
    eval2 = ref.evaluate_and_learn(inc2, rec2, out2)
    assert eval2.outcome_classification == "FAILURE"

    # Incident 3 -> controlled shutdown (human approval required)
    inc3 = sim.inject_scenario_incident(3)
    rec3 = exe.analyze_and_propose(inc3, sim.snapshot(), stateless=False, human_approved=True)
    assert rec3.recommended_action == ActionType.CONTROLLED_SHUTDOWN
    assert rec3.safety_validation.requires_human_approval is True
    out3 = sim.apply_action(inc3, rec3.recommended_action)
    eval3 = ref.evaluate_and_learn(inc3, rec3, out3)
    assert "redistribute" in eval3.revised_lesson.lower()

    # Incident 4 -> Stateless baseline vs Memory-enabled FactorySight
    inc4 = sim.inject_scenario_incident(4)
    snap4 = sim.snapshot()
    stateless_rec = exe.analyze_and_propose(inc4, snap4, stateless=True)
    memory_rec = exe.analyze_and_propose(inc4, snap4, stateless=False, human_approved=True)

    assert stateless_rec.recalled_memories == []
    assert stateless_rec.recommended_action == ActionType.DERATE_70
    assert memory_rec.recommended_action == ActionType.ISOLATE_AND_REDISTRIBUTE
    assert memory_rec.redistribute_to_lines == {"LINE_2": 50.0, "LINE_3": 50.0}
    assert len(memory_rec.recalled_memories) >= 3

    out4 = sim.apply_action(inc4, memory_rec.recommended_action, memory_rec.redistribute_to_lines)
    assert out4.post_total_throughput_uph == 330.0
    assert out4.post_scrap_rate_pct <= 0.5
    assert len(hs.activity_log) >= 9


def test_hard_safety_limits_and_stale_sensors(tmp_path: Path) -> None:
    _, mon, _, _, _, _, val, sim, exe, _ = _build_stack(tmp_path)

    # Stale sensor flag must be caught and never allow blind MAINTAIN
    inc_stale = sim.inject_scenario_incident(1, inject_stale=True)
    snap_stale = sim.snapshot()
    m_out = mon.inspect(snap_stale, AssemblyLineId.LINE_1)
    assert m_out.data_missing is True
    assert any("STALE_TELEMETRY" in f for f in m_out.data_quality_flags)

    res_blocked = val.validate(
        action=ActionType.MAINTAIN,
        target_line=AssemblyLineId.LINE_1,
        target_speed_pct=100.0,
        redistribute_to_lines={},
        factory_state=snap_stale,
    )
    assert res_blocked.approved is False
    assert len(res_blocked.hard_limit_violations) >= 1

    # Overload redistribution above 62% cap must be blocked
    inc = sim.inject_scenario_incident(4)
    snap = sim.snapshot()
    overload_res = val.validate(
        action=ActionType.ISOLATE_AND_REDISTRIBUTE,
        target_line=AssemblyLineId.LINE_1,
        target_speed_pct=0.0,
        redistribute_to_lines={"LINE_2": 80.0, "LINE_3": 20.0},
        factory_state=snap,
        human_approved=True,
    )
    assert overload_res.approved is False

    rec_stale = exe.analyze_and_propose(inc_stale, snap_stale, stateless=False)
    assert rec_stale.recommended_action == ActionType.CONTROLLED_SHUTDOWN


def test_failed_hindsight_recall_never_fabricates_memories(tmp_path: Path) -> None:
    hs, _, _, _, _, _, _, sim, exe, _ = _build_stack(tmp_path)
    hs.simulate_outage = True

    inc = sim.inject_scenario_incident(2)
    rec = exe.analyze_and_propose(inc, sim.snapshot(), stateless=False)
    assert rec.recalled_memories == []
    assert any(a.operation == "ERROR" for a in hs.activity_log)


def test_fastapi_endpoints_human_approval_and_comparison(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    orchestrator.hindsight = HindsightService(
        mode="local_sandbox", sandbox_path=tmp_path / "api_mem.json"
    )
    orchestrator.executor.hindsight = orchestrator.hindsight
    orchestrator.reflector.hindsight = orchestrator.hindsight
    orchestrator.executor._groq_client = None

    client = TestClient(app)
    res_reset = client.post("/api/reset")
    assert res_reset.status_code == 200

    # Steps 1 and 2 run automatically
    s1 = client.post("/api/scenario/step/1").json()
    assert s1["status"] == "COMPLETED"
    s2 = client.post("/api/scenario/step/2").json()
    assert s2["status"] == "COMPLETED"

    # Step 3 requires human approval before execution
    s3 = client.post("/api/scenario/step/3").json()
    assert s3["status"] == "AWAITING_HUMAN_APPROVAL"
    inc3_id = s3["record"]["incident"]["incident_id"]
    approved = client.post(f"/api/incidents/{inc3_id}/approve", json={"approved": True}).json()
    assert approved["status"] == "COMPLETED"

    # Step 4 includes stateless_comparison side-by-side
    s4 = client.post("/api/scenario/step/4?auto_approve=true").json()
    assert s4["status"] == "COMPLETED"
    assert s4["record"]["recommendation"]["recommended_action"] == "ISOLATE_AND_REDISTRIBUTE"
    assert s4["record"]["stateless_comparison"]["recommended_action"] == "DERATE_70"

    # Seed past shift + repeat fault shows immediate recall without manual steps 1-3
    seeded = client.post("/api/scenario/seed").json()
    assert len(seeded["incidents"]) == 3
    rep = client.post("/api/scenario/repeat?auto_approve=true").json()
    assert rep["record"]["recommendation"]["recommended_action"] == "ISOLATE_AND_REDISTRIBUTE"
    assert len(rep["record"]["recommendation"]["recalled_memories"]) >= 3

