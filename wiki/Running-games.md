# Running games

```sh
tt [OPTION] [GAME_DIR | GAME.exe]
```

With no game, `tt` runs the game in the current directory. `GAME_DIR` is the folder holding
`Game.exe`, `Game.ini`, `Data/`, `www/` or `package.json`; pointing at the `.exe` works too.

| Option | Effect |
|---|---|
| `-T`, `--test` | XP, VX, VX Ace: playtest mode, with the F9 debug menu. WOLF: the editor's test play |
| `-C`, `--no-cheat` | RPG Maker: turn off the F8 [cheat menu](Cheat-menu.md) (on by default) |
| `-i`, `--info` | Show what was detected: engine, version, packing, RTP, and where files go |
| `-d`, `--desktop` | Add the game to the app launcher |
| `-e`, `--edit-save SAVE` | Open a save as JSON in `$EDITOR`; it is written back when the editor closes |
| `-h`, `--help` | Short help, with the environment variables |
| `-V`, `--version` | Version |

## What runs games

- **MV and MZ** run on PMJS. The game's JavaScript and plugins run unchanged on Node.js, as in
  NW.js (`require` and `process` work in the page). Drawing, sound, video and input are native.
  The first run of a game prepares its images and scripts into the cache; later runs start much
  faster. Large games can take several minutes the first time.
- **XP, VX and VX Ace** run on mkxp-z. Small Ruby shims in `lib/rgss/` fill in Windows calls that
  games make (`Win32API`, INI files, message boxes, keyboard polling) and old-Ruby differences.
- **WOLF RPG Editor** games (2 and 3) run on EasyWolf, from plain files or `.wolf` archives. It is young:
  keep copies of your saves. Games with the editor's Pro protection (`.wolfx`) don't run. TuxTavern's
  cheat menu, `--edit-save` and extra keys don't work there; it has [keys of its own](#wolf-rpg-editor-keys).

## Packed games

Some games ship as one `.exe`:

- **Enigma Virtual Box**: the files are inside the `.exe`.
- **NW.js with the game inside**: a `package.nw` zip, or the zip appended to the `.exe`.

`tt` unpacks them on the first run into `~/.local/share/tuxtavern/unpacked/`, and again only when the
`.exe` changes. Saves and your fix files still belong to the original game folder.

## RTP (missing graphics or sounds)

Older games use the RPG Maker Run-Time Package for shared graphics and sounds. If a game shows
missing images or crashes looking for one:

1. Run `tt --info GAME`: it names the RTP the game needs and whether it is installed.
2. Get it from [rpgmakerweb.com](https://www.rpgmakerweb.com/run-time-package) and extract its files
   to `~/.local/share/tuxtavern/rtp/`:

| Game | Folder |
|---|---|
| XP | `Standard` |
| VX | `RPGVX` |
| VX Ace | `RPGVXAce` |

MV and MZ games carry everything themselves.

## Where files go

| What | Where |
|---|---|
| Saves | The game's own save folder, as on Windows |
| RTPs, unpacked games | `~/.local/share/tuxtavern/` |
| Prepared images and scripts | `~/.cache/tuxtavern/` (safe to delete; rebuilt on the next run) |
| EasyWolf's settings | `~/.config/easywolf/` |
| App launcher entries | `~/.local/share/applications/tuxtavern-*.desktop` |

## App launcher

`tt --desktop GAME` adds the game with its icon. Delete the `.desktop` file it names to remove it.
If an entry made by an old version stops working, run `tt --desktop GAME` again: the command is now
`tt`.

## Controls

The game's own keys, as on Windows (arrows, Enter/Z/Space, Escape/X, Shift). Controllers work in MV
and MZ. F8 opens the cheat menu. For extra keys see `TUXTAVERN_KEYS` in [Settings](Settings.md); in
XP/VX/VX Ace, mkxp-z's F1 menu rebinds keys.

## WOLF RPG Editor keys

| Key | Effect |
|---|---|
| Arrows, numpad | Move |
| Z, Enter, Space | Confirm |
| X, Escape, Backspace | Cancel, menu |
| C, Shift | Sub key, dash |
| Click | Walk there |
| F2 | EasyWolf's settings: sound, display, controls |
| F4, F11 | Window size, fullscreen |
| F5 | Fast-forward |
| F12 | Back to the title |

Controllers work too.

## Mouse cursor

MV and MZ games that set their own mouse pointer show it, as in NW.js:

| The game asks for | You see |
|---|---|
| An image (`url(...)`, up to 128x128) | That image |
| A missing image, or one over 128 pixels | The next choice in its list, or the arrow |
| `none` | No pointer |
| `pointer`, `text`, `wait`, `crosshair`, `move`, `not-allowed`, resize names | The system's matching pointer |
| Anything else | The arrow |
