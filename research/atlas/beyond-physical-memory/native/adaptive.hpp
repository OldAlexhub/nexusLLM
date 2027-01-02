#pragma once
#include "io.hpp"
#include <list>
namespace nv15 {
// This exact layout is shared with two hash-fenced CPU address lookups.
// Each GGUF owns its own offset space. Never concatenate the shards.
struct Part {
    ggml_context* raw=nullptr;
    std::unique_ptr<gguf_context,decltype(&gguf_free)> header;
    std::unique_ptr<ggml_context,decltype(&ggml_free)> meta;
    Source source;
    std::unique_ptr<Mapping> mapping;
    explicit Part(const std::string& path,bool map):header(gguf_init_from_file(path.c_str(),{true,&raw}),gguf_free),meta(raw,ggml_free),source(path){
        check(header && raw,"GGUF shard metadata");
        if(map)mapping=std::make_unique<Mapping>(source);
    }
};
struct Files {
    std::vector<std::unique_ptr<Part>> parts;
    std::map<std::string,Part*> index;
    void open(const std::string& path,bool map){
        int count=1;
        char prefix[4096]={};
        for(int i=0;i<count;i++){
            char name[4096]={};
            if(i)check(llama_split_path(name,sizeof(name),prefix,i,count)>0,"split path");
            parts.emplace_back(std::make_unique<Part>(i?name:path,map));
            auto part=parts.back().get();
            auto f=part->header.get();
            auto key=gguf_find_key(f,"split.count");
            if(key>=0){
                check(gguf_get_kv_type(f,key)==GGUF_TYPE_UINT16,"split type");
                if(!i)count=gguf_get_val_u16(f,key);
                check(count>0&&count<=256&&count==gguf_get_val_u16(f,key),"split count");
                auto no=gguf_find_key(f,"split.no");
                check(no>=0&&gguf_get_kv_type(f,no)==GGUF_TYPE_UINT16&&gguf_get_val_u16(f,no)==i,"split index");
                if(!i&&count>1)check(llama_split_prefix(prefix,sizeof(prefix),path.c_str(),0,count)>0,"split prefix");
            }else check(count==1,"split metadata");
            for(int64_t j=0;j<gguf_get_n_tensors(f);++j)
                check(index.emplace(gguf_get_tensor_name(f,j),part).second,"duplicate tensor");
        }
    }
};

struct Table {
    const char** row=nullptr;
    volatile long* visits=nullptr;
    long long count=0;
    void init(int n){check(n>0&&!row,"invalid table");count=n;row=new const char*[n]();visits=new long[n]();}
    ~Table(){delete[] row;delete[] visits;}
};
struct Matrix {
    ggml_tensor* tensor=nullptr;
    size_t offset=0,stride=0;
    int part=0;
    char saved[8]{};
    Part* partFile=nullptr;
    Table table;
};
struct Slice {
    const char* ptr=nullptr;
    View view;
    bool ready=false;
};
struct Slot {
    Owner owner;
    Page page;
    Slice pieces[3];
    int key=-1;
    u64 age=0;
    bool bound=false;
    std::unique_ptr<Lease> lease;
};
struct Work {
    Slot* slot;
    int part;
    u64 gen;
};
struct Lane {
    Work work{};
    Request request;
};
struct Bindings15 {
    // Members are destroyed in reverse order. Lanes drain before their destinations.
    std::unique_ptr<Source> file,pack;
    std::unique_ptr<Mapping> mapping;
    std::map<int,std::array<Matrix,3>> layers;
    std::map<ggml_tensor*,Matrix*> weights;
    std::deque<Slot> pool;
    std::map<int,Slot*> directory;
    std::vector<Slot*> live;
    std::deque<Lane> lanes;
    std::deque<Work> todo;
    std::array<size_t,3> width{},start{};
    std::map<int,size_t> packed;
    std::ifstream validator;
    std::vector<char> scratch;
    Files sources;
    int experts=0,nLayers=0;
    std::vector<unsigned> freq;
// Included inside nv15::Bindings15. No text, logits or KV data are retained.
struct History {
    double count=0, recent=0, gap=1, acquire=.01, remove=.01, cohort=0;
    uint64_t last=0;
};
std::vector<History> hist;
std::vector<double> locality;
std::string method, statePath;
uint64_t tick=0, correctForecast=0, forecasts=0, shrinks=0, minimumFree=UINT64_MAX;
size_t initialSlots=0;
void configure(){
    method=std::getenv("ATLAS_POLICY")?std::getenv("ATLAS_POLICY"):"hybrid";
    check(mapped&&(method=="lfu"||method=="adaptive"||method=="cost"||method=="layer"||method=="hybrid"),"adaptive configuration");
    hist.resize(nLayers*experts);
    locality.assign(nLayers,.5);
    initialSlots=pool.size();
    if(auto path=std::getenv("ATLAS_HISTORY")){
        statePath=path;
        std::ifstream f(path);
        if(f){
            json data;f>>data;
            check(data.at("version")==2 && data.at("config")==statePath && data.at("experts").size()==hist.size(),"policy fingerprint");
            size_t k=0;
            for(auto& x:data.at("experts")){
                auto& h=hist[k++];h.count=x.at(0);h.recent=x.at(1);h.gap=x.at(2);h.acquire=x.at(3);h.remove=x.at(4);h.cohort=x.at(5);
            }
            locality=data.at("locality").get<std::vector<double>>();
            check(locality.size()==size_t(nLayers),"policy layers");
        }
    }
}
void checkpoint(){
    if(statePath.empty())return;
    json data={{"version",2},{"config",statePath},{"locality",locality},{"experts",json::array()}};
    for(const auto& h:hist)data["experts"].push_back({h.count,h.recent,h.gap,h.acquire,h.remove,h.cohort});
    auto tmp=statePath+".new";
    std::ofstream f(tmp);f<<data;f.close();check(f.good(),"history write");
    check(MoveFileExA(tmp.c_str(),statePath.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH),"history publish");
}
void adjust(size_t demand){
    MEMORYSTATUSEX m{sizeof(m)};check(GlobalMemoryStatusEx(&m),"memory status");
    minimumFree=std::min<uint64_t>(minimumFree,m.ullAvailPhys);
    if(!std::getenv("ATLAS_AUTO"))return;
    size_t floor=std::min(initialSlots,size_t(experts));
    size_t target=pool.size();
    if(m.ullAvailPhys<8ull*1024*MiB || m.ullAvailPageFile<6ull*1024*MiB)
        target=std::max({floor,demand,pool.size()*3/4});
    else if(m.ullAvailPhys>10ull*1024*MiB && m.ullAvailPageFile>8ull*1024*MiB && current==0)
        target=std::min(initialSlots,pool.size()+32);
    if(target<pool.size()){
        ++shrinks;
        while(pool.size()>target){
            auto& x=pool.back();check(!x.bound,"live shrink");if(x.key>=0)evict(x);
            pool.pop_back();
        }
    }else if(target>pool.size())pool.resize(target);
}
void observe(int layer,const std::set<int>& ids){
    if(!layer)++tick;
    int present=0;
    for(int id:ids)present+=directory.count(layer*experts+id);
    double rate=double(present)/ids.size();
    double alpha=.65+.30*locality[layer];
    for(int i=0;i<experts;i++){
        int k=layer*experts+i;
        auto& h=hist[k];
        bool usedNow=ids.count(i)>0;
        if(h.count){
            ++forecasts;
            correctForecast+=((h.recent*(1-alpha)>.5)==usedNow);
        }
        h.recent*=alpha;
        if(usedNow){
            if(h.last)h.gap=.8*h.gap+.2*(tick-h.last);
            h.last=tick;h.count+=1;h.recent+=1;
            h.cohort=.8*h.cohort+.2*(present-int(directory.count(k)))/std::max(1,int(ids.size())-1);
        }
    }
    locality[layer]=.85*locality[layer]+.15*rate;
}
double value(const Slot& x) const{
    if(x.key<0)return -1;
    auto& h=hist[x.key];
    if(method=="lfu")return h.count;
    if(method=="adaptive")return h.recent;
    int l=x.key/experts;
    double age=h.last?double(tick-h.last):double(tick+1);
    double reuse=h.recent/(1.+age/h.gap);
    if(method=="layer")return reuse*(.25+locality[l]);
    double cost=(h.acquire+h.remove)*1e6/quantum;
    if(method=="cost")return reuse*cost;
    return reuse*std::clamp(cost,.001,1.)*(.5+locality[l]+h.cohort)/(1.+h.gap*experts/pool.size());
}

    bool decay=false;
    char mode=0;
    bool transient=false,staged=false,grouped=false,pipeline=false,mapped=false,hint=false,verify=false;
    bool attached=false,restored=false;
    size_t quantum=0,budget=0,persistentBytes=0,bounceBytes=0,residentBytes=0;
    int current=-1;
    u64 stamp=0,hits=0,evictions=0,requests=0,used=0,hitBytes=0,issued=0,aligned=0,payload=0,copied=0;
    u64 active=0,peak=0,peakLive=0,bound=0,observed=0,pipelinePending=0,pipelineReady=0,checked=0;
    u64 packedReads=0,readyHits=0,logicalAtEntry=0,peakMapped=0,mappedBytes=0,completed=0;
    double waitMs=0,lifetime=0,acrossCompute=0;
    Clock::time_point dispatch;
    std::vector<Lane*> overlapping;

    size_t attach(llama_model* model,const std::string& path,size_t cap,char m,const std::string& policy,int depth){
        measure::Timer t(totals.bind);
        auto dll=GetModuleHandleW(L"ggml-cpu-alderlake.dll");
        auto abi=dll?(int(*)())GetProcAddress(dll,"atlas_abi"):nullptr;
        check(abi&&abi()==41,"isolated CPU backend required");
        check(cap>=64*MiB&&cap<=8192*MiB&&depth>=1&&depth<=8,"slot settings");
        check(m>='G'&&m<='N',"unknown mode");
        mode=m;budget=cap;verify=policy=="verify";
        transient=m=='I'||policy=="transient";staged=m=='G'||m=='I'||policy=="bounce";
        grouped=m=='J'||policy=="group";pipeline=m=='K'||policy=="pipe";
        mapped=m=='L';hint=policy=="hint";
        check(!(pipeline&&grouped)&&!(mapped&&(pipeline||staged||transient)),"incompatible switches");
        check((m=='M'||m=='L')&&(policy=="pipe"||policy=="decay"||policy=="lru"),"ATLAS policy");
        pipeline=!mapped;
        decay=policy=="decay";
        experts=int(model->hparams.n_expert);
        nLayers=llama_model_n_layer(model);
        char arch[128]={};
        check(llama_model_meta_val_str(model,"general.architecture",arch,sizeof(arch))>0,"architecture");
        check((!strcmp(arch,"olmoe")||!strcmp(arch,"qwen3moe"))&&experts>0&&experts<=4096&&nLayers>0&&nLayers<=1024,"sparse adapter");
        freq.resize(nLayers*experts);
        sources.open(path,mapped);
        size_t managed=0;
        std::regex pattern(R"(^blk\.([0-9]+)\.ffn_(gate|up|down)_exps\.weight$)");
        for(auto& item:model->tensors_by_name){
            std::smatch match;
            if(!std::regex_match(item.first,match,pattern)){
                check(item.first.find("_exps")==std::string::npos,"unhandled expert tensor");continue;
            }
            int layer=std::stoi(match[1]),part=match[2]=="gate"?0:(match[2]=="up"?1:2);
            auto& record=layers[layer][part];
            auto tensor=item.second;
            check(layer>=0&&layer<nLayers,"expert layer");
            record.table.init(experts);
            auto source=record.partFile=sources.index.at(item.first);
            auto& f=source->header;
            auto raw=source->raw;
            auto file=&source->source;
            auto id=gguf_find_tensor(f.get(),item.first.c_str());
            auto src=ggml_get_tensor(raw,item.first.c_str());
            check(id>=0&&src&&tensor&&!record.tensor&&!tensor->extra&&!tensor->view_src&&
                 tensor->buffer&&ggml_backend_buffer_is_host(tensor->buffer)&&ggml_is_contiguous(tensor)&&
                 ggml_are_same_shape(src,tensor)&&src->type==tensor->type&&
                 tensor->ne[2]==experts&&tensor->ne[3]==1&&ggml_nbytes(src)==ggml_nbytes(tensor)&&
                 ggml_nbytes(src)==size_t(experts)*tensor->nb[2],"incompatible tensor");
            const auto base=gguf_get_data_offset(f.get()),off=gguf_get_tensor_offset(f.get(),id);
            check(off<=SIZE_MAX-base,"offset overflow");
            record.offset=base+off;record.stride=tensor->nb[2];record.tensor=tensor;record.part=part;
            check(record.offset%32==0&&record.stride%32==0&&record.offset<file->length&&
                  ggml_nbytes(src)<=file->length-record.offset,"slice alignment or bounds");
            const size_t pad=mapped?file->granularity-1:file->sector-1;
            width[part]=std::max(width[part],up(record.stride+pad,4096));
            weights[tensor]=&record;managed+=ggml_nbytes(src);
        }
        check(layers.size()==size_t(nLayers)&&weights.size()==size_t(3*nLayers)&&managed>0,"unsupported model layout");
        for(int i=0;i<3;++i){start[i]=quantum;quantum+=width[i];}
        // Cap actual allocations by the number of distinct experts.
        size_t count=std::min<size_t>(freq.size(),budget/quantum);
        check(count>=model->hparams.n_expert_used_arr[0],"insufficient slots");
        pool.resize(count);
        for(auto& s:pool)if(!mapped){
            if(transient)s.page.reserve(quantum);
            else{s.page.alloc(quantum);persistentBytes+=quantum;}
        }
        if(!mapped){
            lanes.resize(depth);
            if(staged)for(auto& lane:lanes){lane.request.bounce.alloc(quantum);bounceBytes+=quantum;}
        }
        for(auto& entry:weights){
            memcpy(entry.second->saved,entry.first->padding,8);
            memcpy(entry.first->padding,"ATLSBIND",8);
            entry.first->extra=&entry.second->table;
        }
        attached=true;
        configure();return managed;
    }
    void validate(Slot& s){
        if(!verify)return;
        measure::Timer t(totals.integrity);
        for(auto& r:layers.at(s.key/experts)){
            scratch.resize(r.stride);validator.seekg(r.offset+size_t(s.key%experts)*r.stride);
            validator.read(scratch.data(),r.stride);
            check(validator.good()&&memcmp(scratch.data(),s.pieces[r.part].ptr,r.stride)==0,"weight mismatch");
            checked+=r.stride;
        }
    }
    void release(){
        for(auto s:live){
            check(s->lease&&s->owner.state==State::IN_USE&&s->bound,"incomplete release");
            validate(*s);
            for(auto& r:layers.at(current)){
                int e=s->key%experts;
                check(r.table.visits[e]>0&&r.table.row[e]==s->pieces[r.part].ptr,"backend did not consume bound expert");
                observed+=r.table.visits[e];r.table.visits[e]=0;r.table.row[e]=nullptr;
            }
            s->lease.reset();s->bound=false;
        }
        live.clear();
    }
    bool restore(){
        check(!active&&todo.empty()&&attached,"undrained backend");
        release();
        for(auto& slot:pool){
            if(mapped){for(auto& p:slot.pieces)if(p.view.base)residentBytes+=resident(p.view.base,p.view.size);}
            else if(!transient||slot.key>=0)residentBytes+=resident(slot.page.base,quantum);
        }
        for(auto& entry:weights){
            check(entry.first->extra==&entry.second->table,"binding changed");
            memcpy(entry.first->padding,entry.second->saved,8);
            entry.first->extra=nullptr;
        }
        checkpoint();attached=false;restored=true;return true;
    }
    ~Bindings15(){
        for(auto& lane:lanes)lane.request.cancel();
        if(attached)for(auto& entry:weights){memcpy(entry.first->padding,entry.second->saved,8);entry.first->extra=nullptr;}
    }
    void evict(Slot& s){
        measure::Timer interval(totals.evict);
        check(!s.bound&&!s.lease&&s.owner.state==State::EVICTABLE,"active eviction");
        directory.erase(s.key);++evictions;
        for(auto& p:s.pieces){if(p.view.base)mappedBytes-=p.view.size;p.view.close();p.ready=false;p.ptr=nullptr;}
        if(transient)s.page.discard();
        else if(!mapped)s.page.protect(false);
    }
    void publish(Slot& s,int part){
        measure::Timer interval(totals.publish);
        auto& p=s.pieces[part];auto& r=layers.at(current)[part];
        check(!p.ready&&p.ptr&&uintptr_t(p.ptr)%32==0&&s.key/experts==current,"publication");
        if(!mapped&&!grouped&&packed.count(s.key)==0)s.page.protect(true,start[part],width[part]);
        p.ready=true;
        if(s.pieces[0].ready&&s.pieces[1].ready&&s.pieces[2].ready){
            if(grouped||packed.count(s.key))s.page.protect(true);
            s.owner.transition(s.owner.generation,State::READING,State::READY);
            s.lease=std::make_unique<Lease>(s.owner,s.owner.generation);validate(s);
        }
        r.table.row[s.key%experts]=p.ptr;++bound;
    }
    void fill(){
        for(auto& lane:lanes){
            if(todo.empty())return;
            if(lane.request.busy)continue;
            auto w=lane.work=todo.front();todo.pop_front();auto& s=*w.slot;
            check(w.gen==s.owner.generation&&s.bound,"reassigned destination");
            if(w.part==3){
                size_t n=0;
                for(auto& r:layers.at(current)){s.pieces[r.part].ptr=s.page.base+n;n+=r.stride;}
                lane.request.issue(*pack,packed.at(s.key),n,s.page.base,quantum,w.gen,false);++packedReads;
            }else{
                auto& r=layers.at(current)[w.part];auto dst=s.page.base+start[w.part];
                lane.request.issue(r.partFile->source,r.offset+r.stride*(s.key%experts),r.stride,dst,width[w.part],w.gen,staged);
                s.pieces[w.part].ptr=dst+(staged?0:lane.request.pad);
            }
            ++issued;aligned+=lane.request.aligned;payload+=lane.request.n;
            peak=std::max(peak,++active);
        }
    }
    void retire(){
        Lane* chosen=nullptr;
        for(auto& l:lanes)if(l.request.busy){
            if(l.request.signaled()){chosen=&l;++readyHits;break;}
            if(!chosen||l.request.submitted<chosen->request.submitted)chosen=&l;
        }
        check(chosen,"no active request");
        auto w=chosen->work;auto& s=*w.slot;
        check(w.gen==s.owner.generation,"stale retirement");
        try{waitMs+=chosen->request.finish(w.gen);}
        catch(...){s.owner.transition(w.gen,State::READING,State::FAILED);throw;}
        lifetime+=ms(chosen->request.submitted);--active;++completed;
        if(chosen->request.copy)copied+=chosen->request.n;
        if(w.part==3)for(int i=0;i<3;i++)publish(s,i);else publish(s,w.part);
        fill();
    }
    void select(int layer,const std::vector<int>& ids){
        check(!active&&todo.empty(),"pending previous layer");
        release();current=layer;
        std::set<int> unique(ids.begin(),ids.end());
        check(unique.size()<=pool.size(),"router set exceeds physical slots");
        auto& trio=layers.at(layer);std::vector<Slot*> misses;
        adjust(unique.size());observe(layer,unique);if(false){
            // Age all popularity counters at each complete traversal. Pinned hits always win.
            if(layer==0)for(auto& n:freq)n=(n*7)/8;
            for(int e:unique)freq.at(layer*experts+e)+=32;
        }
        // Protect every hit before looking for any victims.
        size_t unit=0;for(auto& r:trio)unit+=r.stride;
        for(int id:unique){
            ++requests;used+=unit;
            auto it=directory.find(layer*experts+id);if(it==directory.end())continue;
            auto& s=*it->second;s.bound=true;s.age=++stamp;
            s.lease=std::make_unique<Lease>(s.owner,s.owner.generation);
            for(auto& r:trio){r.table.row[id]=s.pieces[r.part].ptr;++bound;}
            live.push_back(&s);hits++;hitBytes+=unit;
        }
        for(int id:unique){
            const int key=layer*experts+id;if(directory.count(key))continue;
            Slot* s=nullptr;
            {
                measure::Timer timer(totals.lookup);
                auto cost=[&](const Slot& v){return std::make_pair(value(v),v.age);};
                for(auto& candidate:pool)if(!candidate.bound&&(!s||cost(candidate)<cost(*s))){
                    s=&candidate;if(!s->age)break;
                }
            }
            check(s,"exhausted pool");
            bool reused=s->key>=0;
            if(reused){auto clock=Clock::now();auto& h=hist[s->key];evict(*s);h.remove=.9*h.remove+.1*ms(clock);}
            auto gen=s->owner.reserve();
            if(transient){s->page.commit();if(!reused)persistentBytes+=quantum;}
            s->owner.transition(gen,State::RESERVED,State::READING);
            s->bound=true;s->age=++stamp;s->key=key;directory[key]=s;
            live.push_back(s);misses.push_back(s);
        }
        peakLive=std::max<u64>(peakLive,live.size());
        if(mapped){
            for(auto s:misses){auto clock=Clock::now();for(auto& r:trio){
                auto& p=s->pieces[r.part];p.view.open(*r.partFile->mapping,r.offset+(s->key%experts)*r.stride,r.stride,hint);
                p.ptr=p.view.data;mappedBytes+=p.view.size;peakMapped=std::max(peakMapped,mappedBytes);publish(*s,r.part);}
                auto& h=hist[s->key];h.acquire=.9*h.acquire+.1*ms(clock);
            }
            return;
        }
        if(packed.count(layer*experts)){
            for(auto s:misses)todo.push_back({s,3,s->owner.generation});
        }else{
            // Projection order is a scheduling hint. Only this layer's observed IDs are used.
            for(int i:{1,0,2})for(auto s:misses)todo.push_back({s,i,s->owner.generation});
        }
        fill();
        if(!pipeline)while(active)retire();
    }
    bool matrix(ggml_tensor* node,bool ask){
        if(!pipeline)return false;
        if(!ask){
            // An upper bound on the interval during which a request and a graph segment coexisted.
            if(!overlapping.empty())acrossCompute+=ms(dispatch);
            for(auto l:overlapping)if(l->request.signaled())pipelineReady++;
            overlapping.clear();return true;
        }
        auto m=weights.at(node->src[0]);
        check(&layers.at(current)[m->part]==m,"unexpected layer");
        for(auto s:live)while(!s->pieces[m->part].ready)retire();
        for(auto& l:lanes)if(l.request.busy&&!l.request.signaled()){overlapping.push_back(&l);++pipelinePending;}
        dispatch=Clock::now();return true;
    }
    json stats()const{
        return {{"method",method},{"minFree",minimumFree},{"shrinkCount",shrinks},{"predictions",forecasts},{"predictionCorrect",correctForecast},{"requests",requests},{"hits",hits},{"hit_bytes",hitBytes},{"useful_bytes",used},{"evictions",evictions},
          {"budget_bytes",budget},{"peak_committed_bytes",persistentBytes},{"bounce_bytes",bounceBytes},
          {"slots",pool.size()},{"slot_bytes",quantum},{"peak_live",peakLive},{"peak_outstanding_reads",peak},
          {"mapped_peak_bytes",peakMapped},{"resident_end_bytes",residentBytes},{"reads",issued},{"completed",completed},
          {"payload_bytes",payload},{"aligned_read_bytes",aligned},{"copied_bytes",copied},{"packed_reads",packedReads},
          {"ready_on_poll",readyHits},{"wait_ms",waitMs},{"lifetime_ms",lifetime},{"binding_count",bound},
          {"checked_bytes",checked},{"backend_visits",observed},{"pending_at_dispatch",pipelinePending},
          {"completed_during_segment",pipelineReady},{"concurrent_window_ms",acrossCompute},
          {"grouped",grouped},{"pipeline",pipeline},{"transient",transient},{"staged",staged}};
    }
};
}
using nv15::Bindings15;
