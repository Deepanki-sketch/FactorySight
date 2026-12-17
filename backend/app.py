"""FastAPI server orchestrating FactorySight (Simulator, 5 Subsystems, Executor, Reflector, Hindsight)."""

from __future__ import annotations

from contextlib import asynccontextmanager
import os
import re
from typing import Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backend.agents.executor import ExecutorAgent
from backend.agents.reflector import ReflectorAgent
from backend.config import settings
from backend.memory.hindsight_service import HindsightService
from backend.safety_validator import ActionValidator
from backend.schemas import IncidentRunRecord
from backend.simulator import FactorySimulator
from backend.subsystems import (
    InventoryManagementSubsystem,
    MachineMonitoringSubsystem,
    PredictiveMaintenanceSubsystem,
    ProductionPlanningSubsystem,
    QualityControlSubsystem,
)


class ApprovalRequest(BaseModel):
    approved: bool


class OutageToggleRequest(BaseModel):
    enabled: bool


class FactoryOrchestrator:
    """In-process coordinator binding Simulator, 5 Subsystems, Executor, Reflector, and Hindsight."""

    def __init__(self) -> None:
        self.hindsight = HindsightService()
        self.monitoring = MachineMonitoringSubsystem()
        self.maintenance = PredictiveMaintenanceSubsystem()
        self.quality = QualityControlSubsystem()
        self.inventory = InventoryManagementSubsystem()
        self.planning = ProductionPlanningSubsystem()
        self.validator = ActionValidator()
        self.simulator = FactorySimulator(
            maintenance=self.maintenance,
            quality=self.quality,
            inventory=self.inventory,
        )
        self.executor = ExecutorAgent(
            hindsight=self.hindsight,
            monitoring=self.monitoring,
            maintenance=self.maintenance,
            quality=self.quality,
            inventory=self.inventory,
            planning=self.planning,
            validator=self.validator,
        )
        self.reflector = ReflectorAgent(hindsight=self.hindsight, enable_llm=True)
        self.records: List[IncidentRunRecord] = []
        self.pending_incident_id: Optional[str] = None

    def reset_shift(self) -> Dict:
        """Reset plant telemetry and shift records WITHOUT deleting persistent Hindsight memories."""
        self.hindsight.reset_shift_state()
        self.records.clear()
        self.pending_incident_id = None
        self.hindsight.simulate_outage = False
        snap = self.simulator.reset()
        return self.get_dashboard_state(snap)

    def reset_memory_bank(self) -> Dict:
        """Explicitly wipe the Hindsight Memory Bank (Cloud + local sandbox) and shift records."""
        self.hindsight.reset_memory_bank()
        self.records.clear()
        self.pending_incident_id = None
        self.hindsight.simulate_outage = False
        snap = self.simulator.reset()
        return self.get_dashboard_state(snap)

    def get_dashboard_state(self, snapshot=None) -> Dict:
        snap = snapshot or self.simulator.snapshot(
            active_incident_id=self.records[-1].incident.incident_id if self.records else None,
            pending_approval_incident_id=self.pending_incident_id,
        )
        return {
            "hindsight_mode": self.hindsight.active_mode_label(),
            "hindsight_bank_id": self.hindsight.bank_id,
            "simulate_outage": self.hindsight.simulate_outage,
            "memory_bank_count": self.hindsight.persisted_memory_count(),
            "latest_reflect_synthesis": self.hindsight.latest_synthesis,
            "groq_configured": bool(settings.groq_api_key),
            "groq_model": settings.groq_model,
            "factory_state": snap.model_dump(),
            "incidents": [r.model_dump() for r in self.records],
            "hindsight_activity": [a.model_dump() for a in self.hindsight.activity_log],
        }

    def _next_incident_id(self, step: int) -> str:
        """Return Incident-{step} on first pass, incrementing sequentially if already recorded in this shift."""
        candidate = f"Incident-{step}"
        existing_ids = {r.incident.incident_id for r in self.records}
        if candidate not in existing_ids:
            return candidate
        nums = [
            int(m.group(1))
            for r in self.records
            for m in [re.match(r"^Incident-(\d+)$", r.incident.incident_id)]
            if m
        ]
        next_num = max(nums + [step]) + 1
        return f"Incident-{next_num}"

    def run_scenario_step(
        self,
        step: int,
        inject_stale: bool = False,
        auto_approve: bool = False,
    ) -> Dict:
        if self.pending_incident_id is not None:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"Incident {self.pending_incident_id} is awaiting human approval. "
                    "Approve or reject it before triggering another incident."
                ),
            )
        if step < 1 or step > 10:
            raise HTTPException(status_code=400, detail="Step must be between 1 and 10.")

        unique_id = self._next_incident_id(step)
        incident = self.simulator.inject_scenario_incident(
            step=step,
            inject_stale=inject_stale,
            incident_id_override=unique_id,
        )
        snap_before = self.simulator.snapshot(active_incident_id=incident.incident_id)

        recommendation = self.executor.analyze_and_propose(
            incident=incident,
            factory_state=snap_before,
            stateless=False,
            human_approved=True if auto_approve else None,
        )

        # For step >= 4, run Stateless Baseline + counterfactual simulation on exact pre-action snapshot
        stateless_cmp = None
        stateless_out = None
        if step >= 4:
            stateless_cmp = self.executor.analyze_and_propose(
                incident=incident,
                factory_state=snap_before,
                stateless=True,
                human_approved=True if auto_approve else None,
            )
            stateless_out = self.simulator.simulate_counterfactual(
                snapshot=snap_before,
                incident=incident,
                action=stateless_cmp.recommended_action,
                redistribute_to_lines=stateless_cmp.redistribute_to_lines,
            )

        record = IncidentRunRecord(
            incident=incident,
            recommendation=recommendation,
            stateless_comparison=stateless_cmp,
            stateless_outcome=stateless_out,
        )
        self.records.append(record)

        if recommendation.safety_validation.requires_human_approval and not auto_approve:
            self.pending_incident_id = incident.incident_id
            return {
                "status": "AWAITING_HUMAN_APPROVAL",
                "record": record.model_dump(),
                "state": self.get_dashboard_state(),
            }

        return self._execute_and_reflect(record)

    def resolve_approval(self, incident_id: str, approved: bool) -> Dict:
        if self.pending_incident_id is None:
            raise HTTPException(
                status_code=409,
                detail=f"No incident is currently awaiting approval (requested {incident_id}).",
            )
        if self.pending_incident_id != incident_id:
            raise HTTPException(
                status_code=409,
                detail=f"Pending approval is for {self.pending_incident_id}, not {incident_id}.",
            )
        target = next(
            (
                r
                for r in reversed(self.records)
                if r.incident.incident_id == incident_id and r.outcome is None
            ),
            None,
        )
        if target is None:
            raise HTTPException(status_code=404, detail=f"Pending incident {incident_id} not found.")

        target.recommendation.safety_validation.human_approved = approved
        if not approved:
            target.recommendation.safety_validation.approved = False
            target.recommendation.safety_validation.hard_limit_violations.append(
                "Operator rejected proposed high-impact action; engaged SAFE_HOLD."
            )
            outcome = self.simulator.apply_safe_hold(
                incident=target.incident,
                rejected_action=target.recommendation.recommended_action,
            )
            reflection = self.reflector.evaluate_and_learn(
                incident=target.incident,
                recommendation=target.recommendation,
                outcome=outcome,
            )
            target.outcome = outcome
            target.reflection = reflection
            self.pending_incident_id = None
            return {
                "status": "REJECTED_SAFE_HOLD",
                "record": target.model_dump(),
                "state": self.get_dashboard_state(),
            }

        target.recommendation.safety_validation.approved = True
        self.pending_incident_id = None
        return self._execute_and_reflect(target)

    def seed_past_shift(self) -> Dict:
        """Populate Hindsight with 3 completed prior incidents so immediate recall can be demonstrated."""
        self.reset_memory_bank()
        for step in (1, 2, 3):
            self.run_scenario_step(step=step, inject_stale=False, auto_approve=True)
        return self.get_dashboard_state()

    def repeat_fault(self, auto_approve: bool = False) -> Dict:
        """Trigger the next recurring Line 1 fault to demonstrate Hindsight recall in action."""
        next_step = min(4, len(self.records) + 1)
        return self.run_scenario_step(step=next_step, inject_stale=False, auto_approve=auto_approve)

    def _execute_and_reflect(self, record: IncidentRunRecord) -> Dict:
        outcome = self.simulator.apply_action(
            incident=record.incident,
            action=record.recommendation.recommended_action,
            redistribute_to_lines=record.recommendation.redistribute_to_lines,
        )
        reflection = self.reflector.evaluate_and_learn(
            incident=record.incident,
            recommendation=record.recommendation,
            outcome=outcome,
        )
        record.outcome = outcome
        record.reflection = reflection
        return {
            "status": "COMPLETED",
            "record": record.model_dump(),
            "state": self.get_dashboard_state(),
        }


orchestrator = FactoryOrchestrator()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        yield
    finally:
        orchestrator.hindsight.close()


app = FastAPI(
    title="FactorySight API",
    description="Consequence-Aware Industrial Decision Intelligence powered by Hindsight",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins_env = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
allowed_origins = [o.strip() for o in cors_origins_env.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.get("/api/health")
def health() -> Dict:
    return {
        "status": "ok",
        "project": "FactorySight",
        "hindsight_mode": orchestrator.hindsight.active_mode_label(),
        "hindsight_bank_id": orchestrator.hindsight.bank_id,
        "groq_configured": bool(settings.groq_api_key),
    }


@app.get("/api/state")
def get_state() -> Dict:
    return orchestrator.get_dashboard_state()


@app.post("/api/reset")
def reset_demo() -> Dict:
    return orchestrator.reset_shift()


@app.post("/api/memory/reset")
def reset_memory_bank() -> Dict:
    return orchestrator.reset_memory_bank()


@app.post("/api/scenario/seed")
def seed_past_shift() -> Dict:
    return orchestrator.seed_past_shift()


@app.post("/api/scenario/repeat")
def trigger_repeat_fault(auto_approve: bool = False) -> Dict:
    return orchestrator.repeat_fault(auto_approve=auto_approve)


@app.post("/api/scenario/step/{step}")
def trigger_scenario_step(
    step: int,
    inject_stale: bool = False,
    auto_approve: bool = False,
) -> Dict:
    return orchestrator.run_scenario_step(
        step=step,
        inject_stale=inject_stale,
        auto_approve=auto_approve,
    )


@app.post("/api/incidents/{incident_id}/approve")
def approve_incident(incident_id: str, body: ApprovalRequest) -> Dict:
    return orchestrator.resolve_approval(incident_id=incident_id, approved=body.approved)


@app.post("/api/hindsight/outage")
def set_hindsight_outage(body: OutageToggleRequest) -> Dict:
    orchestrator.hindsight.simulate_outage = body.enabled
    return {
        "simulate_outage": body.enabled,
        "hindsight_mode": orchestrator.hindsight.active_mode_label(),
    }
