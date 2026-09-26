# BIOS

**Covers:** `system/data/bios.json`, `system/biosCheck.js`,
`system/zipReader.js`, `GET /api/bios`, the BIOS badge in
`system/js/systemView.js`, the BIOS section of Library Health
(`system/js/discoveryViews.js`, `system/js/libraryDiagnostics.js`).
**Related:** [library.md](library.md), [server-and-api.md](server-and-api.md).

## What a BIOS is here

Some systems need the original console's firmware to run (PlayStation,
Sega CD, 3DO, Lynx, Famicom Disk System, Nintendo DS…); for others it is
optional. Lobby240p cannot ship BIOS files (they are copyrighted). The user
puts them, flat, in `games/bios/`, under the name EmulatorJS expects: one
file per system, often a ZIP holding several files.

At PLAY, the launcher passes the system's BIOS to EmulatorJS
(`EJS_biosUrl`) only when the file exists and is readable. It never sends a
URL that would 404: EmulatorJS then stops the start with "Network Error"
even when the game could run without the BIOS (see
[lessons-and-studies.md](lessons-and-studies.md)).
**PLAY is never blocked by a BIOS problem**: the badge explains it, and
some games run anyway.

## The manifest: `system/data/bios.json`

```json
{
  "version": 1,
  "verified": "2026-09-22",
  "files": [
    {
      "file": "psx.zip",
      "kind": "zip",
      "source": "https://emulatorjs.org/docs/systems/playstation",
      "systems": {
        "psx": {
          "required": true,
          "needs": [{ "oneOf": ["scph5500.bin", "scph5501.bin", "scph5502.bin"],
                      "label": "region BIOS files", "reportMissing": true }]
        }
      },
      "members": [
        { "name": "scph5500.bin", "note": "PS1 JP BIOS - Required for JP games",
          "missingNote": "JP missing — Japanese games may not start",
          "md5": ["8dd7d5296a650fac7319bce665a6a53c"] },
        …
      ]
    },
    …
  ]
}
```

| Field | Meaning |
|---|---|
| `file` | the name EmulatorJS asks for in `games/bios/` |
| `kind` | `zip` (members are checked) or `file` |
| `source` | the EmulatorJS system page the data comes from |
| `alsoFrom` | further MD5 values from the libretro BIOS database |
| `systems` | per BIOS key: `required` (a Lobby240p decision) and `needs`: member names, or `{ oneOf, label, reportMissing }` groups where one is enough |
| `members` | known files: `name`, `aliases` (other accepted names), `note`, `missingNote`, known `md5` values |

The **BIOS key** of a library system comes from `systemDefinitions.js`
(`megadrive`, `genesis` and `segamd` share `megadrive`). A test checks that
every BIOS key in the definitions exists in the manifest and the other way
round. One file may serve several systems (`gb.zip`: gb and gba;
`nes.zip`: nes and, required, fds).

The browser loads the manifest in `systemMap.js` (`loadBiosManifest`):
each system's `{ file, required }`. Without it no BIOS is passed.

Files covered: `psx.zip`, `3do.zip`, `segacd.zip`, `mastersystem.zip`,
`amiga.zip`, `7800 BIOS (U).rom`, `lynxboot.img`, `colecovision.rom`,
`bios_MD.bin`, `bios.gg`, `saturn_bios.bin`, `nds.zip`, `c64.zip`,
`c128.zip`, `gb.zip`, `nes.zip`, `snes.zip`.

## The checks

`biosCheck.js` is read-only: it lists directories, reads files and ZIP
members and hashes them; it never writes.

| Level | Statuses |
|---|---|
| file | present (exact name) · case mismatch · missing · unreadable (not a ZIP, damaged, unsupported) |
| member | ok (a known MD5) · unknown-version (MD5 matches none) · unchecked (no MD5 documented) · missing · unreadable |
| system | present · partial (a "one of" group is incomplete, e.g. one region missing) · incomplete (a needed member missing) · unknown-version · unreadable · missing |

- Members are matched by base name with exact case (folders inside the ZIP
  are ignored); an `alias` counts as the member.
- A file whose name differs only in capitals is found and used under its
  real name, with a hint to rename it (most systems' file names are
  case-sensitive).
- Hashing is capped at 64 MB per file. Results are cached per file until
  its size or modification time changes.

**Hints** point at common mistakes: a member loose in `games/bios/` instead
of inside its ZIP, a BIOS in a subfolder or in a ROM folder, a double
extension (`psx.zip.zip`), another archive type where a ZIP is expected
(`psx.7z`, `.rar`, `.tar`, `.gz`), a member under another name that has
the right MD5, capitals.

### The ZIP reader

`zipReader.js` is a small read-only ZIP reader (no dependency): it reads
the central directory, supports stored and deflate members, checks CRC and
size, and refuses ZIP64, encryption and other compression methods
(reported as unreadable).

## Where the results appear

- **`GET /api/bios`**: the full report
  `{ verified, files: […], systems: { biosKey: … }, hints: […] }`;
  `?system=<biosKey>` answers one system `{ verified, system, file, hints }`.
- **The BIOS badge** next to the system logo, after every system change
  (`checkBiosAvailability`): hidden when present; otherwise
  `⚠ REQUIRED BIOS MISSING`, `⚠ OPTIONAL BIOS MISSING`, `BIOS PARTIAL`,
  `BIOS INCOMPLETE`, `UNKNOWN BIOS VERSION`, `BIOS UNREADABLE` (with ⚠ when
  it matters for a required BIOS) or `⚠ BIOS CHECK FAILED`. Its tooltip
  lists the notes and hints. While the check runs, PLAY waits (so a click
  does not launch without the BIOS); a failed check omits the BIOS and says
  so.
- **Library Health**: a BIOS section for the systems in the library, and an
  "all systems" line that expands (click, Enter or A) into every system of
  the manifest.

## Updating the manifest

When EmulatorJS documents a new BIOS or MD5: update `bios.json` from the
system page (keep `source`), set `verified` to the date, run the tests
(they check the manifest's shape and its match with the system
definitions) and check a real file with Library Health.
