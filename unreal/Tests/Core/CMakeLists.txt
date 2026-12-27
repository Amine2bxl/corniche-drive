# Builds the simulation core on its own, without Unreal, and runs its tests.
#   cmake -S unreal/Tests/Core -B build/core -DCMAKE_BUILD_TYPE=Release && cmake --build build/core -j && ctest --test-dir build/core -j4 --output-on-failure
cmake_minimum_required(VERSION 3.20)
project(CornicheCoreTests LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
	set(CMAKE_BUILD_TYPE Release)
endif()

set(CORE ${CMAKE_CURRENT_SOURCE_DIR}/../../Source/CornicheCore)
file(GLOB CORE_SOURCES CONFIGURE_DEPENDS ${CORE}/Private/*.cpp)
# The module file of Unreal is the only one that needs the engine.
list(FILTER CORE_SOURCES EXCLUDE REGEX "CornicheCoreModule.cpp$")

add_library(CornicheCore STATIC ${CORE_SOURCES})
target_include_directories(CornicheCore PUBLIC ${CORE}/Public)

option(CORNICHE_SANITIZE "Address and undefined behaviour sanitizers" OFF)
if(MSVC)
	target_compile_options(CornicheCore PUBLIC /W4 /WX /permissive- /EHs-c- /GR-)
	target_compile_definitions(CornicheCore PUBLIC _HAS_EXCEPTIONS=0 _CRT_SECURE_NO_WARNINGS)
else()
	# The same restrictions as Unreal: no exceptions, no run-time type information, no shadowed names.
	target_compile_options(CornicheCore PUBLIC -Wall -Wextra -Wshadow -Wconversion -Wno-sign-conversion -Werror -fno-exceptions -fno-rtti)
	if(CORNICHE_SANITIZE)
		target_compile_options(CornicheCore PUBLIC -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer)
		target_link_options(CornicheCore PUBLIC -fsanitize=address,undefined)
	endif()
endif()

file(GLOB TEST_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*Tests.cpp)
# The reader of mesh files belongs to the editor module, but needs nothing of the engine.
set(EDITOR ${CMAKE_CURRENT_SOURCE_DIR}/../../Source/CornicheEditor/Private)
add_executable(core_tests Main.cpp ${TEST_SOURCES} ${EDITOR}/Glb.cpp)
target_link_libraries(core_tests PRIVATE CornicheCore)
target_include_directories(core_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR} ${EDITOR})
target_compile_definitions(core_tests PRIVATE CORNICHE_REPO="${CMAKE_CURRENT_SOURCE_DIR}/../../..")

# For the check pictures of Pipeline/corniche_preview: smoke, spray and marks of a few seconds of driving; what the sky gets at some hour under some weather.
add_executable(effects_scene EffectsScene.cpp)
target_link_libraries(effects_scene PRIVATE CornicheCore)
add_executable(sky_scene SkyScene.cpp)
target_link_libraries(sky_scene PRIVATE CornicheCore)

# Four shares that run at the same time: ctest -j4
enable_testing()
foreach(share RANGE 1 4)
	add_test(NAME core_${share} COMMAND core_tests ${share}/4)
endforeach()
