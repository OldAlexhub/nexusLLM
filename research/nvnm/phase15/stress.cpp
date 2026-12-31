// Controlled asynchronous delivery. Hardware completion order is deliberately unspecified.
#include "io.hpp"
#include <future>
using namespace nv15;
using namespace std;

int main(int argc,char** argv)try{
    check(argc==2,"fixture path");
    DWORD before,after;
    check(GetProcessHandleCount(GetCurrentProcess(),&before),"handle count");
    int refused=0;
    for(int iteration=0;iteration<32;iteration++){
        Source file(argv[1]);
        Page buffers[2];
        Request reads[2];
        Owner slot;
        auto gen=slot.reserve();
        slot.transition(gen,State::RESERVED,State::READING);
        for(size_t i=0;i<2;i++){
            buffers[i].alloc(MiB);
            reads[i].issue(file,(i+iteration)*MiB,MiB,buffers[i].base,MiB,gen,false);
        }
        // Independent completion consumers. Delay notification 0 until 1 has retired.
        promise<void> second;auto gate=second.get_future();
        auto first=async(launch::async,[&]{
            check(gate.wait_for(chrono::seconds(40))==future_status::ready,"delivery timeout");
            reads[0].finish(gen);
        });
        reads[1].finish(gen);
        try{slot.take(gen);}catch(const exception&){++refused;}
        second.set_value();first.get();
        slot.transition(gen,State::READING,State::READY);
        Lease lease(slot,gen);
        for(auto& b:buffers)for(size_t i=0;i<MiB;i++){
            check((unsigned char)b.base[i]==((i*17+(i>>8)*31+7)&255),"interleaved corruption");
        }
    }
    check(GetProcessHandleCount(GetCurrentProcess(),&after),"handle count");
    check(refused==32&&after<=before+3,"unsafe completion or handle leak");
    cout<<json{{"deliveryOrder",{1,0}},{"iterations",32},{"rejected",refused},{"handlesBefore",before},{"handlesAfter",after}}.dump();
}catch(const exception& e){cerr<<e.what();return 1;}
