# Saves

[User guide](README.md) › Saves

Lobby240p keeps save states on disk, in the `saves/` folder beside
`games/`. They survive clearing the browser's data and move with the
Lobby240p folder.

## Saving in a game

- The EmulatorJS menu's **Save State** (move the mouse over the game to
  show its bar) saves the game with a screenshot; "STATE SAVED" confirms it.
- The pause menu's **SAVE & EXIT** saves and returns to the launcher.
- With **Autosave on exit** (SETTINGS → SAVES, for all games, one system or
  one game) leaving a game always saves it to its autosave slot.

Up to 10 saves are kept per game (SETTINGS → SAVES → Save states kept,
1 to 50); the oldest is removed when a new one would be one too many. The
autosave is an extra slot, replaced each time.

## Continuing

![A game's saves](img/saves.webp)

- **CONTINUE** (Space, gamepad L2) starts the selected game from its newest
  save, manual or autosave.
- **▼** beside it (hold Space, or L; gamepad: hold L2) shows all the game's
  saves as cards, newest first, with their screenshot and time. Start from
  any of them, or delete one (Delete or X, twice).
- The GAME MENU's SAVES section (G) shows them too.
- In a game, the EmulatorJS menu's **Load State** opens the same list over
  the game.

Each save notes the EmulatorJS version and core that made it. A save made
by another one is marked ⚠: it may not load, because emulator cores cannot
always read each other's states. CONTINUE skips such saves.

Saves made on [another device](devices.md) at home are in the same list; deleting
them is done on the computer.

## Battery saves

Many games save on their own (in-game save points, high scores): in the
cartridge's battery memory or on a memory card. Lobby240p copies these saves
into `saves/` by itself, when you leave the game and once a minute while you
play, if they have changed. There is nothing to press.

- Start the game in another browser, or after clearing the browser's data,
  and its save is put back.
- If the browser and the folder have different saves, the newer one is used;
  the other is kept as an older copy. The newest five copies are kept, one
  for each time you played.
- If you close the popup window or the browser without leaving the game, the
  last minute may not be in the folder yet. The browser has it, and it is
  copied the next time you start the game.

To go back to an older copy, open the game's GAME MENU (G) → **IN-GAME
SAVES** and choose it twice. The game starts with it the next time, and the
one used until then stays in the list. Start with PLAY: CONTINUE and the save
states bring back the in-game save of their own time.

**Arcade high scores** are kept the same way, with the settings a machine
remembers. They are written when you leave the game, not while you play.
Lobby240p knows where most games keep their scores from MAME's `hiscore.dat`;
to use another version of that file, put it into `games/bios/`. Loading an
older save state brings back the scores of that time.

**PSP games:** all save slots of a game are copied together, so going back to
an older copy brings back all of them as they were.

In the EmulatorJS menu, **Export Save File** keeps an extra copy by hand (the
newest five), and **Import Save File** loads the newest of those back.

## Saves and cheats

Once a [cheat](playing.md#cheats) was on, that play counts as one with cheats
until you leave the game:

- its save states are marked **CHEATS**, and so is every one you make after
  going on from such a save;
- its arcade high scores are not kept; the ones from before stay;
- the game's own saves (battery saves) are copied as always and get **no**
  mark: nothing in them tells it afterwards.

## The saves folder

Each game has a folder in `saves/<system>/`, named after its file. If you
rename or move a game's file, its saves stay in the old folder and the game
starts a new one, until you join the two in SETTINGS → GAMES NOT FOUND
([Renamed and moved games](library.md#renamed-and-moved-games)). Back up `saves/` if your saves matter to you; `saves/README.md`
describes the folder in detail.
