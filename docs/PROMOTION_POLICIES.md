# Promotion policies

In Settings, select a policy, choose scope and priorities, enter a reason and save. Review the revision before starting. Only an active platform owner can change policy. Revision zero is an implicit personal manual default. The first comparison materializes it if needed.

| Mode | Behavior |
|---|---|
| Manual | Owner initiates replay, approves and starts deployment |
| Recommend | Scheduled work can prepare a recommendation. Release remains manual |
| Automatic | Express consent and an explicit category list enable replay, activation and subsequent stages |
| Specialists | Same automation, excluding general and efficiency |

Switching to manual creates a new revision and blocks prior automatic jobs at the next permission check. It does not silently remove a serving generation. Roll back explicitly if required. Review decisions cannot override qualification, shadow, reference or artifact checks. If a revision changes during a canary, roll back and reassess before expanding.

## Initial engineering settings

Minimum primary and retention families are 80 and 100. The primary accuracy floor is 75%. The minimum lower-bound gain is five percentage points, maximum permitted retention loss is five points and familywise alpha is 0.05. The P95 ratio ceiling is 1.25 and peak host RAM ratio ceiling is 1.3. Efficiency requires non-inferior quality and an upper speed ratio below 0.85 with adjusted sign evidence. At least ten independent shadow families must pass the replay gate. The defaults are hypotheses to validate locally. Minimum counts alone rarely resolve a tight margin.

Priority presets include general, accuracy, interactive, efficiency, engineering, science, research, multilingual, autonomous and business. Custom nonnegative quality, latency and memory weights must sum to one. Ranking occurs only among qualified arms. Development results, insufficient evidence, rejections, incompatible lineages and quarantines cannot be deployed.

Approval Queue supports shadow replay, approve, reject, request additional evaluation, request a specialist reassessment, defer and quarantine as allowed by state. A fresh evaluation needs a new plan. Owner approval, explicit rollout confirmation and a health check are separate steps on the manual path.
