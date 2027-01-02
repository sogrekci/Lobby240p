# Playing

[User guide](README.md) › Playing

![A game playing in Lobby240p](img/playing.webp)

**PLAY** (Enter, A, or a click) starts the selected game inside Lobby240p.
The game fills the window, as large as its shape allows, on black: a 4:3
game has black bars at its sides, a game made for an upright arcade monitor
stands narrow in the middle, and the Nintendo DS shows its two screens one
above the other.

The first time you play a system, EmulatorJS downloads its emulator core
(a few MB) unless you installed it for [offline play](emulatorjs.md).

## The pause menu

![The pause menu](img/pause-menu.webp)

To pause or leave a game:

- keyboard: hold **Escape** for a moment (in fullscreen, one press
  leaves fullscreen and opens the menu);
- gamepad: press **Select + Start** together;
- mouse: move it and click **✕** in the corner;
- touch: **❚❚** at the top right (see [Play by
  touch](devices.md#play-by-touch)).

A hint at the bottom of the screen says so when a game starts in
fullscreen or in a popup window, or when the help bar is off.

The pause menu appears over the paused game:

- **RESUME** goes back to the game (also Escape or B);
- **SAVE & EXIT** stores a save state, then returns to the launcher;
- **EXIT** returns to the launcher without saving;
- **FULLSCREEN** switches fullscreen on or off;
- **SHADER** names the shader in use and lets you try the others on your
  game: Left/Right change it, Enter, A or OK keeps it for this game, Escape,
  B or UNDO puts the old one back;
- **CHEATS** lists the game's cheats, when there are some: see
  [Cheats](#cheats).

![Choosing a shader on the paused game](img/shader-strip.webp)

Up/Down or the D-pad choose, Enter or A confirms; a line under the menu
explains each item. With **Autosave on exit** (SETTINGS → SAVES) EXIT
always saves the game to its autosave slot, so the menu has no separate
SAVE & EXIT.

## Cheats

![The cheats of a game in the pause menu](img/cheats.webp)

Cheats come from files, and Lobby240p has none of its own. In SETTINGS →
CHEATS choose one of these, or both:

- **INSTALL CHEATS** downloads about 43 MB, for consoles and arcade games
  together. The console cheats are from
  [libretro-database](https://github.com/libretro/libretro-database), the
  collection RetroArch uses (licence CC BY-SA 4.0), the arcade cheats from
  [FBNeo-cheats](https://github.com/finalburnneo/FBNeo-cheats), which states
  no licence. Lobby240p does not make or check them. Once installed, the same
  row updates or removes them; an update downloads only when there are newer
  files.
- **CHEATS FOLDER** uses files you have, such as RetroArch's `cheats` folder.
  It is only read, and it goes before the installed cheats.

A game that has cheats then has **CHEATS** in its pause menu. Up/Down choose a
cheat, Enter, A or a click switches it on or off, and ALL OFF is at the top.
Some arcade cheats have several choices: Left/Right change them. In a long
list, `/` or R2 searches.

- **All cheats are off at every start**, also when you CONTINUE.
- **WHICH VERSION?** asks when no file has your game's exact name: codes
  differ between regions and revisions. Your choice is remembered; OTHER
  VERSION… at the end of the list changes it.
- **A cheat may do nothing or stop the game.** Save first. A code for the
  start of a game ("Start with 9 lives") shows with the next new game, and
  what a cheat changed can stay after it is off.
- Save states made with a cheat are marked, and arcade scores are not kept:
  see [Saves](saves.md#saves-and-cheats).

There are cheats for NES, SNES, Game Boy, Game Boy Color and Advance, Nintendo
64 and DS, Mega Drive, Game Gear, Saturn, PlayStation, PSP and arcade games
(FinalBurn Neo). Why not for others: [Known limitations](limitations.md#playing).

## Fullscreen

The pause menu's FULLSCREEN, or the **⛶** button in the corner (move the
mouse), switch fullscreen. SETTINGS → PLAYER → **Fullscreen on launch**
starts every game fullscreen. Browsers allow fullscreen only after a mouse
click or a key press, so a game started with a gamepad fills the window
instead.

In fullscreen the browser keeps Escape for itself: the first press leaves
fullscreen, whatever the page does. Lobby240p takes that as a pause, so
leaving fullscreen while you play opens the pause menu; its FULLSCREEN
goes back.

## How a game looks and sounds

- **Game shader** (SETTINGS → SHADERS): the picture's CRT look. Home
  consoles, arcade games and computers were played on CRT televisions and
  monitors: the default is **CRT ZFAST**, a light CRT effect, and the 8-bit
  consoles and older get the fuller **CRT GEOM**. The PSP had an LCD screen
  and gets none. The SHADERS section shows a picture of each; you can set
  one for all systems, one system or one game. While you play, the pause
  menu's SHADER shows each one on the game itself.
- **Game volume** (SETTINGS → PLAYER): the starting volume.
- **Performance readout** (SETTINGS → PLAYER): the game's and the screen's
  frame rate, the core, threads and shader in a corner of the game.

## In Safari: PRESS START

Safari starts a page's sound only after a click or a key press in it, and
the emulator waits for its sound. So in Safari a game may wait on a **PRESS
START** screen: click it or press Enter once. A gamepad cannot do this
step; see [Browser notes](browsers.md). Chrome and Edge never show this
screen.

## Two to four players

**No second gamepad?** [A phone can be one](devices.md#phones-as-controllers):
choose **CONTROLLERS** in the pause menu.

Each connected gamepad plays as its own player:

- Pads connected before the game starts get players in order; the pad
  that drives Lobby240p's menus is player 1.
- A pad connected during the game becomes the next free player, and gets
  its player back if it disconnects and comes back.
- The keyboard is player 1. Only player 1's pad opens the pause menu.

**One pad and the keyboard** are both player 1 at first. To play two, open
the controls in the game's EmulatorJS menu: under Player 1 set *Connected
Gamepad* to *Not Connected*, and under Player 2 choose the pad. The keyboard
is then player 1 and the pad player 2 until the game closes.

## The EmulatorJS menu

Move the mouse over a game to show EmulatorJS's own bar at its bottom:
save states, controls, the core's options and more. Its choices (shader,
volume, controls, core options) are kept **per game in the browser**, and
they win over Lobby240p's settings: if you change a game's shader there, a
later change in SETTINGS does not reach that game until you choose a shader
in the pause menu (SHADER) or reset it in the EmulatorJS menu. Clearing the browser's site data resets them.

## A popup window

SETTINGS → PLAYER → **Player window** → POPUP WINDOW plays in a separate
window instead, for example on a second monitor. The browser must allow
popups for `127.0.0.1`. It has the same pause menu (hold Escape, Select +
Start, or move the mouse and click ✕), with RESUME, SAVE & EXIT, EXIT
(which closes the window) and FULLSCREEN, but not SHADER or CHEATS. A popup window is a new window,
so a browser may only go fullscreen there after your first click or key
press in it.
