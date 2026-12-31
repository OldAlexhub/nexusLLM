@echo off
setlocal
set "OUT=%~1"
set "ROOT=%CD%"
set "SRC=%ROOT%\.nxllm-dev\src\llama.cpp"
set "LIBS=%ROOT%\.nxllm-dev\build\engine-msvc\llama.cpp"
set "TOOLS=%ROOT%\engine\tools"
set "NATIVE=%ROOT%\research\nvnm\native"
set "TEMP=%OUT%"
set "TMP=%OUT%"
if not exist "%OUT%\" exit /b 1
for /f "usebackq tokens=*" %%i in (`"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS set "VS=C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%OUT%" || exit /b 1
set FLAGS=/nologo /EHsc /O2 /MD /std:c++17 /utf-8 /DNDEBUG /DGGML_BACKEND_DL /DGGML_SHARED /DLLAMA_SHARED /DLLAMA_SUBPROCESS /I"%SRC%\src" /I"%SRC%\common" /I"%SRC%\vendor" /I"%SRC%\include" /I"%SRC%\ggml\include" /I"%TOOLS%"
if "%~2"=="calibrate" (
 cl %FLAGS% "%NATIVE%\calibrate.cpp" extended-reader.cpp /Fe:calibrate.exe /link psapi.lib || exit /b 1
) else (
 cl %FLAGS% "%NATIVE%\infer.cpp" "%TOOLS%\expert-stream.cpp" "%TOOLS%\aligned-reader.cpp" /Fe:infer.exe /link psapi.lib "%LIBS%\src\llama.lib" "%LIBS%\common\llama-common.lib" "%LIBS%\ggml\src\ggml-base.lib" "%LIBS%\ggml\src\ggml.lib" || exit /b 1
)
