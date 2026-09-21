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

// BIOS file names compiled from the official EmulatorJS system pages
// (emulatorjs.org/docs/systems/*). Games do not start at all without a
// "required: true" BIOS; most games run without a "required: false" one, but
// some features/games may break. Both kinds are passed to EJS_biosUrl when
// the file is present, and both are reported when missing.
//
// NOTE: Nintendo DS (melonDS) needs three separate files (bios7.bin,
// bios9.bin, firmware.bin). EmulatorJS can automatically extract a ZIP passed
// as EJS_biosUrl (confirmed in the RomM project documentation and in
// EmulatorJS's own changelog), so the three files are packed into one
// archive named "nds.zip".
// For systems with several region/hardware BIOS variants, instead of picking
// one file and guessing the region, a ZIP containing ALL of that system's
// BIOS alternatives is used; EmulatorJS extracts it and the core picks the
// one it needs.
const BIOS_MAP = {
  psx: { file: 'psx.zip', required: true },           // scph5500/5501/5502/7001/101.bin, PSXONPSP660.bin, etc. all in one
  '3do': { file: '3do.zip', required: true },          // panafz1/panafz10/goldstar/sanyotry/3do_arcade_saot.bin, etc. all in one
  segacd: { file: 'segacd.zip', required: true },      // bios_CD_U.bin + bios_CD_E.bin + bios_CD_J.bin
  mastersystem: { file: 'mastersystem.zip', required: false }, // bios_U.sms + bios_E.sms
  amiga: { file: 'amiga.zip', required: true },        // Kickstart ROMs for the different Amiga models
  atari7800: { file: '7800 BIOS (U).rom', required: false },
  lynx: { file: 'lynxboot.img', required: true },
  coleco: { file: 'colecovision.rom', required: true },
  megadrive: { file: 'bios_MD.bin', required: false },
  gamegear: { file: 'bios.gg', required: false },
  nds: { file: 'nds.zip', required: true },            // bios7.bin + bios9.bin + firmware.bin together
  c64: { file: 'c64.zip', required: false },
  c128: { file: 'c128.zip', required: false },
  gb: { file: 'gb.zip', required: false },
  gba: { file: 'gb.zip', required: false }, // the gba core (mGBA) also runs GB/GBC ROMs and shares the same BIOS pool
  nes: { file: 'nes.zip', required: false },  // Famicom BIOS variants
  snes: { file: 'snes.zip', required: false }, // Super Famicom BIOS variants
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

function getSystemInfo(systemId) {
  const definition = getSystemDefinition(systemId);
  return {
    label: systemLabelCache[systemId] || defaultLabel(systemId),
    core: definition?.core || null,
    supported: Boolean(definition?.core),
    bios: definition?.biosKey ? (BIOS_MAP[definition.biosKey] || null) : null,
  };
}
