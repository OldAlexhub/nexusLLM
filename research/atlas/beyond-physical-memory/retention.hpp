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
