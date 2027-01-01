# Settings

Settings are environment variables. Set them for one run:

```sh
PMJS_RENDER_HZ=60 tt GAME
```

or for one game, in a `tuxtavern.env` file in its folder, one `NAME=value` per line:

```
PMJS_RENDER_HZ=60
TUXTAVERN_KEYS=wasd
```

## TuxTavern (all engines)

| Variable | Engines | Effect |
|---|---|---|
| `TUXTAVERN_KEYS` | MV/MZ | Extra keys: `wasd`, or `w=up,e=ok,q=cancel,...`. XP/VX/VX Ace: use mkxp-z's F1 menu |
| `TUXTAVERN_BACKUPS=N` | all | How many [copies of the saves](Running-games.md#save-backups) to keep (default 10, `0`: none) |
| `TUXTAVERN_SANDBOX=1` | all | As `--sandbox`: [no network, none of your files](Running-games.md#sandbox) |
| `TUXTAVERN_SCREENSHOTS` | RPG Maker | Where F12 saves screenshots: a folder (default `~/Pictures`), or `0` to turn them off. In WOLF games F12 returns to the title |
| `TUXTAVERN_TRANSLATE=COMMAND` | all | Translate the [cheat menu's names](Cheat-menu.md#names-in-english) with your own program instead of Google |
| `TUXTAVERN_SKIP=name,...` | RPG Maker | Plugins (MV/MZ) or scripts (XP/VX/VX Ace) to leave out, e.g. one that builds HTML |
| `TUXTAVERN_OVERRIDES` | MV/MZ | Read a mod's files instead of the game's: `data:.json=.pack` reads `data/X.pack` instead of `data/X.json` when present |
| `TUXTAVERN_SAVE_DIRS=folder,...` | MV/MZ | Other folders the game saves in; they are kept in `save/` with the rest |
| `TUXTAVERN_DUMP_SCRIPTS=DIR` | XP/VX/VX Ace | Write the game's scripts to `DIR`, as written and as run |
| `TUXTAVERN_RGSS_SKIP=name,...` | XP/VX/VX Ace | Shims in `lib/rgss/` to leave out |
| `TUXTAVERN_YJIT=1` | XP/VX/VX Ace | Ruby's JIT compiler: faster, experimental, x86-64 only |

## PMJS (MV and MZ)

### Speed, power and display

| Variable | Effect |
|---|---|
| `PMJS_RENDER_HZ` | `30`, `60`, `120`, or `0` (as fast as possible, no vsync). Default: 60 on screens up to 60 Hz, otherwise once per screen refresh |
| `PMJS_UNCAPPED=1` | Draw as fast as possible |
| `PMJS_SWAP_INTERVAL` | Vsync: `1` (default), `0`, `-1` (adaptive) or `auto` |
| `PMJS_CATCHUP_MODE` | After a slow frame, catch up `smooth`ly or in a `burst` |
| `PMJS_WINDOW_SIZE` | Window size, e.g. `1280x720` |
| `PMJS_PRESENT_SCALE` | `fit` (default) or `integer` (whole multiples only, sharp pixels) |
| `PMJS_PRESENT_FILTER` | Scaling filter: `nearest`, `linear` or `sharp` |
| `PMJS_EXIT_HOTKEY` | Controller button that quits the game, or `none` |

The game's logic always runs at 60 updates a second, as in NW.js, whatever the drawing rate.

### Memory and loading

| Variable | Effect |
|---|---|
| `PMJS_IMAGE_CACHE_IDLE=SECONDS` | Drop images unused for that long (they reload when needed). Stock MV keeps them until its cache is full |
| `PMJS_DEFER_IMAGES` | `1`: always decode images later; `0`: never. Default: only during bursts of loading |
| `PMJS_PREPARED_FRAME_CACHE_BYTES` | Size of the prepared frame cache (default 32 MiB) |
| `PMJS_PALETTE_IMAGES` | `0`: draw few-colour images as ordinary textures (more GPU memory, faster on software rendering); `1`: from palettes. Default: palettes, except on software rendering |

### Matching NW.js exactly

| Variable | Effect |
|---|---|
| `PMJS_PICTURE_NATIVE_TINT=0` | Tint MV pictures on the CPU, as NW.js does, instead of on the GPU. Exact, but slow if a picture is re-tinted every frame |
| `PMJS_DISABLE_OPT=id,...` | Turn off named optimisations (`PMJS_OPT_DIAGNOSTICS=1` lists them) |
| `PMJS_TILE_NEAREST_SHADER=0`, `PMJS_FILTER_BOUNDS=0` | Renderer switches, for comparing output |

### Diagnostics

| Variable | Effect |
|---|---|
| `PMJS_OPT_DIAGNOSTICS=1` | List each optimisation and whether it was used |
| `PMJS_BOOT_DIAGNOSTICS=1` | Also time each step of starting up |
| `PMJS_GRAPHICS_DIAGNOSTICS=1`, `PMJS_AUDIO_DIAGNOSTICS=1` | Graphics or audio diagnostics |
| `PMJS_EVENT_DIAGNOSTICS=1` | Report events that stall the game |
| `PMJS_COMPAT_VERBOSE=1` | Log browser features the game uses that PMJS doesn't have |
| `PMJS_STRICT_COMPAT=1` | Stop at the first one |
| `PMJS_REQUIRE_HARDWARE_GL=1` | Refuse to run on software rendering |
| `PMJS_NODE` | The Node.js binary to use (default `node`) |

## EasyWolf (WOLF RPG Editor)

F2 in the game opens its settings; these are for what must be set before it starts.

| Variable | Effect |
|---|---|
| `EASYWOLF_RENDERER` | `auto` (default), `wgpu` (GPU only) or `software` |
| `EASYWOLF_GPU_POWER` | With two GPUs: `low` (default, integrated) or `high` |
| `EASYWOLF_SCALE_FILTER` | How pictures and windows are enlarged: `auto` (default) keeps sharp pixels at whole multiples of the game's size and smooths them at any other, as PMJS; `nearest` never smooths; `linear` always does. The map keeps its pixels. A filter chosen in F2 (Display, Texture Filter) comes first |
| `EASYWOLF_SHARP_TEXT` | `on` (default): text is drawn at the window's resolution. `off`: at the game's, then enlarged (a little less CPU and about 40 MB less memory) |
| `EASYWOLF_INTEGER_SCALE` | `on`: whole multiples only, sharp pixels |
| `EASYWOLF_PRESENT_MODE` | `auto-vsync` (default), `mailbox`, `immediate`, ... |
| `EASYWOLF_HOST_LOCALE` | The Windows language the game sees: `ja` (default) or `en` |
| `EASYWOLF_SOUNDFONT` | A `.sf2` file for MIDI music. Default: one in the game folder, the system's, or a small built-in one |
| `EASYWOLF_GAME_PASSPHRASE` | The passphrase of a game packed with one, in hex |
