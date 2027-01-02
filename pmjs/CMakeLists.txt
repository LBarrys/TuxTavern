cmake_minimum_required(VERSION 3.20)
if(POLICY CMP0135)
  cmake_policy(SET CMP0135 NEW)
endif()
project(pmjs_native_runtime VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
option(BUILD_TESTING "Configure native and JavaScript tests" OFF)
option(PMJS_OFFLINE "Require prepared third-party inputs without downloads" OFF)
message(STATUS "PMJS compiler: ${CMAKE_CXX_COMPILER} (${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION})")
message(STATUS "PMJS target: ${CMAKE_SYSTEM_NAME}/${CMAKE_SYSTEM_PROCESSOR}; cross=${CMAKE_CROSSCOMPILING}; sysroot=${CMAKE_SYSROOT}")
find_path(PMJS_NODE_API_HEADERS NAMES node_api.h PATH_SUFFIXES node nodejs/src)
if(NOT PMJS_NODE_API_HEADERS OR NOT EXISTS "${PMJS_NODE_API_HEADERS}/node_api.h")
  message(FATAL_ERROR "Set PMJS_NODE_API_HEADERS to the selected Node SDK's include/node directory (Node-API 8 or newer)")
endif()
message(STATUS "PMJS Node-API headers: ${PMJS_NODE_API_HEADERS}; addon ABI=8")

find_package(PkgConfig REQUIRED)
pkg_check_modules(SDL2 REQUIRED IMPORTED_TARGET sdl2)
pkg_check_modules(EGL REQUIRED IMPORTED_TARGET egl)
pkg_check_modules(GLES REQUIRED IMPORTED_TARGET glesv2)
pkg_check_modules(PNG REQUIRED IMPORTED_TARGET libpng)
pkg_check_modules(WEBP REQUIRED IMPORTED_TARGET libwebp)
pkg_check_modules(ZLIB REQUIRED IMPORTED_TARGET zlib)
pkg_check_modules(JPEG REQUIRED IMPORTED_TARGET libjpeg)
pkg_check_modules(FREETYPE REQUIRED IMPORTED_TARGET freetype2)
pkg_check_modules(HARFBUZZ REQUIRED IMPORTED_TARGET harfbuzz)
pkg_check_modules(AVFORMAT REQUIRED IMPORTED_TARGET libavformat)
pkg_check_modules(AVCODEC REQUIRED IMPORTED_TARGET libavcodec)
pkg_check_modules(AVUTIL REQUIRED IMPORTED_TARGET libavutil)
pkg_check_modules(SWRESAMPLE REQUIRED IMPORTED_TARGET libswresample)
pkg_check_modules(SWSCALE REQUIRED IMPORTED_TARGET libswscale)

message(STATUS "PMJS dependency versions: SDL2=${SDL2_VERSION} EGL=${EGL_VERSION} GLES=${GLES_VERSION} PNG=${PNG_VERSION} WEBP=${WEBP_VERSION} JPEG=${JPEG_VERSION} FREETYPE=${FREETYPE_VERSION} HARFBUZZ=${HARFBUZZ_VERSION} AVFORMAT=${AVFORMAT_VERSION} AVCODEC=${AVCODEC_VERSION} AVUTIL=${AVUTIL_VERSION} SWRESAMPLE=${SWRESAMPLE_VERSION} SWSCALE=${SWSCALE_VERSION}")

set(PMJS_PLATFORM_LIBS PkgConfig::SDL2 PkgConfig::EGL PkgConfig::GLES ${CMAKE_DL_LIBS})
set(PMJS_MEDIA_LIBS PkgConfig::AVFORMAT PkgConfig::AVCODEC PkgConfig::AVUTIL PkgConfig::SWRESAMPLE PkgConfig::SWSCALE)
include(cmake/Effekseer.cmake)
pkg_check_modules(LZ4 REQUIRED IMPORTED_TARGET liblz4)
add_library(pmjs_lz4 INTERFACE)
target_link_libraries(pmjs_lz4 INTERFACE PkgConfig::LZ4)
set(PMJS_RUNTIME_SOURCES
  src/runtime_core.cpp
  src/platform/platform.cpp
  src/platform/dialog.cpp
  src/graphics/renderer_core.cpp
  src/graphics/renderer_draw.cpp
  src/graphics/renderer_custom_filters.cpp
  src/graphics/program_binary_cache.cpp
  src/graphics/renderer_programs.cpp
  src/graphics/renderer_scene.cpp
  src/graphics/resources.cpp
  src/assets/png_recovery.cpp
  src/assets/psd_decoder.cpp
  src/graphics/resources_tiles.cpp
  src/assets/asset_processor.cpp
  src/assets/prepared_page.cpp
  src/assets/tile_assets.cpp
  src/canvas/canvas.cpp
  src/canvas/canvas_composite.cpp
  src/canvas/canvas_paint.cpp
  src/canvas/text_layout.cpp
  src/platform/vfs.cpp
  src/platform/file_identity.cpp
  src/media/media_decoder.cpp
  src/media/encrypted_audio_file.cpp
  src/media/media_service.cpp
  src/effects/effects.cpp)

option(PMJS_ENABLE_WERROR "Treat compiler warnings as errors" OFF)
option(PMJS_ENABLE_SANITIZERS "Build with AddressSanitizer and UndefinedBehaviorSanitizer" OFF)

set(PMJS_BASE_COMPILE_OPTIONS -Wall -Wextra -Wpedantic -Wshadow)
if(PMJS_ENABLE_WERROR)
  list(APPEND PMJS_BASE_COMPILE_OPTIONS -Werror)
endif()

file(READ "${CMAKE_CURRENT_SOURCE_DIR}/js/pmjs-web/fallback-font.js" PMJS_FALLBACK_FONT_SOURCE)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/js/pmjs-web/fallback-font.js")
string(REGEX MATCH "var glyphs = \\[([^;]+)\\];" PMJS_FALLBACK_GLYPH_MATCH "${PMJS_FALLBACK_FONT_SOURCE}")
if(NOT PMJS_FALLBACK_GLYPH_MATCH)
  message(FATAL_ERROR "Fallback font glyph table is missing")
endif()
string(REPLACE "[" "{" PMJS_FALLBACK_GLYPHS "${CMAKE_MATCH_1}")
string(REPLACE "]" "}" PMJS_FALLBACK_GLYPHS "${PMJS_FALLBACK_GLYPHS}")
configure_file(src/fallback_font.hpp.in generated/fallback_font.hpp @ONLY)

add_library(pmjs_runtime STATIC ${PMJS_RUNTIME_SOURCES})
target_include_directories(pmjs_runtime PUBLIC src PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
target_compile_options(pmjs_runtime PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
target_link_libraries(pmjs_runtime PUBLIC ${PMJS_PLATFORM_LIBS} PkgConfig::PNG PkgConfig::WEBP PkgConfig::ZLIB pmjs_lz4
  PkgConfig::JPEG PkgConfig::FREETYPE PkgConfig::HARFBUZZ ${PMJS_MEDIA_LIBS} EffekseerRendererGL m dl pthread)

add_library(pmjs_native MODULE
  src/node/node_addon.cpp
  src/node/node_addon_compression.cpp
  src/node/node_addon_canvas.cpp
  src/node/node_addon_dialog.cpp
  src/node/node_addon_common.cpp
  src/node/node_addon_entry.cpp
  src/node/node_addon_effects.cpp
  src/node/node_addon_graphics.cpp
  src/node/node_addon_media.cpp
  src/node/node_addon_video.cpp
  src/node/node_addon_platform.cpp
  src/node/node_addon_resources.cpp
  src/node/node_addon_assets.cpp
  src/node/node_addon_runtime.cpp)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/../LICENSES/pmjs/effekseer.LICENSE" PMJS_EFFECTS_LICENSE)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/../LICENSES/pmjs/effekseer.LICENSE")
configure_file(src/effects/effects_license.hpp.in generated/effects_license.hpp @ONLY)
target_include_directories(pmjs_native PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
target_include_directories(pmjs_native PRIVATE src)
target_include_directories(pmjs_native SYSTEM PRIVATE "${PMJS_NODE_API_HEADERS}")
target_compile_definitions(pmjs_native PRIVATE NODE_GYP_MODULE_NAME=pmjs_native NAPI_VERSION=8)
target_compile_options(pmjs_native PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
target_link_libraries(pmjs_native PRIVATE pmjs_runtime)
set_target_properties(pmjs_native PROPERTIES PREFIX "" SUFFIX ".node")
set_target_properties(pmjs_native PROPERTIES INSTALL_RPATH "$ORIGIN" INSTALL_RPATH_USE_LINK_PATH FALSE)

if(PMJS_ENABLE_SANITIZERS)
  set(PMJS_SANITIZER_FLAGS -fsanitize=address,undefined -fno-omit-frame-pointer)
  target_compile_options(pmjs_runtime PRIVATE ${PMJS_SANITIZER_FLAGS})
  target_link_options(pmjs_runtime PUBLIC ${PMJS_SANITIZER_FLAGS})
  target_compile_options(pmjs_native PRIVATE ${PMJS_SANITIZER_FLAGS})
  target_link_options(pmjs_native PUBLIC ${PMJS_SANITIZER_FLAGS})
endif()

include(CTest)
if(BUILD_TESTING)
  find_program(NODE_EXECUTABLE node REQUIRED)

  function(pmjs_add_cpp_test TARGET TEST_NAME)
    add_executable(${TARGET} ${ARGN})
    target_include_directories(${TARGET} PRIVATE src)
    target_compile_options(${TARGET} PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
    add_test(NAME ${TEST_NAME} COMMAND $<TARGET_FILE:${TARGET}>)
  endfunction()

  pmjs_add_cpp_test(pmjs-vfs-test native-vfs test/vfs.cpp src/platform/vfs.cpp src/platform/file_identity.cpp)
  pmjs_add_cpp_test(pmjs-file-identity-test native-file-identity test/file-identity.cpp src/platform/file_identity.cpp)
  target_link_libraries(pmjs-vfs-test PRIVATE PkgConfig::AVUTIL)
  target_link_libraries(pmjs-file-identity-test PRIVATE PkgConfig::AVUTIL)
  pmjs_add_cpp_test(pmjs-asset-processor-test native-asset-processor test/asset-processor.cpp src/assets/asset_processor.cpp)
  pmjs_add_cpp_test(pmjs-prepared-page-test native-prepared-page test/prepared-page.cpp src/assets/prepared_page.cpp)
  target_link_libraries(pmjs-prepared-page-test PRIVATE pmjs_lz4 PkgConfig::ZLIB)
  target_sources(pmjs-asset-processor-test PRIVATE src/assets/prepared_page.cpp)
  target_link_libraries(pmjs-asset-processor-test PRIVATE PkgConfig::PNG PkgConfig::ZLIB pmjs_lz4 pthread)
  pmjs_add_cpp_test(pmjs-tile-assets-test native-tile-assets test/tile-assets.cpp)
  target_link_libraries(pmjs-tile-assets-test PRIVATE pmjs_runtime)
  add_test(NAME node-prepared-tiles COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-tiles.cjs" $<TARGET_FILE:pmjs_native>)
  add_test(NAME node-prepared-tiles-diagnostics-off COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-tiles.cjs" $<TARGET_FILE:pmjs_native> --diagnostics-off)
  set_tests_properties(node-prepared-tiles node-prepared-tiles-diagnostics-off PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-derived-images-test test/derived-images.cpp)
  target_link_libraries(pmjs-derived-images-test PRIVATE pmjs_runtime)
  add_test(NAME native-derived-images COMMAND $<TARGET_FILE:pmjs-derived-images-test>)
  set_tests_properties(native-derived-images PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-prepared-page-hash-once-test test/prepared-page-hash-once.cpp)
  target_link_libraries(pmjs-prepared-page-hash-once-test PRIVATE pmjs_runtime)
  target_link_options(pmjs-prepared-page-hash-once-test PRIVATE "-Wl,--wrap=av_sha_alloc")
  add_test(NAME native-prepared-page-hash-once COMMAND $<TARGET_FILE:pmjs-prepared-page-hash-once-test>)
  set_tests_properties(native-prepared-page-hash-once PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-shared-prepared-pages-test test/shared-prepared-pages.cpp)
  target_link_libraries(pmjs-shared-prepared-pages-test PRIVATE pmjs_runtime)
  add_test(NAME native-shared-prepared-pages COMMAND $<TARGET_FILE:pmjs-shared-prepared-pages-test>)
  set_tests_properties(native-shared-prepared-pages PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-shared-prepared-pages COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-shared-prepared-pages.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-shared-prepared-pages PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-grayscale-images-test test/grayscale-images.cpp)
  target_compile_options(pmjs-grayscale-images-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-grayscale-images-test PRIVATE pmjs_runtime)
  add_test(NAME native-grayscale-images COMMAND $<TARGET_FILE:pmjs-grayscale-images-test>)
  set_tests_properties(native-grayscale-images PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-tile-lifetime-test test/tile-lifetime.cpp)
  target_compile_options(pmjs-tile-lifetime-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-tile-lifetime-test PRIVATE pmjs_runtime)
  add_test(NAME native-tile-lifetime COMMAND $<TARGET_FILE:pmjs-tile-lifetime-test>)
  set_tests_properties(native-tile-lifetime PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
    add_executable(pmjs-compact-allocation-failure-test test/compact-allocation-failure.cpp)
    target_link_libraries(pmjs-compact-allocation-failure-test PRIVATE pmjs_runtime)
    target_link_options(pmjs-compact-allocation-failure-test PRIVATE
      "-Wl,--wrap=glTexImage2D" "-Wl,--wrap=glGetError")
    add_test(NAME native-compact-allocation-failure COMMAND $<TARGET_FILE:pmjs-compact-allocation-failure-test>)
    set_tests_properties(native-compact-allocation-failure PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
    add_executable(pmjs-tile-allocation-failure-test test/tile-allocation-failure.cpp)
    target_link_libraries(pmjs-tile-allocation-failure-test PRIVATE pmjs_runtime)
    target_link_options(pmjs-tile-allocation-failure-test PRIVATE
      "-Wl,--wrap=glTexImage2D" "-Wl,--wrap=glBufferData" "-Wl,--wrap=glGetError")
    add_test(NAME native-tile-allocation-failure COMMAND $<TARGET_FILE:pmjs-tile-allocation-failure-test>)
    set_tests_properties(native-tile-allocation-failure PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
    add_executable(pmjs-program-binary-cache-test test/program-binary-cache.cpp)
    target_link_libraries(pmjs-program-binary-cache-test PRIVATE pmjs_runtime)
    target_compile_options(pmjs-program-binary-cache-test PRIVATE -UNDEBUG)
    add_test(NAME native-program-binary-cache COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-program-binary-cache.cjs" $<TARGET_FILE:pmjs-program-binary-cache-test>)
    set_tests_properties(native-program-binary-cache PROPERTIES
      ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
    add_executable(pmjs-renderer-shader-cache-test test/renderer-shader-cache.cpp)
    target_link_libraries(pmjs-renderer-shader-cache-test PRIVATE pmjs_runtime)
    target_compile_options(pmjs-renderer-shader-cache-test PRIVATE -UNDEBUG)
    target_link_options(pmjs-renderer-shader-cache-test PRIVATE
      "-Wl,--wrap=glCreateShader" "-Wl,--wrap=glDeleteShader"
      "-Wl,--wrap=glCompileShader" "-Wl,--wrap=glLinkProgram"
      "-Wl,--wrap=glGetShaderiv" "-Wl,--wrap=glGetProgramiv"
      "-Wl,--wrap=glCreateProgram" "-Wl,--wrap=glDeleteProgram")
    add_test(NAME native-renderer-shader-cache COMMAND $<TARGET_FILE:pmjs-renderer-shader-cache-test>)
    set_tests_properties(native-renderer-shader-cache PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
    add_executable(pmjs-renderer-duplicate-sprites-test test/renderer-duplicate-sprites.cpp)
    target_link_libraries(pmjs-renderer-duplicate-sprites-test PRIVATE pmjs_runtime)
    target_compile_options(pmjs-renderer-duplicate-sprites-test PRIVATE -UNDEBUG)
    target_link_options(pmjs-renderer-duplicate-sprites-test PRIVATE "-Wl,--wrap=glReadPixels")
    add_test(NAME native-renderer-duplicate-sprites COMMAND $<TARGET_FILE:pmjs-renderer-duplicate-sprites-test>)
    set_tests_properties(native-renderer-duplicate-sprites PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_GRAPHICS_DIAGNOSTICS=1")
    add_executable(pmjs-renderer-precision-test test/renderer-precision.cpp)
    target_link_libraries(pmjs-renderer-precision-test PRIVATE pmjs_runtime)
    target_compile_options(pmjs-renderer-precision-test PRIVATE -UNDEBUG)
    target_link_options(pmjs-renderer-precision-test PRIVATE "-Wl,--wrap=glLinkProgram")
    add_test(NAME native-renderer-precision COMMAND $<TARGET_FILE:pmjs-renderer-precision-test>)
    set_tests_properties(native-renderer-precision PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
    add_executable(pmjs-renderer-video-coverage-test test/renderer-video-coverage.cpp)
    target_link_libraries(pmjs-renderer-video-coverage-test PRIVATE pmjs_runtime)
    target_compile_options(pmjs-renderer-video-coverage-test PRIVATE -UNDEBUG)
    add_test(NAME native-renderer-video-coverage COMMAND $<TARGET_FILE:pmjs-renderer-video-coverage-test>)
    set_tests_properties(native-renderer-video-coverage PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_GRAPHICS_DIAGNOSTICS=1")
  endif()
  add_test(NAME node-writable-filesystem COMMAND ${CMAKE_COMMAND} -E env
    SDL_AUDIODRIVER=dummy LIBGL_ALWAYS_SOFTWARE=1
    PMJS_NATIVE_ADDON=$<TARGET_FILE:pmjs_native>
    ${NODE_EXECUTABLE} --test ${CMAKE_CURRENT_SOURCE_DIR}/test/node-writable-filesystem.cjs)
  add_test(NAME node-compositor-exit COMMAND ${CMAKE_COMMAND} -E env
    PMJS_NATIVE_ADDON=$<TARGET_FILE:pmjs_native>
    ${NODE_EXECUTABLE} --test ${CMAKE_CURRENT_SOURCE_DIR}/test/node-compositor-exit.cjs)
  add_test(NAME node-async-loading COMMAND ${CMAKE_COMMAND} -E env
    SDL_AUDIODRIVER=dummy LIBGL_ALWAYS_SOFTWARE=1
    PMJS_NATIVE_ADDON=$<TARGET_FILE:pmjs_native>
    ${NODE_EXECUTABLE} --test ${CMAKE_CURRENT_SOURCE_DIR}/test/node-async-loading.cjs)
  pmjs_add_cpp_test(pmjs-checked-bounds-test native-checked-bounds test/checked-bounds.cpp)
  # Tile layers and meshes leave no references or GL objects behind when building them fails.
  add_executable(pmjs-renderer-construction-test test/renderer-construction.cpp)
  target_link_libraries(pmjs-renderer-construction-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-renderer-construction-test PRIVATE -UNDEBUG)
  add_test(NAME native-renderer-construction COMMAND $<TARGET_FILE:pmjs-renderer-construction-test>)
  set_tests_properties(native-renderer-construction PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-page-encoding COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-page-encoding.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-page-encoding PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-wide-image COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-wide-image.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-wide-image PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-invalid-entry COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-invalid-entry.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-invalid-entry PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-image-recovery COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-image-recovery.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-image-recovery PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-encrypted-images COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-encrypted-images.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-encrypted-images PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  pmjs_add_cpp_test(pmjs-filter-precision-test native-filter-precision test/filter-precision.cpp)
  add_executable(pmjs-renderer-clear-test test/renderer-clear.cpp)
  target_link_libraries(pmjs-renderer-clear-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-renderer-clear-test PRIVATE -UNDEBUG)
  add_test(NAME native-renderer-clear COMMAND $<TARGET_FILE:pmjs-renderer-clear-test>)
  set_tests_properties(native-renderer-clear PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1")
  pmjs_add_cpp_test(pmjs-media-mix-test native-audio-mix-unit test/media-mix.cpp)
  pmjs_add_cpp_test(pmjs-stream-pcm-buffer-test native-stream-pcm-buffer test/stream-pcm-buffer.cpp)
  target_link_options(pmjs-stream-pcm-buffer-test PRIVATE "-Wl,--wrap=_Znwm")
  add_executable(pmjs-audio-streaming-test test/audio-streaming.cpp)
  target_include_directories(pmjs-audio-streaming-test PRIVATE src)
  target_link_libraries(pmjs-audio-streaming-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-audio-streaming-test PRIVATE -Wall -Wextra -Wpedantic)
  target_link_options(pmjs-audio-streaming-test PRIVATE
    "-Wl,--wrap=SDL_OpenAudioDevice" "-Wl,--wrap=SDL_PauseAudioDevice" "-Wl,--wrap=SDL_CloseAudioDevice"
    "-Wl,--wrap=av_read_frame" "-Wl,--wrap=_Znwm" "-Wl,--wrap=_ZdlPv" "-Wl,--wrap=_ZdlPvm")
  add_test(NAME native-audio-streaming COMMAND pmjs-audio-streaming-test)
  set_tests_properties(native-audio-streaming PROPERTIES TIMEOUT 30)
  target_compile_definitions(pmjs-media-mix-test PRIVATE
    PMJS_EFFECT_AUDIO_REFERENCE="${CMAKE_CURRENT_SOURCE_DIR}/test/assets/reference/mz-effects/audio.tsv"
    PMJS_MZ_AUDIO_REFERENCE="${CMAKE_CURRENT_SOURCE_DIR}/test/assets/reference/mz-pan.tsv"
    PMJS_GAIN_AUDIO_REFERENCE="${CMAKE_CURRENT_SOURCE_DIR}/test/assets/reference/gain-automation.tsv")
  add_executable(pmjs-image-capabilities-test test/image-capabilities.cpp)
  target_include_directories(pmjs-image-capabilities-test PRIVATE src)
  target_compile_options(pmjs-image-capabilities-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-image-capabilities-test PRIVATE pmjs_runtime)
  add_test(NAME native-image-capabilities COMMAND $<TARGET_FILE:pmjs-image-capabilities-test>)
  add_executable(pmjs-audio-assets-test test/audio-assets.cpp)
  target_include_directories(pmjs-audio-assets-test PRIVATE src)
  target_link_libraries(pmjs-audio-assets-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-audio-assets-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  add_test(NAME native-audio-assets COMMAND pmjs-audio-assets-test)
  pmjs_add_cpp_test(pmjs-audio-worker-idle-test native-audio-worker-idle test/audio-worker-idle.cpp)
  target_link_libraries(pmjs-audio-worker-idle-test PRIVATE pmjs_runtime)
  add_executable(pmjs-effects-gl-state-test test/effects-gl-state.cpp)
  target_include_directories(pmjs-effects-gl-state-test PRIVATE src)
  target_compile_options(pmjs-effects-gl-state-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-effects-gl-state-test PRIVATE pmjs_runtime Effekseer)
  add_test(NAME native-effects-gl-state COMMAND $<TARGET_FILE:pmjs-effects-gl-state-test>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets" 3)
  set_tests_properties(native-effects-gl-state PROPERTIES
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1" RESOURCE_LOCK pmjs_effect_fixtures)
  add_test(NAME native-effects-gl-state-es2 COMMAND $<TARGET_FILE:pmjs-effects-gl-state-test>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets" 2)
  set_tests_properties(native-effects-gl-state-es2 PROPERTIES
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;MESA_GLES_VERSION_OVERRIDE=2.0" RESOURCE_LOCK pmjs_effect_fixtures)
  add_executable(pmjs-video-color-test test/video-color.cpp)
  target_include_directories(pmjs-video-color-test PRIVATE src)
  add_test(NAME native-video-color COMMAND pmjs-video-color-test)
  add_executable(pmjs-media-decoder-test test/media-decoder.cpp)
  add_executable(pmjs-encrypted-audio-test test/encrypted-audio.cpp)
  target_include_directories(pmjs-encrypted-audio-test PRIVATE src)
  target_link_libraries(pmjs-encrypted-audio-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-encrypted-audio-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  add_test(NAME native-encrypted-audio COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/encrypted-audio.cjs" $<TARGET_FILE:pmjs-encrypted-audio-test>)
  target_include_directories(pmjs-media-decoder-test PRIVATE src)
  target_compile_options(pmjs-media-decoder-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-media-decoder-test PRIVATE pmjs_runtime)
  add_executable(pmjs-video-failure-test test/video-failure.cpp src/node/node_addon_video.cpp)
  target_include_directories(pmjs-video-failure-test PRIVATE src)
  target_compile_options(pmjs-video-failure-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_options(pmjs-video-failure-test PRIVATE "-Wl,--wrap=sws_scale" "-Wl,--wrap=av_read_frame")
  target_link_libraries(pmjs-video-failure-test PRIVATE pmjs_runtime)
  add_library(pmjs-video-load-fault SHARED test/video-load-fault.cpp)
  target_link_libraries(pmjs-video-load-fault PRIVATE ${CMAKE_DL_LIBS})
  target_compile_options(pmjs-video-load-fault PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  add_library(pmjs-image-load-fault SHARED test/image-load-fault.cpp)
  target_link_libraries(pmjs-image-load-fault PRIVATE ${CMAKE_DL_LIBS})
  target_compile_options(pmjs-image-load-fault PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  add_executable(pmjs-image-install-failure-test test/image-install-failure.cpp)
  target_include_directories(pmjs-image-install-failure-test PRIVATE src)
  target_link_libraries(pmjs-image-install-failure-test PRIVATE pmjs_runtime)
  target_link_options(pmjs-image-install-failure-test PRIVATE "-Wl,--wrap=_Znwm")
  add_test(NAME native-image-install-failure COMMAND
    $<TARGET_FILE:pmjs-image-install-failure-test> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(native-image-install-failure PROPERTIES
    FIXTURES_REQUIRED pmjs_assets ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-image-load-failure COMMAND "${CMAKE_COMMAND}" -E env
    "LD_PRELOAD=$<TARGET_FILE:pmjs-image-load-fault>" "LIBGL_ALWAYS_SOFTWARE=1" "SDL_AUDIODRIVER=dummy"
    ${NODE_EXECUTABLE} "${CMAKE_CURRENT_SOURCE_DIR}/test/node-image-load-failure.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-image-load-failure PROPERTIES TIMEOUT 20)
  add_executable(pmjs-audio-failure-test test/audio-failure.cpp)
  target_include_directories(pmjs-audio-failure-test PRIVATE src)
  target_link_libraries(pmjs-audio-failure-test PRIVATE pmjs_runtime)
  target_link_options(pmjs-audio-failure-test PRIVATE "-Wl,--wrap=av_read_frame" "-Wl,--wrap=_Znwm")
  target_compile_options(pmjs-audio-failure-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  add_executable(pmjs-audio-seek-test test/audio-seek.cpp)
  target_include_directories(pmjs-audio-seek-test PRIVATE src)
  target_compile_options(pmjs-audio-seek-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-audio-seek-test PRIVATE pmjs_runtime)
  add_executable(pmjs-platform-input-test test/platform-input.cpp src/platform/platform.cpp)
  add_executable(pmjs-dialog-modal-test test/dialog-modal.cpp)
  target_include_directories(pmjs-dialog-modal-test PRIVATE src)
  target_compile_options(pmjs-dialog-modal-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-dialog-modal-test PRIVATE pmjs_runtime)
  add_test(NAME native-dialog-modal COMMAND
    $<TARGET_FILE:pmjs-dialog-modal-test>)
  set_tests_properties(native-dialog-modal PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;PMJS_WINDOW_SIZE=816x624" TIMEOUT 120)
  target_include_directories(pmjs-platform-input-test PRIVATE src)
  target_compile_options(pmjs-platform-input-test PRIVATE ${PMJS_BASE_COMPILE_OPTIONS})
  target_link_libraries(pmjs-platform-input-test PRIVATE ${PMJS_PLATFORM_LIBS})
  add_test(NAME native-input COMMAND
    $<TARGET_FILE:pmjs-platform-input-test>)
  add_test(NAME native-input-no-exit-hotkey COMMAND
    $<TARGET_FILE:pmjs-platform-input-test> --no-exit-hotkey)
  set_tests_properties(native-input-no-exit-hotkey PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1")
  add_test(NAME native-input-exit-back COMMAND
    $<TARGET_FILE:pmjs-platform-input-test> --exit-back)
  set_tests_properties(native-input-exit-back PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1")
  set_tests_properties(native-input PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1")
  file(GLOB PMJS_JS_TESTS CONFIGURE_DEPENDS RELATIVE "${CMAKE_CURRENT_SOURCE_DIR}"
    "${CMAKE_CURRENT_SOURCE_DIR}/test/*.test.cjs")
  list(SORT PMJS_JS_TESTS)
  foreach(PMJS_JS_TEST IN LISTS PMJS_JS_TESTS)
    get_filename_component(PMJS_TEST_NAME "${PMJS_JS_TEST}" NAME_WE)
    add_test(NAME "js-${PMJS_TEST_NAME}" COMMAND ${NODE_EXECUTABLE} --test
      "${CMAKE_CURRENT_SOURCE_DIR}/${PMJS_JS_TEST}")
  endforeach()
  set_tests_properties(js-text-layout-reference js-pixi-filter-boundary-reference
    PROPERTIES ENVIRONMENT "PMJS_NATIVE_ADDON=$<TARGET_FILE:pmjs_native>;PMJS_TEST_ASSET_ROOT=${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  add_custom_target(pmjs-test-fixtures
    COMMAND "${NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/test/prepare-fixtures.cjs"
      "${CMAKE_CURRENT_BINARY_DIR}/test-assets"
    VERBATIM)
  add_test(NAME test-fixtures COMMAND "${NODE_EXECUTABLE}"
    "${CMAKE_CURRENT_SOURCE_DIR}/test/prepare-fixtures.cjs" "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(test-fixtures PROPERTIES FIXTURES_SETUP pmjs_assets LABELS setup)
  add_test(NAME native-media-decoder COMMAND pmjs-media-decoder-test
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets/fixture-video.mp4"
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets/empty-packet.ogg")
  add_test(NAME native-video-failure COMMAND pmjs-video-failure-test
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets/fixture-video.mp4")
  set_tests_properties(native-video-failure PROPERTIES FIXTURES_REQUIRED pmjs_assets)
  add_test(NAME node-video-load-failure COMMAND "${CMAKE_COMMAND}" -E env
    "LD_PRELOAD=$<TARGET_FILE:pmjs-video-load-fault>" "LIBGL_ALWAYS_SOFTWARE=1" "SDL_AUDIODRIVER=dummy"
    ${NODE_EXECUTABLE} "${CMAKE_CURRENT_SOURCE_DIR}/test/node-video-load-failure.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  add_test(NAME native-audio-seek COMMAND pmjs-audio-seek-test
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets/short-audio.flac")
  add_test(NAME native-audio-failure COMMAND pmjs-audio-failure-test
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets/short-audio.flac")
  set_tests_properties(native-audio-failure PROPERTIES FIXTURES_REQUIRED pmjs_assets TIMEOUT 15)
  add_test(NAME node-video-eof COMMAND "${CMAKE_COMMAND}" -E env
    "LIBGL_ALWAYS_SOFTWARE=1" "SDL_AUDIODRIVER=dummy"
    ${NODE_EXECUTABLE} "${CMAKE_CURRENT_SOURCE_DIR}/test/node-video-eof.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-video-eof PROPERTIES TIMEOUT 10)
  add_test(NAME node-video-clock COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-video-clock.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-video-clock PROPERTIES TIMEOUT 10
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-video-bytes COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-video-bytes.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-video-bytes PROPERTIES TIMEOUT 10 FIXTURES_REQUIRED pmjs_assets
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-cursor COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-cursor.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-cursor PROPERTIES TIMEOUT 10 FIXTURES_REQUIRED pmjs_assets
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-compression COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-compression.cjs" $<TARGET_FILE:pmjs_native>)
  add_executable(pmjs-canvas-pixels-test test/canvas-pixels.cpp)
  target_include_directories(pmjs-canvas-pixels-test PRIVATE src)
  target_compile_options(pmjs-canvas-pixels-test PRIVATE -UNDEBUG)
  add_test(NAME native-canvas-pixels COMMAND pmjs-canvas-pixels-test)
  add_executable(pmjs-canvas-upload-test test/canvas-upload.cpp)
  target_link_libraries(pmjs-canvas-upload-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-canvas-upload-test PRIVATE -UNDEBUG)
  add_test(NAME native-canvas-upload COMMAND pmjs-canvas-upload-test)
  foreach(PMJS_NODE_TEST IN ITEMS node-desktop node-filter-intermediate-cache node-identity-filter-shader node-nearest-tile-shader node-tile-texture-pairs node-scene node-resident-scenery-tiles node-sprite-byte-precision node-pixi4-clear node-window-layer-clears node-mask-pixels node-renderer-stats node-renderer-fast-paths node-empty-sprite node-released-sprite-image node-sharp-presentation node-preparation-progress node-derived-sprite node-uniform-inline-matrix node-filter-coordinates node-filter-input node-filter-target-pool node-filter-region-cap node-bitmap-region-batching node-bitmap-region-flash node-mv-bitmap-filtering node-tile-edge-filtering node-linear-tiling-palette node-linear-sprite-palette node-prepared-linear-palette node-yed-retained-tiles node-presentation-byte-precision node-render-to-image node-render-to-canvas node-render-target-filters node-image-coalesce node-image-retention node-image-cpu-cache node-canvas-raster-cache node-tile-layer-arguments node-image-warm-cache node-image-no-warm-cache node-deferred-images node-deferred-bursts node-image-fallback node-image-bytes node-premultiplied-readback node-audio-bytes node-video-texture node-video-color node-canvas-deferred node-canvas-image-batch node-allocator-reclamation node-canvas-pixels node-canvas-scaled-draw node-canvas-lighting node-canvas-webp node-canvas-radial-gradient node-primitive-surface node-filter-bounds node-tone-boundary-pixels node-mz-color-pixels node-pixi5-zoom-pixels node-pixi5-tiling-pixels node-pixi5-sprite-rounding-pixels node-mz-host-contracts node-mz-sampling-pixels node-mesh-post-tint-overlay node-glyph-cache node-text-layout node-text-layout-cache node-text-upload node-text-stroke node-text-advances node-text-fallback node-compact-sprite node-refresh-rate node-freetype-facade node-primitive-canvas node-workers node-filter-tile-precision)
    add_test(NAME ${PMJS_NODE_TEST} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/${PMJS_NODE_TEST}.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
    set_tests_properties(${PMJS_NODE_TEST} PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1")
  endforeach()
  # Its speed limits are for optimised code; Debug builds run about 4x slower.
  set_tests_properties(node-canvas-lighting PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;PMJS_TEST_DEBUG_BUILD=$<CONFIG:Debug>")
  foreach(PMJS_FRAME_BUDGET 0 64 8000 32000 262144)
    add_test(NAME node-prepared-animation-pressure-${PMJS_FRAME_BUDGET} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-animation-pressure.cjs" $<TARGET_FILE:pmjs_native> ${PMJS_FRAME_BUDGET})
    set_tests_properties(node-prepared-animation-pressure-${PMJS_FRAME_BUDGET} PROPERTIES
      ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  endforeach()
  add_test(NAME node-prepared-frame-cache COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-frame-cache.cjs" $<TARGET_FILE:pmjs_native>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  add_test(NAME node-prepared-cpu-cache COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-cpu-cache.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-cpu-cache PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-preparation-fallback COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-preparation-fallback.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-preparation-fallback PROPERTIES
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-palette-frame-cache COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-palette-frame-cache.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-palette-frame-cache PROPERTIES
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-frame-cache-disabled COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-frame-cache.cjs" $<TARGET_FILE:pmjs_native>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets" --disabled)
  add_test(NAME node-prepared-frame-cache-default COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-frame-cache.cjs" $<TARGET_FILE:pmjs_native>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets" --default)
  set_tests_properties(node-prepared-frame-cache node-prepared-frame-cache-disabled
    node-prepared-frame-cache-default
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-sparse-palette COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-sparse-palette.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-sparse-palette PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  set_tests_properties(node-linear-tiling-palette PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-linear-tiling-palette-off COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-linear-tiling-palette.cjs" $<TARGET_FILE:pmjs_native> --palettes-off)
  set_tests_properties(node-linear-tiling-palette-off PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_PALETTE_IMAGES=0")
  # Unset, palette images are off on software GL.
  add_test(NAME node-linear-tiling-palette-software COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-linear-tiling-palette.cjs" $<TARGET_FILE:pmjs_native> --palettes-off)
  set_tests_properties(node-linear-tiling-palette-software PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_PALETTE_IMAGES=")
  add_test(NAME node-prepared-frame-effects COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-frame-effects.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-frame-effects
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-large-prepared-frame COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-large-prepared-frame.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-large-prepared-frame
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-block-sprite COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-block-sprite.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-block-sprite
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-block-sprite-legacy-index COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-block-sprite.cjs" $<TARGET_FILE:pmjs_native> --legacy-index)
  add_test(NAME node-compact-sprite-legacy-index COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-compact-sprite.cjs" $<TARGET_FILE:pmjs_native> --legacy-index)
  add_test(NAME node-compact-sprite-multi-row COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-compact-sprite.cjs" $<TARGET_FILE:pmjs_native> --multi-row)
  foreach(mode disabled small-budget)
    add_test(NAME node-prepared-linear-palette-${mode} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-linear-palette.cjs" $<TARGET_FILE:pmjs_native> --${mode})
    set_tests_properties(node-prepared-linear-palette-${mode} PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  endforeach()
  set(PMJS_TEST_PIXI4_SOURCE "" CACHE FILEPATH "Pixi 4 source for RenderTexture pixel validation")
  if(PMJS_TEST_PIXI4_SOURCE)
    add_test(NAME node-pixi4-render-texture COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-pixi4-render-texture.cjs" $<TARGET_FILE:pmjs_native>
      "${CMAKE_CURRENT_SOURCE_DIR}/test/assets" "${PMJS_TEST_PIXI4_SOURCE}")
    set_tests_properties(node-pixi4-render-texture PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=32x24")
    add_test(NAME node-video-coverage COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-video-coverage.cjs" $<TARGET_FILE:pmjs_native>
      "${CMAKE_CURRENT_SOURCE_DIR}/test/assets" "${PMJS_TEST_PIXI4_SOURCE}")
    set_tests_properties(node-video-coverage PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=32x24;PMJS_GRAPHICS_DIAGNOSTICS=1")
    add_test(NAME node-duplicate-sprites COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-duplicate-sprites.cjs" $<TARGET_FILE:pmjs_native>
      "${CMAKE_CURRENT_SOURCE_DIR}/test/assets" "${PMJS_TEST_PIXI4_SOURCE}")
    set_tests_properties(node-duplicate-sprites PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=32x24;PMJS_GRAPHICS_DIAGNOSTICS=1")
  endif()
  add_test(NAME node-block-sprite-disabled COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-block-sprite.cjs" $<TARGET_FILE:pmjs_native> --disabled)
  set_tests_properties(node-block-sprite-disabled
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-identity-filter-shader-full-resolution COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-identity-filter-shader.cjs" $<TARGET_FILE:pmjs_native>
    "${CMAKE_CURRENT_BINARY_DIR}/test-assets" 816x624)
  set_tests_properties(node-identity-filter-shader-full-resolution PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  set_tests_properties(node-presentation-byte-precision PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=256x256")
  set_tests_properties(node-prepared-frame-effects node-large-prepared-frame
    node-block-sprite node-block-sprite-disabled node-block-sprite-legacy-index
    node-compact-sprite-legacy-index node-compact-sprite-multi-row node-identity-filter-shader-full-resolution
    node-derived-sprite node-compact-sprite node-uniform-inline-matrix node-audio-bytes
    PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-pixi4-tiling-pixels COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-pixi4-tiling-pixels.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-pixi4-tiling-pixels PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=32x24")
  add_test(NAME node-bitmap-color COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-bitmap-color.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-bitmap-color PROPERTIES
    ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy"
    FIXTURES_REQUIRED pmjs_assets)
  add_test(NAME node-mv-blur COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-mv-blur.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-mv-blur PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-media COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-media.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-media PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-encrypted-audio COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-encrypted-audio.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-encrypted-audio PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-prepared-media-mv COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-media.cjs" $<TARGET_FILE:pmjs_native> MV)
  set_tests_properties(node-prepared-media-mv PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  foreach(engine IN ITEMS MV MZ)
    add_test(NAME node-prepared-media-lz4-${engine} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-media.cjs" $<TARGET_FILE:pmjs_native> ${engine} lz4)
    set_tests_properties(node-prepared-media-lz4-${engine} PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  endforeach()
  add_test(NAME node-prepared-image-load COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-prepared-image-load.cjs" $<TARGET_FILE:pmjs_native>)
  set_tests_properties(node-prepared-image-load PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;UV_THREADPOOL_SIZE=1")
  add_test(NAME node-failed-tile-ownership COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-failed-tile-ownership.cjs" $<TARGET_FILE:pmjs_native>)
  add_test(NAME node-failed-tile-ownership-quit COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-failed-tile-ownership.cjs" $<TARGET_FILE:pmjs_native> --quit-pending)
  set_tests_properties(node-failed-tile-ownership node-failed-tile-ownership-quit PROPERTIES
    TIMEOUT 90 ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;UV_THREADPOOL_SIZE=1")
  add_test(NAME node-custom-filters COMMAND ${NODE_EXECUTABLE} --expose-gc
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-custom-filters.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-custom-filters PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_test(NAME node-filter-target-cache COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-filter-target-cache.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-filter-target-cache PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  add_executable(pmjs-filter-target-lifetime-test test/filter-target-lifetime.cpp)
  target_link_libraries(pmjs-filter-target-lifetime-test PRIVATE pmjs_runtime)
  target_compile_options(pmjs-filter-target-lifetime-test PRIVATE -UNDEBUG)
  add_test(NAME native-filter-target-lifetime COMMAND $<TARGET_FILE:pmjs-filter-target-lifetime-test>)
  set_tests_properties(native-filter-target-lifetime PROPERTIES ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy")
  set_tests_properties(node-tone-boundary-pixels PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;PMJS_WINDOW_SIZE=64x64")
  add_test(NAME node-filter-bounds-fullscreen COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-filter-bounds.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-filter-bounds-fullscreen PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;PMJS_FILTER_BOUNDS=0")
  add_test(NAME node-pixi-precision COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-pixi-precision.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-pixi-precision PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1")
  add_test(NAME node-multitexture-sprite-pixels COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-multitexture-sprite-pixels.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-multitexture-sprite-pixels PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1")
  function(pmjs_add_presentation_test name game window scale expect)
    add_test(NAME ${name} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-presentation.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
    set_tests_properties(${name} PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;PMJS_TEST_GAME=${game};PMJS_WINDOW_SIZE=${window};PMJS_PRESENT_SCALE=${scale};PMJS_TEST_EXPECT=${expect}")
  endfunction()
  pmjs_add_presentation_test(node-presentation-identity 640x480 640x480 "" "640,480,0,0,nearest,0")
  pmjs_add_presentation_test(node-presentation-fit 816x624 640x480 "" "628,480,6,0,linear,1")
  pmjs_add_presentation_test(node-presentation-integer-fallback 816x624 640x480 "integer" "628,480,6,0,linear,1")
  pmjs_add_presentation_test(node-presentation-integer-upscale 320x240 640x480 "integer" "640,480,0,0,nearest,0")
  pmjs_add_presentation_test(node-presentation-display 64x64 "" "" "auto")
  pmjs_add_presentation_test(node-presentation-awkward 500x333 640x480 "" "640,426,0,27,linear,1")

  foreach(PMJS_OVERLAY_WINDOW IN ITEMS 192x96 384x240 96x48)
    add_test(NAME node-presentation-overlay-${PMJS_OVERLAY_WINDOW}
      COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-presentation-overlay.cjs"
      $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
    set_tests_properties(node-presentation-overlay-${PMJS_OVERLAY_WINDOW} PROPERTIES
      ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=${PMJS_OVERLAY_WINDOW}")
  endforeach()

  add_test(NAME node-presentation-pixels COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-presentation-pixels.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-presentation-pixels PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;PMJS_TEST_GAME=816x624;PMJS_WINDOW_SIZE=640x480")
  foreach(PMJS_ORIENTATION_WINDOW IN ITEMS 32x24 53x47)
    add_test(NAME node-presentation-orientation-${PMJS_ORIENTATION_WINDOW}
      COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/node-presentation-orientation.cjs"
      $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
    set_tests_properties(node-presentation-orientation-${PMJS_ORIENTATION_WINDOW}
      PROPERTIES ENVIRONMENT
      "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=${PMJS_ORIENTATION_WINDOW}")
  endforeach()
  add_test(NAME node-presentation-orientation-816x624
    COMMAND ${NODE_EXECUTABLE}
    "${CMAKE_CURRENT_SOURCE_DIR}/test/node-presentation-orientation.cjs"
    $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
  set_tests_properties(node-presentation-orientation-816x624 PROPERTIES ENVIRONMENT
    "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_TEST_GAME=816x624;PMJS_WINDOW_SIZE=816x624")
  foreach(PMJS_EFFECT_TEST node-effects node-mz-effects node-mz-effect-pixels)
    add_test(NAME ${PMJS_EFFECT_TEST} COMMAND ${NODE_EXECUTABLE}
      "${CMAKE_CURRENT_SOURCE_DIR}/test/${PMJS_EFFECT_TEST}.cjs" $<TARGET_FILE:pmjs_native> "${CMAKE_CURRENT_BINARY_DIR}/test-assets")
    set_tests_properties(${PMJS_EFFECT_TEST} PROPERTIES
      RESOURCE_LOCK pmjs_effect_fixtures
      ENVIRONMENT "LIBGL_ALWAYS_SOFTWARE=1;SDL_AUDIODRIVER=dummy;PMJS_WINDOW_SIZE=64x64")
  endforeach()
  get_property(pmjs_tests DIRECTORY PROPERTY TESTS)
  foreach(pmjs_test IN LISTS pmjs_tests)
    if(pmjs_test STREQUAL "test-fixtures")
      continue()
    endif()
    # Tests run on software GL, where palette images are off unless asked for.
    get_test_property(${pmjs_test} ENVIRONMENT pmjs_test_environment)
    if(pmjs_test_environment MATCHES "LIBGL_ALWAYS_SOFTWARE=1" AND NOT pmjs_test_environment MATCHES "PMJS_PALETTE_IMAGES")
      set_property(TEST ${pmjs_test} APPEND PROPERTY ENVIRONMENT "PMJS_PALETTE_IMAGES=1")
    endif()
    if(pmjs_test MATCHES "^build-")
      set_tests_properties(${pmjs_test} PROPERTIES LABELS build)
    elseif(pmjs_test MATCHES "^js-" AND NOT pmjs_test MATCHES "^js-(text-layout-reference|pixi-filter-boundary-reference)$")
      set_tests_properties(${pmjs_test} PROPERTIES LABELS js)
    else()
      set_tests_properties(${pmjs_test} PROPERTIES LABELS native)
      if(pmjs_test MATCHES "^node-" OR pmjs_test MATCHES "^native-(media-decoder|audio-seek|effects-gl-state(-es2)?)$"
          OR pmjs_test MATCHES "^js-(text-layout-reference|pixi-filter-boundary-reference)$")
        set_tests_properties(${pmjs_test} PROPERTIES FIXTURES_REQUIRED pmjs_assets)
      endif()
    endif()
  endforeach()
  if(PMJS_ENABLE_SANITIZERS)
    get_property(pmjs_test_targets DIRECTORY PROPERTY BUILDSYSTEM_TARGETS)
    foreach(pmjs_test_target IN LISTS pmjs_test_targets)
      get_target_property(pmjs_test_target_type ${pmjs_test_target} TYPE)
      if(pmjs_test_target_type STREQUAL "EXECUTABLE")
        target_compile_options(${pmjs_test_target} PRIVATE ${PMJS_SANITIZER_FLAGS})
        target_link_options(${pmjs_test_target} PRIVATE ${PMJS_SANITIZER_FLAGS})
      endif()
    endforeach()
  endif()
  # Graphics tests draw with SDL's offscreen driver on EGL: no display server, and no X11 (TuxTavern).
  # With software rendering forced, Mesa lists only its software device, so device 0 is llvmpipe,
  # as under Xvfb, on any machine.
  get_property(pmjs_tests DIRECTORY PROPERTY TESTS)
  set_property(TEST ${pmjs_tests} APPEND PROPERTY ENVIRONMENT
    "SDL_VIDEODRIVER=offscreen;SDL_HINT_EGL_DEVICE=0;LIBGL_ALWAYS_SOFTWARE=1")
  # Its game is 4:3 and must be letterboxed: the window Xvfb's screen gave it.
  set_property(TEST node-video-texture APPEND PROPERTY ENVIRONMENT "PMJS_WINDOW_SIZE=1280x1024")
endif()
include(cmake/Install.cmake)
