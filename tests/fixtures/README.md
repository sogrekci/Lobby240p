# Lobby240p deterministic fixture archive

`archive/` is a tiny, non-playable library used only by the built-in Node test
suite. Every ROM, image, video, BIOS, and disc track is plain dummy text. It
contains no copyrighted game data and is independent of the real `games/`
folder.

The fixture covers a valid and malformed gamelist, missing/orphaned media,
cartridge scanning with junk files, disc sidecars, an M3U playlist, unusual
filename characters, and an effectively empty system. `.keep` is the only file
inside `empty-system` because Git cannot store an actually empty directory; the
scanner deliberately ignores hidden files.

`canonical-archive/` complements that historical fixture with real supported
folder IDs so HTTP integration tests exercise the same alias and ROM policy
contract used by production: `nes` (cartridge/junk), `gb` (`.gb`, `.gbc`, and
`.dmg`), `psx` (disc sidecars/CHD), `segacd` (M3U suppression), `sfc`
(malformed-gamelist fallback), and `gba` (empty). Every file is harmless dummy
text; none is playable or copied from a real library.
