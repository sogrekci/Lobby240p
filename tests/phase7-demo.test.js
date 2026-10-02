'use strict';

// The demo library (Phase 7.4b): the pool, the plan, the gamelists and
// /api/demo with the paths the server maps under /games/demo/.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase7-demo-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const Demo = require('../system/demoLibrary');
const { server, HOST } = require('../system/server');

const POOL_PATH = path.resolve(__dirname, '..', 'system', 'demo', 'pool.txt');
const DEMO_DIR = path.join(ARCHIVE, 'runtime', 'demo');

let baseUrl;
test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  baseUrl = `http://${HOST}:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

// A repeatable "random" source.
function seeded(seed = 1) {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

async function getJson(url) {
  const response = await fetch(`${baseUrl}${url}`);
  return { status: response.status, body: await response.json() };
}

async function postDemo(body) {
  const response = await fetch(`${baseUrl}/api/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function exists(paths) {
  const response = await fetch(`${baseUrl}/api/exists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  });
  return response.json();
}

// ---------- the module ----------

test('the pool keeps complete entries and ignores comments and unknown keys', () => {
  const entries = Demo.parsePool([
    '# a comment',
    'NAME: First',
    'DESC: One & <two>',
    'GENRE: Shooter',
    'COLOR: red',
    '---',
    'NAME: No description',
    '---',
    'DESC: No name',
    '---',
    'NAME: Last',
    'DESC: Without a closing line',
  ].join('\r\n'));
  assert.deepEqual(entries, [
    { NAME: 'First', DESC: 'One & <two>', GENRE: 'Shooter' },
    { NAME: 'Last', DESC: 'Without a closing line' },
  ]);
});

test('the shipped pool has enough distinct names for every demo system', () => {
  const entries = Demo.parsePool(fs.readFileSync(POOL_PATH, 'utf8'));
  const names = new Set(entries.map((entry) => entry.NAME.toLowerCase()));
  assert.ok(names.size >= Demo.GAMES_PER_SYSTEM, `${names.size} names`);
  for (const entry of entries) {
    if (entry.RELEASED) assert.match(entry.RELEASED, /^\d{4}-\d{2}-\d{2}$/, entry.NAME);
  }
});

test('a plan gives each system 20 different names and pictures and videos 1 to 5', () => {
  const entries = Demo.parsePool(fs.readFileSync(POOL_PATH, 'utf8'));
  const plan = Demo.planDemo(entries, seeded(7));
  assert.deepEqual(Object.keys(plan), [...Demo.DEMO_SYSTEMS]);
  for (const [systemId, games] of Object.entries(plan)) {
    assert.equal(games.length, Demo.GAMES_PER_SYSTEM, systemId);
    assert.equal(new Set(games.map((game) => game.NAME.toLowerCase())).size, games.length, systemId);
    assert.equal(new Set(games.map((game) => game.file)).size, games.length, systemId);
    for (const game of games) {
      assert.ok(game.image >= 1 && game.image <= 5 && game.video >= 1 && game.video <= 5);
    }
  }
  assert.deepEqual(Demo.planDemo(entries, seeded(7)), plan, 'the same random source gives the same demo');
  // A small pool repeats nothing within a system.
  const small = Demo.planDemo([{ NAME: 'A', DESC: 'a' }, { NAME: 'a', DESC: 'b' }, { NAME: 'B', DESC: 'c' }], seeded(3));
  assert.equal(small.nes.length, 2);
});

test('file names avoid characters file systems refuse', () => {
  assert.equal(Demo.demoFileName('Hyper: Zone / II?'), 'Hyper- Zone - II-.zip');
  assert.equal(Demo.demoFileName('...Dots'), 'Dots.zip');
  assert.equal(Demo.demoFileName('???'.replace(/\?/g, '.')), 'Game.zip');
});

test('a gamelist escapes the text and points the media two folders up', () => {
  const xml = Demo.gamelistXml([{
    NAME: 'Rock & <Roll>', DESC: 'Fast', RELEASED: '1991-04-02', DEVELOPER: 'Dev', PLAYERS: '1-2', RATING: '0.8',
    file: 'Rock & -Roll-.zip', image: 2, video: 5,
  }]);
  assert.match(xml, /<path>\.\/Rock &amp; -Roll-\.zip<\/path>/);
  assert.match(xml, /<name>Rock &amp; &lt;Roll&gt;<\/name>/);
  assert.match(xml, /<releasedate>19910402T000000<\/releasedate>/);
  assert.match(xml, /<image>\.\.\/\.\.\/media\/2\.png<\/image>/);
  assert.match(xml, /<video>\.\.\/\.\.\/media\/5\.mp4<\/video>/);
  assert.doesNotMatch(xml, /<publisher>/);
});

// ---------- the API ----------

test('installing serves the demo under /games/demo/ and removing deletes runtime/demo/', async () => {
  let response = await getJson('/api/demo');
  assert.equal(response.body.installed, false);
  assert.ok(response.body.poolEntries > 100);
  assert.deepEqual((await getJson('/api/systems')).body, []);

  response = await postDemo({ action: 'install' });
  assert.equal(response.status, 200);
  assert.equal(response.body.installed, true);
  assert.deepEqual(Object.keys(response.body.systems).sort(), [...Demo.DEMO_SYSTEMS]);
  assert.ok(Object.values(response.body.systems).every((count) => count === Demo.GAMES_PER_SYSTEM));
  assert.equal(fs.existsSync(path.join(DEMO_DIR, 'install.json')), true);
  assert.deepEqual(fs.readdirSync(path.join(ARCHIVE, 'games', 'roms')), [], 'games/ is never written');

  const systems = (await getJson('/api/systems')).body;
  assert.deepEqual(systems.map((system) => system.id), [...Demo.DEMO_SYSTEMS]);
  assert.ok(systems.every((system) => system.demo === true && system.hasGamelist && system.hasGames));

  const gamelist = await fetch(`${baseUrl}/games/demo/roms/nes/gamelist.xml`);
  assert.equal(gamelist.status, 200);
  const xml = await gamelist.text();
  const file = /<path>\.\/([^<]+)<\/path>/.exec(xml)[1].replace(/&amp;/g, '&');
  const picture = await fetch(`${baseUrl}/games/demo/roms/nes/../../media/1.png`);
  assert.equal(picture.status, 200, 'the media path of a gamelist resolves');
  assert.equal(picture.headers.get('content-type'), 'image/png');
  const rom = `/games/demo/roms/nes/${file}`;
  assert.deepEqual(await exists([rom, `/games/demo/roms/nes/${file}x`, '/games/demo/media/1.mp4', '/games/demo/roms/nes/../../../roms', '/games/demo/media/../../demo/pool.txt']), {
    [rom]: true,
    [`/games/demo/roms/nes/${file}x`]: false,
    '/games/demo/media/1.mp4': true,
    '/games/demo/roms/nes/../../../roms': false,
    '/games/demo/media/../../demo/pool.txt': false,
  });
  assert.equal((await fetch(`${baseUrl}/games/demo/install.json`)).status, 404, 'only roms/ and media/ are mapped');

  // A system with games of its own hides its demo; an empty folder does not.
  fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'nes'));
  fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Own Game.nes'), 'rom');
  fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'snes'));
  try {
    const mixed = (await getJson('/api/systems')).body;
    assert.deepEqual(mixed.find((system) => system.id === 'nes'), { id: 'nes', hasGamelist: false, hasGames: true });
    assert.equal(mixed.find((system) => system.id === 'snes').demo, true);
    assert.equal(mixed.filter((system) => system.id === 'snes').length, 1);
  } finally {
    fs.rmSync(path.join(ARCHIVE, 'games', 'roms', 'nes'), { recursive: true, force: true });
    fs.rmSync(path.join(ARCHIVE, 'games', 'roms', 'snes'), { recursive: true, force: true });
  }

  response = await postDemo({ action: 'remove' });
  assert.deepEqual([response.status, response.body.installed, response.body.systems], [200, false, {}]);
  assert.equal(fs.existsSync(DEMO_DIR), false);
  assert.deepEqual((await getJson('/api/systems')).body, []);
  assert.equal((await fetch(`${baseUrl}/games/demo/roms/nes/gamelist.xml`)).status, 404);
  assert.equal((await postDemo({ action: 'remove' })).status, 200, 'removing twice is fine');
});

test('/api/demo refuses other actions, bodies and methods', async () => {
  assert.equal((await postDemo({ action: 'wipe' })).status, 400);
  assert.equal((await postDemo('not json')).status, 400);
  const put = await fetch(`${baseUrl}/api/demo`, { method: 'PUT', body: '{}' });
  assert.equal(put.status, 405);
  assert.equal(fs.existsSync(DEMO_DIR), false);
});
