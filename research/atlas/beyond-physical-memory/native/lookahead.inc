// All three variants reserve the same single staging slot. Only observed router
// output can publish an expert. Do not persist prompt content or generated text.
Page nextPage;
std::array<Request,3> speculative;
std::string intervention;
std::vector<unsigned> counts;
std::vector<int> rankTie;
int previous=-1, predicted=-1;
u64 epoch=0, useful=0, wasted=0, traffic=0, usefulAligned=0, pendingBytes=0, predictedPayload=0;
double forecastMs=0, awaitMs=0;
size_t index(int layer,int prior,int expert)const{
    return (size_t(layer)*experts+prior)*experts+expert;
}
void configurePredictor(){
    check(!mapped && experts==64 && nLayers==16 && !staged && !grouped,"OLMoE direct only");
    auto arm=std::getenv("BPM_ARM"), fileName=std::getenv("BPM_STATE");
    check(arm&&fileName,"missing forecast configuration");
    intervention=arm;
    check(intervention=="off"||intervention=="online"||intervention=="frozen","invalid arm");
    counts.resize(nLayers*experts*experts);
    rankTie.resize(counts.size(),9999);
    std::ifstream input(fileName);
    json model;input>>model;
    check(model.at("pin")=="8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f","fingerprint");
    int order=0;
    for(auto& a:model.at("tr")){
        int l=a.at(0),x=a.at(1);
        check(l>0&&l<nLayers&&x>=0&&x<experts,"bad training key");
        for(auto& pair:a.at(2)){
            int y=pair.at(0);
            check(y>=0&&y<experts,"bad training ID");
            auto pos=index(l,x,y);counts.at(pos)=pair.at(1);rankTie.at(pos)=order++;
        }
    }
}
void consumePrediction(std::vector<Slot*>& missing){
    if(predicted<0)return;
    check(predicted/experts==current,"prediction crossed a layer");
    for(auto& q:speculative){awaitMs+=q.finish(epoch);++completed;}
    auto it=std::find_if(missing.begin(),missing.end(),[&](Slot* s){return s->key==predicted;});
    if(it!=missing.end()){
        auto& s=**it;
        for(auto& r:layers.at(current)){
            auto& q=speculative[r.part];
            auto dst=s.page.base+start[r.part];
            check(q.n==r.stride,"stride changed");
            memcpy(dst,nextPage.base+start[r.part]+q.pad,r.stride);
            s.pieces[r.part].ptr=dst;copied+=r.stride;publish(s,r.part);
        }
        missing.erase(it);++useful;usefulAligned+=pendingBytes;
    }else ++wasted;
    predicted=-1;pendingBytes=0;
}
void anticipate(const std::set<int>& ids){
    if(intervention=="off")return;
    auto begin=Clock::now();
    if(current>0 && intervention=="online"){
        check(previous>=0,"missing prior layer");
        for(int e:ids){
            auto p=index(current,previous,e);
            if(counts[p]++==0)rankTie[p]=1000000+int(stamp)*64+e;
        }
    }
    previous=*ids.begin();
    if(current+1<nLayers){
        auto offset=index(current+1,previous,0);
        std::vector<int> candidates;
        for(int i=0;i<experts;i++)if(counts[offset+i])candidates.push_back(i);
        std::sort(candidates.begin(),candidates.end(),[&](int a,int b){
            return counts[offset+a]==counts[offset+b]?rankTie[offset+a]<rankTie[offset+b]:counts[offset+a]>counts[offset+b];
        });
        for(size_t k=0;k<std::min<size_t>(9,candidates.size());++k){
            int e=candidates[k],key=(current+1)*experts+e;
            if(directory.count(key))continue;
            predicted=key;++epoch;
            for(auto& r:layers.at(current+1)){
                auto& q=speculative[r.part];
                q.issue(r.partFile->source,r.offset+r.stride*e,r.stride,nextPage.base+start[r.part],width[r.part],epoch,false);
                ++issued;aligned+=q.aligned;payload+=q.n;traffic+=q.aligned;pendingBytes+=q.aligned;predictedPayload+=q.n;
            }
            peak=std::max<u64>(peak,active+3);
            break;
        }
    }
    forecastMs+=ms(begin);
}
