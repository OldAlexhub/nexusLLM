# Tool routing and permissions

`Skills.catalog` and `Skills.execute` remain the source of truth. The routing inspector enriches existing schemas, permissions, setup requirements, limits, approvals, operation lists, connection counts and recent completion rates. Client-provided operations have a separate availability label and no assumed server timeout. Discovery does not connect to a provider, run user code or read private credentials.

| Request | Execution | Limits and verification |
| --- | --- | --- |
| `Calculate 8 * 7 then add 4 then divide it by 3` | Three authorized calculator skill runs, each checked against the bounded expression evaluator | Two to six steps. The displayed results are 56, 60 and 20. This verifies execution and arithmetic consistency with the same library. |
| `Analyze this spreadsheet` | Existing CSV, TSV or XLSX skill | Uses the selected attachment, table parser, measured cells and source fingerprint. |
| `Forecast demand in this workbook using R` | Science skill before web heuristics | The existing isolated Python or R runtime must be installed. A forecast request does not authorize a web search. |
| `Compare contract payment rates with Excel and find discrepancies` | Data and document skills, then a bounded rate join or scoped synthesis | Compare explicit IDs and matching currency in minor units, cite text and sheet rows, or disclose limited coverage. |
| `Database lookup "Orders" {"period":"March"}` | One configured, named, read-only lookup | Requires an exact unambiguous name, validated filters, owner and project authorization. No generated SQL. |
| `Search the web for recent sensor reviews` | Authorized SearXNG skill and cited excerpts | Requires provider setup, project requirements and conversation permission. Offline or blocked requests receive no invented live data. |
| Internal documents and memory | Authorized knowledge collections, lexical and available embedding retrieval, approved memory scopes | Current user and agent or customer reference constrain access. Corrections never promote global policy. |
| Images, scans, PDFs, recordings or speech | Existing vision, OCR, document, transcription, export and speech skills | Each has its own setup, attachment and review requirements. |
| JavaScript tests | Explicit Studio directive followed by one fenced JS test file | Reuses the isolated QuickJS runner with reserved memory, timeout and assertion checks. No host shell. |
| Coding, Git, browser, file and desktop tasks | Existing reviewed repository and connected-client operations | Keep local access controls, application approvals, browser restrictions and user review. A proposal is not a completed execution. |
| Approved APIs and MCP | Inventory counts enabled connections and existing tool schemas | Use explicit scoped invocations. No autonomous external mutations or credential forwarding. |

For a reproducible comparison use a text document with the line `Contract ID A12 payment rate USD 14.37` and a CSV with header `Contract ID,Currency,Payment Rate` and row `A12,USD,15.20`. The measured difference is USD 0.83. Matching handles up to 40 explicit IDs, one worksheet and retrieved lines. Duplicate keys, currency conflicts or ambiguous values prevent deterministic matching. It does not establish legal equivalence or guarantee complete document coverage.

For isolated testing, send the following as one Studio message.

````text
Run these tests
```js
const {test, assert} = require("nexus:test")
test("sum", () => assert.equal(2 + 2, 4))
```
````

## Safety and recovery

Only the request layer can mark a Studio inline test for execution. A project must allow coding. The existing executor checks identity, scope, schema, rate, concurrency and cancellation. The routing policy can narrow automatic use. The user's explicit skill selection still goes through authorization. A missing provider, disconnected client or unsupported attachment should result in a setup or review message. Review pending is not a success. Only skill run receipts populate executed tool names. Counts describe completed calls with a returned record. Setup failures before execution do not enter that denominator.

Structured model outputs are buffered until they parse with the expected top-level shape and required keys. Existing client validators remain responsible for full schemas, paths and safe changes. An invalid result can be retried with a correction within the shared retry budget. A generation failure before output may switch candidates. Once ordinary text has been shown, the service does not replay that answer. An aborted request does not escalate. The router never automatically submits forms, publishes a repository, changes computer permissions, installs a missing provider or trains a model.
