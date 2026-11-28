# Read-only resource sampler for benchmarks (Windows). Prints one JSON object per interval.
# Process metrics come from the perf counters of the target PID; system metrics include all processes.
# Nothing is changed on the system.
param([int]$TargetPid = 0, [int]$IntervalMs = 1000)
$ErrorActionPreference = "SilentlyContinue"
while ($true) {
  $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $mem = Get-CimInstance Win32_PerfRawData_PerfOS_Memory
  $os = Get-CimInstance Win32_OperatingSystem
  $disk = Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"
  $page = Get-CimInstance Win32_PageFileUsage | Measure-Object -Property CurrentUsage -Sum
  $proc = $null
  if ($TargetPid -gt 0) { $proc = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter "IDProcess=$TargetPid" }
  $o = [ordered]@{
    t = $t
    availableBytes = [int64]$mem.AvailableBytes
    standbyBytes = [int64]$mem.StandbyCacheNormalPriorityBytes + [int64]$mem.StandbyCacheReserveBytes + [int64]$mem.StandbyCacheCoreBytes
    modifiedBytes = [int64]$mem.ModifiedPageListBytes
    systemCacheBytes = [int64]$mem.CacheBytes
    committedBytes = [int64]$mem.CommittedBytes
    pagesInputTotal = [int64]$mem.PagesInputPersec
    totalPhysicalBytes = [int64]$os.TotalVisibleMemorySize * 1024
    pagefileUsedMb = [int64]$page.Sum
    diskReadBytesTotal = [int64]$disk.DiskReadBytesPersec
    procAlive = $null -ne $proc
  }
  if ($proc) {
    $o.procWorkingSet = [int64]$proc.WorkingSet
    $o.procWorkingSetPrivate = [int64]$proc.WorkingSetPrivate
    $o.procPrivateBytes = [int64]$proc.PrivateBytes
    $o.procPageFaultsTotal = [int64]$proc.PageFaultsPersec
    $o.procIoReadBytesTotal = [int64]$proc.IOReadBytesPersec
    $o.procCpuTime100ns = [int64]$proc.PercentProcessorTime
  }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds $IntervalMs
}
