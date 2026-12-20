# Library generation contract

The authenticated RPC retains its existing name, `library_mutate_v1`, but creation now requires a server-observed integer `generation`. Missing/stale creation generations and clears without a valid fence return conflict. Cached legacy clients must reload after the migration.

Each account starts at generation 1. Under the existing per-account transaction lock:
- `generation` obtains current generation.
- `fence` advances it once and returns the old generation as `cutoff`. The immutable receipt pins the cutoff and the clear scope; replay returns the same cutoff.
- `clear` must reference that same account's scope-matched fence. Only rows with generation at most the cutoff are eligible, subject to live teacher permissions. All removed incarnations, including migrated legacy rows, receive private tombstones.
- `create` must present the current generation. A retry retains the original operation ID, generation and payload. A stale request cannot create a cleared record. Updates/deletes retain the existing incarnation/revision CAS.

The cutoff is linearized at **server acceptance of the fence**, not a client clock. When the fence response is uncertain, this tab resolves the exact fence before sending a new create; clearing can be retried without deleting later generations. Other tabs that create before the fence actually commits are part of the old generation. Pending local intents and draft content remain session-memory only; reload/account switch discards local pending state, not server receipts. No guarantee of recovering unsent content after reload is implied.

Run the repository Node tests and the SQL rollback script against a disposable PostgreSQL database with all migrations applied. The SQL script creates synthetic identities and rolls back. Test live PostgREST/browser flows on isolated staging before commercial rollout. Monitor private journal growth; do not expire receipts or tombstones without preserving the replay invariant.
