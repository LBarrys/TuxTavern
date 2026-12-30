# Installing

TuxTavern is built from source with the compilers and libraries your distribution ships. Nothing is
downloaded at build time except the sources CMake, Meson and Cargo fetch. A `Makefile` drives each engine's
own build system: CMake for PMJS (`pmjs/`), Meson for mkxp-z (`mkxp-z/`),
Cargo for EasyWolf (`easywolf/`).

## Any distribution

1. Install the [build packages](#build-packages).
2. Build and install:

```sh
git clone https://github.com/LBarrys/TuxTavern && cd TuxTavern
make MKXPZ=system
doas make install          # or: sudo make install
```

This installs into `/usr/local`: `lib/tuxtavern/` and the `bin/tt` command. `make install` installs
what `make` built, so give `MKXPZ` and `EASYWOLF` to `make` only.

| Variable | Effect |
|---|---|
| (none) | MV and MZ only (PMJS) |
| `MKXPZ=system` | Also XP, VX and VX Ace (mkxp-z), with the system's libraries and mkxp-z's own Ruby 3.1 |
| `MKXPZ=ruby` | The same with the system's Ruby (`ruby-dev`). Quicker to build; less tried with games |
| `MKXPZ=bundled` | mkxp-z with its own copies of every library. Slow; use it when the system's are too old |
| `EASYWOLF=1` | Also WOLF RPG Editor games (EasyWolf), with or without `MKXPZ`. Takes a few minutes |
| `PREFIX=DIR` | Install into `DIR` instead of `/usr/local`. `PREFIX=~/.local` needs no root: `make install PREFIX=~/.local` |
| `DESTDIR=DIR` | Stage the install under `DIR`, for packaging |
| `BUILD=DIR` | Where to build (default `build/` in the checkout) |
| `CMAKE_FLAGS=...` | Passed to CMake |

| Command | Effect |
|---|---|
| `make` | Build |
| `make install` | Install what was built |
| `make uninstall` | Remove the install (give the same `PREFIX`) |
| `make clean` | Delete the builds |
| `make test` | Run every test suite (for developers) |

### Requirements

- Node.js 18 or newer: `tt` itself, and MV and MZ games, run on it.
- SDL2, EGL and OpenGL ES 3.0 or newer: any current Mesa or proprietary driver.
- A Wayland compositor. There is no X11 support.
- For mkxp-z: Meson 1.4 or newer. Where the distribution's is older, `pipx install meson`.
- For EasyWolf: Rust and Cargo 1.101 or newer (Alpine edge has it). Where the distribution's is older,
  use [rustup](https://rustup.rs).

## Build packages

Install these first, as root. Add the mkxp-z line only for `MKXPZ`,
and the EasyWolf line only for `EASYWOLF`.

### Alpine

```sh
apk add build-base cmake samurai pkgconf git nodejs-dev linux-headers mesa-dev pc:sdl2 pc:egl \
  pc:glesv2 pc:libpng pc:libwebp pc:zlib pc:libjpeg pc:freetype2 pc:harfbuzz pc:liblz4 \
  pc:libavformat pc:libavcodec pc:libavutil pc:libswresample pc:libswscale
# mkxp-z (system or ruby):
apk add meson python3 bison ruby perl bash pc:SDL2_image pc:SDL2_ttf pc:openal pc:physfs pc:ogg \
  pc:vorbis pc:theora pc:fluidsynth pc:pixman-1 pc:openssl pc:yaml-0.1 pc:libffi pc:uchardet
# MKXPZ=ruby also: ruby-dev
# EasyWolf:
apk add rust cargo pc:alsa pc:libudev pc:fontconfig
```

### Debian, Ubuntu

```sh
apt-get install build-essential cmake ninja-build pkg-config git nodejs libnode-dev libsdl2-dev \
  libegl-dev libgles-dev libpng-dev libwebp-dev zlib1g-dev libjpeg-dev libfreetype-dev \
  libharfbuzz-dev liblz4-dev libavformat-dev libavcodec-dev libavutil-dev libswresample-dev \
  libswscale-dev
# mkxp-z (system or ruby):
apt-get install meson python3 bison ruby perl libsdl2-image-dev libsdl2-ttf-dev libopenal-dev \
  libphysfs-dev libogg-dev libvorbis-dev libtheora-dev libfluidsynth-dev libpixman-1-dev libssl-dev \
  libyaml-dev libffi-dev libuchardet-dev
# MKXPZ=ruby also: ruby-dev. MKXPZ=bundled instead: meson python3 bison ruby perl libwayland-dev wayland-protocols libxkbcommon-dev
# EasyWolf:
apt-get install cargo libasound2-dev libudev-dev libfontconfig-dev
```

### Fedora (dnf) and openSUSE (zypper)

```sh
dnf install gcc-c++ make cmake ninja-build pkgconf git nodejs nodejs-devel 'pkgconfig(sdl2)' \
  'pkgconfig(egl)' 'pkgconfig(glesv2)' 'pkgconfig(libpng)' 'pkgconfig(libwebp)' 'pkgconfig(zlib)' \
  'pkgconfig(libjpeg)' 'pkgconfig(freetype2)' 'pkgconfig(harfbuzz)' 'pkgconfig(liblz4)' \
  'pkgconfig(libavformat)' 'pkgconfig(libavcodec)' 'pkgconfig(libavutil)' 'pkgconfig(libswresample)' \
  'pkgconfig(libswscale)'
# mkxp-z (system or ruby):
dnf install meson python3 bison ruby perl 'pkgconfig(SDL2_image)' 'pkgconfig(SDL2_ttf)' \
  'pkgconfig(openal)' 'pkgconfig(physfs)' 'pkgconfig(ogg)' 'pkgconfig(vorbis)' 'pkgconfig(theora)' \
  'pkgconfig(fluidsynth)' 'pkgconfig(pixman-1)' 'pkgconfig(openssl)' 'pkgconfig(yaml-0.1)' \
  'pkgconfig(libffi)' 'pkgconfig(uchardet)'
# MKXPZ=ruby also: ruby-devel
# EasyWolf:
dnf install cargo 'pkgconfig(alsa)' 'pkgconfig(libudev)' 'pkgconfig(fontconfig)'
```

openSUSE: the same with `zypper install`, `ninja` for `ninja-build`, and `nodejs-default
nodejs-devel-default` for `nodejs nodejs-devel`.

### Arch

```sh
pacman -S --needed base-devel cmake ninja pkgconf git nodejs sdl2 mesa libpng libwebp zlib \
  libjpeg-turbo freetype2 harfbuzz lz4 ffmpeg
# mkxp-z (system or ruby):
pacman -S --needed meson python bison ruby perl sdl2_image sdl2_ttf openal physfs libogg libvorbis \
  libtheora fluidsynth pixman openssl libyaml libffi uchardet
# MKXPZ=bundled instead: meson python bison ruby perl wayland wayland-protocols libxkbcommon
# EasyWolf:
pacman -S --needed rust alsa-lib systemd-libs fontconfig
```

## Alpine (and BusyLinux)

```sh
doas sh tools/apk.sh -m -w
```

This builds the same thing as an apk package (`tuxtavern`), signs it with `/root/keys/local.rsa` and
installs it, so `apk` knows every file. Build packages are installed only for the build and removed
afterwards; you don't install them yourself. `-m` is `MKXPZ=system`, `-r` is `MKXPZ=ruby`, `-M` is
`MKXPZ=bundled` and `-w` is `EASYWOLF=1`. Leave out what you don't need.

## Updating

```sh
git pull
make MKXPZ=system && doas make install        # or: doas sh tools/apk.sh -m
```

Use the same options as the first time. `make` only rebuilds what changed. Caches made by the old
version are migrated or rebuilt on the next run of each game; saves are never touched.

## Removing

- apk: `doas apk del tuxtavern`.
- `make`: `doas make uninstall` (`make uninstall PREFIX=~/.local` for a user install).
- EasyWolf's settings: `~/.config/easywolf/`.
- Your data: `~/.local/share/tuxtavern/` (RTPs, unpacked games) and `~/.cache/tuxtavern/` (prepared
  images and scripts; safe to delete at any time). Saves stay in each game's folder.
- App launcher entries made with `tt --desktop`: `~/.local/share/applications/tuxtavern-*.desktop`.
