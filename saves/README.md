# saves/

Lobby240p keeps save states and exported save files here, so they survive
clearing browser data. One folder per game:

```text
saves/<system>/<ROM file name>--<8 hex>/
  index.json                 list of saves (system, ROM path, name, times)
  states/<id>.state.gz       save state, gzip-compressed
  states/<id>.png            its screenshot (when available)
  states/autosave.state.gz   the autosave slot (player.autosaveOnExit)
  sav/<id>.sav               save files from EmulatorJS "Export Save File"
```

The 8 hex characters identify the game by system and ROM path, so two games
with the same file name never share a folder. If you rename or move a ROM,
its saves stay in the old folder and the game starts a new one.

EmulatorJS's own in-game battery saves (SRAM) still live in browser storage;
use Export Save File to keep a copy here.

Everything in this folder except this README is ignored by git. Back it up
if your saves matter to you.
