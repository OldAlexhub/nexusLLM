# Failure taxonomy

`experience-v1` stores ordered contributing causes with the observed signal. The first supported match supplies the primary category. A missing match stays unattributed. A taxonomy label describes a possible cause. Only the subset mapped to actual signals is detected automatically.

| Category | Vocabulary |
| --- | --- |
| knowledge | missing knowledge, outdated knowledge, incorrect recalled fact, unsupported factual assertion, conflicting sources, incorrect domain terminology |
| reasoning | invalid inference, incorrect premise, circular reasoning, logical inconsistency, incomplete decomposition, incorrect prioritization, unsupported conclusion, correlation and causation confusion |
| mathematics | arithmetic error, percentage calculation error, percentage-point confusion, unit conversion error, incorrect formula, statistical interpretation error, boundary condition error, precision loss |
| programming | syntax error, type error, functional defect, incorrect dependency usage, failed build, failed automated test, regression, incorrect implementation of requirements |
| language | incorrect translation, misunderstood dialect, incorrect arabic interpretation, incorrect code-switching interpretation, ambiguous reference, contextual misunderstanding, tone mismatch |
| memory | missing memory, incorrect memory, stale memory, irrelevant memory, failed correction, incorrect entity relationship, failed temporal interpretation, cross-conversation continuity failure |
| retrieval | missing relevant document, incorrect document, incorrect passage, poor ranking, incomplete document coverage, failed extraction, incorrect citation, missing exception or footnote |
| tool use | incorrect tool selection, missing required tool, invalid tool arguments, unnecessary tool invocation, tool availability failure, tool execution failure, incorrect interpretation of tool output |
| model routing | inappropriate model selection, insufficient context capacity, unnecessary model switching, ignored capability evidence, inappropriate performance trade-off, failed escalation |
| autonomous execution | incomplete plan, missing dependency, invalid execution order, duplicate operation, failed checkpoint recovery, incorrect completion detection, missed deadline, missing deliverable |
| communication | excessive verbosity, insufficient explanation, missing requested format, failure to follow explicit instructions, unsupported confidence, unnecessary clarification, excessive agreement, unnecessary disagreement |
| infrastructure | memory exhaustion, model loading failure, missing runtime dependency, timeout, network failure, storage limitations, database failure, worker termination |

The vocabulary and evidence rules are versioned in [diagnosis.ts](../apps/server/src/modules/learning/diagnosis.ts). Introduce a new version before changing rule meaning, add labelled fixtures and retain the version in prior measurements. The current configuration ships with the code. Users can dispute an attribution or regroup individual measurements without rewriting the original cause.
