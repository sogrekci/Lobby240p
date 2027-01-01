# Launcher

**Covers:** `system/index.html`, `system/js/appState.js`,
`system/js/gameFacts.js`, `system/js/systemView.js`, `system/js/gamePanel.js`,
`system/js/collectionCards.js`, `system/js/listView.js`, `system/js/virtualList.js`, `system/js/screenHost.js`, `system/js/gameMenu.js`,
`system/js/searchKeyboard.js`, `system/js/systemPicker.js`,
`system/js/launcher.js`, `system/js/input.js`, `system/js/gamepadNavigation.js`, `system/js/uiSounds.js`,
`system/js/helpBar.js`, `system/js/splash.js`, `system/js/deviceView.js`,
`system/js/crtVideoEffect.js`, `system/css/style.css`, `system/css/es.css`.
**Related:** [architecture.md](architecture.md) (script order),
[library.md](library.md), [settings.md](settings.md),
[player.md](player.md).

## Screen

```
┌──────────────────────┬──────────────────────────────────────┐
│  ◀  [system logo]  ▶ │  title ☆                             │
│  runtime, BIOS badge │                                      │
├──────────────────────┼──────────────────────────────────────┤
│  search      n GAMES │  ┌────────────────────────────────┐  │
│                      │  │ preview video or artwork (CRT) │  │
│                      │  └────────────────────────────────┘  │
│  game list           │  PLAY  CONTINUE ▼ │ description      │
│                      │  meta chips       │                  │
├──────────────────────┴──────────────────────────────────────┤
│  status line (messages with an optional action)             │
│  help bar (controls of the current screen)                  │
└─────────────────────────────────────────────────────────────┘
```

- The **carousel** (◀ ▶) steps through the systems that have games and
  then the collection cards (ALL GAMES, FAVORITES, LAST PLAYED, MOST
  PLAYED, and NEVER PLAYED and FORGOTTEN when turned on; see
  [library.md](library.md#collection-cards)), with wrap-around
  (`collections.position` puts the cards before the systems; see
  [settings.md](settings.md)). On a card each row names the
  game's system, and the BIOS and runtime badges name it too
  (`PSX · REQUIRED BIOS MISSING`). Each step rebuilds the carousel first,
  so a card that filled or emptied since (`collections.hideEmpty`) appears
  or is stepped over; a collections setting rebuilds it at once.
- The **sidebar** shows the card's logo with the arrows and the badges, the
  search box (case-insensitive substring of the name) and the game list. Its
  title, the number of games, stands in the search box at the right end and
  counts along while one types.
- **The two sides are level:** the logo's row and the title's are one height
  (`--head-height`, 12 % of the window, 84 to 120 px), and the search box and
  the picture start 12 px (`--head-gap`) below their line. The title's row
  never grows: a name too high for it is written smaller, in two steps
  (`fitGameTitle`).
- **The picture sets the widths** (1.1, `#app-view` in `es.css`). Its height
  (`--picture-height`) is what the window leaves beside a title of one line,
  PLAY and the meta chips, at most 600 px, up to 720 in a window higher than
  1200 (preview videos have 480 lines and get soft beyond that). The game
  panel is as wide as a 4:3 picture of that height (`--panel-width`), so the
  picture fills its area from edge to edge, and the sidebar takes the rest,
  at least 560 px (the panel at least 326, which PLAY and CONTINUE need, also
  in a very low window): 580 at 1440×900, 1028 at 1920×1080, 1508 at 2560×1440.
  The title's row is higher than one line, so in a laptop's window the
  picture is 7 to 8 % lower than 4:3, which a video fills unseen; the panel
  keeps its width, because the screens need it. The description takes the
  height that is left and scrolls. Known limit: a wide window lower than
  about 520 px has no room for it beside PLAY.
- Up to 1100 px wide the page is one column that scrolls: the sidebar, then
  the game panel.
- A **screen** (SETTINGS) covers the right column; see [Screens](#screens).
- The **game panel** shows the selected game with a ☆ / ★ after its title
  (Favorite), and ▶ PLAY alone or ▶ PLAY and ▶ CONTINUE ▼ side by side, as
  wide as the meta chips under them (see [saves.md](saves.md)). PLAY is disabled
  while the BIOS check is running or when the system has no core (see
  [bios.md](bios.md)).
- The **status line** shows messages; a message may carry one action
  (RETRY, SCAN FOLDER…); messages without an action disappear after 5 s.

## Screens

A screen is a full view over the right column (the game panel), managed by `screenHost.js`: SETTINGS
([settings.md](settings.md#the-settings-screen)), the GAME MENU (below)
and the empty library's demo question
([library.md](library.md#the-demo-library)).
So are the save picker ([saves.md](saves.md)) and the on-screen keyboard.
Beside a small picture a screen reaches over the dimmed list, to 670 px;
the keyboard does not, so its results stay in view. In a window of 1100 px or
less it is below the list, as wide as the window.

### The system picker

`systemPicker.js` (1.1): every system, under COLLECTIONS the cards and under
GENRES the genre cards (1.2), a tile each with its logo (its name without one) and its number of games, over
the whole window. The key B, the gamepad's B when there is no search to
clear, a click on the system logo and the help bar's ALL SYSTEMS open it on
the current system. ← → go through the tiles, ↑ ↓ to the nearest tile of the
next row (`tileInNextRow`); Enter, A or a click opens the system; B or Esc
closes. It holds what the carousel would show now (`buildCarousel`), so
hidden and empty cards are left out, whatever `collections.position` says
the collections and genres come last, and a folder that is not there reads NOT
CONNECTED. The numbers need every game list: a list read before has its
number at once, the others are read one after another
(`readSystemCounts`) until the picker closes, and stay in memory as any
list does. A list that cannot be read has no number. The library read again
(a drive plugged in, noticed after a step) closes the picker, whose tiles
are the old ones. The key that closed it may still be held: on the main
screen only the directions and the system keys repeat; Enter, Esc and the
letters need a press of their own (`LAUNCHER_REPEAT_KEYS`, input.js).

### The on-screen keyboard

R2 (or the help bar's SEARCH after gamepad input) opens a keyboard over the
game panel so a gamepad alone can search: letters, digits, `-`, `'`, `.`
and SPACE, DELETE, CLEAR, JUMP, DONE. The D-pad chooses a key (between rows of
different lengths the column keeps its place), A types it, X deletes, Y
adds a space, B / R2 / DONE close it and keep the text. The typed text
goes into the search box and the sidebar, which stays lit
(`liveSidebar`), filters as it changes. A physical keyboard types letters
and digits too; with a mouse, click the keys (or use the search box).
**JUMP** (JUMP ON) turns the letters and digits into the A–Z jump (see
[The list](#the-list-sort-filters-az-search)) until it is pressed again.

The same keyboard types a collection's name (`openNameKeyboard`): the text
stays in the keyboard, the last row is SPACE, DELETE, CLEAR, CANCEL, DONE,
Start or DONE accept (Enter too when typing on a physical keyboard), B /
Esc / R2 cancel, and a name that is taken keeps it open with a message.

### The GAME MENU

G opens it for the selected game and closes it again; O opens it on LIST
(and closes it from there). The header shows the box art, the name
with a clickable ☆ / ★ (F, or Y), and system · year · genre. Sections
(PgUp / PgDn, L1 / R1, or a click):

- **SAVES** (first when the game has saves): save cards with the
  screenshot, AUTOSAVE / SAVE, the time and what made the state
  (`4.2.3 / snes9x`, ⚠ when it may not load; see
  [saves.md](saves.md#compatibility-of-states)). Arrows move through the
  grid, Enter / A (or a second click) closes the menu and starts from the
  save, Del / X (or ✕ DELETE) deletes after a second press.
- **IN-GAME SAVES**: the copies of what the game saves itself, by time, the
  one in use first; Enter / A (or a click) twice goes back to an older one
  (see [saves.md](saves.md#battery-saves-on-disk)).
- **GAME SETTINGS**: every setting a single game can have, drawn and
  changed exactly like SETTINGS at the THIS GAME level
  (`renderSettingsRow` / `renderSettingsDetail` are shared), and RESET THIS
  GAME.
- **GAME INFO**: play time and plays, last played, the ROM file, the core
  and EmulatorJS version and source a launch would use, the BIOS, and the
  frame in use.
- **VERSIONS** (with 1G1R and more than one version): every version by
  file name; Enter shows the chosen one in the list and on the panel for
  this session (PLAY starts it; once played it stays the shown version).
- **COLLECTIONS**: a row per custom collection with the game IN or OUT
  (◀ ▶, Enter; RENAME and ✕ for the mouse), then NEW COLLECTION. N (or
  R2) renames the selected collection and Del / X deletes it after a second
  press (its games stay in the library; deleting the card on show opens the
  first system). A name is typed on the on-screen keyboard, which takes the
  menu's place and brings it back afterwards (see
  [library.md](library.md#custom-collections)).
- **LIST**: the sort, 1G1R and the preferred region, and the card's filters (see
  [The list](#the-list-sort-filters-az-search)). Without a selected game
  (a filter or a search left nothing) the menu opens with LIST only and the
  card's name in the header, so a filter can always be undone. When a
  change moves the selection, the menu follows the new game
  (`syncGameMenuGame`).

- Opening one hides the game panel, dims the sidebar and makes
  it inactive (`#app-view.has-screen`), and stops the preview video and CRT
  effect (`stopPreviewMedia`); closing it restarts the preview with the
  current settings (`restartGamePreview`), nothing else.
- While a screen is open it owns the input. `handleLauncherKeydown` passes
  every key to `screenKeydown`, which maps them to commands (arrows,
  Enter = `primary`, Esc = `back`, PgUp / PgDn or `,` / `.` = sections
  (unless the screen has that character: the on-screen keyboard), Tab / Shift+Tab
  = `level`) or to the screen's own letters (SETTINGS: M closes, H goes to
  LIBRARY HEALTH). The gamepad actions call `screenCommand` first (Select =
  `select`, Start = `start`, L1 / R1 = sections). A command the screen does
  not define does nothing: nothing falls through to the launcher.
- A held key repeats only the arrows and sections
  (`SCREEN_REPEAT_COMMANDS`); Enter, Del, Esc, Tab and letters need a press
  of their own, so holding one never answers "press again". The on-screen
  keyboard (`typing: true`) also repeats letters and Backspace. The gamepad
  repeats directions alone.
- The mouse uses the screen's own buttons and rows. Its buttons take no
  keyboard focus (`tabIndex = -1`), and Space's keyup is swallowed while a
  screen is open, so releasing Space never clicks what the mouse touched
  last (see [lessons-and-studies.md](lessons-and-studies.md)).

## The list: sort, filters, A–Z, search

`listView.js` arranges the card's games (`state.activeGames`, in the
order the card loads them); `applySearch` (`systemView.js`) lists
`listedGames()` and searches within them.

- **Sort** (`list.sort`, one global setting; SETTINGS → LIST or the GAME
  MENU's LIST): LIST ORDER keeps each list's own order (the gamelist's or
  the scan's on a system card, the card's on a collection: LAST PLAYED by
  recency …); NAME A–Z; YEAR oldest first; RATING, LAST PLAYED, PLAY COUNT
  and PLAY TIME highest first. Games without a value go last, ties by name.
- **Filters** (GENRE, PLAYERS, DEVELOPER, PUBLISHER, YEAR FROM, YEAR TO,
  FAVORITES ONLY): each row offers ALL and the values the card's games have
  (◀ ▶, Enter steps forward). They belong to the card
  (`state.listFilters[cardId]`) and last for the session: another card is
  not filtered, and returning finds them again. The sidebar title shows
  `FILTERED · 12 / 166`; CLEAR FILTERS removes them. A year filter leaves
  out games without a year. GENRE has one set of names for every system and
  PLAYERS fills the gamelist's gaps (`gameFacts.js`; see
  [library.md](library.md#genres)).
- **1G1R** (`library.group`, off by default; `library.region`): versions
  of a game within a system, whose names match once the region and
  revision tags are removed (`romNames.js`; tags are read from the name and
  the file name, so a scraped gamelist with clean names groups too), become
  one row: `3 VERSIONS` on it. The row shows the version chosen in the GAME
  MENU's VERSIONS this session, else the last played, else the best region
  (the preferred one, World, the other main regions, no tag, other
  countries), the highest revision, a verified `[!]` dump. Filters apply
  to the versions first; the sort and the search to the rows. Favorites,
  history and saves stay per version. A remembered version that another
  stands for comes forward at start (`preferVersion`); when the region
  changes during a session, the selection stays on its group's row.
  Phase 7.5b: the group's title comes from a tagged (No-Intro style) file
  name first, so a scraped name without tags still joins its group (an
  untagged file name, such as an arcade set `sf2ce`, leaves it to the
  name); within a region the plain release comes before one with extra
  tags (`(Arcade)`, `(Beta)`, `(Proto)` …; `extras` in `romNames.js`).
  Versions whose No-Intro titles differ (a Japanese subtitle:
  `ActRaiser 2 - Chinmoku e no Seisen (Japan)`) stay apart.
- **A–Z**: Shift+letter (plain letters stay shortcuts) and the on-screen
  keyboard's JUMP select the next listed game, after the selected one and
  wrapping, whose name starts with that letter (leading non-alphanumeric
  characters are skipped); a digit finds any game starting with a digit.
  Pressing it again walks through that letter's games. The found game
  goes to the top of the view, so the games after it show.
- **The title** counts the card's games; a search shows its matches
  (`12 / 2744 GAMES`), filters `FILTERED · 12 / 166`.
- **Grid view** (`list.view`: AUTO, LIST, GRID; global and per system,
  Phase 7.3d): the card's list as tiles (the same tiles as the search grid
  below), all of them, in as many rows as needed. GRID always, LIST never;
  AUTO when at least 70 % of the card's games name artwork in the gamelist
  (`cardWantsGrid`; a fixed threshold, so a system with a scraped gamelist
  is a grid and a scanned folder a list). A system card may have its own
  value (THIS SYSTEM); a collection card follows the global one. In a grid
  ← → move between tiles; **L1/R1 · PgUp/PgDn · , . change the system** in
  a grid and in a list alike (`systemAction`, Phase 7.5b: in a list ← →
  page instead), so moving from system to system works the same whatever
  each one shows; ◀ ▶ still work with the mouse. The help bar has a grid
  context.
- **Search grid** (`ui.searchGrid`, on): when a search leaves as many
  games as fit as tiles, the list becomes a grid (`searchGridLayout`:
  3 columns when the list is at least 444 px wide, 2 from 264 px, none
  narrower, and more where tiles of 9 % of the window, 165 to 230 px, fit: 5
  at 1920 px, 6 at 2560; as many rows of 4:3 pictures with a caption as fit; 3 × 3 = 9
  at 1440×900). A tile shows the thumbnail, else the image, else the
  marquee, else the name, with the name and tags under it. ← → move within
  the grid (the system does not change there), even with the focus in the
  search box while typing; ↑ ↓ by a row and nothing at its edges; Esc outside the search box and the gamepad's B clear the
  search. Only a search turns it on, not the filters. Both grids follow
  the sidebar's size: a ResizeObserver draws the list again when the
  columns that fit change (a resize, a hidden tab shown; `relayoutList`).
  With `list.view` LIST it is the only grid. The help bar has a
  search-grid context (CLEAR SEARCH).
- **SEARCH ALL GAMES**: when a search finds nothing on a card other than ALL
  GAMES, the list offers SEARCH ALL GAMES (a click, or Enter / A with
  nothing selected), which opens ALL GAMES with the same query. On a
  filtered card the message says the search ran on the filtered games.

## Long lists

`virtualList.js` draws the rows of the sidebar (Phase 7.3e). A list of more
than 300 games is **virtual**: only the rows in view and six rows either
side exist, between two spacers that keep the scroll height (a grid's
spacer spans its columns, `grid-column: 1 / -1` in `es.css`, and allows
for the row gap; until Phase 7.6b it took one cell, and a resize while
scrolled down, such as Windows showing the list's scrollbar, measured a
tile stretched beside it and left the grid blank). A row's height is
measured on the first one drawn (the CSS sizes without a layout); the rows
of a grid hold its columns of tiles.

- Scrolling (`scroll`, one animation frame at a time) draws the rows that
  come into view and keeps those that stay, so their pictures do not
  reload; a resize measures the rows again and keeps the same ones in view
  (`remeasureListRows`).
- Moving the selection scrolls to it (`scrollListToIndex`) and draws that
  window; the highlight touches only the old and the new row, and
  `aria-activedescendant` names the active row while it is drawn. The
  focused list draws no frame of its own (Phase 7.10b: a white box around
  the list); the active row's accent outline shows the focus.
- Paging uses the rows that fit; A–Z, clicks and the restored selection
  work as in a short list.
- Everything that writes the list (hints, errors, a new card) goes through
  `showListMessage` or `drawGameList`, which reset the virtual state.

Measured with `tools/large-library.js` (Apple Silicon, 2026-10-02), a card
of 39,600 games: drawing 1.3 s (grid) / 0.4 s (list) became 8 ms / 2 ms, a
step of the selection 36–63 ms became 0.5 ms, typing the first letter of a
search 7 ms, the start to a 39,600-game grid 14 s became 1.5 s (with the
faster existence check, see [server-and-api.md](server-and-api.md)), and
ALL GAMES of 45,100 games opens in about 1 s.

## Shared state and generations

`appState.js` owns the only mutable object, `state`, plus the DOM
references (`el`) and the status line. The launcher is asynchronous
everywhere (library loads, existence checks, media, BIOS checks), and the
user can change the system or game at any moment, so every async path
proves it still owns the screen before it writes to it:

- `state.systemGeneration` increments on every card change (and SURPRISE);
  `ownsSystemGeneration(generation, systemId)` guards results for a card
  (games, collection lists, logos).
- `state.biosGeneration` increments on every BIOS check; a check's answer
  is used only while its system is still the BIOS state's
  (`ownsBiosGeneration`).
- `state.mediaGeneration` increments on every selection; `ownsMediaGeneration`
  guards video and image callbacks, so a slow video of the previous game
  never appears over the next one.
- `state.initializationGeneration` guards start-up and RETRY.
- `state.statusGeneration` keeps an old action button from acting on a newer
  message.

A result that lost ownership is dropped silently. This rule replaced a
series of races where a late response rendered another system's data.

## Start-up

1. `splash.js` shows the splash screen and, unless
   `ui.fullscreenPrompt=false`, the fullscreen prompt above it (hidden in
   `index.html` already, as this script runs last, until the setting is known; a `localStorage` copy is used when the server does
   not answer). "Never Lecture Me Again!" saves the setting. ↑ ↓ (keyboard,
   D-pad or either stick) walk the two buttons and the checkbox; Enter or A
   runs a button or ticks the box. On the splash, Enter, A or Start enters.
2. Meanwhile `init()` (`systemView.js`, called by `input.js`) loads settings,
   library state, runtime and frame information and `/api/systems` in
   parallel, then system labels and the BIOS manifest.
3. The remembered system and game (library state `selection`) are restored,
   otherwise the first system. Games and panel text render beneath the
   splash, but preview video, sound and the CRT effect wait for the
   `lobby:entered` event, sent when the splash has faded out.
4. A failure shows NO SIGNAL with a RETRY action.

## One active tab

The launcher saves the custom collections as a whole document, so two
launcher tabs would overwrite each other's changes. `tabGuard.js`
(loaded before the launcher scripts; `tabGuard` in `appState.js`) opens a
`BroadcastChannel` (`lobby240p-launcher`) and announces the tab when it
loads. Every older launcher tab then:

- sends a library state save that was still waiting, and after that saves
  nothing: not the library state (not even the browser fallback, which
  the newer tab would merge back) and not the collections;
- shows LOBBY240P IS OPEN IN ANOTHER TAB OR BROWSER with USE HERE over everything
  (`showOtherTabNotice` in `launcher.js`), stops the preview and blocks the
  launcher's input (`isLauncherInputBlocked`). The notice owns the keyboard
  in the capture phase: Enter or Space reloads; A or Start on a gamepad,
  or a click, too. Reloaded, the tab is the newest and reads what the other
  saved.

A game playing in that tab's page is not covered; the notice follows when
the player closes (its play time is not saved). The player window takes no
part.

A channel joins only the tabs of one browser and one address. Launchers in
two browsers (or at `localhost` next to `127.0.0.1`) both stay in use: each
sends only its changes of the library state
([library.md](library.md#library-state-selection-favorites-play-history)). The collections are checked by the
server: a save names, in `If-Match`, the revision the page read or last saved
(`state.customCollections.revision`). When another browser saved them since,
the server refuses with 412 and writes nothing; the page then stops exactly as
above (`stopOnSaveConflict` → `tabGuard.release()`): its refused change is not
saved, USE HERE loads what the other page saved. This also covers a new
tab that read the file just before an older tab's last save landed.

## Selecting a game and the preview

`selectGame` (in `gamePanel.js`) stores the selection, updates the panel
and the buttons, and starts the preview:

- With a video and `preview.autoplay` on, the video plays once (no loop);
  when it ends or fails the artwork is shown and stays. It starts once the
  selection has stayed 0.4 s (`PREVIEW_DELAY_MS`, Phase 7.7b), with the
  artwork meanwhile, so moving fast through a list or grid plays no video
  and no sound; a newer selection cancels the wait. Beside a popup game
  (`state.playerOpen`) only the artwork shows; the video comes back when the
  popup closes. Without a video the
  artwork candidates are tried in order (`image`, `thumbnail`, `marquee`),
  then a placeholder.
- `preview.audio` wants sound; browsers refuse unmuted autoplay without a
  user gesture, so the video retries muted and the next click or key press
  turns the sound on (a hint says so).
- `preview.crt` layers the CRT effect over the video (below).
- A video up to 15 % off the area's shape is stretched to fill it; another
  one (an upright arcade game, the Game Boy) keeps its own shape on a dark
  ground (`previewFit`; `data-video` on the area is `fill` or `own`). The
  artwork beneath hides from the video's first picture on.
- Meta chips: rating (stars), release year, players, genre; the last two in
  the gamelist's words, from the recognised game where it has none.

## The selected game's system

The carousel card and the selected game's system are two things: on a
system card they are the same, but a collection card (Phase 7.1) lists
games of many systems. `activeGameSystemId(game)` (`appState.js`) gives
the game's own system (`game.systemId`, see
[library.md](library.md#game-lists)), or the card when there is no game.
Everything about the game uses it: PLAY (core, BIOS, runtime, player
settings, play history), the runtime badge, Favorite,
the preview settings, the save lists and CONTINUE, the GAME MENU and the
THIS SYSTEM level of SETTINGS. The card keeps what belongs to the card:
the logo, the game list, the generation and the remembered selection.

The BIOS state belongs to one system at a time (`state.biosSystemId`).
Opening a card checks the card's system (`startBiosCheck`); selecting a
game of another system starts that system's check (`followGameBios`), and
PLAY waits for it. A collection card (until a game is selected) and
SURPRISE (until it reaches a system) clear it (`clearBiosCheck`). A system's
answer is remembered for the rest of the card visit (`state.biosResults`,
emptied by `renderSystem`), so moving through a collection's games does
not check each system again; the next visit checks afresh.

## Launching

`launchGame` (`launcher.js`) checks the core, the BIOS state and the runtime
choice, then builds the player URL (see [player.md](player.md)
for the parameters) and:

- **in-page** (`player.mode=inline`, the default): opens the player in an
  iframe over the launcher (`playerHost.js`);
- **popup** (`player.mode=popup`): `window.open` a separate window. A
  blocked popup revives the launcher and says why. A popup has no reliable
  close event, so `closed` is polled every 500 ms (two confirmations).

Before launching, `suspendLauncher()` stops the preview video, shuts down the
CRT effect and its animation loop and releases the video; games that need
all the CPU (disc systems, PSP) depend on it. `resumeLauncher()` rebuilds the
preview afterwards. The same suspend/resume runs when the launcher tab is
hidden, and `cleanupLauncher()` releases WebGL and video on unload.

## Input

All three input methods call the same semantic operations (`input.js`).

| Operation | Keyboard | Gamepad (standard mapping) | Mouse |
|---|---|---|---|
| Previous / next game or row | ↑ ↓ | D-pad / either stick ↑ ↓ | click a row |
| Jump by letter (held 1.2 s; below) | hold ↑ ↓ | hold ↑ ↓ | wheel, scrollbar |
| First / last game | Home / End | hold ↑ ↓ | wheel, scrollbar |
| Page up / down the list (in a grid: the previous / next tile) | ← → | D-pad / either stick ← → | scroll the list |
| Previous / next system (a list and a grid alike; Phase 7.5b) | PageUp / PageDown, `,` / `.` | L1 / R1 (4 / 5) | ◀ ▶ |
| All systems (the system picker; toggle) | B | B (1), with no search to clear | the system logo, help bar |
| Play | Enter | A (0) | PLAY |
| Back (close a screen; clear a search) | Esc | B (1) | help bar |
| Favorite | F | Y (3) | ☆ after the title |
| Surprise | R | X (2) | help bar |
| CONTINUE from the newest compatible save | Space (tap) | L2 (6, tap) | CONTINUE |
| Save picker of the selected game | hold Space 0.6 s, L | hold L2 0.6 s | ▼ next to CONTINUE |
| GAME MENU of the selected game (toggle) | G | Select (8) | help bar |
| LIST (the GAME MENU's sort and filters; toggle) | O | Select, then LIST | help bar |
| Jump to a letter | Shift+letter | R2, JUMP, then the letter | R2 keyboard (JUMP) |
| SETTINGS (toggle) | M | Start (9) | help bar, runtime badge |
| LIBRARY HEALTH (a SETTINGS section; toggle) | H | through SETTINGS | through SETTINGS |
| STATISTICS (a SETTINGS section; toggle) | T | through SETTINGS | help bar, SETTINGS |
| Search | / (Esc clears, then leaves) | R2 (7): on-screen keyboard | the search box, help bar |

**Holding ↑ ↓** (`heldVerticalAction`, listView.js; 2026-12-05): the
first 1.2 s move a row (a game in a list) as a tap does; after that each
step jumps to the next group, 0.25 s apart, until the key is released. ↑
goes to the start of the group, then of the previous one. The group
follows the sort (`heldJumpGrouping`): NAME and LIST ORDER the first
letter (others `#`), YEAR the year, the other sorts and LIST ORDER on Last
Played, Most Played and Forgotten 1 % of the list. A list of 250 games or
fewer (`HELD_JUMP_MIN_GAMES`; the list on screen, after a search) only
moves by rows while held. A jump moves at least a
screen of games (a badly sorted gamelist still goes fast). While jumping a dark
veil (75 %) covers the list and the letter shows in its middle, white, at
256 px; a year, a percentage or, under RATING, the game's rating out of 5
with a star (`heldJumpLabel`) at 112 px (`.es-jump-label`, `is-long`). Games
without a year or a rating come last, by name, and show their letter. It
goes 0.6 s after the last jump. The keyboard's
repeats (`event.repeat`) and the gamepad's (`{ repeat: true }`,
gamepadNavigation.js) take the same path; the preview waits for the
selection to rest as usual.

Rules:

- Letter shortcuts avoid the keys games commonly use (A S D Z X C, arrows,
  Enter) and are ignored while typing in the search box and with Ctrl, Cmd
  or Alt, so browser shortcuts keep working.
- ← → move the caret in the search box instead of changing the system.
- Paging moves the selection by the rows the list shows at once
  (`pageGameList`; 10 before the list has a layout) and stops at the first
  and the last row.
- Inside a screen the keys are those of the screen (see
  [Screens](#screens)).
- Keys are ignored while the splash, the fullscreen prompt or the in-page
  player is up; the player has its own keys (see
  [player.md](player.md)).

### Gamepad

`gamepadNavigation.js` is a small adapter over the standard Gamepad API. It
only turns controller state into callbacks; the launcher keeps all state.

- It polls with `requestAnimationFrame` only while a gamepad with
  `mapping === 'standard'` is connected (the first one by index).
- Directions come from the D-pad buttons, the left stick or the right
  stick (threshold 0.55; an arcade stick's DP/LS/RS switch may send any of
  them) and repeat: first after 360 ms, then every 115 ms. Other buttons act
  once per press (edge-triggered). L2 and R2 count when pressed past half.
- **Holds:** L2 is a tap-or-hold button (`HOLD_BUTTONS`). The adapter
  reports the hold's start and end (the launcher fills a line under
  CONTINUE), then either the tap on an early release or the hold after
  600 ms while the trigger is still down; a reset (block, reconnection)
  ends a hold without either. Space does the same on the keyboard with a
  timer (`startContinueHold` / `endContinueHold` in `saveViews.js`); its
  keyup is swallowed so it never clicks a focused button. Holds are used
  only for the save picker and, in game, the pause menu; destructive
  actions keep "press twice".
- After a block (splash, player), a reconnection or another pad becoming
  active, it waits until every input is released, so a button held while
  leaving a game does not also act in the launcher.
- Browsers expose gamepads only after a button press on the page, and only
  to a visible page.
- PLAY from a gamepad cannot open a **popup** (the browser does not count a
  gamepad press as a user gesture); the launcher asks for a key or click
  instead. The in-page player has no such limit.

## Help bar

`helpBar.js` draws a strip at the bottom listing the controls of the
current screen: fullscreen prompt, splash, launcher, SETTINGS and
its LIBRARY HEALTH and STATISTICS sections, the GAME MENU, the save picker, the in-page
game (hold for the pause menu), the pause menu and its shader strip. It shows keyboard or gamepad
names depending on the last input used.

Items that do something (PLAY, CONTINUE, SAVES, FAVORITE, SURPRISE,
GAME MENU, LIST, SEARCH, SETTINGS, SECTION, LEVEL, BACK, …) are **buttons** for
the mouse (`HELP_BAR_ACTIONS`, the same operations as their keys); direction
hints are plain text. This is how a mouse reaches the functions whose
sidebar buttons were removed. The buttons take no keyboard focus. The
context is derived from the DOM and `state` every 100 ms and the DOM is
touched only when the text changes, so no screen has to report its
changes. In fullscreen play it hides itself.

With `ui.helpBar=false` the strip shows only while the mouse is used, since
a mouse alone reaches SETTINGS, the GAME MENU or BACK through it: moving the
mouse brings it for 3 s (`HELP_BAR_PEEK_MS`; the pointer on it keeps it), and
a key or a gamepad button takes it away. It lies over the bottom of the page,
which keeps its layout (`has-help-bar` stays off; lists can be scrolled clear
of it). It does not come over the fullscreen prompt, the splash, the in-page
game and the pause menu, which have buttons of their own
(`HELP_BAR_NO_PEEK`).

The text is 16 px (a size the pixel font is drawn sharp at) in one centred
row; the strip is 40 px high (`--help-bar-height`). **Pages** (2026-12-05):

- On the **main screen** (list and grid) page 1 starts with SYSTEM · ALL
  SYSTEMS · SEARCH · GAME MENU, a thin divider, then what suits the selected game
  (`helpBarGameState`, `HELP_BAR_GAME_STATES`): with saves PLAY · CONTINUE ·
  HOLD SAVES; without saves PLAY · FAVORITE · SETTINGS; a favourite without
  saves PLAY · SETTINGS; a game that cannot start (PLAY disabled: no core,
  BIOS or EmulatorJS) SETTINGS · LIBRARY HEALTH; no game SETTINGS. Page 2
  holds the rest, then SURPRISE, LIST, STATISTICS and the direction hints.
  A favourite's item reads UNFAVORITE. SYSTEM and SECTION show PGUP/PGDN
  only, on a Mac FN ↑↓ (`pagingKeysText`; `,` `.` work too). LIST, STATISTICS and LIBRARY HEALTH have no gamepad key and
  show for the keyboard only.
- **Other screens** show their items (`HELP_BAR_TEXT`) on one page.
- The **start screen** (the splash and the fullscreen question over it) also
  has LOBBY240P at the strip's left end and the version (`/api/about`) at its
  right end; up to 760 px wide only the keys show (`helpBarNameNodes`).
- Where a page is wider than the window, its last items move to the next
  page (`fitHelpBarPages`, `helpBarOverflow`); BACK and CLOSE stay. Known
  limit: in a window about 400 px wide the first item and BACK alone are
  too wide, and the page number covers the end of BACK.
- Page 1 stays 8 s, a later page 4 s, with a 0.25 s fade (none with reduced
  motion); "1/2" at the right, a button that turns the page. The pointer on
  the strip holds the page.
  The pages turn on the same timer (`turnHelpBarPage`).
- A new screen (or input device) starts on page 1 at once; a new game on
  the same screen is drawn 0.3 s after the selection rests (so holding an
  arrow does not make the strip flicker) and keeps the page shown.

## The LAN ON mark

(1.3, `refreshLanMark` in `lanView.js`.) While LAN ACCESS is on, LAN ON stands
at the top right of every screen on the server's own computer, whatever the
help bar does; a click opens SETTINGS → HOME NETWORK. It is not shown over a
game, which has its own buttons there, but is in its pause menu. The help
bar's timer keeps it up to date.

## The launcher on a device

(1.3, `deviceView.js`.) A page whose address is not 127.0.0.1 or `localhost`
is a device's (`isDevicePage()`), also the computer's own browser at its home
address: the server treats it as one. What the server would refuse
([security.md](security.md#who-may-ask-for-what)) is left out:

- **SETTINGS** has only what a device can have for itself, kept in its browser
  ([settings.md](settings.md#on-a-device)). H and the help bar's LIBRARY
  HEALTH are gone; messages that send the owner there say that the computer
  has to put it right.
- **The GAME MENU** has no COLLECTIONS, and save cards no DELETE (nor Del / X).
- **No demo or folder question** when the library is empty.
- **Its own place:** the last selection is kept in the browser
  (`lobby240p_device_selection`) and never sent; a new device starts at the
  computer's. Favorites, plays and play time are shared.
- **PSP and DOS games:** their cores (`ppsspp`, `dosbox_pure`) need threads,
  which a browser gives only to a secure page. The HTTPS address is one. Where
  a browser does not take it for secure, PLAY reads PLAYS ONLY ON THE COMPUTER,
  a message says why once per selected game, and `emulatorjs.threads` ON is
  ignored for the other games.
- **Removed:** a 401 loads the page again, which is then the pairing page; not
  under a running game.

Both are kept per address: when the computer gets another one, the device is
paired again and starts without them.

## Interface sounds

`uiSounds.js` makes short chiptune-style sounds with the Web Audio API:
square and triangle notes with a fast decay, defined in code
(`UI_SOUNDS`), so there are no sound files to ship or license.

| Sound | When |
|---|---|
| `move` | another game or row (list, screens), ↑ ↓ ← → in a screen |
| `card` | ◀ ▶ to another card, SURPRISE, a screen's section or level |
| `open` / `back` | a screen opens / closes, Del in a screen |
| `confirm` | Enter / A in a screen |
| `favoriteOn` / `favoriteOff` | a Favorite marked / unmarked |
| `coin` | PLAY starts a game |
| `bonk` | Enter / A while PLAY is unavailable |

- `ui.sounds` (on) and `ui.soundVolume` (40) are global settings; a note
  peaks at a quarter of the output at full volume.
- There is one voice, like an old sound chip: a new sound stops the one
  playing, so an action that confirms, closes a screen and starts a game
  is heard as its last sound (the coin).
- A held direction repeats every ~115 ms: moves closer than 90 ms are
  skipped and a run of them is quieter.
- Nothing plays while a game runs, before the settings are loaded, or
  without Web Audio. Browsers allow sound only after a click or key press
  on the page (the start screen's Enter does it); a gamepad press does not
  count, so a gamepad-only start is silent until then.

## The preview CRT effect

`crtVideoEffect.js` (an ES module; the classic scripts use
`window.CRTVideoEffect.attach(video)` / `.detach()`) runs the bundled
CRTFilterWebGL (MIT, `system/js/vendor/`) over the preview video:

- CRTFilterWebGL works on a canvas, not a video: each video frame is drawn
  onto a source canvas, which the library replaces with its own WebGL
  canvas.
- The WebGL canvas size is fixed when the effect is created, so the effect
  is rebuilt whenever the size must change.
- `stop()` cancels its animation loop; the launcher detaches it on every
  selection and suspends it before a game starts, so the effect never
  competes with the emulator for the GPU.
- The effect is for the preview only; in-game shaders are RetroArch
  shaders chosen with `player.shader` (see [settings.md](settings.md)).

## The attract mode

`attractMode.js` (1.2, `ui.attractMode`: after 5 minutes): without input the
launcher shows preview videos of random games over the whole page, with the
game's picture, system and facts beside them.

- **Input:** Enter / A or a click goes to the game in its system's list and does
  not start it (LIST filters that leave it out are cleared, as with SURPRISE); ← → or the mouse wheel show another game; any other key or
  button, or moving the mouse 40 px, goes back to where the user was. The
  key that ends it does nothing else (a capturing handler takes it). It is the
  active screen of `screenHost.js` for the gamepad and the help bar only: the
  list and its search stay as they are.
- **It starts** only on the plain launcher: not while a game, a screen, the start
  screen, an install or update, or the notice of another tab is there, nor in a
  hidden page or a window without the focus (the user works elsewhere). The
  minutes count from the end of these: what is pressed in a game is not heard
  by the launcher.
- **It ends** by itself after 30 minutes and then waits for input. It does not
  keep the display awake: Safari on macOS let it sleep at the system's time. A video plays
  for a minute at most.
- **Which game:** a system first, by the root of its number of titles (arcade
  would be a third of them all otherwise), then a title, then one of its
  versions. The last 50 do not come again. Left out are games without a video,
  ScreenScraper's `ZZZ(notgame)` entries and files that a cloud folder has not
  downloaded (`HEAD` answers `X-Not-Downloaded`).
- Sound and the CRT effect follow the preview's settings. A browser that
  refuses sound before the first click or key plays the videos silently.

## Styles

- `style.css`: the page frame, splash, fullscreen prompt.
- `es.css`: the launcher, the help bar, screens (SETTINGS), the in-page
  player and the frame layers.
- The pixel font is Press Start 2P (`system/fonts/`), with `--body-font`
  as fallback.
  It is drawn on an 8-pixel grid and is sharp at 8, 16 and 24 px; grid
  tiles use 8 px, the help bar 16 px. Buttons do not inherit the page font, so a button in the
  pixel font names it (PLAY, CONTINUE).
- The accent gradient is `--accent-gradient` in `es.css`: the darker red
  over 70 %, then into the accent. `player.html` repeats its stops for the
  in-game menu.
- Elements are hidden with the `hidden` attribute. A class rule that sets
  `display` beats the browser's own `[hidden]` rule, so each such element
  also gets an explicit `…[hidden] { display: none; }` rule (see
  [lessons-and-studies.md](lessons-and-studies.md)).
