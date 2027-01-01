# Lobby240p System Asset Provenance

This report records the v1 provenance verification for the optional system
logos and metadata distributed under
`system/themes/default/systems_data/`. It records reproducible file evidence;
it does not determine legal precedence between conflicting upstream notices.

## Logo comparison

The 327 Lobby240p SVG files were compared byte-for-byte using SHA-256 against:

- [Canvas-ES `_inc/systems/logos/`](https://github.com/Siddy212/canvas-es/tree/main/_inc/systems/logos)
  at current commit
  [`bf010295778b2756310edfc3a61fe5e20d31e5b9`](https://github.com/Siddy212/canvas-es/commit/bf010295778b2756310edfc3a61fe5e20d31e5b9)
  (2025-12-18); and
- [Art Book Next `_inc/systems/logos/`](https://github.com/anthonycaccese/art-book-next-es/tree/master/_inc/systems/logos)
  at commit
  [`9a50ef366e750aabfab29e6915a2867607212971`](https://github.com/anthonycaccese/art-book-next-es/commit/9a50ef366e750aabfab29e6915a2867607212971)
  (2026-03-11).

| Classification | Files |
|---|---:|
| Exact Canvas-ES and exact Art Book Next match | 219 |
| Exact Art Book Next match; absent from current Canvas-ES | 50 |
| Exact Art Book Next match; same Canvas-ES filename has different bytes | 58 |
| Modified derivative with no exact upstream match | 0 |
| No verified match | 0 |
| **Total** | **327** |

All 327 Lobby240p logos exactly match the Art Book Next tree at
`9a50ef366e750aabfab29e6915a2867607212971`. That is a **verified matching
source revision**, not a claim about the maintainer's original download date.
It is also the earliest exact full-set revision found in the available Art Book
Next history: its parent,
[`2556331de044ea014433667a91b159292bc570eb`](https://github.com/anthonycaccese/art-book-next-es/commit/2556331de044ea014433667a91b159292bc570eb),
matches 326 files and predates the addition of `ios.svg`.
Project history identifies Canvas-ES as the immediate collection from which the
files were copied. A review of the available Canvas-ES logo-path Git history
found no revision matching the complete Lobby240p set; its last logo revision,
[`219106372dec71a94b9271ec8a3c728ce7c3f73f`](https://github.com/Siddy212/canvas-es/commit/219106372dec71a94b9271ec8a3c728ce7c3f73f),
produced the same 219/50/58 result.

The 50 files absent from current Canvas-ES are:

`abuse.svg`, `auto-spinner.svg`, `auto-trackball.svg`, `catacomb.svg`,
`chip-8.svg`, `commanderx16.svg`, `dice.svg`, `doom3.svg`, `dxx-rebirth.svg`,
`etlegacy.svg`, `fallout1-ce.svg`, `fallout2-ce.svg`, `flatpak.svg`, `fury.svg`,
`gametank.svg`, `gbav.svg`, `halflife.svg`, `hcl.svg`, `hurrican.svg`,
`ikemen.svg`, `iortcw.svg`, `ios.svg`, `jazz2.svg`, `lindbergh.svg`,
`megadrive-msu.svg`, `megadriveh.svg`, `mrboom.svg`, `ndsiware.svg`,
`odcommander.svg`, `openjazz.svg`, `picotron.svg`, `ps5.svg`, `quake2.svg`,
`quake3.svg`, `recordings.svg`, `reminiscence.svg`, `rott.svg`, `sdlpop.svg`,
`sgb-msu1.svg`, `sonic-mania.svg`, `sonic3-air.svg`, `systemsp.svg`,
`theforceengine.svg`, `traider1.svg`, `traider2.svg`, `vircon32.svg`,
`wiiware.svg`, `windows_installers.svg`, `xash3d_fwgs.svg`, `xrick.svg`.

The 58 files whose current Canvas-ES bytes differ are:

`3ds.svg`, `adam.svg`, `amigacdtv.svg`, `archimedes.svg`, `arduboy.svg`,
`atarijaguar.svg`, `atarijaguarcd.svg`, `c128.svg`, `c20.svg`, `cps1.svg`,
`cps2.svg`, `cps3.svg`, `custom-collections.svg`, `doom.svg`, `dreamcast.svg`,
`electron.svg`, `flash.svg`, `fm7.svg`, `fpinball.svg`, `gamate.svg`,
`gbah.svg`, `gbch.svg`, `gbh.svg`, `genh.svg`, `gmaster.svg`,
`intellivision.svg`, `j2me.svg`, `lcdgames.svg`, `lowresnx.svg`, `model2.svg`,
`msx2.svg`, `n64dd.svg`, `neogeocd.svg`, `nesh.svg`, `odyssey2.svg`, `oric.svg`,
`palm.svg`, `pc.svg`, `pcfx.svg`, `ps4.svg`, `psp.svg`, `pv1000.svg`,
`quake.svg`, `scv.svg`, `sega32x.svg`, `snesh.svg`, `st-v.svg`, `steam.svg`,
`stv.svg`, `supergrafx.svg`, `supracan.svg`, `triforce.svg`, `vsmile.svg`,
`wasm4.svg`, `wii.svg`, `wiiu.svg`, `windows.svg`, `zxspectrum.svg`.

Two further files in that folder are not upstream copies:
`auto-mostplayed.svg` and `auto-forgotten.svg` were composed by Lobby240p
on 2026-12-04 (Phase 7.10c) from the letter outlines of four of the logos
above, with icons drawn for Lobby240p, and are treated under the same
license (see [third-party-notices.md](third-party-notices.md)).

`auto-at2players.svg`, one of the 327 files compared above, was changed by
Lobby240p on 2027-01-01 (1.2): "2+" was drawn before its word PLAYERS and its
two parts moved apart. The distributed file no longer matches the upstream
bytes; its license treatment is the same.

## Logo attribution and license treatment

Art Book Next credits most system logos to work by Dan Patrick, modified and
adapted by Anthony Caccese for EmulationStation SVG support, and states
CC BY-NC-SA 2.0 for the theme. Lobby240p therefore treats all 327 verified logo
files conservatively as CC BY-NC-SA 2.0 material, credits Canvas-ES as the
immediate collection, Art Book Next as the verified byte lineage, Anthony
Caccese for the ES adaptations, and Dan Patrick for the upstream logo work
where Art Book Next records that credit.

Canvas-ES currently has conflicting repository-level signals: its root
`LICENSE` contains CC0 1.0, while its README and metadata documentation state
CC BY-NC-SA 2.0. Lobby240p records both and does not claim that the root CC0
notice overrides the verified Art Book Next lineage or its attribution terms.
Copies of the relevant published texts are under [`licenses/`](licenses/).

System and company logos may also contain third-party names and trademarks.
The upstream copyright license notices do not establish trademark affiliation
or endorsement.

## Metadata comparison and attribution

The 278 Lobby240p metadata XML files were recorded as copied from Canvas-ES.
Against Canvas-ES current commit `bf010295778b2756310edfc3a61fe5e20d31e5b9`,
249 filenames exist but differ byte-for-byte and 29 filenames are absent; no
complete exact source revision was established from the available Canvas-ES
metadata history. The bundled metadata README independently records its source
credits and CC BY-NC-SA 2.0 license. It remains the authoritative attribution
record shipped alongside those files. Lobby240p does not present the current
Canvas-ES commit as the historical byte source for the metadata.
