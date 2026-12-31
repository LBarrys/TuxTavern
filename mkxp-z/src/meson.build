cmake_base_options = {
    'CMAKE_POLICY_VERSION_MINIMUM': '3.10',
    # TuxTavern: SDL_sound leaves CMP0156 and CMP0179 (link de-duplication) unset; NEW, as CMake 4.5
    # deprecates OLD.
    'CMAKE_POLICY_DEFAULT_CMP0156': 'NEW',
    'CMAKE_POLICY_DEFAULT_CMP0179': 'NEW',
    'CMAKE_OSX_SYSROOT': '/nonexistent',
    'CMAKE_C_STANDARD': common.get_variable('c_std').replace('-std=c', '').replace('-std=gnu', ''),
    'CMAKE_CXX_STANDARD': common.get_variable('cpp_std').replace('-std=c++', '').replace('-std=gnu++', ''),
    'CMAKE_C_BYTE_ORDER': host_endian == 'big' ? 'BIG_ENDIAN' : 'LITTLE_ENDIAN',
    'CMAKE_CXX_BYTE_ORDER': host_endian == 'big' ? 'BIG_ENDIAN' : 'LITTLE_ENDIAN',
    'CMAKE_OBJC_BYTE_ORDER': host_endian == 'big' ? 'BIG_ENDIAN' : 'LITTLE_ENDIAN',
    'CMAKE_OBJCXX_BYTE_ORDER': host_endian == 'big' ? 'BIG_ENDIAN' : 'LITTLE_ENDIAN',
    'CMAKE_BUILD_TYPE': 'Custom',
    'CMAKE_EXE_LINKER_FLAGS': run_command(quotetool, common.get_variable('c_linker_flags'), check: true).stdout().strip(),
}

cmake_override_options = {
    'b_coverage': 'false',
}

meson_base_options = cmake_override_options + {
    'default_library': 'static',
    'c_std': c_std,
    'cpp_std': cpp_std,
}

git_hash_fallback = ''
foreach line : import('fs').read('../git-hash').splitlines()
    line = line.strip()
    if line != '' and not line.startswith('#')
        git_hash_fallback = line.substring(0, 7)
    endif
endforeach
distscript_vcs_command = []
if git_hash_fallback != ''
    git_hash_file = configure_file(
        input: 'git-hash.h.in',
        output: 'git-hash.h',
        configuration: {
            'VCS_TAG': git_hash_fallback,
        },
    )
else
    git = meson.version().version_compare('>=1.10.0') ? find_program('git').cmd_array() : find_program('git')
    git_hash_file = vcs_tag(
        input: 'git-hash.h.in',
        output: 'git-hash.h',
        command: [git, 'rev-parse', '--short=7', 'HEAD'],
        fallback: 'unknown',
    )
    distscript_vcs_command = [git, 'rev-parse', 'HEAD']
endif
meson.add_dist_script(python, files('../distscript.py'), get_option('dist_subprojects'), distscript_vcs_command)
global_dependencies += declare_dependency(sources: git_hash_file)

gl = dependency('gl', allow_fallback: false, required: true)

libiconv = dependency('iconv', allow_fallback: false, required: true)
global_dependencies += libiconv

zlib = dependency('zlib', allow_fallback: false, method: 'pkg-config', required: true)
zlib_includes = ['-I' + zlib.get_variable(pkgconfig: 'includedir')]
zlib_libs = ['-L' + zlib.get_variable(pkgconfig: 'libdir')]
global_dependencies += zlib

physfs = dependency('physfs', allow_fallback: false, required: true)
global_dependencies += physfs

sdl2 = dependency('sdl2', allow_fallback: false, method: 'pkg-config', required: true)

if is_unix
    global_args += [
        '-DMKXPZ_WAYLAND_CLIENT_SONAME="' + run_command(sonametool, 'wayland-client', check: true).stdout().strip() + '"',
        '-DMKXPZ_WAYLAND_CURSOR_SONAME="' + run_command(sonametool, 'wayland-cursor', check: true).stdout().strip() + '"',
        '-DMKXPZ_WAYLAND_EGL_SONAME="' + run_command(sonametool, 'wayland-egl', check: true).stdout().strip() + '"',
        '-DMKXPZ_X11_SONAME="' + run_command(sonametool, 'X11', check: true).stdout().strip() + '"',
        '-DMKXPZ_XCURSOR_SONAME="' + run_command(sonametool, 'Xcursor', check: true).stdout().strip() + '"',
        '-DMKXPZ_XEXT_SONAME="' + run_command(sonametool, 'Xext', check: true).stdout().strip() + '"',
        '-DMKXPZ_XFIXES_SONAME="' + run_command(sonametool, 'Xfixes', check: true).stdout().strip() + '"',
        '-DMKXPZ_XI_SONAME="' + run_command(sonametool, 'Xi', check: true).stdout().strip() + '"',
        '-DMKXPZ_XKBCOMMON_SONAME="' + run_command(sonametool, 'xkbcommon', check: true).stdout().strip() + '"',
        '-DMKXPZ_XRANDR_SONAME="' + run_command(sonametool, 'Xrandr', check: true).stdout().strip() + '"',
    ]
endif

sdl2_includes = ['-I' + sdl2.get_variable(pkgconfig: 'includedir'), '-I' + (sdl2.get_variable(pkgconfig: 'includedir') / 'SDL2')]
global_dependencies += sdl2

openal = dependency('openal', allow_fallback: false, required: true)
global_dependencies += openal

ogg = dependency('ogg', allow_fallback: false, method: 'pkg-config', required: true)
ogg_includes = ['-I' + ogg.get_variable(pkgconfig: 'includedir')]
global_dependencies += ogg

vorbis = dependency('vorbis', allow_fallback: false, required: true)
vorbisfile = dependency('vorbisfile', allow_fallback: false, required: true)
global_dependencies += [vorbis, vorbisfile]

sdl2_sound = dependency('sdl2_sound', allow_fallback: false, required: get_option('sdl_sound_system'))
if not sdl2_sound.found()
    sdl2_sound_options = cmake.subproject_options()
    sdl2_sound_options.add_cmake_defines(cmake_base_options + {
        'CMAKE_C_FLAGS': run_command(quotetool, sdl2_includes, check: true).stdout().strip(),
        'CMAKE_CXX_FLAGS': run_command(quotetool, sdl2_includes, check: true).stdout().strip(),
        'SDLSOUND_BUILD_SHARED': false,
        'SDLSOUND_BUILD_TEST': false,
    })
    foreach opt, val : cmake_override_options
        sdl2_sound_options.set_override_option(opt, val)
    endforeach
    sdl2_sound = declare_dependency(dependencies: [
        sdl2,
        cmake.subproject('sdl2_sound', options: sdl2_sound_options).dependency('SDL2_sound-static'),
    ])
    meson.override_dependency('sdl2_sound', sdl2_sound, static: true)
endif
global_dependencies += sdl2_sound

freetype = dependency('freetype2', allow_fallback: false, method: 'pkg-config', required: true)
freetype_includes = ['-I' + (freetype.get_variable(pkgconfig: 'includedir') / 'freetype2')]
global_dependencies += freetype

# TuxTavern: SDL2_ttf.pc and SDL2_image.pc are the pkg-config names. Alpine ships no CMake files,
# so 'sdl2_ttf' alone missed its sdl2_ttf-dev and the bundled copy was built instead.
sdl2_ttf = dependency('SDL2_ttf', 'sdl2_ttf', allow_fallback: false, required: true)
global_dependencies += sdl2_ttf

# TuxTavern: font.h forward-declares `struct MKXPZ_TTF_FONT`, so this is the struct tag. SDL_ttf 2.x
# has `typedef struct _TTF_Font TTF_Font`; checking `TTF_Font *` first chose the typedef there.
if meson.get_compiler('c').compiles('''
    #include <SDL_ttf.h>
    int main(void) {
        struct _TTF_Font *font = TTF_OpenFont("", 0);
        return font != NULL;
    }
''', name: '_TTF_Font test', dependencies: sdl2_ttf)
    global_args += '-DMKXPZ_TTF_FONT=_TTF_Font'
elif meson.get_compiler('c').compiles('''
    #include <SDL_ttf.h>
    int main(void) {
        struct TTF_Font *font = TTF_OpenFont("", 0);
        return font != NULL;
    }
''', name: 'TTF_Font test', dependencies: sdl2_ttf)
    global_args += '-DMKXPZ_TTF_FONT=TTF_Font'
else
    error('failed to determine the name of the TTF_Font type')
endif

pixman = dependency('pixman-1', allow_fallback: false, required: true)
global_dependencies += pixman

uchardet = dependency('uchardet', allow_fallback: false, required: true)
global_dependencies += uchardet

theora = dependency('theora', allow_fallback: false, required: true)
global_dependencies += theora

theoraplay_options = meson_base_options
theoraplay = subproject('theoraplay', default_options: theoraplay_options).get_variable('theoraplay')
if not subproject('theoraplay', default_options: theoraplay_options).get_variable('have_thread')
    global_args += '-DMKXPZ_THEORAPLAY_NO_THREAD'
endif
global_dependencies += theoraplay

sdl2_image = dependency('SDL2_image', 'sdl2_image', allow_fallback: false, required: true)
global_dependencies += sdl2_image

fluidsynth = dependency('fluidsynth', allow_fallback: false, required: true)
global_dependencies += fluidsynth

global_args += '-DMKXPZ_FLUIDSYNTH_SONAME="' + run_command(sonametool, 'fluidsynth', check: true).stdout().strip() + '"'

ruby = dependency('ruby-' + get_option('mri_version'), allow_fallback: false, required: get_option('ruby_system'))
if not ruby.found()
    libffi = dependency('libffi', allow_fallback: false, method: 'pkg-config', required: true)
    libffi_includes = ['-I' + libffi.get_variable(pkgconfig: 'includedir')]
    libffi_libs = ['-L' + libffi.get_variable(pkgconfig: 'libdir')]

    libyaml = dependency('yaml-0.1', allow_fallback: false, method: 'pkg-config', required: true)
    libyaml_includes = ['-I' + libyaml.get_variable(pkgconfig: 'includedir')]
    libyaml_libs = ['-L' + libyaml.get_variable(pkgconfig: 'libdir')]

    ruby_cflags = zlib_includes + libyaml_includes + libffi_includes
    ruby_options = meson_base_options + {
        'cflags': run_command(quotetool, ruby_cflags, check: true).stdout().strip(),
        'cppflags': run_command(quotetool, ruby_cflags, check: true).stdout().strip(),
        'ldflags': run_command(quotetool, zlib_libs + libyaml_libs + libffi_libs, check: true).stdout().strip()
    }
    ruby = subproject('ruby-' + get_option('mri_version'), default_options: ruby_options).get_variable('ruby')
    ruby_build_dir = subproject('ruby-' + get_option('mri_version'), default_options: ruby_options).get_variable('ruby_build_dir')
endif
global_dependencies += ruby

if host_system in ['windows', 'cygwin']
    global_link_args += ['-static-libgcc', '-static-libstdc++', '-Wl,-Bstatic', '-lpthread', '-Wl,-Bdynamic', '-Wl,--stack=0x200000']
else
    global_link_args += ['-static-libstdc++']
endif

global_args += '-DMKXPZ_ALCDEVICE=ALCdevice'

global_include_dirs += include_directories('.',
    'audio',
    'crypto',
    'display', 'display/gl', 'display/libnsgif', 'display/libnsgif/utils',
    'etc',
    'filesystem', 'filesystem/ghc',
    'input',
    'net',
    'system',
    'util', 'util/sigslot', 'util/sigslot/adapter'
)

global_cpp_args += '-DSHARED_FLUID'

if get_option('cjk_fallback_font') == true
    global_cpp_args += '-DMKXPZ_CJK_FONT'
endif

main_source = files(
    'main.cpp',
    'config.cpp',
    'eventthread.cpp',
    'settingsmenu.cpp',
    'sharedstate.cpp',

    'audio/alstream.cpp',
    'audio/audio.cpp',
    'audio/audiostream.cpp',
    'audio/fluid-fun.cpp',
    'audio/midisource.cpp',
    'audio/sdlsoundsource.cpp',
    'audio/soundemitter.cpp',
    'audio/vorbissource.cpp',

    'crypto/rgssad.cpp',

    'display/autotiles.cpp',
    'display/autotilesvx.cpp',
    'display/bitmap.cpp',
    'display/font.cpp',
    'display/graphics.cpp',
    'display/plane.cpp',
    'display/sprite.cpp',
    'display/tilemap.cpp',
    'display/tilemapvx.cpp',
    'display/viewport.cpp',
    'display/window.cpp',
    'display/windowvx.cpp',

    'display/libnsgif/libnsgif.c',
    'display/libnsgif/lzw.c',

    'display/gl/gl-debug.cpp',
    'display/gl/gl-fun.cpp',
    'display/gl/gl-meta.cpp',
    'display/gl/glstate.cpp',
    'display/gl/scene.cpp',
    'display/gl/shader.cpp',
    'display/gl/texpool.cpp',
    'display/gl/tileatlas.cpp',
    'display/gl/tileatlasvx.cpp',
    'display/gl/tilequad.cpp',
    'display/gl/vertex.cpp',

    'util/iniconfig.cpp',
    'util/win-consoleutils.cpp',

    'etc/etc.cpp',
    'etc/table.cpp',

    'filesystem/filesystem.cpp',
    host_system == 'darwin' ? 'filesystem/filesystemImplApple.mm' : 'filesystem/filesystemImpl.cpp',

    'input/input.cpp',
    'input/keybindings.cpp',

    'net/LUrlParser.cpp',
    'net/net.cpp',

    host_system == 'darwin' ? 'system/systemImplApple.mm' : 'system/systemImpl.cpp',
)

global_sources += main_source
