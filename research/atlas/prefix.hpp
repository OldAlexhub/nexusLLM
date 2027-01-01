    // Recompute a whole trailing batch. Serialization preserves sequence KV, not sampler state.
    const auto action=std::getenv("ATLAS_PREFIX");
    size_t split=action?((tokens.size()-1)/batch)*batch:0;
    auto preCpu=cpu_us();
    if(action){
        check(split&&mode=='A'&&std::getenv("ATLAS_STATE"),"prefix contract");
        auto path=std::filesystem::u8path(std::getenv("ATLAS_STATE"));
        bool save=!strcmp(action,"save");
        check(save||!strcmp(action,"restore"),"state operation");
        out["prefix_tokens"]=split;
        if(save){
            for(size_t i=0;i<split;i+=batch)process(tokens.data()+i,int(batch));
            out["prefix_ms"]=ms(pre);out["prefix_cpu_us"]=cpu_us()-preCpu;
            auto mark=Clock::now();
            auto size=llama_state_seq_get_size(ctx.get(),0);
            check(size&&size<=512*MiB&&!std::filesystem::exists(path),"state size or collision");
            std::vector<uint8_t> data(size);
            check(llama_state_seq_get_data(ctx.get(),data.data(),size,0)==size,"serialize");
            std::ofstream state(path,std::ios::binary);
            state.write((char*)data.data(),size);state.close();check(state.good(),"state storage");
            out["state_bytes"]=size;out["save_ms"]=ms(mark);
        }else{
            auto size=std::filesystem::file_size(path);
            check(size&&size<=512*MiB,"state bounds");
            std::vector<uint8_t> data(size);
            std::ifstream state(path,std::ios::binary);
            check(bool(state.read((char*)data.data(),size)),"short state");
            check(llama_state_seq_set_data(ctx.get(),data.data(),size,0)==size,"restore");
            out["state_bytes"]=size;out["restore_ms"]=ms(pre);out["restore_cpu_us"]=cpu_us()-preCpu;
        }
    }
    for(size_t i=split;i<tokens.size();i+=batch)process(tokens.data()+i,int(std::min(batch,tokens.size()-i)));
    out["pre_cpu_us"]=cpu_us()-preCpu;
