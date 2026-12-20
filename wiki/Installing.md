# Installing

TuxTavern is built from source with the compilers and libraries your distribution ships. Nothing is
downloaded at build time except the sources CMake and Meson fetch.

## Any distribution

```sh
git clone https://github.com/LBarrys/TuxTavern && cd TuxTavern
sh tools/install.sh -m
```

This builds a release and installs it into `/usr/local` (`lib/tuxtavern/` and the `bin/tt` command).
It builds as you and uses `doas` or `sudo` only to copy the files.

| Option | Effect |
|---|---|
| (none) | MV and MZ only (PMJS) |
| `-m`, `--mkxp-z` | Also XP, VX and VX Ace (mkxp-z), linked against the system's libraries |
| `-M`, `--mkxp-z-bundled` | mkxp-z with its own copies of its libraries. Slow to build; use it when the system's are too old |
| `-r`, `--system-ruby` | `-m` with the system's Ruby (`ruby-dev`) instead of mkxp-z's own Ruby 3.1. Quicker to build; less tried with games |
| `-u`, `--user` | Install into `~/.local` instead of `/usr/local`; no root needed |
| `--destdir DIR` | Stage the install under `DIR`, for packaging |
| `--packages MANAGER` | Print the build packages for `apk`, `apt-get`, `dnf`, `zypper` or `pacman` |
| `-- OPTIONS` | Anything after `--` goes to CMake |

If build packages are missing, `install.sh` stops and prints the exact command to install them.

### Requirements

- Node.js 18 or newer (for MV and MZ, and for unpacking `.exe` games).
- SDL2, EGL and OpenGL ES 3.0 or newer: any current Mesa or proprietary driver.
- A Wayland compositor. There is no X11 support.
- For `-m`: Meson 1.4 or newer. Where the distribution's is older, `pipx install meson`.

## Alpine (and BusyLinux)

```sh
doas sh tools/apk.sh -m
```

This builds the same thing as an apk package (`tuxtavern`), signs it with `/root/keys/local.rsa` and
installs it, so `apk` knows every file. Build packages are installed only for the build and removed
afterwards. It takes the same `-m`, `-M` and `-r` options.

## Updating

```sh
git pull
sh tools/install.sh -m        # or: doas sh tools/apk.sh -m
```

Use the same options as the first time. Caches made by the old version are migrated or rebuilt on
the next run of each game; saves are never touched.

## Removing

- apk: `doas apk del tuxtavern`.
- `install.sh`: delete `PREFIX/lib/tuxtavern` and `PREFIX/bin/tt` (`PREFIX` is `/usr/local`, or
  `~/.local` with `-u`).
- Your data: `~/.local/share/tuxtavern/` (RTPs, unpacked games) and `~/.cache/tuxtavern/` (prepared
  images and scripts; safe to delete at any time). Saves stay in each game's folder.
- App launcher entries made with `tt --desktop`: `~/.local/share/applications/tuxtavern-*.desktop`.
