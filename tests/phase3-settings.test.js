'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase3-settings-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const conf = require('../system/js/settingsConf');
const schema = require('../system/js/settingsSchema');
const { server, HOST, MAX_SETTINGS_BODY_BYTES } = require('../system/server');

const SETTINGS_DIR = path.join(ARCHIVE, 'settings');
const CONF_PATH = path.join(SETTINGS_DIR, 'lobby240p.conf');

let baseUrl;
test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${server.address().port}`;
});

test.after(async () => {
  await closeServer(server);
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

function resetConf(text = null) {
  fs.rmSync(SETTINGS_DIR, { recursive: true, force: true });
  if (text !== null) {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(CONF_PATH, text);
  }
}

async function getSettings() {
  const response = await fetch(`${baseUrl}/api/settings`);
  assert.equal(response.status, 200);
  return response.json();
}

async function putSettings(body) {
  const response = await fetch(`${baseUrl}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

// ---------- file format ----------

test('conf lines parse into entries, comments, blanks and invalid lines', () => {
  const model = conf.parseConf([
    '# comment',
    '; also a comment',
    '',
    'global.preview.crt=false',
    '  snes.preview.autoplay = true  ',
    'snes["Chrono \\"T\\" \\\\ 100%.sfc"].preview.crt=true',
    'nes["../../demo/demogame.zip"].preview.crt=false',
    'global.preview.crt',
    'bad scope.preview.crt=true',
    'snes["unterminated].preview.crt=true',
    'global.nokey=1',
    'global.x.y=value # with hash',
  ].join('\n'));

  const types = model.lines.map((line) => line.type);
  assert.deepEqual(types, [
    'comment', 'comment', 'blank', 'entry', 'entry', 'entry', 'entry',
    'invalid', 'invalid', 'invalid', 'invalid', 'entry',
  ]);
  assert.deepEqual(model.lines[4].scope, { level: 'system', systemId: 'snes', gamePath: null });
  assert.equal(model.lines[4].value, 'true');
  assert.deepEqual(model.lines[5].scope, { level: 'game', systemId: 'snes', gamePath: 'Chrono "T" \\ 100%.sfc' });
  assert.equal(model.lines[6].scope.gamePath, '../../demo/demogame.zip');
  assert.equal(model.lines[11].value, 'value # with hash');
});

test('serializing an unchanged model reproduces the file, including CRLF and a missing final newline', () => {
  for (const text of ['a=1\n# c\n\nglobal.preview.crt=true\n', 'global.preview.crt=true\r\n# c\r\n', 'global.preview.crt=true', '']) {
    assert.equal(conf.serializeConf(conf.parseConf(text)), text, JSON.stringify(text));
  }
  assert.equal(conf.serializeConf(conf.parseConf('\uFEFFglobal.preview.crt=true\n')), 'global.preview.crt=true\n');
});

test('setEntry replaces in place, keeps comments and invalid lines, and inserts next to its scope', () => {
  const model = conf.parseConf([
    '# my notes',
    'global.preview.crt=true',
    'this line is broken',
    'snes.preview.crt=false',
    '# end',
  ].join('\n') + '\n');

  conf.setEntry(model, conf.globalScope(), 'preview.crt', 'false');
  conf.setEntry(model, conf.globalScope(), 'preview.autoplay', 'false');
  conf.setEntry(model, conf.systemScope('snes'), 'preview.autoplay', 'true');
  conf.setEntry(model, conf.systemScope('nes'), 'preview.crt', 'true');

  assert.equal(conf.serializeConf(model), [
    '# my notes',
    'global.preview.crt=false',
    'global.preview.autoplay=false',
    'this line is broken',
    'snes.preview.crt=false',
    'snes.preview.autoplay=true',
    '# end',
    '',
    'nes.preview.crt=true',
  ].join('\n') + '\n');
});

test('setEntry uses a commented template line as the anchor and ignores prose that merely mentions a key', () => {
  const model = conf.parseConf([
    '#   snes.preview.crt=true   an example in prose',
    '# global.preview.crt=true',
    '# global.preview.autoplay=true',
  ].join('\n') + '\n');
  conf.setEntry(model, conf.globalScope(), 'preview.crt', 'false');
  conf.setEntry(model, conf.systemScope('snes'), 'preview.crt', 'false');
  assert.deepEqual(conf.serializeConf(model).split('\n'), [
    '#   snes.preview.crt=true   an example in prose',
    '# global.preview.crt=true',
    'global.preview.crt=false',
    '# global.preview.autoplay=true',
    '',
    'snes.preview.crt=false',
    '',
  ]);
});

test('duplicate lines: the last one wins, is the one replaced, and removeEntry clears all of them', () => {
  const model = conf.parseConf('global.preview.crt=true\nglobal.preview.crt=false\n');
  const { entries } = schema.analyzeConf(model);
  assert.equal(schema.resolveSettings(entries)['preview.crt'].value, false);

  conf.setEntry(model, conf.globalScope(), 'preview.crt', 'true');
  assert.equal(conf.serializeConf(model), 'global.preview.crt=true\nglobal.preview.crt=true\n');
  conf.removeEntry(model, conf.globalScope(), 'preview.crt');
  assert.equal(conf.serializeConf(model), '');
});

test('game paths round-trip through escaping', () => {
  const gamePath = 'Sub Folder/Odd "Name" \\ 100% [v1] 日本.sfc';
  const model = conf.parseConf('');
  conf.setEntry(model, conf.gameScope('snes', gamePath), 'preview.crt', 'true');
  const reparsed = conf.parseConf(conf.serializeConf(model));
  assert.equal(reparsed.lines[0].type, 'entry');
  assert.equal(reparsed.lines[0].scope.gamePath, gamePath);
});

test('setEntry rejects invalid scopes, keys and multi-line values', () => {
  const model = conf.parseConf('');
  assert.throws(() => conf.setEntry(model, conf.systemScope('global'), 'preview.crt', 'true'));
  assert.throws(() => conf.setEntry(model, conf.systemScope('my.system'), 'preview.crt', 'true'));
  assert.throws(() => conf.setEntry(model, conf.globalScope(), 'nodot', 'true'));
  assert.throws(() => conf.setEntry(model, conf.globalScope(), 'preview.crt', 'true\nglobal.x.y=1'));
  assert.throws(() => conf.setEntry(model, conf.gameScope('snes', 'a\nb'), 'preview.crt', 'true'));
});

// ---------- schema ----------

test('every definition is well formed and its default is a valid value', () => {
  const keys = new Set();
  for (const definition of schema.DEFINITIONS) {
    assert.ok(conf.isValidKey(definition.key), definition.key);
    assert.equal(keys.has(definition.key), false, definition.key);
    keys.add(definition.key);
    assert.ok(schema.CATEGORIES.includes(definition.category), definition.key);
    assert.ok(definition.levels.length > 0 && definition.levels.every((level) => schema.LEVELS.includes(level)));
    // emulatorjs.core is per system by nature (the cores differ by system),
    // cheats.version per game.
    if (!['emulatorjs.core', 'cheats.version'].includes(definition.key)) assert.ok(definition.levels.includes('global'), `${definition.key} must allow a global value`);
    assert.notEqual(schema.formatValue(definition, definition.default), null, definition.key);
    assert.ok(definition.label && definition.help);
  }
});

test('values parse strictly by type', () => {
  const boolean = { type: 'boolean' };
  assert.deepEqual(schema.parseValue(boolean, 'TRUE'), { ok: true, value: true });
  assert.equal(schema.parseValue(boolean, 'yes').ok, false);
  const integer = { type: 'integer', min: 0, max: 10 };
  assert.deepEqual(schema.parseValue(integer, '7'), { ok: true, value: 7 });
  assert.equal(schema.parseValue(integer, '11').ok, false);
  assert.equal(schema.parseValue(integer, '1.5').ok, false);
  const enumeration = { type: 'enum', values: ['a', 'b'] };
  assert.equal(schema.parseValue(enumeration, 'b').ok, true);
  assert.equal(schema.parseValue(enumeration, 'c').ok, false);
  assert.equal(schema.formatValue(boolean, 'true'), null);
  assert.equal(schema.formatValue(boolean, false), 'false');
  assert.equal(schema.formatValue({ type: 'folder' }, '/Games'), '/Games');
  assert.equal(schema.formatValue({ type: 'folder' }, '/Games '), null, 'never another folder\'s path');
});

test('analyzeConf reports unknown keys, wrong levels, bad values and broken lines with line numbers', () => {
  const { entries, issues } = schema.analyzeConf(conf.parseConf([
    'global.preview.crt=false',
    'global.made.up=1',
    'snes.preview.audio=true',
    'global.preview.autoplay=maybe',
    'garbage',
  ].join('\n')));
  assert.equal(entries.length, 1);
  assert.deepEqual(issues.map((issue) => issue.line), [2, 3, 4, 5]);
  assert.match(issues[0].reason, /Unknown setting/);
  assert.match(issues[1].reason, /cannot be set per system/);
  assert.match(issues[2].reason, /expected true or false/);
  assert.match(issues[3].reason, /Invalid line/);
});

test('resolution order is game > system > global > default, regardless of line order', () => {
  const definitions = schema.DEFINITIONS.map((definition) => definition.key);
  assert.ok(definitions.includes('preview.crt'));
  const entries = [
    { scope: conf.systemScope('snes'), key: 'preview.crt', value: false },
    { scope: conf.globalScope(), key: 'preview.crt', value: true },
    { scope: conf.globalScope(), key: 'preview.autoplay', value: false },
  ];
  const snes = schema.resolveSettings(entries, { systemId: 'snes' });
  assert.deepEqual(snes['preview.crt'], { value: false, source: 'system' });
  assert.deepEqual(snes['preview.autoplay'], { value: false, source: 'global' });
  assert.deepEqual(snes['preview.audio'], { value: false, source: 'default' });
  assert.deepEqual(schema.resolveSettings(entries, { systemId: 'nes' })['preview.crt'], { value: true, source: 'global' });
  assert.deepEqual(schema.resolveSettings([])['ui.soundVolume'], { value: 40, source: 'default' });

  const gameEntries = [
    { scope: conf.gameScope('snes', 'Game.sfc'), key: 'x.y', value: 1 },
  ];
  assert.equal('x.y' in schema.resolveSettings(gameEntries, { systemId: 'snes', gamePath: 'Game.sfc' }), false);
});

test('game settings paths are relative to the system folder unless the ROM lives elsewhere', () => {
  assert.equal(schema.gamePathFor('snes', '/games/roms/snes/sub/Game.sfc'), 'sub/Game.sfc');
  assert.equal(schema.gamePathFor('nes', '/games/roms/nes/../../demo/demogame.zip'), '../../demo/demogame.zip');
  assert.equal(schema.gamePathFor('nes', '/games/other/Game.nes'), '/games/other/Game.nes');
  assert.equal(schema.gamePathFor('nes', ''), null);
});

test('validateChange accepts only known keys at allowed levels with valid values', () => {
  assert.equal(schema.validateChange({ level: 'global', key: 'preview.crt', value: false }).text, 'false');
  assert.equal(schema.validateChange({ level: 'system', systemId: 'snes', key: 'preview.crt', value: null }).text, null);
  for (const change of [
    null,
    [],
    { level: 'global', key: 'made.up', value: true },
    { level: 'system', systemId: 'snes', key: 'preview.audio', value: true },
    { level: 'system', systemId: '../x', key: 'preview.crt', value: true },
    { level: 'system', systemId: 'global', key: 'preview.crt', value: true },
    { level: 'global', key: 'preview.crt', value: 'true' },
    { level: 'global', key: 'ui.soundVolume', value: 105 },
    { level: 'global', key: 'ui.language', value: 'en' },
    { level: 'planet', key: 'preview.crt', value: true },
  ]) {
    assert.equal(schema.validateChange(change).ok, false, JSON.stringify(change));
  }
});

const SYSTEM_DEFAULT_ENTRIES = schema.SYSTEM_DEFAULTS.map(({ systemId, key, value }) => (
  { level: 'system', systemId, gamePath: null, key, value }
));

test('the default file documents every global setting and sets only the system defaults', () => {
  const text = schema.createDefaultConfText();
  const { entries, issues } = schema.analyzeConf(conf.parseConf(text));
  assert.deepEqual(entries.filter((entry) => entry.scope.level === 'global'), []);
  assert.deepEqual(entries.map(({ scope, key, value }) => ({ ...scope, key, value })), SYSTEM_DEFAULT_ENTRIES);
  // The PSP's LCD: none; the 8-bit consoles: CRT GEOM (the rest use the global CRT ZFAST).
  assert.deepEqual(entries.find((entry) => entry.scope.systemId === 'psp').value, 'none');
  assert.deepEqual(entries.find((entry) => entry.scope.systemId === 'nes').value, 'crt-geom.glslp');
  assert.equal(entries.some((entry) => entry.scope.systemId === 'gba'), false);
  assert.deepEqual(issues, []);
  for (const definition of schema.DEFINITIONS) {
    const scope = definition.levels.includes('global') ? 'global' : definition.levels.includes('system') ? '<system>' : '<system>["<game file>"]';
    assert.ok(text.includes(`# ${scope}.${definition.key}=`), definition.key);
  }
});

// ---------- API ----------

test('GET /api/settings returns defaults without creating a file', async () => {
  resetConf();
  const body = await getSettings();
  assert.equal(body.exists, false);
  assert.equal(body.readError, null);
  assert.deepEqual(body.entries, SYSTEM_DEFAULT_ENTRIES, 'the system defaults apply before the file exists');
  assert.deepEqual(body.global['preview.crt'], { value: true, source: 'default' });
  assert.equal(fs.existsSync(SETTINGS_DIR), false);
});

test('the first PUT creates the documented file; later PUTs update and reset in place', async () => {
  resetConf();
  let result = await putSettings({ changes: [
    { level: 'global', key: 'preview.crt', value: false },
    { level: 'system', systemId: 'snes', key: 'preview.crt', value: true },
  ] });
  assert.equal(result.status, 200);
  assert.equal(result.body.exists, true);
  assert.deepEqual(result.body.global['preview.crt'], { value: false, source: 'global' });
  const text = fs.readFileSync(CONF_PATH, 'utf8');
  assert.match(text, /^# Lobby240p settings/);
  assert.match(text, /# global\.preview\.crt=true\nglobal\.preview\.crt=false\n/);
  assert.match(text, /\nsnes\.preview\.crt=true\n$/);

  result = await putSettings({ changes: [{ level: 'global', key: 'preview.crt', value: null }] });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.global['preview.crt'], { value: true, source: 'default' });
  assert.doesNotMatch(fs.readFileSync(CONF_PATH, 'utf8'), /^global\.preview\.crt=/m);
  assert.deepEqual(result.body.entries, [
    ...SYSTEM_DEFAULT_ENTRIES,
    { level: 'system', systemId: 'snes', gamePath: null, key: 'preview.crt', value: true },
  ]);
});

async function resetSettings(body) {
  const response = await fetch(`${baseUrl}/api/settings/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('RESET ALL rewrites the default file and keeps the old one as a backup', async () => {
  const old = '# mine\nglobal.player.shader=crt-geom.glslp\npsp.player.shader=crt-lottes\nsnes["Game.sfc"].player.volume=30\n';
  resetConf(old);
  const result = await resetSettings({ level: 'global' });
  assert.equal(result.status, 200);
  assert.equal(result.body.backup, 'settings/lobby240p.conf.bak');
  assert.equal(fs.readFileSync(CONF_PATH, 'utf8'), schema.createDefaultConfText());
  assert.equal(fs.readFileSync(`${CONF_PATH}.bak`, 'utf8'), old);
  assert.deepEqual(result.body.entries, SYSTEM_DEFAULT_ENTRIES);
});

test('resetting a system restores its default lines; resetting a game removes its lines', async () => {
  resetConf('global.player.shader=crt-geom.glslp\npsp.player.shader=crt-lottes\npsp.player.volume=20\npsp["A.iso"].player.volume=30\nsnes.player.volume=40\n');
  let result = await resetSettings({ level: 'system', systemId: 'psp' });
  assert.equal(result.status, 200);
  assert.equal(result.body.backup, null);
  let text = fs.readFileSync(CONF_PATH, 'utf8');
  assert.match(text, /^psp\.player\.shader=none$/m);
  assert.doesNotMatch(text, /^psp\.player\.volume=/m);
  assert.match(text, /^psp\["A\.iso"\]\.player\.volume=30$/m, 'the system reset leaves its games alone');
  assert.match(text, /^global\.player\.shader=crt-geom\.glslp$/m);
  assert.match(text, /^snes\.player\.volume=40$/m);

  result = await resetSettings({ level: 'game', systemId: 'psp', gamePath: 'A.iso' });
  assert.equal(result.status, 200);
  text = fs.readFileSync(CONF_PATH, 'utf8');
  assert.doesNotMatch(text, /A\.iso/);
  assert.match(text, /^psp\.player\.shader=none$/m);

  for (const bad of [{}, { level: 'system' }, { level: 'system', systemId: '../x' }, { level: 'game', systemId: 'psp' }]) {
    assert.equal((await resetSettings(bad)).status, 400, JSON.stringify(bad));
  }
});

test('PUT keeps hand-written comments, unknown keys and broken lines, which GET reports as issues', async () => {
  resetConf('# hand notes\r\nglobal.made.up=1\r\nbroken line\r\nglobal.preview.autoplay=true\r\n');
  const result = await putSettings({ changes: [{ level: 'global', key: 'preview.autoplay', value: false }] });
  assert.equal(result.status, 200);
  assert.equal(
    fs.readFileSync(CONF_PATH, 'utf8'),
    '# hand notes\r\nglobal.made.up=1\r\nbroken line\r\nglobal.preview.autoplay=false\r\n',
  );
  assert.deepEqual(result.body.issues.map((issue) => issue.line), [2, 3]);
});

test('an invalid change rejects the whole request and writes nothing', async () => {
  resetConf('global.preview.crt=true\n');
  for (const body of [
    { changes: [{ level: 'global', key: 'preview.autoplay', value: false }, { level: 'global', key: 'nope.nope', value: 1 }] },
    { changes: [] },
    { changes: 'x' },
    { nothing: true },
    '{broken json',
  ]) {
    const result = await putSettings(body);
    assert.equal(result.status, 400, JSON.stringify(body));
  }
  assert.equal(fs.readFileSync(CONF_PATH, 'utf8'), 'global.preview.crt=true\n');
});

test('settings API bounds bodies and methods', async () => {
  const tooMany = { changes: Array.from({ length: 101 }, () => ({ level: 'global', key: 'preview.crt', value: true })) };
  assert.equal((await putSettings(tooMany)).status, 400);
  const oversized = JSON.stringify({ changes: [], padding: 'x'.repeat(MAX_SETTINGS_BODY_BYTES) });
  assert.equal((await putSettings(oversized)).status, 413);
  for (const method of ['POST', 'DELETE']) {
    const response = await fetch(`${baseUrl}/api/settings`, { method });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, PUT');
  }
});

test('an unsafe settings file is reported by GET and never overwritten by PUT', async (t) => {
  resetConf();
  fs.mkdirSync(SETTINGS_DIR, { recursive: true });
  const outside = path.join(TEMP_ROOT, 'outside.conf');
  fs.writeFileSync(outside, 'global.preview.crt=false\n');
  try {
    fs.symlinkSync(outside, CONF_PATH, 'file');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) return t.skip('symlinks unavailable');
    throw error;
  }
  const body = await getSettings();
  assert.match(body.readError, /rejected/);
  assert.deepEqual(body.global['preview.crt'], { value: true, source: 'default' });

  const result = await putSettings({ changes: [{ level: 'global', key: 'preview.crt', value: true }] });
  assert.equal(result.status, 409);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'global.preview.crt=false\n');
});

test('in the default file every global setting is written under its own template line', () => {
  const model = conf.parseConf(schema.createDefaultConfText());
  conf.setEntry(model, conf.globalScope(), 'ui.fullscreenPrompt', 'false');
  conf.setEntry(model, conf.globalScope(), 'preview.crt', 'false');
  const lines = conf.serializeConf(model).split('\n');
  assert.equal(lines[lines.indexOf('# global.preview.crt=true') + 1], 'global.preview.crt=false');
  assert.equal(lines[lines.indexOf('# global.ui.fullscreenPrompt=true') + 1], 'global.ui.fullscreenPrompt=false');
});

test('emulatorjs.core is set per system or game: default or a core name', () => {
  const definition = schema.getDefinition('emulatorjs.core');
  assert.deepEqual(definition.levels, ['system', 'game']);
  assert.deepEqual(schema.parseValue(definition, 'desmume2015'), { ok: true, value: 'desmume2015' });
  assert.deepEqual(schema.parseValue(definition, 'default'), { ok: true, value: 'default' });
  assert.equal(schema.parseValue(definition, 'Mel ONDS').ok, false);
  assert.equal(schema.validateChange({ level: 'global', key: 'emulatorjs.core', value: 'melonds' }).ok, false);
  assert.equal(schema.validateChange({ level: 'system', systemId: 'nds', key: 'emulatorjs.core', value: 'desmume' }).text, 'desmume');
  assert.equal(schema.validateChange({ level: 'game', systemId: 'nds', gamePath: 'Game.nds', key: 'emulatorjs.core', value: 'melonds' }).text, 'melonds');
  assert.match(schema.createDefaultConfText(), /^# <system>\.emulatorjs\.core=default$/m);
});

test('the light CRT ZFAST is the default; the 8-bit consoles get CRT GEOM, the PSP none, for every folder id of their system', () => {
  const lines = schema.createDefaultConfText();
  for (const id of ['nes', 'fds', 'mastersystem', 'atari2600', 'atari5200', 'atari7800', 'coleco', 'pcengine']) {
    assert.match(lines, new RegExp(`^${id}\\.player\\.shader=crt-geom\\.glslp$`, 'm'), id);
  }
  assert.match(lines, /^psp\.player\.shader=none$/m);
  assert.doesNotMatch(lines, /^(snes|megadrive|gba|nds)\.player\.shader=/m, 'the global CRT ZFAST covers them');

  const { entries } = schema.analyzeConf(conf.parseConf(lines));
  const shader = (systemId) => schema.resolveSettings(entries, { systemId })['player.shader'].value;
  assert.equal(shader('famicom'), 'crt-geom.glslp', 'nes reaches a famicom folder');
  assert.equal(shader('segaMS'), 'crt-geom.glslp', 'mastersystem reaches a segaMS folder');
  assert.equal(shader('pce'), 'crt-geom.glslp');
  assert.equal(shader('megadrive'), 'crt-zfast');
  assert.equal(shader('neogeo'), 'crt-zfast', 'a system Lobby240p does not know starts light');

  // The folder's own line wins over another id's, wherever it stands.
  const own = schema.analyzeConf(conf.parseConf('segaMD.player.shader=none\nmegadrive.player.shader=crt-lottes\n')).entries;
  assert.equal(schema.resolveSettings(own, { systemId: 'segaMD' })['player.shader'].value, 'none');
  assert.equal(schema.resolveSettings(own, { systemId: 'genesis' })['player.shader'].value, 'crt-lottes');
});

test('an enum reads an old spelling of a value as its new one', () => {
  const definition = schema.getDefinition('player.fullscreenOnLaunch');
  assert.deepEqual(schema.parseValue(definition, 'true'), { ok: true, value: 'on' });
  assert.deepEqual(schema.parseValue(definition, 'false'), { ok: true, value: 'off' });
  // TV + GAME and GAME ONLY until the frames went (Phase 7.9a).
  assert.deepEqual(schema.parseValue(definition, 'tv'), { ok: true, value: 'on' });
  assert.deepEqual(schema.parseValue(definition, 'game'), { ok: true, value: 'on' });
  assert.equal(schema.parseValue(definition, 'yes').ok, false);
  const { entries, issues } = schema.analyzeConf(conf.parseConf('global.player.fullscreenOnLaunch=true\nglobal.player.frame=console\nnes.player.layout=panel\n'));
  assert.deepEqual(issues, [], 'the retired frame settings are no issue');
  assert.equal(entries[0].value, 'on');
});

test('a game path containing "=" is read back, so its settings apply and are replaced in place', () => {
  const scope = conf.gameScope('nes', '/games/roms/nes/Game=Extra "Cut" = Two.nes');
  const model = conf.parseConf('global.player.volume=80\n');
  conf.setEntry(model, scope, 'player.volume', '30');
  conf.setEntry(model, scope, 'player.volume', '40');
  const text = conf.serializeConf(model);
  const lines = conf.parseConf(text).lines.filter((line) => line.type !== 'blank');
  assert.equal(lines.length, 2, text);
  assert.equal(lines[1].type, 'entry');
  assert.equal(lines[1].scope.gamePath, scope.gamePath);
  assert.equal(lines[1].key, 'player.volume');
  assert.equal(lines[1].value, '40');
  // A value may still contain "=" after the separator.
  assert.equal(conf.parseLine('global.ui.theme=a=b').value, 'a=b');
});
