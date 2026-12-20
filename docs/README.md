# Lobby240p documentation

This folder is the technical documentation of Lobby240p: how it is built,
why it is built that way, and how to change it safely. It is written for
developers and advanced users. How to install and use the application is in
the [main README](../README.md) and the [user guide](../guide/README.md).

Start here, then follow the links. Each document opens with the source files
it describes; when a document and the code disagree, the code is right and
the document is a bug.

## Map

### Overview

| Document | What it covers |
|---|---|
| [architecture.md](architecture.md) | The big picture: components, folders, how a request and a game launch flow, the ordered launcher scripts, the writable data areas, the principles every change must keep. Read this first. |
| [decisions.md](decisions.md) | The decision log: what was decided, when and why, phase by phase. |
| [roadmap.md](roadmap.md) | What comes next: how releases are numbered, the plan for 1.1.x and for 1.2 (genres, game recognition, cheats) to 1.4 (playing together is 1.3), unscheduled work, what is out of scope. |

### Subsystems

| Document | What it covers |
|---|---|
| [server-and-api.md](server-and-api.md) | The zero-dependency Node server: static serving, headers, every `/api/…` endpoint with its requests, responses and limits. |
| [security.md](security.md) | The security model: loopback only, path containment and the no-symlink rule, the data areas, content security for offline play. |
| [library.md](library.md) | Library discovery: system folders and IDs, gamelists, the fallback scan and ROM policy, media, game identity, library state (Favorites, history), collection cards, Library Health. |
| [launcher.md](launcher.md) | The browser application: the ordered launcher scripts, shared state and generations, screens, input (keyboard, gamepad, mouse), the help bar, the splash screen, the preview CRT effect. |
| [settings.md](settings.md) | The settings file format, the schema, levels and resolution, system defaults, the SETTINGS screen (sections, levels, previews, Library Health), reset, and how to add a setting. |
| [player.md](player.md) | The player: the page that runs EmulatorJS and its parameters, the window-filling in-page player and the popup, controls, the pause menu, fullscreen, the performance readout, playlists. |
| [saves.md](saves.md) | Save states and save files: storage layout, API, the in-game hooks, CONTINUE and the SAVES list. |
| [bios.md](bios.md) | BIOS verification: the manifest, the ZIP reader, the checks, the Library Health report and the badge. |
| [emulatorjs.md](emulatorjs.md) | EmulatorJS: the pinned version, CDN / local / offline loading, runtime manifests and installs, the adapter to EmulatorJS internals, and the checklist for adopting a new version. |

### Working on Lobby240p

| Document | What it covers |
|---|---|
| [code-review.md](code-review.md) | The independent code review before a release: seven briefs (security, data integrity, the EmulatorJS adapter, the launcher scripts, one-click updates, in-game saves and library folders, the new look) and how findings are handled. |
| [testing.md](testing.md) | The automated test suite and its harness, the manual smoke test, the browser and core matrices. |
| [maintenance.md](maintenance.md) | Maintainer tools (runtime manifests, frame measuring), making a release, the packaging boundary. |
| [lessons-and-studies.md](lessons-and-studies.md) | Hard-won lessons (browser and EmulatorJS behaviour that cost time to find) and studies that were not implemented (integer scaling). |

### Legal

| Document | What it covers |
|---|---|
| [legal/third-party-notices.md](legal/third-party-notices.md) | Every third-party component and asset, its source and license. |
| [legal/asset-provenance.md](legal/asset-provenance.md) | Evidence for the bundled system logos and metadata. |
| [legal/demo-media-sources.md](legal/demo-media-sources.md) | Inventory of the demo images and videos. |
| [legal/licenses/](legal/licenses/) | Copies of the license texts. |

The project's own license is [LICENSE](../LICENSE) (MIT) and its change log
is [CHANGELOG.md](../CHANGELOG.md).

## Conventions

- Everything is in English (code, comments, messages, documentation).
- Paths are relative to the project root unless a document says otherwise.
- "Launcher" is the main page (`system/index.html`); "player" is the game
  page (`system/player.html`), shown in an iframe inside the launcher or in
  a popup window.
- Dates are when a decision was taken or a behaviour was verified; they
  matter because EmulatorJS and browsers change.
- A new or changed feature updates its document in the same change.
