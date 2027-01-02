        // Only propose tokens already seen after a matching suffix. Target provides every committed argmax.
        auto draftBegin=Clock::now();
        std::vector<llama_token> history=tokens;
        history.insert(history.end(),ids.begin(),ids.end());
        std::vector<llama_token> draft;
        int remaining=p.n_predict-i-1;
        for(int n=std::min<int>(6,history.size()-1);n>=2&&draft.empty();--n){
            for(int j=int(history.size())-n-1;j>=0;j--){
                if(std::equal(history.end()-n,history.end(),history.begin()+j)){
                    int depth=std::min({3,remaining-1,int(history.size())-j-n});
                    if(depth>0)draft.assign(history.begin()+j+n,history.begin()+j+n+depth);
                    break;
                }
            }
        }
        double draftMs=ms(draftBegin);
        if(draft.empty()){process(&token,1);continue;}
        auto verifyBegin=Clock::now();
        std::unique_ptr<llama_batch_ext,decltype(&llama_batch_ext_free)> group(llama_batch_ext_init(ctx.get()),llama_batch_ext_free);
        check(bool(group),"lookup batch");
        int base=int(history.size())-1;
        for(int j=0;j<=int(draft.size());j++){
            auto pos=llama_pos(base+j);
            int idx=llama_batch_ext_add_token(group.get(),0,j?draft[j-1]:token);
            check(idx==j&&llama_batch_ext_set_pos(group.get(),idx,&pos)&&llama_batch_ext_set_output_logits(group.get(),idx,true),"lookup row");
        }
        w.pass++;
        check(llama_process(ctx.get(),LLAMA_PROCESS_TYPE_DECODE,group.get())==0,"lookup graph");
        int matched=0;
        for(auto proposal:draft){
            auto truth=llama_sampler_sample(greedy.get(),ctx.get(),matched);
            if(proposal!=truth||llama_vocab_is_eog(vocab,truth))break;
            auto scores=llama_get_logits_ith(ctx.get(),matched);check(scores,"target");
            file.write((char*)&truth,4).write((const char*)scores,width*4);
            text+=common_token_to_piece(ctx.get(),truth,true);
            ids.push_back(truth);i++;matched++;out["content_ms"].push_back(ms(start));
        }
        out["lookup"].push_back({draftMs,ms(verifyBegin),draft.size(),matched});
        if(matched<int(draft.size())){
            check(llama_memory_seq_rm(llama_get_memory(ctx.get()),0,base+1+matched,-1),"rollback");
        }
        nextIndex=matched;
        continue;
