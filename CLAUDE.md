# TuxTavern

Runs Windows RPG Maker XP/VX/VX Ace/MV/MZ and WOLF RPG Editor games natively on Linux (glibc or musl). One project: the
`tt` launcher, PMJS (MV/MZ, from github.com/bbbreaddd/pmjs), EasyWolf (WOLF RPG Editor, from
github.com/Mysterken/EasyWolf) and, for now, mkxp-z (XP/VX/VX Ace).
`pmjs/`, `easywolf/` and `mkxp-z/` hold each engine's files, laid out as upstream; the root holds what both share
(launcher, `lib/`, install scripts, docs, licences).

## Goals

- Small, minimal, simple. Prefer the smallest change that works; don't add dependencies or layers.
- Wayland only at run time. No X11 code paths. No Wine, no Electron or NW.js, ever.
- Run games as NW.js (MV/MZ) or RPG Maker (XP/VX/VX Ace) would.
- Build with what the distribution ships: no pinned compilers, no network at build time beyond sources.
  Alpine (musl) and glibc distributions are both first-class; name packages for each where it matters.
- Behaviour that departs from the original, or is costly, is opt-in (a flag or variable), off by default.

## Workflow

- Commit and push straight to `main`. No branches or pull requests.
- When asked to analyse or research, give findings first; edit only when asked.
- Report what was and wasn't tested; say plainly when something couldn't be checked on a real game.
- Upstream changes (bbbreaddd/pmjs, mkxp-z, EasyWolf): understand the core of each change, then implement it only
  if TuxTavern needs it, and say why either way. Never merge wholesale.
- Respect licences: GPL-3.0 as a whole; `pmjs/` keeps MIT, `easywolf/` MIT OR Apache-2.0, `lib/rgss/` is CC0; update `REUSE.toml`.
  Each engine's licence files are in `LICENSES/pmjs/`, `LICENSES/mkxp-z/` and `LICENSES/easywolf/`, not in its tree.

## Code

- Match the surrounding style; comments only where the why isn't obvious.
- Every change gets a test that fails without it. All must pass:
  - `node --test test/*.test.cjs` (launcher, `lib/`, the RGSS shims, `Makefile`, `REUSE.toml`;
    `launcher.test.cjs` runs `tt` as a user does, with stand-ins in `test/launcher/`)
  - in `pmjs/`: `npm test`, `npx eslint js runner tools test`; `ctest` (offscreen through EGL: no display server)
- `tt` is Node.js (18 or newer; CommonJS, Node's own modules only). It hands its process over to the
  game (`process.execve`, through `/bin/sh` to raise the open-files limit) rather than run beside it;
  Node before 22.15 has no `execve`, so there the game runs as its child.
- `pmjs/tools/pmjs.sh` and the `Makefile`'s `apk` script (`make -s apk-script`) are POSIX sh: `shellcheck` clean, run under
  bash, dash and BusyBox sh. The `Makefile` builds each engine with its own build system (pmjs/: CMake,
  mkxp-z/: Meson, easywolf/: Cargo) and installs; its recipes are POSIX sh too.
- MV/MZ: behave like NW.js (e.g. `require`/`process` in the page, no `module`/`exports`).
- RGSS shims loaded before the game's scripts hook with `alias_method`, never `prepend`
  (a game's later `alias` would recurse forever). `prepend` only after game scripts load.
- Options get a short and long form. Cheat state that should survive is kept in the save, on the player
  (`_rpgmCheats`, `@rpgm_cheats`: names kept from rpgm so old saves keep it).
- A fix for one game names the plugin or game in its comment or test, so it can be traced.

## README and wiki rules

- `README.md`: the bare minimum to install and run a game, and a link to `wiki/`. Nothing else.
- `wiki/`: everything a user may need (options, settings, cheats, fixes, modding), in detail.
  Lists and tables over paragraphs; no internals. A new feature or setting goes on its wiki page.
