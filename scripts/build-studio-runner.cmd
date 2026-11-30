@echo off
setlocal
set "VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
pushd "%~dp0..\workers\studio" || exit /b 1
cl /nologo /O2 /MT /W4 /std:c++17 /EHsc /Brepro job-runner.cpp /link /Brepro /OUT:job-runner.exe || exit /b 1
popd
