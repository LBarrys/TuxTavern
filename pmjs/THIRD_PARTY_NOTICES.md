# Third-party notices

PMJS's MIT license covers its own contributions, not third-party material.

| Material | Origin/version | Terms and retained notice |
| --- | --- | --- |
| Fragment sorting implementation | V8 5.1.281, copyright 2012 | BSD-3-Clause; `third_party/v8.LICENSE` |
| Terrax lighting compatibility portions and tests | TerraxLighting 1.4.9 | MIT, copyright 2016 Terraxz; `third_party/terrax.LICENSE` |
| UltraMode7 adapter, after PortMaster's Blackmoon Prophecy Remake port | [PortMaster-New](https://github.com/PortsMaster/PortMaster-New), commit 4518f60 | MIT; `third_party/portmaster.LICENSE` |
| Unicode default-ignorable data | Unicode 16.0.0 | Unicode-3.0; `third_party/unicode.LICENSE` |
| Effekseer and stb portions | Revision pinned in `tools/effekseer.lock.json` | MIT and embedded stb notice; `third_party/effekseer.LICENSE` |
| Native LZString codec and compatibility vectors | [LZString](https://github.com/pieroxy/lz-string), legacy word-based Base64 format | MIT, copyright 2013 Pieroxy; `third_party/lz-string.LICENSE` |
| Effekseer effect fixtures | Revision in `test/assets/effects/LICENSE` | MIT; adjacent `LICENSE` |
| Color-matrix shader contract and pixel-test reference | PixiJS 4.5.4 | MIT; `third_party/pixi4.LICENSE` |
| Pixi 5 sprite fixture | PixiJS 5.3.12 | MIT; `test/assets/pixi5/LICENSE` |
| Zoom blur fixture | pixi-filters 3.1.0 | MIT; `test/assets/pixi-filters/LICENSE` |
| Fallback and test font | Liberation Sans 2.1.5, renamed subset | SIL-OFL-1.1; `js/pmjs-web/fallback-font.LICENSE`, `test/assets/testfont.LICENSE` |
| Text shaping font | DejaVu 2.37, renamed PMJS Text Test | Bitstream-Vera, Arev terms and public-domain DejaVu changes; `test/assets/text-shaping.LICENSE` |
| mkxp-z (XP/VX/VX Ace runtime), in `mkxp-z/` | [mkxp-z](https://github.com/mkxp-z/mkxp-z), commit in `mkxp-z/git-hash` | GPL-2.0-or-later; `mkxp-z/COPYING`. Its Liberation Sans is SIL-OFL-1.1 and `gamecontrollerdb.txt` is Zlib (SDL_GameControllerDB) |
| EasyWolf (WOLF RPG Editor runtime), in `easywolf/` | [EasyWolf](https://github.com/Mysterken/EasyWolf), commit in `easywolf/git-hash` | MIT OR Apache-2.0; `easywolf/LICENSE`. Its winit is Apache-2.0, its Selawik fonts are SIL-OFL-1.1, microGM is WTFPL and Misaki Gothic has its own free licence (`easywolf/CREDITS.md`) |
| Host HarfBuzz | Build-dependent | MIT-style terms; `third_party/harfbuzz.LICENSE` |

This software is based in part on the work of the FreeType Team.
FreeType is used under its FreeType License option; retaining its GPL alternative
text does not select that alternative.

## Linked and packaged dependencies

Node/V8, SDL2, EGL/GLES providers, zlib, libpng, libjpeg, FreeType, HarfBuzz,
and FFmpeg are external dependencies. Applicable licenses depend on the
versions and build configurations distributed. EGL/GLES and SDL supplied
by the operating system are not automatically bundled dependencies.
Node's distribution includes notices for additional components; retain its full
LICENSE when shipping Node. Test fixtures are not normally runtime payloads.

[FFmpeg's license](https://ffmpeg.org/legal.html) depends on its build
configuration. LGPL builds and GPL builds have different redistribution requirements; PMJS's MIT license does not replace
those terms. Builds configured with `--enable-nonfree` are unredistributable.
Distributed binaries require the applicable notices and corresponding source,
including modifications and build information required by their licenses.
