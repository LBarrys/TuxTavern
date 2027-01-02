# Troubleshooting

Start with `tt --info GAME`: it shows the engine, version, packing and RTP that `tt` detected, and
where it keeps the game's files. Messages from the game and the engine go to the terminal you
started `tt` from.

## The game doesn't start

| Symptom | Fix |
|---|---|
| `tt: not found` or `env: node: not found` | Install Node.js 18 or newer: `tt` runs on it |
| A plugin or script stops it, e.g. one that builds an HTML page | `TUXTAVERN_SKIP=PluginName tt GAME` leaves it out. Name several with commas |
| XP/VX/VX Ace: one of TuxTavern's shims breaks it | `TUXTAVERN_RGSS_SKIP=name tt GAME` (names from `lib/rgss/`, without `.rb`) |
| XP/VX/VX Ace isn't detected | TuxTavern was installed without mkxp-z: `make MKXPZ=system && doas make install`, or `doas make apk MKXPZ=system` |
| A WOLF RPG Editor game says it needs EasyWolf | `make EASYWOLF=1 && doas make install`, or `doas make apk EASYWOLF=1` (with the options you used before) |
| "uses WOLF RPG Editor Pro protection" | EasyWolf can't run those games |
| XP/VX/VX Ace: an online feature fails with `'https' scheme is not supported` | Expected: mkxp-z has no HTTPS here, only `http://` addresses |
| Nothing opens | TuxTavern needs a Wayland session; it has no X11 support |
| An app launcher entry broke after updating | The command is now `tt`: run `tt --desktop GAME` again |

## Graphics and sound

| Symptom | Fix |
|---|---|
| Missing graphics or sounds (XP/VX/VX Ace) | Install the game's RTP: see [Running games](Running-games.md#rtp-missing-graphics-or-sounds) |
| No music in an XP/VX/VX Ace game with MIDI (`.mid`) music | MIDI needs a SoundFont (`.sf2`; Alpine: `soundfont-timgm`). Name it in a `mkxp.json` in the game's folder: `{ "midiSoundFont": "/path/to/file.sf2" }` |
| No sound from `.wma` files (XP/VX/VX Ace) | mkxp-z can't play them: convert them to `.ogg` under the same name |
| Boxes instead of symbols in MV/MZ text | Install DejaVu: `font-dejavu` (Alpine), `fonts-dejavu` (Debian, Ubuntu), `dejavu-sans-fonts` (Fedora) or `ttf-dejavu` (Arch), or any font with those symbols |
| MV pictures tinted wrongly | `PMJS_PICTURE_NATIVE_TINT=0` tints them as NW.js does (slow when re-tinted every frame) |
| Garbled Japanese file names | Node.js needs full ICU data: Alpine `apk add icu-data-full` |
| VX Ace: the screen is smaller than the game asked for, with a message in the terminal | VX Ace stops at 640x480, and so does TuxTavern, unless the game lifts the limit itself. If the picture is cut off, `TUXTAVERN_RGSS_SKIP=screen_size tt GAME` lifts it |
| Mode 7 (3D) maps are flat, seen from above (MV, UltraMode7 plugin) | Expected: TuxTavern draws tiles itself and can't run the plugin's 3D view. The maps play the same |
| Blurry or uneven pixels (MV/MZ) | `PMJS_PRESENT_SCALE=integer` or `PMJS_PRESENT_FILTER=sharp` |
| Blurry or uneven pixels (WOLF RPG Editor) | `EASYWOLF_INTEGER_SCALE=on` or `EASYWOLF_SCALE_FILTER=nearest` |

## Speed, power and memory

| Symptom | Fix |
|---|---|
| Fans spin up, laptop battery drains | `PMJS_RENDER_HZ=60` draws at 60 frames a second instead of once per refresh on a fast screen |
| The first start of a game is slow | It prepares images and scripts once; later starts use the cache. Large games can take several minutes |
| High memory use (MV) | `PMJS_IMAGE_CACHE_IDLE=60` drops images unused for 60 seconds |
| XP/VX/VX Ace is slow | `TUXTAVERN_YJIT=1` (experimental, x86-64) |

## Saves

| Symptom | Fix |
|---|---|
| A game saves outside `save/` | `TUXTAVERN_SAVE_DIRS=folder` keeps those with the rest |
| A save needs fixing by hand | `tt --edit-save SAVE` opens it as JSON in `$EDITOR`; see [Modding](Modding.md#editing-saves) |

## Keys

| Symptom | Fix |
|---|---|
| Want WASD or other keys (MV/MZ) | `TUXTAVERN_KEYS=wasd`, or `TUXTAVERN_KEYS=w=up,e=ok,q=cancel` |
| Rebinding keys (XP/VX/VX Ace) | mkxp-z's F1 menu |
| F8 opens the cheat menu but the game uses F8 | `tt --no-cheat GAME` |

## Reporting a problem

Include the output of `tt --info GAME`, what you did, and what the terminal printed. For MV/MZ,
running with `PMJS_COMPAT_VERBOSE=1` adds the browser features the game asked for and didn't get.
