#include "io.hpp"
using namespace nv15;
using namespace std;
static volatile uint64_t sink;
static unsigned char expected(size_t i){return (i*17+(i>>8)*31+7)&255;}
void validate(const char* p,size_t n,size_t off){
    for(size_t i=0;i<n;i++)check((unsigned char)p[i]==expected(i+off),"incorrect bytes");
}
PROCESS_MEMORY_COUNTERS_EX memory15(){
    PROCESS_MEMORY_COUNTERS_EX m{};m.cb=sizeof(m);
    check(GetProcessMemoryInfo(GetCurrentProcess(),(PROCESS_MEMORY_COUNTERS*)&m,sizeof(m)),"process counters");return m;
}
json stress(const string& path){
    DWORD before=0,after=0;GetProcessHandleCount(GetCurrentProcess(),&before);
    int rejected=0;
    auto refuse=[&](auto f){try{f();}catch(const exception&){++rejected;return;}throw runtime_error("unsafe acceptance");};
    auto prior=memory15();
    for(int k=0;k<20;++k){
        Source file(path);Page buf;buf.alloc(5*MiB);
        Request q[4];Owner o;auto gen=o.reserve();
        o.transition(gen,State::RESERVED,State::READING);
        refuse([&]{o.take(gen);});refuse([&]{o.reserve();});
        for(size_t i=0;i<4;i++){
            memset(buf.base+i*MiB,0xaa,MiB);
            q[i].issue(file,37+113*i+k,MiB-4096,buf.base+i*MiB,MiB,gen,false);
        }
        refuse([&]{q[0].finish(gen+1);});
        for(int i:{3,1,2,0}){
            q[i].finish(gen);
            validate(q[i].dest+q[i].pad,q[i].n,37+113*i+k);
            check((unsigned char)q[i].dest[MiB-1]==0xaa,"padding boundary");
        }
        o.transition(gen,State::READING,State::READY);
        {
            Lease held(o,gen);refuse([&]{o.reserve();});
            buf.protect(true);
            atomic<int> ok{0};
            auto read=[&]{for(int j=0;j<500;j++){
                Lease another(o,gen);
                if((unsigned char)buf.base[q[0].pad+j]==expected(37+k+j))ok++;
            }};
            thread a(read),b(read);a.join();b.join();check(ok==1000,"corruption under lease");
            buf.protect(false);
        }
        auto newer=o.reserve();refuse([&]{o.take(gen);});
        refuse([&]{q[0].issue(file,0,4096,buf.base+1,4096,newer,false);});
        refuse([&]{q[0].issue(file,file.length-2,4096,buf.base,8192,newer,false);});
        q[0].issue(file,file.length-73,73,buf.base,4096,newer,false);
        q[0].finish(newer);validate(buf.base+q[0].pad,73,file.length-73);
        buf.base[q[0].pad]^=1;refuse([&]{validate(buf.base+q[0].pad,73,file.length-73);});
        q[0].issue(file,0,MiB,buf.base,MiB,newer,false);q[0].cancel();
        check(!q[0].busy,"not cancelled");refuse([&]{q[0].finish(newer);});
    }
    GetProcessHandleCount(GetCurrentProcess(),&after);check(after<=before+3,"native handle growth");
    return {{"rejected",rejected},{"readers",20000},{"cycles",20},{"handlesBefore",before},{"handlesAfter",after},
            {"privateBefore",prior.PrivateUsage},{"privateAfter",memory15().PrivateUsage}};
}
int main(int argc,char** argv)try{
    check(argc==3,"fixture and block size");
    size_t n=stoull(argv[2]);
    if(!n){cout<<stress(argv[1]).dump();return 0;}
    check(n<=64*MiB&&n%4096==0,"block size");
    Source direct(argv[1]),buffered(argv[1],true);
    Mapping map(direct);View view;view.open(map,0,n+4096);
    Page a,b;a.alloc(n+4096);b.alloc(n+4096);
    memcpy(a.base,view.data,n+4096);
    Request q;q.bounce.alloc(n+4096);
    validate(a.base,n,0);
    json out=json::array();int loops=(int)clamp<size_t>(32*MiB/n,4,512);
    auto test=[&](string label,auto f,int repeat=0){
        int count=repeat?repeat:loops;
        vector<double> times;times.reserve(count);
        auto first=memory15();auto cpu=cpu_us();
        for(int i=0;i<count;i++){
            auto t=Clock::now();f(i);_ReadWriteBarrier();times.push_back(ms(t));
        }
        auto last=memory15();double sum=accumulate(times.begin(),times.end(),0.);
        out.push_back({{"operation",label},{"size",n},{"loops",count},{"ms",sum},{"cpuMs",(cpu_us()-cpu)/1000.},
            {"faults",last.PageFaultCount-first.PageFaultCount},{"latency",distribution(times)},
            {"ws",last.WorkingSetSize},{"private",last.PrivateUsage},{"opsPerSec",count*1000/max(sum,.000001)},
            {"MBps",n*double(count)/max(sum,.000001)/1000}});
    };
    test("reserve-commit-release",[&](int){Page p;p.alloc(n,false);});
    Page p;p.reserve(n);
    test("commit-decommit",[&](int){p.commit();p.discard();});
    test("commit-first-touch-decommit",[&](int){p.commit();p.touch();p.discard();});
    test("protect-pair",[&](int){b.protect(true,0,n);b.protect(false,0,n);});
    test("four-protect-pairs",[&](int){size_t stride=up(n/4,4096);for(size_t i=0;i<n;i+=stride){
        b.protect(true,i,min(n-i,stride));b.protect(false,i,min(n-i,stride));}});
    test("reuse-touch",[&](int){b.touch();});
    test("aligned-copy",[&](int){memcpy(b.base,a.base,n);});validate(b.base,n,0);
    test("unaligned-copy",[&](int){memcpy(b.base+3,a.base+37,n);});validate(b.base+3,n,37);
    test("mapped-scan",[&](int){uint64_t x=0;for(size_t i=0;i<n;i+=64)x+=(unsigned char)view.data[i];sink=x;});
    const char* volatile ptr=nullptr;
    test("bind-1024",[&](int){for(int i=0;i<1024;i++)ptr=i%2?a.base:b.base;sink=(unsigned char)*ptr;},128);
    for(int option=0;option<4;option++){
        size_t off=option==3?480:0;
        test(array<string,4>{"direct","bounce-copy","buffered","direct-prefix"}[option],[&](int i){
            q.issue(option==2?buffered:direct,off,n,b.base,b.bytes,i,option==1);q.finish(i);
            sink=(unsigned char)b.base[off+i%n];
        });
        validate(b.base+off,n,off);
    }
    cout<<out.dump()<<endl;
}catch(const exception& e){cerr<<e.what()<<endl;return 1;}
