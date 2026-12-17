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
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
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


def test_reflector_uses_actual_outcomes_not_hardcoded_incident_strings(tmp_path: Path) -> None:
    from backend.schemas import IncidentInput, OutcomeSnapshot

    hs, _, _, _, _, _, _, sim, exe, ref = _build_stack(tmp_path)
    inc = IncidentInput(
        incident_id="INC-999",
        line_id=AssemblyLineId.LINE_1,
        shift="SHIFT_Z",
        title="Custom Thermal Drift",
        description="Custom incident checking dynamic metric-driven reflection.",
    )
    sim.inject_scenario_incident(1)
    rec = exe.analyze_and_propose(inc, sim.snapshot(), stateless=False)

    clean_outcome = OutcomeSnapshot(
        incident_id="INC-999",
        action_applied=ActionType.DERATE_70,
        immediate_summary="Cooled cleanly without defect spike.",
        delayed_summary="2h later quality remained nominal at 0.50%.",
        post_line1_temp_c=76.5,
        post_line1_vibration_mms=4.2,
        post_total_throughput_uph=324.0,
        post_scrap_rate_pct=0.50,
        downtime_minutes=0,
        maintenance_diagnosis="Cooling stabilized cleanly.",
    )
    eval_clean = ref.evaluate_and_learn(inc, rec, clean_outcome)
    assert eval_clean.outcome_classification == "SUCCESS"
    assert "INC-999" in eval_clean.revised_lesson
    assert "Incident-1" not in eval_clean.revised_lesson

    scrap_outcome = clean_outcome.model_copy(
        update={
            "post_scrap_rate_pct": 4.2,
            "delayed_summary": "Scrap elevated to 4.2% after 2h.",
        }
    )
    eval_scrap = ref.evaluate_and_learn(inc, rec, scrap_outcome)
    assert eval_scrap.outcome_classification == "MIXED"
    assert "INC-999" in eval_scrap.revised_lesson
    assert "4.20%" in eval_scrap.revised_lesson
    assert len(hs.activity_log) >= 2


def test_cloud_recall_mapping_symptom_query_and_reflect_synthesis(tmp_path: Path) -> None:
    from types import SimpleNamespace

    captured_queries = []

    class FakeCloudClient:
        def create_bank(self, **kwargs):
            return None

        def retain(self, **kwargs):
            return None

        def recall(self, **kwargs):
            captured_queries.append(kwargs["query"])
            return SimpleNamespace(
                results=[
                    SimpleNamespace(
                        id="cloud-mem-1",
                        text="Incident-1 DERATE_70 cooled temp but spiked scrap.",
                        type="experience",
                        context="FactorySight Reflector evaluation for Incident-1",
                        tags=["line_1", "quality_scrap"],
                        metadata={
                            "incident_id": "Incident-1",
                            "revised_lesson": "70% derating caused delayed scrap spike.",
                        },
                        scores=SimpleNamespace(final=0.88, semantic=0.84, keyword=0.71, reranker=0.88),
                    )
                ]
            )

        def reflect(self, **kwargs):
            return SimpleNamespace(
                text="Synthesis: prior 85% derating caused rebound; prior shutdown dropped output to 240 units/hr so redistribute."
            )

        def delete_bank(self, **kwargs):
            return None

    hs, mon, maint, qc, inv, plan, val, sim, exe, ref = _build_stack(tmp_path)
    # Verify sandbox filters out zero-overlap unrelated records
    hs.retain("completely unrelated cafeteria menu", "cafeteria", "MISC-1", tags=["lunch"])
    unrelated_mems, _ = hs.recall("LINE_1 spindle bearing vibration overheating", incident_id="INC-CHECK")
    assert unrelated_mems == []

    # Switch to fake cloud client to verify metadata + real score extraction + reflect_synthesis flow
    hs.mode = "cloud"
    hs.api_key = "fake-test-key"
    hs._client = FakeCloudClient()

    inc = sim.inject_scenario_incident(2)
    rec = exe.analyze_and_propose(inc, sim.snapshot(), stateless=False)
    assert len(captured_queries) == 1
    assert "derate 70%" not in captured_queries[0].lower()
    assert "redistribut" not in captured_queries[0].lower()
    assert rec.recalled_memories[0].incident_id == "Incident-1"
    assert rec.recalled_memories[0].relevance_score == 0.88
    assert rec.recalled_memories[0].lesson == "70% derating caused delayed scrap spike."
    assert rec.reflect_synthesis is not None
    assert "240 units/hr" in rec.reflect_synthesis
    assert any("REFLECT synthesis incorporated" in step["step"] for step in rec.agent_trace)

    # Stateless must not receive recalled memories or reflect_synthesis
    stateless_rec = exe.analyze_and_propose(inc, sim.snapshot(), stateless=True)
    assert stateless_rec.recalled_memories == []
    assert stateless_rec.reflect_synthesis is None


def test_p0_approval_safety_rejection_hold_409_and_separated_resets(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    orchestrator.hindsight = HindsightService(
        mode="local_sandbox", sandbox_path=tmp_path / "p0_mem.json"
    )
    orchestrator.executor.hindsight = orchestrator.hindsight
    orchestrator.reflector.hindsight = orchestrator.hindsight
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        assert client.post("/api/memory/reset").status_code == 200

        # Run Step 1 & Step 2
        assert client.post("/api/scenario/step/1").json()["status"] == "COMPLETED"
        assert client.post("/api/scenario/step/2").json()["status"] == "COMPLETED"

        # Step 3 requires human approval -> safety_validation.approved must be False until approved
        s3 = client.post("/api/scenario/step/3").json()
        assert s3["status"] == "AWAITING_HUMAN_APPROVAL"
        sv3 = s3["record"]["recommendation"]["safety_validation"]
        assert sv3["requires_human_approval"] is True
        assert sv3["human_approved"] is None
        assert sv3["approved"] is False

        # Attempting to trigger Step 4 while Step 3 is pending must return HTTP 409 Conflict
        conflict_res = client.post("/api/scenario/step/4")
        assert conflict_res.status_code == 409

        # Rejecting Step 3 must engage SAFE_HOLD safely and retain reflection
        inc3_id = s3["record"]["incident"]["incident_id"]
        rej = client.post(f"/api/incidents/{inc3_id}/approve", json={"approved": False}).json()
        assert rej["status"] == "REJECTED_SAFE_HOLD"
        assert rej["record"]["outcome"]["action_applied"] == "SAFE_HOLD"
        assert rej["record"]["outcome"]["post_line1_temp_c"] <= 50.0
        assert rej["record"]["reflection"]["retained_in_hindsight"] is True
        assert rej["state"]["factory_state"]["lines"]["LINE_1"]["status"] == "SHUTDOWN"
        assert rej["state"]["factory_state"]["pending_approval_incident_id"] is None

        # POST /api/reset resets shift telemetry/incidents WITHOUT deleting persisted Hindsight memories
        shift_reset = client.post("/api/reset").json()
        assert shift_reset["incidents"] == []
        assert shift_reset["memory_bank_count"] >= 3
        assert shift_reset["latest_reflect_synthesis"] is not None

        # POST /api/memory/reset explicitly wipes persistent memories and synthesis
        mem_reset = client.post("/api/memory/reset").json()
        assert mem_reset["memory_bank_count"] == 0
        assert mem_reset["latest_reflect_synthesis"] is None


def test_p1_aiohttp_session_cleanup_on_close(tmp_path: Path, monkeypatch) -> None:
    import backend.memory.hindsight_service as hs_mod

    closed_called = []

    class FakeAsyncHindsight:
        def __init__(self, base_url: str, api_key: str) -> None:
            pass

        async def acreate_bank(self, **kwargs):
            return None

        async def aclose(self):
            closed_called.append(True)

    monkeypatch.setattr(hs_mod, "Hindsight", FakeAsyncHindsight)
    hs = HindsightService(
        bank_id="test-close-bank",
        base_url="https://example.invalid",
        api_key="dummy-key",
        mode="cloud",
        sandbox_path=tmp_path / "unused.json",
    )
    assert hs._cloud_loop is not None
    assert hs._cloud_thread is not None and hs._cloud_thread.is_alive()

    hs.close()
    assert closed_called == [True]
    assert hs._closed is True
    assert hs._cloud_loop is None


def test_p1_stale_telemetry_blocks_derate_70_and_derate_85(tmp_path: Path) -> None:
    _, _, _, _, _, _, val, sim, exe, _ = _build_stack(tmp_path)
    inc_stale = sim.inject_scenario_incident(1, inject_stale=True)
    snap_stale = sim.snapshot()

    for unsafe_action in (ActionType.MAINTAIN, ActionType.DERATE_70, ActionType.DERATE_85):
        res = val.validate(
            action=unsafe_action,
            target_line=AssemblyLineId.LINE_1,
            target_speed_pct=70.0,
            redistribute_to_lines={},
            factory_state=snap_stale,
        )
        assert res.approved is False
        assert any("stale" in v.lower() for v in res.hard_limit_violations)

    # Even if forced, controlled shutdown on stale data stays valid when human approves
    ok = val.validate(
        action=ActionType.CONTROLLED_SHUTDOWN,
        target_line=AssemblyLineId.LINE_1,
        target_speed_pct=0.0,
        redistribute_to_lines={},
        factory_state=snap_stale,
        human_approved=True,
    )
    assert ok.approved is True
    rec = exe.analyze_and_propose(inc_stale, snap_stale, stateless=False)
    assert rec.recommended_action == ActionType.CONTROLLED_SHUTDOWN


def test_p1_hindsight_unavailable_lowers_confidence_and_adds_uncertainty(tmp_path: Path) -> None:
    hs, _, _, _, _, _, _, sim, exe, _ = _build_stack(tmp_path)
    hs.simulate_outage = True

    inc = sim.inject_scenario_incident(2)
    rec = exe.analyze_and_propose(inc, sim.snapshot(), stateless=False)
    assert rec.hindsight_status == "UNAVAILABLE"
    assert rec.confidence <= 0.58
    assert rec.reflect_synthesis is None
    assert any("UNAVAILABLE" in note for note in rec.uncertainty_notes)


def test_p1_outage_state_synced_and_provider_labels(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    orchestrator.hindsight = HindsightService(
        mode="local_sandbox", sandbox_path=tmp_path / "p1_sync_mem.json"
    )
    orchestrator.executor.hindsight = orchestrator.hindsight
    orchestrator.reflector.hindsight = orchestrator.hindsight
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        client.post("/api/memory/reset")

        assert client.post("/api/hindsight/outage", json={"enabled": True}).status_code == 200
        state_on = client.get("/api/state").json()
        assert state_on["simulate_outage"] is True
        assert state_on["hindsight_mode"] == "UNAVAILABLE"

        assert client.post("/api/hindsight/outage", json={"enabled": False}).status_code == 200
        state_off = client.get("/api/state").json()
        assert state_off["simulate_outage"] is False

        # Confirm explicit deterministic provider labels when LLM is off (never claiming Groq)
        s1 = client.post("/api/scenario/step/1").json()
        assert s1["record"]["recommendation"]["llm_provider"] == "deterministic-engine"
        assert s1["record"]["reflection"]["llm_provider"] == "deterministic-evaluator"


def test_p1_inventory_zero_stock_defers_repair_without_faking_swap(tmp_path: Path) -> None:
    _, _, _, _, inv, _, _, sim, _, _ = _build_stack(tmp_path)
    inv.stock["BRG-PRO-442"]["quantity"] = 0

    inc3 = sim.inject_scenario_incident(3)
    out3 = sim.apply_action(inc3, ActionType.CONTROLLED_SHUTDOWN)
    assert out3.parts_consumed == []
    assert "out of stock" in out3.maintenance_diagnosis.lower()
    assert sim.lines[AssemblyLineId.LINE_1].status.value == "SHUTDOWN"
    assert sim.lines[AssemblyLineId.LINE_1].telemetry.active_component_lot == "LOT-HYD-2026-B4"

    inc4 = sim.inject_scenario_incident(4)
    out4 = sim.apply_action(inc4, ActionType.ISOLATE_AND_REDISTRIBUTE, {"LINE_2": 50.0, "LINE_3": 50.0})
    assert out4.parts_consumed == []
    assert "out of stock" in out4.maintenance_diagnosis.lower()


def test_inventory_consistency_and_depletion_to_zero_defers_repairs(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    orchestrator.hindsight = HindsightService(
        mode="local_sandbox", sandbox_path=tmp_path / "inv_mem.json"
    )
    orchestrator.executor.hindsight = orchestrator.hindsight
    orchestrator.reflector.hindsight = orchestrator.hindsight
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        client.post("/api/memory/reset")
        assert client.post("/api/scenario/step/1").json()["status"] == "COMPLETED"
        assert client.post("/api/scenario/step/2").json()["status"] == "COMPLETED"

        # Step 3 uses BRG-PRO-442 (4 -> 3)
        s3 = client.post("/api/scenario/step/3").json()
        assert s3["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["required_part_id"] == "BRG-PRO-442"
        assert s3["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["available_quantity"] == 4
        client.post(f"/api/incidents/{s3['record']['incident']['incident_id']}/approve", json={"approved": True})

        # Step 4 (Incident-4): sees 3 left -> consumes 1 -> 2 left
        s4 = client.post("/api/scenario/step/4?auto_approve=true").json()
        assert s4["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["required_part_id"] == "BRG-PRO-442"
        assert s4["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["available_quantity"] == 3
        assert orchestrator.inventory.stock["BRG-PRO-442"]["quantity"] == 2

        # Repeat Fault #1 (Incident-5): sees 2 left -> consumes 1 -> 1 left
        r5 = client.post("/api/scenario/repeat?auto_approve=true").json()
        assert r5["record"]["incident"]["incident_id"] == "Incident-5"
        assert r5["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["required_part_id"] == "BRG-PRO-442"
        assert r5["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["available_quantity"] == 2
        assert orchestrator.inventory.stock["BRG-PRO-442"]["quantity"] == 1

        # Repeat Fault #2 (Incident-6): sees 1 left -> consumes 1 -> 0 left
        r6 = client.post("/api/scenario/repeat?auto_approve=true").json()
        assert r6["record"]["incident"]["incident_id"] == "Incident-6"
        assert r6["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["available_quantity"] == 1
        assert orchestrator.inventory.stock["BRG-PRO-442"]["quantity"] == 0

        # Repeat Fault #3 (Incident-7) at Stock 0: must report 0 stock and defer repair without consuming parts
        r7 = client.post("/api/scenario/repeat?auto_approve=true").json()
        assert r7["record"]["incident"]["incident_id"] == "Incident-7"
        assert r7["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["required_part_id"] == "BRG-PRO-442"
        assert r7["record"]["recommendation"]["subsystem_bundle"]["inventory_management"]["available_quantity"] == 0
        assert r7["record"]["outcome"]["parts_consumed"] == []
        assert "out of stock" in r7["record"]["outcome"]["maintenance_diagnosis"].lower()
        assert orchestrator.inventory.stock["BRG-PRO-442"]["quantity"] == 0


def test_repeat_fault_sequential_ids_and_exact_pending_approval_and_rejection(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    orchestrator.hindsight = HindsightService(
        mode="local_sandbox", sandbox_path=tmp_path / "repeat_mem.json"
    )
    orchestrator.executor.hindsight = orchestrator.hindsight
    orchestrator.reflector.hindsight = orchestrator.hindsight
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        client.post("/api/memory/reset")
        for step in (1, 2, 3, 4):
            client.post(f"/api/scenario/step/{step}?auto_approve=true")

        # Repeat Fault -> Incident-5 (await approval), test mismatched incident ID 409, then reject -> SAFE_HOLD
        r5 = client.post("/api/scenario/repeat").json()
        assert r5["status"] == "AWAITING_HUMAN_APPROVAL"
        assert r5["record"]["incident"]["incident_id"] == "Incident-5"
        wrong_id = client.post("/api/incidents/Incident-4/approve", json={"approved": True})
        assert wrong_id.status_code == 409

        r5_rej = client.post("/api/incidents/Incident-5/approve", json={"approved": False}).json()
        assert r5_rej["status"] == "REJECTED_SAFE_HOLD"
        assert r5_rej["record"]["outcome"]["action_applied"] == "SAFE_HOLD"

        # Repeat Fault -> Incident-6 (await approval) -> approve exact pending Incident-6
        r6 = client.post("/api/scenario/repeat").json()
        assert r6["status"] == "AWAITING_HUMAN_APPROVAL"
        assert r6["record"]["incident"]["incident_id"] == "Incident-6"
        r6_app = client.post("/api/incidents/Incident-6/approve", json={"approved": True}).json()
        assert r6_app["status"] == "COMPLETED"
        assert r6_app["record"]["outcome"] is not None
        assert r6_app["record"]["reflection"] is not None

        # Verify all incident IDs in state are strictly unique
        ids = [rec["incident"]["incident_id"] for rec in r6_app["state"]["incidents"]]
        assert len(ids) == len(set(ids)) == 6


def test_p1_fastapi_lifespan_closes_hindsight_without_warnings(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    closed_calls = []
    hs = HindsightService(mode="local_sandbox", sandbox_path=tmp_path / "life_mem.json")
    orig_close = hs.close

    def tracked_close():
        closed_calls.append(True)
        orig_close()

    hs.close = tracked_close  # type: ignore[method-assign]
    orchestrator.hindsight = hs
    orchestrator.executor.hindsight = hs
    orchestrator.reflector.hindsight = hs

    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
    assert closed_calls == [True]


def test_p2_stateless_counterfactual_outcome_and_isolation(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator
    from backend.schemas import ActionType

    hs = HindsightService(mode="local_sandbox", sandbox_path=tmp_path / "p2_cf_mem.json")
    orchestrator.hindsight = hs
    orchestrator.executor.hindsight = hs
    orchestrator.reflector.hindsight = hs
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        client.post("/api/memory/reset")
        for step in (1, 2, 3):
            assert client.post(f"/api/scenario/step/{step}?auto_approve=true").status_code == 200

        r4 = client.post("/api/scenario/step/4?auto_approve=true")
        assert r4.status_code == 200
        payload = r4.json()
        rec = payload["record"]

        assert rec["outcome"] is not None
        assert rec["stateless_comparison"] is not None
        assert rec["stateless_outcome"] is not None
        for key in (
            "post_line1_temp_c",
            "post_line1_vibration_mms",
            "post_total_throughput_uph",
            "post_scrap_rate_pct",
            "downtime_minutes",
        ):
            assert key in rec["stateless_outcome"]
            assert key in rec["outcome"]

        # Verify simulate_counterfactual leaves live simulator & stock untouched
        from backend.schemas import IncidentInput
        stock_before = orchestrator.inventory.stock["BRG-PRO-442"]["quantity"]
        temp_before = orchestrator.simulator.lines["LINE_1"].telemetry.temperature_c
        snap_now = orchestrator.simulator.snapshot()
        sim_out = orchestrator.simulator.simulate_counterfactual(
            snap_now,
            IncidentInput(**rec["incident"]),
            ActionType.ISOLATE_AND_REDISTRIBUTE,
            {"LINE_2": 100, "LINE_3": 90},
        )
        assert sim_out.action_applied == ActionType.ISOLATE_AND_REDISTRIBUTE
        assert orchestrator.inventory.stock["BRG-PRO-442"]["quantity"] == stock_before
        assert orchestrator.simulator.lines["LINE_1"].telemetry.temperature_c == temp_before


def test_p2_line_names_and_subsystem_evidence_consistent(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from backend.app import app, orchestrator

    hs = HindsightService(mode="local_sandbox", sandbox_path=tmp_path / "p2_lines_mem.json")
    orchestrator.hindsight = hs
    orchestrator.executor.hindsight = hs
    orchestrator.reflector.hindsight = hs
    orchestrator.executor._groq_client = None
    orchestrator.reflector._groq_client = None

    with TestClient(app) as client:
        client.post("/api/memory/reset")
        r1 = client.post("/api/scenario/step/1")
        assert r1.status_code == 200
        body = r1.json()
        lines = body["state"]["factory_state"]["lines"]

        assert "Main Assembly (Spindle)" in lines["LINE_1"]["name"]
        assert "Backup Line A (Drive)" in lines["LINE_2"]["name"]
        assert "Backup Line B (Packaging)" in lines["LINE_3"]["name"]

        bundle = body["record"]["recommendation"]["subsystem_bundle"]
        assert "evidence_status" in bundle["machine_monitoring"]
        assert "thresholds_crossed_or_approached" in bundle["machine_monitoring"]
        assert "supporting_evidence" in bundle["predictive_maintenance"]
        assert "recommended_inspection" in bundle["predictive_maintenance"]
        assert "rework_rate_pct" in bundle["quality_control"]
        assert "scrap_units_last_hour" in bundle["quality_control"]
        assert "affected_batch_ids" in bundle["quality_control"]
        assert "lead_time_hours" in bundle["inventory_management"]
        assert "batch_reliability_notes" in bundle["inventory_management"]
        assert "action_tradeoffs" in bundle["production_planning"]
        assert "estimated_recovery_minutes" in bundle["production_planning"]
        assert "safety_precedence_note" in bundle["production_planning"]





