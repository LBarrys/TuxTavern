# Cheat menu

Press **F8** in any game to open it, and F8 again to close it. It is drawn inside the game, so it works
in every engine and needs no browser.

Turn it off for a game with `tt --no-cheat GAME`.

## Keys

| Key | Effect |
|---|---|
| Up / Down | Choose a row |
| Left / Right | Change a number or a setting |
| Shift + Left / Right | Change ten times as fast |
| Enter | Toggle, run, or open a page |
| Enter on a number, then digits | Type the value: Enter sets it, Esc cancels, Backspace deletes, `-` makes it negative. The row's limits still apply (gold not below 0, volume up to 100, item counts up to 99) |
| L | Lock or unlock the highlighted value, or pin a game option (MV/MZ) |
| Typing, on a list's Search row | Narrow the list by name, or find an exact value |
| Escape | Back, or close (on the main page) |

The menu opens again on the page and row where you left it, also after the game is restarted (MV/MZ;
in XP/VX/VX Ace until the game is closed).

## XP, VX, VX Ace, MV and MZ

| Row | Effect |
|---|---|
| God mode (per party member) | HP and MP stay full, skills cost nothing, and the member can't be knocked out |
| Level (per party member) | Set the level |
| Gold | Set the party's gold |
| No clip | Walk through walls and events |
| No random battles | Random encounters stop |
| Move speed | Walk faster (0 is the game's own speed) |
| Game speed | The whole game at ×0.5 to ×4 |
| Heal party | Full HP and MP, states removed |
| Win battle / Escape battle | End the current battle |
| Save / Load | Open the save screen (from the map) or the load screen |
| Items, Weapons, Armor | Set how many of each you have |
| Switches, Variables | Set the game's switches and variables by name |
| Recent changes | The switches, variables and self switches the game just changed, newest first, with the value from before: see what a choice did, or change it back. Ones that never rest (clocks) come last |
| Teleport | Jump to any map and position |

## More in MV and MZ

| Page or row | Effect |
|---|---|
| Locks (press L on Gold, an item, a switch or a variable) | The value stays put: the game can't change it, and you still can from the menu. The row says `(locked)` |
| Party > a member | God mode, level, EXP, HP, MP, TP, class and each stat; Heal |
| Party > a member > Skills, States | Teach or forget skills; add or remove states |
| Enemies (in battle) | Each enemy's HP, MP and stats; defeat one |
| Start a battle | Fight any troop, from the map. You can escape, and losing doesn't end the game |
| Quick save | Five slots of their own, apart from the game's save slots. Save and load on the map while you can move: not during an event, a message or a map change |
| Game options | Always dash, command remember, touch UI (MZ) and the volumes. Press L to pin one: it is set back to your value each time the game starts |
| Message history | The last 300 messages, newest first, with the speaker (MZ). Enter shows a whole message |

## WOLF RPG Editor

WOLF games have no common party, gold or battles: each keeps its own in variables and a database. The
menu works on those.

| Row | Effect |
|---|---|
| Walk through walls | Walk through walls and events |
| Game speed | The whole game at ×0.5 to ×4 |
| Recent changes | What changed since the menu was last closed, with the value from before |
| Variables, Strings | By the names the game's maker gave them. Strings are shown, not changed |
| Database | The game's changeable database: a type, a row (a character, an item), its fields |
| Find a value | All of them, to search by name or exact value |
| Teleport | Any map, near its middle |

To set your gold: search **Find a value** for the amount you have. If several rows match, close the
menu, spend some, and look at **Recent changes**. The amount on screen follows when the game redraws it.
L then locks a number, such as HP, until the game is closed.

Changing numbers you don't know can break a game's story: [save backups](Running-games.md#save-backups)
help.

## Names in English

For games whose items, switches, variables or maps are named in another language. Only the menu changes:
the game's own text and your saves stay as they are.

1. Be online, open the menu and choose **Translate names to English (Google)**, the last row. It is there
   only when the game has such names.
2. Wait for "Names translated". A thousand names take a few seconds.

| | |
|---|---|
| What is sent | The names the menu lists, to Google Translate, and only when you choose the row. Nothing from your saves, such as a name you typed |
| Kept in | `~/.local/share/tuxtavern/names/GAME.tsv`: each name, a tab, its English. Used from then on, also offline |
| A wrong translation | Correct it in that file and start the game again. Delete the line to have it translated again |
| After a game update | The row comes back if there are new names |
| Search | Finds the English names |
| `--sandbox` | Can't translate, having no network, but shows what was translated without it |

To use another translator, such as one that works offline, set `TUXTAVERN_TRANSLATE` to a command. It gets
the names on its input, one a line, and must write the English of each, in the same order:

```sh
TUXTAVERN_TRANSLATE="my-translator --from ja --to en" tt GAME
```

## What is kept

Cheat settings that should last (god mode, no clip, speeds, no random battles, locks) are stored in the save, on the player, and come back when you load it. They use the same names as rpgm, so saves made
with rpgm keep theirs. Numbers you set (gold, items, levels) are simply part of the game state.

Kept in the game's own storage (MV/MZ), apart from its saves: quick save slots, pinned options, saved
teleport spots and where the menu was left. The message history lasts until the game is closed.
