# Modding and fixes

You can change a game without editing its files.

## Your own scripts

Put them in the game's folder (for a packed `.exe`, the folder the `.exe` is in):

| File | Engines | When it runs |
|---|---|---|
| `*.tuxtavern.js` | MV/MZ | After the game's plugins, before the title screen |
| `*.tuxtavern.rb` | XP/VX/VX Ace | Before the game's `Main` script |

They run in the game's own context, so they can change any game function. For example, a
`always-dash.tuxtavern.js` with

```js
Game_Map.prototype.isDashDisabled = function() { return false; };
```

lets you run on every map, even where the game turns running off. Several files run in name order.

To see what you are changing in an XP/VX/VX Ace game, `TUXTAVERN_DUMP_SCRIPTS=DIR tt GAME` writes
its scripts to `DIR`, both as the game wrote them and as they run after TuxTavern's changes.

## Leaving things out

- `TUXTAVERN_SKIP=name,...`: plugins (MV/MZ) or scripts (XP/VX/VX Ace) the game should not load.
- `TUXTAVERN_RGSS_SKIP=name,...`: TuxTavern's own shims in `lib/rgss/` (XP/VX/VX Ace).

## Mods that replace files

Some MV/MZ mods ship replacement files under another name. `TUXTAVERN_OVERRIDES` tells TuxTavern to
read them instead:

```
TUXTAVERN_OVERRIDES=data:.json=.pack
```

reads `data/X.pack` instead of `data/X.json` wherever it exists. Put the line in `tuxtavern.env` to
keep it for that game.

Mods installed the usual way, by copying files into `www/` or adding plugins to `plugins.js`, work as
on Windows. Karryn's Prison's `www/mods/` folder works as in the game's own launcher.

## Editing saves

```sh
tt --edit-save path/to/save/file1.rpgsave
```

opens the save as JSON in `$EDITOR` (MV/MZ `.rpgsave` and `.rmmzsave`, XP/VX/VX Ace `.rxdata`,
`.rvdata` and `.rvdata2`, and WOLF `.sav`). When the editor closes, it is written back in the game's own format.
The original is kept beside it as `.bak`; the game trusts whatever the save holds.

A WOLF save shows its variables, strings and database by number and name. Change the values, not the
names. It needs EasyWolf and the save in its game's folder.

## How TuxTavern changes games

- **MV/MZ**: games run unchanged. PMJS speeds up some well-known plugins with adapters it applies
  only when a plugin's code matches exactly what it expects; anything else runs as written.
  `PMJS_OPT_DIAGNOSTICS=1` lists them.
- **XP/VX/VX Ace**: the shims in `lib/rgss/` stand in for Windows calls (`Win32API`, INI files,
  message boxes, keyboard polling) and smooth over Ruby version differences. They are loaded before
  the game's scripts and only add to them.
