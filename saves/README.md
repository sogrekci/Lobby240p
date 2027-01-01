# saves/

Lobby240p keeps save states and the games' own saves here, so they survive
clearing browser data. One folder per game:

```text
saves/<system>/<ROM file name>--<8 hex>/
  index.json                 list of saves (system, ROM path, name, times)
  states/<id>.state.gz       save state, gzip-compressed
  states/<id>.png            its screenshot (when available)
  states/autosave.state.gz   the autosave slot (player.autosaveOnExit)
  sav/<id>.sav               save files from EmulatorJS "Export Save File"
  battery/<id>.<n>.sav       the game's own saves (in-game save points)
```

The 8 hex characters identify the game by system and ROM path, so two games
with the same file name never share a folder. If you rename or move a ROM,
its saves stay in the old folder and the game starts a new one, until you join
the two in SETTINGS → GAMES NOT FOUND.

`battery/` holds what the games save by themselves, copied automatically: one
copy per time a game was played, the newest five. `index.json` gives each
copy's time and the files' names in EmulatorJS.

Everything in this folder except this README is ignored by git. Back it up
if your saves matter to you.
