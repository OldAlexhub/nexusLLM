@echo off
rem Builds the Nexus engine tools (engine/) together with pinned llama.cpp (CPU only), using VS Build Tools.
rem Usage: build-engine.cmd <llama-src-dir> <build-dir>
setlocal
set SRC=%~1
set OUT=%~2
if "%SRC%"=="" (echo usage: build-engine.cmd ^<llama-src-dir^> ^<build-dir^> & exit /b 2)
rem Resolve to absolute paths (the repository path contains spaces).
for %%I in ("%SRC%") do set "SRC=%%~fI"
for %%I in ("%OUT%") do set "OUT=%%~fI"
set VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
set PATH=%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%
cmake -S "%~dp0..\..\engine" -B "%OUT%" -G Ninja -DCMAKE_BUILD_TYPE=Release -DNXLLM_LLAMA_SRC="%SRC%" ^
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_CUDA=OFF -DGGML_VULKAN=OFF -DGGML_OPENMP=ON || exit /b 1
cmake --build "%OUT%" --config Release -j 8 || exit /b 1
echo BUILD_OK
