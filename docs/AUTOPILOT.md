# Autopilot

Autopilot is optional. No policy means no new campaign, scheduled backup, lifecycle report or automatic comparison. Existing independent timers remain available.

1. Open **Control Center → Autopilot**. Select activities, time zone and limits. A managed activity still needs all original service permissions.
2. Add windows. Use local start and end times and the weekdays on which the shift starts. Windows are half-open. Equal endpoints mean a full day. Overlapping windows form a union. A category without a window is unrestricted by the calendar. An explicit list of dates in the API replaces the weekday selection. Blackout dates apply to the current local date, including overnight work. Time zone conversion follows the host time zone database.
3. Review the affected user and installation scopes. **Authorize Autopilot** writes the next policy revision. **Save paused** holds selected schedules. **Save manual** returns independent schedules to their own permissions. Paused campaigns require review before resumption. Removing an activity from management releases its existing independent schedules.
4. Open the timeline and inspect an admission record. It shows considered activities, priorities, pressure and deferrals. Admission permits the service to recheck its own rules. It does not certify completion.
5. Stop ongoing work using [installation controls](EMERGENCY_CONTROLS.md). A calendar change alone does not interrupt an admitted operation.

## Scheduling

The local leader checks for eligible policies at most once every five seconds, processing four owners in due order. A busy policy is reconsidered after ten seconds and an idle one after thirty. Each decision admits one category. Ordinary work ages toward a priority floor below urgent tasks. Interactive demand, reserves, optional low power, storage quota, activity budgets and durable stops constrain heavy work. These are scheduling controls, not hard operating system quotas.

Notifications are optional browser notifications while the Control Center is open. Critical or important policy limits surface selected alerts. Quiet hours defer notices. A digest signals a newly available report. There is no outbound email or push service.

## Limits

Start-time windows govern dispatch. Independent authorized operations may continue beyond a window. Review jobs and stop them explicitly if required. Installation-wide maintenance, recovery and unrelated timers have independent safety checks. The manager has bounded supported actions. It cannot install packages, grant itself external access or change promotion thresholds. Automatic advancement requires existing approved examples and permissions.
