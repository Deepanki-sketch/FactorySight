# FactorySight — Consequence-Aware Industrial Decision Intelligence

> **Hack with Hyderabad 4.0 | Devnovate × Hindsight**  
> **Repository:** `https://github.com/kafikhan-altt/FactorySight.git`

FactorySight is an interactive 3D industrial decision-intelligence prototype built on the **FactoryMind** architecture: **Executor + Reflector + one shared Hindsight Memory Bank**, coordinating **five mandatory industrial subsystems** across **three simulated assembly lines**.

## Core Question & Learning Loop

> **Decision → Actual Cross-Functional Consequence → Reflection → Persistent Memory → Better-Informed Future Decision**

Rather than retraining LLM weights, FactorySight demonstrates **memory-based, outcome-driven operational learning**:
1. **Incident 1 (70% Speed Derate):** Line 1 cools down, but Quality Control detects a delayed `+3.3%` scrap spike after 2 hours. Reflector retains the mixed outcome.
2. **Incident 2 (85% Speed Derate):** Executor recalls Incident 1's quality penalty and tests 85% speed. Temperature rebounds toward the safety threshold under rising vibration. Reflector records a conditional lesson.
3. **Incident 3 (Controlled Shutdown — Human Approval Gate):** Line 1 escalates near safety limits. Executor recalls Incidents 1 & 2 and recommends Controlled Shutdown. Line 1 stops safely and replaces bearing lot `LOT-HYD-2026-B4`, but unbuffered stoppage drops total output to `240/360 UPH`. Reflector retains the cross-line capacity lesson.
4. **Incident 4 (Stateless Baseline vs. FactorySight):** On a comparable escalation:
   * **Stateless Baseline (no Hindsight):** Repeats a naive `DERATE_70`.
   * **FactorySight (Hindsight-enabled):** Recalls Incidents 1–3 and executes **`ISOLATE_AND_REDISTRIBUTE`**, isolating Line 1 while dynamically balancing load 50/50 across Lines 2 & 3 (`330/360 UPH`, `0.40%` scrap).

---

## Architecture

### Runtime AI Agents
* **Executor (`backend/agents/executor.py`):** Queries Hindsight (`recall`), orchestrates all 5 subsystems, synthesizes recommendations (Groq `openai/gpt-oss-120b` / `qwen/qwen3-32b` with strict JSON validation + deterministic fallback), and passes actions through `ActionValidator`.
* **Reflector (`backend/agents/reflector.py`):** Compares expected vs. actual outcomes across all 5 domains, separates confirmed facts from hypotheses, identifies delayed side effects, and stores structured lessons via Hindsight (`retain` & `reflect`).

### Five Mandatory Industrial Subsystems (`backend/subsystems/`)
1. **Machine Monitoring** (`machine_monitoring.py`) — multi-line telemetry, trend detection, sensor-health & stale/missing data flags.
2. **Predictive Maintenance** (`predictive_maintenance.py`) — fault hypotheses, bearing wear & service logs, confirmed diagnoses.
3. **Quality Control** (`quality_control.py`) — defect/scrap/rework/yield metrics, before/after comparison, delayed quality effects.
4. **Inventory Management** (`inventory_management.py`) — spare parts, supplier/lot provenance, substitute selection, consumption tracking.
5. **Production Planning** (`production_planning.py`) — multi-line throughput, spare capacity on Lines 2 & 3, downtime & order trade-offs.

### Safety & Reliability (`backend/safety_validator.py`)
* Hard thermal/vibration interlocks, stale-sensor checks, and per-line redistribution caps (`<= 62%` load share) are enforced **outside** both the LLM and Hindsight memory.
* High-impact actions (`CONTROLLED_SHUTDOWN`, `ISOLATE_AND_REDISTRIBUTE`) require explicit **operator approval**.
* Simulated Hindsight outages return zero memories and log an `ERROR` event rather than fabricating evidence.

---

## Quick Start

### 1. Configure Environment
Copy `.env.example` to `.env` and add your keys:
```powershell
Copy-Item .env.example .env
```
* **Hindsight Cloud:** Add `HINDSIGHT_API_KEY` (promo code `MEMHACK1218` for \$50 credits at `https://ui.hindsight.vectorize.io`). When `HINDSIGHT_API_KEY` is omitted and `HINDSIGHT_MODE=auto`, the app runs transparently in `LOCAL_SANDBOX_FALLBACK` mode for offline demos.
* **Groq LLM (optional):** Add `GROQ_API_KEY` to enable live LLM reasoning (`openai/gpt-oss-120b`); if omitted or unreachable, Executor falls back safely to the validated deterministic engine.

### 2. Install & Run Backend + Tests
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -v tests/test_factorysight.py
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --reload --port 8000
```

### 3. Run 3D Dashboard Frontend
```powershell
cd frontend
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Why Hindsight?
SQL stores structured telemetry and simulation state, while **Hindsight** serves as the persistent cognitive memory layer (`retain`, `recall`, `reflect`) connecting **decision + context + rationale + immediate/delayed cross-functional outcomes + conditional lessons** across incidents.
