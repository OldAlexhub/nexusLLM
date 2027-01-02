            if(getenv("VEL_ORDER") && ids.size()>size_t(8)){
                // Two independent lanes over real demand. Each wave is fenced before another can start.
                auto pre=(decltype(&PrefetchVirtualMemory))GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"PrefetchVirtualMemory");
                check(pre!=nullptr,"missing API");
                std::vector<WIN32_MEMORY_RANGE_ENTRY> tasks;
                for(auto& r:trio)for(auto s:misses){
                    auto& p=s->pieces[r.part];
                    p.view.open(*r.partFile->mapping,r.offset+(s->key%experts)*r.stride,r.stride,false);
                    tasks.push_back({(PVOID)p.view.data,r.stride});
                    p.ptr=p.view.data;mappedBytes+=p.view.size;peakMapped=std::max(peakMapped,mappedBytes);publish(*s,r.part);
                }
                for(size_t i=0;i<tasks.size();i+=12){
                    const size_t end=std::min(tasks.size(),i+12),mid=(end+i)/2;
                    size_t bytes=0;
                    for(size_t j=i;j<end;j++)bytes+=tasks[j].NumberOfBytes;
                    auto t0=Clock::now();
                    BOOL ok=TRUE;
                    std::thread helper([&]{if(mid>i)ok=pre(GetCurrentProcess(),mid-i,tasks.data()+i,0);});
                    auto other=pre(GetCurrentProcess(),end-mid,tasks.data()+mid,0);
                    helper.join();check(ok&&other,"range wave");
                    std::this_thread::sleep_until(t0+std::chrono::duration<double>(bytes/305e6));
                }
                return;
            }

