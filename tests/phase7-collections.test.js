'use strict';

// Custom collections (Phase 7.2b): the shared module and /api/collections.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase7-collections-'));
const ARCHIVE = path.join(TEMP_ROOT, 'archive');
fs.mkdirSync(path.join(ARCHIVE, 'games', 'roms'), { recursive: true });
process.env.LOBBY240P_TEST_ARCHIVE_ROOT = ARCHIVE;

const Collections = require('../system/js/customCollections');
const { server, HOST } = require('../system/server');

const SETTINGS_DIR = path.join(ARCHIVE, 'settings');
const FILE = path.join(SETTINGS_DIR, 'collections.json');
const SNES = '/games/roms/snes/Final Fight.sfc';
const NES = '/games/roms/nes/Contra.nes';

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

function sequence(...values) {
  let index = 0;
  return () => values[index++ % values.length];
}

// ---------- the module ----------

test('a document keeps valid collections and games and drops the rest', () => {
  const doc = Collections.normalizeDocument({
    version: 1,
    collections: [
      { id: 'abc123', name: '  Beat   em ups ', games: [['snes', SNES], ['snes', SNES], ['nes', '../escape'], 'x', ['', NES]] },
      { id: 'abc123', name: 'Same id', games: [] },
      { id: 'other1', name: 'BEAT EM UPS', games: [] },
      { id: 'BAD ID', name: 'Bad', games: [] },
      { id: 'noname', name: '', games: [] },
      { id: 'ctrl01', name: 'Tab\there', games: [] },
      { id: 'ok0001', name: 'Shooters', games: [['nes', NES]] },
    ],
  });
  assert.deepEqual(doc, {
    version: 1,
    collections: [
      { id: 'abc123', name: 'Beat em ups', games: [['snes', SNES]] },
      { id: 'ok0001', name: 'Shooters', games: [['nes', NES]] },
    ],
  });
  for (const value of [null, [], { version: 2, collections: [] }, { version: 1 }, 'text']) {
    assert.equal(Collections.normalizeDocument(value), null, JSON.stringify(value));
  }
});

test('create, rename, membership and delete return new documents and refuse bad names', () => {
  const empty = Collections.emptyDocument();
  const created = Collections.createCollection(empty, ' Shooters ', sequence(0.5));
  assert.equal(created.doc.collections[0].name, 'Shooters');
  assert.deepEqual(empty.collections, [], 'the input is not changed');
  const { id } = created;
  assert.deepEqual(Collections.createCollection(created.doc, 'SHOOTERS'), { error: 'exists' });
  assert.deepEqual(Collections.createCollection(created.doc, '   '), { error: 'name' });
  assert.deepEqual(Collections.createCollection(created.doc, 'x'.repeat(41)), { error: 'name' });

  let doc = Collections.setGameMember(created.doc, id, 'snes', SNES, true);
  doc = Collections.setGameMember(doc, id, 'snes', SNES, true);
  assert.deepEqual(doc.collections[0].games, [['snes', SNES]], 'a game is in a collection once');
  assert.equal(Collections.hasGame(doc.collections[0], 'snes', SNES), true);
  assert.equal(Collections.setGameMember(doc, id, 'nes', '/elsewhere/x.nes', true), doc, 'an invalid path changes nothing');

  const second = Collections.createCollection(doc, 'Platformers', sequence(0.25));
  assert.deepEqual(Collections.renameCollection(second.doc, second.id, 'shooters'), { error: 'exists' });
  assert.deepEqual(Collections.renameCollection(second.doc, 'nosuch', 'X'), { error: 'missing' });
  const renamed = Collections.renameCollection(second.doc, id, 'Shmups');
  assert.equal(Collections.findCollection(renamed.doc, id).name, 'Shmups');
  assert.deepEqual(Collections.findCollection(renamed.doc, id).games, [['snes', SNES]], 'renaming keeps the games');

  doc = Collections.setGameMember(renamed.doc, id, 'snes', SNES, false);
  assert.deepEqual(Collections.findCollection(doc, id).games, []);
  doc = Collections.deleteCollection(doc, id);
  assert.deepEqual(doc.collections.map((collection) => collection.name), ['Platformers']);
});

test('an import adds its games to a collection of the same name and adds the others', () => {
  const current = {
    version: 1,
    collections: [{ id: 'aaa111', name: 'Shooters', games: [['nes', NES]] }],
  };
  const imported = {
    version: 1,
    collections: [
      { id: 'zzz999', name: 'SHOOTERS', games: [['snes', SNES], ['nes', NES]] },
      { id: 'aaa111', name: 'Puzzle', games: [] },
    ],
  };
  const merged = Collections.mergeDocuments(current, imported, sequence(0.75));
  assert.equal(merged.collections.length, 2);
  assert.deepEqual(merged.collections[0], { id: 'aaa111', name: 'Shooters', games: [['nes', NES], ['snes', SNES]] });
  assert.equal(merged.collections[1].name, 'Puzzle');
  assert.notEqual(merged.collections[1].id, 'aaa111', 'a taken id gets a new one');
});

// ---------- /api/collections ----------

function resetFile(text = null) {
  fs.rmSync(SETTINGS_DIR, { recursive: true, force: true });
  if (text !== null) {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(FILE, text);
  }
}

async function request(method, body) {
  const response = await fetch(`${baseUrl}/api/collections`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

test('GET without a file reports none; PUT validates and writes readable JSON', async () => {
  resetFile();
  assert.deepEqual((await request('GET')).body, { exists: false, collections: null, readError: null, revision: 'none' });
  assert.equal(fs.existsSync(SETTINGS_DIR), false, 'reading creates nothing');

  const result = await request('PUT', {
    version: 1,
    collections: [{ id: 'abc123', name: ' Shooters ', games: [['nes', NES], ['nes', '/outside.nes']] }],
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.collections.collections, [{ id: 'abc123', name: 'Shooters', games: [['nes', NES]] }]);
  const text = fs.readFileSync(FILE, 'utf8');
  assert.match(text, /^\{\n  "version": 1,/);
  assert.deepEqual((await request('GET')).body, { exists: true, collections: result.body.collections, readError: null, revision: result.body.revision });
  // A page that read the file before this save is refused.
  const stale = await fetch(`${baseUrl}/api/collections`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': '"none"' },
    body: JSON.stringify({ version: 1, collections: [] }),
  });
  assert.equal(stale.status, 412);
  assert.equal((await request('GET')).body.collections.collections.length, 1);

  for (const body of [{ version: 9, collections: [] }, [], '{broken']) {
    assert.equal((await request('PUT', body)).status, 400, JSON.stringify(body));
  }
  assert.equal(fs.readFileSync(FILE, 'utf8'), text, 'a refused PUT keeps the file');
});

test('a damaged file is reported and never overwritten', async () => {
  resetFile('{not json');
  const got = await request('GET');
  assert.equal(got.body.exists, true);
  assert.equal(got.body.collections, null);
  assert.match(got.body.readError, /damaged/);
  const put = await request('PUT', { version: 1, collections: [] });
  assert.equal(put.status, 409);
  assert.equal(fs.readFileSync(FILE, 'utf8'), '{not json');
  const response = await fetch(`${baseUrl}/api/collections`, { method: 'POST' });
  assert.equal(response.status, 405);
});
