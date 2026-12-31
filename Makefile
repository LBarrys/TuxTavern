# Builds and installs TuxTavern: the tt launcher, PMJS (MV/MZ; pmjs/, CMake), mkxp-z (XP/VX/VX Ace;
# mkxp-z/, Meson) and EasyWolf (WOLF RPG Editor; easywolf/, Cargo). Each engine builds with its own build system, in BUILD.
#   make                      PMJS
#   make MKXPZ=system         and mkxp-z, with the system's libraries and its own Ruby 3.1
#   make MKXPZ=ruby           ... with the system's libraries and Ruby (lib/rgss/ruby32.rb fills in)
#   make EASYWOLF=1           and EasyWolf, with or without MKXPZ
#   doas make install         into /usr/local: what was built (PREFIX=~/.local needs no root)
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
# make install DESTDIR=... (apk.sh) passes on to Meson's install. Every option is given,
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

# The launcher's files go in first: PMJS's install lists every installed file in build-info.json,
# which pmjs self-test checks. bin/tt finds its files from its own path, so PREFIX/bin gets a wrapper.
install: all
	rm -rf "$(LIBDIR)"
	mkdir -p "$(LIBDIR)/bin" "$(LIBDIR)/share/tuxtavern"
	cp tt "$(LIBDIR)/bin/tt" && chmod 755 "$(LIBDIR)/bin/tt"
	cp -R lib/. "$(LIBDIR)/share/tuxtavern/"
	find "$(LIBDIR)/share/tuxtavern" -type d -exec chmod 755 {} +
	find "$(LIBDIR)/share/tuxtavern" -type f -exec chmod 644 {} +
	DESTDIR="$(DESTDIR)" cmake --install "$(BUILD)/pmjs" --prefix "$(PREFIX)/lib/tuxtavern"
	@if [ -d "$(BUILD)/mkxp-z/stage" ]; then mkdir -p "$(LIBDIR)/lib" && cp -R "$(BUILD)/mkxp-z/stage" "$(LIBDIR)/lib/mkxp-z"; fi
	@if [ -d "$(BUILD)/easywolf/stage" ]; then mkdir -p "$(LIBDIR)/lib" && cp -R "$(BUILD)/easywolf/stage" "$(LIBDIR)/lib/easywolf"; fi
	mkdir -p "$(DESTDIR)$(PREFIX)/bin"
	printf '#!/bin/sh\nexec "%s/lib/tuxtavern/bin/tt" "$$@"\n' "$(PREFIX)" >"$(DESTDIR)$(PREFIX)/bin/tt"
	chmod 755 "$(DESTDIR)$(PREFIX)/bin/tt"
	@# The command was tuxtavern before; its old wrapper points at a file that is gone now.
	@! grep -qs '^exec "$(LIBDIR)/bin/tuxtavern"' "$(DESTDIR)$(PREFIX)/bin/tuxtavern" || rm -f "$(DESTDIR)$(PREFIX)/bin/tuxtavern"
	@case ":$$PATH:" in *":$(PREFIX)/bin:"*) ;; *) [ -n "$(DESTDIR)" ] || echo "$(PREFIX)/bin is not on PATH: add it, or run $(PREFIX)/bin/tt." ;; esac

uninstall:
	rm -rf "$(LIBDIR)" "$(DESTDIR)$(PREFIX)/bin/tt"

# Every suite CLAUDE.md lists. Native tests draw offscreen (EGL, llvmpipe): no display server.
test:
	cd pmjs && cmake --preset dev && cmake --build --preset dev && ctest --preset dev
	cd pmjs && npm ci && npm run lint && npm run licensing && npm test
	node --test test/*.test.cjs
	shellcheck pmjs/tools/pmjs.sh tools/apk.sh

clean:
	rm -rf "$(BUILD)/pmjs" "$(BUILD)/mkxp-z" "$(BUILD)/easywolf"

.PHONY: all pmjs mkxp-z easywolf install uninstall test clean
