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
