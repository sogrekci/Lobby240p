// System display names are not hard-coded here. They are read from the
// <systemName> tag in themes/default/systems_data/metadata/<systemId>.xml (a
// standard Batocera/ES-style pack covering almost every system EmulatorJS
// supports). The file name must match the folder name under games/roms/
// exactly (e.g. 3ds.xml -> games/roms/3ds/).
//
// Folder/system IDs and EmulatorJS core IDs are different namespaces. The
// shared alias contract lives in systemDefinitions.js, and the server-side
// ROM policy uses the same source. Unknown IDs are never passed through as
// cores.
const { getSystemDefinition } = LobbySystemDefinitions;

// BIOS files per system, verified on 2026-09-21 against the EmulatorJS system
// pages (https://emulatorjs.org/docs/systems/<system>) and the EmulatorJS 4.2.3
// source.
//
// `file` is the single file Lobby240p looks for in games/bios/ and passes as
// EJS_biosUrl. Where a system has several BIOS files (regions, hardware
// models), `file` is a ZIP containing them: EmulatorJS 4.2.3 decompresses a
// BIOS archive and writes every member, by base name, next to the core
// (emulator.js downloadGameFile), so the core finds the file it needs. This
// behavior is not described in the EmulatorJS options documentation; re-check
// it whenever the pinned EmulatorJS version changes.
//
// `contents` lists the file names the EmulatorJS documentation gives for that
// system (the members expected inside a ZIP, or the file itself). Lobby240p
// only checks that `file` exists; member and hash checks arrive in Phase 6.
//
// `required: true` means games generally do not start without it. Missing
// required BIOS is reported but never blocks PLAY, because some cores fall
// back to built-in HLE code (e.g. many PlayStation games run without BIOS).
const BIOS_MAP = {
  psx: {
    file: 'psx.zip',
    required: true,
    contents: ['scph5500.bin', 'scph5501.bin', 'scph5502.bin', 'PSXONPSP660.bin', 'scph101.bin', 'scph7001.bin', 'scph1001.bin'],
  },
  '3do': {
    file: '3do.zip',
    required: true,
    contents: [
      'panafz1.bin', 'panafz10.bin', 'panafz10-norsa.bin', 'panafz10e-anvil.bin', 'panafz10e-anvil-norsa.bin',
      'panafz1j.bin', 'panafz1j-norsa.bin', 'goldstar.bin', 'sanyotry.bin', '3do_arcade_saot.bin',
    ],
  },
  segacd: { file: 'segacd.zip', required: true, contents: ['bios_CD_E.bin', 'bios_CD_U.bin', 'bios_CD_J.bin'] },
  mastersystem: { file: 'mastersystem.zip', required: false, contents: ['bios_E.sms', 'bios_U.sms', 'bios_J.sms'] },
  amiga: {
    file: 'amiga.zip',
    required: true,
    contents: [
      'amiga-os-120.rom', 'amiga-os-130.rom', 'amiga-os-204.rom', 'amiga-os-205-a600.rom', 'amiga-os-310-a600.rom',
      'amiga-os-300-a1200.rom', 'amiga-os-310-a1200.rom', 'amiga-os-300-a4000.rom', 'amiga-os-310-a4000.rom',
      'amiga-os-130-cdtv-ext.rom', 'amiga-os-310-cd32.rom', 'amiga-os-310-cd32-ext.rom',
    ],
  },
  atari7800: { file: '7800 BIOS (U).rom', required: false, contents: ['7800 BIOS (U).rom'] },
  lynx: { file: 'lynxboot.img', required: true, contents: ['lynxboot.img'] },
  coleco: { file: 'colecovision.rom', required: true, contents: ['colecovision.rom'] },
  megadrive: { file: 'bios_MD.bin', required: false, contents: ['bios_MD.bin'] },
  gamegear: { file: 'bios.gg', required: false, contents: ['bios.gg'] },
  segasaturn: { file: 'saturn_bios.bin', required: false, contents: ['saturn_bios.bin'] },
  nds: {
    file: 'nds.zip',
    required: true,
    // bios7/bios9/firmware are required; the DSi files are optional extras.
    contents: ['bios7.bin', 'bios9.bin', 'firmware.bin', 'dsi_bios7.bin', 'dsi_bios9.bin', 'dsi_firmware.bin', 'dsi_nand.bin', 'dsi_sd_card.bin'],
  },
  c64: {
    file: 'c64.zip',
    required: false,
    contents: ['JiffyDOS_C64.bin', 'JiffyDOS_1541-II.bin', 'JiffyDOS_1571_repl310654.bin', 'JiffyDOS_1581.bin'],
  },
  c128: {
    file: 'c128.zip',
    required: false,
    contents: ['JiffyDOS_C128.bin', 'JiffyDOS_C64.bin', 'JiffyDOS_1541-II.bin', 'JiffyDOS_1571_repl310654.bin', 'JiffyDOS_1581.bin'],
  },
  // Game Boy, Game Boy Color and Game Boy Advance share one archive; the mGBA
  // core can use all four files.
  gb: { file: 'gb.zip', required: false, contents: ['gb_bios.bin', 'gbc_bios.bin', 'gba_bios.bin', 'sgb_bios.bin'] },
  gba: { file: 'gb.zip', required: false, contents: ['gb_bios.bin', 'gbc_bios.bin', 'gba_bios.bin', 'sgb_bios.bin'] },
  // nes.zip serves NES/Famicom (optional Game Genie) and the Famicom Disk
  // System, which requires disksys.rom.
  nes: { file: 'nes.zip', required: false, contents: ['disksys.rom', 'gamegenie.nes'] },
  fds: { file: 'nes.zip', required: true, contents: ['disksys.rom', 'gamegenie.nes'] },
  snes: { file: 'snes.zip', required: false, contents: ['BS-X.bin', 'STBIOS.bin'] },
};

const THEME_METADATA_BASE = 'themes/default/systems_data/metadata';

// systemId -> display name read from XML. Filled by loadSystemLabels().
const systemLabelCache = {};

function defaultLabel(systemId) {
  return systemId.charAt(0).toUpperCase() + systemId.slice(1);
}

// Finds the <systemName> tag case-insensitively (CSS selectors are
// case-sensitive in XML documents, so the elements are scanned by hand).
function findSystemNameTag(doc) {
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].tagName.toLowerCase() === 'systemname') {
      const text = all[i].textContent.trim();
      if (text) return text;
    }
  }
  return '';
}

// At startup, fetches the metadata XML in parallel only for the systems the
// user ACTUALLY has under games/roms/ (not every possible system) and caches
// <systemName>. If the file is missing (404) or cannot be parsed, that system
// silently keeps the default name derived from its folder name.
async function loadSystemLabels(systemIds) {
  await Promise.all(systemIds.map(async (id) => {
    try {
      const res = await fetch(`${THEME_METADATA_BASE}/${id}.xml`);
      if (!res.ok) return;
      const xmlText = await res.text();
      const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
      if (doc.querySelector('parsererror')) return;
      const name = findSystemNameTag(doc);
      if (name) systemLabelCache[id] = name;
    } catch (e) {
      // ignore silently; the default name is used
    }
  }));
}

// A system's display name, also found through its folder aliases (the BIOS
// key "lynx" is named by the theme's atarilynx.xml).
function systemLabelFor(systemId) {
  const aliases = getSystemDefinition(systemId)?.aliases || [];
  const found = [systemId, ...aliases].find((id) => systemLabelCache[id]);
  return found ? systemLabelCache[found] : defaultLabel(systemId);
}

function getSystemInfo(systemId) {
  const definition = getSystemDefinition(systemId);
  return {
    label: systemLabelFor(systemId),
    aliases: definition?.aliases || [systemId],
    core: definition?.core || null,
    supported: Boolean(definition?.core),
    biosKey: definition?.biosKey || null,
    bios: definition?.biosKey ? (BIOS_MAP[definition.biosKey] || null) : null,
  };
}
