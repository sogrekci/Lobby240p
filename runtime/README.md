# runtime/

Downloaded EmulatorJS runtimes live here (`runtime/emulatorjs/<version>/`) so
games can launch fully offline. Lobby240p does not redistribute EmulatorJS;
a runtime is downloaded on request from the official project and keeps its
own license (GPL-3.0) files.

`emulatorjs-releases.json` holds what SETTINGS → EMULATORJS → CHECK FOR
NEW VERSIONS found last. Newer versions of Lobby240p itself live in
`runtime/lobby240p/<version>/`; `runtime/lobby240p/current.txt` names the
one that starts. An installed demo library lives in `runtime/demo/`, installed
cheats in `runtime/cheats/`, the CRCs of recognised games in
`runtime/recognition/`. A `runtime/frames/`
folder left from before Phase 7.9 (the console frame pictures) is no
longer used and can be deleted.

Everything in this folder except this README is ignored by git. It is safe
to delete; everything can be downloaded again.
