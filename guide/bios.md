# BIOS files

[User guide](README.md) › BIOS files

Some systems need the original console's firmware, its BIOS, to run; for
others it is optional. Lobby240p cannot include BIOS files (they are
copyrighted): copy your own into `games/bios/`.

## The easy way

Put the files into `games/bios/`, loose or in a folder of their own
(`games/bios/psx/`), under the names they came with. Lobby240p recognises
each file by its name or, failing that, by its checksum, and hands the
emulator what it expects. [Library Health](library-health.md) shows what it
found and what it used.

## The files each system expects

EmulatorJS expects one file per system, often a ZIP holding several BIOS
versions (regions or models; the emulator picks the one it needs). If you
make that ZIP yourself, give it exactly this name:

| System | File in `games/bios/` | Needed | Files inside the ZIP |
|---|---|---|---|
| PlayStation | `psx.zip` | required | `scph5500.bin`, `scph5501.bin`, `scph5502.bin` (Japan, USA, Europe), and others EmulatorJS accepts: `PSXONPSP660.bin`, `scph101.bin`, `scph7001.bin`, `scph1001.bin` |
| 3DO | `3do.zip` | required | `panafz1.bin`, `panafz10.bin`, `panafz10-norsa.bin`, `panafz10e-anvil.bin`, `panafz10e-anvil-norsa.bin`, `panafz1j.bin`, `panafz1j-norsa.bin`, `goldstar.bin`, `sanyotry.bin`, `3do_arcade_saot.bin` |
| Sega CD | `segacd.zip` | required | `bios_CD_E.bin`, `bios_CD_U.bin`, `bios_CD_J.bin` |
| Amiga | `amiga.zip` | required | one or more Kickstart ROMs (`amiga-os-*.rom` from Amiga Forever, or `kick*.A500` …) |
| Nintendo DS | `nds.zip` | required | `bios7.bin`, `bios9.bin`, `firmware.bin` |
| Famicom Disk System | `nes.zip` | required | `disksys.rom` |
| Atari Lynx | `lynxboot.img` | required | — |
| ColecoVision | `colecovision.rom` | required | — |
| Master System | `mastersystem.zip` | optional | `bios_E.sms`, `bios_U.sms`, `bios_J.sms` |
| Atari 7800 | `7800 BIOS (U).rom` | optional | — |
| Mega Drive | `bios_MD.bin` | optional | — |
| Game Gear | `bios.gg` | optional | — |
| Saturn | `saturn_bios.bin` | optional | — |
| Commodore 64 | `c64.zip` | optional | `JiffyDOS_C64.bin`, `JiffyDOS_1541-II.bin`, `JiffyDOS_1571_repl310654.bin`, `JiffyDOS_1581.bin` |
| Commodore 128 | `c128.zip` | optional | `JiffyDOS_C128.bin` and the four C64 files |
| Game Boy, Color, Advance | `gb.zip` | optional | `gb_bios.bin`, `gbc_bios.bin`, `gba_bios.bin`, `sgb_bios.bin` |
| NES | `nes.zip` | optional | `disksys.rom`, `gamegenie.nes` |
| SNES | `snes.zip` | optional | `BS-X.bin`, `STBIOS.bin` |

File names are case-sensitive for the emulator: `SCPH5501.BIN` is not
`scph5501.bin`. Lobby240p finds such files anyway and uses them under the
right name.

## What the checks report

Lobby240p checks every BIOS file against the checksums EmulatorJS and the
libretro database document. The system's logo shows a badge when something
is wrong (hover over it for details), and Library Health lists it:

- **REQUIRED BIOS MISSING / OPTIONAL BIOS MISSING:** no file found.
- **BIOS INCOMPLETE:** a file the system needs is missing (for example
  `bios9.bin` for the Nintendo DS).
- **BIOS PARTIAL:** only some of a set, for example "2 of 3 region BIOS
  files (EU missing — European games may not start)".
- **UNKNOWN BIOS VERSION:** a file matches no known checksum. It may still
  work.
- **BIOS UNREADABLE:** not a ZIP, damaged, or packed in a way Lobby240p
  cannot read (7z, RAR, encrypted ZIP). Use a plain ZIP or loose files.

A BIOS problem never disables PLAY: some cores start many games without
one. Library Health also points at common mistakes, such as a BIOS in a
ROM folder or a double extension (`psx.zip.zip`).

Lobby240p only reads your BIOS files. When it completes a ZIP from loose
files it builds it in memory as a game starts; nothing is written to
`games/`.
