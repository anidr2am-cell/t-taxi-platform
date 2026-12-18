# T-Rider dispatch snapshot v2 — isolated candidate

Not deployed. Nothing registers a handler, starts a scheduler, or runs a migration on app startup.
No publisher or shared filesystem permissions are included. Consumers should read only the four JSON examples in backend/tests/fixtures/dispatch-v2. The adjacent schema.sql is an internal disposable test schema.

## Public contract

The 12 v1 keys retain their types with version 2. The only additional key is delay_basis, fixed to dispatch_eligible_at. generated_at is the UTC boundary with ISO milliseconds. Samples use 2026-01-01T17:00:00.000Z. Use a frozen test clock. Never publish fixtures. Missing, stale, future, wrong basis, incomplete or null signals must not pass a normal check. An explicit incident or unhealthy service remains actionable even with incomplete coverage. No-sample is not evidence of actual successful dispatch.

## Internal contract

Use producer(journal(dedicatedAutocommitConnection), reportGap, clock) and a separate read-only consistent snapshot connection. No booking connection or customer data is shared. Call dispatch once around the final logical operation after retries with a stable random 128-bit lowercase hex operation ID. The unique hash key deduplicates records, not business actions. Record successes, 4xx business refusals and terminal technical failures separately. A conflict on replay invalidates evidence. Incidents have independent opaque identifiers, immutable opening time and a single resolution timestamp. Open/resolve retries are idempotent. Failure count is not itself an unresolved incident.

The failure total is retained from journal inception. No pruning or reset is allowed without an approved baseline. The interval is (end minus 1800s, end]. Only trust coverage from an independent continuous all-writer watermark through the exact boundary, including reconnects and restarts. Never synthesize a watermark from the absence of errors. Missing coverage yields null. A local storage gap latches the producer until independent recovery. Before live use wire durable gap reporting and reconciliation across process crashes, including missing events between commit and journal write. Bound recorder latency and validate classification of transport failures and policy refusals.

Dispatch delay uses the current waiting status log ID and a deliberate operator start or scheduler release, recorded in UTC. A booking creation, OPEN status, offer, or contact check never starts this clock. Explicit ADVANCE_DEFERRED is counted as unassigned but not delayed. Unknown decisions or stale cycles make delayed_count null. A repeated start cannot move the first start later. A new waiting cycle requires its own decision. At exactly 10 minutes the active cycle counts as delayed. No automatic start horizon has been agreed. The 60-minute reference includes overdue unassigned trips and is independent of this gate. Existing 30-minute warning rules are unchanged.

## Local verification

Official MariaDB 10.11.14 Win64 ZIP SHA256 838b7d91b871a30c2e42e5ceff9c6859ddd061b57328fb7cb51154af9bd8ddf4. Windows named pipe only, skip_networking=1, disposable reduced schema, no production data. Node 24.16.0. Run tests/dispatchMaria.test.js with QA_PIPE matching triderqa followed by 32 lowercase hex digits and QA_SECRET from an isolated launcher. Tests also cover v1 evidence and snapshot contracts.

10 tests passed, no failures or skips. 30 local reads over 10,005 synthetic bookings, 9,802 assignment records and 10,002 cumulative technical failures. Median 7.93 ms, p95 9.86 ms, maximum 21.03 ms. Tested UTC and UTC+7 writer representations, Bangkok midnight, exact boundaries, re-opening, duplicated results on two connections, independent rollback and reconnect. These measurements do not predict production latency. No real server restart, concurrent operational traffic, full schema migration or cross-service live integration tested.

Before activation obtain approval for schema, stable operation IDs, complete event and incident sources, scheduler/administrator release semantics, deployment and access controls. Verify actual writer timezone, real query plans and scale, retention, failure isolation, crash recovery and watermark coverage. Never authorize an operational rollout based solely on fixture results.
