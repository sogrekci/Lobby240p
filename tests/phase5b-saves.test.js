'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { closeServer } = require('./helpers/closeServer');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase5b-saves-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'nes'), { recursive: true });
fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Game (USA).nes'), 'rom');
fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Other.nes'), 'rom');
fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Cheated.nes'), 'rom');
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const SaveStore = require('../system/saveStore');
const { server, HOST } = require('../system/server');

const ROM = '/games/roms/nes/Game (USA).nes';
const SAVES = path.join(ARCHIVE, 'saves');
const FOLDER = path.join(SAVES, 'nes', `Game (USA)--${SaveStore.gameHash('nes', ROM)}`);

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

function query(params) {
  return new URLSearchParams({ system: 'nes', rom: ROM, ...params }).toString();
}

async function postState(params, state, screenshot = null, type = 'png') {
  const body = screenshot ? Buffer.concat([screenshot, state]) : state;
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (screenshot) Object.assign(headers, { 'X-Screenshot-Bytes': String(screenshot.length), 'X-Screenshot-Type': type });
  const response = await fetch(`${baseUrl}/api/saves/state?${query(params)}`, { method: 'POST', headers, body });
  return { status: response.status, body: await response.json() };
}

async function getJson(pathname, params = {}) {
  const response = await fetch(`${baseUrl}${pathname}?${query(params)}`);
  return { status: response.status, body: await response.json().catch(() => null) };
}

// ---------- folder naming ----------

test('game folders are readable, portable and unique per system + ROM path', () => {
  const hash = SaveStore.gameHash('nes', ROM);
  assert.match(hash, /^[0-9a-f]{8}$/);
  assert.equal(SaveStore.gameFolder('nes', ROM), `nes/Game (USA)--${hash}`);
  assert.notEqual(SaveStore.gameHash('nes', '/games/roms/nes/a/Tetris.nes'), SaveStore.gameHash('nes', '/games/roms/nes/b/Tetris.nes'));
  assert.notEqual(SaveStore.gameHash('nes', ROM), SaveStore.gameHash('snes', ROM));

  assert.equal(SaveStore.gameSlug('/games/roms/x/Pokémon: Red/Blue?.gb'), 'Blue_');
  assert.equal(SaveStore.gameSlug('/games/roms/x/Pok\u00e9mon Red.gb'), 'Pok_mon Red');
  assert.equal(SaveStore.gameSlug('/games/roms/x/...hidden...zip'), 'hidden');
  assert.equal(SaveStore.gameSlug('/games/roms/x/...zip'), 'game');
  assert.equal(SaveStore.gameSlug(`/games/roms/x/${'A'.repeat(100)}.zip`).length, 60);

  for (const [systemId, romPath] of [['../x', ROM], ['.nes', ROM], ['nes', '/etc/passwd'], ['nes', '/games/../x.nes'], ['nes', null]]) {
    assert.throws(() => SaveStore.gameFolder(systemId, romPath), { code: 'invalid-game' }, `${systemId} ${romPath}`);
  }
});

// ---------- states over HTTP ----------

test('a state with a screenshot is stored compressed, listed and read back unchanged', async () => {
  const state = Buffer.alloc(200000, 7);
  const screenshot = Buffer.from('fake-png');
  const saved = await postState({ kind: 'manual', name: 'Game (USA)' }, state, screenshot);
  assert.equal(saved.status, 200);
  const { entry } = saved.body;
  assert.match(entry.id, /^\d{13}-[0-9a-f]{4}$/);
  assert.equal(entry.kind, 'manual');
  assert.equal(entry.bytes, state.length);
  assert.equal(entry.screenshot, 'png');

  const onDisk = fs.readFileSync(path.join(FOLDER, 'states', `${entry.id}.state.gz`));
  assert.ok(onDisk.length < state.length / 10, 'gzip-compressed');
  assert.deepEqual(zlib.gunzipSync(onDisk), state);
  const index = JSON.parse(fs.readFileSync(path.join(FOLDER, 'index.json'), 'utf8'));
  assert.deepEqual([index.systemId, index.romPath, index.name], ['nes', ROM, 'Game (USA)']);

  const listed = await getJson('/api/saves');
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.states.map((item) => item.id), [entry.id]);

  const raw = await fetch(`${baseUrl}/api/saves/state?${query({ id: entry.id })}`);
  assert.equal(raw.headers.get('content-type'), 'application/octet-stream');
  assert.deepEqual(Buffer.from(await raw.arrayBuffer()), state);
  const image = await fetch(`${baseUrl}/api/saves/screenshot?${query({ id: entry.id })}`);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await image.arrayBuffer()).toString(), 'fake-png');
});

test('a state of a play that had a cheat on keeps the mark (1.2)', async () => {
  const other = { rom: '/games/roms/nes/Cheated.nes' };
  await postState({ ...other, kind: 'manual', cheats: '1' }, Buffer.from('state'));
  await postState({ ...other, kind: 'autosave' }, Buffer.from('state'));
  const listed = await getJson('/api/saves', other);
  assert.deepEqual(listed.body.states.map((entry) => [entry.kind, entry.cheats]), [['autosave', undefined], ['manual', true]]);
});

test('a state records the EmulatorJS version and core that made it', async () => {
  const other = { rom: '/games/roms/nes/Other.nes' };
  const saved = await postState({ ...other, kind: 'manual', ejs: '4.2.3', core: 'fceumm' }, Buffer.from('state'));
  assert.equal(saved.status, 200);
  assert.equal(saved.body.entry.ejsVersion, '4.2.3');
  assert.equal(saved.body.entry.core, 'fceumm');
  const plain = await postState({ ...other, kind: 'autosave' }, Buffer.from('state'));
  assert.equal(Object.hasOwn(plain.body.entry, 'ejsVersion'), false, 'older players send nothing');
  const listed = await getJson('/api/saves', other);
  assert.deepEqual(listed.body.states.map((entry) => [entry.id === 'autosave', entry.ejsVersion, entry.core]),
    [[true, undefined, undefined], [false, '4.2.3', 'fceumm']]);
  for (const bad of [{ ejs: '3.1.5' }, { ejs: 'stable' }, { core: 'Snes9x!' }]) {
    const refused = await postState({ ...other, kind: 'manual', ...bad }, Buffer.from('state'));
    assert.equal(refused.status, 400, JSON.stringify(bad));
  }
});

test('manual states rotate to keep; the autosave is one slot outside the rotation', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const ids = [];
  for (let i = 0; i < 4; i++) {
    ids.push((await postState({ keep: '2' }, Buffer.from(`state-${i}`))).body.entry.id);
  }
  let states = (await getJson('/api/saves')).body.states;
  assert.deepEqual(states.map((item) => item.id), [ids[3], ids[2]], 'newest first, oldest removed');
  assert.equal(fs.existsSync(path.join(FOLDER, 'states', `${ids[0]}.state.gz`)), false, 'rotated files are deleted');

  const first = await postState({ kind: 'autosave' }, Buffer.from('auto-1'), Buffer.from('a'), 'webp');
  const second = await postState({ kind: 'autosave', keep: '1' }, Buffer.from('auto-2'), Buffer.from('b'), 'jpeg');
  assert.equal(first.body.entry.id, 'autosave');
  assert.equal(second.body.entry.id, 'autosave');
  states = (await getJson('/api/saves')).body.states;
  assert.equal(states.filter((item) => item.kind === 'autosave').length, 1);
  assert.equal(states.filter((item) => item.kind === 'manual').length, 1, 'keep=1 applies to manual states only');
  assert.equal(states[0].id, 'autosave', 'the newest save is first (CONTINUE)');
  assert.equal(fs.existsSync(path.join(FOLDER, 'states', 'autosave.webp')), false, 'the old autosave screenshot is gone');
  assert.equal(fs.existsSync(path.join(FOLDER, 'states', 'autosave.jpg')), true);
  const raw = await fetch(`${baseUrl}/api/saves/state?${query({ id: 'autosave' })}`);
  assert.equal(Buffer.from(await raw.arrayBuffer()).toString(), 'auto-2');
});

test('deleting a state removes its entry and files', async () => {
  const { entry } = (await postState({}, Buffer.from('doomed'), Buffer.from('png'))).body;
  const response = await fetch(`${baseUrl}/api/saves/state?${query({ id: entry.id })}`, { method: 'DELETE' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).states.some((item) => item.id === entry.id), false);
  assert.equal(fs.existsSync(path.join(FOLDER, 'states', `${entry.id}.state.gz`)), false);
  assert.equal(fs.existsSync(path.join(FOLDER, 'states', `${entry.id}.png`)), false);
  const again = await fetch(`${baseUrl}/api/saves/state?${query({ id: entry.id })}`, { method: 'DELETE' });
  assert.equal(again.status, 404);
});

test('a manual state without keep= keeps the default ten, not one (code review 2026-12-11)', async () => {
  const other = { rom: '/games/roms/nes/Other.nes' };
  for (let i = 0; i < 3; i++) assert.equal((await postState(other, Buffer.from(`other-${i}`))).status, 200);
  const { body } = await getJson('/api/saves', other);
  assert.equal(body.states.filter((item) => item.kind === 'manual').length, 3);
});

test('exported save files keep the newest five and the newest is served', async () => {
  const saved = [];
  for (let i = 0; i < 7; i++) {
    const response = await fetch(`${baseUrl}/api/saves/sav?${query({ file: 'game.srm' })}`, { method: 'POST', body: Buffer.from(`sram-${i}`) });
    assert.equal(response.status, 200);
    saved.push((await response.json()).entry);
  }
  const { savs } = (await getJson('/api/saves')).body;
  assert.deepEqual(savs.map((item) => item.id), saved.slice(2).reverse().map((item) => item.id));
  assert.equal(savs[0].fileName, 'game.srm');
  assert.equal(fs.readdirSync(path.join(FOLDER, 'sav')).length, 5);
  const newest = await fetch(`${baseUrl}/api/saves/sav?${query({})}`);
  assert.equal(Buffer.from(await newest.arrayBuffer()).toString(), 'sram-6');
  const byId = await fetch(`${baseUrl}/api/saves/sav?${query({ id: saved[3].id })}`);
  assert.equal(Buffer.from(await byId.arrayBuffer()).toString(), 'sram-3');
});

async function postBattery(params, files, listText = JSON.stringify(files.map(([name, data]) => [name, data.length]))) {
  const list = Buffer.from(listText);
  const response = await fetch(`${baseUrl}/api/saves/battery?${query(params)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-List-Bytes': String(list.length) },
    body: Buffer.concat([list, ...files.map(([, data]) => data)]),
  });
  return { status: response.status, body: await response.json() };
}

test('the game\'s own saves: a copy per play, replaced while it goes on, the newest five kept (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const name = 'FCEUmm/Game (USA).srm';
  const first = await postBattery({ name: 'Game (USA)' }, [[name, Buffer.from('one')]]);
  assert.equal(first.status, 200);
  const again = await postBattery({ id: first.body.entry.id }, [[name, Buffer.from('two!')]]);
  const { id } = again.body.entry;
  assert.notEqual(id, first.body.entry.id, 'written beside the old one, under an id of its own');
  assert.deepEqual(fs.readdirSync(path.join(FOLDER, 'battery')), [`${id}.0.sav`], 'which then goes');
  assert.ok(again.body.entry.savedAt > first.body.entry.savedAt);
  let listed = (await getJson('/api/saves')).body.battery;
  assert.deepEqual(listed.map((entry) => entry.files), [[{ name, bytes: 4 }]]);
  const raw = await fetch(`${baseUrl}/api/saves/battery?${query({ id })}`);
  assert.equal(Buffer.from(await raw.arrayBuffer()).toString(), 'two!');

  const ids = [id];
  for (let i = 0; i < 4; i++) ids.push((await postBattery({}, [[name, Buffer.from(`play ${i}`)]])).body.entry.id);
  // An older copy goes to its place in time, and is not the one dropped.
  const old = (await postBattery({ at: '1000' }, [[name, Buffer.from('old')]])).body;
  assert.equal(old.entry.savedAt, 1000);
  listed = (await getJson('/api/saves')).body.battery;
  assert.deepEqual(listed.map((entry) => entry.id), [ids[4], ids[3], ids[2], ids[1], old.entry.id]);
  assert.equal(fs.existsSync(path.join(FOLDER, 'battery', `${id}.0.sav`)), false, 'a dropped copy\'s file goes too');
  assert.equal(fs.readdirSync(path.join(FOLDER, 'battery')).length, 5);

  // States and exports beside them stay (their writes keep the copies too).
  await postState({}, Buffer.from('state'));
  assert.equal((await getJson('/api/saves')).body.battery.length, 5);
});

test('a copy can hold several files; fewer at the next change remove the rest (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const { entry } = (await postBattery({}, [['FB/a.hi', Buffer.from('a')], ['FB/a.fs', Buffer.from('bb')]])).body;
  const second = await fetch(`${baseUrl}/api/saves/battery?${query({ id: entry.id, file: '1' })}`);
  assert.equal(Buffer.from(await second.arrayBuffer()).toString(), 'bb');
  const { id } = (await postBattery({ id: entry.id }, [['FB/a.hi', Buffer.from('c')]])).body.entry;
  assert.deepEqual(fs.readdirSync(path.join(FOLDER, 'battery')), [`${id}.0.sav`]);
  assert.equal((await getJson('/api/saves/battery', { id, file: '1' })).status, 404);
});

test('a copy whose replacement cannot be written to its end stays whole (1.1)', async () => {
  const files = new Map();
  const dataStore = {
    readText: (area, name) => files.get(name)?.toString() ?? null,
    readFile: (area, name) => files.get(name) ?? null,
    writeText: (area, name, text) => files.set(name, Buffer.from(text)),
    writeFile(area, name, data) {
      if (data.toString() === 'new 2') throw new Error('disk full');
      files.set(name, data);
    },
    removeFile: (area, name) => files.delete(name),
  };
  const store = SaveStore.createSaveStore({ dataStore });
  const pair = (a, b) => [{ name: 'A/1', data: Buffer.from(a) }, { name: 'A/2', data: Buffer.from(b) }];
  const { entry } = await store.saveBattery('psp', '/games/roms/psp/Game.iso', { files: pair('old 1', 'old 2') });
  await assert.rejects(store.saveBattery('psp', '/games/roms/psp/Game.iso', { id: entry.id, files: pair('new 1', 'new 2') }), /disk full/);
  assert.deepEqual([0, 1].map((number) => store.readBattery('psp', '/games/roms/psp/Game.iso', entry.id, number).toString()), ['old 1', 'old 2']);
  assert.equal(files.size, 3, 'the half-written one is gone');
});

test('a save that a copy holds makes no second copy; one the player gave up writes nothing (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const name = 'FCEUmm/Game (USA).srm';
  const made = [];
  for (const value of ['one', 'two']) made.push((await postBattery({}, [[name, Buffer.from(value)]])).body.entry);
  const ids = (battery) => battery.map((entry) => made.findIndex((item) => item.id === entry.id));

  const old = (await postBattery({ at: '1000' }, [[name, Buffer.from('one')]])).body;
  assert.deepEqual([old.existing, old.entry.id, ids(old.battery)], [true, made[0].id, [1, 0]], 'an old one stays where it is');
  const back = (await postBattery({}, [[name, Buffer.from('one')]])).body;
  assert.deepEqual([back.existing, ids(back.battery)], [true, [0, 1]], 'else it is the one in use');
  assert.equal((await postBattery({}, [['FCEUmm/Other.srm', Buffer.from('one')]])).body.existing, undefined, 'another file');
  assert.equal(fs.readdirSync(path.join(FOLDER, 'battery')).length, 3);

  const store = SaveStore.createSaveStore({ dataStore: require('../system/dataStore').createDataStore(ARCHIVE) });
  await assert.rejects(store.saveBattery('nes', ROM, { files: [{ name, data: Buffer.from('late') }], cancelled: async () => true }), { code: 'cancelled' });
  // Given up while its files were written: no copy, and none of its files.
  let asked = 0;
  await assert.rejects(store.saveBattery('nes', ROM, { files: [{ name, data: Buffer.from('late') }], id: made[1].id, cancelled: async () => ++asked > 1 }), { code: 'cancelled' });
  assert.equal(fs.readdirSync(path.join(FOLDER, 'battery')).length, 3);
  assert.equal((await getJson('/api/saves')).body.battery.length, 3);
});

test('copies keep their order when the clock was set back and the server started again (1.1)', async () => {
  const files = new Map();
  const dataStore = {
    readText: (area, name) => files.get(name)?.toString() ?? null,
    writeText: (area, name, text) => files.set(name, Buffer.from(text)),
    writeFile: (area, name, data) => files.set(name, data),
    removeFile: (area, name) => files.delete(name),
  };
  const save = (store, text) => store.saveBattery('nes', ROM, { files: [{ name: 'a', data: Buffer.from(text) }] });
  const before = SaveStore.createSaveStore({ dataStore, now: () => 2000000000000 });
  const one = (await save(before, 'one')).entry;
  await save(before, 'two');
  const after = SaveStore.createSaveStore({ dataStore, now: () => 1900000000000 });
  assert.equal((await after.useBattery('nes', ROM, one.id)).battery[0].id, one.id);
  const three = await save(after, 'three');
  assert.equal(three.battery[0].id, three.entry.id, 'the play after it is the newest');
});

test('going back to an older copy puts it first, keeps its time and the others (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const name = 'FCEUmm/Game (USA).srm';
  const use = async (params, method = 'POST') => {
    const response = await fetch(`${baseUrl}/api/saves/battery/use?${query(params)}`, { method });
    return { status: response.status, body: response.headers.get('content-type')?.includes('json') ? await response.json() : null };
  };
  const made = [];
  for (const value of ['one', 'two', 'three']) made.push((await postBattery({}, [[name, Buffer.from(value)]])).body.entry);
  const ids = (battery) => battery.map((entry) => made.findIndex((item) => item.id === entry.id));

  const used = await use({ id: made[0].id });
  assert.equal(used.status, 200);
  assert.deepEqual(ids(used.body.battery), [0, 2, 1]);
  assert.equal(used.body.battery[0].savedAt, made[0].savedAt, 'the list still shows when it was saved');
  assert.ok(used.body.battery[0].usedAt > made[2].savedAt);
  assert.deepEqual((await getJson('/api/saves')).body.battery, used.body.battery, 'read back from the index');
  assert.deepEqual((await use({ id: made[0].id })).body, used.body, 'again: nothing changes');

  made.push((await postBattery({}, [[name, Buffer.from('four')]])).body.entry);
  assert.deepEqual(ids((await getJson('/api/saves')).body.battery), [3, 0, 2, 1], 'the next play is the newest');

  assert.equal((await use({ id: '1234567890123-abcd' })).status, 404);
  assert.equal((await use({ id: '../index' })).status, 400);
  assert.equal((await use({ id: made[0].id }, 'GET')).status, 405);
});

test('a PSP game\'s many save slots fit into one copy (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const files = Array.from({ length: 300 }, (_, i) => [`PPSSPP/PSP/SAVEDATA/ULUS10225 Ünal ${i}/PARAM.SFO`, Buffer.from(`slot ${i}`)]);
  const { status, body } = await postBattery({}, files);
  assert.equal(status, 200);
  assert.equal(body.entry.files.length, 300);
  assert.equal(body.entry.files[299].name, files[299][0]);
  const last = await fetch(`${baseUrl}/api/saves/battery?${query({ id: body.entry.id, file: '299' })}`);
  assert.equal(Buffer.from(await last.arrayBuffer()).toString(), 'slot 299');
});

test('battery copies: bad names, sizes, ids and paths are refused without writing (1.1)', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const data = Buffer.from('x');
  for (const name of ['../x.srm', '/x.srm', 'a//b', 'a/./b', 'a\\b', 'a\u0000b', '', 'x'.repeat(301)]) {
    assert.equal((await postBattery({}, [[name, data]])).status, 400, JSON.stringify(name));
  }
  assert.equal((await postBattery({}, [['a', data], ['a', data]])).status, 400, 'the same name twice');
  assert.equal((await postBattery({}, [])).status, 400);
  for (const list of ['', 'null', '[["a",5]]', '[["a",-1]]', '[null]']) {
    assert.equal((await postBattery({}, [['a', data]], list)).status, 400, list);
  }
  assert.equal((await postBattery({ id: '../x' }, [['a', data]])).status, 400);
  for (const rom of ['/games/roms/nes/../None.nes', '/games/roms/nes/.hidden/None.nes', '/games/roms/nes/', '/settings/None.nes', '']) {
    assert.equal((await postBattery({ rom }, [['a', data]])).status, 404, rom);
  }
  assert.equal(fs.existsSync(SAVES) && fs.readdirSync(SAVES).length > 0, false);

  // Its drive was taken out: the browser may hold its only save.
  assert.equal((await postBattery({ rom: '/games/roms/nes/None.nes' }, [['a', data]])).status, 200);
  // A path as a gamelist may spell it: the same copies, there or not.
  const spelled = '/games/roms/nes/Region//./Game.nes';
  fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Region'));
  fs.writeFileSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Region', 'Game.nes'), 'rom');
  assert.equal((await postBattery({ rom: spelled }, [['a', Buffer.from('1')]])).status, 200);
  fs.rmSync(path.join(ARCHIVE, 'games', 'roms', 'nes', 'Region'), { recursive: true });
  assert.equal((await postBattery({ rom: spelled }, [['a', Buffer.from('2')]])).body.battery.length, 2);
});

test('an index from before 1.1 has no battery copies and keeps its saves', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  await postState({}, Buffer.from('state'));
  const file = path.join(FOLDER, 'index.json');
  const index = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete index.battery;
  fs.writeFileSync(file, JSON.stringify(index));
  const { body } = await getJson('/api/saves');
  assert.deepEqual([body.states.length, body.battery], [1, []]);
  await postBattery({}, [['a', Buffer.from('x')]]);
  assert.equal((await getJson('/api/saves')).body.states.length, 1);
});

test('invalid games, ids, bodies and damaged indexes are refused without writing', async () => {
  const missingRom = await fetch(`${baseUrl}/api/saves/state?${query({ rom: '/games/roms/nes/Missing.nes' })}`, { method: 'POST', body: Buffer.from('x') });
  assert.equal(missingRom.status, 404, 'writes need a game that exists');
  assert.equal(fs.existsSync(path.join(SAVES, 'nes', `Missing--${SaveStore.gameHash('nes', '/games/roms/nes/Missing.nes')}`)), false);

  for (const params of [{ system: '../etc' }, { rom: '/games/../secret' }, { rom: 'C:/x.nes' }]) {
    const response = await getJson('/api/saves', params);
    assert.equal(response.status, 400, JSON.stringify(params));
  }
  for (const id of ['../index', 'autosave.json', '123']) {
    const response = await fetch(`${baseUrl}/api/saves/state?${query({ id })}`);
    assert.equal(response.status, 400, id);
  }
  assert.equal((await fetch(`${baseUrl}/api/saves/state?${query({ id: '1234567890123-abcd' })}`)).status, 404);
  assert.equal((await postState({}, Buffer.alloc(0))).status, 400, 'empty state');
  assert.equal((await postState({ kind: 'bogus' }, Buffer.from('x'))).status, 400);
  assert.equal((await postState({}, Buffer.from('x'), Buffer.from('gif'), 'gif')).status, 400, 'unsupported screenshot type');
  const oversizedShot = await fetch(`${baseUrl}/api/saves/state?${query({})}`, {
    method: 'POST', headers: { 'X-Screenshot-Bytes': String(64 * 1024 * 1024) }, body: Buffer.from('x'),
  });
  assert.equal(oversizedShot.status, 400);

  const otherRom = '/games/roms/nes/Other.nes';
  const otherFolder = path.join(SAVES, 'nes', `Other--${SaveStore.gameHash('nes', otherRom)}`);
  fs.mkdirSync(otherFolder, { recursive: true });
  fs.writeFileSync(path.join(otherFolder, 'index.json'), '{broken');
  const damagedList = await getJson('/api/saves', { rom: otherRom });
  assert.equal(damagedList.status, 409);
  assert.equal(damagedList.body.code, 'damaged-index');
  const damagedWrite = await postState({ rom: otherRom }, Buffer.from('x'));
  assert.equal(damagedWrite.status, 409, 'a damaged index is never overwritten');
  assert.equal(fs.readFileSync(path.join(otherFolder, 'index.json'), 'utf8'), '{broken');
});

test('an empty folder lists no saves and wrong methods are refused', async () => {
  const listed = await getJson('/api/saves', { rom: '/games/roms/nes/Never.nes' });
  assert.equal(listed.status, 200);
  assert.deepEqual([listed.body.states, listed.body.savs], [[], []]);
  assert.equal((await fetch(`${baseUrl}/api/saves?${query({})}`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${baseUrl}/api/saves/screenshot?${query({})}`, { method: 'DELETE' })).status, 405);
  assert.equal((await fetch(`${baseUrl}/api/saves/unknown`)).status, 404);
});

test('concurrent saves of one game are serialized and all indexed', async () => {
  fs.rmSync(SAVES, { recursive: true, force: true });
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => postState({ keep: '10' }, Buffer.from(`parallel-${i}`))));
  assert.ok(results.every((result) => result.status === 200));
  const { states } = (await getJson('/api/saves')).body;
  assert.equal(states.length, 6);
  assert.equal(new Set(states.map((item) => item.id)).size, 6);
});
