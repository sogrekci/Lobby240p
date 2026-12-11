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

## Battery saves

Many cartridge games save on their own (in-game save points, high scores):
that is the cartridge's battery memory. EmulatorJS keeps it in the
browser's storage, which clearing the browser's data deletes. To keep a
copy on disk:

- **Export Save File** in the EmulatorJS menu copies the battery save into
  `saves/` (the newest five are kept);
- **Import Save File** loads the newest copy back.

## The saves folder

Each game has a folder in `saves/<system>/`, named after its file. If you
rename or move a game's file, its saves stay in the old folder and the game
starts a new one. Back up `saves/` if your saves matter to you; `saves/README.md`
describes the folder in detail.
