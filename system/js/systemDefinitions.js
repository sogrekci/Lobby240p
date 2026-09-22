(function exposeSystemDefinitions(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbySystemDefinitions = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createSystemDefinitions() {
  'use strict';

  // Filesystem/theme folder IDs are Lobby240p identities. EmulatorJS core IDs
  // are a separate namespace with significant casing. This is the one shared
  // alias contract consumed by both the browser launcher and server ROM policy.
  const EMULATORJS_CORE_IDS = Object.freeze([
    'nes', 'snes', 'gb', 'gba', 'vb', 'nds', 'a5200', 'mame2003',
    'arcade', 'psx', 'jaguar', 'lynx', 'segaSaturn', 'segaMD',
    'segaGG', 'segaCD', 'n64', '3do', 'atari7800', 'atari2600',
    'sega32x', 'segaMS', 'c64', 'c128', 'pet', 'plus4', 'vic20',
    'amiga', 'coleco', 'pce', 'pcfx', 'ngp', 'ws', 'dos', 'psp', '3ds',
  ]);
  const emulatorJsCoreIdSet = new Set(EMULATORJS_CORE_IDS);

  const definitions = Object.create(null);

  function define(ids, core, romPolicy, biosKey = null) {
    if (core !== null && !emulatorJsCoreIdSet.has(core)) {
      throw new Error(`Unsupported EmulatorJS core in system definition: ${core}`);
    }
    const aliases = Object.freeze([...ids]);
    for (const id of ids) {
      definitions[id] = Object.freeze({ id, core, romPolicy, biosKey, aliases });
    }
  }

  define(['nes', 'famicom'], 'nes', 'nes', 'nes');
  // Famicom Disk System games cannot boot without disksys.rom.
  define(['fds'], 'nes', 'nes', 'fds');
  define(['snes', 'sfc'], 'snes', 'snes', 'snes');
  define(['gb', 'gbc'], 'gb', 'gb', 'gb');
  define(['gba'], 'gba', 'gba', 'gba');
  define(['n64'], 'n64', 'n64');
  define(['nds'], 'nds', 'nds', 'nds');
  define(['virtualboy', 'vb'], 'vb', 'vb');

  define(['megadrive', 'genesis', 'segamd'], 'segaMD', 'segaMd', 'megadrive');
  define(['sega32x', '32x'], 'sega32x', 'sega32x');
  define(['mastersystem', 'segams'], 'segaMS', 'segaMs', 'mastersystem');
  define(['gamegear', 'segagg'], 'segaGG', 'segaGg', 'gamegear');
  define(['segacd'], 'segaCD', 'disc', 'segacd');
  define(['segasaturn', 'saturn'], 'segaSaturn', 'disc', 'segasaturn');

  define(['atari2600'], 'atari2600', 'atari2600');
  define(['atari5200', 'a5200'], 'a5200', 'atari5200');
  define(['atari7800'], 'atari7800', 'atari7800', 'atari7800');
  define(['jaguar', 'atarijaguar'], 'jaguar', 'jaguar');
  define(['lynx', 'atarilynx'], 'lynx', 'lynx', 'lynx');

  define(['coleco', 'colecovision'], 'coleco', 'coleco', 'coleco');
  define(['pcengine', 'pce'], 'pce', 'pce');
  define(['pcfx'], 'pcfx', 'disc');
  define(['neogeopocket', 'ngp'], 'ngp', 'ngp');
  define(['wonderswan', 'wonderswancolor', 'ws'], 'ws', 'ws');

  define(['c64'], 'c64', 'c64', 'c64');
  define(['c128'], 'c128', 'c64', 'c128');
  define(['pet'], 'pet', 'c64');
  define(['plus4'], 'plus4', 'c64');
  define(['vic20'], 'vic20', 'c64');
  define(['amiga'], 'amiga', 'amiga', 'amiga');

  define(['ps1', 'psx'], 'psx', 'psx', 'psx');
  define(['3do'], '3do', 'disc', '3do');
  define(['psp'], 'psp', 'psp');
  define(['3ds'], '3ds', 'threeDs');
  define(['arcade', 'fbneo'], 'arcade', 'archive');
  define(['mame', 'mame2003'], 'mame2003', 'archive');
  define(['dos'], 'dos', 'archive');

  // This Batocera theme ID has a conservative disc scan policy, but current
  // EmulatorJS documentation has no Sega CD 32X target core. Keep it visible
  // and classifiable without pretending that it is launchable.
  define(['segacd32x'], null, 'disc');

  const SYSTEM_DEFINITIONS = Object.freeze(definitions);

  function normalizeSystemId(systemId) {
    return String(systemId || '').toLowerCase();
  }

  function getSystemDefinition(systemId) {
    return SYSTEM_DEFINITIONS[normalizeSystemId(systemId)] || null;
  }

  return Object.freeze({
    EMULATORJS_CORE_IDS,
    SYSTEM_DEFINITIONS,
    normalizeSystemId,
    getSystemDefinition,
  });
}));
