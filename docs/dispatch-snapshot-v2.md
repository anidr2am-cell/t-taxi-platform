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

## Opt-in integration and restart verification

The assignment, reassignment, automatic assignment and driver claim controllers now observe the outer operation only when a trusted initializer supplies app.locals.dispatchMetrics. This is not registered by default. res.locals.dispatchOperationId must be supplied by trusted middleware per logical operation. Never trust a browser header or generate a new ID on each internal retry. AsyncLocalStorage marks actual assignment commits so later notification errors do not inflate technical failures. No customer-visible retry mechanism or dispatch policy changed.

The disposable MariaDB exercise uses tests/helpers/dispatchRestart.js before and after a full stop/start on the same temporary data directory and local-only named pipe (skip_networking=1). Run with the test environment bootstrap and a unique QA_DIR, QA_PIPE and QA_SECRET. The local QA launcher is separate from deployments. No fixtures are customer events. The produced v2 files are in tests/fixtures/dispatch-v2/generated. Use their frozen clock, not live time.

- The real admin assignment router, validator, controller, service, assignment insert and transaction use synthetic bookings. Authentication, driver records, activity, status transition and notification dependencies are substitutes. The first success with monitoring disabled creates no journal event. The next success is observed. A duplicate booking request is refused.
- The same logical technical error twice rolls back assignment writes and counts once. A separate successful attempt is recorded. An injected post-commit delivery exception leaves the assignment committed and does not add a technical failure.
- An injected journal gap blocks completeness. A separate fixture-only file retains opaque terminal events. After database and Node restart, the mismatch remains unknown. Replaying the saved evidence twice restores two unique technical failures, not four. The open incident survives restart and explicit resolution clears only the alert, preserving the window count and lifetime total.
- Observed process IDs 18944 then 26272. Node regression suite: 2207 passed, 0 failed, 11 skipped. This separate restart test is not part of the default suite.

Not verified: production routing or authentication, live outbound notifications, complete real recovery feed, abrupt power failure, high concurrency, timed-out commits, or end-to-end database exercises for reassign, auto-assign and driver claim. Retry conflict with a different terminal result deliberately invalidates coverage. A real durable feed, timeouts, reliable cross-writer gap detection and approved wiring are still required before enablement. The synthetic file is not a production recovery mechanism.

## Extended isolated verification

Run dispatchRestart.js before and after restarting the disposable pipe-only MariaDB instance.
The after phase exercises reassign, auto-assign and open-call claim HTTP handlers with
synthetic auth, driver/candidate data, status and notification substitutes. Assignment writes
and transaction rollback use MariaDB. The paths, multi-gap and multi-recovered JSON files
use a fixed clock. Two connections replay one missing outcome against a test-only expected
event list. A missing event absent from both sources cannot be detected this way.

The optional producer waits up to a nominal 250 ms for outcome recording (50 ms in the
lock contention test). The event loop can delay timers. Timeout latches incomplete coverage
and does not cancel SQL or retry dispatch. A durable independent writer manifest, persistent
gap reporting, queue bounds and production budget still need deployment design and approval.

## Independent writer coverage

Use multiSnapshot on one dedicated consistent read transaction. The trusted ingress
recorder reserves an opaque logical operation with expectOperation before handoff.
For each immutable writer epoch a coordinator provides a cumulative sequence from 1
and an exact UTC cut, including idle and retired epochs. The expected roster must
come from independent configuration. Do not infer it from writers that reported.
A missing, duplicate, stale or discontinuous seal, sequence hole, missing outcome,
or unreserved result withholds failure counts. Keep the previous reporting epoch
until reconciliation. New reservations beyond the cut can conservatively block a
sample. Reconcile and retry on a fresh consistent cut. This proof scans the ledger.
Capacity testing and a trusted production source for the roster and seals remain
activation prerequisites. No production collector, schema or credentials are installed.

Each optional producer allows 8 outstanding writes by default, including timed-out
SQL until settlement. Saturation invalidates coverage without retrying dispatch.
The 250 ms timer limits asynchronous waiting per write, not total response duration.
Use a separate bounded DB pool and database-side timeouts before activation.
The writer-missing, writer-gap and writer-recovered fixtures are anonymous, fixed-time
examples. A recovered sample still reports historical failures and is not an all-clear.
