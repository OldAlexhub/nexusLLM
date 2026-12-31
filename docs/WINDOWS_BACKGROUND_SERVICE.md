# Windows background operation

Use one server instance with its own PostgreSQL database and local model files. Under the existing Nexus Server supervisor, keep the managed application enabled and check `/health` and `/ready`. Do not also register the standalone task for the same instance.

## Optional standalone startup

These are manual Windows 11 setup instructions. No operating-system service is installed by the application. Use a dedicated low-privilege account with access to the local database, model files, runtime and data directories. Install Node 22.13 or newer system-wide and provision PostgreSQL. Use a release checkout with `npm.cmd ci` and `npm.cmd run build`. Preserve the same application secret and database identity across restarts.

1. In an ACL-restricted directory outside the repository, prepare `server.env` and a private `logs` directory. Supply `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=8787`, `DATABASE_URL`, a strong persistent `APP_SECRET` of at least 32 characters and absolute `NXLLM_DATA_PATH`, `NXLLM_MODELS_PATH` and `NXLLM_RUNTIME_PATH`. Use local paths. Node environment variables inherited from the parent take precedence. Never commit the environment file. The first startup log can contain a setup code.
2. Under the intended account, check the paths with the command below. Run the wrapper in a console without `-CheckOnly` to verify connectivity before registration. Use Ctrl+C for graceful shutdown and confirm that no port is occupied.
3. Use Task Scheduler → Create Task, choose the dedicated account, run whether logged on or not, trigger at startup after PostgreSQL starts and set a one-minute restart on failure. Disable the default maximum running time, prevent simultaneous instances and choose a finite retry count. Set the working directory to the checkout. The action is `powershell.exe` with arguments `-NoProfile -NonInteractive -WindowStyle Hidden -File "D:\Nexus\scripts\windows-background.ps1" -EnvironmentFile "D:\Private\server.env" -LogDirectory "D:\Private\logs"`. Adapt the paths. Use local execution policy and signing requirements. Microsoft describes the managed task API in [Register-ScheduledTask](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/register-scheduledtask).
4. Start the task and check readiness, job progress and database connectivity. Test a controlled reboot before relying on unattended work. A service session cannot supply a desktop workspace, browser profile or VS Code window.

```powershell
.\scripts\windows-background.ps1 -EnvironmentFile D:\Private\server.env -LogDirectory D:\Private\logs -CheckOnly
Invoke-RestMethod http://127.0.0.1:8787/health
Invoke-RestMethod http://127.0.0.1:8787/ready
```

## Operation and removal

Logs append locally and rotate on launch above 16 MB. Restrict reads, monitor the log, runtime and PostgreSQL volumes independently, and apply local retention to rotated files. Database connection retries, Jobs leases and worker recovery handle ordinary restarts. A forced Task Scheduler stop can interrupt an operation. Let current work finish or pause it in Studio first.

To remove standalone startup, disable its specific task, stop that instance, confirm the local port is closed and delete only that Task Scheduler entry. Retain the database, secrets, models, logs and workspace data. No startup task was registered during development. Validate startup, disconnection, memory pressure and sleep settings on SERVER-OAH and the development PC independently.
