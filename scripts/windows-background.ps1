# Optional foreground supervisor target for a single Windows Task Scheduler action.
# Does not register, install, elevate, or start any other service.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string] $EnvironmentFile,
  [Parameter(Mandatory=$true)][string] $LogDirectory,
  [switch] $CheckOnly
)
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$envPath = (Resolve-Path -LiteralPath $EnvironmentFile).Path
$nodePath = (Get-Command node.exe -CommandType Application).Source
$entry = (Resolve-Path -LiteralPath (Join-Path $root "apps\server\dist\main.js")).Path
if (!(Test-Path -LiteralPath $LogDirectory -PathType Container)) {
  throw "Create an access-restricted log directory before starting the supervisor."
}
$logRoot = (Resolve-Path -LiteralPath $LogDirectory).Path
if ($CheckOnly) {
  Write-Output "Server entry, runtime and configuration paths resolved. No service was started."
  return
}
Set-Location -LiteralPath $root
$log = Join-Path $logRoot "nexus-assignment.log"
if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 16MB) {
  Move-Item -LiteralPath $log -Destination (Join-Path $logRoot ("server-" + [guid]::NewGuid().ToString() + ".log"))
}
$ErrorActionPreference = "Continue"
& $nodePath "--env-file=$envPath" $entry *>> $log
exit $LASTEXITCODE
