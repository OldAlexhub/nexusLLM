// Count resident virtual pages by region type. Never add this to process WS.
static json resident_pages() {
    SYSTEM_INFO si{}; GetSystemInfo(&si);
    std::vector<ULONG_PTR> buf(1u<<17);
    for (;;) {
        if (QueryWorkingSet(GetCurrentProcess(),buf.data(),DWORD(buf.size()*sizeof(ULONG_PTR)))) break;
        check(GetLastError()==ERROR_BAD_LENGTH && buf.size()<(1u<<23),"working set snapshot");
        buf.resize(buf.size()*2);
    }
    auto info=reinterpret_cast<const PSAPI_WORKING_SET_INFORMATION*>(buf.data());
    check(info->NumberOfEntries<buf.size(),"snapshot length");
    std::vector<uintptr_t> pages;
    for(size_t i=0;i<info->NumberOfEntries;++i)
        pages.push_back(uintptr_t(info->WorkingSetInfo[i].VirtualPage)*si.dwPageSize);
    std::sort(pages.begin(),pages.end());
    uintptr_t end=0; size_t mapped=0,images=0,priv=0,unknown=0,gguf=0;
    MEMORY_BASIC_INFORMATION region{}; bool weights=false;
    for(auto p:pages) {
        if(p>=end) {
            region={};weights=false;
            if (!VirtualQuery((void*)p,&region,sizeof(region))) {++unknown;continue;}
            end=uintptr_t(region.BaseAddress)+region.RegionSize;
            if(region.Type==MEM_MAPPED){
                wchar_t name[1024]={};
                auto n=GetMappedFileNameW(GetCurrentProcess(),(void*)p,name,1023);
                weights=n>=5 && _wcsicmp(name+n-5,L".gguf")==0;
            }
        }
        if(region.Type==MEM_MAPPED){++mapped;gguf+=weights;}
        else if(region.Type==MEM_PRIVATE)++priv;
        else if(region.Type==MEM_IMAGE)++images;
        else ++unknown;
    }
    return {{"pageBytes",si.dwPageSize},{"mapped",mapped},{"ggufSubset",gguf},
            {"images",images},{"private",priv},{"unknown",unknown},{"total",pages.size()}};
}
