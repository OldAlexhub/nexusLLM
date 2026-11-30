// Windows resource boundary for trusted runtimes executing untrusted Wasm code.
// Filesystem, network, process and FFI authorization is separately enforced by Deno.
// Build: scripts/build-studio-runner.cmd. No user code runs before job assignment.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <vector>
#include <cstdio>
#include <cstdlib>

static std::wstring quote(const wchar_t* text) {
  std::wstring out=L"\""; unsigned slashes=0;
  for (; *text; ++text) {
    if (*text == L'\\') { ++slashes; continue; }
    if (*text == L'"') out.append(slashes*2+1,L'\\');
    else out.append(slashes,L'\\');
    out += *text; slashes=0;
  }
  out.append(slashes*2,L'\\'); return out+L"\"";
}
static int failure(const char* action) {
  std::fprintf(stderr,"Resource isolation failed: %s (%lu)\n",action,GetLastError());
  return 125;
}
int wmain(int argc,wchar_t** argv) {
  if (argc<6) return 125;
  const auto memory=_wcstoui64(argv[1],nullptr,10);
  const auto cpu=wcstoul(argv[2],nullptr,10), wall=wcstoul(argv[3],nullptr,10);
  if(memory<64 || memory>8192 || cpu<100 || cpu>5000 || wall<100 || wall>300000) return 125;
  HANDLE job=CreateJobObjectW(nullptr,nullptr);
  if(!job) return failure("create job");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE |
    JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_JOB_MEMORY | JOB_OBJECT_LIMIT_PROCESS_MEMORY |
    JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  limits.BasicLimitInformation.ActiveProcessLimit=1;
  limits.JobMemoryLimit=static_cast<SIZE_T>(memory)*1024*1024;
  limits.ProcessMemoryLimit=limits.JobMemoryLimit;
  if(!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits))) return failure("memory/process limits");
  JOBOBJECT_CPU_RATE_CONTROL_INFORMATION rate{};
  rate.ControlFlags=JOB_OBJECT_CPU_RATE_CONTROL_ENABLE|JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
  rate.CpuRate=cpu;
  if(!SetInformationJobObject(job,JobObjectCpuRateControlInformation,&rate,sizeof(rate))) return failure("CPU limit");
  JOBOBJECT_BASIC_UI_RESTRICTIONS ui{};
  ui.UIRestrictionsClass=JOB_OBJECT_UILIMIT_ALL;
  if(!SetInformationJobObject(job,JobObjectBasicUIRestrictions,&ui,sizeof(ui))) return failure("UI isolation");
  HANDLE handles[3]={GetStdHandle(STD_INPUT_HANDLE),GetStdHandle(STD_OUTPUT_HANDLE),GetStdHandle(STD_ERROR_HANDLE)};
  for (auto h:handles) if(!h || h==INVALID_HANDLE_VALUE || !SetHandleInformation(h,HANDLE_FLAG_INHERIT,HANDLE_FLAG_INHERIT)) return failure("stdio");
  SIZE_T size=0;
  InitializeProcThreadAttributeList(nullptr,1,0,&size);
  std::vector<unsigned char> attrs(size);
  auto list=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attrs.data());
  if(!InitializeProcThreadAttributeList(list,1,0,&size) ||
     !UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,handles,sizeof(handles),nullptr,nullptr)) return failure("inherited handles");
  STARTUPINFOEXW si{}; si.StartupInfo.cb=sizeof(si);
  si.StartupInfo.dwFlags=STARTF_USESTDHANDLES|STARTF_USESHOWWINDOW; si.StartupInfo.wShowWindow=SW_HIDE;
  si.StartupInfo.hStdInput=handles[0];si.StartupInfo.hStdOutput=handles[1];si.StartupInfo.hStdError=handles[2];si.lpAttributeList=list;
  std::wstring command;
  for(int i=4;i<argc;++i) { if(i>4) command+=L' '; command+=quote(argv[i]); }
  PROCESS_INFORMATION child{};
  BOOL created=CreateProcessW(argv[4],command.data(),nullptr,nullptr,TRUE,
    CREATE_SUSPENDED|CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT,nullptr,nullptr,&si.StartupInfo,&child);
  DeleteProcThreadAttributeList(list);
  if(!created) return failure("start runtime");
  if(!AssignProcessToJobObject(job,child.hProcess)) {
    TerminateProcess(child.hProcess,125); return failure("assign job");
  }
  if(ResumeThread(child.hThread)==static_cast<DWORD>(-1)) {
    TerminateJobObject(job,125); return failure("resume runtime");
  }
  CloseHandle(child.hThread);
  DWORD wait=WaitForSingleObject(child.hProcess,wall), code=125;
  if(wait==WAIT_TIMEOUT) { TerminateJobObject(job,124); code=124; WaitForSingleObject(child.hProcess,5000); }
  else if(wait==WAIT_OBJECT_0) GetExitCodeProcess(child.hProcess,&code);
  else TerminateJobObject(job,125);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION usage{};
  QueryInformationJobObject(job,JobObjectExtendedLimitInformation,&usage,sizeof(usage),nullptr);
  std::fprintf(stderr,"\nNEXUS_RESOURCE_USAGE {\"peakMemoryBytes\":%llu,\"exitCode\":%lu}\n",
    static_cast<unsigned long long>(usage.PeakJobMemoryUsed),code);
  CloseHandle(child.hProcess);CloseHandle(job);
  return static_cast<int>(code);
}
