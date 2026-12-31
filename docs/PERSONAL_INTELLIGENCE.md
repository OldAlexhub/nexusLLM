# Personal intelligence

![Memory Center with fictional records](images/memory-overview.png)

The center presents an owner’s authorized statements. About Me is a source-backed list. Preferences and inferred observations can be inspected, corrected or rejected. No creator or owner identity is inferred from the repository. The existing optional companion profile is separate from inferred records.

| Category | What to record and how to use it |
| --- | --- |
| Identity | Explicitly stated name, work, studies, languages and background. Inspect the original source before correcting. |
| Preference | A choice and its context, such as detailed tutorials and concise business emails. Current task instructions win. |
| Episodic | Milestones, abandoned approaches, decisions, reviewed recommendations and events. Use Timeline by date and source. |
| Semantic | Reusable facts, definitions and rules. Changing published knowledge belongs in versioned Knowledge sources. |
| Procedural | Trigger, inputs, steps, tools, outputs, validation, past successes, limitations and applicable permissions. The record cannot grant any permission. |
| Project | Stack, constraints, decisions, issues and next steps in the selected project. A general record classified as project-related is private unless saved under a project. |
| Goal | Objective, motivation, domain, priority, optional target, criteria, dependencies, milestones, evidence, progress and review preferences. |
| Relational | A named subject, relationship and object. Inspect connected entities and adjust zoom in Relationships. A typed edge does not assert that similar names are identical. |
| Behavioral | Authorized repeated interactions proposed for review. The current patterns are short replies, bullet points, examples and Python analysis. Use the category filter to find them. |
| Reflective | Objective, approach, outcome, failure, evidence, useful lesson and conditions. Save observations, never hidden reasoning. |

## Continue work

In a project, save the architecture decision and next milestone separately. Open another thread in that project and ask “Continue the project” or “كمّل من آخر مرة”. The service can summarize saved records, link the originating chat and inspect selected manifests in the owner’s imported coding snapshot. It identifies the revision and mentions found in those files. External repositories and working directories may have changed since import. Multiple objectives can require clarification.

## Track progress

![An active goal after one completed milestone](images/memory-goals.png)

Choose **Goals → New record**, add milestones and any optional fields, then save. To mark a milestone complete, provide its evidence through **Edit record**. Goal status changes explicitly and independently. Supported states include proposed, active, paused, completed, abandoned, superseded and archived. A date is optional. No external commitments or unsolicited notifications are created.

## Client boundaries

Studio uses the authenticated PostgreSQL owner. The existing published API retains its specialist, key, customer and policy boundaries. Desktop and VS Code use the same client implementation, with separate connection-local storage. In plain Chat, try “Remember that I prefer R for statistics”, “What do you remember?”, “Update note 1: I prefer Julia for statistics”, “Continue where we left off” and “Forget memory 1”. Only relevant notes are included in chat requests. The desktop safeStorage store and VS Code workspace state remain distinct. These clients do not receive a Studio owner's entire personal profile by possessing a project key. Record synchronization across those identities would require a separate user-bound authorization flow. No packaged client was published.
