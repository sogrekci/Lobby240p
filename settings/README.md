# settings/

Lobby240p writes its user data here:

- `lobby240p.conf` — your settings (Batocera-style `key=value`, safe to edit
  by hand while Lobby240p is not running).
- `lobby240p.conf.bak` — the previous settings, kept by SETTINGS → RESET ALL
  SETTINGS.
- `library-state.json` — favorites, play history and the last selection.
- `collections.json` — your custom collections (names and their games).
- `fingerprints.json` — checksums of the games you played, saved or marked, so
  that a renamed file can be recognised.

Everything in this folder except this README is ignored by git. Deleting the
folder resets Lobby240p to its defaults; it is recreated when needed.
