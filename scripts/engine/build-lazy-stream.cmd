@echo off
rem Separate experimental build; the ordinary engine directory and upstream checkout stay intact.
rem Usage: build-lazy-stream.cmd <pinned-llama-source> <new-experimental-build-dir>
setlocal
if "%~1"=="" exit /b 2
if "%~2"=="" exit /b 2
for %%I in ("%~1") do set "SRC=%%~fI"
for %%I in ("%~2") do set "OUT=%%~fI"
rem Do not turn an existing baseline build into the experimental variant.
if exist "%OUT%\CMakeCache.txt" (
  findstr /c:"NXLLM_STREAM_LAZY_EXPERTS:BOOL=ON" "%OUT%\CMakeCache.txt" >nul || exit /b 3
)
node "%~dp0fetch-llama-src.mjs" "%SRC%" || exit /b 1
if not defined GIT_CONFIG_COUNT set "GIT_CONFIG_COUNT=0"
set "GIT_CONFIG_KEY_%GIT_CONFIG_COUNT%=safe.directory"
set "GIT_CONFIG_VALUE_%GIT_CONFIG_COUNT%=%SRC:\=/%"
set /a GIT_CONFIG_COUNT+=1 >nul
set "VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
set "PATH=%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
cmake -S "%~dp0..\..\engine" -B "%OUT%" -G Ninja -DCMAKE_BUILD_TYPE=Release -DNXLLM_LLAMA_SRC="%SRC%" -DNXLLM_STREAM_LAZY_EXPERTS=ON ^
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_CUDA=OFF -DGGML_VULKAN=OFF -DGGML_OPENMP=ON || exit /b 1
if not defined NXLLM_BUILD_JOBS set "NXLLM_BUILD_JOBS=2"
cmake --build "%OUT%" --config Release --target nexus-stream nexus-stream-test -j "%NXLLM_BUILD_JOBS%" || exit /b 1
echo LAZY_STREAM_BUILD_OK
