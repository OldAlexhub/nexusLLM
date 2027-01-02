"""Optional Windows PDH diagnostics. Missing values are null, mandatory disk and memory checks remain separate."""
import ctypes as c
from ctypes import wintypes as w
class Sample(c.Structure):
 _fields_=[('status',w.DWORD),('value',c.c_double)]
class Context:
 def __init__(self):
  self.lib=c.WinDLL('pdh')
  self.handle=w.HANDLE()
  self.counters={}
  if self.lib.PdhOpenQueryW(None,None,c.byref(self.handle)):return
  for key,path in dict(clock=r'\Processor Information(_Total)\Processor Frequency',performance=r'\Processor Information(_Total)\% Processor Performance',latency=r'\PhysicalDisk(0 C:)\Avg. Disk sec/Read',inputs=r'\Memory\Pages Input/sec',outputs=r'\Memory\Pages Output/sec',faults=r'\Memory\Page Faults/sec',cacheFaults=r'\Memory\Cache Faults/sec',pageReads=r'\Memory\Page Reads/sec',queue=r'\PhysicalDisk(0 C:)\Current Disk Queue Length',diskBusy=r'\PhysicalDisk(0 C:)\% Disk Time',standby=r'\Memory\Standby Cache Normal Priority Bytes',pagefile=r'\Paging File(_Total)\% Usage').items():
   h=w.HANDLE()
   if self.lib.PdhAddEnglishCounterW(self.handle,path,None,c.byref(h))==0:self.counters[key]=h
  self.lib.PdhCollectQueryData(self.handle)
 def sample(self):
  if not self.handle or self.lib.PdhCollectQueryData(self.handle):return {}
  def value(h):
   v=Sample()
   if not self.lib.PdhGetFormattedCounterValue(h,0x200,None,c.byref(v)) and v.status<=1:return v.value
  return {k:value(h) for k,h in self.counters.items()}
if __name__=='__main__':
 import time,platform
 if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
 a=Context();time.sleep(1);print(a.sample())

