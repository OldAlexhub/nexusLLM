#include "timing.hpp"
#pragma once
#define NOMINMAX
#include <windows.h>
#include <psapi.h>
#include <intrin.h>
#include "aligned-reader.h"
#include "nlohmann/json.hpp"
#include <chrono>
#include <deque>
#include <mutex>
#include <set>
#include <algorithm>
#include <numeric>
#include <random>
#include <thread>
#include <map>
#include <fstream>
#include <iostream>
using json=nlohmann::json;
using Clock=std::chrono::steady_clock;
using u64=uint64_t;
constexpr size_t MiB=1<<20;
inline double ms(Clock::time_point t){return std::chrono::duration<double,std::milli>(Clock::now()-t).count();}
inline void check(bool b,const char* why){if(!b)throw std::runtime_error(why);}
inline size_t up(size_t n,size_t a){check(a && n<=SIZE_MAX-a,"alignment overflow");return (n+a-1)/a*a;}
inline u64 available(){MEMORYSTATUSEX m{sizeof(m)};check(GlobalMemoryStatusEx(&m),"memory status");return m.ullAvailPhys;}
inline u64 cpu_us(){FILETIME c,e,k,u;GetProcessTimes(GetCurrentProcess(),&c,&e,&k,&u);
 auto ticks=[](FILETIME t){return u64(t.dwHighDateTime)<<32|t.dwLowDateTime;};return (ticks(k)+ticks(u))/10;}
inline json distribution(std::vector<double> a){
 if(a.empty())return nullptr;
 std::sort(a.begin(),a.end());
 auto p=[&](double q){return a[size_t(ceil(q*a.size()))-1];};
 return {{"n",a.size()},{"p50",p(.5)},{"p95",p(.95)},{"p99",p(.99)},{"max",a.back()}};
}
// One file per pool. The base address remains stable for ggml. Commitment
// is charged before I/O and released only after the final consumer retires.
class NeuralMemoryManager {
public:
 struct Block {
  size_t id,region,offset,bytes,charge; char* ptr;
  size_t refs=0,pins=0,frequency=0,last=0;
  int slot=-1; bool valid=false,predicted=false; double cost=0;
 };
 struct Region {std::string name;size_t offset,length,stride,first;char* base;};
private:
 std::recursive_mutex mu;
 nexus_aligned_reader io;
 size_t page,sector,ceiling,limit,used=0,peak=0,tick=0;
 std::string policy;
 std::deque<Region> regions;
 std::deque<Block> blocks;
 std::vector<Block*> pending;
 std::set<size_t> resident;
 bool stopped=false,failed=false;
 u64 requests=0,hits=0,hitBytes=0,useful=0,evicted=0,reads=0,transferred=0;
 u64 predictions=0,consumed=0,wasted=0,squeezes=0;
 double wait=0,service=0,copy=0;
public:
 NeuralMemoryManager(const std::string& file,size_t cap,size_t largest,unsigned depth,std::string pol):
   io(file,depth),ceiling(cap),limit(cap),policy(pol),pending(io.slots(),nullptr){
   SYSTEM_INFO info{};GetSystemInfo(&info);page=info.dwPageSize;sector=io.alignment();
   check(cap>=page && cap<=size_t(24576)*MiB && largest>0 && largest<=100*MiB,"invalid pool");
   check(pol=="lru"||pol=="lfu"||pol=="segmented"||pol=="cost"||pol=="layer"||pol=="adaptive"||pol=="static","policy");
   io.allocate(up(largest+sector-1,sector));
 }
 NeuralMemoryManager(const NeuralMemoryManager&)=delete;
 ~NeuralMemoryManager(){io.cancel_all();for(auto&r:regions)VirtualFree(r.base,0,MEM_RELEASE);}
 size_t register_region(std::string name,size_t off,size_t len,size_t stride){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   check(!stopped && len && off<=io.file_bytes() && len<=io.file_bytes()-off && stride && stride%page==0
     && stride<=io.buffer_bytes()/io.slots() && (len-1)/stride<1000000,"bad region");
   regions.push_back({name,off,len,stride,blocks.size(),nullptr});
   auto&r=regions.back();r.base=(char*)TIMED(reserve,VirtualAlloc(nullptr,len,MEM_RESERVE,PAGE_NOACCESS));
   check(r.base,"reserve failed");
   for(size_t i=0;i<len;i+=stride){
     size_t n=std::min(stride,len-i);
     blocks.push_back({blocks.size(),regions.size()-1,off+i,n,up(n,page),r.base+i});
   }
   return regions.size()-1;
 }
 const Region& map_region(size_t id){return regions.at(id);}
 Block& block(size_t region,size_t index){
   auto&r=regions.at(region);check(index<=(r.length-1)/r.stride,"invalid index");return blocks.at(r.first+index);
 }
 bool query_residency(Block& b){std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());return b.valid;}
 bool evict_block(Block& b){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   if(!b.valid||b.refs||b.pins||b.slot>=0)return false;
   check(TIMED(decommit,VirtualFree(b.ptr,b.charge,MEM_DECOMMIT))!=0,"decommit failed");
   if(b.predicted)wasted+=b.bytes;
   b.valid=b.predicted=false;used-=b.charge;resident.erase(b.id);evicted++;return true;
 }
 bool room(size_t n,bool speculate){
   while(n>limit || used>limit-n){
     Block* v=nullptr;double low=0;
     for(auto id:resident){
       auto& b=blocks[id];if(b.refs||b.pins||!b.valid)continue;
       double s=0;
       if(policy=="lfu")s=double(b.frequency);
       if(policy=="segmented")s=b.frequency>=2;
       if(policy=="static")s=b.id<limit/b.charge/2;
       if(policy=="cost")s=(b.frequency+1)*b.cost/b.charge;
       if(policy=="layer")s=-double(b.region);
       if(policy=="adaptive")s=double(b.frequency+1)/sqrt(1.+tick-b.last)/b.charge;
       if(!v||s<low||(s==low && b.last<v->last)){low=s;v=&b;}
     }
     if(!v)return false;
     if(speculate && policy=="adaptive" && v->frequency>2)return false;
     TIMED(evict,evict_block(*v));
   }
   return true;
 }
 void adapt(u64 avail,u64 reserve){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   const size_t head=avail>reserve?avail-reserve:0;
   size_t goal=std::min(ceiling,head+used);
   if(avail<reserve)goal=used>reserve-avail?used-(reserve-avail):0;
   goal=goal/page*page;
   if(goal<limit||goal>=limit+16*MiB){
     limit=goal;squeezes++;
     if(!room(0,false))throw std::runtime_error("active set exceeds adjusted budget");
   }
 }
 void finish(Block& b){
   if(b.slot<0)return;
   try{
     const size_t pad=b.offset%sector;
     auto r=TIMED(retire,io.finish(b.slot,b.bytes+pad));wait+=r.wait_ms;service+=r.read_ms;
     auto start=Clock::now();TIMED(copy,memcpy(b.ptr,r.data+pad,b.bytes));
     DWORD old;check(TIMED(protect,VirtualProtect(b.ptr,b.charge,PAGE_READONLY,&old)),"protect failed");
     copy+=ms(start);b.cost=r.read_ms;b.valid=true;pending[b.slot]=nullptr;b.slot=-1;
   }catch(...){failed=true;io.cancel_all();throw;}
 }
 bool prefetch_block(Block& b,bool speculate=true){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   check(!stopped&&!failed,"pool unavailable");
   if(b.valid||b.slot>=0)return true;
   int slot=0;while(slot<int(pending.size())&&pending[slot])slot++;
   if(slot==int(pending.size())){
     if(speculate)return false;
     slot=int(reads%pending.size());finish(*pending[slot]);
   }
   if(!room(b.charge,speculate))return false;
   check(TIMED(commit,VirtualAlloc(b.ptr,b.charge,MEM_COMMIT,PAGE_READWRITE))==b.ptr,"commit failed");
   if(std::getenv("NV15_TOUCH")) {
     measure::Timer t(measure::totals.firstTouch);
     for(size_t i=0;i<b.charge;i+=page)static_cast<volatile char*>(b.ptr)[i]=0;
   }
   used+=b.charge;peak=std::max(peak,used);resident.insert(b.id);
   size_t pad,n; {measure::Timer t(measure::totals.prep);pad=b.offset%sector;n=up(b.bytes+pad,sector);}
   try{TIMED(submit,io.issue(slot,b.offset-pad,n));}catch(...){failed=true;throw;}
   b.predicted=speculate;if(speculate)predictions+=b.bytes;
   b.slot=slot;pending[slot]=&b;reads++;transferred+=n;return true;
 }
 const char* acquire_block(Block& b){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   check(!stopped&&!failed,"acquire after shutdown");
   requests++;useful+=b.bytes;
   if(b.valid&&!b.predicted){hits++;hitBytes+=b.bytes;}
   check(prefetch_block(b,false),"pinned set too large");finish(b);
   if(b.predicted){consumed+=b.bytes;b.predicted=false;}
   b.refs++;b.frequency++;b.last=++tick;return b.ptr;
 }
 void release_block(Block& b){std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());check(b.refs>0,"unmatched release");b.refs--;}
 void pin_block(Block& b){std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());acquire_block(b);b.pins++;release_block(b);}
 void unpin_block(Block& b){std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());check(b.pins>0,"unmatched unpin");b.pins--;}
 void read(size_t id,size_t off,void* dst,size_t n){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());auto&r=regions.at(id);check(off<=r.length&&n<=r.length-off,"bad range");
   while(n){
     auto& b=block(id,off/r.stride);auto in=off%r.stride,k=std::min(n,b.bytes-in);
     memcpy(dst,acquire_block(b)+in,k);release_block(b);
     dst=(char*)dst+k;off+=k;n-=k;
   }
 }
 void shutdown(){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());for(auto id:resident)check(!blocks[id].refs&&!blocks[id].pins,"live leases");
   stopped=true;io.cancel_all();
   for(auto id:resident){auto&b=blocks[id];b.slot=-1;b.valid=false;TIMED(decommit,VirtualFree(b.ptr,b.charge,MEM_DECOMMIT));}
   resident.clear();used=0;
 }
 json get_statistics(){
   std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());
   return {{"requests",requests},{"hits",hits},{"misses",requests-hits},{"evictions",evicted},
   {"payload_bytes",useful-hitBytes},{"useful_bytes",useful},{"hit_bytes",hitBytes},{"aligned_read_bytes",transferred},
   {"reads",reads},{"peak_committed_bytes",peak},{"committed_bytes",used},{"budget_bytes",limit},{"budget_changes",squeezes},
   {"bounce_bytes",io.buffer_bytes()},{"wait_ms",wait},{"read_ms",service},{"copy_ms",copy},
   {"prefetch_bytes",predictions},{"used_prefetch_bytes",consumed},{"wasted_prefetch_bytes",wasted},
   {"pending_or_unused_bytes",predictions-consumed-wasted},{"peak_outstanding_reads",io.peak_outstanding()}};
 }
};
