#define NOMINMAX
#include <windows.h>
#include "expert-stream.h"
#include "ggml.h"
#include "ggml-backend.h"
#include "gguf.h"
#include <cstdio>
#include <cstring>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

static void check(bool ok,const char * message) { if(!ok)throw std::runtime_error(message); }

int main() {
    char temp[MAX_PATH];
    if(!GetTempPathA(MAX_PATH,temp))return 1;
    const std::string path=std::string(temp)+"nexus-expert-stream-"+std::to_string(GetCurrentProcessId())+"-"+std::to_string(GetTickCount64())+".gguf";
    try {
        ggml_backend_load_all();
        ggml_init_params params{2*1024*1024,nullptr,true};
        std::unique_ptr<ggml_context,decltype(&ggml_free)> ctx(ggml_init(params),ggml_free);
        std::unique_ptr<gguf_context,decltype(&gguf_free)> gguf(gguf_init_empty(),gguf_free);
        check(ctx && gguf,"metadata allocation failed");
        std::vector<std::pair<std::string,ggml_tensor *>> tensors;
        std::vector<std::vector<char>> originals;
        std::vector<ggml_backend_buffer_t> buffers;
        for(int layer=0;layer<2;layer++) for(const auto * part:{"gate","up","down"}) {
            auto * t=ggml_new_tensor_3d(ctx.get(),GGML_TYPE_F32,256,4,4);
            const std::string name="blk."+std::to_string(layer)+".ffn_"+part+"_exps.weight";
            ggml_set_name(t,name.c_str());
            const size_t bytes=ggml_nbytes(t);
            t->data=VirtualAlloc(nullptr,bytes,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
            check(t->data!=nullptr,"aligned source allocation failed");
            for(size_t i=0;i<bytes/sizeof(float);i++)((float *)t->data)[i]=(float)(i+10000*tensors.size());
            originals.emplace_back((char *)t->data,(char *)t->data+bytes);
            t->buffer=ggml_backend_cpu_buffer_from_ptr(t->data,bytes);
            check(t->buffer!=nullptr,"source buffer creation failed");buffers.push_back(t->buffer);
            tensors.emplace_back(name,t);gguf_add_tensor(gguf.get(),t);
        }
        check(gguf_write_to_file(gguf.get(),path.c_str(),false),"GGUF write failed");
        for(const auto * policy:{"lru","lfu"}) for(const auto * order:{"expert","file"}) {
            std::vector<void *> addresses;
            for(const auto & tensor:tensors)addresses.push_back(tensor.second->data);
            {
                nexus_expert_stream cache;
                cache.attach(tensors,path,6*4096,policy,order);
                check(cache.expert_bytes()==6*4*4096,"expert byte accounting is wrong");
                auto verify=[&](int layer,int expert) {
                    for(size_t i=(size_t)layer*3;i<(size_t)(layer+1)*3;i++) {
                        auto * pointer=(char *)tensors[i].second->data+expert*4096;
                        check(memcmp(pointer,originals[i].data()+expert*4096,4096)==0,"loaded bytes differ from source");
                        MEMORY_BASIC_INFORMATION info{};
                        check(VirtualQuery(pointer,&info,sizeof(info))!=0 && info.State==MEM_COMMIT && info.Protect==PAGE_READONLY,"demanded expert pages are not committed and read-only");
                    }
                };
                cache.demand(0,{0,1});verify(0,0);verify(0,1);
                const auto first=cache.snapshot();
                check(first.committed_bytes==6*4096 && first.reads==(strcmp(order,"file")==0 ? 3 : 6),"initial demand did not respect page bounds or adjacent-read merging");
                check(first.payload_bytes==6*4096,"coalescing changed the required payload bytes");
                cache.demand(0,{1,1});
                check(cache.snapshot().reads==first.reads && cache.snapshot().hits==1,"duplicate demand caused an extra read");
                cache.demand(1,{2});verify(1,2);
                for(size_t i=0;i<3;i++) {
                    MEMORY_BASIC_INFORMATION info{};
                    check(VirtualQuery(tensors[i].second->data,&info,sizeof(info))!=0 && info.State==MEM_RESERVE,"eviction did not decommit the least-used/oldest expert pages");
                }
                cache.demand(0,{0});verify(0,0);
                const auto after=cache.snapshot();
                check(after.peak_committed_bytes<=6*4096 && after.committed_bytes<=6*4096 && after.evictions>=2,"cache exceeded its commitment budget");
                bool refused=false;
                try { cache.demand(0,{0,1,2}); } catch(const std::exception &) { refused=true; }
                check(refused,"over-budget active demand was accepted");
                refused=false;
                try { cache.demand(99,{0}); } catch(const std::exception &) { refused=true; }
                check(refused,"unknown router demand was accepted");
                // Evict the previous layer, then demand separated slices. A gap must never be coalesced.
                cache.demand(1,{0,1});
                const auto before_gap=cache.snapshot();
                cache.demand(0,{0,2});verify(0,0);verify(0,2);
                check(cache.snapshot().reads-before_gap.reads==6,"coalescing read across unrequested experts");
                printf("PASS %s/%s: exact reads, merging without gaps, pinned demand, hits, decommit/reload, bounds and invalid demand\n",policy,order);
            }
            for(size_t i=0;i<tensors.size();i++)check(tensors[i].second->data==addresses[i] && tensors[i].second->buffer==buffers[i],"original tensor storage was not restored");
        }
        for(auto * buffer:buffers)ggml_backend_buffer_free(buffer);
        for(const auto & tensor:tensors)VirtualFree(tensor.second->data,0,MEM_RELEASE);
        check(DeleteFileA(path.c_str())!=0,"cannot remove the synthetic test fixture");
        printf("PASS tensor storage restored; synthetic fixture removed\n");return 0;
    } catch(const std::exception & error) {
        fprintf(stderr,"expert-stream-test: %s\n",error.what());DeleteFileA(path.c_str());return 1;
    }
}
