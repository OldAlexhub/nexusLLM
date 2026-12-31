#include "memory.hpp"
#include <atomic>
#include <cstring>
using namespace std;
static volatile u64 sink;
static unsigned char pattern(size_t k){return (k*17+(k>>8)*31+7)&255;}
json tests(string path){
 size_t handles=0;DWORD before,after;GetProcessHandleCount(GetCurrentProcess(),&before);
 int errors=0;
 auto reject=[&](auto f){try{f();}catch(const exception&){errors++;return;}throw runtime_error("missing rejection");};
 reject([&]{NeuralMemoryManager a(path+".absent",MiB,4096,0,"lru");});
 for(int i=0;i<12;i++){
   NeuralMemoryManager a(path,32*4096,4096,4,"lfu");
   reject([&]{a.register_region("empty",1,0,4096);});
   reject([&]{a.register_region("overflow",SIZE_MAX,5,4096);});
   auto id=a.register_region("test",37,MiB-37,4096);
   vector<char> tmp(9000);
   reject([&]{a.read(id,MiB-38,tmp.data(),2);});
   auto& first=a.block(id,0);a.pin_block(first);a.acquire_block(first);
   check(!a.evict_block(first),"evicted active");a.release_block(first);
   check(!a.evict_block(first),"evicted pin");a.unpin_block(first);check(a.evict_block(first),"eviction");
   atomic<bool> ok{true};
   auto work=[&](int n){
    mt19937 gen(112+n);vector<unsigned char> out(8193);
    for(int j=0;j<100;j++){
     size_t off=j?gen()%(MiB-37-out.size()):MiB-37-out.size();
     a.read(id,off,out.data(),out.size());
     for(size_t k=0;k<out.size();k++)if(out[k]!=pattern(37+off+k))ok=false;
    }
   };
   thread x(work,1),y(work,2);x.join();y.join();check(ok,"pattern");
   for(int j=0;j<4;j++)a.prefetch_block(a.block(id,j+180));
   a.shutdown();check(a.get_statistics()["committed_bytes"]==0,"release");
   reject([&]{a.acquire_block(first);});
 }
 GetProcessHandleCount(GetCurrentProcess(),&after);
 check(after<=before+3,"leaked handles");return {{"randomReads",2400},{"cancellationCycles",12},{"rejections",errors},{"handlesBefore",before},{"handlesAfter",after}};
}
json ram(size_t bytes,int threads,const string& op){
 size_t count=bytes/8;vector<u64>a(count),b(count);
 mt19937_64 rng(42);
 if(op=="random"){
  iota(b.begin(),b.end(),0);shuffle(b.begin(),b.end(),rng);
  for(size_t i=0;i<count;i++)a[b[i]]=b[(i+1)%count];
 }else for(size_t i=0;i<count;i++)a[i]=rng();
 vector<thread> pool;vector<u64> sums(threads);atomic<int> ready(0);atomic<bool> go(false);
 const int loops=op=="random"?1:bytes<MiB?512:4;
 size_t hops=min<size_t>(count,500000);
 for(int i=0;i<threads;i++)pool.emplace_back([&,i]{
    size_t from=count*i/threads,to=count*(i+1)/threads;u64 sum=i;
    ready++;while(!go.load())_mm_pause();
    for(int k=0;k<loops;k++){
      if(op=="random"){for(size_t j=0;j<hops;j++)sum=a[sum];}
      else if(op=="copy")memcpy(b.data()+from,a.data()+from,(to-from)*8);
      else if(op=="write")fill(b.data()+from,b.data()+to,k+i+1);
      else sum+=accumulate(a.data()+from,a.data()+to,u64(0));
      _ReadWriteBarrier();
    }
    sums[i]=sum;
 });
 while(ready!=threads)this_thread::yield();auto t=Clock::now();go=true;
 for(auto& w:pool)w.join();double dt=ms(t);sink=accumulate(b.begin(),b.end(),accumulate(sums.begin(),sums.end(),u64(0)));
 size_t n=op=="random"?threads*hops*8:bytes*loops;
 return {{"type","ram"},{"op",op},{"size",bytes},{"bytes",n},{"threads",threads},{"loops",loops},{"ms",dt},{"MBps",n/dt/1000},{"nsPerHop",op=="random"?dt*1e6/hops:0},{"checksum",sink+0}};
}
struct mapped {
 HANDLE h=INVALID_HANDLE_VALUE,m=nullptr;char* ptr=nullptr;
 ~mapped(){if(ptr)UnmapViewOfFile(ptr);if(m)CloseHandle(m);if(h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
json disk(const string& path,string mode,size_t size,int q,string pattern,int rounds){
 mapped map;unique_ptr<nexus_aligned_reader> r;vector<char> b;
 u64 length=0,seed=0;
 if(mode=="direct"){
   r=make_unique<nexus_aligned_reader>(path,q==1?0:q);
   check(size%r->alignment()==0,"alignment");r->allocate(size);length=r->file_bytes();
 }else{
   map.h=CreateFileA(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
   LARGE_INTEGER n;check(GetFileSizeEx(map.h,&n),"open file");length=n.QuadPart;b.resize(size);
   if(mode=="map"){
    map.m=CreateFileMapping(map.h,nullptr,PAGE_READONLY,0,0,nullptr);
    map.ptr=(char*)MapViewOfFile(map.m,FILE_MAP_READ,0,0,0);check(map.ptr,"mapping");
   }
 }
 check(length>=size && q>=1 && q<=32 && rounds>0,"storage args");
 size_t count=length/size;mt19937 gen(42);vector<double>lat;
 vector<size_t> which(rounds);
 for(int i=0;i<rounds;i++){
   size_t x=i%count;
   if(pattern=="random")x=gen()%count;
   if(pattern=="hot")x=gen()%(i%5?min<size_t>(4,count):count);
   if(pattern=="kv")x=(i/8+count-1-i%min<size_t>(count,8))%count;
   which[i]=x*size;
 }
 vector<Clock::time_point> start(q);
 auto issue=[&](int i){start[i%q]=Clock::now();r->issue(i%q,which[i],size);};
 auto cpu=cpu_us();auto t=Clock::now();double wait=0;
 if(r)for(int i=0;i<min(q,rounds);i++)issue(i);
 for(int i=0;i<rounds;i++){
   auto t1=Clock::now();const char* p=b.data();
   if(r){
     auto done=r->finish(i%q,size);p=done.data;wait+=done.wait_ms;
     lat.push_back(ms(start[i%q]));
   }else{
     if(map.ptr)memcpy(b.data(),map.ptr+which[i],size);
     else{
       LARGE_INTEGER pos;pos.QuadPart=which[i];DWORD got=0;
       check(SetFilePointerEx(map.h,pos,nullptr,FILE_BEGIN)&&ReadFile(map.h,b.data(),DWORD(size),&got,nullptr)&&got==size,"short read");
     }
     lat.push_back(ms(t1));
   }
   seed+=uint8_t(p[i%size]);if(r&&i+q<rounds)issue(i+q);
 }
 double dt=ms(t);return {{"type","disk"},{"mode",mode},{"pattern",pattern},{"fileBytes",length},{"block",size},{"q",q},{"requests",rounds},{"ms",dt},{"bytes",size*rounds},{"MBps",size*rounds/dt/1000},{"iops",rounds*1000/dt},{"latencyMs",distribution(lat)},{"cpuMs",(cpu_us()-cpu)/1000.},{"retireWaitMs",wait},{"checksum",seed}};
}
json replay(string path,string trace,size_t cap,unsigned q,string policy){
 ifstream in(trace);size_t index;vector<size_t> ids;while(in>>index)ids.push_back(index);
 check(!ids.empty(),"empty trace");
 NeuralMemoryManager a(path,cap,MiB,q,policy);
 auto id=a.register_region("trace",0,128*MiB,MiB);
 auto t=Clock::now();u64 sum=0;
 for(auto i:ids){
   auto& b=a.block(id,i%128);
   sum+=a.acquire_block(b)[17];a.release_block(b);
   if(policy=="adaptive")a.adapt(available(),u64(6144)*MiB);
 }
 double dt=ms(t);json j=a.get_statistics();
 j.update({{"type","replay"},{"ms",dt},{"MBps",ids.size()*MiB/dt/1000},{"checksum",sum}});
 return j;
}
int main(int argc,char** v){
 try{
  check(argc>=2,"operation");string op=v[1];json out;
  if(op=="test"&&argc==3)out=tests(v[2]);
  else if(op=="ram"&&argc==5)out=ram(stoull(v[2]),stoi(v[3]),v[4]);
  else if(op=="io"&&argc==8)out=disk(v[2],v[3],stoull(v[4]),stoi(v[5]),v[6],stoi(v[7]));
  else if(op=="replay"&&argc==7)out=replay(v[2],v[3],stoull(v[4])*MiB,stoi(v[5]),v[6]);
  else if(op=="isa"){
   int regs[4];__cpuidex(regs,7,0);
   out={{"avx",IsProcessorFeaturePresent(PF_AVX_INSTRUCTIONS_AVAILABLE)!=0},{"avx2",IsProcessorFeaturePresent(PF_AVX2_INSTRUCTIONS_AVAILABLE)!=0},{"avx512f",!!(regs[1]&(1<<16))},{"avxVnni",false}};
   __cpuidex(regs,7,1);out["avxVnni"]=!!(regs[0]&16);
  }else throw runtime_error("invalid args");
  cout<<out.dump()<<endl;
 }catch(const exception&e){cerr<<e.what()<<endl;return 1;}
}
