"""Optional read-only local PDH sample during the separate responsiveness workload."""

import ctypes as ct


class Value(ct.Structure):
    _fields_ = [("status", ct.c_ulong), ("n", ct.c_double)]


class Queue:
    def __init__(self, index, drive):
        self.pdh = ct.windll.pdh
        self.handle = ct.c_void_p()
        self.counter = ct.c_void_p()
        name = rf"\PhysicalDisk({index} {drive}:)\Current Disk Queue Length"
        self.active = not self.pdh.PdhOpenQueryW(
            None, 0, ct.byref(self.handle)
        ) and not self.pdh.PdhAddEnglishCounterW(
            self.handle, name, 0, ct.byref(self.counter)
        )

    def sample(self):
        v = Value()
        if (
            self.active
            and not self.pdh.PdhCollectQueryData(self.handle)
            and not self.pdh.PdhGetFormattedCounterValue(
                self.counter, 0x200, None, ct.byref(v)
            )
            and v.status in (0, 1)
        ):
            return v.n

    def close(self):
        if self.handle:
            self.pdh.PdhCloseQuery(self.handle)
