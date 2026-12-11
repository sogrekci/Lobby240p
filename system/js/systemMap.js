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

// BIOS files per system come from system/data/bios.json (Phase 6), shared
// with the server's BIOS check (biosCheck.js). Filled by loadBiosManifest().
//
// `file` is the single file Lobby240p passes as EJS_biosUrl. Where a system
// has several BIOS files (regions, hardware models), `file` is a ZIP
// containing them: EmulatorJS 4.2.3 decompresses a BIOS archive and writes
// every member, by base name, next to the core (emulator.js
// downloadGameFile), so the core finds the file it needs. This behavior is
// not described in the EmulatorJS options documentation; re-check it
// whenever the pinned EmulatorJS version changes.
//
// `required: true` means games generally do not start without it. Missing
// required BIOS is reported but never blocks PLAY, because some cores fall
// back to built-in HLE code (e.g. many PlayStation games run without BIOS).
const BIOS_MAP = {};

async function loadBiosManifest() {
  try {
    const response = await fetch('data/bios.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    for (const entry of manifest?.files || []) {
      for (const [systemId, rule] of Object.entries(entry.systems || {})) {
        BIOS_MAP[systemId] = Object.freeze({ file: entry.file, required: rule.required === true });
      }
    }
  } catch (error) {
    // Without the manifest no BIOS is passed to EmulatorJS; games that need
    // one report it in the player and LIBRARY HEALTH still checks on the server.
    console.error('BIOS manifest could not be loaded:', error);
  }
}

const THEME_METADATA_BASE = 'themes/default/systems_data/metadata';

// systemId -> display name read from XML. Filled by loadSystemLabels().
const systemLabelCache = {};

// Labels for ids the theme does not describe: the collection cards and
// custom collections set theirs (collectionCards.js); theme metadata, where
// it is loaded, wins.
const fallbackSystemLabels = {};

function setFallbackSystemLabel(systemId, label) {
  fallbackSystemLabels[systemId] = label;
}

function defaultLabel(systemId) {
  return fallbackSystemLabels[systemId] || systemId.charAt(0).toUpperCase() + systemId.slice(1);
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
