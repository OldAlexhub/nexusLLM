"""Strict transformations on the existing, version-fenced isolated driver."""
from pathlib import Path
from build15 import sub
from adapt import generate as previous
ROOT=Path(__file__).parent

def replace_region(t,a,b,v):
    i=t.index(a)
    return t[:i]+v+t[t.index(b,i):]

def generate(out,P):
    previous(out)
    t=(P/'bindings.hpp').read_text()
    t=sub(t,'struct Table {const char* row[64]{};volatile long visits[64]{};};', (ROOT/'shards.hpp').read_text(encoding='utf-8-sig')+"""
struct Table {
    const char** row=nullptr;
    volatile long* visits=nullptr;
    long long count=0;
    void init(int n){check(n>0&&!row,"invalid table");count=n;row=new const char*[n]();visits=new long[n]();}
    ~Table(){delete[] row;delete[] visits;}
};""")
    t=sub(t,'    Table table;', '    Part* partFile=nullptr;\n    Table table;')
    t=sub(t,'    char mode=0;',"""    Files sources;
    int experts=0,nLayers=0;
    std::vector<unsigned> freq;
    bool decay=false;
    char mode=0;""")
    t=t.replace('NX15BIND','ATLSBIND').replace('nx15_abi','atlas_abi').replace('abi()==16','abi()==41')
    t=replace_region(t,'        file=std::make_unique<Source>', '        size_t managed=0;',"""        check((m=='M'||m=='L')&&(policy=="pipe"||policy=="decay"||policy=="lru"),"ATLAS policy");
        pipeline=!mapped;
        decay=policy=="decay";
        experts=int(model->hparams.n_expert);
        nLayers=llama_model_n_layer(model);
        char arch[128]={};
        check(llama_model_meta_val_str(model,"general.architecture",arch,sizeof(arch))>0,"architecture");
        check((!strcmp(arch,"olmoe")||!strcmp(arch,"qwen3moe"))&&experts>0&&experts<=4096&&nLayers>0&&nLayers<=1024,"sparse adapter");
        freq.resize(nLayers*experts);
        sources.open(path,mapped);
""")
    t=sub(t,'            auto id=gguf_find_tensor(f.get(),item.first.c_str());',"""            check(layer>=0&&layer<nLayers,"expert layer");
            record.table.init(experts);
            auto source=record.partFile=sources.index.at(item.first);
            auto& f=source->header;
            auto raw=source->raw;
            auto file=&source->source;
            auto id=gguf_find_tensor(f.get(),item.first.c_str());""")
    t=t.replace('tensor->ne[2]==64','tensor->ne[2]==experts').replace('==64*tensor','==size_t(experts)*tensor').replace('record.stride%4096==0','record.stride%32==0')
    t=sub(t,'layers.size()==16&&weights.size()==48&&managed==3720*MiB','layers.size()==size_t(nLayers)&&weights.size()==size_t(3*nLayers)&&managed>0')
    t=replace_region(t,"        if(m=='N'){",'        // Cap actual','')
    t=t.replace('(1024,budget/quantum)','(freq.size(),budget/quantum)').replace('count>=8','count>=model->hparams.n_expert_used_arr[0]')
    for op in ['%','/','*']:t=t.replace('key'+op+'64','key'+op+'experts')
    t=t.replace('layer*64','layer*experts').replace('issue(*file,r.offset','issue(r.partFile->source,r.offset').replace('open(*mapping,r.offset','open(*r.partFile->mapping,r.offset')
    t=sub(t,'        // Protect every hit',"""        if(decay){
            // Age all popularity counters at each complete traversal. Pinned hits always win.
            if(layer==0)for(auto& n:freq)n=(n*7)/8;
            for(int e:unique)freq.at(layer*experts+e)+=32;
        }
        // Protect every hit""")
    t=sub(t,'                for(auto& candidate:pool)if(!candidate.bound&&(!s||candidate.age<s->age)){',"""                auto cost=[&](const Slot& v){return std::make_pair(v.key<0?0u:freq[v.key],v.age);};
                for(auto& candidate:pool)if(!candidate.bound&&(!s||cost(candidate)<cost(*s))){""")
    (out/'bindings.hpp').write_text(t)
    d=(out/'driver.cpp').read_text()
    d=sub(d,'    bool sparse=false','    const llama_model* desc=nullptr;\n    bool sparse=false')
    d=sub(d,'        for(auto& t:model->tensors_by_name)','        desc=model;\n        for(auto& t:model->tensors_by_name)')
    d=d.replace('node->ne[0]==8','layer<llama_model_n_layer(desc)&&node->ne[0]==desc->hparams.n_expert_used_arr[layer]&&node->ne[0]>0').replace('id<64','unsigned(id)<desc->hparams.n_expert')
    d=sub(d,'    check(mode>=','    check(mode==\'A\'||mode==\'B\'||mode==\'M\'||mode==\'L\',"mode disabled");\n    check(mode>=')
    d=d.replace('p.n_ctx<=16384','p.n_ctx<=32768')
    d=sub(d,'    for(size_t i=0;i<tokens.size();i+=batch)process(tokens.data()+i,int(std::min(batch,tokens.size()-i)));',(ROOT/'prefix.hpp').read_text(encoding='utf-8-sig'))
    d=sub(d,'        process(&token,1);','        if(std::getenv("ATLAS_CHAT")&&llama_vocab_is_eog(vocab,token))break;\n        process(&token,1);')
    (out/'driver.cpp').write_text(d)
