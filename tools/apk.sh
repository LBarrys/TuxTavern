#!/bin/sh
# Builds this checkout into a signed .apk and installs it as tuxtavern@busylinux, from the
# local repository BusyLinux's update.sh uses (set up here on plain Alpine). As root:
#   git pull && doas sh tools/apk.sh       # -m: with mkxp-z, for XP/VX/VX Ace (-M: its own libraries)
#                                          # -r: -m, with Alpine's Ruby instead of mkxp-z's own 3.1
#                                          # -w: with EasyWolf, for WOLF RPG Editor games
set -eu

die() { printf 'apk.sh: %s\n' "$*" >&2; exit 1; }
mkxpz='' ruby='' easywolf=''
for arg; do
	case $arg in
	-m | --mkxp-z) mkxpz=system ;;
	-M | --mkxp-z-bundled) mkxpz=bundled ;;
	-r | --system-ruby) ruby=1 ;;
	-w | --easywolf) easywolf=1 ;;
	*) die "usage: $0 [-m | --mkxp-z | -M | --mkxp-z-bundled] [-r | --system-ruby] [-w | --easywolf]" ;;
	esac
done
if [ -n "$ruby" ]; then
	[ "$mkxpz" != bundled ] || die "-r builds mkxp-z with Alpine's libraries, so not with -M"
	mkxpz=system
fi
[ "$(id -u)" = 0 ] || die "run this as root"
src=$(cd "$(dirname "$0")/.." && pwd -P)
# The build itself is the Makefile's.
[ -z "$ruby" ] || mkxpz=ruby
arch=$(apk --print-arch)
REPO=/var/lib/busylinux/repo/$arch KEY=/root/keys/local.rsa WORK=/var/tmp/tuxtavern-apk

# FFmpeg by package name: its sonames change with each major version.
depends="nodejs so:libSDL2-2.0.so.0 so:libEGL.so.1 so:libGLESv2.so.2 so:libpng16.so.16"
depends="$depends so:libwebp.so.7 so:libjpeg.so.8 so:libfreetype.so.6 so:libharfbuzz.so.0 so:liblz4.so.1"
depends="$depends ffmpeg-libavformat ffmpeg-libavcodec ffmpeg-libavutil ffmpeg-libswresample ffmpeg-libswscale"
# Libraries by what they provide (pc:sdl2): newer Alpine replaces sdl2 with sdl2-compat, and sdl2-dev
# would conflict with it. mkxp-z also needs Meson and what its own Ruby 3.1 builds with; with Alpine's
# libraries, their development files; with its own, the Wayland ones its SDL needs. openssl signs.
pc() { for m; do printf 'pc:%s ' "$m"; done; }
makedepends="build-base cmake samurai pkgconf git nodejs-dev linux-headers mesa-dev $(pc sdl2 egl glesv2 libpng \
	libwebp zlib libjpeg freetype2 harfbuzz liblz4 libavformat libavcodec libavutil libswresample libswscale)"
case $mkxpz in
system | ruby) makedepends="$makedepends meson python3 bison ruby perl bash $(pc SDL2_image SDL2_ttf openal physfs ogg \
	vorbis theora fluidsynth pixman-1 openssl yaml-0.1 libffi uchardet)" ;;
bundled) makedepends="$makedepends meson python3 bison ruby perl bash $(pc wayland-client wayland-egl wayland-cursor \
	wayland-protocols xkbcommon)" ;;
esac
[ -z "$ruby" ] || makedepends="$makedepends ruby-dev"
if [ -n "$easywolf" ]; then
	makedepends="$makedepends rust cargo so:libudev.so.1 $(pc alsa fontconfig)"
	# Opened at run time, so ldd does not list them.
	depends="$depends so:libwayland-client.so.0 so:libwayland-egl.so.1 so:libxkbcommon.so.0"
fi
# ldd, for what the engines link to.
[ -z "$mkxpz$easywolf" ] || makedepends="$makedepends musl-utils"
makedepends="$makedepends openssl"

# The checkout belongs to a user; without this git refuses it, and build-info.json
# would not record the commit.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$src"
version=0.1.0_git$(git -C "$src" log -1 --format=%cd --date=format:%Y%m%d)
installed=$(apk list --installed tuxtavern 2>/dev/null | sed -n 's/^tuxtavern-\([0-9][^ ]*\) .*/\1/p')
release=0
case $installed in "$version"-r*) release=$((${installed##*-r} + 1)) ;; esac

trap 'apk del -q .tuxtavern-build 2>/dev/null || :; rm -rf "$WORK"' EXIT
# The installed package depends on the libraries it was built with (libruby.so.3.4). When Alpine
# moves on (Ruby 4.0), those keep the new build packages out, so it goes and is rebuilt here.
# shellcheck disable=SC2086
if ! apk add -q --virtual .tuxtavern-build $makedepends; then
	if [ -z "$installed" ] || ! apk del -q tuxtavern || ! apk add -q --virtual .tuxtavern-build $makedepends; then
		[ -z "$installed" ] || apk add -q tuxtavern@busylinux || :
		die "could not install $makedepends"
	fi
	printf 'apk.sh: removed tuxtavern %s, built against libraries Alpine has replaced; if this build fails, run apk.sh again\n' "$installed" >&2
fi
if [ ! -f "$KEY" ]; then
	mkdir -p "${KEY%/*}"
	openssl genrsa -out "$KEY" 4096 2>/dev/null
	chmod 600 "$KEY"
	openssl rsa -in "$KEY" -pubout -out "/etc/apk/keys/${KEY##*/}.pub" 2>/dev/null
fi
grep -q " ${REPO%/*}\$" /etc/apk/repositories || echo "v3 @busylinux ${REPO%/*}" >>/etc/apk/repositories

rm -rf "$WORK"
mkdir -p "$REPO"
CARGO_HOME="$WORK/cargo" make -C "$src" install MKXPZ="$mkxpz" EASYWOLF="$easywolf" PREFIX=/usr DESTDIR="$WORK/pkg" BUILD="$WORK/build"
# What mkxp-z and EasyWolf link to from Alpine becomes part of the package's dependencies.
for exe in "$WORK/pkg/usr/lib/tuxtavern/lib"/mkxp-z/mkxp-z.* "$WORK/pkg/usr/lib/tuxtavern/lib/easywolf/wolf-desktop"; do
	[ -f "$exe" ] || continue
	depends="$depends $(ldd "$exe" | awk '$1 ~ /^lib/ && $3 ~ /^\/(usr\/)?lib\// { print "so:" $1 }' | sort -u | tr '\n' ' ')"
done

# Not stripped: PMJS checks its installed files against build-info.json.
rm -f "$REPO"/tuxtavern-[0-9]*.apk
apk mkpkg --files "$WORK/pkg" --info name:tuxtavern --info "version:$version-r$release" \
	--info "arch:$arch" --info license:MIT --info url:https://github.com/LBarrys/TuxTavern \
	--info "description:Runs RPG Maker and WOLF RPG Editor games natively, without Wine or a browser" \
	--info origin:tuxtavern --info "depends:$depends" \
	--sign-key "$KEY" --output "$REPO/tuxtavern-$version-r$release.apk"
apk mkndx --output "$REPO/Packages.adb" --sign-key "$KEY" "$REPO"/*.apk >/dev/null
apk add -u tuxtavern@busylinux
