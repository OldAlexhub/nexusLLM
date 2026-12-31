param(
  [string]$Models = ".nxllm-dev\models",
  [ValidateSet("dense","sparse","both")][string]$Model="both",
  [ValidateRange(1,30)][int]$Trials=5,
  [switch]$DryRun
)
$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Join-Path $PSScriptRoot "..\..")
if (!$env:NVNM_ROOT) { $env:NVNM_ROOT=Join-Path $env:LOCALAPPDATA "NexusResearch\nvnm" }
function Invoke-ResearchStep {
  param([string]$Tool,[string[]]$Arguments)
  & $Tool @Arguments
  if ($LASTEXITCODE -ne 0) { throw "NVNM step failed ($LASTEXITCODE)" }
}
$runner=@("-B","research/nvnm/campaign.py")
$work=$runner+@("all","--model",$Model,"--trials","$Trials")
if ($DryRun) { Invoke-ResearchStep python ($work+"--dry-run");return }
if (Test-Path -LiteralPath (Join-Path $env:NVNM_ROOT "STOP")) { throw "STOP is set" }
$src=".nxllm-dev\src\llama.cpp"
if (!(Test-Path "$src\include\llama.h") -or !(Test-Path ".nxllm-dev\build\engine-msvc\bin\llama.dll")) {
  throw "Prepare pinned b12774 and the normal MSVC build first. See docs/NVNM_REPRODUCIBILITY.md."
}
$files=@()
if ($Model -ne "sparse") { $files+="qwen2.5-0.5b-instruct-q4_k_m.gguf" }
if ($Model -ne "dense") { $files+="olmoe-1b-7b-0924-instruct-q4_k_m.gguf" }
foreach ($name in $files) {
  $destination=Join-Path $env:NVNM_ROOT "models\$name"
  $source=Join-Path $Models $name
  if (!(Test-Path -LiteralPath $destination)) {
    if (!(Test-Path -LiteralPath $source)) { throw "Missing $name. No downloads are performed." }
    $work+=@("--stage",$source)
  }
}
Invoke-ResearchStep python @("-B","-c","import sys,numpy;sys.path.insert(0,'research/nvnm');from safety import *;space(512*MB);ready(1024*MB,90)")
$env:NXLLM_BUILD_JOBS="1"
if ($Model -ne "dense" -and !(Test-Path (Join-Path $env:NVNM_ROOT "lazy\bin\llama.dll"))) {
  Invoke-ResearchStep ".\scripts\engine\build-lazy-stream.cmd" @($src,(Join-Path $env:NVNM_ROOT "lazy"))
}
Invoke-ResearchStep python ($runner+"build")
Invoke-ResearchStep python $work
if ($Model -ne "sparse") {
  Invoke-ResearchStep python @("-B","research/nvnm/responsiveness.py")
  Invoke-ResearchStep python ($runner+"report")
}
Invoke-ResearchStep python ($runner+"verify")
