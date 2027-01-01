// The single source of truth for Lobby240p settings, shared by the server and
// the browser. Each definition drives validation (server), the settings menu
// (browser) and, for player settings, the EmulatorJS parameter mapping. Adding
// a setting means adding one definition here.
//
// Resolution order for a game: game -> system -> global -> schema default.
(function exposeSettingsSchema(root, factory) {
  'use strict';

  const isNode = typeof module === 'object' && module.exports;
  const conf = isNode ? require('./settingsConf') : root?.LobbySettingsConf;
  const runtime = isNode ? require('./emulatorjsRuntime') : root?.LobbyEmulatorJsRuntime;
  const systems = isNode ? require('./systemDefinitions') : root?.LobbySystemDefinitions;
  const api = factory(conf, runtime, systems);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbySettingsSchema = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createSettingsSchemaApi(conf, runtime, systems) {
  'use strict';

  const LEVELS = Object.freeze(['global', 'system', 'game']);
  // The sections of the settings screen (and of the default file), in order.
  // The screen adds its own sections for actions and reports (library data,
  // Library Health, reset).
  const CATEGORIES = Object.freeze(['previews', 'player', 'shaders', 'saves', 'cheats', 'emulatorjs', 'interface', 'list', 'collections', 'library-folders', 'library-data', 'network']);

  // type: boolean | integer | enum | string | version (an EmulatorJS 4.x version)
  //       | folder (an absolute path, or empty for none)
  // labels: optional display names for enum values
  // step: for integers, the increment the menu cycles through (min..max)

  // The CRT shaders EmulatorJS 4.2.3 ships (EJS_defaultOptions.shader values).
  const SHADER_LABELS = {
    none: 'NONE',
    'crt-easymode.glslp': 'CRT EASYMODE',
    'crt-geom.glslp': 'CRT GEOM',
    'crt-aperture.glslp': 'CRT APERTURE',
    'crt-mattias.glslp': 'CRT MATTIAS',
    'crt-beam': 'CRT BEAM',
    'crt-caligari': 'CRT CALIGARI',
    'crt-lottes': 'CRT LOTTES',
    'crt-yeetron': 'CRT YEETRON',
    'crt-zfast': 'CRT ZFAST',
  };
  // System lines every new settings file starts with, restored by RESET.
  // They are lines in the file, not built-in defaults, so they win over a
  // global value (a global CRT shader must not reach the PSP).
  // A line names one id of a system; it applies to every folder id of that
  // system (resolveSettings), so megadrive also reaches a segaMD folder.
  // The global shader is the light crt-zfast, so a system added later (or
  // one Lobby240p does not know) starts at full speed; the 8-bit consoles
  // and older get crt-geom, whose curvature and mask suit their small
  // pictures and whose cost their light cores carry (the maintainer's
  // measuring round, 2026-12-04; Phase 7.10a). The PSP's LCD gets none.
  const EIGHT_BIT_SHADER_NOTE = '8-bit consoles and older: the fuller CRT GEOM suits their small pictures; everything else uses the light CRT ZFAST.';
  const SYSTEM_DEFAULTS = Object.freeze([
    { systemId: 'psp', key: 'player.shader', value: 'none', note: 'The PSP had an LCD screen: no CRT shader.' },
    ...['nes', 'fds', 'mastersystem', 'atari2600', 'atari5200', 'atari7800', 'coleco', 'pcengine']
      .map((systemId) => ({ systemId, key: 'player.shader', value: 'crt-geom.glslp', note: EIGHT_BIT_SHADER_NOTE })),
  ].map(Object.freeze));
  // levels: where the setting may be overridden
  // ejs: EmulatorJS mapping (added by the player phases); null when unused
  const DEFINITIONS = Object.freeze([
    {
      key: 'preview.crt',
      type: 'boolean',
      default: true,
      levels: ['global', 'system'],
      category: 'previews',
      label: 'CRT preview effect',
      help: 'Apply the WebGL CRT filter to preview videos.',
    },
    {
      key: 'preview.autoplay',
      type: 'boolean',
      default: true,
      levels: ['global', 'system'],
      category: 'previews',
      label: 'Autoplay preview video',
      help: 'Play a game\'s preview video when it is selected.',
    },
    {
      key: 'preview.audio',
      type: 'boolean',
      default: false,
      levels: ['global'],
      category: 'previews',
      label: 'Preview video sound',
      help: 'Play preview videos with sound.',
    },
    {
      key: 'player.mode',
      type: 'enum',
      values: ['inline', 'popup'],
      labels: { inline: 'IN PAGE', popup: 'POPUP WINDOW' },
      default: 'inline',
      levels: ['global'],
      category: 'player',
      label: 'Player window',
      help: 'IN PAGE plays inside Lobby240p. POPUP WINDOW opens a separate window (useful with two monitors).',
    },
    {
      key: 'player.shader',
      type: 'enum',
      values: Object.keys(SHADER_LABELS),
      labels: SHADER_LABELS,
      // Light enough for every system; the 8-bit ones and the PSP get their
      // own lines in the default file (SYSTEM_DEFAULTS, Phase 7.10a).
      default: 'crt-zfast',
      levels: ['global', 'system', 'game'],
      category: 'shaders',
      label: 'Game shader',
      help: 'EmulatorJS video shader applied to the running game.',
    },
    {
      key: 'player.fullscreenOnLaunch',
      type: 'enum',
      values: ['off', 'on'],
      labels: { off: 'OFF', on: 'ON' },
      // Until Phase 7.5c on/off (true), then TV + GAME (tv) or GAME ONLY
      // (game) until the frames went in Phase 7.9a: all of them read as ON.
      aliases: { true: 'on', false: 'off', tv: 'on', game: 'on' },
      default: 'off',
      levels: ['global', 'system', 'game'],
      category: 'player',
      label: 'Fullscreen on launch',
      help: 'Start games in fullscreen. The game fills the window either way.',
    },
    {
      key: 'player.volume',
      type: 'integer',
      min: 0,
      max: 100,
      step: 10,
      default: 50,
      levels: ['global', 'game'],
      category: 'player',
      label: 'Game volume',
      help: 'Starting volume of games, 0-100.',
    },
    {
      key: 'player.showPerformance',
      type: 'boolean',
      default: false,
      levels: ['global'],
      category: 'player',
      label: 'Performance readout',
      help: 'Show the game\'s frame rate, the screen\'s, the core, threads, shader and canvas size in a corner of the game.',
    },
    {
      key: 'player.autosaveOnExit',
      type: 'boolean',
      default: false,
      levels: ['global', 'system', 'game'],
      category: 'saves',
      label: 'Autosave on exit',
      help: 'Leaving a game saves it to its autosave slot (CONTINUE starts from the newest save).',
    },
    {
      key: 'saves.keepStates',
      type: 'integer',
      min: 1,
      max: 50,
      step: 1,
      default: 10,
      levels: ['global', 'game'],
      category: 'saves',
      label: 'Save states kept',
      help: 'Manual save states kept per game; the oldest is removed. The autosave slot is separate.',
    },
    {
      key: 'emulatorjs.source',
      type: 'enum',
      values: ['auto', 'online', 'offline'],
      default: 'auto',
      levels: ['global'],
      category: 'emulatorjs',
      label: 'EmulatorJS source',
      help: 'AUTO uses an installed runtime when it has the core, else the CDN. ONLINE always uses the CDN. OFFLINE never uses the network.',
    },
    {
      key: 'emulatorjs.version',
      type: 'version',
      default: runtime.REFERENCE_VERSION,
      levels: ['global', 'system', 'game'],
      category: 'emulatorjs',
      label: 'EmulatorJS version',
      help: `Version used to run games. ${runtime.REFERENCE_VERSION} is the one Lobby240p is tested with.`,
    },
    {
      // Per system by nature: the cores differ from system to system.
      key: 'emulatorjs.core',
      type: 'core',
      default: 'default',
      levels: ['system', 'game'],
      category: 'emulatorjs',
      label: 'EmulatorJS core',
      help: 'The emulator core of a system or game: DEFAULT is the EmulatorJS version\'s own choice. A core chosen in EmulatorJS\'s own menu for a game still wins.',
    },
    {
      key: 'emulatorjs.threads',
      type: 'enum',
      values: ['auto', 'on', 'off'],
      labels: { auto: 'AUTO', on: 'ON', off: 'OFF' },
      default: 'auto',
      levels: ['global', 'system', 'game'],
      category: 'emulatorjs',
      label: 'Threads',
      help: 'ON runs the threaded build of the core, which can use more than one processor core. AUTO uses it only where the core needs it (PSP). OFF never, except there. A choice in EmulatorJS\'s own menu still wins.',
    },
    {
      key: 'ui.fullscreenPrompt',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'interface',
      label: 'Fullscreen prompt',
      help: 'Offer fullscreen on the start screen.',
    },
    {
      key: 'ui.helpBar',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'interface',
      label: 'Controls help bar',
      help: 'Show the keys and gamepad buttons of the current screen at the bottom. OFF: only while the mouse moves.',
    },
    {
      key: 'ui.demoPrompt',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'library-data',
      label: 'Empty library question',
      help: 'Ask for your games folder, and offer the demo library, when the library has no games.',
    },
    {
      key: 'ui.searchGrid',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'interface',
      label: 'Search grid',
      help: 'When a search leaves as many games as fit, show them as a grid of pictures instead of a list. ← → then move within the grid; Esc clears the search.',
    },
    {
      key: 'ui.attractMode',
      type: 'enum',
      values: ['off', '2', '5', '10'],
      labels: { off: 'OFF', 2: 'AFTER 2 MIN', 5: 'AFTER 5 MIN', 10: 'AFTER 10 MIN' },
      default: '5',
      levels: ['global'],
      category: 'interface',
      label: 'Attract mode',
      help: 'After this long without input, show videos of random games from the whole library. ENTER goes to the game shown; any other key goes back.',
    },
    {
      key: 'ui.sounds',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'interface',
      label: 'Interface sounds',
      help: 'Short retro sounds when you move, choose, go back, mark a Favorite or start a game. Never while a game runs.',
    },
    {
      key: 'ui.soundVolume',
      type: 'integer',
      min: 0,
      max: 100,
      step: 10,
      default: 40,
      levels: ['global'],
      category: 'interface',
      label: 'Interface sound volume',
      help: 'How loud the interface sounds are (0 is silent). Game sound has its own volume.',
    },
    {
      key: 'list.sort',
      type: 'enum',
      values: ['default', 'name', 'year', 'rating', 'lastplayed', 'playcount', 'playtime'],
      labels: {
        default: 'LIST ORDER', name: 'NAME', year: 'YEAR', rating: 'RATING',
        lastplayed: 'LAST PLAYED', playcount: 'PLAY COUNT', playtime: 'PLAY TIME',
      },
      default: 'default',
      levels: ['global'],
      category: 'list',
      label: 'Sort',
      help: 'How every game list is sorted. LIST ORDER keeps each list\'s own order: the gamelist\'s on a system, the card\'s on a collection (LAST PLAYED by recency …). NAME A–Z, YEAR oldest first; RATING, LAST PLAYED, PLAY COUNT and PLAY TIME highest first.',
    },
    {
      key: 'list.view',
      type: 'enum',
      values: ['auto', 'list', 'grid'],
      labels: { auto: 'AUTO', list: 'LIST', grid: 'GRID' },
      default: 'auto',
      levels: ['global', 'system'],
      category: 'list',
      label: 'View',
      help: 'LIST shows names, GRID shows the games\' pictures. AUTO picks GRID for a system or card whose games mostly (70 %) have pictures in the gamelist. In a grid ← → move between games and L1/R1 · PgUp/PgDn change the system. With LIST a search with few results still shows a grid.',
    },
    {
      key: 'library.group',
      type: 'boolean',
      default: false,
      levels: ['global'],
      category: 'list',
      label: 'Group versions (1G1R)',
      help: 'One row per game: versions whose names differ only in region and revision tags ((USA), (Europe), (Rev 1), [!]) are grouped. The row shows the last played version, else the preferred region; the GAME MENU\'s VERSIONS picks another.',
    },
    {
      key: 'library.region',
      type: 'enum',
      values: ['usa', 'europe', 'japan'],
      labels: { usa: 'USA', europe: 'EUROPE', japan: 'JAPAN' },
      default: 'usa',
      levels: ['global'],
      category: 'list',
      label: 'Preferred region',
      help: 'The version a grouped row shows when none was played: this region first, then World, then the other regions.',
    },
    {
      key: 'server.lan',
      type: 'boolean',
      default: false,
      levels: ['global'],
      category: 'network',
      label: 'LAN access',
      help: 'Other devices on your home network open Lobby240p and play there, each after pairing with a code. The connection is not encrypted: only for a network you trust.',
    },
    {
      key: 'cheats.folder',
      type: 'folder',
      default: '',
      levels: ['global'],
      category: 'cheats',
      label: 'Cheats folder',
      help: 'A folder of cheat files you have (read only): RetroArch\'s cheats folder with a folder per system (.cht), FBNeo\'s arcade cheats (.ini), or a folder that holds them.',
    },
    {
      key: 'cheats.version',
      type: 'string',
      default: '',
      maxLength: 200,
      levels: ['game'],
      category: 'cheats',
      inPlayer: true, // chosen in the pause menu: no row in THIS GAME
      label: 'Cheats of',
      help: 'The name of the cheat file chosen for a game under WHICH VERSION? in the pause menu, without .cht.',
    },
    {
      key: 'library.folder',
      type: 'folder',
      default: '',
      levels: ['global', 'system'],
      category: 'library-folders',
      label: 'Library folder',
      help: 'Games outside the Lobby240p folder, played where they are (read only). Global: a folder with roms/ and bios/ side by side, or with the system folders directly. For one system: its folder, whatever its name. A system with a folder replaces the same system in games/roms/.',
    },
    {
      key: 'collections.show.allgames',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'collections',
      label: 'All Games card',
      help: 'Show the ALL GAMES card in the system carousel: every game of the systems that can be played.',
    },
    {
      key: 'collections.show.favorites',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'collections',
      label: 'Favorites card',
      help: 'Show the FAVORITES card in the system carousel: your Favorite games.',
    },
    {
      key: 'collections.show.lastplayed',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'collections',
      label: 'Last Played card',
      help: 'Show the LAST PLAYED card in the system carousel: the 50 games played most recently.',
    },
    {
      key: 'collections.show.mostplayed',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'collections',
      label: 'Most Played card',
      help: 'Show the MOST PLAYED card in the system carousel: games by how often they were played.',
    },
    {
      key: 'collections.show.neverplayed',
      type: 'boolean',
      // Off by default since Phase 7.5d (the maintainer's choice).
      default: false,
      levels: ['global'],
      category: 'collections',
      label: 'Never Played card',
      help: 'Show the NEVER PLAYED card in the system carousel: games never launched.',
    },
    {
      key: 'collections.show.forgotten',
      type: 'boolean',
      // Off by default since Phase 7.5d (the maintainer's choice).
      default: false,
      levels: ['global'],
      category: 'collections',
      label: 'Forgotten card',
      help: 'Show the FORGOTTEN card in the system carousel: games not played for 90 days.',
    },
    {
      key: 'collections.show.genres',
      type: 'boolean',
      default: false,
      levels: ['global'],
      category: 'collections',
      label: 'Genre cards',
      help: 'Show a card for each main genre (Action, Fighting, Platform…) and one for games with 2 or more players, each with the games of every system.',
    },
    {
      key: 'collections.position',
      type: 'enum',
      values: ['start', 'end'],
      labels: { start: 'BEFORE THE SYSTEMS', end: 'AFTER THE SYSTEMS' },
      // After the systems by default since Phase 7.5d.
      default: 'end',
      levels: ['global'],
      category: 'collections',
      label: 'Card position',
      help: 'Where the collection cards stand in the system carousel.',
    },
    {
      key: 'collections.hideEmpty',
      type: 'boolean',
      default: true,
      levels: ['global'],
      category: 'collections',
      label: 'Hide empty cards',
      help: 'Leave out a card with no games yet (no Favorites, nothing played). NEVER PLAYED shows while there are games.',
    },
  ].map((definition) => Object.freeze({
    ejs: null,
    ...definition,
    levels: Object.freeze([...definition.levels]),
    ...(definition.values ? { values: Object.freeze([...definition.values]) } : {}),
    ...(definition.labels ? { labels: Object.freeze({ ...definition.labels }) } : {}),
  })));

  const byKey = new Map(DEFINITIONS.map((definition) => [definition.key, definition]));

  // Settings that no longer exist. A line with one is left in the file but
  // ignored without an issue: it was valid when it was written.
  // player.confirmExit: removed with the pause menu (Phase 7.0d, 2026-09-28).
  // Settings that no longer exist: a line naming one is ignored silently.
  // ui.language went with the decision that Lobby240p is English only.
  // Settings that no longer exist; a leftover line is ignored without an
  // issue. The frames went in Phase 7.9a with their four settings.
  const RETIRED_KEYS = Object.freeze([
    'player.confirmExit', 'ui.language',
    'player.layout', 'player.frame', 'player.arcadeScreen', 'player.consoleTv',
  ]);

  function getDefinition(key) {
    return byKey.get(key) || null;
  }

  // Parses the text form of a value. Returns { ok: true, value } or
  // { ok: false, error }.
  function parseValue(definition, text) {
    if (typeof text !== 'string') return { ok: false, error: 'value must be text' };
    const value = text.trim();
    switch (definition.type) {
      case 'boolean': {
        const lower = value.toLowerCase();
        if (lower === 'true') return { ok: true, value: true };
        if (lower === 'false') return { ok: true, value: false };
        return { ok: false, error: 'expected true or false' };
      }
      case 'integer': {
        if (!/^-?\d+$/.test(value)) return { ok: false, error: 'expected a whole number' };
        const number = Number(value);
        if (!Number.isSafeInteger(number)) return { ok: false, error: 'number out of range' };
        if (definition.min !== undefined && number < definition.min) return { ok: false, error: `minimum is ${definition.min}` };
        if (definition.max !== undefined && number > definition.max) return { ok: false, error: `maximum is ${definition.max}` };
        return { ok: true, value: number };
      }
      case 'enum': {
        // An old spelling of a value (aliases) reads as its new one.
        const resolved = Object.hasOwn(definition.aliases || {}, value) ? definition.aliases[value] : value;
        return definition.values.includes(resolved)
          ? { ok: true, value: resolved }
          : { ok: false, error: `expected one of: ${definition.values.join(', ')}` };
      }
      // A core name; whether the version has it is checked at launch.
      case 'core':
        return /^[a-z0-9_]{1,40}$/.test(value)
          ? { ok: true, value }
          : { ok: false, error: 'expected default or an EmulatorJS core name such as melonds' };
      case 'version':
        return runtime.isValidVersion(value)
          ? { ok: true, value }
          : { ok: false, error: 'expected an EmulatorJS 4.x version such as 4.2.3' };
      case 'string': {
        const maxLength = definition.maxLength || 256;
        if (value.length > maxLength) return { ok: false, error: `longer than ${maxLength} characters` };
        if (/[\0\r\n]/.test(value)) return { ok: false, error: 'contains control characters' };
        return { ok: true, value };
      }
      // An absolute path: /… (macOS, Linux), C:\… or \\server\share (Windows).
      case 'folder': {
        if (value === '') return { ok: true, value };
        if (value.length > 1024) return { ok: false, error: 'longer than 1024 characters' };
        if (/[\0-\x1f]/.test(value)) return { ok: false, error: 'contains control characters' };
        return /^(?:\/|[A-Za-z]:[\\/]|\\\\[^\\])/.test(value)
          ? { ok: true, value }
          : { ok: false, error: 'expected a full path such as /Volumes/USB/roms or D:\\roms' };
      }
      default:
        return { ok: false, error: 'unsupported setting type' };
    }
  }

  // Validates a typed value (from JSON) and returns its text form, or null.
  function formatValue(definition, value) {
    let text;
    if (definition.type === 'boolean') {
      if (typeof value !== 'boolean') return null;
      text = String(value);
    } else if (definition.type === 'integer') {
      if (!Number.isSafeInteger(value)) return null;
      text = String(value);
    } else {
      if (typeof value !== 'string') return null;
      text = value.trim();
      if (definition.type === 'folder' && text !== value) return null; // another folder's path
    }
    return parseValue(definition, text).ok ? text : null;
  }

  // Splits a parsed conf model into typed, applicable entries and issues. An
  // issue never changes the file; it is reported (e.g. in Library Health).
  function analyzeConf(model) {
    const entries = [];
    const issues = [];
    model.lines.forEach((line, index) => {
      const lineNumber = index + 1;
      if (line.type === 'invalid') {
        issues.push({ line: lineNumber, text: line.raw.trim(), reason: `Invalid line: ${line.reason}` });
        return;
      }
      if (line.type !== 'entry' || RETIRED_KEYS.includes(line.key)) return;
      const definition = getDefinition(line.key);
      if (!definition) {
        issues.push({ line: lineNumber, text: line.raw.trim(), reason: `Unknown setting "${line.key}"` });
        return;
      }
      if (!definition.levels.includes(line.scope.level)) {
        issues.push({
          line: lineNumber,
          text: line.raw.trim(),
          reason: `"${line.key}" cannot be set per ${line.scope.level}`,
        });
        return;
      }
      const parsed = parseValue(definition, line.value);
      if (!parsed.ok) {
        issues.push({ line: lineNumber, text: line.raw.trim(), reason: `Invalid value for "${line.key}": ${parsed.error}` });
        return;
      }
      entries.push({ scope: line.scope, key: line.key, value: parsed.value, line: lineNumber });
    });
    return { entries, issues };
  }

  // Game-level settings are keyed by the ROM path relative to its system
  // folder. Gamelists may point elsewhere under games/; those keep their raw
  // root-relative path so the key still identifies exactly one ROM.
  function gamePathFor(systemId, romPath) {
    if (typeof romPath !== 'string' || romPath.length === 0) return null;
    const prefix = `/games/roms/${systemId}/`;
    const gamePath = romPath.startsWith(prefix) ? romPath.slice(prefix.length) : romPath;
    return conf.isValidGamePath(gamePath) ? gamePath : null;
  }

  // The ROM path of a game-level setting: gamePathFor the other way round.
  function romPathFor(systemId, gamePath) {
    return gamePath.startsWith('/') ? gamePath : `/games/roms/${systemId}/${gamePath}`;
  }

  // Resolves every setting for an optional system/game context. Returns
  // { [key]: { value, source } } where source is game|system|global|default.
  // Two folder ids of one system (systemDefinitions.js aliases).
  function sameSystem(a, b) {
    if (!a || !b || !systems?.getSystemDefinition) return false;
    const first = systems.getSystemDefinition(a);
    return !!first && first.aliases === systems.getSystemDefinition(b)?.aliases;
  }

  function resolveSettings(entries, context = {}) {
    const systemId = context.systemId || null;
    const gamePath = context.gamePath || null;
    const result = {};
    for (const definition of DEFINITIONS) {
      result[definition.key] = { value: definition.default, source: 'default' };
    }
    // A system line for another id of the same system (megadrive for a
    // segaMD folder, Phase 7.9d) applies too, below one for the folder's own id.
    const rank = { global: 1, sameSystem: 2, system: 3, game: 4 };
    const bestRank = {};
    for (const entry of entries) {
      const { scope } = entry;
      let level = null;
      if (scope.level === 'global') level = 'global';
      else if (scope.level === 'system' && scope.systemId === systemId) level = 'system';
      else if (scope.level === 'system' && sameSystem(scope.systemId, systemId)) level = 'sameSystem';
      else if (scope.level === 'game' && scope.systemId === systemId && scope.gamePath === gamePath) level = 'game';
      if (!level || !(entry.key in result)) continue;
      // Later lines win within the same level; a more specific level always wins.
      if ((bestRank[entry.key] || 0) <= rank[level]) {
        bestRank[entry.key] = rank[level];
        result[entry.key] = { value: entry.value, source: scope.level };
      }
    }
    return result;
  }

  // Validates one requested change (from the settings API or menu). Returns
  // { ok: true, scope, key, text } where text is null for "reset to
  // inherited", or { ok: false, error }.
  function validateChange(change) {
    if (!change || typeof change !== 'object' || Array.isArray(change)) {
      return { ok: false, error: 'change must be an object' };
    }
    const definition = getDefinition(change.key);
    if (!definition) return { ok: false, error: `unknown setting "${String(change.key)}"` };
    if (!LEVELS.includes(change.level) || !definition.levels.includes(change.level)) {
      return { ok: false, error: `"${definition.key}" cannot be set per ${String(change.level)}` };
    }

    let scope;
    if (change.level === 'global') {
      scope = conf.globalScope();
    } else if (!conf.isValidSystemId(change.systemId)) {
      return { ok: false, error: 'invalid system id' };
    } else if (change.level === 'system') {
      scope = conf.systemScope(change.systemId);
    } else if (!conf.isValidGamePath(change.gamePath)) {
      return { ok: false, error: 'invalid game path' };
    } else {
      scope = conf.gameScope(change.systemId, change.gamePath);
    }

    if (change.value === null) return { ok: true, scope, key: definition.key, text: null };
    const text = formatValue(definition, change.value);
    if (text === null) return { ok: false, error: `invalid value for "${definition.key}"` };
    return { ok: true, scope, key: definition.key, text };
  }

  // Text for a brand-new settings file: every setting listed as a commented
  // default so the file documents itself for hand editing.
  function createDefaultConfText() {
    const lines = [
      '# Lobby240p settings',
      '#',
      '# Format: <scope>.<setting>=<value>, where <scope> is one of',
      '#   global                     all systems',
      '#   <system>                   one system, by folder ID (e.g. snes)',
      '#   <system>["<game path>"]    one game, by path inside the system folder',
      '#                              (e.g. snes["Chrono Trigger.sfc"])',
      '# More specific scopes win: game > system > global > built-in default.',
      '# Lines starting with # are comments. Edit while Lobby240p is not running,',
      '# or use the SETTINGS menu. Invalid lines are ignored and shown in',
      '# LIBRARY HEALTH.',
    ];
    for (const category of CATEGORIES) {
      const definitions = DEFINITIONS.filter((definition) => definition.category === category);
      if (definitions.length === 0) continue;
      lines.push('', `# --- ${category.toUpperCase()} ---`);
      for (const definition of definitions) {
        const values = definition.type === 'enum'
          ? definition.values.join(' | ')
          : definition.type === 'boolean' ? 'true | false'
            : definition.type === 'core' ? 'default | a core name'
              : definition.type === 'folder' ? 'a full path, empty for none' : definition.type;
        const levels = definition.levels.join(', ');
        lines.push(`# ${definition.label}: ${definition.help} [${values}] (levels: ${levels})`);
        // A setting without a global value is shown for one system or game.
        const example = definition.levels.includes('global') ? 'global' : definition.levels.includes('system') ? '<system>' : '<system>["<game file>"]';
        lines.push(`# ${example}.${definition.key}=${formatValue(definition, definition.default)}`);
      }
    }
    lines.push('', '# --- SYSTEM DEFAULTS ---');
    let note = null;
    for (const entry of SYSTEM_DEFAULTS) {
      if (entry.note !== note) lines.push(`# ${entry.note}`);
      note = entry.note;
      lines.push(`${entry.systemId}.${entry.key}=${formatValue(getDefinition(entry.key), entry.value)}`);
    }
    return lines.join('\n') + '\n';
  }

  return Object.freeze({
    LEVELS,
    CATEGORIES,
    DEFINITIONS,
    RETIRED_KEYS,
    getDefinition,
    parseValue,
    formatValue,
    analyzeConf,
    gamePathFor,
    romPathFor,
    resolveSettings,
    validateChange,
    createDefaultConfText,
    SYSTEM_DEFAULTS,
  });
}));
