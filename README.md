# TuxTavern

Runs Windows RPG Maker XP, VX, VX Ace, MV and MZ games on Linux. Wayland only; no Wine.

## Install

```sh
git clone https://github.com/LBarrys/TuxTavern && cd TuxTavern
make MKXPZ=system && doas make install
```

Alpine: `doas sh tools/apk.sh -m`. Again after each `git pull`. Build packages: [wiki](wiki/Installing.md).

## Run

```sh
tt GAME_DIR
```

Help, settings, cheats and fixes: [wiki](wiki/README.md).

GPL-3.0; PMJS stays MIT ([credits](wiki/Credits.md)).
