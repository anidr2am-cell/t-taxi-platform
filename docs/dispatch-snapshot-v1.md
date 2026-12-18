# T-Rider dispatch snapshot v1

Local library only. No scheduled task, production connection, endpoint, permissions or file publisher.
Call generate(readOnlyConnection, verifiedWriterOffsetMinutes, evidence, nowMs).
Never infer a writer offset from the client driver configuration. Verify DB writer session and stored DATETIME convention before rollout.

- version 1, generated_at ISO UTC with milliseconds and Z (whole seconds), window_seconds 1800.
- collection_ok boolean means every source was available, not a health verdict.
- service_ok and unresolved_alert are boolean or null. Counts and failed_total are safe non-negative integers or null.
- assigned_count counts assignment events (including reassignments) in (end - 1800s, end]. It is not a unique booking count.
- unassigned_count is a current snapshot of nonarchived, undeleted PENDING/OPEN/CONFIRMED bookings without an active assignment, matching the admin queue. delayed_count is the subset waiting at least 10 minutes since entering that queue, reset on release. Missing history makes this metric unknown. It includes advance bookings and is not proof of a technical failure.
- urgent_unassigned_count is the subset due within 60 minutes or overdue in Bangkok. Overlap is possible. Both reference thresholds are advisory. Existing admin 30-minute alert and dispatch rules are untouched.
- Evidence provider must supply exact generated_at, window_start, service_ok, unresolved_alert, continuous, failed_total and total_at_window_start from trusted internal sources. Count unexpected technical assignment failures once per unique operation across processes and restarts. Exclude policy refusals, conflicts, retries of the same operation, notification failures and cancellations. Reject missing coverage, counter resets and stale samples. No such provider has been wired. Do not infer failure counts from the absence of successful assignments.
- Missing fields, stale or future timestamps, null or incomplete coverage must never pass as normal. No-sample requires complete healthy evidence, no alerts, and all current/window counts zero. Never use the historical cumulative counter as a current failure count.
- Anonymous examples in tests/fixtures/dispatch-v1 use a frozen clock. Test locally with node --test tests/dispatchSnapshot.test.js on Node 24. Do not publish fixtures as live observations.

Before activation verify MariaDB query plan and latency on a disposable schema, time basis, monotonic counter persistence, health source and producer cadence. Proposed handoff /run/hanjari-transfer/dispatch.json via atomic rename in a protected directory, root-owned 0640 with dedicated read group. No shared DB access or raw events. Require approval before deployment.

## Internal evidence adapter (not published)

Use collect(connection, verifiedWriterOffsetMinutes, sources, expectedApp, endMs) from dispatchEvidence.service.js. Choose the last fully collected minute as endMs. Readers receive {at,windowStart,signal}; these are internal trusted dependencies, never exposed to the consumer. Readers must honor the abort signal. Each reader has a 2.5 second deadline. Consumer must enforce freshness independently.

- health() returns a previously sampled {status,body} from the existing GET /api/v1/health, at or up to 30 seconds before endMs. Check exact configured application name, status and database. HTTP 200 alone is insufficient. This is API/DB availability only. Never call readiness for this read-only purpose (it probes storage by writing a file).
- failures() returns 31 ordered UTC minute boundaries including both ends. Each {at,epoch,sequence,total,complete} describes a consistent durable stream through that instant. sequence counts all distinct finalized dispatch attempts, total counts terminal technical failures only. The producer must provide a complete watermark from all writers and deduplicate retries before aggregation. A counter discontinuity or stream identity change invalidates coverage. This adapter cannot independently prove completeness or detect dishonest evidence. No current source is assumed to exist.
- alerts() returns {at,complete,unresolved} at the same boundary. No fallback to false.
- No credential, transport, schedule, persistence, permissions, or production connection is included. Only the existing v1 output keys leave the adapter. Local tests: node --test tests/dispatchEvidence.test.js tests/dispatchSnapshot.test.js
