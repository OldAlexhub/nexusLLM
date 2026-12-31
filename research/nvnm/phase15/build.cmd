@echo off
setlocal
set "OUT=%~1"
set "BASE=%CD%"
set "TOOLS=%BASE%\engine\tools"
set "SRC=%BASE%\.nxllm-dev\src\llama.cpp"
set "LIBS=%BASE%\.nxllm-dev\build\engine-msvc\llama.cpp"
set "P=%BASE%\research\nvnm\phase15"
set "TMP=%OUT%"
set "TEMP=%OUT%"
for /f "usebackq tokens=*" %%i in (`"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS set "VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
set "PATH=%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;%VS%\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
cd /d "%OUT%" || exit /b 1
if "%~2"=="cpu" (
 cmake -S . -B cpu15 -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_LLAMAFILE=ON -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DGGML_CUDA=OFF -DGGML_VULKAN=OFF -DGGML_OPENMP=ON -DBUILD_SHARED_LIBS=ON -DGGML_BUILD_TESTS=OFF -DGGML_BUILD_EXAMPLES=OFF || exit /b 1
 cmake --build cpu15 --target ggml-cpu-alderlake -j 1 || exit /b 1
 exit /b 0
)
set FLAGS=/nologo /O2 /MD /EHsc /utf-8 /std:c++17 /DNDEBUG /DGGML_BACKEND_DL /DGGML_SHARED /DLLAMA_SHARED /DLLAMA_SUBPROCESS /I"%P%" /I"%OUT%" /I"%SRC%\src" /I"%SRC%\include" /I"%SRC%\common" /I"%SRC%\vendor" /I"%SRC%\ggml\include" /I"%TOOLS%"
if "%~2"=="stress" (
 cl %FLAGS% "%P%\stress.cpp" /Fe:stress.exe /link psapi.lib || exit /b 1
 exit /b 0
)
if "%~2"=="profile" (
 cl %FLAGS% profile.cpp "%TOOLS%\expert-stream.cpp" reader.cpp /Fe:profile.exe /link psapi.lib "%LIBS%\src\llama.lib" "%LIBS%\common\llama-common.lib" "%LIBS%\ggml\src\ggml-base.lib" "%LIBS%\ggml\src\ggml.lib" || exit /b 1
 exit /b 0
)
if "%~2"=="micro" (
 cl %FLAGS% "%P%\micro.cpp" /Fe:micro.exe /link psapi.lib || exit /b 1
) else (
 cl %FLAGS% driver.cpp "%TOOLS%\expert-stream.cpp" reader.cpp /Fe:worker.exe /link psapi.lib "%LIBS%\src\llama.lib" "%LIBS%\common\llama-common.lib" "%LIBS%\ggml\src\ggml-base.lib" "%LIBS%\ggml\src\ggml.lib" || exit /b 1
)
