# TuxTavern wiki

TuxTavern runs Windows RPG Maker and WOLF RPG Editor games natively on Linux, on Wayland, without Wine or a browser.
It is one command, `tt`, in front of three engines:

| Game | Engine |
|---|---|
| MV (Pixi 4 or Pixi 7), MZ, `package.nw` | [PMJS](https://github.com/bbbreaddd/pmjs): the game's own JavaScript on Node.js, drawn with OpenGL ES |
| XP, VX, VX Ace | [mkxp-z](https://github.com/mkxp-z/mkxp-z): the game's own Ruby scripts on a reimplementation of RGSS |
| WOLF RPG Editor 2 and 3 | [EasyWolf](https://github.com/Mysterken/EasyWolf): a reimplementation of the editor's `Game.exe` |
| Enigma Virtual Box `.exe`, or an NW.js `.exe` with the game inside | unpacked on first run, then as above |

`tt` looks at the folder, works out which engine and version the game needs, and starts it.

## Pages

- [Installing](Installing.md): building, packages per distribution, updating, removing.
- [Running games](Running-games.md): `tt` options, packed games, RTPs, where files go.
- [Cheat menu](Cheat-menu.md): the F8 menu.
- [Settings](Settings.md): every environment variable, and per-game `tuxtavern.env`.
- [Troubleshooting](Troubleshooting.md): what to do when a game misbehaves.
- [Modding and fixes](Modding.md): your own scripts, mod files, save editing.
- [Credits](Credits.md): who wrote what, and the licences.

Developers: see [`DEVELOPING.md`](DEVELOPING.md) for building with tests and porting upstream changes.
