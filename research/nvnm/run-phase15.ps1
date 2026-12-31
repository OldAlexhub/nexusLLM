param(
 [string]$Action="all",
 [string]$Models=".nxllm-dev\models",
 [string]$Output="phase15",
 [string]$Root=$env:NVNM_ROOT,
 [string]$Modes,
 [ValidateSet("dense","sparse")][string]$Model="sparse",
 [string]$Policy,
 [int]$Depth,
 [switch]$Probe,
 [int[]]$Budgets,
 [int[]]$Lengths,
 [ValidateRange(1,30)][int]$Trials=5,
 [ValidateRange(1,4)][int]$Threads=4,
 [int]$Seconds=3600,
 [int]$Wait=160,
 [ValidateSet("both","storage","memory")][string]$Calibration="both",
 [ValidateRange(6144,1048576)][int]$ReserveMiB=6144,
 [ValidateRange(32,65536)][int]$FreeGiB=32,
 [ValidateRange(1024,1048576)][int]$StorageMiB=8192,
 [switch]$Server,[switch]$DryRun,[switch]$Resume
)
$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Join-Path $PSScriptRoot "..\..")
if (!$Root) { $Root=Join-Path $env:LOCALAPPDATA "NexusResearch\nvnm" }
if (![System.IO.Path]::IsPathRooted($Root)) {throw "Use an absolute local NVMe path"}
$env:NVNM_ROOT=$Root
$env:NVNM_RESERVE_MIB=[Math]::Max($ReserveMiB,[int]$env:NVNM_RESERVE_MIB)
$env:NVNM_DISK_GIB=[Math]::Max($FreeGiB,[int]$env:NVNM_DISK_GIB)
if ($PSBoundParameters.ContainsKey("StorageMiB") -or !$env:NVNM_STORAGE_MIB) {$env:NVNM_STORAGE_MIB=$StorageMiB}
foreach ($dep in @("node","python","git")) {
 if (!(Get-Command $dep -ErrorAction SilentlyContinue)) {throw "Install $dep and add it to PATH"}
}
python -B -c "import sys,numpy,psutil;assert sys.version_info>=(3,11)"
if ($LASTEXITCODE) {throw "Use Python 3.11+ with numpy and psutil"}
$flags=@("-B","research/nvnm/phase15/runner.py",$Action,"--models",$Models,"--output",$Output,
 "--threads","$Threads","--trials","$Trials","--seconds","$Seconds","--wait","$Wait","--calibration",$Calibration)
if ($Depth) {$flags+=@("--depth","$Depth")}
if ($Policy) {$flags+=@("--policy",$Policy)}
if ($Model -eq "dense") {$flags+=@("--model","dense")}
if ($Modes) {$flags+=@("--modes",$Modes)}
if ($Lengths) {$flags+="--lengths";$flags+=$Lengths}
if ($Budgets) {$flags+="--budgets";$flags+=$Budgets}
if ($Server) {$flags+="--server"}
if ($DryRun) {$flags+="--dry-run"}
if ($Resume) {$flags+="--resume"}
python @flags
if ($LASTEXITCODE) {throw "Phase 1.5 stopped. See diagnostics in the host directory."}
if ($Probe -and !$DryRun -and $Action -eq "all") {
 python -B research/nvnm/phase15/runner.py probe --output $Output --models $Models
 if ($LASTEXITCODE) {throw "Check prerequisites for the disposable PostgreSQL probe."}
}
