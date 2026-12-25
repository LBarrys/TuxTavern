# Cheat menu

Press **F8** in any game to open it, and F8 again to close it. It is drawn inside the game with the
game's own window style, so it works in every engine and needs no browser.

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

## Every game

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

## What is kept

Cheat settings that should last (god mode, no clip, speeds, no random battles, locks) are stored in the save, on the player, and come back when you load it. They use the same names as rpgm, so saves made
with rpgm keep theirs. Numbers you set (gold, items, levels) are simply part of the game state.

Kept in the game's own storage (MV/MZ), apart from its saves: quick save slots, pinned options, saved
teleport spots and where the menu was left. The message history lasts until the game is closed.
