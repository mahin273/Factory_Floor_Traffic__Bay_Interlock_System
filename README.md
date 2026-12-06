# Factory Floor Traffic & Bay Interlock System

Event-driven backend interlock engine and industrial operator console for managing narrow factory floor corridors and bay junctions (Junction A seeded by default, with arbitrary multi-junction and T-junction configurations supported dynamically).

---

## Operator Console Showcase

| Overview (`DES` vs `ACT` & Approach Queues) | Junction Monitor (Live Interlock & Queue State) |
|---|---|
| ![Overview](docs/screenshots/overview.png) | ![Junction Monitor](docs/screenshots/monitor.png) |
| **Operator Controls & PLC Simulation** | **Immutable Event History (`audit_log`)** |
| ![Operator Controls](docs/screenshots/controls.png) | ![Event History](docs/screenshots/history.png) |

---

## Quick Start

```bash
# 1. Start PostgreSQL 16
docker compose up -d db

# 2. Configure environment
cp .env.example .env

# 3. Install, migrate, and run backend (http://localhost:4000)
cd backend
npm install
npm run migrate
npm run dev

# 4. In another terminal, install and run frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

### Tests & Concurrent Stress Verification

```bash
# Backend unit, 10k-step invariant property, and real PostgreSQL integration tests
cd backend && npm test

# Frontend unit tests (safety guard, status mapping, stale connection logic)
cd frontend && npm test

# Standalone 6-request concurrent stress burst against running backend
cd backend && npm run stress
```

> Note: Ensure `traffic_test` database exists (`docker compose exec db createdb -U traffic traffic_test`) before running backend integration tests.

---

## 1. Architecture & Concurrency Strategy

### System Architecture

```mermaid
flowchart TD
  UI["Operator Console (frontend/src)"] -->|REST Commands and Telemetry| HTTP["Transport Layer (backend/src/http - Express 5 + Zod)"]
  Timers["TimerRuntime (Deadlines + 1 s Sweep)"] -->|TICK| Actor
  PLC["ControllerAdapter (PLC ACK / NACK)"] -->|CONTROLLER_ACK| Actor
  HTTP -->|Enqueue Intent or Event| Actor["Application Layer (JunctionActor Serial Mailbox)"]

  subgraph Tx ["Infrastructure Transaction (withTx - READ COMMITTED)"]
    Lock["SELECT ... FOR UPDATE + Idempotency"] --> Domain["Domain Engine (decide + Safety Invariants)"]
    Domain --> Persist["Optimistic Version Check + Audit Log"]
  end

  Actor --> Lock
  Persist <--> DB[("PostgreSQL (junctions, vehicles, telemetry_events, processed_commands, audit_log)")]
  Persist -- "After COMMIT (Persist-Before-Effect)" --> Effects["Post-Commit Side Effects"]
  Effects --> PLC
  Effects --> Timers
  Effects --> SSE["SseHub (SSE Stream - 5 s Heartbeat)"]
  SSE -->|Live Snapshots| UI
```

### Layer Separation

| Layer | Directory | Responsibilities |
|---|---|---|
| **Domain Engine** | `backend/src/domain` | Pure deterministic TypeScript state machine (`decide`, `issueBootProbe`, `recoverState`), sequence-marker queue derivation, phase scoring, and hard safety invariants. Zero Express, SQL, or timer I/O; time is injected via `now`. |
| **Application** | `backend/src/application` | `JunctionActor` (per-junction serial mailbox), `JunctionRegistry`, `TimerRuntime` (non-blocking deadlines + 1 s backstop sweep), and startup crash `recovery.ts`. |
| **Infrastructure** | `backend/src/infra` | PostgreSQL `pg` Pool + `withTx`, repositories (`junctionsRepo`, `vehiclesRepo`, `telemetryRepo`, `commandsRepo`, `auditRepo`), simulated PLC `ControllerAdapter`, `SseHub` (5 s heartbeat), and `Clock`. |
| **Transport** | `backend/src/http` | Express 5 routers, strict Zod validation schemas, standardized `{ code, message, issues? }` error middleware, and SSE streaming. |
| **Operator Console** | `frontend/src` | React + Vite + TypeScript + Tailwind v4 + shadcn/ui dark control-room console with real-time SSE + automatic polling fallback. |

### Hard Safety Invariants (Enforced in Code)

1. **No Conflicting Greens:** `assertSignalsSafe(cfg, signals)` checks before storing or emitting any `desired` signal set that at most one phase has any `GREEN` or non-`RED` signal. The frontend independently runs `detectConflictingGreens` on every snapshot.
2. **Mandatory Clearance Sequence:** `assertTransitionAllowed(prevStage, nextStage)` allows only `GREEN → YELLOW`, `YELLOW → ALL_RED`, and `ALL_RED → GREEN` (plus explicit `ALL_RED`/`YELLOW` safety probes during boot/recovery). Direct `GREEN → GREEN` or `GREEN → ALL_RED` transitions throw `SafetyInvariantError`.
3. **No Direct Signal Writes:** Command endpoints use Zod `.strict()` schemas accepting intents only (`MANUAL_GREEN_REQUEST`, `RETURN_TO_AUTOMATIC`), never raw signal states.
4. **Desired vs. Actual Separation:** `desired` is computed by the domain engine; `actual` is updated exclusively by `CONTROLLER_ACK`. Any divergence, `NACK`, `OFFLINE`, or `ACK_TIMEOUT` transitions the junction into `DEGRADED`.

### Concurrency Strategy

Two complementary serialization layers prevent race conditions under concurrent bursts:

1. **In-Process Actor Mailbox (`JunctionActor`):** Each junction has a serial promise chain (`enqueue`), ensuring telemetry events, operator commands, controller ACKs, and timer ticks for the same junction execute one at a time without DB lock pile-ups.
2. **PostgreSQL Row Lock + Optimistic Version Check (`withTx`):** Every actor message executes inside a single `READ COMMITTED` transaction:
   - `SELECT * FROM junctions WHERE id = $1 FOR UPDATE` serializes across processes.
   - Telemetry deduplication (`INSERT ... ON CONFLICT (event_id) DO NOTHING`) and per-vehicle sequence marker upserts run inside the lock.
   - Pure `decide()` computes the next state, persisted with `WHERE id = $1 AND version = $prevVersion`.
   - `audit_log` and `processed_commands` are written in the same transaction.
   - **Persist-before-effect:** Controller commands, timer arming, and SSE broadcasts run only after `COMMIT`.

**Production Hardening & Scaling Notes:**
- Run the application under a DB role with `REVOKE UPDATE, DELETE ON audit_log` (in addition to the DB trigger).
- `SseHub` and `TimerRuntime` are currently single-instance in-memory; horizontal scaling across multiple API replicas would distribute SSE via PostgreSQL `LISTEN/NOTIFY` and coordinate timers via a leader lease or `next_wake_at` DB polling.

---

## 2. Scheduling & State Machine

### Stage Cycle & Timer Anchoring

- Stage progression: `ALL_RED (2 s) → GREEN(p) → YELLOW (5 s) → ALL_RED (2 s) → GREEN(q)`.
- **Timers start on controller `ACK`, never on command send**, guaranteeing physical `YELLOW` (≥ 5 s) and `ALL_RED` (≥ 2 s) durations even when controller ACKs are delayed.
- `targetPhase` can be retargeted mid-clearance (`YELLOW` / `ALL_RED`) without interrupting the mandatory clearance sequence.
- Mode precedence: `DEGRADED > EMERGENCY > MANUAL > AUTOMATIC`.

### Deterministic Phase Scoring

For each candidate phase $P$ over queued vehicles $V$ (derived from `arrived_seq > cleared_seq` markers, never incremented/decremented counters):

$$\text{score}(P) = 2 \cdot |V| + \sum_{v \in V} w[\text{type}(v)] + 0.5 \cdot W_{\text{oldest}} + S$$

- **Weights:** `EMERGENCY = 1000`, `TRUCK = 8`, `FORKLIFT = 4`, `EMPLOYEE_VEHICLE = 2`.
- **$W_{\text{oldest}}$:** $\max(0, (\text{now} - \min t_{\text{arrived}}) / 1000)$ in seconds (from earliest queued `arrived_at`).
- **Starvation protection ($S$):** $+500$ if $W_{\text{oldest}} \ge 45\text{ s}$ (`starvationS`), else $0$.
- **Tie-breaker:** Highest score → earliest `oldest_arrived_at` → ascending `phase.id`.

Switch evaluation (only when `mode = AUTOMATIC`, `stage = GREEN`, `stageConfirmed = true`, and `elapsed >= minGreenS` (10 s)):
1. If best candidate phase has queue `0` → **stay**.
2. If active phase queue is `0` → **switch** (gap-out).
3. If `elapsed >= maxGreenS` (60 s) → **switch** (forced).
4. If best candidate is starving ($W_{\text{oldest}} \ge 45\text{ s}$) → **switch** (starvation override).
5. If `score(best) > 1.25 * score(active)` → **switch** (hysteresis prevents flapping).

### Emergency & Manual Override Policy

- **Conflicting operator commands:** Serialized by `JunctionActor` + `FOR UPDATE`; first committed operator acquires the manual lease (`expiresAt = now + durationSeconds * 1000`, default 60 s, max 300 s). Different operators receive `409 OVERRIDE_HELD`.
- **Emergency during `MANUAL`:** Emergency wins immediately. The active manual lease is cancelled (`MANUAL_PREEMPTED` audit logged) and the junction transitions safely (`YELLOW → ALL_RED → GREEN`) toward the emergency direction. Multiple conflicting emergencies are served in earliest-arrival order.
- **Manual expiration:** `TICK` past `expiresAt` logs `MANUAL_EXPIRED`, returns mode to `AUTOMATIC`, and restarts `minGreenS`.
- **Controller faults (`NACK`, `OFFLINE`, `STATE_DIVERGENCE`, 3 s `ACK_TIMEOUT`):** Enter `DEGRADED`, clear safely toward `ALL_RED`, ignore late ACKs (`LATE_ACK` updates `actual` while remaining `DEGRADED`), and require `RETURN_TO_AUTOMATIC` (`ALL_RED` probe) once controller connectivity is restored (`409 CONTROLLER_UNAVAILABLE` if `OFFLINE`).

---

## 3. Crash Recovery Protocol

All operational state lives in PostgreSQL (`junctions`, `vehicles`, `telemetry_events`, `processed_commands`, and append-only `audit_log` protected by `audit_no_mod` trigger against `UPDATE`/`DELETE`).

On server boot (`backend/src/application/recovery.ts`, executed before HTTP listens):
1. Load all persisted junction rows and acquire per-junction locks.
2. Append `SYSTEM_RECOVERED` to `audit_log`.
3. **Fresh boot** (`version === 0`, `stage === 'ALL_RED'`, `actual === null`, `pendingCommand === null`): issue initial `ALL_RED` boot probe → on ACK + 2 s, transition to `GREEN`.
4. **Mid-transition crash or uncertain physical state** (`pending_command !== null`, `stage !== 'GREEN'`, `!stage_confirmed`, or `actual !== desired`): never assume an in-flight `YELLOW` or `ALL_RED` completed. Enter `DEGRADED` (`RECOVERY_UNKNOWN_ACTUAL`), step safely toward `ALL_RED`, and send an `ALL_RED` probe.
5. **Clean steady `GREEN`** (`stage === 'GREEN'`, `stage_confirmed === true`, `pending_command === null`, `actual == desired`): resume `GREEN`, re-derive `EMERGENCY` from queued emergency vehicles in `vehicles`, expire any manual lease whose `expiresAt <= now`, and re-arm non-blocking timers.
6. Telemetry `event_id` primary keys and `processed_commands.command_id` primary keys survive restarts so client retries remain idempotent.

---

## 4. Assumptions / Questions / Requirement Issues

1. **Routing fields on telemetry:** Added required `junction_id` and `direction` to `POST /api/telemetry/events` so events route cleanly in a multi-junction engine.
2. **Sequence scope & tie rule:** `sequence_no` is scoped per `(junction_id, vehicle_id)`; equal `arrived_seq` and `cleared_seq` conservatively treats the vehicle as cleared (`arrived_seq > cleared_seq`).
3. **Clock source:** Wait time and starvation use server `received_at` (`now` epoch ms); client `timestamp` is stored in `telemetry_events.event_ts` for audit traceability.
4. **ACK-anchored clearance timers:** `YELLOW` (5 s) and `ALL_RED` (2 s) countdowns start on `CONTROLLER_ACK` so physical clearance is never shortened by PLC latency.
5. **Unreachable controller fail-safe:** When the controller is `OFFLINE`, `desired` transitions safely via `YELLOW` without assuming remote execution; physical fail-safe relies on the field controller's local watchdog until restored.
6. **Emergency vs. manual lease:** Emergency preemption cancels (rather than pauses/resumes) an active manual lease for operational simplicity.
7. **Emergency clearance floors:** Emergency skips `minGreenS` wait on the current `GREEN` phase but never shortens `YELLOW` (5 s) or `ALL_RED` (2 s).
8. **Mutually conflicting phases:** Phases are modeled as mutually conflicting sets over `NORTH | SOUTH | EAST | WEST` (subset allowed for T-junctions).
9. **No authentication:** `operator_id` is accepted as trusted operator identity (`localStorage` convenience in UI).
10. **UI stale threshold:** SSE heartbeats fire every 5 s; UI marks data `STALE` after 12 s without sync and disables controls.

---

## 5. Implementation Status & Next Steps

### Completed
- **Pure Domain Engine:** State machine (`decide`, `issueBootProbe`, `recoverState`), sequence-marker queue model, deterministic scoring, hard safety invariants, and 10,000-step property test.
- **Persistence & Concurrency:** PostgreSQL 16 schema + trigger-enforced immutable `audit_log`, `JunctionActor` serial mailbox + `FOR UPDATE` row locks, `TimerRuntime`, simulated `ControllerAdapter`, `SseHub`, and startup crash recovery.
- **REST & SSE API:** All endpoints (`/api/junctions`, `/api/junctions/:id`, `/stream`, `/vehicles`, `/commands`, `/history`, `/api/telemetry/events`, `/api/controller/ack`, `/api/sim/junctions/:id/controller-behavior`, `/health`) with Zod validation and integration tests against real PostgreSQL.
- **Operator Console:** 6-page industrial dark console (`Overview`, `Junction Monitor`, `Operator Controls`, `Event History`, `Junction Management`, `System Health`), data-driven SVG `IntersectionView` with `DES`/`ACT` signal heads, 6-request `Concurrent Stress Test` dialog, `CommandTracker`, and frontend Vitest suite.
- **API Collections:** Executable HTTP requests in `docs/api.http` and importable Postman v2.1 collection in `docs/postman_collection.json`.

### Next Steps
- **MQTT Telemetry Transport:** Optional MQTT subscriber feeding the same `JunctionActor.handleTelemetry` pipeline.
- **Horizontal Scaling:** PostgreSQL `LISTEN/NOTIFY` SSE fan-out and leader-elected / DB-backed distributed timer sweep across multiple API replicas.
- **Auth & RBAC:** Operator authentication (JWT/OIDC) replacing trusted `operator_id`.
- **Manual Lease Resume Policy:** Optional configurable suspension/resumption of manual override after emergency clearance.
- **Multi-Junction Coordination & Observability:** Corridor green-wave offsets and Prometheus `/metrics` endpoint.

---

## 6. AI / Tool Usage

- **Claude (Design Document Drafting):** Used Claude to generate the initial draft of the system design document (`DesignDoc.md`). I manually reviewed the design, corrected edge cases and architecture details, and finalized all design decisions.
- **Google Antigravity (Gemini 4 Hydrogen — Coding Assistance):** Used Antigravity (Gemini 4 Hydrogen) to implement the backend, frontend, and test suites across small incremental PRs and to help diagnose the idle `maxGreenS` timer loop and UI blinking issues.
- **Human Ownership & Review:** I made all architecture, scope, and implementation decisions, manually reviewed every code change, verified behavior in the live application and tests, controlled when branches were pushed, and manually merged all pull requests on GitHub.
