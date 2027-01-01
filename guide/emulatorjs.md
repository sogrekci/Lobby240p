# EmulatorJS and offline play

[User guide](README.md) › EmulatorJS and offline play

Lobby240p plays games with [EmulatorJS](https://emulatorjs.org/), which runs
the emulator cores of [RetroArch](https://www.retroarch.com/) in the browser.
Lobby240p does not include EmulatorJS: by default it loads it from the
EmulatorJS servers on the internet, and you can install it once to play
offline. Lobby240p is tested with EmulatorJS **4.2.3**.

## Where EmulatorJS comes from

SETTINGS → EMULATORJS → **EmulatorJS source**:

| Source | What it does |
|---|---|
| **AUTO** (default) | Uses the installed EmulatorJS when it has the system's core, otherwise the internet; if one fails, it tries the other. |
| **ONLINE** | Always the internet. |
| **OFFLINE** | Only the installed EmulatorJS; nothing goes to the network. A system whose core is not installed shows **CORE NOT INSTALLED**; if the installed files could not be checked, **EMULATORJS NOT CHECKED**. |

## Playing offline

![The EMULATORJS section with OFFLINE AND VERIFIED](img/offline.webp)

SETTINGS → EMULATORJS starts with **OFFLINE AND VERIFIED**: how many of
your systems play from this computer, from files Lobby240p checked (for
example 10 OF 14 SYSTEMS). The others load from the internet and need a
connection; with EmulatorJS source OFFLINE they do not start until you
install them. Enter on the row downloads and checks what is missing. With
EmulatorJS source set to ONLINE the count is 0: every game then loads from
the internet. An UNVERIFIED version (see below) is not counted either.

The install rows below it:

- **INSTALL MY SYSTEMS:** the cores your systems and games use, usually a
  few to a few dozen MB;
- **INSTALL ALL CORES:** every core (about 240–255 MB);
- **INSTALL <version> FOR MY GAMES:** when some systems or games use
  another version, the same for that version;
- **INSTALL THIS SYSTEM / INSTALL THIS GAME** (at the THIS SYSTEM or THIS
  GAME level): only the core it uses.

Each row shows how much is left to download. Every file is checked against
the size and checksum Lobby240p knows for it, and nothing changes until all
of them are verified: a cancelled or failed install leaves the previous one
as it was. Installing again downloads only what is missing or damaged. The
files go to `runtime/emulatorjs/`.

Installing is also the **verified** way to play: an installed EmulatorJS is
checked file by file, which Lobby240p cannot do for files loaded from the
internet.

## Versions

SETTINGS → EMULATORJS → **EmulatorJS version** can be set for all systems,
one system or one game, for example to keep one system on an older version.
Lobby240p can download and verify 4.2.0, 4.2.1, 4.2.2 and 4.2.3; only 4.2.3
is tested with it. The DOS core exists only in 4.2.2 and newer; a version
without a system's core shows a badge such as **NO CORE IN EMULATORJS
4.2.0**.

**CHECK FOR NEW VERSIONS** asks GitHub for stable EmulatorJS releases newer
than 4.2.3. Lobby240p goes online for this only when you ask. A new version
it finds joins the version choices marked **UNTESTED**: it plays from the
internet at once (unless EmulatorJS source is OFFLINE), but games may not start or save properly. Its offline
install is manual (below), because Lobby240p has nothing to verify it
against. To go back, choose 4.2.3 again.

To use a version Lobby240p cannot download (a pre-release, your own build),
download it from the [EmulatorJS
releases](https://github.com/EmulatorJS/EmulatorJS/releases), copy the
contents of its `data/` folder into `runtime/emulatorjs/<version>/` (so that
`loader.js` is directly inside), and choose the version in SETTINGS.

Installed versions carry a label:

| Label | Meaning |
|---|---|
| REFERENCE | 4.2.3, the version Lobby240p is tested with; files verified |
| VERIFIED | another version whose files Lobby240p checked |
| INCOMPLETE | a file is missing or damaged: install again |
| UNVERIFIED | a version you copied in that Lobby240p has no file list for, so it cannot check it |

To remove a version, delete its folder in `runtime/emulatorjs/` while
Lobby240p is not running.

## Cores

Some systems have more than one core (Nintendo DS: melonDS, DeSmuME,
DeSmuME 2015; NES: FCEUmm, Nestopia; PlayStation, Mega Drive, arcade …).
SETTINGS → EMULATORJS → **EmulatorJS core**, for a system or a game, chooses
one; DEFAULT is the version's own choice, and the panel lists what the
version offers.

**Threads** runs the threaded build of a core, which can use more than one
processor core. AUTO uses it only where the core needs it (the PSP and DOS).

## Licenses

EmulatorJS is licensed under GPL-3.0, and some cores have their own terms,
some of them non-commercial (for example MAME 2003 and FinalBurn Neo).
Lobby240p does not redistribute them: they come from the EmulatorJS servers
or are downloaded by you, and an installed version keeps its license files.
