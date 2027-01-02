import ctypes as ct,uuid
def boot():
 b=ct.create_string_buffer(64)
 if ct.windll.ntdll.NtQuerySystemInformation(90,b,len(b),None)!=0:raise RuntimeError('boot identity unavailable')
 v=uuid.UUID(bytes_le=b.raw[:16])
 if not v.int:raise RuntimeError('empty boot id')
 return str(v)
