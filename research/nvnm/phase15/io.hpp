#pragma once
#include "timing.hpp"
#include "memory.hpp"
#include <array>
#include <memory>
#include <atomic>
#include <filesystem>
#include <cstring>

namespace nv15 {
using measure::totals;
struct Handle {
    HANDLE h;
    explicit Handle(HANDLE value):h(value){check(h&&h!=INVALID_HANDLE_VALUE,"Windows handle");}
    ~Handle(){CloseHandle(h);}
    Handle(const Handle&)=delete;
};

struct Page {
    char *base=nullptr;
    size_t bytes=0;
    Page()=default;
    Page(const Page&)=delete;
    ~Page(){if(base)VirtualFree(base,0,MEM_RELEASE);}
    void reserve(size_t n){
        check(!base&&n,"reservation");
        base=(char*)TIMED(reserve,VirtualAlloc(nullptr,n,MEM_RESERVE,PAGE_NOACCESS));
        check(base,"address space");bytes=n;
    }
    void commit(){
        check(TIMED(commit,VirtualAlloc(base,bytes,MEM_COMMIT,PAGE_READWRITE))==base,"commit");
    }
    void touch(){
        measure::Timer t(totals.firstTouch);
        for(size_t i=0;i<bytes;i+=4096)static_cast<volatile char*>(base)[i]=0;
    }
    void alloc(size_t n,bool warm=true){reserve(n);commit();if(warm)touch();}
    void discard(){check(TIMED(decommit,VirtualFree(base,bytes,MEM_DECOMMIT)),"decommit");}
    void protect(bool ro,size_t off=0,size_t n=0){
        if(!n)n=bytes;
        check(n<=bytes&&off<=bytes-n,"protection span");
        DWORD prior;
        check(TIMED(protect,VirtualProtect(base+off,n,ro?PAGE_READONLY:PAGE_READWRITE,&prior)),"protection");
    }
};
struct Source {
    Handle file;
    size_t sector,length,granularity;
    explicit Source(const std::string& path,bool buffered=false):
       file(CreateFileW(std::filesystem::u8path(path).c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,
           OPEN_EXISTING,FILE_FLAG_OVERLAPPED|(buffered?0:FILE_FLAG_NO_BUFFERING),nullptr)){
        FILE_STORAGE_INFO f{};SYSTEM_INFO s{};GetSystemInfo(&s);
        check(s.dwPageSize==4096&&GetFileInformationByHandleEx(file.h,FileStorageInfo,&f,sizeof(f)),"storage geometry");
        granularity=s.dwAllocationGranularity;
        sector=buffered?1:std::max({f.LogicalBytesPerSector,f.PhysicalBytesPerSectorForAtomicity,f.PhysicalBytesPerSectorForPerformance});
        check(sector&&sector<=4096&&!(sector&(sector-1)),"unsupported sector");
        LARGE_INTEGER n{};check(GetFileSizeEx(file.h,&n)&&n.QuadPart>0,"invalid source");length=n.QuadPart;
    }
};
struct Mapping {
    Handle map;
    size_t granularity,length;
    explicit Mapping(Source& f):map(CreateFileMappingW(f.file.h,nullptr,PAGE_READONLY,0,0,nullptr)),
        granularity(f.granularity),length(f.length){}
};
struct View {
    const char* base=nullptr;
    const char* data=nullptr;
    size_t size=0;
    View()=default;
    View(const View&)=delete;
    void close(){if(base){UnmapViewOfFile(base);base=data=nullptr;}}
    ~View(){close();}
    void open(Mapping& m,size_t offset,size_t n,bool hint=false){
        measure::Timer interval(totals.mapping);
        check(!base&&n&&n<=m.length&&offset<=m.length-n,"map range");
        size_t pad=offset%m.granularity,begin=offset-pad;size=n+pad;
        base=(char*)MapViewOfFile(m.map.h,FILE_MAP_READ,DWORD(begin>>32),DWORD(begin),size);
        check(base,"map");data=base+pad;
        if(hint){
            WIN32_MEMORY_RANGE_ENTRY range{(PVOID)base,size};
            auto pre=(decltype(&PrefetchVirtualMemory))GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"PrefetchVirtualMemory");
            check(pre&&pre(GetCurrentProcess(),1,&range,0),"mapped prefetch unavailable");
        }
    }
};
inline size_t resident(const char* base,size_t bytes){
    std::vector<PSAPI_WORKING_SET_EX_INFORMATION> query((bytes+4095)/4096);
    for(size_t i=0;i<query.size();i++)query[i].VirtualAddress=(PVOID)(base+4096*i);
    check(QueryWorkingSetEx(GetCurrentProcess(),query.data(),DWORD(query.size()*sizeof(query[0]))),"working set");
    size_t total=0;for(auto& q:query)if(q.VirtualAttributes.Valid)total+=4096;return total;
}
struct Request {
    Handle event{CreateEventW(nullptr,TRUE,FALSE,nullptr)};
    OVERLAPPED op{};
    Page bounce;
    HANDLE file=nullptr;
    Clock::time_point submitted;
    size_t pad=0,n=0,aligned=0;
    char* dest=nullptr;
    bool busy=false,copy=false;
    u64 generation=0;
    Request()=default;
    Request(const Request&)=delete;
    ~Request(){cancel();}
    void cancel() noexcept {
        if(!busy)return;
        measure::Timer t(totals.cancel);
        CancelIoEx(file,&op);DWORD got=0;
        GetOverlappedResult(file,&op,&got,TRUE);
        busy=false;
    }
    void issue(Source& f,size_t offset,size_t length,char* target,size_t capacity,u64 gen,bool stage){
        char* buffer=nullptr;
        {
            measure::Timer t(totals.prep);
            check(!busy&&length&&length<=f.length&&offset<=f.length-length,"invalid request");
            n=length;pad=offset%f.sector;aligned=up(n+pad,f.sector);
            check(aligned<=MAXDWORD&&aligned<=capacity&&target,"request too large");
            dest=target;generation=gen;file=f.file.h;copy=stage;
            if(copy)check(bounce.bytes>=aligned,"bounce too small");
            buffer=copy?bounce.base:target;
            check(uintptr_t(buffer)%f.sector==0,"address alignment");
            op={};op.hEvent=event.h;check(ResetEvent(event.h),"reset");
            offset-=pad;op.Offset=DWORD(offset);op.OffsetHigh=DWORD(offset>>32);
        }
        submitted=Clock::now();
        measure::Timer t(totals.submit);
        BOOL ok=ReadFile(file,buffer,DWORD(aligned),nullptr,&op);
        check(ok||GetLastError()==ERROR_IO_PENDING,"submission failed");busy=true;
    }
    bool signaled()const{return busy&&WaitForSingleObject(event.h,0)==WAIT_OBJECT_0;}
    double finish(u64 gen){
        check(busy&&generation==gen,"stale read");
        auto start=Clock::now();
        check(WaitForSingleObject(event.h,30000)==WAIT_OBJECT_0,"read stalled");
        DWORD got=0;
        auto ok=GetOverlappedResult(file,&op,&got,TRUE);
        busy=false;
        double wait=ms(start);
        if(measure::enabled)totals.retire.add(start);
        check(ok&&got>=pad+n&&got<=aligned,"partial read");
        if(copy)TIMED(copy,memcpy(dest,bounce.base+pad,n));
        return wait;
    }
};
enum class State { FREE, RESERVED, READING, READY, IN_USE, RETIRING, EVICTABLE, FAILED };
struct Owner {
    State state=State::FREE;
    unsigned refs=0;
    u64 generation=0;
    std::mutex mu;
    u64 reserve(){
        std::lock_guard guard(mu);
        check(!refs&&(state==State::FREE||state==State::EVICTABLE),"slot busy");
        state=State::RESERVED;return ++generation;
    }
    void transition(u64 gen,State from,State to){
        std::lock_guard guard(mu);check(gen==generation&&state==from&&!refs,"slot transition");state=to;
    }
    void take(u64 gen){
        std::lock_guard guard(mu);
        check(gen==generation&&(state==State::READY||state==State::IN_USE||state==State::EVICTABLE),"stale or incomplete slot");
        ++refs;state=State::IN_USE;
    }
    void drop(u64 gen){
        std::lock_guard guard(mu);check(gen==generation&&state==State::IN_USE&&refs,"stale release");
        if(!--refs){state=State::RETIRING;state=State::EVICTABLE;}
    }
};
struct Lease {
    Owner& owner;u64 gen;
    Lease(Owner& o,u64 g):owner(o),gen(g){owner.take(gen);}
    Lease(const Lease&)=delete;
    ~Lease(){owner.drop(gen);}
};
}
