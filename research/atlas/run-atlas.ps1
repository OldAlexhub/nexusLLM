[CmdletBinding()]
param(
 [ValidateSet('Inspect','Audit','Build','Calibrate','DiscoverModels','Validate','Benchmark','AnalyzeTraces','Optimize','TestCapacity','TestReuse','EvaluateIntelligence','TestIntegration','Endurance','Analyze','GeneratePaper','All','Resume','DryRun')]
 [string]$Operation='DryRun',
 [ValidateSet('MOHAMEDGAD','SERVER-OAH')][string]$ExpectedHost=$env:COMPUTERNAME,
 [ValidateSet(15,60,240,480,1440)][int]$Minutes=15,
 [ValidateRange(8192,28672)][int]$StorageMiB=8192,
 [ValidateRange(6144,65536)][int]$ReserveMiB=6144,
 [ValidateRange(32,2048)][int]$FreeGiB=32,
 [switch]$StageQwen
)
$ErrorActionPreference='Stop'
if($ExpectedHost -ne $env:COMPUTERNAME){throw 'Host mismatch'}
if($StageQwen -and $StorageMiB -lt 25000){throw 'Explicit space budget needed for the local Qwen copy'}
$old=@{}
$settings=@{NVNM_STORAGE_MIB=$StorageMiB;NVNM_RESERVE_MIB=[Math]::Max($ReserveMiB,[int]$env:NVNM_RESERVE_MIB);NVNM_DISK_GIB=[Math]::Max($FreeGiB,[int]$env:NVNM_DISK_GIB);OPENBLAS_NUM_THREADS=1;PYTHONUTF8=1}
Push-Location (Join-Path $PSScriptRoot '../..')
try{
 foreach($key in $settings.Keys){
   $old[$key]=[Environment]::GetEnvironmentVariable($key,'Process')
   [Environment]::SetEnvironmentVariable($key,[string]$settings[$key],'Process')
 }
 $params=@('-B','research/atlas/runner.py',$Operation,$ExpectedHost,$Minutes)
 if($StageQwen){$params+='--stage-qwen'}
 & python.exe @params
 if($LASTEXITCODE){throw "ATLAS returned $LASTEXITCODE. See host receipts for incomplete stages."}
} finally {
 foreach($key in $old.Keys){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
 Pop-Location
}
