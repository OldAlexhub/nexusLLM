# Nexus Adaptive Inference Engine — native components built against pinned llama.cpp/ggml source.
# Upstream source is NOT vendored in this repository: scripts/engine/fetch-llama-src.mjs checks out the pinned commit
# (workers/inference/engine-manifest.json) and this project includes it as a subdirectory, so our tools and the
# same-toolchain baseline binaries come from one build.
cmake_minimum_required(VERSION 3.16)
project(nexus_engine C CXX)

set(NXLLM_LLAMA_SRC "" CACHE PATH "Path to the pinned llama.cpp source checkout")
if(NOT EXISTS "${NXLLM_LLAMA_SRC}/CMakeLists.txt")
  message(FATAL_ERROR "Set NXLLM_LLAMA_SRC to the pinned llama.cpp checkout")
endif()

set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
# Defaults to "standalone only"; as a subdirectory, common (and therefore the tools) would otherwise be skipped.
set(LLAMA_BUILD_COMMON ON CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS ON CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER ON CACHE BOOL "" FORCE)
add_subdirectory(${NXLLM_LLAMA_SRC} llama.cpp)

# E2 instrumentation: routing traces and gate-lookahead predictability (observes, never alters, routing).
add_executable(nexus-trace tools/nexus-trace.cpp)
target_link_libraries(nexus-trace PRIVATE llama-common llama ggml ${CMAKE_THREAD_LIBS_INIT})
target_compile_features(nexus-trace PRIVATE cxx_std_17)
set_target_properties(nexus-trace PROPERTIES RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
if(WIN32)
  target_link_libraries(nexus-trace PRIVATE psapi)
endif()

# Storage calibration (unbuffered device reads and page-fault-driven reads at expert-sized granularity).
add_executable(nexus-iobench tools/nexus-iobench.cpp)
target_compile_features(nexus-iobench PRIVATE cxx_std_17)
set_target_properties(nexus-iobench PROPERTIES RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
