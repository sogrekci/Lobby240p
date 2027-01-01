# Lobby240p Third-Party Notices

This inventory describes third-party material that the current Lobby240p tree
uses, loads or contains. It is a technical distribution record, not legal
advice. The root `LICENSE` covers original Lobby240p code and public project
documentation; it does not replace the separate terms or unresolved provenance
listed below.

## EmulatorJS

- **Purpose:** browser emulation runtime loaded by `system/js/player.js`.
- **Bundled here:** no. Lobby240p loads a specific version from the
  versioned CDN path (`https://cdn.emulatorjs.org/<version>/data/`, reference
  version 4.2.3). Users may install a runtime for offline use under
  `runtime/emulatorjs/<version>/`; that folder is not part of the repository.
- **Project:** <https://github.com/EmulatorJS/EmulatorJS>
- **License reported by upstream:** GNU General Public License v3.0.
- **Reference version:** 4.2.3, verified on the versioned CDN on 2026-09-21
  (see [`docs/testing.md`](https://github.com/sogrekci/Lobby240p/blob/main/docs/testing.md)).
- **Downloaded runtimes:** SETTINGS can download EmulatorJS 4.2.0–4.2.3 from
  the official versioned CDN into `runtime/emulatorjs/<version>/` on the
  user's machine. Lobby240p does not redistribute EmulatorJS: the repository
  contains only manifests (`system/data/emulatorjs/*.json`) listing file
  names, sizes and SHA-256 values used to verify those downloads. A downloaded
  or hand-installed runtime remains under EmulatorJS's GPL-3.0 and the terms
  of its bundled cores; anyone redistributing a runtime must provide the
  corresponding notices and source from the upstream release.

## Cheat files

- **Bundled here:** no. INSTALL CHEATS downloads them to the user's machine, only
  when the user chooses it; Lobby240p does not redistribute them.
- **Console:** <https://github.com/libretro/libretro-database> (folder `cht/`),
  CC BY-SA 4.0; its README says the codes were collected from the web.
- **Arcade:** <https://github.com/finalburnneo/FBNeo-cheats>, which states no
  licence.

## CRTFilterWebGL

- **Purpose:** WebGL CRT filter used for preview video.
- **Bundled file:** `system/js/vendor/CRTFilterWebGL.js`
- **Bundled version:** 1.1.0
- **Author/copyright notice:** Aka; Copyright (c) 2025 Aka
- **Source named by the bundled file:**
  <https://github.com/Ichiaka/CRTFilterWebGL>
- **License:** MIT. The complete notice and license text are preserved at the
  top of the bundled source file.

## Press Start 2P

- **Purpose:** primary pixel UI font.
- **Bundled file:** `system/fonts/PressStart2P-Regular.ttf`
- **Designer:** CodeMan38
- **Copyright notice:** Copyright 2012 The Press Start 2P Project Authors
  (`cody@zone38.net`), with Reserved Font Name "Press Start 2P".
- **Source:**
  <https://github.com/google/fonts/tree/main/ofl/pressstart2p>
- **License:** SIL Open Font License 1.1.
- **License copy:** [`licenses/Press-Start-2P-OFL-1.1.txt`](licenses/Press-Start-2P-OFL-1.1.txt)

## hiscore.dat (arcade high scores)

- **Purpose:** tells the arcade core where each game keeps its scores in
  memory, so they can be saved. Lobby240p hands it to the core unchanged.
- **Bundled file:** `system/data/hiscore.dat` (314,161 bytes, SHA-256
  `0b7e8e53ee9366f10c75df7b8b7c57de1ba573a1089cafd0937423843f4a2fc9`).
- **Source:** `plugins/hiscore/hiscore.dat` of the
  [MAME project](https://github.com/mamedev/mame) at revision
  [`283641602df2e427df61583083b317f96ba79a5b`](https://github.com/mamedev/mame/blob/283641602df2e427df61583083b317f96ba79a5b/plugins/hiscore/hiscore.dat)
  (2026-02-19), taken on 2026-12-13.
- **Author named in the file:** Leezer, based on the unofficial hiscore.dat
  of highscore.mameworld.info. Copyright notice of the project: Copyright (c)
  1997-2026 MAMEdev and contributors.
- **License:** the file itself names none. MAME distributes it as part of its
  source and offers MAME as a whole under the GNU General Public License,
  version 2; it is included here under those terms, as a separate data file
  beside Lobby240p's MIT code. It is its own source form.
- **License copy:** [`licenses/GPL-2.0.txt`](licenses/GPL-2.0.txt)
- MAME is a registered trademark of Gregory Ember; Lobby240p is not
  affiliated with the project.

## libretro-database (game names, genres and players)

- **Purpose:** recognises the user's games and gives them a genre and a
  number of players.
- **Bundled files:** `system/data/games/*.json` (23 files).
- **Source:** [libretro-database](https://github.com/libretro/libretro-database),
  folders `metadat/no-intro/`, `metadat/genre/` and `metadat/maxusers/` at
  revision
  [`ebd053693daaf0b355afad39ef9a0d4d0c892f2f`](https://github.com/libretro/libretro-database/tree/ebd053693daaf0b355afad39ef9a0d4d0c892f2f/metadat),
  taken on 2027-01-01.
- **Credit:** the libretro-database contributors; the game names and CRCs
  follow the No-Intro catalogue.
- **License:** Creative Commons Attribution-ShareAlike 4.0 International, as
  the repository's `LICENSE` states for the whole of it.
- **Changes:** the three folders were joined into one file per system, most
  fields left out, a few genre spellings made the same, and a missing genre
  or number of players taken from the other versions of a game
  (`tools/build-game-data.js`). The results are adapted material and stay
  under CC BY-SA 4.0; they are separate data files beside Lobby240p's MIT
  code. They hold no game content.
- **License copy:** [`licenses/CC-BY-SA-4.0.txt`](licenses/CC-BY-SA-4.0.txt)
- No-Intro and libretro are not affiliated with Lobby240p.

## Canvas-ES / Art Book Next system logos and metadata

- **Purpose:** optional system logos, labels and descriptive metadata.
- **Bundled paths:**
  `system/themes/default/systems_data/logo/` (327 SVG files, plus the two
  Lobby240p derivatives below) and
  `system/themes/default/systems_data/metadata/` (its README plus 278 XML
  files).
- **Immediate source recorded by the project:**
  [Canvas-ES by Siddy212](https://github.com/Siddy212/canvas-es), from its
  `_inc/systems/logos/` and `_inc/systems/metadata/` collections.
- **Verified logo lineage:** SHA-256 byte comparison found all 327 distributed
  SVGs are exact matches to
  [Art Book Next by Anthony Caccese](https://github.com/anthonycaccese/art-book-next-es)
  at revision
  [`9a50ef366e750aabfab29e6915a2867607212971`](https://github.com/anthonycaccese/art-book-next-es/commit/9a50ef366e750aabfab29e6915a2867607212971).
  Of those, 219 also exactly match current Canvas-ES revision
  [`bf010295778b2756310edfc3a61fe5e20d31e5b9`](https://github.com/Siddy212/canvas-es/commit/bf010295778b2756310edfc3a61fe5e20d31e5b9);
  50 are absent and 58 differ there. No distributed logo lacks a verified Art
  Book Next match. Exact counts and filenames are recorded in
  [`asset-provenance.md`](asset-provenance.md).
- **Art Book Next credit:** Art Book Next states that most system logos were
  sourced and modified from work by
  [Dan Patrick](https://archive.org/details/console-logos-professionally-redrawn-plus-official-versions)
  and adapted by Anthony Caccese for EmulationStation SVG support. Art Book
  Next states CC BY-NC-SA 2.0 for the theme.
- **Upstream license signals:** the Canvas-ES repository's root
  [`LICENSE`](https://github.com/Siddy212/canvas-es/blob/main/LICENSE) contains
  the CC0 1.0 Universal legal text. The same repository's
  [`README`](https://github.com/Siddy212/canvas-es#license) describes the theme
  as Creative Commons Attribution-NonCommercial-ShareAlike and links to
  CC BY-NC-SA 2.0, requesting attribution and share-alike treatment.
- **Metadata-specific notice:** the README preserved at
  `system/themes/default/systems_data/metadata/README.md` independently labels
  those metadata files CC BY-NC-SA 2.0 and records their source credits. That
  embedded notice remains part of the distribution.
- **Conservative release treatment:** these upstream statements are not
  identical. Lobby240p does not claim Canvas-ES's root CC0 notice overrides the
  verified Art Book Next lineage. It treats the logo collection and metadata
  as CC BY-NC-SA 2.0, preserves the above attribution, and does not relicense
  them under MIT. Copies of CC BY-NC-SA 2.0 and Canvas-ES's conflicting CC0
  text are at [`licenses/CC-BY-NC-SA-2.0.html`](licenses/CC-BY-NC-SA-2.0.html) and
  [`licenses/CC0-1.0.txt`](licenses/CC0-1.0.txt).
- **Marks:** many logos depict third-party names or marks. Canvas-ES licensing
  statements do not themselves establish trademark permission or affiliation.
- **Lobby240p derivatives:** `auto-mostplayed.svg` and `auto-forgotten.svg`
  (Phase 7.10c, 2026-12-04) were composed by Lobby240p for the Most Played
  and Forgotten cards, which had no logo: their letters are the letter
  outlines of `auto-allgames.svg`, `auto-favorites.svg`,
  `auto-lastplayed.svg` and `auto-neverplayed.svg`, re-spaced; their icons
  (ranking bars, an hourglass) were drawn for Lobby240p. As derivatives of
  the logos above they are treated the same way, CC BY-NC-SA 2.0 with the
  same attribution, and are not relicensed under MIT. So is
  `auto-at2players.svg`, which Lobby240p changed for the 2+ PLAYERS card
  (2027-01-01): "2+" was drawn before the word and its parts moved apart. It
  matched the lineage above before that change.

## Lobby240p splash artwork (project-created)

- **Bundled file:** `system/img/splash.PNG`
- **Origin:** custom-created specifically for Lobby240p through an AI
  image-generation workflow. Parts of it were replaced on 2026-12-12 with
  AI image editing and drawings made for the project (see "Marks").
- **Classification:** this is a Lobby240p project asset, not material copied
  from Canvas-ES, ScreenScraper or another theme pack. It is listed here only
  to make the distribution inventory explicit.
- **Marks:** project creation does not imply ownership of or affiliation with
  any recognizable third-party characters, names or marks in the image. The
  first version showed figures, gameplay, game titles and brand names that
  belong to others; since 2026-12-12 original ones stand in their place (a
  robot, a knight and an astronaut, an invented game on the TV, invented
  titles). The console and its controller still recall the hardware of the
  1980s in their shape, without a name or logo. The first version remains in
  the git history.

## Lobby240p icon and social preview (project-created)

- **Bundled files:** `system/img/icons/*` (the icon in every size),
  `docs/brand/social-preview.png`.
- **Origin:** the icon is a pixel drawing made for Lobby240p in
  `tools/icons.js` (2026-12-11). The social preview combines it with the
  Press Start 2P font (SIL Open Font License 1.1, see above) and the
  user guide's grid screenshot, whose box art and logos come from
  ScreenScraper and Canvas-ES as described under "User guide screenshots".
- **Classification:** Lobby240p project assets.

## Lobby240p shader previews (project-created)

- **Bundled files:** `system/img/shaders/*.webp` (ten pictures, one per
  `player.shader` value).
- **Origin:** rendered with `tools/shader-previews.js` from a test scene the
  tool draws itself (sky, sun, clouds, hills, a robot sprite, a score line
  and colour bars; since Phase 7.7c, before that a crop of the splash
  picture), drawn through the CRT shaders embedded in EmulatorJS 4.2.3
  (libretro shaders by their respective authors, e.g. crt-geom
  GPL-2.0-or-later). The pictures are the output of those programs on
  Lobby240p's own image; no shader code is bundled.
- **Classification:** Lobby240p project assets, listed here to make the
  distribution inventory explicit.

## ScreenScraper demo media

- **Purpose:** five PNG images and five MP4 videos in `system/demo/media/`
  exercise Lobby240p's artwork, preview-video and CRT behavior in the optional
  demo library.
- **Source:** collected through [ScreenScraper](https://www.screenscraper.fr/).
- **Ownership statement:** Lobby240p does not claim ownership of the scraped
  media.
- **Published notice:** ScreenScraper pages display a Creative Commons
  Attribution-NonCommercial-ShareAlike 4.0 International notice and general
  credits to multiple community and third-party media providers.
- **Per-file manifest:** [`demo-media-sources.md`](demo-media-sources.md) records all ten paths, byte
  sizes, SHA-256 values, high-confidence game/platform identifications,
  ScreenScraper IDs/pages and unresolved provider qualification.
- **Release treatment:** **include with qualification** in the intended
  non-commercial v1 distribution. Attribute ScreenScraper, retain this notice
  and [`licenses/CC-BY-NC-SA-4.0.txt`](licenses/CC-BY-NC-SA-4.0.txt), and do not infer that
  ScreenScraper alone owns every underlying screenshot, artwork or video. A
  distributor needing individual contributor clearance should omit or replace
  the samples.

The demo pool (`system/demo/pool.txt`, from which the demo library's
`gamelist.xml` files are generated) contains fictional UI-demonstration
metadata created for Lobby240p; it is not factual ScreenScraper catalog data.
`system/demo/placeholder.zip` contains only a tiny non-playable RAR-format
placeholder header despite its `.zip` name. It is not a playable ROM.

## User guide screenshots

- **Purpose:** the WebP screenshots in `guide/img/` show Lobby240p in the
  README and the user guide.
- **Source:** taken by the project from the maintainer's own library
  (2026-12-11). The box art, screenshots and preview videos visible in them
  come from [ScreenScraper](https://www.screenscraper.fr/), under the same
  published Creative Commons Attribution-NonCommercial-ShareAlike 4.0 notice
  and qualification as the demo media above. The system logos are the
  Canvas-ES / Art Book Next logos above.
- **Game frames:** `playing.webp`, `pause-menu.webp`, `saves.webp` and
  `game-menu.webp` show frames of a commercial arcade game (Cadillacs and
  Dinosaurs) running in Lobby240p. The game, its pictures and its name
  belong to their rights holders; they are shown to illustrate the
  software, as is common for emulator front ends (maintainer's decision,
  2026-12-11). A distributor needing clearance should omit or replace them.
- **Game names and descriptions** in the screenshots come from the
  maintainer's scraped gamelists.

## Names and trademarks

Emulator, console, game, platform and company names or logos may be trademarks
of their respective owners. Their appearance in library metadata, system IDs,
compatibility descriptions or theme assets does not imply affiliation or
endorsement.
