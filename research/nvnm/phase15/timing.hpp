#pragma once
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <nlohmann/json.hpp>
namespace measure {
using tick=std::chrono::steady_clock;
struct Counter {
    double ms=0;
    uint64_t count=0;
    void add(tick::time_point start){
        ms+=std::chrono::duration<double,std::milli>(tick::now()-start).count();
        ++count;
    }
};
#define NX_METRICS(X) X(reserve) X(commit) X(decommit) X(protect) X(firstTouch) X(copy) X(evict) X(prep) X(submit) X(retire) X(cancel) X(lock) X(bind) X(route) X(graph) X(callback) X(sample) X(write) X(stats) X(trace) X(mapping) X(integrity) X(lookup) X(publish) X(serialize) X(recycle)
#define FIELD(name) Counter name;
inline struct Timers { NX_METRICS(FIELD) } totals;
#undef FIELD
inline bool enabled=std::getenv("NV15_LIGHT")==nullptr;
struct Timer {
    Counter& c;
    tick::time_point begin;
    explicit Timer(Counter& x):c(x),begin(enabled?tick::now():tick::time_point{}){}
    ~Timer(){if(enabled)c.add(begin);}
};
inline nlohmann::json report(){
    nlohmann::json out;
#define EXPORT(name) out[#name]={{"ms",totals.name.ms},{"n",totals.name.count}};
    NX_METRICS(EXPORT)
#undef EXPORT
    return out;
}
}
#define TIMED(metric,expr) ([&](){measure::Timer watch(measure::totals.metric);return (expr);}())
