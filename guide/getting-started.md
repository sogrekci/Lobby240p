# Getting started

[User guide](README.md) › Getting started

## What you need

- **Node.js 18 or newer** from [nodejs.org](https://nodejs.org/). Nothing
  else is installed: Lobby240p has no packages to download.
- A current desktop browser. Chrome is the most tested and Safari works
  too; Edge should work as Chrome does (see [Browser notes](browsers.md)).
- Your own legally obtained games (ROM files) and, for some systems, BIOS
  files.
- An internet connection the first time you play a system, unless you
  install EmulatorJS for [offline play](emulatorjs.md#playing-offline).

## Start Lobby240p

Lobby240p is a folder. Put it anywhere and give it any name; moving or
renaming it later changes nothing.

**macOS:** double-click **`start.command`**. A Terminal window opens and
runs Lobby240p; close that window (or press Ctrl+C in it) to stop it.
The first time, macOS may refuse to open a file downloaded from the
internet: right-click `start.command`, choose **Open** and confirm, or allow
it in System Settings → Privacy & Security. (A double-clicked `start.sh`
only opens in a text editor; macOS runs `.command` files.)

**Windows:** double-click **`start.bat`**. A Command Prompt window runs
Lobby240p; close it to stop it.

**Linux:** in a terminal, in the Lobby240p folder:

```sh
./start.sh
```

(If it says permission denied, run `chmod +x start.sh` once.)

The start script checks Node.js, starts Lobby240p and opens your browser at
`http://127.0.0.1:8080/`. If the browser does not open, open that address
yourself. Lobby240p only answers your own computer; other devices on your
network cannot reach it.

If another program already uses port 8080, Lobby240p says so and stops.
Close that program, or start Lobby240p on another port from a terminal in
the Lobby240p folder:

```sh
PORT=18080 node system/server.js
```

(On Windows: `set PORT=18080` and then `node system\server.js`.)

## The start screen

![The start screen](img/start-screen.webp)

Lobby240p opens with its title picture: press Enter, Space, a gamepad's A
or Start, or click it. Then it offers fullscreen (until you tell it not to):

- **GO FULLSCREEN** switches the browser to fullscreen;
- **SURE. GUARD THE TASKBAR, HERO!** stays in the window;
- **Never Lecture Me Again!** stops asking (SETTINGS → INTERFACE →
  Fullscreen prompt asks again).

Browsers do not let a gamepad switch to fullscreen: press Enter or click,
or use the browser's own fullscreen (F11, or Ctrl+Cmd+F on macOS).

## The first run

With no games yet, Lobby240p offers the [demo library](demo.md): fictional
games on ten systems, with pictures and preview videos, to try the
interface. Choose **TRY THE DEMO**, **NOT NOW** or **NEVER ASK**.

To add your own games, put them in `games/roms/`, one folder per system
(for example `games/roms/snes/`), and reload the page. [Your
library](library.md) explains the folders, and [BIOS files](bios.md) the
systems that need one.

## Next

- [Browsing your games](browsing.md) and [Controls](controls.md)
- [Playing](playing.md) and [Saves](saves.md)
