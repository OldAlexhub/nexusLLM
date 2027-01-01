// Matched physical I/O replay. The fixed synthetic CPU interval is not inference.
#include "io.hpp"
#include <future>
#include <condition_variable>
using namespace nv15;
struct Op{size_t offset,bytes;};
struct Batch {
    Page storage[3]; Request lane[3];
    u64 checkSum=0;
    Batch(){for(auto& p:storage)p.alloc(2*MiB);}
    void read(Source& f,const std::vector<Op>& ops,size_t layer){
        size_t j=0;
        for(;j<24;j++){
            auto i=j%3;
            if(j>=3)finish(i);
            auto op=ops.at(layer*24+j);
            lane[i].issue(f,op.offset,op.bytes,storage[i].base,storage[i].bytes,1,false);
        }
        for(int i=0;i<3;i++)finish(i);
    }
    void finish(int i){
        auto& r=lane[i];r.finish(1);
        checkSum+=static_cast<unsigned char>(storage[i].base[r.pad]);
    }
};
int main(int argc,char**argv)try{
    check(argc==4,"model plan worker");
    Source f(argv[1]);std::ifstream in(argv[2]);std::vector<Op> ops;Op op;
    while(in>>op.offset>>op.bytes)ops.push_back(op);
    check(ops.size()==384,"one complete token");
    bool separate=std::stoi(argv[3])==1;
    Batch b;std::mutex m;std::condition_variable cv;
    int ticket=-1,done=-1;
    double blocked=0;
    auto start=Clock::now();
    auto worker=std::async(std::launch::async,[&]{
        if(!separate)return;
        try{
            for(int i=0;i<16;i++){
                {std::unique_lock<std::mutex> lock(m);cv.wait(lock,[&]{return ticket>=i;});}
                b.read(f,ops,i);
                {std::lock_guard<std::mutex> lock(m);done=i;}
                cv.notify_one();
            }
        }catch(...){std::lock_guard<std::mutex> lock(m);done=99;cv.notify_one();throw;}
    });
    for(int i=0;i<16;i++){
        if(separate){
            {std::lock_guard<std::mutex> lock(m);ticket=i;}
            cv.notify_one();
        }
        // Matched 1 ms host work per slice group, no next-router lookahead.
        auto t=Clock::now();while(ms(t)<1.0)_mm_pause();
        t=Clock::now();
        if(separate){std::unique_lock<std::mutex> lock(m);cv.wait(lock,[&]{return done>=i;});if(done==99)break;}
        else b.read(f,ops,i);
        blocked+=ms(t);
    }
    worker.get();
    auto elapsed=ms(start);
    std::cout<<json{{"elapsedMs",elapsed},{"blockedMs",blocked},{"separate",separate},{"sampleCheck",b.checkSum},{"submitMs",totals.submit.ms},{"retireMs",totals.retire.ms},{"reads",totals.submit.count}}.dump();
    return 0;
}catch(const std::exception& e){std::cerr<<e.what();return 1;}
