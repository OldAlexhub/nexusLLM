// Contracts: https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-readfile
// https://learn.microsoft.com/windows/win32/api/ioapiset/nf-ioapiset-cancelioex
// https://learn.microsoft.com/windows/win32/api/ioapiset/nf-ioapiset-getoverlappedresult
#define NOMINMAX
#include <windows.h>
#include "aligned-reader.h"
#include <algorithm>
#include <array>
#include <chrono>
#include <stdexcept>

namespace {
using clock_type = std::chrono::steady_clock;
double elapsed(clock_type::time_point start) {
    return std::chrono::duration<double,std::milli>(clock_type::now()-start).count();
}
void require(bool ok,const char * message) { if(!ok)throw std::runtime_error(message); }
std::wstring wide(const std::string & path) {
    const int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,path.data(),(int)path.size(),nullptr,0);
    require(n>0,"model path is not UTF-8");
    std::wstring out(n,L'\0');
    require(MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,path.data(),(int)path.size(),out.data(),n)==n,"cannot convert model path");
    return out;
}
}
struct nexus_aligned_reader::impl {
    struct slot {
        OVERLAPPED operation{};
        char * buffer=nullptr;
        bool busy=false;
        DWORD synchronous_bytes=0;
        size_t requested=0;
        clock_type::time_point start;
    };
    HANDLE file=INVALID_HANDLE_VALUE;
    std::array<slot,4> queue{}; // Never moved/resized while Windows owns an OVERLAPPED pointer.
    size_t sector=0,capacity=0;
    uint64_t length=0;
    unsigned count=1,active=0,peak=0;
    bool asynchronous=false;

    void cancel_all() noexcept {
        if(file==INVALID_HANDLE_VALUE)return;
        if(asynchronous) {
            for(auto & s:queue)if(s.busy)CancelIoEx(file,&s.operation);
            // CancelIoEx requests cancellation; it does NOT wait. Drain even on ERROR_NOT_FOUND
            // (completion may have raced cancellation) before reusing/freeing buffers or events.
            for(auto & s:queue)if(s.busy) {
                DWORD ignored=0;
                GetOverlappedResult(file,&s.operation,&ignored,TRUE);
            }
        }
        for(auto & s:queue)s.busy=false;
        active=0;
    }
    ~impl() {
        cancel_all();
        for(auto & s:queue) {
            if(s.buffer)VirtualFree(s.buffer,0,MEM_RELEASE);
            if(s.operation.hEvent)CloseHandle(s.operation.hEvent);
        }
        if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);
    }
};
nexus_aligned_reader::nexus_aligned_reader(const std::string & path,unsigned depth):p(new impl) {
    require(depth==0 || depth==1 || depth==2 || depth==4,"I/O depth must be 0 (sync), 1, 2 or 4");
    p->count=std::max(1u,depth);p->asynchronous=depth>0;
    p->file=CreateFileW(wide(path).c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
        FILE_FLAG_NO_BUFFERING|(p->asynchronous ? FILE_FLAG_OVERLAPPED : 0),nullptr);
    require(p->file!=INVALID_HANDLE_VALUE,"cannot open model for unbuffered read-only access");
    FILE_STORAGE_INFO info{};SYSTEM_INFO system{};GetSystemInfo(&system);
    require(GetFileInformationByHandleEx(p->file,FileStorageInfo,&info,sizeof(info))!=0,"cannot determine sector alignment");
    p->sector=std::max({info.LogicalBytesPerSector,info.PhysicalBytesPerSectorForAtomicity,info.PhysicalBytesPerSectorForPerformance});
    require(p->sector && (p->sector&(p->sector-1))==0 && p->sector<=system.dwAllocationGranularity,"unsupported sector alignment");
    LARGE_INTEGER length{};
    require(GetFileSizeEx(p->file,&length)!=0 && length.QuadPart>0,"cannot measure model length");p->length=length.QuadPart;
}
nexus_aligned_reader::~nexus_aligned_reader()=default;
void nexus_aligned_reader::allocate(size_t bytes) {
    require(p->capacity==0 && bytes>0 && bytes%p->sector==0 && bytes<=128*1024*1024/p->count,"invalid or excessive staging buffer allocation (128 MiB total maximum)");
    p->capacity=bytes;
    for(unsigned i=0;i<p->count;i++) {
        auto & s=p->queue[i];
        s.buffer=(char *)VirtualAlloc(nullptr,bytes,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
        require(s.buffer!=nullptr,"cannot allocate aligned read buffer");
        if(p->asynchronous) {
            s.operation.hEvent=CreateEventW(nullptr,TRUE,FALSE,nullptr);
            require(s.operation.hEvent!=nullptr,"cannot create I/O completion event");
        }
    }
}
void nexus_aligned_reader::issue(unsigned index,uint64_t offset,size_t bytes) {
    require(index<p->count && p->capacity>0,"invalid I/O slot or missing buffers");
    auto & s=p->queue[index];
    require(!s.busy && bytes>0 && bytes<=p->capacity && bytes<=MAXDWORD && bytes%p->sector==0 && offset%p->sector==0 && offset<=INT64_MAX-bytes,"invalid or busy aligned read");
    s.requested=bytes;s.start=clock_type::now();
    if(p->asynchronous) {
        const HANDLE event=s.operation.hEvent;s.operation={};s.operation.hEvent=event;
        require(ResetEvent(event)!=0,"cannot reset completion event");
        s.operation.Offset=(DWORD)offset;s.operation.OffsetHigh=(DWORD)(offset>>32);
        const BOOL ok=ReadFile(p->file,s.buffer,(DWORD)bytes,nullptr,&s.operation);
        require(ok || GetLastError()==ERROR_IO_PENDING,"cannot start asynchronous expert read");
    } else {
        LARGE_INTEGER position{};position.QuadPart=(LONGLONG)offset;
        require(SetFilePointerEx(p->file,position,nullptr,FILE_BEGIN)!=0,"cannot seek to expert data");
        require(ReadFile(p->file,s.buffer,(DWORD)bytes,&s.synchronous_bytes,nullptr)!=0,"synchronous expert read failed");
    }
    s.busy=true;p->peak=std::max(p->peak,++p->active);
}
nexus_aligned_reader::result nexus_aligned_reader::finish(unsigned index,size_t minimum) {
    require(index<p->count,"invalid completion slot");auto & s=p->queue[index];
    require(s.busy && minimum>0 && minimum<=s.requested,"invalid read completion");
    const auto wait_start=clock_type::now();DWORD got=s.synchronous_bytes;
    if(p->asynchronous) {
        require(WaitForSingleObject(s.operation.hEvent,30000)==WAIT_OBJECT_0,"expert read exceeded 30-second completion deadline");
        const BOOL ok=GetOverlappedResult(p->file,&s.operation,&got,TRUE);
        s.busy=false;p->active--;
        require(ok!=0,"asynchronous expert read failed");
    } else { s.busy=false;p->active--; }
    require(got>=minimum,"expert read was incomplete");
    return {s.buffer,got,elapsed(s.start),p->asynchronous ? elapsed(wait_start) : 0};
}
void nexus_aligned_reader::cancel_all() noexcept { p->cancel_all(); }
size_t nexus_aligned_reader::alignment() const { return p->sector; }
uint64_t nexus_aligned_reader::file_bytes() const { return p->length; }
size_t nexus_aligned_reader::buffer_bytes() const { return p->capacity*p->count; }
unsigned nexus_aligned_reader::slots() const { return p->count; }
unsigned nexus_aligned_reader::outstanding() const { return p->active; }
unsigned nexus_aligned_reader::peak_outstanding() const { return p->peak; }
