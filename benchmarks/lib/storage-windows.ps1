param([Parameter(Mandatory=$true)][string]$TargetPath)
$ErrorActionPreference = 'Stop'
# Report device class and filesystem only. Never publish volume labels, serials or user paths.
$root = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($TargetPath))
if ($root -notmatch '^([A-Za-z]):\\$') {
    @{ status = 'unavailable'; reason = 'No local drive letter (possibly a network path)' } | ConvertTo-Json -Compress
    exit 0
}
$letter = $Matches[1]
$volume = Get-Volume -DriveLetter $letter
$disk = Get-Partition -DriveLetter $letter | Get-Disk
if (@($disk).Count -ne 1) { throw 'The volume does not identify one disk' }
$physical = @(Get-PhysicalDisk | Where-Object { $_.FriendlyName -eq $disk.FriendlyName })
$media = if ($physical.Count -eq 1) { [string]$physical[0].MediaType } else { 'Unspecified' }
@{
    status = 'reported'
    drive = $letter + ':'
    filesystem = [string]$volume.FileSystem
    deviceModel = [string]$disk.FriendlyName
    busType = [string]$disk.BusType
    mediaType = $media
} | ConvertTo-Json -Compress
