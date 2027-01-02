# TuxTavern

Runs Windows RPG Maker XP, VX, VX Ace, MV and MZ and WOLF RPG Editor games on Linux. Wayland only; no Wine.

## Install

```sh
git clone https://github.com/LBarrys/TuxTavern && cd TuxTavern
make MKXPZ=system EASYWOLF=1 && doas make install
```

Alpine: `doas make apk MKXPZ=system EASYWOLF=1`. Again after each `git pull`. Build packages: [wiki](wiki/Installing.md).

## Run

```sh
tt GAME_DIR
```

Help, settings, cheats and fixes: [wiki](wiki/README.md).

GPL-3.0; PMJS stays MIT, EasyWolf MIT or Apache-2.0 ([credits](wiki/Credits.md)).
