// E4 experimental storage, pinned to this repository's llama.cpp revision. It changes weight residence only.
// Win32 contracts: https://learn.microsoft.com/windows/win32/fileio/file-buffering
// https://learn.microsoft.com/windows/win32/api/memoryapi/nf-memoryapi-virtualfree
#define NOMINMAX
#include <windows.h>
#include "expert-stream.h"
#include "aligned-reader.h"
#include "ggml.h"
#include "ggml-backend.h"
#include "gguf.h"

#include <algorithm>
#include <chrono>
#include <cstring>
#include <limits>
#include <map>
#include <regex>
#include <set>
#include <stdexcept>

namespace {
using clock_type = std::chrono::steady_clock;
double elapsed(clock_type::time_point start) {
    return std::chrono::duration<double, std::milli>(clock_type::now()-start).count();
}
void require(bool ok, const char * message) { if (!ok) throw std::runtime_error(message); }
size_t rounded(size_t n, size_t alignment) {
    require(n <= SIZE_MAX - alignment, "weight size overflow");
    return (n + alignment - 1) / alignment * alignment;
}

}

struct nexus_expert_stream::impl {
    struct tensor_storage {
        ggml_tensor * tensor = nullptr;
        void * original_data = nullptr;
        ggml_backend_buffer_t original_buffer = nullptr;
        ggml_backend_buffer_t buffer = nullptr;
        char * address = nullptr;
        size_t bytes = 0, stride = 0;
        uint64_t offset = 0;
        int layer = 0, experts = 0;
    };
    struct entry {
        std::vector<size_t> tensors;
        size_t bytes = 0;
        uint64_t last = 0, frequency = 0;
        int expert = 0;
        bool resident = false, pinned = false;
    };
    std::unique_ptr<nexus_aligned_reader> reader;
    size_t slot_bytes = 0;
    size_t sector = 0, page = 0, budget = 0, ceiling = 0, total_expert_bytes = 0;
    uint64_t sequence = 0;
    bool lfu = false, file_order = false, failed = false;
    std::vector<tensor_storage> tensors;
    std::map<std::pair<int,int>,entry> entries;
    metrics stats;

    ~impl() {
        if(reader)reader->cancel_all();
        for (auto & storage : tensors) {
            if (storage.tensor) {
                storage.tensor->data = storage.original_data;
                storage.tensor->buffer = storage.original_buffer;
            }
            if (storage.buffer) ggml_backend_buffer_free(storage.buffer);
            if (storage.address) VirtualFree(storage.address, 0, MEM_RELEASE);
        }
    }

    void evict(entry & victim) {
        require(victim.resident && !victim.pinned, "attempted to evict an active expert");
        for (const auto index : victim.tensors) {
            auto & storage = tensors[index];
            require(VirtualFree(storage.address + victim.expert * storage.stride, storage.stride, MEM_DECOMMIT) != 0,
                    "cannot decommit cached expert pages");
        }
        victim.resident = false;
        stats.committed_bytes -= victim.bytes;
        stats.evictions++;
    }

    void make_room(size_t needed) {
        require(needed<=budget,"active experts exceed cache budget");
        while(stats.committed_bytes>budget-needed) {
            auto best=entries.end();
            for(auto current=entries.begin();current!=entries.end();++current) {
                const auto & candidate=current->second;
                if(!candidate.resident || candidate.pinned)continue;
                if(best==entries.end() || (lfu && candidate.frequency<best->second.frequency) ||
                   ((!lfu || candidate.frequency==best->second.frequency) && candidate.last<best->second.last))best=current;
            }
            require(best!=entries.end(),"cache cannot evict pinned demand");
            evict(best->second);
        }
    }

    void load(const std::vector<entry *> & targets) {
        struct slice { uint64_t offset; size_t bytes; char * destination; };
        std::vector<slice> slices;
        for (auto * target : targets) for (const auto index : target->tensors) {
            auto & storage = tensors[index];
            slices.push_back({storage.offset + (uint64_t)target->expert * storage.stride,
                              storage.stride, storage.address + target->expert * storage.stride});
        }
        if (file_order) std::sort(slices.begin(),slices.end(),[](const slice & a,const slice & b) { return a.offset<b.offset; });
        // Allocate the full pinned demand before I/O. The caller has already evicted enough unpinned entries.
        // Once any operation fails, demand() must refuse reuse; partially loaded pages are freed on destruction.
        for (const auto & item : slices) {
            char * destination = item.destination;
            const size_t bytes = item.bytes;
            require(VirtualAlloc(destination,bytes,MEM_COMMIT,PAGE_READWRITE)==destination,
                    "cannot commit expert cache pages");
            stats.committed_bytes += bytes;
            stats.peak_committed_bytes = std::max(stats.peak_committed_bytes,stats.committed_bytes);
            require(stats.committed_bytes <= budget, "expert cache exceeded its commitment budget");
        }
        struct group { size_t first, end, length, minimum; uint64_t offset; };
        std::vector<group> groups;
        for (size_t first=0;first<slices.size();) {
            const uint64_t offset = slices[first].offset;
            const uint64_t aligned = offset / sector * sector;
            size_t end=first+1;
            uint64_t finish=offset+slices[first].bytes;
            // Merge adjacent demanded payloads only. Never read intervening unrequested experts.
            while(file_order && end<slices.size() && slices[end].offset==finish &&
                  rounded((size_t)(finish+slices[end].bytes-aligned),sector)<=slot_bytes) {
                finish+=slices[end].bytes;end++;
            }
            const size_t length = rounded((size_t)(finish-aligned),sector);
            require(length <= slot_bytes && length <= MAXDWORD, "read exceeds staging buffer");
            groups.push_back({first,end,length,(size_t)(finish-aligned),aligned});
            first=end;
        }
        if(groups.empty())return;
        const auto io_start=clock_type::now();
        const auto issue=[&](size_t i) {
            const auto & group=groups[i];
            reader->issue((unsigned)(i%reader->slots()),group.offset,group.length);
        };
        for(size_t i=0;i<std::min(groups.size(),(size_t)reader->slots());i++)issue(i);
        // FIFO retirement bounds metadata and staging memory. Other slots keep reading while
        // completed slices are copied/protected. No overlap with model computation is claimed.
        for(size_t i=0;i<groups.size();i++) {
            const auto & group=groups[i];
            const auto completed=reader->finish((unsigned)(i%reader->slots()),group.minimum);
            stats.read_ms+=completed.read_ms;stats.wait_ms+=completed.wait_ms;
            stats.aligned_read_bytes+=completed.bytes;stats.reads++;
            for(size_t j=group.first;j<group.end;j++) {
                const auto & item=slices[j];
                stats.payload_bytes+=item.bytes;
                memcpy(item.destination,completed.data+(size_t)(item.offset-group.offset),item.bytes);
                DWORD previous;
                require(VirtualProtect(item.destination,item.bytes,PAGE_READONLY,&previous)!=0, "cannot protect loaded weights");
            }
            if(i+reader->slots()<groups.size())issue(i+reader->slots());
        }
        stats.io_wall_ms+=elapsed(io_start);
        stats.peak_outstanding_reads=reader->peak_outstanding();
        for(auto * target:targets)target->resident=true;
    }
};

nexus_expert_stream::nexus_expert_stream() : p(new impl) {}
nexus_expert_stream::~nexus_expert_stream() = default;

void nexus_expert_stream::attach(const std::vector<std::pair<std::string,ggml_tensor *>> & tensors,const std::string & path,size_t budget,const std::string & policy,const std::string & read_order,unsigned io_depth) {
    require(!p->reader && !tensors.empty(), "stream storage is already attached or model is missing");
    require(policy=="lru" || policy=="lfu", "supported streaming policies are lru and lfu");
    require(sizeof(void *)==8 && budget>0, "stream cache needs a 64-bit process and a positive budget");
    require(read_order=="expert" || read_order=="file", "supported read orders are expert and file");
    p->budget=budget;p->ceiling=budget;p->stats.budget_bytes=budget;
    p->lfu=policy=="lfu";p->file_order=read_order=="file";
    SYSTEM_INFO system; GetSystemInfo(&system); p->page=system.dwPageSize;
    p->reader=std::make_unique<nexus_aligned_reader>(path,io_depth);
    p->sector=p->reader->alignment();
    const uint64_t file_length=p->reader->file_bytes();
    ggml_context * raw_meta=nullptr;
    gguf_init_params gp{true,&raw_meta};
    std::unique_ptr<gguf_context,decltype(&gguf_free)> metadata(gguf_init_from_file(path.c_str(),gp),gguf_free);
    std::unique_ptr<ggml_context,decltype(&ggml_free)> meta(raw_meta,ggml_free);
    require(metadata!=nullptr,"cannot read model metadata");
    const std::regex pattern("^blk\\.([0-9]+)\\.ffn_(gate|up|down)_exps\\.weight$");
    std::map<int,std::set<std::string>> parts;
    size_t largest_read=0;
    for (const auto & item : tensors) {
        std::smatch match;
        if (!std::regex_match(item.first,match,pattern)) {
            require(item.first.find("_exps") == std::string::npos,"unsupported extra expert tensor layout");
            continue;
        }
        const int layer=std::stoi(match[1].str());
        require(parts[layer].insert(match[2].str()).second,"duplicate expert tensor");
        auto * t=item.second;
        require(t && t->buffer && ggml_backend_buffer_is_host(t->buffer) && ggml_is_contiguous(t) && !t->view_src,
                "streaming requires contiguous CPU weights with repacking disabled");
        require(t->ne[2]>0 && t->ne[2]<=4096 && t->ne[3]==1 && t->nb[2]%p->page==0,
                "expert slices must have independent page-aligned strides");
        const int64_t tensor_id=gguf_find_tensor(metadata.get(),item.first.c_str());
        require(tensor_id>=0,"expert tensor is missing from source GGUF");
        const uint64_t offset=gguf_get_data_offset(metadata.get())+gguf_get_tensor_offset(metadata.get(),tensor_id);
        const size_t bytes=ggml_nbytes(t);
        require(bytes==t->nb[2]*(size_t)t->ne[2] && offset<=file_length && bytes<=file_length-offset,
                "expert storage differs from GGUF or exceeds source length");
        const size_t index=p->tensors.size();
        p->tensors.push_back({});
        auto & target=p->tensors.back();
        target.tensor=t;target.original_data=t->data;target.original_buffer=t->buffer;
        target.bytes=bytes;target.stride=t->nb[2];target.offset=offset;target.layer=layer;target.experts=(int)t->ne[2];
        target.address=(char *)VirtualAlloc(nullptr,bytes,MEM_RESERVE,PAGE_NOACCESS);
        require(target.address!=nullptr,"cannot reserve expert address range");
        target.buffer=ggml_backend_cpu_buffer_from_ptr(target.address,bytes);
        require(target.buffer!=nullptr,"cannot wrap reserved expert storage");
        ggml_backend_buffer_set_usage(target.buffer,GGML_BACKEND_BUFFER_USAGE_WEIGHTS);
        t->data=target.address;t->buffer=target.buffer;
        for(int expert=0;expert<target.experts;expert++) {
            auto & entry=p->entries[{layer,expert}];
            entry.tensors.push_back(index);entry.bytes+=target.stride;entry.expert=expert;
        }
        p->total_expert_bytes+=bytes;
        largest_read=std::max(largest_read,rounded(target.stride+p->sector-1,p->sector));
    }
    require(!p->entries.empty() && p->entries.size()<=100000,"unsupported or missing routed experts");
    for(const auto & pair:parts) require(pair.second.size()==3,"streaming requires separate gate/up/down expert tensors");
    for(const auto & pair:p->entries) require(pair.second.tensors.size()==3,"inconsistent expert counts within a layer");
    // Bounded, separately reported staging space; coalescing does not expand the expert-cache budget.
    p->slot_bytes=rounded(p->file_order ? std::max(largest_read,(size_t)8*1024*1024) : largest_read,p->page);
    p->reader->allocate(p->slot_bytes);
    p->stats.bounce_bytes=p->reader->buffer_bytes();
}

void nexus_expert_stream::demand(int layer,const std::vector<int> & experts) {
    require(!p->failed,"stream cache cannot be reused after a storage failure");
    const auto start=clock_type::now();
    std::set<int> unique(experts.begin(),experts.end());
    require(!unique.empty(),"empty expert demand");
    for(auto & pair:p->entries) pair.second.pinned=false;
    size_t required=0;
    for(const int expert:unique) {
        const auto found=p->entries.find({layer,expert});
        require(found!=p->entries.end(),"router selected an unknown expert");
        found->second.pinned=true; required+=found->second.bytes;
    }
    require(required<=p->budget,"active experts exceed cache budget; reduce microbatch size or increase the explicit cache");
    std::vector<impl::entry *> missing;
    size_t needed=0;
    for(const int expert:unique) {
        auto & target=p->entries.at({layer,expert});
        p->stats.requests++;target.last=++p->sequence;target.frequency++;
        if(target.resident) { p->stats.hits++;continue; }
        p->stats.misses++;missing.push_back(&target);needed+=target.bytes;
    }
    try {
        p->make_room(needed);
        p->load(missing);
    } catch(...) {
        p->failed=true;p->reader->cancel_all();throw;
    }
    p->stats.demand_ms+=elapsed(start);
}
void nexus_expert_stream::adapt_budget(uint64_t available,uint64_t reserve) {
    require(p->reader && !p->failed && p->reader->outstanding()==0,"cannot adapt unattached, failed or busy storage");
    // Available physical RAM already excludes our committed/touched cache. Add only the
    // measured headroom, or return enough existing commitment to cover the observed deficit.
    const uint64_t committed=p->stats.committed_bytes;
    uint64_t target=available>=reserve ? committed+std::min<uint64_t>(available-reserve,p->ceiling) :
        (reserve-available>=committed ? 0 : committed-(reserve-available));
    target=std::min<uint64_t>(target,p->ceiling)/p->page*p->page;
    // Shrink immediately; grow only with meaningful headroom to avoid page-by-page oscillation.
    const size_t growth_step=std::max(p->page,std::min((size_t)32*1024*1024,p->ceiling/8));
    if(target==p->budget || (target>p->budget && target-p->budget<growth_step))return;
    p->budget=(size_t)target;p->stats.budget_bytes=target;p->stats.budget_changes++;
    for(auto & entry:p->entries)entry.second.pinned=false;
    try { p->make_room(0); } catch(...) { p->failed=true;throw; }
}
nexus_expert_stream::metrics nexus_expert_stream::snapshot() const { return p->stats; }
size_t nexus_expert_stream::alignment() const { return p->sector; }
size_t nexus_expert_stream::expert_bytes() const { return p->total_expert_bytes; }
