@echo off
rem Builds pinned llama.cpp/ggml from source (CPU only) with the Visual Studio Build Tools toolchain.
rem Usage: build-llama.cmd <source-dir> <build-dir>
rem Uses the CMake and Ninja bundled with VS Build Tools; nothing is installed or changed system-wide.
setlocal
set SRC=%~1
set OUT=%~2
if "%SRC%"=="" (echo usage: build-llama.cmd ^<source-dir^> ^<build-dir^> & exit /b 2)
set VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
set PATH=%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%
cmake -S "%SRC%" -B "%OUT%" -G Ninja ^
  -DCMAKE_BUILD_TYPE=Release ^
  -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON ^
  -DGGML_CUDA=OFF -DGGML_VULKAN=OFF -DGGML_OPENMP=ON ^
  -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_EXAMPLES=ON -DLLAMA_BUILD_SERVER=ON || exit /b 1
cmake --build "%OUT%" --config Release -j 8 || exit /b 1
echo BUILD_OK
