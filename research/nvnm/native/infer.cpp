// Independent Phase 1 instrument. Keep the production engine and E4 CLI unchanged.
#include "memory.hpp"
#include "arg.h"
#include "common.h"
#include "llama-model.h"
#include "ggml-backend.h"
#include "gguf.h"
#include "expert-stream.h"
#include <regex>
#include <unordered_map>

struct Binding {
    ggml_tensor* tensor;
    void* original;
    ggml_backend_buffer_t buffer;
};
struct Weights {
    using Block=NeuralMemoryManager::Block;
    std::unique_ptr<nexus_expert_stream> legacy;
    std::unique_ptr<NeuralMemoryManager> pool;
    std::map<int,std::vector<size_t>> layers;
    std::unordered_map<const ggml_tensor*,Block*> dense;
    std::map<Block*,Block*> successor;
    Block* previous=nullptr;
    std::vector<Binding> originals;
    std::vector<Block*> active;
    size_t managed=0;
    int depth=0;
    bool sparse=false,adaptive=false;
    u64 reserve=0;
    std::vector<std::vector<int>> routes;
    void release(){
        for(auto b:active)pool->release_block(*b);
        active.clear();
    }
    ~Weights(){
        release();
        for(auto& b:originals){
            ggml_backend_buffer_free(b.tensor->buffer);
            b.tensor->buffer=b.buffer;b.tensor->data=b.original;
        }
    }
    void attach(llama_model* model,const std::string& path,size_t budget,const std::string& policy,char mode){
        for(auto& t:model->tensors_by_name)if(t.first.find("_exps.weight")!=std::string::npos)sparse=true;
        if(mode=='A'||mode=='B')return;
        if(mode=='C'){
            check(sparse,"C requires sparse weights");
            legacy=std::make_unique<nexus_expert_stream>();
            legacy->attach(model->tensors_by_name,path,budget,policy,"file",depth);
            return;
        }
        adaptive=mode=='F';
        ggml_context* raw=nullptr;
        std::unique_ptr<gguf_context,decltype(&gguf_free)> f(gguf_init_from_file(path.c_str(),{true,&raw}),gguf_free);
        std::unique_ptr<ggml_context,decltype(&ggml_free)> meta(raw,ggml_free);
        check(f&&meta,"metadata");
        std::regex re(sparse?R"(^blk\.([0-9]+)\.ffn_(gate|up|down)_exps\.weight$)":R"(^blk\.([0-9]+)\.ffn_(gate|up|down)\.weight$)");
        pool=std::make_unique<NeuralMemoryManager>(path,budget,sparse?2*MiB:8*MiB,depth,policy);
        for(auto& entry:model->tensors_by_name){
            std::smatch match;
            if(!std::regex_match(entry.first,match,re)){
                check(entry.first.find("_exps")==std::string::npos,"additional experts");
                continue;
            }
            auto t=entry.second;
            auto i=gguf_find_tensor(f.get(),entry.first.c_str());
            check(t&&t->buffer&&ggml_backend_buffer_is_host(t->buffer)&&!t->view_src&&ggml_is_contiguous(t)&&i>=0,"CPU layout");
            auto src=ggml_get_tensor(raw,entry.first.c_str());
            size_t len=ggml_nbytes(t),base=gguf_get_data_offset(f.get()),off=gguf_get_tensor_offset(f.get(),i);
            check(src&&src->type==t->type&&ggml_are_same_shape(src,t)&&len==ggml_nbytes(src)&&off<=SIZE_MAX-base,"GGUF layout");
            check(t->ne[3]==1&&t->ne[2]==(sparse?64:1)&&len==t->nb[2]*t->ne[2],"unsupported stride");
            size_t region=pool->register_region(entry.first,off+base,len,sparse?t->nb[2]:up(len,4096));
            layers[std::stoi(match[1].str())].push_back(region);
            auto ptr=pool->map_region(region).base;
            auto buffer=ggml_backend_cpu_buffer_from_ptr(ptr,len);
            check(buffer,"CPU buffer");
            ggml_backend_buffer_set_usage(buffer,GGML_BACKEND_BUFFER_USAGE_WEIGHTS);
            originals.push_back({t,t->data,t->buffer});
            t->data=ptr;t->buffer=buffer;managed+=len;
            if(!sparse)dense[t]=&pool->block(region,0);
        }
        check(!layers.empty(),"no eligible tensors");
        for(auto& pair:layers)check(pair.second.size()==3,"incomplete FFN");
    }
    void hold(Block* b){pool->acquire_block(*b);active.push_back(b);}
    bool evaluate(ggml_tensor* node,bool ask){
        if(!sparse){
            if(!ask){release();return true;}
            for(auto src:node->src){
                auto it=dense.find(src);
                if(it==dense.end())continue;
                auto b=it->second;
                if(adaptive&&active.empty())pool->adapt(available(),reserve);
                hold(b);
                if(previous)successor[previous]=b;
                previous=b;
                if(depth&&successor.count(b))pool->prefetch_block(*successor[b]);
            }
            return !active.empty();
        }
        int layer=-1;
        if(ask)return sscanf(node->name,"ffn_moe_topk-%d",&layer)==1;
        check(sscanf(node->name,"ffn_moe_topk-%d",&layer)==1&&layer>=0&&node->type==GGML_TYPE_I32&&
            node->ne[2]==1&&node->ne[3]==1&&node->ne[0]==8&&node->ne[1]<=512&&
            node->buffer&&ggml_backend_buffer_is_host(node->buffer),"router layout");
        std::vector<int> ids;
        for(int t=0;t<node->ne[1];++t)for(int j=0;j<node->ne[0];++j){
            int id;memcpy(&id,(char*)node->data+t*node->nb[1]+j*node->nb[0],4);
            check(id>=0&&id<64,"router id");ids.push_back(id);
        }
        routes.push_back(ids);routes.back().insert(routes.back().begin(),layer);
        if(legacy)legacy->demand(layer,ids);
        if(pool){
            release();
            if(adaptive)pool->adapt(available(),reserve);
            std::set<int> unique(ids.begin(),ids.end());
            std::vector<Block*> need;
            for(auto region:layers.at(layer))for(int id:unique)need.push_back(&pool->block(region,id));
            std::sort(need.begin(),need.end(),[](Block* a,Block* b){return a->offset<b->offset;});
            for(size_t i=0;i<need.size();i++){
                if(depth){
                    pool->prefetch_block(*need[i],false);
                    for(size_t j=i+1;j<need.size()&&j<i+depth;j++)pool->prefetch_block(*need[j]);
                }
                hold(need[i]);
            }
        }
        return true;
    }
    static bool callback(ggml_tensor* t,bool ask,void* ptr){
        try{return static_cast<Weights*>(ptr)->evaluate(t,ask);}
        catch(const std::exception& e){
            // Returning false in an ask callback would permit execution with an invalid pointer.
            std::cerr<<"NVNM callback: "<<e.what()<<std::endl;std::_Exit(3);
        }
    }
    json stats(){
        if(pool)return pool->get_statistics();
        if(!legacy)return json::object();
        auto m=legacy->snapshot();
        #define METRIC(x) {#x,m.x}
        return {METRIC(requests),METRIC(hits),METRIC(misses),METRIC(evictions),METRIC(payload_bytes),
            METRIC(aligned_read_bytes),METRIC(reads),METRIC(committed_bytes),METRIC(peak_committed_bytes),
            METRIC(bounce_bytes),METRIC(peak_outstanding_reads),METRIC(budget_bytes),METRIC(budget_changes),
            METRIC(read_ms),METRIC(wait_ms),METRIC(io_wall_ms),METRIC(demand_ms)};
        #undef METRIC
    }
};
json memory(){
    PROCESS_MEMORY_COUNTERS_EX c{};c.cb=sizeof(c);
    check(GetProcessMemoryInfo(GetCurrentProcess(),(PROCESS_MEMORY_COUNTERS*)&c,sizeof(c)),"memory sampling");
    return {{"peakWS",c.PeakWorkingSetSize},{"peakPrivate",c.PeakPagefileUsage},{"ws",c.WorkingSetSize},
        {"private",c.PrivateUsage},{"faults",c.PageFaultCount},{"cpu_us",cpu_us()},{"available",available()}};
}
int main(int argc,char** argv)try{
    check(argc>9,"mode policy MiB depth prompt verification reserveMiB then llama options");
    char mode=argv[1][0];std::string policy=argv[2];
    int cap=std::stoi(argv[3]),depth=std::stoi(argv[4]);
    std::ifstream input(argv[5],std::ios::binary);
    std::string prompt((std::istreambuf_iterator<char>(input)),{});
    std::string verify=argv[6];size_t reserve=std::stoull(argv[7]);
    check(mode>='A'&&mode<='F'&&cap>=0&&cap<=24576&&depth>=0&&depth<=4&&reserve>=6144&&reserve<=65536,"settings");
    check(!prompt.empty()&&prompt.size()<=65536&&available()>=(reserve+cap)*MiB,"prompt or reserve");
    argv[7]=argv[0];
    common_params p;common_init();
    if(!common_params_parse(argc-7,argv+7,p,LLAMA_EXAMPLE_COMMON))return 2;
    check(p.n_predict>0&&p.n_predict<=1024&&p.cpuparams.n_threads>=1&&p.cpuparams.n_threads<=4&&
          p.n_ctx>=32&&p.n_ctx<=16384&&p.n_sequences==1&&p.n_parallel==1,"workload bounds");
    p.cpuparams_batch.n_threads=p.cpuparams.n_threads;p.n_gpu_layers=0;p.no_op_offload=true;
    p.no_extra_bufts=policy!="repack";p.fit_params=false;p.warmup=false;p.moe_cache_size=0;
    p.load_mode=mode=='B'?LLAMA_LOAD_MODE_NONE:LLAMA_LOAD_MODE_MMAP;
    p.lazy_mode=mode=='B'||policy=="repack"?LLAMA_LAZY_MODE_OFF:LLAMA_LAZY_MODE_ON;
    Weights* hook=nullptr;
    bool observe=mode>='C'||policy=="router";
    if(observe){p.cb_eval=[](ggml_tensor*t,bool ask,void*d){return Weights::callback(t,ask,*static_cast<Weights**>(d));};p.cb_eval_user_data=&hook;}
    llama_backend_init();llama_numa_init(p.numa);
    auto start=Clock::now();
    auto init=common_init_from_params(p,true);
    auto model=init->model();check(model,"load");
    Weights w;hook=&w;w.depth=depth;w.reserve=reserve*MiB;
    w.attach(model,p.model.path,cap*MiB,policy,mode);
    std::unique_ptr<llama_context,decltype(&llama_free)> ctx(llama_init_from_model(model,common_context_params_to_llama(p)),llama_free);
    check(bool(ctx),"context");
    json out={{"load_ms",ms(start)},{"loaded",memory()},{"params",llama_model_n_params(model)},
        {"weight_bytes",llama_model_size(model)},{"managed_bytes",w.managed}};
    auto tokens=common_tokenize(ctx.get(),prompt,true,true);
    check(!tokens.empty()&&tokens.size()+p.n_predict<=llama_n_ctx(ctx.get()),"context overflow");
    const auto vocab=llama_model_get_vocab(model);
    uint32_t width=llama_vocab_n_tokens(vocab);
    std::ofstream file(verify,std::ios::binary);
    file.write("NXLG",4).write((char*)&width,4);
    auto process=[&](llama_token* data,int n){
        auto b=common_batch_get_one(ctx.get(),data,n);
        check(llama_process(ctx.get(),LLAMA_PROCESS_TYPE_DECODE,b.get())==0,"decode");
    };
    auto pre=Clock::now();size_t batch=std::min(llama_n_batch(ctx.get()),llama_n_ubatch(ctx.get()));
    for(size_t i=0;i<tokens.size();i+=batch)process(tokens.data()+i,int(std::min(batch,tokens.size()-i)));
    out["prefill_ms"]=ms(pre);out["prompt_ids"]=tokens;out["prefill"]=w.stats();out["prefilled"]=memory();
    std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> greedy(llama_sampler_init_greedy(),llama_sampler_free);
    std::string text;std::vector<double> latency;std::vector<int> ids;
    auto decode=Clock::now(),last=decode;
    for(int i=0;i<p.n_predict;i++){
        auto token=llama_sampler_sample(greedy.get(),ctx.get(),-1);
        if(!i)out["ttft_ms"]=ms(start);else latency.push_back(ms(last));
        last=Clock::now();
        ids.push_back(token);
        auto logits=llama_get_logits_ith(ctx.get(),-1);check(logits,"logits");
        file.write((char*)&token,4).write((const char*)logits,width*4);check(file.good(),"logit storage");
        text+=common_token_to_piece(ctx.get(),token,true);
        process(&token,1);
        if((i+1)%8==0){
            auto row=json{{"tokens",i+1},{"ms",ms(decode)},{"cache",w.stats()}};
            out["progress"].push_back(row);
            std::cerr<<"NVNM_STEP "<<row.dump()<<std::endl;
        }
    }
    double elapsed=ms(decode);
    file.flush();check(file.good(),"flush");
    out["decode_ms"]=elapsed;out["decode_tps"]=1000.*ids.size()/elapsed;out["inter_ms"]=distribution(latency);
    out["total_ms"]=ms(start);out["ids"]=ids;out["text"]=text;out["end"]=memory();
    out["cache"]=w.stats();out["routes"]=w.routes;
    if(observe)check(w.sparse?!w.routes.empty():w.stats().at("requests").get<u64>()>0,"inactive hook");
    std::cout<<out.dump(-1,' ',false,json::error_handler_t::replace)<<std::endl;
    return 0;
}catch(const std::exception& e){std::cerr<<"NVNM: "<<e.what()<<std::endl;return 1;}
