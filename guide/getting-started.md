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

Download `Lobby240p-<version>.zip` from the [latest
release](https://github.com/sogrekci/Lobby240p/releases/latest) and unpack
it. Lobby240p is a folder. Put it anywhere and give it any name; moving or
renaming it later changes nothing.

**macOS:** double-click **`start.command`**. A Terminal window opens and
runs Lobby240p; close that window (or press Ctrl+C in it) to stop it.
(A double-clicked `start.sh` only opens in a text editor; macOS runs
`.command` files.)

**Windows:** double-click **`start.bat`**. A Command Prompt window runs
Lobby240p; close it to stop it.

Stopped by a warning? See [the first time on macOS and
Windows](#the-first-time-on-macos-and-windows).

**Linux:** in a terminal, in the Lobby240p folder:

```sh
./start.sh
```

(If it says permission denied, run `chmod +x start.sh` once.)

The start script checks Node.js, starts Lobby240p and opens your browser at
`http://127.0.0.1:8080/`. If the browser does not open, open that address
yourself. Lobby240p only answers your own computer, until you let [other
devices at home](devices.md) in.

If another program already uses port 8080, Lobby240p says so and stops.
Close that program, or start Lobby240p on another port from a terminal in
the Lobby240p folder:

```sh
PORT=18080 ./start.sh
```

(On Windows: `set PORT=18080` and then `start.bat`.)

### The first time on macOS and Windows

Both systems are careful with files that come from the internet, and
Lobby240p's start files carry no signature that they know. Download Lobby240p only from its [releases
page](https://github.com/sogrekci/Lobby240p/releases), then allow it once.

**macOS** says that it could not check `start.command`:

1. Close the message without moving the file to the Trash.
2. Open System Settings → **Privacy & Security** and scroll down to
   **Security**.
3. Click **Open Anyway** next to `start.command` and confirm with your
   password. The button is there for about an hour after you tried to open
   the file.

(Right-click → Open, the way around this in older versions, no longer works
since macOS 15.)

**Windows** marks a downloaded ZIP and the files unpacked from it. Remove the
mark before you unpack it:

1. Right-click the ZIP → **Properties**.
2. Tick **Unblock** at the bottom of the General tab and click OK.
3. Unpack it and double-click `start.bat`.

If it is unpacked already, do the same with `start.bat` itself. Without this
Windows may ask whether to run the file (choose **Run**), or Smart App
Control, where it is on, may block it.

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

With no games yet, Lobby240p asks where your games are:

- **CHOOSE MY GAMES FOLDER** opens a folder browser: pick the folder your
  games are in, on a USB stick, another drive or anywhere on the computer.
  Lobby240p plays them where they are and only reads them.
- **TRY THE DEMO** installs the [demo library](demo.md): fictional games on
  ten systems, with pictures and preview videos, to try the interface.
- **NOT NOW** or **NEVER ASK**.

You can also put your games in `games/roms/`, one folder per system
(for example `games/roms/snes/`), and reload the page. [Your
library](library.md) explains the folders, and [BIOS files](bios.md) the
systems that need one.

## Updating

Open SETTINGS → **ABOUT** (the last section). It shows the version you have.

1. **CHECK FOR UPDATES** asks GitHub for a newer version. Lobby240p goes
   online for this only when you choose it.
2. **UPDATE TO** downloads it (about 25 MB; you can go on using Lobby240p).
   Only a version signed by Lobby240p's maintainer is installed.
3. **RESTART WITH** starts it. The page comes back by itself after a few
   seconds; **WHAT'S NEW** lists what changed.

Your games, settings and saves stay where they are. The version before is
kept: **GO BACK TO** starts it again. (Settings that came with the newer
version are then ignored.) If a new version does not start, Lobby240p starts
the one before by itself (after a minute at most) and ABOUT says so.

The new version is kept in `runtime/lobby240p/`; start Lobby240p as before.
Started without its start script, Lobby240p cannot restart by itself: ABOUT
then asks you to stop it and start it again.

If Lobby240p opens but is not usable after an update, stop it, delete the
folder `runtime/lobby240p/` and start it again: it starts the version you
unpacked first.

### From 1.0, or by hand

Version 1.0 has no CHECK FOR UPDATES yet, so the step to a newer one is made by hand
once. Everything of yours is in four folders: `games/` (games and BIOS
files), `settings/` (settings, Favorites, play history, collections),
`saves/` and `runtime/` (installed EmulatorJS versions, cheats and the demo). A new
version is a new folder, and these four move into it:

1. Stop Lobby240p (close its Terminal or Command Prompt window) and its
   browser tab.
2. Copy `settings/` and `saves/` somewhere safe, in case you want to go
   back to the old version. (Keep `settings/` to yourself: with [LAN
   access](devices.md) it holds a private key.)
3. Download the new `Lobby240p-<version>.zip` and unpack it next to the old
   folder.
4. In the new folder, delete `games/`, `settings/`, `saves/` and
   `runtime/` (they hold only short readme files), then move the same four
   folders there from the old one.
5. Start Lobby240p from the new folder. When your games and saves are
   there, delete the old folder.

Do not unpack the new version over the old one: files that a new version no
longer has would stay behind. What you chose in the EmulatorJS menu is kept
in the browser and stays with the same browser and the same address, so keep
the port if you changed it.

[CHANGELOG.md](../CHANGELOG.md) lists what changed. If you use a `git
clone` instead of the ZIP, `git pull` is the whole update.

## Next

- [Browsing your games](browsing.md) and [Controls](controls.md)
- [Playing](playing.md) and [Saves](saves.md)
