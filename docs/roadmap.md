# Roadmap

**Covers:** what comes next: how releases are numbered, the plan for 1.1.x
and for 1.2 to 1.4, unscheduled ideas and what is out of scope.
**Related:** [decisions.md](decisions.md) (what was decided and done
before), [maintenance.md](maintenance.md) (way of working, releases).

This is the working plan, written after the release of v1.0.0 (2026-12-12);
1.2 is next since v1.1.0 (2026-12-20).
Finished work moves to [decisions.md](decisions.md); its behaviour is
documented in the subsystem documents.

## Working agreement

- Releases are built in order, and the topics of a release one at a time.
- Every topic begins with a design discussion: *what* we build, *how* and
  *why*. Open questions are answered before implementation starts, and the
  answers are recorded here. What is written below is the starting point of
  that discussion, not its result.
- **Anything that changes the look is shown as a mockup first** and may be
  dropped after it (maintainer, 2026-12-13). Those items are marked
  **(mockup)**.
- Items marked **(verify)** depend on third-party behaviour (mostly
  EmulatorJS, browsers and operating systems) that must be confirmed
  before code relies on it.
- When a topic is complete: its boxes are ticked, its decisions move to
  [decisions.md](decisions.md), its behaviour is documented in `docs/`,
  user-facing changes go to the guide, the README and `CHANGELOG.md`.
- Testing: a smoke test in the in-app browser at the end of every topic; a
  small probe page in 2–3 browsers *before* a topic whose design depends
  on browser behaviour; [testing.md](testing.md)'s checks for what changed
  before a release.

**Legend:** `[ ]` not started · `[~]` in progress · `[x]` done

## Release plan

| Version | What it means | Contents |
|---|---|---|
| **1.1.x** | Fixes only | Bugs users report |
| **1.2** | New features; existing settings and saves keep working | Genres, game recognition and cheats |
| **1.3** | the same | Playing together in the home network |
| **1.4** | the same | Local scraping and gamelist editing |
| **2.0.0** | A change that breaks existing settings, saves or folders | None planned |

Why multiplayer is no longer 2.0.0, and why each big piece is a release of
its own: [decisions.md](decisions.md#the-roadmap-after-v100-2026-12-13).

Branches are named after the release and the topic (`1.2-genres`).
How a 1.1.x fix is released while 1.2 is being built is in
[maintenance.md](maintenance.md#releases).

---

## 1.1.x — Fixes

Bugs, as they are found. **1.1.0** was released on 2026-12-20; its plan, and
1.0.1's, are in
[decisions.md](decisions.md#101-and-11-the-plans-as-they-were-written-2026-12-13--2026-12-20).

Not tried yet:

- [ ] **(verify)** The first start on Windows 11, also where Smart App Control
  is on (that Unblock is enough).
- [ ] **(verify)** The one-click update on Windows; the first real one is from
  1.1.0 to the release after it ([testing.md](testing.md#one-click-update)).

## 1.2 — Genres, game recognition and cheats

Its parts rest on knowing which game a file is.

The code of all its topics is in `main` (2027-01-01). Left before the release:
[the live round](testing.md#the-live-round-of-12), which gathers the **(verify)**
items below.

### Genre collections

Planned 2026-12-05. Cards such as Fighting, Beat'em Up or Shoot'em Up across
every system, a "2+ Players" card, and a LIST genre filter with one set of
names. Gamelists cannot be the source: many libraries have none, and
scrapers name genres differently (the maintainer's ScreenScraper lists write
one genre three ways). The source is libretro-database (CC BY-SA 4.0):
`metadat/genre/` (CRC → one of about 25 genres, the same names on every
system) and `metadat/maxusers/` (players). Its limits: no sub-genres (Tennis
is Sports), and no genre files for PlayStation or arcade.

**Agreed** (maintainer, 2027-01-01)

- **Two sources.** libretro's data first; where it has no genre (arcade and
  PlayStation always), the gamelist's own genre, matched by keyword. Where
  both have one, the data wins, except where it says Action and the gamelist
  something narrower (changed 2027-01-01, once measured: the data calls Sonic
  and Street Fighter II Action). The game panel keeps the gamelist's own
  words and is filled from the data when they are missing. An arcade game
  without a gamelist has no genre.
- **One genre per game**, the most specific one.
- **Recognition in the server**, shared by the three topics of 1.2. In this
  order: the No-Intro file name (the file is not opened), the CRC stored in
  the zip, the CRC of the file itself (NES without its header). Disc images
  and `.7z` by name only. It gives the No-Intro name, CRC, size, genre and
  players. A file that a cloud folder has not downloaded is never opened
  **(verify** how Windows shows one**)**.
- The **No-Intro names** come with the data now, so that its format is
  settled once and Cheats finds them ready.
- Results are cached in `runtime/`. The fingerprints of *Games that were
  renamed* must outlive it, so that topic keeps them in `settings/`.
- **When:** in the background when a system's list first opens; with the
  genre cards on, every system in turn.
- **Cards:** about 12 main genres and 2+ PLAYERS; the other genres are in
  the LIST filter only. The list is fixed once the data is seen. One setting
  shows them all, **off by default** (13 more cards in the carousel); the
  filter always works.
- **Logos** on the cards, the theme's own, and a GENRES heading below
  COLLECTIONS in ALL SYSTEMS (chosen from the mockup, 2027-01-01).

Measured on the maintainer's library: the CRCs stored in 13,029 console zips
are read in 1.7 s; unpacking all 2,742 NES games takes 2.7 s. Its gamelists
write genres in 650 ways; 7,451 of 7,521 arcade games have one.

**Steps**

- [x] (a) **Data** (2027-01-01): `tools/build-game-data.js` turns libretro's
  files (78, about 18 MB, from a fixed commit) into `system/data/games/`: 23
  systems, 2.9 MB, about 0.8 MB compressed; see
  [library.md](library.md#game-data).
  - Tried with the maintainer's 13,964 console games: 98% recognised, 97%
    with a genre; 5,361 for two or more players.
  - NES: the genre files know only the CRCs of dumps with a header, and the
    library's headers differ. The No-Intro names join the two; the CRC
    without the header finds the game.
  - PSP genres come by serial, which a disc image's name does not give: the
    4 PSP games here were found by title only.
  - For the card list: Platform 2,304, Action 2,268, Sports 1,978, RPG 1,082,
    Racing 709, Strategy 687, Puzzle 654, Adventure 628, Shoot'em Up 453,
    Shooter 442, Board 401, Beat'em Up 336, Fighting 278, Simulation 278;
    the other 14 have under 200 each. Arcade is not in these numbers.
- [x] (b) **Recognition** (2027-01-01): `system/gameRecognition.js` and
  `POST /api/recognize`; see [library.md](library.md#which-game-a-file-is).
  Also without the header of FDS games and of SNES copiers. The cache keeps
  the files' CRCs, not the results.
  - Titles are compared loosely too, for the genre alone (2027-01-01): in the
    maintainer's whole archive, by file names only, about 89% of the console
    games have a genre without opening a file (DS left out: the source has
    genres for 3% of its games).
  - **(verify)** a OneDrive file that is not downloaded, on Windows.
- [x] (c) **Genres** (2027-01-01): the names and the gamelist keywords
  (`genres.js`), the LIST filter and the panel (`gameFacts.js`); see
  [library.md](library.md#genres). With arcade, for the card list: Platform
  3,987, Sports 2,626, Shoot'em Up 2,214, Fighting 1,533, Beat'em Up 1,240,
  Puzzle 1,193, RPG 1,173, Shooter 1,108, Racing 1,051, Action 1,019,
  Adventure 771, Strategy 722; then Board 496 and Simulation 284.
- [x] (d) **(mockup)**, then the cards and their setting.
  - [x] The cards (2027-01-01); see
    [library.md](library.md#collection-cards). With the maintainer's 21,490
    games the numbers of all 13 are there in 1 s.
  - [x] **(mockup)** The setting's row in SETTINGS → COLLECTIONS, and a 2+
    PLAYERS logo (the theme's said only PLAYERS).
- [ ] (e) The rest.
  - [x] LIBRARY HEALTH, GENRES (2027-01-01): how many games have a genre, how
    many console games are recognised (by name or CRC, not by title), and
    only the systems where most games have no genre (chosen from the mockup).
  - [x] Guide, README, CHANGELOG.
  - [x] Safari and a gamepad (maintainer, 2027-01-01).

About the size of 1.0's library work (Phase 7.2). The maintainer's library
(11 gamelists, about 21,500 games) is a local test bed only: nothing from it
is published.

### Games that were renamed

A renamed or moved file is a new game today: its Favorite, history,
collections and saves stay under the old name.

**Agreed** (maintainer, 2027-01-01)

- **Fingerprints** of the games with something to lose: a save, a Favorite, a
  history, a place in a collection or settings of their own. Size and CRC; of
  a disc image, a `.7z` and a file over 64 MB only the two ends are read.
- **Finding:** by the fingerprint first, then by the name, under every folder
  name of the same system (`segaMD` is `megadrive`). A match by name alone is
  offered and says so. Of several files that match, all are shown. A game on a
  drive that is not plugged in is not lost.
- **Joining:** the user confirms each game; there is no "all at once". If the
  new name has a history too, plays and times are added up and every save is
  kept. The old save folder goes once the new one is written and checked.
- A game without a match stays in the list; nothing deletes it.
- **Arcade:** the core knows a game by its zip's name, so only a changed folder
  is offered there, not a changed file name.
- LIBRARY HEALTH lists them as **GAMES NOT FOUND**.

Measured (2027-01-01): of about 21,500 files 34 share their fingerprint with
another; the ones looked at are copies of a game and arcade sets that are the
same. All are read in under 1 s. Of the maintainer's 104 games with a history
22 are gone, and 4 of 15 save folders.

**Steps**

- [x] (a) **Fingerprints** (2027-01-01): `system/gameFingerprints.js`, in
  `settings/fingerprints.json`; see [library.md](library.md#fingerprints).
  The maintainer's 104 games take 0.6 s the first time, 3 ms after that.
- [x] (b) **Finding** (2027-01-01): `system/lostGames.js`, `GET
  /api/lost-games`; see [library.md](library.md#games-not-found). With the
  large library 417 of 417 console games given another name are found by their
  content (2.2 s, 0.3 s the second time). Of the maintainer's 22 games 7 have
  a match, by name only. Two more are `mame` games that are in `arcade` now:
  two systems with a core each, so not offered.
- [x] (c) **Joining** (2027-01-01): `system/joinGame.js`, `POST
  /api/lost-games/join`; see [library.md](library.md#joining-a-lost-game) and
  [saves.md](saves.md#a-renamed-game). In a copy of the maintainer's data all
  7 games with a match were joined: plays, times, Favorites and every save file
  stayed the same. Tried in Safari (maintainer, 2027-01-01): a game that saves by itself,
  played, its unzipped ROM renamed, joined and played again.
- [x] (d) **The screen** (2027-01-01): `system/js/lostGamesView.js`, a section
  of its own in SETTINGS after LIBRARY HEALTH, there only while a game is lost
  (mockup approved: `system/mockups/games-not-found.html`); LIBRARY HEALTH
  counts them and names it. See [settings.md](settings.md#the-settings-screen).
- [x] (e) **Guide, CHANGELOG, tries** (2027-01-01): in a copy of the
  maintainer's data with the large library, in the built-in browser by
  keyboard: the list (22 games), a game with three files, one joined (18
  plays), the next save accepted. Safari and a gamepad:
  done (maintainer).

### Cheats

Wished for 2026-12-13, researched and agreed 2026-12-19 (maintainer): cheats
that come as ready files, switched on by name with a gamepad. Everything
found is written here, so the research is not repeated. It comes after the
recognition above, which also gives a game its No-Intro name, the name the
cheat files use.

**Agreed**

- Lobby240p ships no cheat files, neither in the package nor in this
  repository (why: *Sources* below).
- **INSTALL CHEATS** downloads them from where they are published to the
  user's own computer, only when the user chooses it, as EmulatorJS is
  installed. RetroArch does the same (Online Updater → Update Cheats).
- **CHEATS FOLDER** uses a folder the user already has, read where it is and
  never written, with the folder browser of LIBRARY FOLDERS.
- **CHEATS in the pause menu** lists the game's cheats by name; each is
  switched on or off with the gamepad, the keyboard or the mouse. No row for
  a game without cheats, or on a system whose core takes none.
- Cheats are **off at every start**. A save made while one was on is marked
  CHEATS on its card.
- Typing codes in stays with EmulatorJS's own menu.

**Sources** (looked at on 2026-12-19)

| | Consoles | Arcade |
|---|---|---|
| Where | `libretro/libretro-database`, folder `cht/` | `finalburnneo/FBNeo-cheats`, folder `cheats/` |
| Files | about 28,700 `.cht` in a folder per system, 188 MB | 3,422: an `.ini` per game and a few `.dat`, 33 MB |
| Download | `https://buildbot.libretro.com/assets/frontend/cheats.zip`, 39 MB, built that day; the repository itself is over 900 MB | `https://github.com/finalburnneo/FBNeo-cheats/archive/master.zip` (the link in its README); GitHub gives no size, the repository is about 8 MB |
| Licence | CC BY-SA 4.0 for the whole repository; its README says the codes are "collected from any available source on the web", so their authors are unknown | **none stated**, so nobody but its authors may pass it on |
| Changes | daily | a few times a year |

- What is in them, looked at on 2027-01-01: `cheats.zip` has 28,707 `.cht` in 51
  folders with libretro's names, one level deep. Since 2026-12-29 the arcade
  repository has MAME's `cheat.7z` in place of the `.ini` files, so the
  address above no longer gives any: INSTALL CHEATS takes the last commit that
  had them (`c72c882`, 2026-10-20, 3,418 `.ini`, 5.3 MB).
- It is rebuilt all the time, so it cannot be checked against a fixed
  SHA-256 as EmulatorJS is. The files are treated as untrusted text: only
  `.cht` and `.ini`, limits on size and number, no path outside the folder,
  nothing ever run.
- The `.dat` files (`cheat.dat`, `wayder_cheat.dat`: MAME up to 0.126;
  `cheatnes.dat`, `cheatsnes.dat`) are collections for older programs: not
  needed beside the `.ini` files.
- A RetroArch user's archive some months old was compared by git blob SHA:
  92% of its 28,296 console files and 3,412 of its 3,417 arcade files are
  the published ones, byte for byte. Such a folder works as CHEATS FOLDER.

**The files**

- `.cht` (consoles): `cheats = N`, then `cheatN_desc`, `cheatN_code`,
  `cheatN_enable`. Values stand with or without quotes. `+` joins the parts
  of one cheat. A `cheatN_desc` without a code is a heading.
- Not usable, to be left out: codes with placeholders to fill in (`??`,
  `XX`, `YY`; at most 3% on a system, but 17% on PlayStation) and RetroArch's own
  memory cheats (`cheatN_handler = "1"` with `cheatN_address`; all 267 of
  Atari 5200, the `(Rumbles)` files, few elsewhere).
- Code forms seen: SNES `7E0DBE63`, Game Genie `14B4-6F07`; NES
  `0007FA04`, `07FA:09`, `SXIOPO`; Mega Drive `FFFE20:00C8`, `SATA-DJTJ`;
  Game Boy and Color `010915DA`, `21C-53E-4C1`; GBA `000071C3+000A+…`;
  Master System `00D2-4609`, `004-64A-3BE`; PlayStation `800B8B94+FFFF`;
  DS `94000130+FCF70000+…`; PSP `_L 0x200CD51C 0x24A50000`.
- Names: `<No-Intro name>.cht`, often with the device after it: `(Game
  Genie)`, `(Action Replay)`, `(GameShark)`, `(Game Buster)`, `(Code
  Breaker)`, `(Xploder)`, or `(Rumbles)`, `(diff)`. One game can have
  several files. PSP: `Title [US] [ULUS-10279].cht`.
- Folders: `Nintendo - Super Nintendo Entertainment System`, `Sega - Mega
  Drive - Genesis`, `Sega - Master System - Mark III`, `Sega - Game Gear`,
  `Nintendo - Nintendo Entertainment System`, `Nintendo - Game Boy`,
  `… Color`, `… Advance`, `Nintendo - Nintendo DS`, `Sony - PlayStation`,
  `Sony - PlayStation Portable`, `Atari - 2600`, `Atari - 5200`. `FBNeo -
  Arcade Games` (71 files) holds memory cheats: the `.ini` files serve the
  arcade.
- Large ones exist: 645,000 cheats for DS alone (100 MB), and single files
  with thousands (the longest: SNES 10,185, Game Boy Color 8,035, PSP 6,604,
  DS 5,667). Most have under 300. Files are read one game at a time, never
  all at once, and the list needs a search or a limit.
- `.ini` (arcade), named after the ROM (`dinou.ini`): `cheat "Infinite
  Lives PL1"`, `default 0`, then the choices (`0 "Disabled"`, `1 "Enabled",
  0, 0xFF84E9, 0x09`). Some cheats have more than two choices. `cheat " "`
  is a separator. A few files `include` another one, which must be given to
  the core too.

**How many games match** (the maintainer's full sets, a test bed only)

| System | Games | Same file name | Same title only |
|---|---|---|---|
| Mega Drive | 1,730 | 59% | 82% |
| Master System | 556 | 53% | 80% |
| NES | 2,742 | 45% | 70% |
| Game Boy | 1,613 | 41% | 58% |
| Game Gear | 820 | 36% | 87% |
| SNES | 3,469 | 34% | 60% |
| Game Boy Color | 1,429 | 29% | 47% |
| Game Boy Advance | 908 | 0% (a set named `(U) [!]`) | 44% |
| Arcade | 7,521 | 37% (2,779, by ROM name) | – |

"Same file name" ignores the device at the end. Codes differ between regions
and revisions, so a file is used by itself only when the name is the same
(or the recognition gives it); with the title alone the user chooses the
version from a list.

With the recognition (2027-01-01; 13,865 console games, by file names only):
38% have a cheat file of the same name, 3% more by the recognised name (Game
Boy Advance 15%), 23% by the title alone, 36% none. A title has 2 versions in
the median on most systems, 8 at most.

**How EmulatorJS takes them** (4.2.3; 4.2.0 and 4.2.2 have the same names)

- Consoles: `EJS_emulator.cheats` is a list of `{ desc, code, checked }`;
  `updateCheatUI()` calls `gameManager.resetCheat()` and then
  `gameManager.setCheat(index, checked, code)` for each. It works while the
  game runs. `EJS_cheats = [[desc, code], …]` gives the list at the start.
- EmulatorJS stores the list, with what was on, in the browser
  (`localStorage`, `ejs-<id>-<system>-<name>-settings`) and switches it on
  again at the next start. OFF AT EVERY START must clear that for our
  entries and leave the codes the user typed there.
- It says that some cheats need a restart to be switched off.
- Arcade: the file goes to `/fbneo/cheats/<rom>.ini` in the emulator's file
  system before the game starts, at the same moment and place as
  `hiscore.dat` (`writeHiscoreDat` in `emulatorAdapter.js`). The core then
  lists each cheat among `gameManager.getCoreOptions()`, one per line:
  `fbneo-cheat-15-dinou-Infinite_Energy_PL1|0 - Disabled; 0 - Disabled|1 - Enabled`.
  The key is the part before the first `|`; the value is a whole choice:
  `gameManager.setVariable('fbneo-cheat-15-dinou-Infinite_Energy_PL1', '1 - Enabled')`.
  It works while the game runs. The key with `|0 - Disabled` left on does
  nothing, without an error.

**Tried with real games** (4.2.3, headless Chrome)

| System (core) | Result |
|---|---|
| SNES (snes9x) | works: Super Mario World, `7E0DBE62` while playing and `14B4-6F07` before the start, both 99 lives |
| NES (fceumm) | works: Super Mario Bros., `07FA:09` stops the last digit of the time |
| Mega Drive (genesis_plus_gx) | works: Sonic 2, `FFFE20:00C8` gives 200 rings, shown when the next ring is taken |
| Arcade (fbneo) | works: Cadillacs and Dinosaurs (`dinou`), Infinite Energy; the same scene without it lost half the energy |

A screen that shows a number only when it changes hides a working cheat: put
the code in before the game starts, or compare with a run without it.

**Every system, by the game's memory** (2027-01-01; 4.2.3, headless Chrome)

A surer way than looking at the screen: the same code is switched on with two
values, and the save state is searched for a place that follows both. Then the
cheat is switched off, a state from before it is loaded, and the place must
keep its old value.

| System (core) | Code that works | Off without a restart | Still on after loading a state |
|---|---|---|---|
| SNES (snes9x) | `7E0DBE37` | yes | yes |
| NES (fceumm) | `07FA:37`; not `07FA37` | yes | yes |
| Mega Drive (genesis_plus_gx) | `FFFE20:0037` | yes | yes |
| Game Gear (genesis_plus_gx) | `00D2-4037`, `D240:37` | yes | yes |
| Game Boy (gambatte) | `013715DA`; Game Genie `371-BBF-F7E` | yes | yes |
| Game Boy Color (gambatte) | `0137C5C1`; **not** `9037C5C1`, `9137C5C1` | yes | yes |
| Game Boy Advance (mgba) | `33001C76+0037` | yes | yes |
| PlayStation (pcsx_rearmed) | `800B8B94+3737` | yes | yes |
| DS (melonds) | `022C45A4+37373737`, also with a `94…` condition | yes | **no** |
| PSP (ppsspp) | `_L 0x20227834 0x37373737`, several lines too | yes | **no** |
| Nintendo 64 (mupen64plus_next) | `8033B21E 0037`, `8033B21E+0037`, several parts too | yes | yes |
| Saturn (yabause) | `160886A8 3737`, `160886A83737`; **not** `160886A8+3737` | yes | yes |
| PC Engine (mednafen_pce) | **none**: `1F0DB4:37` and ten other forms, also from the start | – | – |
| Master System (smsplus) | **none**: `00D2-4637`, `00D24637`, `D246:37` | – | – |
| Master System (genesis_plus_gx) | `00D2-4637`, `D246:37` | yes | yes |

- "Off" stops the writing; the last value stays until the game changes it.
- **DS and PSP** lose the cheats when a state is loaded. Calling
  `updateCheatUI()` again brings them back, so the adapter does that after
  every loaded state.
- **Game Genie on Game Boy** needs the hyphens: `371+BBF+F7E`, as some files
  have it (114 codes), does nothing; the parser writes the hyphens. (The tries
  of 2026-12-19 saw no effect on Game Boy: one code was of this form, and the
  other changes a number that is only drawn again when it changes.)
- **Game Boy Color** codes that begin with `9` do nothing: 1,583 of about
  9,300. The parser leaves them out.
- **Atari 2600 and 5200** are left out without a try: their files hold
  RetroArch's memory cheats, hardly a usable code.
- **Saturn** takes only the first part of a cheat. The parser joins address and
  value and gives each part as an entry of its own (tried: both work). About
  1,400 codes in its files: 957 of one part, 118 of several, 326 with other
  kinds of lines (conditions, master codes), which cannot be split and are left
  out.
- **PC Engine:** the core's function for cheats is empty
  (`retro_cheat_set` in EmulatorJS/beetle-pce-libretro), so no code can work.
- Headings are also written as cheats that do nothing (PSP: `____[>>>General
  Cheats<<<]____` with `_L 0x00000000 0x00000000`).
- **CHEATS is shown on:** SNES, NES, Mega Drive, Game Gear, Game Boy, Color and
  Advance, Nintendo 64, PlayStation, Saturn, DS, PSP and arcade. Other systems
  show none until one of their games was tried.
- **Known limits** (maintainer, 2027-01-01; for `guide/limitations.md` with the
  feature): no cheats on **Master System** and **PC Engine**, whose cores take
  none. Master System's other core (genesis_plus_gx) would, but is not taken for
  it: whether saves made so far would go on working is not known.

The scripts of these tries and of the comparison are kept on the
maintainer's machine only (`system/mockups/cheats-probe/`, not in git).

**Steps**

- [x] (a) **The other systems first** (2027-01-01): the table above.
- [x] (b) **Mockup** (2027-01-01, approved; `system/mockups/cheats.html`):
  - CHEATS under SHADER in the pause menu, `CHEATS: 2 ON` while some are on.
    The list takes the menu's place: ALL OFF, the cheats, OTHER VERSION….
  - PgUp/PgDn (L1/R1) go to the next heading, or ten rows on where there is
    none. Over 30 cheats there is a search, `/` or R2, with the on-screen
    keyboard for a gamepad.
  - Without a file of the same name WHICH VERSION? comes first.
  - Arcade cheats with more than two choices change with ←→.
  - A yellow CHEATS label on the picture of a save card.
  - SETTINGS → CHEATS after SAVES: CHEATS FOLDER and **one** INSTALL CHEATS
    that downloads the console and the arcade cheats (maintainer: not a row for
    each). Installed, it updates and removes both.
- [x] (c) **Reading** (2027-01-01): `system/cheatFiles.js`, one reader for
  `.cht` and one for the names in `.ini`, tested with files written for it. A
  code gets through only in a form its core takes; the rest is counted.
  - More forms tried by the game's memory: several parts joined with `+` on
    SNES, Mega Drive, Game Gear, Game Boy, Nintendo 64 and PlayStation; NES
    `0007FA37` too, its parts given one by one. Mega Drive `FFFE200037` does
    nothing, so it becomes `FFFE20:0037`.
  - Run on the maintainer's files, usable: NES 43,000, SNES 67,000, Mega Drive
    37,000, Game Gear 7,100, Game Boy 16,000 and Color 6,800, Advance 6,800,
    Nintendo 64 213,000, PlayStation 17,000, Saturn 1,100, PSP 77,000, arcade
    62,000 (9,600 with more than two choices). Left out: values to fill in,
    memory cheats, encrypted PlayStation and Xploder codes. The slowest file
    takes 22 ms.
- [x] (d) **CHEATS FOLDER** (2027-01-01): the setting `cheats.folder`, SETTINGS
  → CHEATS, `system/cheatLibrary.js` and `GET /api/cheats`
  ([library.md](library.md#the-cheats-folder)). On the maintainer's folder:
  18,558 console games and versions and 3,413 arcade games, looked through in
  0.1 s, one game's cheats in 20 ms at most. INSTALL CHEATS comes into the same
  section with (g).
- [x] (e) **In the player** (2027-01-01): `system/js/playerCheats.js` and the
  adapter's two ways ([player.md](player.md#cheats)).
  - Tried in headless Chrome with real keys: Super Mario All-Stars + World,
    Super Mario Bros., Adventure Island (also with a pretended gamepad), Sonic
    Rush, Maverick Hunter X and Cadillacs and Dinosaurs. All were off at the
    next start; on SNES, DS and PSP a code was in the game's memory, also
    after a state was loaded.
  - Safari and a real gamepad: done (maintainer, 2027-01-01): the held direction, L1/R1, R2.
- [x] (f) **Saves** (2027-01-01): the CHEATS mark on save states, and no
  arcade scores from a play with a cheat
  ([saves.md](saves.md#cheats-and-saves)). Tried in headless Chrome: on Super
  Mario All-Stars + World the mark came and was passed on by CONTINUE;
  Cadillacs and Dinosaurs wrote nothing after a cheat, its copy on disk
  stayed, and the next play without one wrote again.
- [x] (g) **INSTALL CHEATS** (2027-01-01): one row for both downloads, with
  progress, cancel, update and remove (`system/cheatInstaller.js`, `cheatsView.js`;
  [library.md](library.md#installed-cheats)). The arcade cheats come from a
  fixed commit (maintainer, 2027-01-01), so no new ones arrive, and their
  contents are checked with a SHA-256. Tried in headless Chrome with the real
  files: cancelled, installed in 19 s (19,633 console games and versions, 3,418
  arcade games), cheats of Super Mario World, Adventure Island and Cadillacs
  and Dinosaurs read without a CHEATS FOLDER, one switched on in the last,
  removed.
- [x] (h) **LIBRARY HEALTH** (2027-01-01): how many games have cheats, in two
  lines (mockup approved: `system/mockups/cheats-health.html`), counted by the
  files' names ([library.md](library.md#installed-cheats)). Guide, README and
  CHANGELOG. Tried in headless Chrome on the maintainer's library.
  - Safari: done (maintainer, 2027-01-01); since then UPDATE downloads only
    newer files. A real gamepad: done.

**Decided at the start** (maintainer, 2027-01-01)

- Arcade scores made with a cheat on are not written to disk.
- Battery saves get no mark (they cannot be told apart afterwards); the guide
  says so.
- The CHEATS mark: once a cheat was on, every later save state of that session
  has it, and so has every one made after going on from a marked save.
- Cheats are in the pause menu only, not in the GAME MENU. No RESTART THE GAME
  (dropped 2027-01-01): every code tried works without it, and no file says
  which cheat would need it.
- The version the user chose for a title match is kept as a setting of the
  game. Which cheats were on is not kept.
- With both a CHEATS FOLDER and installed cheats, the user's folder wins.
- The installed ZIPs stay ZIPs: one game's file is read out of them, so that
  28,700 files are not written to disk.

### Attract mode (mockup)

Moved here from the unscheduled ideas (maintainer, 2026-12-20).

- [x] (2027-01-01, `system/js/attractMode.js`,
  [launcher.md](launcher.md#the-attract-mode)) After some time without input the launcher shows preview videos of
  random games, large, one after another, as an arcade does: a way to come
  across games one never scrolls to, with the videos the library already has.

**Decided** (maintainer, 2027-01-01)

- Enter, A or a click on the game goes to it in its system's list and does
  not start it: PLAY is one press more, so no game starts by accident. ← →
  show another game. Any other key, button or the mouse goes back to where
  the user was.
- It starts after 5 minutes without input. Setting: OFF, 2, 5 or 10 MIN.
- It ends by itself after 30 minutes, for the battery and the display's sleep.
- Games: the whole library, those with a video. A video that a cloud folder has
  not downloaded is left out: opening it would download it.
- Sound follows *Preview video sound*.
- Never while a game, a menu or a screen is open, during a download, in a hidden
  tab, or without videos. Nor while another window has the focus: the user is
  there, and sound would start behind their work.
- The look: the game's picture and facts at the left, the video at the right
  (mockup approved: `system/mockups/attract.html`).
- Tried in headless Chrome on the maintainer's library with real keys, the
  mouse and a pretended gamepad: it starts in 0.2 to 1.5 s.

The videos do not keep the display awake: in Safari on macOS, with the preview
sound off, it slept at the system's own time, 10 minutes (maintainer,
2027-01-01). Not tried with the sound on.
**Decided** (maintainer, 2027-01-01): it stays so, no Screen Wake Lock. Who has
not touched the computer for that long is probably not there, and the system's
own setting is respected.
Safari and a real gamepad: done (maintainer, 2027-01-01).

## 1.3 — Playing together

Planned with the maintainer on 2026-12-05 as Phase 8 (its 8.1–8.4 are
1.3a–1.3d here); the why is in
[decisions.md](decisions.md#phase-8-plan--multiplayer-2026-12-05).

**The goal:** family members play **the same game together**, co-op or
versus, each with their own controller and, where they want, **on their own
screen**, inside the home network. One computer runs the Lobby240p server
(the library, the saves); the games run in browsers, as today.

**The shape:** a game runs in **one** browser (the host) and the others
join it: first as controllers (1.3b), then as screens that show the host's
picture and sound (1.3c). One game means nothing can drift apart. The other
model, every player running their own copy of the game with the inputs
kept in step (EmulatorJS's own netplay), is an experiment beside it (1.3d).

**Not part of it:** players on the same computer with one pad each (works
since 1.0); an old phone as the server (Android only, through Termux, kept
on a charger; a documentation note at most); play over the internet (only
if it can be made safe, an open question).

Order: 1.3a → 1.3b → 1.3c; 1.3d after 1.3b, when the relay exists. The
secure context question needs no code and can be answered while 1.2 is
being built.

### 1.3a LAN access (opt-in)

Other devices on the home network (a laptop, an iPad) open the Lobby240p on
the server computer and play there, the game running on that device; the
saves land in the server's `saves/`, so a game started on the iPad
CONTINUEs on the computer. The base for 1.3b–1.3d.

- [ ] **The secure context question first (research, before any code).**
  `http://192.168.x.x` is not a secure context (`127.0.0.1` is), and a page
  that is not one loses things Lobby240p relies on: cross-origin isolation,
  so `SharedArrayBuffer` and with it threaded cores (PSP needs them; see
  [security.md](security.md) for the COOP/COEP headers); in some browsers
  the Gamepad API; possibly parts of WebRTC (1.3c). **Verify** in Chrome,
  Safari (macOS and iPadOS), Edge and Firefox what works over plain HTTP.
  Then choose: (a) plain HTTP, with the losses documented; (b) local HTTPS
  with a certificate Lobby240p makes for itself (Node has no built-in
  certificate maker: the `openssl` command where present, or a small DER
  writer with `node:crypto`; every device trusts it once); (c) another way
  the research finds.
- [ ] `server.lan` setting, **off by default**. When on, the server also
  binds to the LAN interface, and the screen shows the address and a QR
  code for it.
- [ ] **Pairing:** a short code shown on the server's screen; a paired
  device gets a token. Roles: player (browse, play, its saves) and admin
  (SETTINGS, LIBRARY HEALTH, installs); the server's own browser is always
  admin.
- [ ] The security boundary grows from loopback to the LAN: the Host and
  Origin checks, CSRF on every write, no LAN access to `/api` routes that
  change the system without the admin role, limits on request rates; a
  security review before release.
- [ ] A clear indicator on every screen while LAN access is on, and a way to
  turn it off from the server.
- [ ] **Touch devices:** EmulatorJS has its own on-screen gamepad for mobile
  devices; iPadOS Safari presents itself as a Mac, so it may not show.
  **Verify** and turn it on for touch screens if needed. Pause and exit
  need a touch way in (no Escape, no Select+Start): an on-screen button.
  A full touch layout for the launcher (scrolling the lists, the help bar)
  is a later, separate item.
- [ ] Performance on the devices that join: the 7.8 measurements, repeated
  on an iPad.
- [ ] **A marquee on a second screen** (small, last; maintainer, 2026-12-20):
  a page for an old phone or tablet that shows the `marquee` picture of the
  game being played, and the game's name where there is none. It only
  looks: no browsing, no input. No list of moves: gamelists have none.

### 1.3b Input from the network

Phones (or other computers) become controllers of a game running
elsewhere: the family plays on one screen, each with their own phone or
pad. The first half of 1.3c.

- [ ] A **WebSocket relay** in `server.js` with Node built-ins (the HTTP
  upgrade and RFC 6455 framing; no dependency). It only forwards messages
  between the devices of one session.
- [ ] **Sessions:** the host (the browser running the game) opens one; the
  screen shows a QR code and a code; a device joins and takes a free
  player slot (2–4; slot 1 is the host's own). Leaving frees the slot.
- [ ] A **controller page** (`/pad`): touch buttons in the running system's
  layout (D-pad, face buttons, Start/Select, shoulders where the system has
  them), big enough for thumbs, with vibration feedback where the phone
  allows it. A computer that joins can use its keyboard or gamepad instead.
- [ ] **On the host:** the player page takes the relayed input and gives it
  to EmulatorJS for that player (`gameManager.simulateInput`, through
  `emulatorAdapter.js`, the one place that touches EmulatorJS internals).
  A device that drops releases every button it held.
- [ ] Who may open the pause menu and leave the game: the host only, or
  every player (open question).
- [ ] Measure the delay from a phone press to the host (the performance
  readout can show it); home Wi-Fi is the target.

### 1.3c Screen streaming

Each player sees the game on their own screen. The game still runs once,
on the host; its picture and sound go to the others, their input comes
back through 1.3b.

- [ ] **Video:** the game canvas (`captureStream`) sent over WebRTC to each
  player that joined; the 1.3b relay carries the connection setup. Inside
  the LAN no outside server is needed (no STUN or TURN).
- [ ] **Sound:** EmulatorJS plays through Web Audio; the adapter routes its
  output into the stream as well.
- [ ] The host can be one player's own computer or a browser on the server
  computer that nobody looks at.
- [ ] A **watch page** for the players who join: the picture scaled to fit
  (pixel art kept sharp where the browser allows), input from the keyboard,
  a gamepad or touch buttons as in 1.3b.
- [ ] Where the shader is drawn: on the host (it travels compressed) or on
  each screen (sharper, but each screen needs WebGL) (open question). Video
  quality and bitrate as settings, if needed.
- [ ] Only the host's game saves; the players who join cannot save or load
  states.
- [ ] **Measure** the delay from a press to the picture on a joined screen
  (the target is 100 ms or less in the home network) with the systems of
  7.8, and the load on the host computer.

### 1.3d Netplay experiment (EmulatorJS's own netplay)

Every player runs their own copy of the game; only the inputs travel.
Sharper picture and little traffic, but the copies can drift apart.
**An experiment: it stays if it does better than 1.3c for some games, or it
is dropped.**

- [x] What EmulatorJS 4.2.3 does (read from its `emulator.min.js`,
  2026-12-05): a socket.io client connects to `config.netplayUrl` (by
  default `netplay.emulatorjs.org`, which Lobby240p never uses); the room
  owner keeps the game in step, sending its state when a player joins;
  another player's input is scheduled about 10 frames ahead (about
  170 ms); a player that falls behind pauses briefly. The menus for rooms
  are EmulatorJS's own.
- [ ] A **local relay** speaking the part of the socket.io protocol
  EmulatorJS uses (Engine.IO 4 / Socket.IO 5, with Node built-ins, on the
  1.3b WebSocket), tried first as a prototype outside the repository.
- [ ] Every player needs the same ROM (a hash check, as in Phase 6) and the
  same EmulatorJS version and core (Phase 4).
- [ ] **Measure** against 1.3c with the same games: the felt delay, how often
  and how soon the copies drift apart, per core.
- [ ] Decide with the maintainer: keep it as a choice per game or system,
  or drop it; record the per-core results in [emulatorjs.md](emulatorjs.md).

**Open questions:** the secure context answer (1.3a); who controls the pause
menu (1.3b); where the shader is drawn (1.3c); whether play over the internet
is ever in scope.

## 1.4 — Local scraping and gamelist editing

Planned 2026-12-05. It reuses the game recognition and the libretro data
of 1.2.

Media made from the user's own games instead of searched on the web, and
every gamelist field editable as in RetroPie and Batocera, **without writing
to `games/`** (the maintainer weighed writing into the library for ES
compatibility and kept it read-only; see
[decisions.md](decisions.md#v1x-plans-2026-12-05)). The plan:

- **An overlay in ES layout.** Edits and captured media live in a
  Lobby240p data area that mirrors `games/` in the Batocera/RetroPie
  layout (`<system>/gamelist.xml`, `<system>/media/images/`,
  `<system>/media/videos/`); the overlay stores only the changed fields
  and new entries. Lobby240p reads the library's gamelist and applies the
  overlay over it. Not `runtime/` (safe to delete, re-downloadable) and
  not `settings/`: a new data area, through `dataStore.js` (its name is an
  open question).
- **Gamelist editor** (an EDIT section in the GAME MENU): every field of
  an entry; the known ones with fitting inputs (rating as stars, stored
  0–1; the release date as a year or a full date, stored
  `YYYYMMDDT000000`; players "1-2"; hidden, kidgame on/off), unknown ones
  as plain text; a game without an entry gets one. A field the overlay
  changes is marked, with "back to the library's value". A gamepad edits
  through the on-screen keyboard, extended with lowercase and
  punctuation.
- **Screenshot capture:** the game runs muted at unlimited fast forward
  (`setFastForwardRatio(0)` in EmulatorJS 4.2.3), shots at several moments,
  the fullest one kept (not black, not one colour). A title shot for every
  game; arcade games reach their attract mode, so in-game shots there.
- **Video capture:** after a fast forward, a real-time recording with
  sound (EmulatorJS's `MediaRecorder` capture); about 15 s per game, so
  for chosen systems or games. ES and Batocera expect MP4; Chrome may only
  record WebM **(verify per browser)**.
- **Capture runs in an open tab** (a CAPTURE screen with a small muted
  game and a progress bar, left running overnight): browsers stop drawing
  in hidden or background tabs, and a headless browser would need a
  dependency.
- **Metadata from libretro-database:** genre, year, players, developer,
  publisher proposed per game; the user confirms before they enter the
  overlay. **Descriptions: undecided** (no open, local source; discuss
  again).
- **Export:** per system or all, a folder ready to copy into an ES-DE,
  Batocera or RetroPie library: the library's `gamelist.xml` with the
  overlay merged in (every unknown field and the order kept) and the new
  media, named the way that system's gamelist already names its media.
  After the user has copied it, a clean-up drops overlay entries the
  library now holds, so they do not hide later changes.

Open questions: the data area's name; how gamelist `favorite`,
`playcount` and `lastplayed` relate to Lobby240p's own Favorites and play
history; descriptions.

---

## Unscheduled future work

- **A computer player (maintainer, 2026-12-11; will be built).** It waits
  for the maintainer's other project; if that is ready before the next
  release starts, its place is decided then. A second
  player driven by the game's memory, like the maintainer's Python project
  for RetroArch: it inserts a coin and joins, then plays from a per-game
  profile (where the game keeps positions, health, the game state, and
  what to press in which situation). In Lobby240p it would run inside the
  player page, beside EmulatorJS: read the RAM every frame, decide, and
  press player 2's buttons through `simulateInput` (several at once, e.g.
  A+B specials; no network between them). Profiles are data (JSON:
  addresses, conditions, button sequences), never code that runs. The
  profiles come from the other project, ready by then.
  - [ ] **A probe first (research, no production code):** whether the
    EmulatorJS 4.2.3 cores expose their RAM to the page (libretro's
    `retro_get_memory_data` among the core's exports, read from the
    module's heap); then, for one arcade game (FBNeo) and one console
    game, whether the addresses the other project found in RetroArch show
    the same values here (RetroArch reads through the core's memory map,
    this would read the system RAM). Write access already exists (cheats).
  - [ ] Then the plan: the profile format, where profiles live (`settings/`
    or beside the games), how a game is matched to its profile, the coin
    and join sequence for arcade games, the performance cost per frame.
  - It needs none of 1.3's network.

- **Safari and a gamepad alone (research).** Safari starts sound in
  the player page only after a click or key there, and the cores wait for
  it, so a game needs one click or key on PRESS START (a known limitation
  of v1.0.0, decided 2026-10-04). If the cores could run before the sound
  starts (RetroArch's `audio_sync = false` is the candidate; EmulatorJS
  4.2.3 does not expose RetroArch settings except a core's own
  `retroarchOpts`, so this would touch its internals), a gamepad could
  start a game silently and the first click or key would add the sound.
  Needs a test per core in Safari. Before
  that, a quick check **(verify)**: whether Safari → Settings → Websites →
  Auto-Play, set to allow all for `127.0.0.1`, lets a gamepad start a game.
  If so, a note in the guide's browser notes is enough.

- **Running without installing Node.js (research).** A real hurdle for
  players who are not technical. A package with Node.js inside, per
  system, looks simpler than a single executable (which needs a build step
  and signing for a clean first start). Both mean larger packages and a new
  release for Node.js's own security fixes.

- **Two pads of the same model** have not been tried together (none at
  hand); a known limitation until then.

- **Scene cards (a strong candidate; maintainer, 2026-12-20).** A save state
  gets a name and is pinned: a favourite boss or level becomes a card that
  starts right there. A pinned state is not overwritten or pushed out by
  later saves, and playing from it leaves it as it was. Needs a mockup.
  Known limit: a state may not load in another EmulatorJS version or core.
  Not part of it: challenges that notice a win or take the time; they need
  the game's memory, which the probe of the computer player (above) looks
  into.

- **Extra media (only on request;** taken out of 1.2 by the maintainer,
  2027-01-01**).** The gamelist's `fanart`, `boxback`, `titleshot` and `manual`
  (PDF) in the GAME MENU. One picture and one video show a game well enough;
  few libraries have more (the maintainer's 21,478 entries have none), and a
  new tab with a PDF cannot be used with a gamepad. The manual is the one with
  a real use: Chrome shows a PDF with the `sandbox` header library files get
  (tried 2027-01-01), Safari is not tried. ES-DE keeps its media apart from the
  games (`~/ES-DE/downloaded_media/<system>/`), so it would need a setting of
  its own.

- **Background music** (or never).

- **EmulatorJS CDN.** In AUTO mode a runtime that is not installed loads
  from `cdn.emulatorjs.org` (versioned paths), and the runtime installer
  downloads from there. If the CDN disappears, only installed runtimes keep
  working. A spot check on 2026-09-23 found the CDN's 4.2.3 files
  (loader, emulator, fceumm, snes9x, a core report) identical to the pinned
  manifest. Options if it ever matters: install from the GitHub release
  archive (7-Zip, not readable with Node built-ins), or a mirror.
- **Offline install of versions Lobby240p has no manifest for.** The server
  could derive a manifest the way `tools/build-emulatorjs-manifest.js`
  does and hash what it downloads; such installs are trusted on first
  download (HTTPS), not reviewed, so label them UNVERIFIED. Pairs with
  CHECK FOR NEW VERSIONS.
- **CDN integrity check (low value; only on reports):** Library Health
  could compare a few CDN files of the chosen version with the pinned
  manifest on request; CDN mode cannot verify the cores EmulatorJS fetches
  itself.

- **Integer scale.** Prototyped 2026-09-23 around the console frames
  (since removed, 7.9) and not implemented: no visible difference on a
  Retina display, and it helps least on 1080p where it would matter.
  Revisit only on reports of shimmer or uneven scanlines on 1080p TVs; a new
  study would start from today's plain player (the page or fullscreen).
  The old study, measurements, algorithm and test list are in
  [lessons-and-studies.md](lessons-and-studies.md).

---

## Explicitly out of scope

- Built-in online scraping of metadata/media (a separate optional CLI tool
  may be considered later).
- Accounts, cloud sync, telemetry, social feeds, stores, ROM/BIOS downloads.
- RetroArch-scale configuration breadth.
- Electron/Tauri or any framework/bundler migration.
- Writing to library content (`games/`, or a library folder elsewhere)
  under any circumstances.
- Interface languages other than English.
- Bezels or frames around the game or the previews: the console frames were
  built and removed (Phase 7.9), and "no frames anywhere" was decided
  2026-12-05.
- Sliders for scanlines, curvature and the like: choosing a shader on the
  paused game covers most of it (maintainer, 2026-12-20).
- Translating a Japanese game's screen: it needs large models to download or
  an outside service that gets the picture, against local-first and zero
  dependencies (maintainer, 2026-12-20). A phone's translation app pointed at
  the paused game does it today.
