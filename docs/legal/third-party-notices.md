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
  (see [`docs/testing.md`](../testing.md)).
- **Downloaded runtimes:** SETTINGS can download EmulatorJS 4.2.0–4.2.3 from
  the official versioned CDN into `runtime/emulatorjs/<version>/` on the
  user's machine. Lobby240p does not redistribute EmulatorJS: the repository
  contains only manifests (`system/data/emulatorjs/*.json`) listing file
  names, sizes and SHA-256 values used to verify those downloads. A downloaded
  or hand-installed runtime remains under EmulatorJS's GPL-3.0 and the terms
  of its bundled cores; anyone redistributing a runtime must provide the
  corresponding notices and source from the upstream release.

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

## Canvas-ES / Art Book Next system logos and metadata

- **Purpose:** optional system logos, labels and descriptive metadata.
- **Bundled paths:**
  `system/themes/default/systems_data/logo/` (327 SVG files) and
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

## Lobby240p splash artwork (project-created)

- **Bundled file:** `system/img/splash.PNG`
- **Origin:** custom-created specifically for Lobby240p through an AI
  image-generation workflow.
- **Classification:** this is a Lobby240p project asset, not material copied
  from Canvas-ES, ScreenScraper or another theme pack. It is listed here only
  to make the distribution inventory explicit.
- **Marks:** project creation does not imply ownership of or affiliation with
  any recognizable third-party characters, names or marks in the image. Visual
  review found Mario-, Sonic- and Toad-like figures, Super Mario Bros. gameplay
  and several game-title names. They are recognizable cultural references in
  project-created art, not separately licensed assets or claims of affiliation.

## Lobby240p player frames (project-created)

- **Bundled files:** `system/img/frames/crt-tv.jpg`,
  `system/img/frames/arcade-horizontal.jpg`, `system/img/frames/arcade-vertical.jpg`
- **Origin:** custom-created for Lobby240p by the project owner through an AI
  image-generation workflow, 2026-09-23: a CRT television, and one arcade
  cabinet with a horizontal and a vertical monitor. The television was
  prompted as an original design; a console frame picture (below) served
  only as a loose style reference and was checked not to be copied. Covered
  by the root MIT License.
- **Classification:** Lobby240p project assets, listed here only to make the
  distribution inventory explicit. They use no third-party artwork or marks:
  no text, logos, brand names or characters (the cabinet marquee is blank).

## Lobby240p shader previews (project-created)

- **Bundled files:** `system/img/shaders/*.webp` (ten pictures, one per
  `player.shader` value).
- **Origin:** rendered 2026-09-26 with `tools/shader-previews.js` from a crop
  of the project's own splash picture (the shelf, clock, mug and arcade
  stick; no third-party look-alikes are inside the crop), drawn through the
  CRT shaders embedded in EmulatorJS 4.2.3 (libretro shaders by their
  respective authors, e.g. crt-geom GPL-2.0-or-later). The pictures are the
  output of those programs on Lobby240p's own image; no shader code is
  bundled.
- **Classification:** Lobby240p project assets derived from the splash
  artwork above, listed here to make the distribution inventory explicit.

## Console frames (downloaded on request, not bundled)

- **Files:** none in the repository. `system/data/frames.json` lists console +
  TV pictures that SETTINGS → INSTALL CONSOLE FRAMES downloads into
  `runtime/frames/ckau/` from a pinned commit of
  [CkauNui/ckau-book-addons-Colorful-4K-Images](https://github.com/CkauNui/ckau-book-addons-Colorful-4K-Images).
- **Author:** Ckau (@CkauNui) and contributors, ckau-book EmulationStation
  theme; most console photos come from the Vanamo Online Game Museum
  (Evan-Amos).
- **License:** [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
  (non-commercial, share-alike). The pictures are shown unmodified; Lobby240p
  draws parts of them in layers at display time. They are not covered by
  Lobby240p's MIT License and must not be redistributed commercially.
- **Geometry:** the screen, TV and occluder coordinates in `frames.json` were
  measured by Lobby240p and are covered by the MIT License.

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

## Names and trademarks

Emulator, console, game, platform and company names or logos may be trademarks
of their respective owners. Their appearance in library metadata, system IDs,
compatibility descriptions or theme assets does not imply affiliation or
endorsement.
