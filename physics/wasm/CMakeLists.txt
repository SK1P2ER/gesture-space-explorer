cmake_minimum_required(VERSION 3.25)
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

# Our defaults for Jolt's options, under our own names; the block below
# passes each to Jolt under Jolt's name.
macro(gse_jolt_option name default doc)
  set(GSE_JOLT_${name} ${default} CACHE BOOL "${doc} (Jolt's ${name})")
  list(APPEND GSE_JOLT_OPTIONS ${name})
endmacro()

# Jolt otherwise forces the static MSVC runtime on its own targets. Off, it
# inherits CMAKE_MSVC_RUNTIME_LIBRARY like the rest of the build.
gse_jolt_option(USE_STATIC_MSVC_RUNTIME_LIBRARY OFF "Use the static MSVC runtime library")
gse_jolt_option(CPP_EXCEPTIONS_ENABLED ON "Enable C++ exceptions")
gse_jolt_option(INTERPROCEDURAL_OPTIMIZATION OFF "Enable interprocedural optimizations")
gse_jolt_option(ENABLE_OBJECT_STREAM OFF "Compile the ObjectStream class and RTTI attribute information")
gse_jolt_option(DEBUG_RENDERER_IN_DEBUG_AND_RELEASE OFF "Enable debug renderer in Debug and Release builds")
gse_jolt_option(PROFILER_IN_DEBUG_AND_RELEASE OFF "Enable the profiler in Debug and Release builds")
gse_jolt_option(USE_WASM_SIMD OFF "Enable SIMD for WASM")
gse_jolt_option(USE_SSE4_1 OFF "Enable SSE4.1")
gse_jolt_option(USE_SSE4_2 OFF "Enable SSE4.2")
gse_jolt_option(USE_AVX OFF "Enable AVX")
gse_jolt_option(USE_AVX2 OFF "Enable AVX2")
gse_jolt_option(USE_LZCNT OFF "Enable LZCNT")
gse_jolt_option(USE_TZCNT OFF "Enable TZCNT")
gse_jolt_option(USE_F16C OFF "Enable F16C")
gse_jolt_option(USE_FMADD OFF "Enable FMADD")

FetchContent_Declare(
  JoltPhysics
  GIT_REPOSITORY https://github.com/jrouwe/JoltPhysics.git
  GIT_TAG v5.6.0
  GIT_SHALLOW TRUE
  SOURCE_SUBDIR Build
)
block(PROPAGATE joltphysics_SOURCE_DIR)
  # Jolt declares cmake_minimum_required(VERSION 3.20), which predates CMP0126
  # (3.21). Keep our normal variables intact if Jolt writes matching cache entries.
  set(CMAKE_POLICY_DEFAULT_CMP0126 NEW)
  # Keep Jolt static to match the static gse_physics facade, even if a parent
  # project sets BUILD_SHARED_LIBS=ON.
  set(_gse_had_build_shared_libs OFF)
  if(DEFINED CACHE{BUILD_SHARED_LIBS})
    set(_gse_had_build_shared_libs ON)
  endif()
  set(BUILD_SHARED_LIBS OFF)
  foreach(name IN LISTS GSE_JOLT_OPTIONS)
    # The normal variable set below would silently shadow a -D<name>. Compare
    # against the cache entry itself (not a shadowed normal variable) and fail
    # only when a cache entry disagrees with ours.
    set(ours OFF)
    if(GSE_JOLT_${name})
      set(ours ON)
    endif()
    if(DEFINED CACHE{${name}})
      set(_gse_cached_value "$CACHE{${name}}")
      set(plain OFF)
      if(_gse_cached_value)
        set(plain ON)
      endif()
      if(NOT plain STREQUAL ours)
        message(FATAL_ERROR "Set GSE_JOLT_${name}, not ${name}, to change Jolt's ${name}.")
      endif()
    endif()
    set(${name} ${ours})
  endforeach()
  FetchContent_MakeAvailable(JoltPhysics)
  # Keep a parent's BUILD_SHARED_LIBS; drop the one Jolt wrote.
  if(NOT _gse_had_build_shared_libs)
    unset(BUILD_SHARED_LIBS CACHE)
  endif()
  # Jolt writes some of these to the cache itself, and build dirs configured
  # before #38 still hold the ones we used to FORCE. Drop them all, so the check
  # above only ever sees values passed with -D. This project is always the
  # top-level one: a parent's entry and a stale one look the same in the cache,
  # so keeping a parent's would need an explicit signal from that parent.
  foreach(name IN LISTS GSE_JOLT_OPTIONS)
    unset(${name} CACHE)
  endforeach()
endblock()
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
