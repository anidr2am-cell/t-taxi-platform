# Dispatch supply rollout after review

This supersedes the fixture-only setup in dispatch-snapshot-v2.md for outcome collection.
Default off. Deploying the source alone performs no DDL, grants or publishing.

1. After explicit approval follow the shared lock and Drive backup procedure. Confirm MariaDB
   10.11, exact production schema and absence of all five new tables. Apply database/80_dispatch_supply.sql
   once with a migration account. DDL auto-commits. On partial failure leave the switch off,
   inspect information_schema and resume only the missing reviewed statements. Never drop records.
2. Provision a dedicated host-restricted writer in the TRider DB, with SELECT and INSERT on
   dispatch_expected and dispatch_outcomes and SELECT, INSERT and UPDATE on dispatch_writers.
   No booking privileges, DDL or grants. Keep credentials in the protected backend env only.
   Use DISPATCH_DB_USER and DISPATCH_DB_PASSWORD. Do not reuse the application or root account.
3. Generate one stable opaque ID per backend process slot (32 lowercase hex digits).
   DISPATCH_WRITER_ID selects the local slot. DISPATCH_WRITERS is the independently configured
   comma-separated full roster. A single process uses its own ID in both. Never share a slot
   across live processes. Do not rotate IDs or remove retired slots without reconciling history.
   Enable DISPATCH_SUPPLY_ENABLED=true only on the approved backend. Verify resolved Compose
   settings without printing credentials. Each writer requires one extra connection.
4. Check online=1, gap=0, pulse age under 15 seconds for each slot. The heartbeat runs every
   5 seconds. Compare last_seq, expected and completed counts without exposing IDs. First 30
   minutes are unknown. No real test orders. Inspect existing traffic only.
5. To stop, disable the switch and recreate only the backend under the approved lock.
   Keep all five tables and previous image. For code rollback restore only the prior backend.
   A crashed writer, missing sequence or duplicate owner requires evidence review. Do not
   clear gap or synthesize outcomes. A clean stop marks a slot offline. Accumulated counts
   survive restart. A fresh observation window is needed after interrupted coverage.

The four controller paths use one random identifier per invocation, never a client header.
Internal retries share the invocation. Separate HTTP retries are separate attempts.
The writer commits its sequence and expected hash before invoking dispatch. A reservation
failure runs the business operation once without recording a fabricated outcome.
The two async budgets are 100 ms for reservation and 150 ms for result recording.
Timers can overshoot. Eight unsettled writes per process at most, with one serial connection
and one-second MariaDB lock and statement limits. Timed-out SQL may still finish.
A disconnected writer cannot prove lost traffic during a complete storage outage.

Call feed.snapshot on a separate trusted reader in one read-only consistent transaction.
The reader needs SELECT on the five new tables, bookings, booking_status_logs and
booking_driver_assignments. Use the verified event timezone offset and health evidence.
Missing eligibility decisions and incident coverage stay unknown. These tables are
reserved for explicit decisions and independently attested incident history. No inference
from booking creation or automatic incident resolution. This change does not grant external
access, publish snapshots or change eligibility policy. Measure cumulative scan cost
before scheduling exports. No automatic retention or deletion.

Local verification uses the isolated restart harness with a disposable named pipe,
two restricted writer connections, synthetic inputs and a real DB restart. CI uses
a fresh random QA schema in the ephemeral MariaDB service only.
