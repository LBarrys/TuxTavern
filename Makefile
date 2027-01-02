# Builds and installs TuxTavern: the tt launcher, PMJS (MV/MZ; pmjs/, CMake), mkxp-z (XP/VX/VX Ace;
# mkxp-z/, Meson) and EasyWolf (WOLF RPG Editor; easywolf/, Cargo). Each engine builds with its own build system, in BUILD.
#   make                      PMJS
#   make MKXPZ=system         and mkxp-z, with the system's libraries and its own Ruby 3.1
#   make MKXPZ=ruby           ... with the system's libraries and Ruby (lib/rgss/ruby32.rb fills in)
#   make EASYWOLF=1           and EasyWolf, with or without MKXPZ
#   doas make install         into /usr/local: what was built (PREFIX=~/.local needs no root)
#   doas make apk             Alpine: builds and installs all of it as a package, with the same options
#   make uninstall | test | clean
# CMAKE_FLAGS go to CMake, e.g. CMAKE_FLAGS=-DFETCHCONTENT_SOURCE_DIR_PMJS_EFFEKSEER=DIR (wiki/DEVELOPING.md).

PREFIX = /usr/local
DESTDIR =
BUILD = build
MKXPZ =
EASYWOLF =
CMAKE_FLAGS =

LIBDIR = $(DESTDIR)$(PREFIX)/lib/tuxtavern

all: pmjs
	@[ -z "$(MKXPZ)" ] || $(MAKE) mkxp-z
	@[ -z "$(EASYWOLF)" ] || $(MAKE) easywolf

pmjs:
	@if [ -f "$(BUILD)/pmjs/CMakeCache.txt" ]; then set --; \
	elif command -v ninja >/dev/null || command -v samu >/dev/null; then set -- -G Ninja; \
	else set -- -G 'Unix Makefiles'; fi; \
	cmake -S pmjs -B "$(BUILD)/pmjs" "$$@" -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF $(CMAKE_FLAGS)
	cmake --build "$(BUILD)/pmjs" --target pmjs_native

# Meson downloads subprojects into the source tree, so mkxp-z builds on a copy (cp -p keeps the
# times, so a rebuild only compiles what changed). The stage is never under DESTDIR, which
# make install DESTDIR=... (make apk) passes on to Meson's install. Every option is given,
# as a reconfigured build keeps earlier ones; Meson refuses one that is gone, so a changed list of
# options starts afresh. The stage is what install copies to lib/mkxp-z.
mkxp-z:
	@set -e; src=$$(pwd -P); mri=; \
	case "$(MKXPZ)" in \
	'' | system) set -- -Druby_system=disabled -Dmri_version=3.1 ;; \
	ruby) mri=$$(pkg-config --list-all | sed -n 's/^ruby-\([0-9][0-9]*\.[0-9][0-9]*\) .*/\1/p' | sort -t . -k 1,1n -k 2,2n | tail -n 1); \
		[ -n "$$mri" ] || { echo "MKXPZ=ruby needs Ruby's development files (ruby-dev, or ruby-devel)" >&2; exit 1; }; \
		set -- -Druby_system=enabled -Dmri_version="$$mri" ;; \
	*) echo "MKXPZ is system or ruby, not $(MKXPZ)" >&2; exit 1 ;; \
	esac; \
	cmp -s mkxp-z/meson_options.txt "$(BUILD)/mkxp-z/src/meson_options.txt" || rm -rf "$(BUILD)/mkxp-z/src/build"; \
	mkdir -p "$(BUILD)/mkxp-z/src"; cp -pR mkxp-z/. "$(BUILD)/mkxp-z/src/"; cd "$(BUILD)/mkxp-z"; \
	stage=$$(pwd -P)/stage; cd src; \
	if [ -d build ]; then set -- --reconfigure "$$@"; fi; \
	meson setup --prefix "$$stage" --buildtype release -Dstrip=true -Db_lto=true "$$@" build; \
	meson compile -C build; \
	rm -rf "$$stage"; DESTDIR= meson install -C build --no-rebuild --tags mkxp-z >/dev/null; \
	ls "$$stage"/mkxp-z.* >/dev/null 2>&1 || { echo "the build finished but installed no mkxp-z executable" >&2; exit 1; }; \
	upstream=$$(sed -n 's/^\([0-9a-f]\{7\}\)[0-9a-f]*$$/\1/p' git-hash | tail -n 1); \
	printf '%s (TuxTavern %s)%s\n' "$${upstream:-unknown}" "$$(git -C "$$src" log -1 --format=%h 2>/dev/null || echo unknown)" \
		"$${mri:+, system Ruby $$mri}" >"$$stage/VERSION"; \
	[ -z "$$mri" ] || for v in rubylibdir rubyarchdir; do pkg-config --variable=$$v "ruby-$$mri"; done >"$$stage/loadpath"

# Cargo downloads the libraries Cargo.lock names into CARGO_HOME (~/.cargo). The stage is what install
# copies to lib/easywolf. The flags drop 2.6 MB: unwind tables (a panic aborts) and packed relocations
# (musl 1.2.4, glibc 2.36). They are not in .cargo/config.toml, as the tests need to unwind.
easywolf:
	@set -e; command -v cargo >/dev/null || { echo "EASYWOLF=1 needs Rust and Cargo" >&2; exit 1; }; \
	mkdir -p "$(BUILD)/easywolf/stage"; out=$$(cd "$(BUILD)/easywolf" && pwd -P); \
	(cd easywolf && CARGO_TARGET_DIR="$$out/target" \
		RUSTFLAGS="$${RUSTFLAGS:-} -C force-unwind-tables=no -C link-arg=-Wl,-z,pack-relative-relocs" cargo build --release --locked -p wolf-desktop); \
	cp "$$out/target/release/wolf-desktop" "$$out/stage/"; \
	printf '%s (TuxTavern %s)\n' "$$(cut -c 1-7 easywolf/git-hash)" "$$(git log -1 --format=%h 2>/dev/null || echo unknown)" >"$$out/stage/VERSION"

# The launcher's and the other engines' files go in first: PMJS's install lists every installed file in build-info.json,
# which pmjs self-test checks. bin/tt finds its files from its own path, so PREFIX/bin gets a wrapper.
install: all
	rm -rf "$(LIBDIR)"
	mkdir -p "$(LIBDIR)/bin" "$(LIBDIR)/share/tuxtavern"
	cp tt "$(LIBDIR)/bin/tt" && chmod 755 "$(LIBDIR)/bin/tt"
	cp -R lib/. "$(LIBDIR)/share/tuxtavern/"
	cp -R LICENSES "$(LIBDIR)/LICENSES"
	find "$(LIBDIR)/share/tuxtavern" "$(LIBDIR)/LICENSES" -type d -exec chmod 755 {} +
	find "$(LIBDIR)/share/tuxtavern" "$(LIBDIR)/LICENSES" -type f -exec chmod 644 {} +
	@if [ -d "$(BUILD)/mkxp-z/stage" ]; then mkdir -p "$(LIBDIR)/lib" && cp -R "$(BUILD)/mkxp-z/stage" "$(LIBDIR)/lib/mkxp-z"; fi
	@if [ -d "$(BUILD)/easywolf/stage" ]; then mkdir -p "$(LIBDIR)/lib" && cp -R "$(BUILD)/easywolf/stage" "$(LIBDIR)/lib/easywolf"; fi
	DESTDIR="$(DESTDIR)" cmake --install "$(BUILD)/pmjs" --prefix "$(PREFIX)/lib/tuxtavern"
	mkdir -p "$(DESTDIR)$(PREFIX)/bin"
	printf '#!/bin/sh\nexec "%s/lib/tuxtavern/bin/tt" "$$@"\n' "$(PREFIX)" >"$(DESTDIR)$(PREFIX)/bin/tt"
	chmod 755 "$(DESTDIR)$(PREFIX)/bin/tt"
	@# The command was tuxtavern before; its old wrapper points at a file that is gone now.
	@! grep -qs '^exec "$(LIBDIR)/bin/tuxtavern"' "$(DESTDIR)$(PREFIX)/bin/tuxtavern" || rm -f "$(DESTDIR)$(PREFIX)/bin/tuxtavern"
	@case ":$$PATH:" in *":$(PREFIX)/bin:"*) ;; *) [ -n "$(DESTDIR)" ] || echo "$(PREFIX)/bin is not on PATH: add it, or run $(PREFIX)/bin/tt." ;; esac

uninstall:
	rm -rf "$(LIBDIR)" "$(DESTDIR)$(PREFIX)/bin/tt"

# Builds this checkout into a signed .apk and installs it as tuxtavern@busylinux, from the local
# repository BusyLinux's update.sh uses (set up here on plain Alpine). Build packages are installed
# for the build only. The script is POSIX sh; make apk-script prints it, for shellcheck.
define apk_script
set -eu
die() { printf 'make apk: %s\n' "$$*" >&2; exit 1; }
mkxpz='$(MKXPZ)' easywolf='$(EASYWOLF)'
case $$mkxpz in '' | system | ruby) ;; *) die "MKXPZ is system or ruby, not $$mkxpz" ;; esac
[ "$$(id -u)" = 0 ] || die "run this as root"
src=$$(pwd -P)
arch=$$(apk --print-arch)
REPO=/var/lib/busylinux/repo/$$arch KEY=/root/keys/local.rsa WORK=/var/tmp/tuxtavern-apk

# FFmpeg by package name: its sonames change with each major version.
depends="nodejs so:libSDL2-2.0.so.0 so:libEGL.so.1 so:libGLESv2.so.2 so:libpng16.so.16"
depends="$$depends so:libwebp.so.7 so:libjpeg.so.8 so:libfreetype.so.6 so:libharfbuzz.so.0 so:liblz4.so.1"
depends="$$depends ffmpeg-libavformat ffmpeg-libavcodec ffmpeg-libavutil ffmpeg-libswresample ffmpeg-libswscale"
# Libraries by what they provide (pc:sdl2): newer Alpine replaces sdl2 with sdl2-compat, and sdl2-dev
# would conflict with it. mkxp-z also needs Meson, what its own Ruby 3.1 builds with and its
# libraries' development files. openssl signs.
pc() { for m; do printf 'pc:%s ' "$$m"; done; }
makedepends="build-base cmake samurai pkgconf git nodejs-dev linux-headers mesa-dev $$(pc sdl2 egl glesv2 libpng \
	libwebp zlib libjpeg freetype2 harfbuzz liblz4 libavformat libavcodec libavutil libswresample libswscale)"
[ -z "$$mkxpz" ] || makedepends="$$makedepends meson python3 bison ruby perl bash $$(pc SDL2_image SDL2_ttf openal physfs ogg \
	vorbis theora fluidsynth pixman-1 yaml-0.1 libffi uchardet)"
[ "$$mkxpz" != ruby ] || makedepends="$$makedepends ruby-dev"
if [ -n "$$easywolf" ]; then
	makedepends="$$makedepends rust cargo so:libudev.so.1 $$(pc alsa fontconfig)"
	# Opened at run time, so ldd does not list them.
	depends="$$depends so:libwayland-client.so.0 so:libwayland-egl.so.1 so:libxkbcommon.so.0"
fi
# ldd, for what the engines link to.
[ -z "$$mkxpz$$easywolf" ] || makedepends="$$makedepends musl-utils"
makedepends="$$makedepends openssl"

# The checkout belongs to a user; without this git refuses it, and build-info.json
# would not record the commit.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$$src"
version=0.1.0_git$$(git -C "$$src" log -1 --format=%cd --date=format:%Y%m%d)
installed=$$(apk list --installed tuxtavern 2>/dev/null | sed -n 's/^tuxtavern-\([0-9][^ ]*\) .*/\1/p')
release=0
case $$installed in "$$version"-r*) release=$$(($${installed##*-r} + 1)) ;; esac

trap 'apk del -q .tuxtavern-build 2>/dev/null || :; rm -rf "$$WORK"' EXIT
# The installed package depends on the libraries it was built with (libruby.so.3.4). When Alpine
# moves on (Ruby 4.0), those keep the new build packages out, so it goes and is rebuilt here.
# shellcheck disable=SC2086
if ! apk add -q --virtual .tuxtavern-build $$makedepends; then
	if [ -z "$$installed" ] || ! apk del -q tuxtavern || ! apk add -q --virtual .tuxtavern-build $$makedepends; then
		[ -z "$$installed" ] || apk add -q tuxtavern@busylinux || :
		die "could not install $$makedepends"
	fi
	printf 'make apk: removed tuxtavern %s, built against libraries Alpine has replaced; if this build fails, run it again\n' "$$installed" >&2
fi
if [ ! -f "$$KEY" ]; then
	mkdir -p "$${KEY%/*}"
	openssl genrsa -out "$$KEY" 4096 2>/dev/null
	chmod 600 "$$KEY"
	openssl rsa -in "$$KEY" -pubout -out "/etc/apk/keys/$${KEY##*/}.pub" 2>/dev/null
fi
grep -q " $${REPO%/*}\$$" /etc/apk/repositories || echo "v3 @busylinux $${REPO%/*}" >>/etc/apk/repositories

rm -rf "$$WORK"
mkdir -p "$$REPO"
CARGO_HOME="$$WORK/cargo" $(MAKE) -C "$$src" install MKXPZ="$$mkxpz" EASYWOLF="$$easywolf" PREFIX=/usr DESTDIR="$$WORK/pkg" BUILD="$$WORK/build"
# What mkxp-z and EasyWolf link to from Alpine becomes part of the package's dependencies.
for exe in "$$WORK/pkg/usr/lib/tuxtavern/lib"/mkxp-z/mkxp-z.* "$$WORK/pkg/usr/lib/tuxtavern/lib/easywolf/wolf-desktop"; do
	[ -f "$$exe" ] || continue
	depends="$$depends $$(ldd "$$exe" | awk '$$1 ~ /^lib/ && $$3 ~ /^\/(usr\/)?lib\// { print "so:" $$1 }' | sort -u | tr '\n' ' ')"
done

# Not stripped: PMJS checks its installed files against build-info.json.
rm -f "$$REPO"/tuxtavern-[0-9]*.apk
apk mkpkg --files "$$WORK/pkg" --info name:tuxtavern --info "version:$$version-r$$release" \
	--info "arch:$$arch" --info license:GPL-3.0-only --info url:https://github.com/LBarrys/TuxTavern \
	--info "description:Runs RPG Maker and WOLF RPG Editor games natively, without Wine or a browser" \
	--info origin:tuxtavern --info "depends:$$depends" \
	--sign-key "$$KEY" --output "$$REPO/tuxtavern-$$version-r$$release.apk"
apk mkndx --output "$$REPO/Packages.adb" --sign-key "$$KEY" "$$REPO"/*.apk >/dev/null
apk add -u tuxtavern@busylinux
endef
apk apk-script: export APK_SCRIPT = $(apk_script)
apk:
	@sh -c "$$APK_SCRIPT"
apk-script:
	@printf '%s\n' "$$APK_SCRIPT"

# Every suite CLAUDE.md lists. Native tests draw offscreen (EGL, llvmpipe): no display server.
test:
	cd pmjs && cmake --preset dev && cmake --build --preset dev && ctest --preset dev
	cd pmjs && npm ci && npm run lint && npm run licensing && npm test
	node --test test/*.test.cjs
	shellcheck pmjs/tools/pmjs.sh
	$(MAKE) -s apk-script | shellcheck -s sh -

clean:
	rm -rf "$(BUILD)/pmjs" "$(BUILD)/mkxp-z" "$(BUILD)/easywolf"

.PHONY: all pmjs mkxp-z easywolf install uninstall apk apk-script test clean
