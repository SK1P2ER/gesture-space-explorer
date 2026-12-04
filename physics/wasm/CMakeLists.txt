cmake_minimum_required(VERSION 3.24)
project(GsePhysics LANGUAGES CXX)

# CI installs the version this file names; a local build must use the same
# one, since Emscripten changes runtime behavior between releases.
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/.emsdk-version" GSE_EMSDK_VERSION)
string(STRIP "${GSE_EMSDK_VERSION}" GSE_EMSDK_VERSION)
if(EMSCRIPTEN AND NOT EMSCRIPTEN_VERSION VERSION_EQUAL GSE_EMSDK_VERSION)
  message(FATAL_ERROR
    "Emscripten ${EMSCRIPTEN_VERSION} is active, but physics/wasm/.emsdk-version "
    "pins ${GSE_EMSDK_VERSION}. Run: emsdk install ${GSE_EMSDK_VERSION} && "
    "emsdk activate ${GSE_EMSDK_VERSION}")
endif()

include(FetchContent)
find_package(Git REQUIRED)

# Jolt otherwise forces the static MSVC runtime on its own targets. Off, it
# inherits CMAKE_MSVC_RUNTIME_LIBRARY like the rest of the build.
set(USE_STATIC_MSVC_RUNTIME_LIBRARY OFF CACHE BOOL "Use the static MSVC runtime library")
set(CPP_EXCEPTIONS_ENABLED ON CACHE BOOL "Enable C++ exceptions")
set(INTERPROCEDURAL_OPTIMIZATION OFF CACHE BOOL "Enable interprocedural optimizations")
set(ENABLE_OBJECT_STREAM OFF CACHE BOOL "Compile the ObjectStream class and RTTI attribute information")
set(DEBUG_RENDERER_IN_DEBUG_AND_RELEASE OFF CACHE BOOL "Enable debug renderer in Debug and Release builds")
set(PROFILER_IN_DEBUG_AND_RELEASE OFF CACHE BOOL "Enable the profiler in Debug and Release builds")
set(USE_WASM_SIMD OFF CACHE BOOL "Enable SIMD for WASM")
set(USE_SSE4_1 OFF CACHE BOOL "Enable SSE4.1")
set(USE_SSE4_2 OFF CACHE BOOL "Enable SSE4.2")
set(USE_AVX OFF CACHE BOOL "Enable AVX")
set(USE_AVX2 OFF CACHE BOOL "Enable AVX2")
set(USE_LZCNT OFF CACHE BOOL "Enable LZCNT")
set(USE_TZCNT OFF CACHE BOOL "Enable TZCNT")
set(USE_F16C OFF CACHE BOOL "Enable F16C")
set(USE_FMADD OFF CACHE BOOL "Enable FMADD")

FetchContent_Declare(
  JoltPhysics
  GIT_REPOSITORY https://github.com/jrouwe/JoltPhysics.git
  GIT_TAG v5.6.0
  GIT_SHALLOW TRUE
  SOURCE_SUBDIR Build
)
FetchContent_MakeAvailable(JoltPhysics)
execute_process(
  COMMAND "${GIT_EXECUTABLE}" -C "${joltphysics_SOURCE_DIR}" rev-parse HEAD
  OUTPUT_VARIABLE JOLT_PHYSICS_COMMIT
  OUTPUT_STRIP_TRAILING_WHITESPACE
  RESULT_VARIABLE JOLT_PHYSICS_GIT_RESULT
)
if(NOT JOLT_PHYSICS_GIT_RESULT EQUAL 0 OR
   NOT JOLT_PHYSICS_COMMIT STREQUAL "e77f175595e64cb44218cc9d9d56fc365ad0e36a")
  message(FATAL_ERROR "Jolt Physics v5.6.0 must resolve to the pinned source commit.")
endif()

add_library(gse_physics STATIC gse_physics.cpp)
target_link_libraries(gse_physics PUBLIC Jolt)
target_compile_features(gse_physics PUBLIC cxx_std_17)
set_target_properties(gse_physics PROPERTIES CXX_EXTENSIONS OFF)

if(EMSCRIPTEN)
  add_executable(gse_physics_wasm gse_physics_bindings.cpp)
  target_link_libraries(gse_physics_wasm PRIVATE gse_physics)
  target_compile_options(gse_physics PRIVATE -fexceptions)
  target_compile_options(gse_physics_wasm PRIVATE -fexceptions)
  target_link_options(gse_physics_wasm PRIVATE
    --bind
    -fexceptions
    -sDISABLE_EXCEPTION_CATCHING=0
    -sMODULARIZE=1
    -sEXPORT_ES6=1
    -sEXPORT_NAME=createGsePhysicsModule
    -sEXPORTED_RUNTIME_METHODS=getExceptionMessage,decrementExceptionRefcount,stackSave,stackRestore
    -sENVIRONMENT=web,node
    -sALLOW_MEMORY_GROWTH=1
    -sINITIAL_MEMORY=67108864
    -sSTACK_SIZE=5242880
    -sNO_EXIT_RUNTIME=1
  )
  set_target_properties(gse_physics_wasm PROPERTIES
    OUTPUT_NAME gse_physics
    SUFFIX ".js"
    CXX_EXTENSIONS OFF
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../../public/physics"
  )
else()
  enable_testing()
  add_executable(gse_physics_native_smoke native_smoke.cpp)
  target_link_libraries(gse_physics_native_smoke PRIVATE gse_physics)
  set_target_properties(gse_physics_native_smoke PROPERTIES CXX_EXTENSIONS OFF)
  add_test(NAME gse_physics_native_smoke COMMAND gse_physics_native_smoke)
endif()
