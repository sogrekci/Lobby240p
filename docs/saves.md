# Saves

**Covers:** `system/saveStore.js` (server), `system/js/savesClient.js`
(shared client), `system/js/playerSaves.js` and `system/js/batterySaves.js`
(player page),
`system/js/saveViews.js` (launcher), the save parts of
`system/js/playerHost.js` and `system/js/emulatorAdapter.js`.
**Related:** [server-and-api.md](server-and-api.md) (the `/api/saves`
endpoints), [emulatorjs.md](emulatorjs.md) (the adapter).

## Two kinds of saves

- **Save states:** a snapshot of the whole emulated machine, taken at any
  moment. Lobby240p stores them on disk under `saves/`, with a screenshot.
- **Save files (SRAM):** what the game itself saves (battery memory, memory
  cards). EmulatorJS keeps them in the browser's storage, by core and ROM
  file name (`/data/saves/<core>/<ROM name>.srm`), in one store for all
  games. Lobby240p adds **Export Save File** to disk (a backup that
  survives clearing the browser) and **Import Save File** from disk.

Why on disk: EmulatorJS's own states live in browser storage, which is tied
to one browser, can be evicted, and cannot be backed up or seen. Files under
`saves/` belong to the user and move with the project folder.

## Storage layout

One folder per game:

```
saves/<system id>/<ROM file name>--<8 hex>/
├── index.json               system, ROM path, name, states[], savs[],
│                            battery[]
├── states/<id>.state.gz     gzip-compressed EmulatorJS state
├── states/<id>.png|jpg|webp screenshot (optional)
├── sav/<id>.sav             exported save file
└── battery/<id>.<n>.sav     the game's own save, copied by itself
```

- The 8 hex digits are the start of SHA-256(`system id` NUL `raw ROM path`),
  so two games with the same file name never share a folder. The readable
  part is the ROM file name made safe for every file system (unsafe
  characters replaced, at most 60 characters, no leading or trailing dots
  or spaces).
- A renamed or moved ROM starts a new folder; the old one is left alone until
  the user joins the two ([below](#a-renamed-game)).
- Ids: `autosave`, or `<13-digit milliseconds>-<4 hex>`; times come from the
  server clock and strictly increase within a server process. A battery
  copy's time is also later than every copy's before it, so a clock set back
  does not change their order.
- A state entry: `id`, `kind`, `savedAt`, `bytes`, `screenshot` (type or
  null) and, when the player knew them, `ejsVersion` and `core`, and `cheats` ([below](#cheats-and-saves)) (see
  [Compatibility of states](#compatibility-of-states)).
- `index.json` has `version: 1`. A damaged or unknown index answers 409 and
  is **never overwritten**; the user can inspect or remove it.

Invariants:

- Files are written before the index and removed after it, so the index
  never lists a missing file (a crash can leave at most an unlisted file).
- Operations on one game are serialized.
- A state or save file is accepted only for a game whose ROM exists in the
  library.
- Limits: a state body of 96 MB (+ 4 MB screenshot), a save file of 16 MB,
  64 MB per stored file (the `saves` area limit of `dataStore.js`).

## Kinds and rotation

- **manual** states: made from EmulatorJS's Save State or SAVE & EXIT. Only
  the newest `saves.keepStates` (default 10, 1–50) are kept; the oldest is
  removed.
- **autosave:** a single slot, replaced each time; made on exit when
  `player.autosaveOnExit` is on. It does not count toward `keepStates`.
- **Save files:** the newest 5 exports are kept.
- **Battery copies:** the newest 5, one per time the game was played.

## In the game

`playerSaves.js` connects EmulatorJS's documented menu hooks to the store:

| EmulatorJS menu | Hook | Lobby240p |
|---|---|---|
| Save State | `EJS_onSaveState` | stores a manual state with a screenshot; a toast confirms |
| Load State | `EJS_onLoadState` | opens the LOAD STATE overlay |
| Export Save File | `EJS_onSaveSave` | stores the save file under `sav/` |
| Import Save File | `EJS_onLoadSave` | loads the newest exported file into the core |

The **LOAD STATE overlay** lists the game's states newest first with
screenshot, kind and time. Arrows / D-pad choose, Enter / A loads, Delete /
Backspace / X twice deletes, Esc / B or CLOSE closes; a click on a state
loads it. The game is paused while it is open. It works the same in the in-page player and in a popup.

Everything that needs EmulatorJS internals goes through
`emulatorAdapter.js` (reading and loading a state, the screenshot, pause,
the frame counter, writing a save file into the core's file system). Each
is feature-detected: when a capability is missing, the feature built on it
is hidden (for example SAVE & EXIT) or reports that it is unavailable. See
[emulatorjs.md](emulatorjs.md).

EmulatorJS 4.2.3 hands `EJS_onSaveState` an undefined screenshot, so the
adapter takes its own (`takeScreenshot`).

## Exit with saving

The pause menu (see [player.md](player.md#the-pause-menu)) offers
SAVE & EXIT when states work for the core and `player.autosaveOnExit` is
off; with it on, EXIT updates the autosave and SAVE & EXIT is not shown
(Phase 7.5c: two save items were one too many). Before saving, the
emulator is resumed: some cores (PSP) write a state only between frames.
If saving fails the menu offers EXIT without saving or RESUME.

### The game's own saves on exit

EmulatorJS 4.2.3 writes the core's battery memory to the browser's storage
every 5 minutes and when its page is left. Two things are done for it since
1.0.1 (found 2026-12-13 with SNES Zelda):

- **EXIT and SAVE & EXIT**, in the page and in the popup, first store it
  (`storeSaveFiles` in the adapter; the menu says SAVING…, for 3 s at most).
  Removing the in-page player's frame is not "leaving the page", so before
  this, what the game saved since the last 5 minutes was lost.
- **Closing the popup window or the page, or reloading it:** EmulatorJS
  saves, then unmounts `/data/saves`; its write to the storage runs after
  that, found an empty folder and deleted the saves of **every** game. The
  folder now stays mounted (`keepSavesMounted`), so that write stores them.

When the saves could not be stored (an arcade game whose program fails as it
is closed, or no answer in time), the player says so: the page in its status
line once the game has closed, the popup before it closes; EXIT again leaves.

A crash or a killed browser still loses what was saved since the last write.
Checked in Chrome and Firefox 157: both exits, the popup's EXIT, its closed window and a
reload, with another game's save in the store. Safari: tried by the
maintainer (2026-12-13).

## Battery saves on disk

Since 1.1 `batterySaves.js` copies the game's own save between the browser's
storage and `saves/…/battery/`, always on, without a setting. It covers the
cores with one save file, which `getSaveFilePath()` names (what each core
writes is in [decisions.md](decisions.md#battery-saves-on-disk)), [arcade](#arcade-scores) and [PSP](#psp-saves).

**A copy** is an entry of the index's `battery` list: `id`, `savedAt` and
`files` (`name` under `/data/saves/`, `bytes`), and `usedAt` once the user
went back to it. The list's first entry is the one in use: the latest
`usedAt` or `savedAt`. An index from before 1.1 has no such list, which
reads as empty.

**While the game runs** its save is compared once a minute, and on exit. A
changed one is copied: the first change of a play makes a copy, later ones
replace it. One per change would be useless: some NES games use their
battery memory as work memory, so it changes all the time. A replacement is
written as a new entry with its own id and files; the index then names it,
and only after that the old files go. A full disk or a crash half-way leaves
the copy before whole.

**No save is kept twice.** A save that one of the copies holds already (a
state brought it back) makes no new copy, which would push the oldest out:
the server answers with that copy (`existing`), gives it a `usedAt`, so the
game goes on from it, and leaves the play's own copy as it is for what
comes next.

**Before the game starts** (`beforeStart` in the adapter holds EmulatorJS's
`startGame`, since the core loads the save there), the newest copy is
compared with the browser's file:

| The browser has | Result |
|---|---|
| no save, or blank memory (all 00 or all FF) | the disk's is put in place |
| the same | nothing to do |
| a save that follows the newest copy | the browser's is used and copied: into that copy when the last play here made it (it was closed before its last minute was copied), else as a new one |
| another save, newer by its time | the browser's is used and copied as a new one |
| another save, older | it is kept as an older copy, and the disk's is put in place |
| the save of another game whose ROM has the same name | it goes to **that** game's copies (unless they have it), also when that game is not in the library now (its drive is out), then the disk's is put in place |

**The notes.** Which copy a browser's file follows is noted in its
`localStorage` (`lobby240p.battery.<file>`):

| Field | Meaning |
|---|---|
| `game`, `id`, `used` | whose file it is, the copy it follows and that copy's `usedAt` then |
| `own` | the last play here made that copy; every start ends it, so a play never replaces the copy of one before it |
| `time`, `sum` | the file's time and a checksum of its contents when the note was written |
| `before` | the note that this one replaced as a game started |

A file follows the newest copy when the note names that copy, no other choice
was made in IN-GAME SAVES since (`used`), and the file is not older than
`time`. Both times are the browser's, so a computer's clock that was set
back before does not matter, and a browser that crashed before it stored its
last minutes does not put its old file over the copy that has them. The notes
go together with the browser's saves; without them the times decide.

**As the game starts** its files become its own: a new note is written before
the game can change them, also for a game without a copy and when the start
could not be compared. Until they change (the same `sum`), the note in
`before` counts. So a game that only borrowed another's file (the same ROM
name) leaves the other's save the other's, and what it saves itself never
goes into the other's copies.

**A save that is not on disk yet** (every game's at the first start with 1.1,
which has no copy to compare with) is read then and copied at once, dated as
the browser has it. If that fails it is held and tried again before every
later copy. No state is loaded before it is on disk, since an old state
would take the only save away: CONTINUE then says NOT CONTINUED and the game
runs on from its own save; in the LOAD STATE list choosing the same state
again loads it all the same (another state, or the list opened again, is
asked about anew). The same holds after a start that could not be compared.

**Going back to an older copy:** IN-GAME SAVES in the GAME MENU lists the
copies by the time they were saved; choosing one twice
(`/api/saves/battery/use`) gives it a `usedAt`, which puts it first. At the
next start every browser save from before that moment counts as older, also
one that follows the chosen copy: it is kept as a copy if the disk does not
have it, and the chosen one is put in place. Playing on from it makes a new
copy. While a game is open the choice is refused, since that game would save
over it. Checked in Chrome with Galaga (2026-12-13): the older score was on
the screen although the browser had a newer one. The maintainer tried it
in Chrome and Safari with Zelda: A Link to the Past and a Pokémon game (the
same day): it works. Not tried in Firefox.

**When something fails,** the game goes on and a message says once that the
save could not be copied; it is tried again every minute and on exit. When it
still fails then, the player stays open and asks (NOT STORED,
[player.md](player.md#the-pause-menu)): what the browser held at the start may
be nowhere else. A copy without an answer for 20 s is given up and tried
again. Another game's save that the browser still held (the same ROM name) is
copied beside this game's, so it holds up nothing here, and the messages name
that game: THE SAVE OF ANOTHER GAME (ZELDA) MAY NOT BE STORED. If the start could not be compared
(an error, or no answer within 5 s), the game starts with the browser's save.
What the browser held then goes to disk first, compared with the copies there
are by then, and the play makes a copy of its own: no copy is replaced
unseen. The start's own requests are given up, and an answer that comes later
changes nothing: the server looks whether the connection is still open before
it writes the files and again before the index names them. Exit waits at most
3 s for the copy.

### Cheats and saves

Once a cheat was on, that play counts as one with cheats until it ends, also
when the cheat is off again (1.2; `wasCheated` in the adapter). Codes and
options switched on in EmulatorJS's own menu count too.

- **Save states** made from then on have `cheats: true` in the index: a yellow
  CHEATS on the card, `· CHEATS` in the LOAD STATE list. A play that goes on
  from such a state counts as well, so the mark is passed on.
- **Arcade scores** of such a play are not written, neither to the browser nor
  to disk: its game is not unloaded on exit, which is when the core would
  write them. The scores and the board's settings from before it stay. So a
  score made before the cheat was switched on goes too.
- **The game's own saves** (battery memory) get no mark and are copied as
  ever: nothing in them tells it afterwards.

### Arcade scores

The arcade core (fbneo) keeps three kinds of files in
`FinalBurn Neo/fbneo/`: `<game>.hi` (scores), `.nv` and `.fs` (the board's
memory: settings, Neo Geo scores). They are one save, copied together.

- **`hiscore.dat`** tells the core where a game has its scores in memory. The
  player fetches it (`/api/hiscore.dat`) and writes it to `/fbneo/` before
  the game starts. The user's own goes first (`games/bios/hiscore.dat`, then
  `games/bios/fbneo/hiscore.dat`), else MAME's from `system/data/` (its
  licence: [third-party-notices.md](legal/third-party-notices.md)).
- **The core writes the files only when its game is unloaded,** and
  EmulatorJS 4.2.3 has no command for that. `closeArcadeGame` starts the
  core's program again without a game (`Module.callMain([])`), which unloads
  the old one in about 0.05 s whatever its size; giving it the same game
  again took 0.55 s for a large one, and a missing file made EmulatorJS's own
  exit fail. It runs on exit and when the window closes or reloads, once per
  game (the page's two adapters share the note), after which the game is
  gone: when the scores could not be stored then, the menu offers EXIT
  without RESUME. An EmulatorJS without `callMain` counts as scores
  not stored.
- **Before the game starts** every file beside the copy's is read, so a score
  file the copy does not have is kept in another copy and taken out.
- So nothing is written while the game runs: a crash loses the new scores.
- Checked in Chrome (2026-12-13): Galaga, Donkey Kong, Metal Slug, KOF '99;
  a score changed on disk was on Galaga's screen in an emptied browser.

### PSP saves

All PSP games share `PPSSPP/PSP/SAVEDATA/`, a folder per save slot whose name
begins with the game's code (`ULUS10225Settings/`, with `PARAM.SFO`, the data
and pictures). All slots of the running game are one copy.

- **The game's codes:** the one on its disc (`ULUS-10225`, read from the
  ISO's volume descriptor at 0x8373), those in the copies on disk, and any
  code whose folder has changed since the game started, against a list of the
  files and their times made then (not by the clock). The last is for
  compressed discs (CSO, CHD), whose code is not read: their saves from
  before the first copy are copied once the game saves again.
- The core writes the files when the game saves; nothing has to be closed.
- A copy put in place also removes the game's slots it does not have; they
  are in another copy. Other games' slots are never touched.
- A copy can hold 512 files and 64 MB. Its list of names goes in the
  request's body, not in the address.
- Checked in Chrome (2026-12-13) with Puzzle Quest: a new hero was copied on
  exit (6 files) and was there again in an emptied browser. CSO and CHD were
  not tried.

**Known limits of the copies**

- Two games whose ROMs have the same name inside their ZIPs share one file in
  the browser. Each has its own copies on disk, but a game without any starts
  with the other's save, as before. If the browser then crashes before it
  stored the new game's first save, the other's old one can end up among the
  new game's copies too (and, with the clock set back as well, in the place
  of its newest one).
- A save state contains the in-game save of its time: CONTINUE after going
  back to an older copy brings the state's back. The section says so.
- A save made with another core has another name: the copy is not found by
  the new core, and stays on disk.
- The same game open in two windows at once: the last one to save wins.

## A renamed game

A renamed or moved ROM has a save folder of its own. `saveStore.join` (1.2)
brings the saves of the old one into it, when the user joins the two
([library.md](library.md#joining-a-lost-game)).

- **Every save comes over.** Two autosaves: the newer stays the autosave, the
  older becomes a state like those made by hand. A joined game may then have
  more saves than are kept; they all stay, and each new one replaces the oldest.
- **The game's own save in use** is the old game's, also when the file has a
  newer one: a game started once under its new name has often written an empty
  save there. Its copy gets a `usedAt`; the other stays in the GAME MENU.
- **Order:** the files are written and read back, then the index names them,
  then the old files go. After a failure both folders are whole, and the same
  call goes on; saves that came over are known by their id. Files that are not
  Lobby240p's stay in the old folder.
- **The index** keeps the old names in `joined` (`[[systemId, romPath], …]`)
  and marks battery copies from there as `moved`.
- **The game's own save** is named after the ROM's file, which may be renamed
  too. Before the game starts, the player gives a `moved` copy the name of
  the ROM it loaded (`renamedSaveFile`); not for arcade and PSP, whose saves
  are not named after the file. A browser's save noted for a game in `joined`
  is this game's own.
- **Known limit:** what the browser alone had under a ROM's old file name (the
  last minute before a crash) is not found under the new one.

## In the launcher: CONTINUE, the save picker and the GAME MENU

- **▶ CONTINUE** (next to PLAY; the two share the picture column's width)
  appears when the selected game has a state and starts from the newest
  compatible one (manual or autosave); without a compatible one, from the
  newest of all, with a badge on CONTINUE naming what made it (see
  below).
- **▼** next to it, L or the gamepad's R2 open the **save picker**: a screen
  over the game panel, with the game's states
  as cards in three columns. The GAME MENU's SAVES section shows the same
  cards (see [launcher.md](launcher.md#the-game-menu)).
- On the cards: arrows / D-pad choose, Enter / A (or a second click) starts
  from the state, Del / Backspace / X (or ✕ DELETE) deletes it after a
  second press; moving cancels the first press. L / R2 / Esc / B close the
  picker; deleting the last state closes it too. The cards and their
  actions (`renderSaveCards` in `saveViews.js`) are shared by both screens.
- The buttons refresh on every selection, so they are current after the
  player closes. A slower answer for a previous selection is dropped;
  closing a screen restarts only the preview, not the list.

**Starting from a state:** the launcher passes `state=<id>` to the player.
EmulatorJS's own `EJS_loadStateURL` loads 10 ms after the game starts,
before the first frame, and PSP ignores a state that early (measured
2026-09-22: a load at frame 12 works). So `continueFrom` downloads the
state while the game boots and loads it through the adapter once the core
has run 30 frames (or 1 s after start when there is no frame counter). In
Safari frames only run after PRESS START. If the game does not run within
2 minutes, or the state cannot be read, the game simply starts from the
beginning, with a message. (The download itself has no time limit: it comes
from this computer.) Because the
player does the loading, this works in popup mode too.

### Known limits of rotation and the autosave

Checked in the code review (2026-12-11) and left as they are, being edge
cases (see [code-review.md](code-review.md)):

- An autosave is written before its screenshot and the index: if one of
  those writes fails (a full disk), the new state is in the slot but the
  index still shows the previous one's time and version.
- `saves.keepStates` is read when the game starts: lowered before and
  raised during a game, the lower value still applies to that game's
  saves.
- The same game in two places (two tabs, or a tab and a popup) can show a
  save list that another place has since changed; deleting the autosave
  from an old list deletes the current one.
- Save State chosen in EmulatorJS's menu right before SAVE & EXIT: the
  older save may reach the disk last and be listed as the newer. The limit
  on saves kept still applies, so with `saves.keepStates` at 1 the SAVE &
  EXIT save is then the one removed.
- CLOSE (or Esc / B) in the LOAD STATE list while a chosen state is still
  being read closes the list, but the state loads when it arrives.
- A game's save folder name ends in 8 hex digits of a hash of its path;
  two games of one system with the same file name whose hashes share them
  would share a folder.

## Compatibility of states

A state is the memory image of one core build: a state made with another
EmulatorJS version, or another core, often does not load (the game then
starts from the beginning). So each state records what made it:

- the player sends the EmulatorJS version it runs (`ejs`) and the core
  that runs (`core`, from `getCore()` through the adapter, which respects a
  core chosen in EmulatorJS's own menu); the store keeps them in the index
  entry as `ejsVersion` and `core` (validated: a 4.x version, a core name);
- states saved before this count as the reference version (4.2.3), with an
  unknown core that is not held against them.

The launcher compares each state with what launching the game would run
now (`launchRuntimeFor`: the game's `emulatorjs.version` and the core it
runs, the one chosen with `emulatorjs.core` or that version's default for
the system; `saveCompatibility` in `saveViews.js`):

- **CONTINUE** starts from the newest *compatible* state; when there is
  none it offers the newest state of all (Phase 7.7b; until then it was
  hidden), with a yellow badge naming the version (`4.2.2`), or the core
  when only that differs (`NESTOPIA`), and the warning below when it
  starts;
- the save lists show `4.2.3 / snes9x` on every state and mark the others
  with ⚠;
- starting from an incompatible state is allowed (it may still work) but a
  message says what made it and what runs now.

Save files (SRAM) are the game's own format and move between versions and
cores freely; they record nothing.
