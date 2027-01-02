param([string[]]$Stages,[string]$Guidance)
if([Environment]::MachineName -ne 'SERVER-OAH'){throw 'host'}
$ErrorActionPreference='Stop'
$guide='C:\ATLAS-Research\VELOCITY-GUIDANCE.md'
foreach($stage in $Stages){
 $null=Get-Content -LiteralPath $guide -Raw
 if((Get-FileHash $guide).Hash -ne $Guidance){throw 'Review new guidance before continuing'}
 $items=$stage -split ' '
 & "$env:BPM_RESOURCES\py\python.exe" -X utf8 watch.py @items
 if($LASTEXITCODE){throw "Paused $stage"}
}
