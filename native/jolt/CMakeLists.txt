# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
# Builds Jolt Physics (static) and the GloamingLegend C ABI shim as gloaming_jolt.dll.
# Usage:
#   cmake -S native/jolt -B artifacts/m13/build-native -G "Visual Studio 17 2022" -A x64 -DJOLT_SOURCE_DIR=<abs>/JoltPhysics
#   cmake --build artifacts/m13/build-native --config Release --target gloaming_jolt
cmake_minimum_required(VERSION 3.20)
project(gloaming_jolt LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT JOLT_SOURCE_DIR)
  message(FATAL_ERROR "JOLT_SOURCE_DIR must point to the pinned JoltPhysics checkout")
endif()

set(TARGET_UNIT_TESTS OFF CACHE BOOL "" FORCE)
set(TARGET_HELLO_WORLD OFF CACHE BOOL "" FORCE)
set(TARGET_PERFORMANCE_TEST OFF CACHE BOOL "" FORCE)
set(TARGET_SAMPLES OFF CACHE BOOL "" FORCE)
set(TARGET_VIEWER OFF CACHE BOOL "" FORCE)
set(ENABLE_ALL_WARNINGS OFF CACHE BOOL "" FORCE)
set(INTERPROCEDURAL_OPTIMIZATION OFF CACHE BOOL "" FORCE)
set(GENERATE_DEBUG_SYMBOLS OFF CACHE BOOL "" FORCE)
set(USE_STATIC_MSVC_RUNTIME_LIBRARY ON CACHE BOOL "" FORCE)
set(JPH_BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

add_subdirectory("${JOLT_SOURCE_DIR}/Build" "${CMAKE_BINARY_DIR}/jolt")

if(EMSCRIPTEN)
  add_executable(gloaming_jolt gloaming_jolt.cpp)
  target_link_libraries(gloaming_jolt PRIVATE Jolt)
  target_compile_options(gloaming_jolt PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)
  target_link_options(gloaming_jolt PRIVATE
    -sMODULARIZE=1
    -sEXPORT_ES6=1
    -sEXPORT_NAME=createGloamingJolt
    -sENVIRONMENT=web,worker,node
    -sALLOW_MEMORY_GROWTH=1
    -sINITIAL_MEMORY=33554432
    -sSTACK_SIZE=1048576
    -sEXPORTED_FUNCTIONS=['_malloc','_free']
    -sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPF32','HEAP32','HEAPU32','HEAPU8']
  )
  set_target_properties(gloaming_jolt PROPERTIES SUFFIX ".js")
  return()
endif()

add_library(gloaming_jolt SHARED gloaming_jolt.cpp)
target_link_libraries(gloaming_jolt PRIVATE Jolt)
if(MSVC)
  target_compile_options(gloaming_jolt PRIVATE /W3 /EHsc)
else()
  target_compile_options(gloaming_jolt PRIVATE -O2 -Wall -Wextra -Wno-unused-parameter)
  target_link_options(gloaming_jolt PRIVATE -static-libgcc -static-libstdc++)
endif()
set_target_properties(gloaming_jolt PROPERTIES OUTPUT_NAME "gloaming_jolt")
