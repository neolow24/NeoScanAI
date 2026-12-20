# NeoScanAI regression suite (GR)
Run from a non-root account with Node.js 22+, PostgreSQL 17 server utilities, Python 3.11+ and psycopg 3:
```sh
python -m pip install 'psycopg[binary]>=3,<4'
bash tests/integration/run.sh
```
Optionally set PG_BIN to the directory containing initdb and pg_ctl. The runner creates a temporary database cluster on loopback port 55439, refuses occupied ports, and stops/removes that cluster afterwards. No production credentials or connection strings are accepted. Run only on a development machine; the server uses trust auth on that dedicated local port. The local schema fixture is a minimal synthetic approximation of Supabase Auth and RLS; it is not a production export. GR_MIGRATION_PATH is an optional local candidate-file override for pre-deployment tests.

Baseline from independent review 34eb410: 222 repository Node tests, 105 historical adapted VM tests, 27 SQL cases, 17 SQL-backed client cases, 8 additional SQL-backed client cases (379). The historical adapters preserve assertions and replace API plumbing; the SQL-backed runner uses a real PostgreSQL server and a subprocess instead of HTTP/PostgREST. The client environment is a DOM/test double, not a browser.
Also includes 10 earlier architect checks (five SQL and five client; some overlap with later audit), plus new GR regression checks. The original SQL rollback script is run separately and is not counted as one of the named scenarios. Failing assertions exit nonzero. All test users/documents are synthetic and disposable.

GR: cancelling an absent incarnation records an owner-specific tombstone and persists the cancellation acknowledgment even if the reusable document ID is occupied. A live incarnation at another ID or newer revision is not cancelled. Existing conflict status is preserved. Old receipts are upgraded safely on replay when incarnation is absent. Generation sync reads current generation independently of the 25-row list; late replies cannot reduce it. Pending operations still replay their original generation and operation ID.

## XR migration transition and compatibility
The same runner now includes the auditor's 21 independent GR checks in a second disposable database on port 55440, plus 7 XR checks. The two ports must be free. The original historical SQL scenario is seeded using the actual pre-GR migration, not by manually editing a modern receipt. XR_MIGRATION_PATH can point to a local candidate before its production migration number is known.

Historical conflicts are **not** retroactively confirmed as cancellations. A one-time private marker blocks creation of the absent historical incarnation for that owner, regardless of reused ID or generation. Live incarnations are excluded. Unrelated new identities work without forcing an account-wide generation bump. Existing exact receipt replay remains unchanged. A before-insert guard protects the cutover against in-flight old RPC function bodies; a stale transaction can receive a retryable serialization error. Migration rerun does not mark later conflicts.

Compatibility fixtures retain the four source files that differed from the main snapshot at commits 34eb410353864113f6e2d7c326d352a3934204e6 and afa116726a2716526204bf2362791ddee0ac8c3b (verified Git blob SHAs). The VM harness uses unchanged modules from the current checkout. If those modules change later, the fixture tests become mixed-version integration tests; for exact historical reproduction use full Git snapshots at the listed SHAs.
