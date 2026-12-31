param([string]$Root)
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
$drive=[IO.Path]::GetPathRoot($Root).Substring(0,1)
$disk=Get-Partition -DriveLetter $drive | Get-Disk
$physical=Get-PhysicalDisk | Where-Object {[int]$_.DeviceId -eq $disk.Number}
$perf=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
@{
 host=$env:COMPUTERNAME; server=($env:COMPUTERNAME -eq 'SERVER-OAH')
 machine=Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model,AutomaticManagedPagefile,TotalPhysicalMemory
 cpu=Get-CimInstance Win32_Processor | Select-Object Name,AddressWidth,NumberOfCores,NumberOfLogicalProcessors,L3CacheSize,MaxClockSpeed
 ram=@(Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType)
 os=Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture,FreePhysicalMemory,TotalVisibleMemorySize
 disk=$disk|Select-Object Number,Model,FriendlyName,Manufacturer,FirmwareVersion,BusType,LogicalSectorSize,PhysicalSectorSize,Size,HealthStatus
 media=[string]$physical.MediaType; bus=[string]$disk.BusType
 volume=Get-Volume -DriveLetter $drive |Select-Object DriveLetter,FileSystem,Size,SizeRemaining
 health=$physical|Get-StorageReliabilityCounter|Select-Object Wear,Temperature,TemperatureMax,PowerOnHours,ReadErrorsTotal,WriteErrorsTotal
 cpuTemperature=$null
 memory=$perf|Select-Object AvailableBytes,CacheBytes,CommittedBytes,CommitLimit,PagesInputPersec,StandbyCacheCoreBytes,StandbyCacheNormalPriorityBytes,StandbyCacheReserveBytes
 pageFiles=@(Get-CimInstance Win32_PageFileUsage | Select-Object Name,AllocatedBaseSize,CurrentUsage,PeakUsage)
 tools=@(Get-Command cl,cmake,ninja,g++,clang++,python,node |Select-Object -ExpandProperty Name)
 buildTools=@(Get-ChildItem 'C:\Program Files (x86)\Microsoft Visual Studio\*\BuildTools\VC\Tools\MSVC' -Directory|Select-Object -ExpandProperty Name)
} | ConvertTo-Json -Depth 5 -Compress
