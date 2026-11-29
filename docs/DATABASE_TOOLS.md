# Approved PostgreSQL lookups

Platform owners and administrators can configure private database lookups in **Agents → Approved database lookups**. Approving a lookup checks a real PostgreSQL connection, selected column permissions and the table schema. No inference service or paid API is involved.

1. Have the database owner provision a dedicated login with SELECT on only the required columns and USAGE on their schema. It must have no elevated role attributes, no write privileges on the selected table, and no CREATE privilege in that schema. Nexus LLM does not create or alter source databases or credentials.
2. Enter its connection URL in the private password field. Use verified TLS for remote servers. Unencrypted connections require the literal local address `127.0.0.1` or `::1`. URL query options are refused. The application's own database name is refused even through a hostname alias.
3. Select the schema, regular table and up to ten output columns. Specify optional agent filter columns and a fixed workspace filter, such as `company_id = your client's ID`. Fixed filters cannot be overridden. Authorize every returned row and column for the workspace before saving.
4. Test the lookup and inspect the returned rows. In the task builder, enable **Read selected database lookups** and select that specific lookup. Saved workflows retain the selected IDs and use the existing scheduler, recovery and private execution history.
5. Revoke to remove saved credentials and interrupt active reads. To change the scope or schema, revoke and approve a new lookup. Previously recorded task observations remain part of task history.

Only platform administrators can configure or invoke these connections; a connection remains private to its creator and workspace. Tenant administrators cannot create arbitrary network database connections. Delegating an administrator's connection to another user is not implemented. Each client can still have separately scoped connections configured by its authorized platform administrator.

## Enforcement and limits

The model supplies a selected lookup ID and exact-match filter strings. It cannot supply SQL, identifiers, connection URLs, expressions, joins or write operations. The application constructs quoted SELECT statements with parameterized values, always adds the fixed filters, and uses a repeatable-read, read-only transaction with an empty application search path. A zero-row SELECT checks approved column access and holds a relation lock while the reviewed schema hash is checked and data is read. Unsupported views, foreign tables, user-defined types and changed selected-column identities are refused.

Connections are encrypted using the application's existing secret box. Lists, prompts, audit records and errors omit connection URLs/passwords. HTTP mutations require the authenticated Studio header; service calls independently recheck the owner, workspace and administrator role. Revocation and role changes are checked during reads and again before returning data.

Each request has a ten-second total deadline, three-second statement timeout, 500 ms lock timeout, four-second client query timeout, 4 MB work memory per database operation and disabled parallel query workers. There is one active operation per user, at most two per application process, twelve operations per minute and ten active saved lookups per user/workspace. Results contain at most twenty rows, ten columns and 64 KB. Fields beyond 2,000 characters and excess rows are explicitly marked truncated; an oversized aggregate response is refused. These settings constrain generated queries; they are not an operating-system sandbox for a remote PostgreSQL server or a guarantee against a malicious database administrator.

Read-only transactions do not prevent every possible disk operation; the restricted query construction and source login privileges are essential. See [PostgreSQL transaction modes](https://www.postgresql.org/docs/18/sql-set-transaction.html), [node-postgres client timeouts](https://node-postgres.com/apis/client), and [TLS configuration](https://node-postgres.com/features/ssl). Database row-level policies and the configured fixed filters determine the source rows visible to this workspace. Tool descriptions and returned text are untrusted reference data, never permission to expand scope.

## Actual validation

Tests use a separate real PostgreSQL database in the disposable test cluster, with a column-only SELECT login and two companies' inventory. They exercise scoped reads, parameter injection, credential encryption, private ownership, refused write-capable credentials, changed schemas, cancellation, concurrency, CSRF, selected-tool enforcement and duplicate suppression.

A real Qwen2.5 0.5B CPU browser agent selected the approved lookup, read company A's stock value **17**, and reported **17**. Company B's value **42** remained outside its fixed filter. The model attempted a duplicate read; the executor reused the completed observation. This is one controlled acceptance task, not a general agent-success rate. [Raw task observations](../benchmarks/results/2026-11-29-database-tool-acceptance.json). Remote TLS deployments and SERVER-OAH database-tool connections remain unverified.

Reproduce with the existing local CPU runtime/model:

```powershell
npm test -- tests/unit/database-tools.test.ts tests/integration/database-tools.browser.test.ts
```
