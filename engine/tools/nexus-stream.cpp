// E4: actual CPU inference with demand-loaded, bounded expert pages. Research-only; not used by Studio.
// --cache-mib 0 is the same executable without the storage hook. Compare separately to pinned nexus-trace.
#define NOMINMAX
#include <windows.h>
#include <psapi.h>
#include "arg.h"
#include "common.h"
#include "llama.h"
#include "llama-model.h"
#include "ggml.h"
#include "ggml-backend.h"
#include "expert-stream.h"

#include <algorithm>
#include <chrono>
#include <clocale>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
#ifdef NXLLM_STREAM_LAZY_EXPERTS
constexpr bool lazy_expert_startup = true;
#else
constexpr bool lazy_expert_startup = false;
#endif
using clock_type=std::chrono::steady_clock;
double elapsed(clock_type::time_point start) { return std::chrono::duration<double,std::milli>(clock_type::now()-start).count(); }
void require(bool ok,const char * message) { if(!ok)throw std::runtime_error(message); }
struct routing {
    nexus_expert_stream * cache=nullptr;
    std::string error;
    uint64_t callbacks=0, reserve_bytes=0;
};
int routed_layer(const char * name) {
    constexpr const char * prefix="ffn_moe_topk-";
    if(strncmp(name,prefix,strlen(prefix))!=0)return -1;
    char * end=nullptr;
    const long layer=strtol(name+strlen(prefix),&end,10);
    return end!=name+strlen(prefix) && *end=='\0' && layer>=0 && layer<1000 ? (int)layer : -1;
}
bool callback(ggml_tensor * tensor,bool ask,void * state) {
    auto & route=*(routing *)state;
    const int layer=routed_layer(tensor->name);
    if(ask)return layer>=0;
    try {
        require(layer>=0 && tensor->type==GGML_TYPE_I32 && tensor->ne[2]==1 && tensor->ne[3]==1,
                "unsupported router output layout");
        require(tensor->buffer && ggml_backend_buffer_is_host(tensor->buffer),"router output is not on the CPU");
        require(tensor->ne[0]>0 && tensor->ne[0]<=4096 && tensor->ne[1]>0 && tensor->ne[1]<=4096,"invalid routing dimensions");
        std::vector<int> experts;
        for(int64_t token=0;token<tensor->ne[1];token++) for(int64_t slot=0;slot<tensor->ne[0];slot++) {
            int32_t id;
            memcpy(&id,(char *)tensor->data+token*tensor->nb[1]+slot*tensor->nb[0],sizeof(id));
            experts.push_back(id);
        }
        if(route.reserve_bytes) {
            MEMORYSTATUSEX memory{};memory.dwLength=sizeof(memory);
            require(GlobalMemoryStatusEx(&memory)!=0,"cannot measure memory for adaptive cache");
            route.cache->adapt_budget(memory.ullAvailPhys,route.reserve_bytes);
        }
        route.cache->demand(layer,experts);
        route.callbacks++;
        return true;
    } catch(const std::exception & error) {
        route.error=error.what();
        return false;
    }
}
void metrics(const char * name,const nexus_expert_stream::metrics & m) {
    printf("\"%s\":{\"requests\":%llu,\"hits\":%llu,\"misses\":%llu,\"evictions\":%llu,"
           "\"payload_bytes\":%llu,\"aligned_read_bytes\":%llu,\"reads\":%llu,\"committed_bytes\":%llu,"
           "\"peak_committed_bytes\":%llu,\"bounce_bytes\":%llu,\"peak_outstanding_reads\":%llu,\"budget_bytes\":%llu,\"budget_changes\":%llu,\"read_ms\":%.3f,\"wait_ms\":%.3f,\"io_wall_ms\":%.3f,\"demand_ms\":%.3f}",name,
           (unsigned long long)m.requests,(unsigned long long)m.hits,(unsigned long long)m.misses,
           (unsigned long long)m.evictions,(unsigned long long)m.payload_bytes,(unsigned long long)m.aligned_read_bytes,
           (unsigned long long)m.reads,(unsigned long long)m.committed_bytes,(unsigned long long)m.peak_committed_bytes,
           (unsigned long long)m.bounce_bytes,(unsigned long long)m.peak_outstanding_reads,(unsigned long long)m.budget_bytes,(unsigned long long)m.budget_changes,m.read_ms,m.wait_ms,m.io_wall_ms,m.demand_ms);
}
}

int main(int argc,char ** argv) {
    std::setlocale(LC_NUMERIC,"C");
    try {
        std::string prompt_file,verify_file,policy="lru",read_order="expert";
        size_t cache_mib=0;
        unsigned io_depth=0,adaptive_reserve_mib=0;
        std::vector<char *> pass;
        for(int i=0;i<argc;i++) {
            const std::string arg=argv[i];
            if(arg=="--prompt-file" && i+1<argc)prompt_file=argv[++i];
            else if(arg=="--verify-out" && i+1<argc)verify_file=argv[++i];
            else if(arg=="--cache-mib" && i+1<argc)cache_mib=std::stoull(argv[++i]);
            else if(arg=="--policy" && i+1<argc)policy=argv[++i];
            else if(arg=="--read-order" && i+1<argc)read_order=argv[++i];
            else if(arg=="--io-depth" && i+1<argc) {
                const std::string value=argv[++i];
                require(value=="0" || value=="1" || value=="2" || value=="4","io-depth must be 0 (sync), 1, 2 or 4");
                io_depth=(unsigned)std::stoul(value);
            }
            else if(arg=="--adaptive-reserve-mib" && i+1<argc) {
                const std::string value=argv[++i];
                require(!value.empty() && value.find_first_not_of("0123456789")==std::string::npos,"adaptive reserve must be an integer");
                const uint64_t reserve=std::stoull(value);
                require(reserve==0 || (reserve>=4096 && reserve<=16384),"adaptive reserve must be 0 (fixed cache) or 4096..16384 MiB");
                adaptive_reserve_mib=(unsigned)reserve;
            }
            else pass.push_back(argv[i]);
        }
        require(!prompt_file.empty() && !verify_file.empty(),"supply --prompt-file and --verify-out; correctness artifacts are required");
        require(cache_mib<=16384 && (cache_mib==0 || cache_mib>=64),"cache-mib must be 0 (reference), or 64..16384");
        require(policy=="lru" || policy=="lfu","policy must be lru or lfu");
        require(read_order=="expert" || read_order=="file","read-order must be expert or file");
        common_params params;
        common_init();
        if(!common_params_parse((int)pass.size(),pass.data(),params,LLAMA_EXAMPLE_COMMON))return 2;
        require(!params.model.path.empty(),"a local GGUF path is required");
        std::ifstream file_size(params.model.path,std::ios::binary|std::ios::ate);
        require(file_size.good() && file_size.tellg()>0,"local model file is missing or empty");
        const uint64_t model_bytes=(uint64_t)file_size.tellg();file_size.close();
        MEMORYSTATUSEX memory{};memory.dwLength=sizeof(memory);
        require(GlobalMemoryStatusEx(&memory)!=0,"cannot measure physical memory");
        // Retain the existing research guard even for streaming. This is not permission to run Qwen3 on this host.
        const uint64_t additional_cache=std::min(model_bytes,(uint64_t)cache_mib*1024*1024);
        require(memory.ullAvailPhys>=model_bytes+additional_cache+(uint64_t)(5.5*1024*1024*1024),"physical-memory guard refused model, explicit cache, 1.5 GiB overhead and 4 GiB reserve");
        require(params.n_predict>0 && params.n_predict<=256,"use an explicit generation length of 1..256 tokens");
        require(params.cpuparams.n_threads>=1 && params.cpuparams.n_threads<=4,"research tool is limited to 1..4 CPU threads");
        require(params.n_ctx>=32 && params.n_ctx<=4096 && params.n_parallel==1 && params.n_sequences==1,
                "use one sequence and an explicit context between 32 and 4096 tokens");
        params.cpuparams_batch.n_threads=params.cpuparams.n_threads;
        params.n_gpu_layers=0;params.no_op_offload=true;params.no_extra_bufts=true;
        params.warmup=false;params.fit_params=false;params.moe_cache_size=0;
        params.load_mode=LLAMA_LOAD_MODE_MMAP;params.lazy_mode=LLAMA_LAZY_MODE_ON;
        std::ifstream input(prompt_file,std::ios::binary);
        require(input.good(),"cannot read prompt");
        std::stringstream contents;contents<<input.rdbuf();const std::string prompt=contents.str();
        require(!prompt.empty() && prompt.size()<=65536,"prompt must contain 1..65536 bytes");
        routing route;route.reserve_bytes=(uint64_t)adaptive_reserve_mib*1024*1024;
        if(cache_mib) { params.cb_eval=callback;params.cb_eval_user_data=&route; }
        llama_backend_init();llama_numa_init(params.numa);
        const auto loaded_at=clock_type::now();
        auto init=common_init_from_params(params,true);
        llama_model * model=init->model();require(model!=nullptr,"model load failed");
        // Declaration/destruction order matters: context, then restored weight pointers, then upstream model.
        std::unique_ptr<nexus_expert_stream> cache;
        if(cache_mib) {
            cache=std::make_unique<nexus_expert_stream>();
            cache->attach(model->tensors_by_name,params.model.path,cache_mib*1024*1024,policy,read_order,io_depth);
            route.cache=cache.get();
        }
        std::unique_ptr<llama_context,decltype(&llama_free)> context(llama_init_from_model(model,common_context_params_to_llama(params)),llama_free);
        auto * ctx=context.get();require(ctx!=nullptr,"inference context creation failed");
        const double load_ms=elapsed(loaded_at);
        const llama_vocab * vocab=llama_model_get_vocab(model);
        auto tokens=common_tokenize(ctx,prompt,true,true);
        require(!tokens.empty() && tokens.size()+(size_t)params.n_predict<=llama_n_ctx(ctx),"prompt and generation exceed the context");
        std::unique_ptr<FILE,decltype(&fclose)> verification(fopen(verify_file.c_str(),"wb"),fclose);
        require(verification!=nullptr,"cannot open verification output");
        const uint32_t vocabulary=(uint32_t)llama_vocab_n_tokens(vocab);
        require(fwrite("NXLG",1,4,verification.get())==4 && fwrite(&vocabulary,4,1,verification.get())==1,"cannot write verification header");
        const auto prefill_start=clock_type::now();
        const size_t batch=std::min(llama_n_batch(ctx),llama_n_ubatch(ctx));
        for(size_t i=0;i<tokens.size();i+=batch) {
            common_batch chunk=common_batch_get_one(ctx,tokens.data()+i,(int32_t)std::min(batch,tokens.size()-i));
            const int result=llama_process(ctx,LLAMA_PROCESS_TYPE_DECODE,chunk.get());
            if(!route.error.empty())throw std::runtime_error(route.error);
            require(result==0,"prefill failed");
        }
        const double prefill_ms=elapsed(prefill_start);
        const auto prefill_stats=cache ? cache->snapshot() : nexus_expert_stream::metrics{};
        std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(llama_sampler_init_greedy(),llama_sampler_free);
        std::string text;
        const auto decode_start=clock_type::now();
        for(int i=0;i<params.n_predict;i++) {
            llama_token token=llama_sampler_sample(sampler.get(),ctx,-1);
            const float * logits=llama_get_logits_ith(ctx,-1);
            require(logits && fwrite(&token,4,1,verification.get())==1 && fwrite(logits,4,vocabulary,verification.get())==vocabulary,"verification write failed");
            char piece[256];const int n=llama_token_to_piece(vocab,token,piece,sizeof(piece),0,true);
            if(n>0)text.append(piece,n);
            else if(n<0) {
                require(n>=-32768,"token text exceeds supported length");
                std::vector<char> larger((size_t)-n);
                const int count=llama_token_to_piece(vocab,token,larger.data(),(int)larger.size(),0,true);
                require(count>=0 && count<=(int)larger.size(),"token text conversion failed");text.append(larger.data(),count);
            }
            common_batch chunk=common_batch_get_one(ctx,&token,1);
            const int result=llama_process(ctx,LLAMA_PROCESS_TYPE_DECODE,chunk.get());
            if(!route.error.empty())throw std::runtime_error(route.error);
            require(result==0,"decode failed");
        }
        const double decode_ms=elapsed(decode_start);
        require(!text.empty(),"model generated no text");
        require(fflush(verification.get())==0,"cannot flush verification data");
        require(!cache || route.callbacks>0,"streaming hook did not observe routing");
        PROCESS_MEMORY_COUNTERS_EX counters{};counters.cb=sizeof(counters);
        require(GetProcessMemoryInfo(GetCurrentProcess(),(PROCESS_MEMORY_COUNTERS *)&counters,sizeof(counters))!=0,"cannot measure process memory");
        printf("{\"version\":4,\"experimental\":true,\"startup_prefetch_disabled\":false,\"expert_lazy_startup_enabled\":%s,\"cache_mib\":%zu,\"policy\":\"%s\",\"read_order\":\"%s\",\"read_mode\":\"%s\",\"io_depth\":%u,\"adaptive_reserve_mib\":%u,"
               "\"prompt_tokens\":%zu,\"gen_tokens\":%d,\"load_ms\":%.3f,\"prefill_ms\":%.3f,\"decode_ms\":%.3f,\"decode_tps\":%.6f,"
               "\"peak_working_set_bytes\":%llu,\"peak_private_bytes\":%llu,\"sector_alignment\":%zu,\"expert_bytes\":%zu,\"callbacks\":%llu,\"text_bytes\":%zu,",
               lazy_expert_startup ? "true" : "false",cache_mib,policy.c_str(),read_order.c_str(),cache ? (io_depth ? "unbuffered_overlapped" : "unbuffered") : "upstream_mmap_lazy",cache ? io_depth : 0,cache ? adaptive_reserve_mib : 0,tokens.size(),params.n_predict,load_ms,prefill_ms,decode_ms,
               params.n_predict/(decode_ms/1000.0),(unsigned long long)counters.PeakWorkingSetSize,(unsigned long long)counters.PeakPagefileUsage,
               cache ? cache->alignment() : 0,cache ? cache->expert_bytes() : 0,(unsigned long long)route.callbacks,text.size());
        metrics("after_prefill",prefill_stats);printf(",");metrics("total",cache ? cache->snapshot() : nexus_expert_stream::metrics{});printf("}\n");
        fprintf(stderr,"\n--- generated text ---\n%s\n",text.c_str());
        sampler.reset();context.reset();cache.reset();init.reset();llama_backend_free();
        return 0;
    } catch(const std::exception & error) {
        fprintf(stderr,"nexus-stream: %s\n",error.what());return 1;
    }
}
