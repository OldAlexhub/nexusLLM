# Acquisition and review

In Memory Center open **Privacy and Settings**, choose a mode and save it. Category overrides apply within an enabled profile. The legacy suggestions switch still selects suggestion or explicit mode. Use the main settings panel to select automatic mode.

| Mode | Studio behavior |
| --- | --- |
| Disabled | Stops chat acquisition and recall. Owners can still manage records. |
| Explicit | Save direct commands such as “Remember I prefer R for statistical analysis.” |
| Suggest | Declarative facts wait under Pending Review. Direct save requests are explicit consent. |
| Automatic | Eligible direct statements enter the relevant personal or project scope. Third-party edges and inferred lessons still need review. |
| Custom | Override individual category modes. Disabling the entire profile wins. |

Start a new conversation and choose **Temporary** before sending to exclude durable memory. The flag stays set on that thread. Temporary memory exclusion and chat retention are separate settings.

## How an observation becomes a record

1. The Studio server persists the user turn and evaluates scope, specialist, tool, regeneration and routing exclusions. Eligible text comes from the user turn before any document or tool output is added. For explicit requests the response follows the database transaction. The original source message, conversation ID and mention time stay linked.
2. `understand.ts` normalizes Arabic digits and spelling for matching. The stored statement keeps its language. The classifier recognizes English and Arabic forms such as “Keep this in mind”, “Going forward”, “خليك فاكر” and “من دلوقتي”. A standalone “Remember this” can refer to the preceding user message. Conditional, quoted, translation, credential, tentative and one-off language can suppress a save. Ambiguous phrasing may need restatement.
3. Sensitive statements need separate opt-in for chat acquisition. A sensitive category switch cannot override the credential denylist. Direct manual edits remain an owner action. Behavioral pattern detection requires opt-in, three distinct conversations within 90 days and approval. A rejection prevents the same pattern from being proposed again in that scope while the receipt remains.
4. Under a user message, **Memory options → Suggest memory with local model** uses the default local chat model with constrained JSON. It requires the proposed quote to match the source and independently pass the rule filter. This is a second opinion on eligible statements. No model output is automatically promoted. “Remember your recommendation” can propose the previous assistant reply for explicit review, labeled as unverified advice.

Automatic classification uses rules to keep ordinary turns inexpensive. Explicit and eligible automatic writes currently await local indexing. The behavioral check runs after generation. Cold embedding startup may add latency. The classifier is conservative and has limited vocabulary. It cannot reliably classify every sensitive fact, quotation, multilingual paraphrase or copied instruction. Avoid pasting secrets into chat.
