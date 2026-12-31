# Overnight work

Select **Task Center → Settings** to set the IANA time zone, start, end, morning briefing time, project list, tool list, CPU and GPU targets, RAM and disk MB and model seconds. The defaults are 22:00 to 07:00 in America/New_York. Clear the briefing time to opt out. Research is excluded from the default overnight tool list. Enabling it still requires an exact reviewed query.

Choose **Work overnight** in personal Studio chat or submit `{"objective":"Calculate 47 * 28 and produce a PDF","level":4,"overnight":true,"priority":4}`. Only explicitly marked work uses the window. Keep the server powered and PostgreSQL available. No automatic shutdown, wake or remote worker is involved.

At the boundary, **finish** lets the in-flight operation finish, **checkpoint** requests interruption at the activity check, and **daytime** permits subsequent steps under normal limits after an eligible night. A paused window resumes automatically on a later eligible check. A model timeout or a blocked client can leave partial work.

The morning report contains links to tasks and files, findings, open blockers, recovery and approval events, reviewed candidates and upcoming work. It covers recent owner activity since the last briefing or the preceding 24 hours on first use. Nothing is emailed. The automated test advances the scheduler clock over a short configured window. A full night on the target PC remains a separate endurance test.
