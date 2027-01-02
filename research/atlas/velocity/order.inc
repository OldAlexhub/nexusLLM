            if(getenv("VEL_ORDER")){
                // Stationary per projection. Only already selected rows, no guesses.
                auto pre=(decltype(&PrefetchVirtualMemory))GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"PrefetchVirtualMemory");
                check(pre!=nullptr,"missing API");
                auto began=Clock::now();double budgetSec=0; for(auto& r:trio)for(auto s:misses){
                    
                    auto& p=s->pieces[r.part];
                    p.view.open(*r.partFile->mapping,r.offset+(s->key%experts)*r.stride,r.stride,false);
                    WIN32_MEMORY_RANGE_ENTRY range{(PVOID)p.view.data,r.stride};
                    check(pre(GetCurrentProcess(),1,&range,0),"demand read");
                    p.ptr=p.view.data;mappedBytes+=p.view.size;peakMapped=std::max(peakMapped,mappedBytes);publish(*s,r.part);
                    budgetSec+=r.stride/310e6;
                    if(budgetSec-ms(began)/1000.0>.016)std::this_thread::sleep_until(began+std::chrono::duration<double>(budgetSec));
                }
                return;
            }

