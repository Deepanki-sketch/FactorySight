# FactoryMind (FactorySight) — Industrial Decision Intelligence with Hindsight Memory

Built for **Hack with Hyderabad 4.0 (Devnovate × Hindsight)**: an operational manufacturing intelligence platform where an **Executor** agent and a **Reflector** agent learn from plant incident consequences across five industrial subsystems using **Hindsight** persistent memory (`retain`, `recall`, `reflect`).

Repository: `https://github.com/Deepanki-sketch/FactorySight.git`

---

## Core Architecture

```
Live / Simulated Plant (Line 1 Main Assembly Spindle · Line 2 Backup Line A Drive · Line 3 Backup Line B Packaging)
   │
   ▼
5 Deterministic Industrial Subsystems
  1. Machine Monitoring       — thermal, vibration, pressure, load, stale-sensor detection
  2. Predictive Maintenance   — fault diagnosis, inspection guidance, repair history
  3. Quality Control          — defect rate, scrap units/hr, rework rate, affected batch IDs
  4. Inventory Management     — spare part stock, lot reliability notes, supplier lead time
  5. Production Planning      — plant throughput, backup line capacity, action trade-offs
   │
   ▼
Executor Agent ◄── recalls & reflects from ──► Shared Hindsight Memory Bank
   │                                                    ▲
   ▼                                                    │
Hard Safety Validator & Human-in-the-Loop Gate          │ (Retain lessons +
   │ (blocks high-impact actions without approval,      │  cross-domain
   │  blocks derating on stale telemetry, falls back    │  consequences)
   │  to SAFE_HOLD on rejection)                        │
   ▼                                                    │
Plant Execution & Delayed Consequence Observation ────► Reflector Agent
```

### Aligned Production Lines
- **`LINE_1` — Line 1 — Main Assembly (Spindle):** Primary assembly station with bearing telemetry (`BRG-PRO-442`) and thermal/vibration monitoring.
- **`LINE_2` — Line 2 — Backup Line A (Drive):** Parallel drive station with surge buffer capacity.
- **`LINE_3` — Line 3 — Backup Line B (Packaging):** Downstream packaging and inspection station tracking delayed quality & scrap effects.

---

## Key Features & Safety Design

- **Persistent Hindsight Memory (`retain` / `recall` / `reflect`):**
  - Connects to Hindsight Cloud via `hindsight-client` on a dedicated background event loop cleanly managed by FastAPI `lifespan` shutdown hooks (falling back to `local_sandbox` only if Cloud credentials are absent or outage simulation is active).
  - **Reset Shift** (`POST /api/reset`) resets factory telemetry, shift state, and spare parts stock while **preserving** Hindsight memories.
  - **Wipe Memory Bank** (`POST /api/memory/reset`) is an explicit, separate action for clearing memories.
- **Safety Interlocks & Human Governance:**
  - `ActionValidator` marks high-impact actions (`CONTROLLED_SHUTDOWN`, `ISOLATE_AND_REDISTRIBUTE`) as `approved=False, requires_human_approval=True` until an operator approves them (`POST /api/incidents/{incident_id}/approve`).
  - Operator rejection transitions the plant to an explicit **`SAFE_HOLD`** state with reduced speed/load rather than leaving machinery in an unmitigated critical state.
  - Triggering a new scenario while an incident awaits approval returns **HTTP 409 Conflict**.
  - **Stale Sensor mode** blocks `DERATE_70` / `DERATE_85` so missing/corrupt telemetry forces a conservative stop/hold.
  - **Zero Inventory handling** accurately checks spare parts (`BRG-PRO-442` / `BRG-HYD-440` consistency) before permitting bearing replacement; when stock hits `0`, repairs are deferred cleanly without fabricating stock consumption.
- **Stateless vs. Hindsight Counterfactual Comparison:**
  - Both Stateless AI (no memory) and FactorySight (with recalled Hindsight memories and `reflect_synthesis`) evaluate the **identical pre-incident `FactoryStateSnapshot`**.
  - After operator approval/outcome on Incident 4+, the backend runs `simulator.simulate_counterfactual(...)` in an isolated throwaway simulator to compare **Observed Plant Outcome** vs. **Counterfactual Simulation** across temperature, vibration, throughput, scrap rate, and downtime without mutating live plant state.

---

## Setup & Installation

### Prerequisites
- Python 3.11+ (tested on Python 3.15)
- Node.js 18+ and npm

### 1. Clone & Configure Environment
```bash
git clone https://github.com/Deepanki-sketch/FactorySight.git
cd FactorySight
```

Create a `.env` file in the project root (never commit `.env` or API secrets):
```env
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-120b
HINDSIGHT_API_KEY=your_hindsight_cloud_api_key_here
HINDSIGHT_BASE_URL=https://api.hindsight.vectorize.io
HINDSIGHT_BANK_ID=factorysight-hyderabad-bank
HINDSIGHT_PROVIDER=cloud
```

### 2. Backend Setup
```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
By default, Vite proxies `/api/*` to `http://127.0.0.1:8000` (override with `$env:VITE_API_TARGET="http://127.0.0.1:8001"` if running the backend on another port).

---

## Running Automated Verification

```bash
# Backend unit & integration tests (from repo root)
.\.venv\Scripts\python.exe -m pytest -v tests/test_factorysight.py

# Frontend TypeScript check
.\frontend\node_modules\.bin\tsc.cmd -p .\frontend\tsconfig.json --noEmit
```

---

## Demo Walkthrough

1. Open the browser at `http://127.0.0.1:5173`. Watch or skip the 6-stage Three.js cinematic intro covering **Line 1 (Spindle)**, **Line 2 (Drive)**, **Line 3 (Packaging)**, and the connected **Executor / Reflector / Hindsight** loop.
2. In **Operations Console**, run the 4-step scenario progression:
   - **1 · 1st Fault (New):** First bearing & overheating incident.
   - **2 · Delay / Lot Defect:** Delayed scrap consequences reveal lot `LOT-2026-04B` issue.
   - **3 · Derating Fails:** `DERATE_85` proves insufficient under recurring thermal load; Reflector revises the lesson.
   - **4 · Similar Fault + Compare:** Executor recalls prior failures and Reflector synthesis; approve the high-impact action in the **Human Safety Gate** and inspect **Proof of Learning: Stateless vs. Hindsight** alongside **Observed vs. Counterfactual Delta**.
3. Test **Repeat Fault** (sequential `Incident-5`, `Incident-6`, ...), operator **Reject -> SAFE_HOLD**, **Stale Sensor**, **Hindsight Outage**, and stock depletion down to `0`.

---

## Deterministic Fallback & Known Limitations

- **Groq Rate-Limit / Offline Fallback:** If `GROQ_API_KEY` is unset or Groq returns a rate-limit error (for example free-tier daily token limits on `openai/gpt-oss-120b`), the Executor and Reflector drop cleanly to rule-based deterministic engines (`deterministic-engine` / `deterministic-evaluator`). The UI explicitly surfaces active fallback badges (`Deterministic Fallback`) rather than mislabeling outputs as Groq reasoning.
- **Simulation Fidelity:** Machine telemetry, delayed defect propagation, and counterfactual outcomes are computed by an industrial physics/operations simulator (`backend/simulator.py`) rather than physical PLC/OPC-UA hardware.
- **Hindsight Cloud Latency & Persistence:** Cloud `retain` and `recall` depend on external network reachability to Hindsight Cloud; toggling **Hindsight Outage** simulates Cloud unavailability and surfaces the degraded state directly in Executor uncertainty notes and recommendation confidence.
