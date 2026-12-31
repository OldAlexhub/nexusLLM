# Task scheduling

Automation checks the shared leader lease on a one-second clock. Assignment series are locked with PostgreSQL [SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html). The series update and occurrence inserts share a transaction. The unique series and slot key prevents a duplicate occurrence. The existing Jobs clock separately polls runnable jobs, so start times can include queue and load delays.

Use explicit level 4 for one-time, interval, daily, weekly, monthly and numeric five-field cron schedules. A calendar run uses local civil time. An interval uses elapsed minutes. Sunday is 0 or 7 in cron. Lists, ranges and steps are supported. Restricted day-of-month and weekday fields use OR. Invalid month dates are skipped.

```json
{"objective":"Calculate 42 * 17 and prepare a PDF","level":4,"priority":4,"schedule":{"kind":"weekly","zone":"America/New_York","time":"07:00","weekday":1,"missed":"once","overlap":"queue"}}
```

Calendar conversion uses [Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat). Nonexistent local minutes are skipped and repeated minutes select the first instant. A one-time start uses epoch milliseconds. The Studio form interprets a one-time timestamp in device time. Recurring natural language requires explicit confirmation. Relative deadlines can be derived in the configured zone. Always inspect dates before relying on a deadline.

After a minute of lateness, skip, run once, bounded catch-up or review applies. Catch-up defaults to three occurrences and is capped at ten. Skip overlap drops a conflicting run. Queue waits for the prior run and chains catch-up occurrences. Allow permits overlap subject to resource admission. Cancelling a series stops future work. Cancel an already created occurrence separately.

Use `depends` for completion triggers, `arrival` with a conversation ID to wait for a named attachment, and `overnight` for an execution window. File arrival uses conversation storage. No arbitrary filesystem watcher runs. Timed-out work retains verified artifacts and lists outstanding operations. Historical execution means are approximate. They cannot predict unknown inputs, operator decisions or future queue pressure.
