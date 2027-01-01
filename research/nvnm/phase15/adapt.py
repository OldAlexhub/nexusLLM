"""Small fail-closed source adapter over the preserved Phase 1 CLI and E timers."""

from build15 import here15, sub, Path
from safety import here


def generate(out):
    mem = (here / "native/memory.hpp").read_text()
    for name, expr in [
        ("reserve", "VirtualAlloc(nullptr,len,MEM_RESERVE,PAGE_NOACCESS)"),
        ("commit", "VirtualAlloc(b.ptr,b.charge,MEM_COMMIT,PAGE_READWRITE)"),
        ("decommit", "VirtualFree(b.ptr,b.charge,MEM_DECOMMIT)"),
        ("protect", "VirtualProtect(b.ptr,b.charge,PAGE_READONLY,&old)"),
        ("copy", "memcpy(b.ptr,r.data+pad,b.bytes)"),
        ("submit", "io.issue(slot,b.offset-pad,n)"),
        ("retire", "io.finish(b.slot,b.bytes+pad)"),
        ("evict", "evict_block(*v)"),
    ]:
        mem = sub(
            mem,
            expr,
            "TIMED(" + name + "," + expr + ")",
            2 if name == "decommit" else 1,
        )
    mem = mem.replace(
        "std::lock_guard lock(mu);",
        "std::unique_lock lock(mu,std::defer_lock);TIMED(lock,lock.lock());",
    )
    mem = sub(
        mem,
        "size_t pad=b.offset%sector,n=up(b.bytes+pad,sector);",
        "size_t pad,n; {measure::Timer t(measure::totals.prep);pad=b.offset%sector;n=up(b.bytes+pad,sector);}",
    )
    mem = sub(
        mem,
        "used+=b.charge;",
        """if(std::getenv("NV15_TOUCH")) {
     measure::Timer t(measure::totals.firstTouch);
     for(size_t i=0;i<b.charge;i+=page)static_cast<volatile char*>(b.ptr)[i]=0;
   }
   used+=b.charge;""",
    )
    (out / "memory.hpp").write_text('#include "timing.hpp"\n' + mem)
    reader = Path("engine/tools/aligned-reader.cpp").read_text()
    (out / "reader.cpp").write_text(reader)
    code = (here / "native/infer.cpp").read_text()
    code = sub(code, "mode<='F'", "mode<='N'").replace("depth<=4", "depth<=8")
    code = sub(
        code,
        "auto b=common_batch_get_one(ctx.get(),data,n);",
        "measure::Timer interval(measure::totals.graph);auto b=common_batch_get_one(ctx.get(),data,n);",
    )
    code = sub(
        code,
        "try{return static_cast<Weights*>",
        "measure::Timer interval(measure::totals.callback);try{return static_cast<Weights*>",
    )
    code = sub(
        code,
        "std::vector<int> ids;",
        "measure::Timer extraction(measure::totals.route);std::vector<int> ids;",
        2,
    )
    code = sub(
        code,
        "std::vector<double> latency;measure::Timer extraction(measure::totals.route);",
        "std::vector<double> latency;",
    )
    code = sub(
        code,
        "measure::Timer extraction(measure::totals.route);std::vector<int> ids;",
        "std::vector<int> ids; { measure::Timer extraction(measure::totals.route);",
    )
    code = sub(code, "routes.push_back(ids);", "} routes.push_back(ids);")
    for name, expr in [
        ("sample", "llama_sampler_sample(greedy.get(),ctx.get(),-1)"),
        ("trace", "row.dump()"),
        ("stats", "w.stats()"),
        ("write", "file.write((char*)&token,4).write((const char*)logits,width*4)"),
    ]:
        code = sub(
            code,
            expr,
            "TIMED("
            + name
            + ","
            + expr
            + (" .good()" if name == "write" else "")
            + ")",
            4 if name == "stats" else 1,
        )
    code = sub(
        code,
        "auto decode=Clock::now()",
        'out["beforeDecode"]=measure::report();auto decode=Clock::now()',
    )
    code = sub(
        code,
        "std::cout<<out.dump(-1,' ',false,json::error_handler_t::replace)<<std::endl;",
        """out["timing"]=measure::report();
    auto jsonStart=Clock::now();auto serialized=out.dump(-1,' ',false,json::error_handler_t::replace);
    serialized.pop_back();std::cout<<serialized<<",\\"serialization_ms\\":"<<ms(jsonStart)<<"}"<<std::endl;""",
    )
    if (here15 / "bindings.hpp").is_file():
        code = sub(
            code, "struct Binding {", '#include "bindings.hpp"\nstruct Binding {'
        )
        code = sub(
            code,
            "    bool sparse=false",
            "    std::unique_ptr<Bindings15> fast;\n    bool sparse=false",
        )
        code = sub(
            code,
            "if(mode=='A'||mode=='B')return;",
            """if(mode=='A'||mode=='B')return;
        if(mode>='G'){
            check(sparse,"slot adapter requires OLMoE");
            fast=std::make_unique<Bindings15>();
            managed=fast->attach(model,path,budget,mode,policy,depth);
            return;
        }""",
        )
        code = sub(
            code,
            "        int layer=-1;",
            """        if(fast&&node->op==GGML_OP_MUL_MAT_ID)return fast->matrix(node,ask);
        int layer=-1;""",
        )
        code = sub(
            code,
            "if(legacy)legacy->demand",
            "if(fast)fast->select(layer,ids);\n        if(legacy)legacy->demand",
        )
        code = sub(
            code,
            "if(pool)return pool->get_statistics();",
            "if(fast)return fast->stats();\n        if(pool)return pool->get_statistics();",
        )
        code = sub(
            code,
            'out["timing"]=measure::report();',
            """if(w.fast){
        context_cleanup_placeholder
        out["restored"]=w.fast->restore();out["cache"]=w.fast->stats();
    }
    out["timing"]=measure::report();""".replace(
                "context_cleanup_placeholder", "ctx.reset();"
            ),
        )
    else:
        code = code.replace("mode<='N'", "mode<='F'")
    (out / "driver.cpp").write_text(code)
    # Separate generated executable so detailed observation cannot perturb the benchmark binary.
    prof = sub(
        code,
        "struct Binding {",
        r"""
namespace detail {
    using namespace measure;
    tick::time_point start;
    bool required=false;
    std::map<std::string,Counter> counters;
    std::string kind(const ggml_tensor* t){
        const std::string label=t->name;
        if(t->op==GGML_OP_MUL_MAT_ID)return "expert_matmul";
        if(label.find("attn")!=std::string::npos||t->op==GGML_OP_FLASH_ATTN_EXT)return "attention";
        if(label.find("result_output")!=std::string::npos)return "logits";
        if(t->op==GGML_OP_MUL_MAT)return "other_matmul";
        if(label.find("moe")!=std::string::npos)return "routing";
        return "other";
    }
    json report_nodes(){
        json result;
        for(auto& [k,c]:counters)result[k]={{"ms",c.ms},{"count",c.count}};
        return result;
    }
}
struct Binding {""",
    )
    prof = sub(
        prof,
        "try{return static_cast<Weights*>(ptr)->evaluate(t,ask);}",
        r"""try{
        auto w=static_cast<Weights*>(ptr);
        if(ask){
            detail::required=w->evaluate(t,true);
            detail::start=measure::tick::now();
        }else{
            detail::counters[detail::kind(t)].add(detail::start);
            if(detail::required)w->evaluate(t,false);
        }
        return true;
    }""",
    )
    prof = sub(
        prof,
        'out["beforeDecode"]=',
        'out["profilePrompt"]=detail::report_nodes();detail::counters.clear();out["beforeDecode"]=',
    )
    prof = sub(
        prof,
        'out["timing"]=',
        'out["profileDecode"]=detail::report_nodes();out["timing"]=',
    )
    (out / "profile.cpp").write_text(prof)
