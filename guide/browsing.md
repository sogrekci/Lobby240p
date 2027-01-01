# Browsing your games

[User guide](README.md) › Browsing your games

![The main screen](img/main-screen.webp)

The main screen has the selected system and its game list on the left, with
arrows to the systems before and after it. The right side is the selected
game's: its name with the Favorite star, its preview video or picture, and
under it **PLAY**, **CONTINUE** (when the game has saves), its year, genre
and players, and its description. The help bar at the bottom names
the keys or gamepad buttons of the current screen; every item in it can be
clicked.

Every action works with the mouse alone, the keyboard alone or a gamepad
alone. This page names the keyboard key and the gamepad button; all of
them are listed in [Controls](controls.md).

## Systems

![All systems on one screen](img/system-picker.webp)

**PageUp/PageDown** (or **,** and **.**), **L1/R1**, or a click on the
arrows change the system. **B** (the gamepad's B too), or a click on the
system's logo, shows **all systems** on one screen with their numbers of
games: choose one with the arrows and Enter (A), or click it. Your systems come first, then the
[collection cards](#collections). Lobby240p remembers the system
and the game you had selected.

## Lists and grids

![A system shown as a grid of pictures](img/grid.webp)

A system whose games mostly have pictures is shown as a **grid**; the
others as a **list** of names. SETTINGS → LIST → View chooses AUTO, LIST or
GRID, for all systems or one.

- **Up/Down** (D-pad, stick) select a game. In a list, **Left/Right** move
  a page; in a grid they move between games.
- **Home/End** select the first or last game.
- **Shift+letter** jumps to the next game starting with that letter.

### Moving through a long list

In a list of more than 250 games, hold **Up** or **Down**: after a moment
the selection jumps letter by letter (year by year when sorted by year),
and the letter shows over the list. Sorted by rating it shows the rating,
such as 4.3 ★ (the letter of games without one, at the end); sorted by what you played, how far down the list you are.

## Search

![Searching with the on-screen keyboard](img/search-keyboard.webp)

Press **/** (or click the search box) and type; the list keeps only the
matching games and the box shows how many (`12 / 2744 GAMES`). On a
gamepad, **R2** opens an on-screen keyboard: A types, X deletes, Y adds a
space, B or R2 closes it, and JUMP jumps to a letter instead of searching.

When only a few games match, they show as a grid of pictures
(SETTINGS → INTERFACE → Search grid turns that off). **Escape** (or B)
clears the search. When nothing on this system matches, **SEARCH ALL
GAMES** (or Enter) searches every system.

## Sorting and filters

![The LIST section of the GAME MENU: sort and filters](img/list-filters.webp)

**O** opens LIST in the GAME MENU: how the list is sorted and shown, and
which games it shows.

- **Sort:** the list's own order (the gamelist's on a system), name, year,
  rating, last played, play count or play time. The sort applies to every
  list and is remembered (it is also in SETTINGS → LIST).
- **View, Group versions, Preferred region:** as in SETTINGS → LIST (see
  [Lists and grids](#lists-and-grids) and [1G1R](#one-row-per-game-1g1r)).
- **Filters:** genre, players, developer, publisher, years from and to,
  Favorites only. They apply to the current system or card until you
  clear them (CLEAR FILTERS) or close Lobby240p. The genres have the same
  names on every system; on ALL GAMES, GENRE shows, say, every fighting game
  you have.

## One row per game (1G1R)

A full set often holds a game several times: `Hero (USA)`, `Hero (Europe)`,
`Hero (Japan) (Rev 1)`. SETTINGS → LIST → **Group versions (1G1R)** (off by
default) shows them as one row. The row shows the version you played last,
otherwise your preferred region (SETTINGS → LIST → Preferred region), and
the GAME MENU's **VERSIONS** picks another.

## The GAME MENU

![The GAME MENU of a game, with its saves](img/game-menu.webp)

**G** (gamepad: **Select**) opens the selected game's menu over the right
side of the screen. **PageUp/PageDown** (L1/R1) change its section:

- **SAVES:** the game's saves; start from one or delete one (see
  [Saves](saves.md)).
- **IN-GAME SAVES:** what the game saved by itself; go back to an older copy
  (see [Saves](saves.md#battery-saves)).
- **VERSIONS:** with 1G1R grouping, which version the row shows.
- **GAME SETTINGS:** the settings this one game can have (shader, volume,
  fullscreen, EmulatorJS version and core …), and RESET THIS GAME.
- **GAME INFO:** play time, number of plays, the file, and what runs it.
- **COLLECTIONS:** put the game in your own collections (below).
- **LIST:** the sort, the view and the filters, as above.

**F** (Y) marks the game as a Favorite there too; **Escape** (B) or **G**
closes the menu.

## Favorites

**F** (gamepad: **Y**), or a click on the star, marks the selected game as
a Favorite. Favorites have their own card and filter.

## Collections

![Collection cards in the system carousel](img/collections.webp)

Collection cards stand after your systems (SETTINGS → COLLECTIONS can put
them before), and are browsed like any system; each row names the game's
system.

| Card | Shows | Default |
|---|---|---|
| ALL GAMES | every playable game of every system | on |
| FAVORITES | your Favorites | on |
| LAST PLAYED | the 50 games played most recently, newest first | on |
| MOST PLAYED | games by how often you played them | on |
| NEVER PLAYED | games you have never started | off |
| FORGOTTEN | games you played, but not in the last 90 days | off |
| GENRE CARDS | 13 cards: one for each main genre and 2+ PLAYERS (below) | off |

SETTINGS → COLLECTIONS turns each card on or off. A card with no games yet
(no Favorites, nothing played) is hidden until it has some; *Hide empty
cards* changes that.

### Genre cards

![The genre cards in ALL SYSTEMS](img/genre-cards.webp)

SETTINGS → COLLECTIONS → **Genre cards** adds Action, Adventure, Beat'em Up,
Fighting, Platform, Puzzle, Racing, Role-Playing, Shoot'em Up, Shooter,
Sports and Strategy, each with the games of every system, and **2+ PLAYERS**,
the games for two or more players (together or taking turns). They come after
your other cards and have their own part in ALL SYSTEMS (B). The other genres
are in the GENRE filter of ALL GAMES.

Lobby240p knows the genre of most console games from their files. Arcade,
PlayStation and most DS games have one only when your gamelist says it. The
first genre card you open reads the whole library, so it can take a moment.
*Hide empty cards* does not hide a genre card without games.

### Your own collections

In a game's GAME MENU → **COLLECTIONS**:

- **NEW COLLECTION** creates one, named with the keyboard or the on-screen
  keyboard; the game goes in it.
- Enter (A) on a collection puts the game in or takes it out.
- **N** (gamepad: **R2**) renames the selected collection; **Delete** (X)
  twice deletes it. Its games stay in your library.

Each of your collections is a card after the automatic ones. They are kept
in `settings/collections.json`, and EXPORT LIBRARY DATA includes them.

## Surprise

**R** (gamepad: **X**) selects a random game you can play. It only selects
it: PLAY starts it. A filter of that system that leaves the game out is cleared.

## Attract mode

![The attract mode showing a game](img/attract.webp)

Leave Lobby240p alone for five minutes and it shows videos of random games from
your whole library, as an arcade does, with each game's picture, system and
year.

- **Enter**, A or a click goes to the game shown. It does not start it: press
  PLAY for that. As with SURPRISE, a filter that leaves the game out is cleared.
- **← →** or the mouse wheel show another game.
- Any other key or button, or moving the mouse, goes back to where you were.

It ends by itself after half an hour. It never starts while you play, in a menu,
or while another window is in front. SETTINGS → INTERFACE → **Attract mode** sets
the time or turns it off. Its sound follows **Preview video sound** (SETTINGS →
PREVIEWS). Videos that a cloud folder has not downloaded are left out. The
display still goes to sleep at the time set in your system.

## Statistics

![Statistics](img/statistics.webp)

**T** opens STATISTICS (also in SETTINGS): your total play time and number
of plays, this month and last month, play time per system, and your most
played games. Play time is counted for games played in the page, and only
for sessions of three seconds or more.

## Interface sounds

Moving, choosing, going back and marking a Favorite play short retro
sounds, and a coin drops when a game starts. SETTINGS → INTERFACE turns
them off or sets their volume. They never play while a game runs.
