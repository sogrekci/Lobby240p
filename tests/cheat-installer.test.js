'use strict';

// INSTALL CHEATS (system/cheatInstaller.js) against a pretended internet, and
// the cheats read out of the installed ZIPs. All files are written for the test.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDataStore } = require('../system/dataStore');
const { createStoredZip } = require('../system/zipWriter');
const { createCheatInstaller, contentsSha256, SOURCES } = require('../system/cheatInstaller');
const { createCheatLibrary, zipSources } = require('../system/cheatLibrary');

const TEMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-cheat-install-')));
test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

const zip = (files) => createStoredZip(Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(text) })));
const cht = (...names) => names.map((name, i) => `cheat${i}_desc = "${name}"\ncheat${i}_code = "7E00010${i}"\n`).join('');
const ini = (name) => `cheat "${name}"\ndefault 0\n0 "Disabled"\n1 "Enabled", 0, 0xFF0001, 0x09\n`;
const SNES = 'Nintendo - Super Nintendo Entertainment System';
const CONSOLE = zip({
  [`${SNES}/Star Courier (USA).cht`]: cht('Lives', 'Time'),
  [`${SNES}/Star Courier (Europe).cht`]: cht('Lives'),
  [`${SNES}/deeper/Hidden (USA).cht`]: cht('No'),
  [`../${SNES}/Outside (USA).cht`]: cht('No'),
  'TIC-80/README.md': 'x',
});
const ARCADE = zip({ 'FBNeo-cheats-abc/cheats/kettle.ini': ini('Credits'), 'FBNeo-cheats-abc/cheats/cheat.dat': 'x', 'FBNeo-cheats-abc/other.ini': 'x' });

let count = 0;
function setup(answers = {}) {
  const root = path.join(TEMP, String(++count));
  fs.mkdirSync(root);
  const dataStore = createDataStore(root);
  fs.writeFileSync(path.join(root, 'arcade.zip'), ARCADE);
  const sha256 = contentsSha256(zipSources({ arcade: path.join(root, 'arcade.zip') }).arcade.files);
  const requests = [];
  const internet = { console: CONSOLE, arcade: ARCADE, ...answers };
  const installer = createCheatInstaller({
    dataStore,
    stallTimeoutMs: 200,
    sources: {
      console: { ...SOURCES.console, bytes: 1000, maxBytes: 100000 },
      arcade: { ...SOURCES.arcade, bytes: 500, maxBytes: 100000, sha256 },
    },
    fetchImpl: async (url, { signal, headers }) => {
      requests.push(url);
      if (url.startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: internet.redirect || `https://codeload.github.com/${SOURCES.arcade.version}` } });
      const body = url === SOURCES.console.url ? internet.console : internet.arcade;
      if (typeof body === 'number') return new Response('no', { status: body });
      if (body === 'silent') return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); });
      const etag = internet.noEtag ? null : `"${body.length}"`;
      if (etag && headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
      return new Response(body, { headers: { 'content-length': String(body.length), ...(etag ? { etag } : {}) } });
    },
  });
  const library = createCheatLibrary({ readSetting: () => internet.folder || '', isOwnData: () => false, installedFiles: installer.files });
  const names = async (systemId, rom, options) => {
    const answer = await library.cheatsFor({ systemId, filePath: `/roms/${rom}` }, options);
    return [answer.match, answer.version, answer.items.map((item) => item.name)];
  };
  const install = async () => {
    installer.start();
    await installer.whenIdle();
    return installer.status().job;
  };
  return { root, installer, library, requests, internet, names, install, runtime: () => (fs.existsSync(path.join(root, 'runtime')) ? fs.readdirSync(path.join(root, 'runtime')) : []) };
}

test('both downloads are checked, stay ZIPs, and a game\'s cheats are read out of them', async () => {
  const { root, installer, library, requests, names, install, runtime } = setup();
  assert.deepEqual(installer.status(), { installed: null, job: null, downloadBytes: 1500 });
  assert.equal(await library.reportInstalled(), null);
  assert.deepEqual(await names('snes', 'Star Courier (USA).sfc'), [null, null, []]);
  assert.deepEqual(requests, [], 'nothing by itself');

  const job = await install();
  assert.equal(job.status, 'done');
  assert.equal(job.doneBytes, CONSOLE.length + ARCADE.length);
  assert.equal(job.totalBytes, job.doneBytes);
  assert.equal(requests.length, 3, 'GitHub sends on to its file server');
  assert.deepEqual(runtime(), ['cheats']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'runtime', 'cheats')).sort(), ['arcade.zip', 'console.zip', 'install.json']);
  assert.deepEqual(await library.reportInstalled(), { systems: [{ id: 'snes', files: 2 }], arcade: 1 });
  assert.deepEqual(await names('snes', 'Star Courier (USA).sfc'), ['name', 'Star Courier (USA)', ['Lives', 'Time']]);
  assert.deepEqual(await names('snes', 'Star Courier (Japan).sfc', { version: 'Star Courier (Europe)' }), ['chosen', 'Star Courier (Europe)', ['Lives']]);
  assert.deepEqual(await names('snes', 'Hidden (USA).sfc'), [null, null, []]);
  assert.deepEqual(await names('snes', 'Outside (USA).sfc'), [null, null, []]);
  assert.deepEqual(await names('arcade', 'kettle.zip'), ['name', 'kettle', ['Credits']]);

  installer.remove();
  assert.deepEqual(runtime(), []);
  assert.deepEqual(await names('snes', 'Star Courier (USA).sfc'), [null, null, []]);
});

test('the user\'s folder goes first; a game it has nothing for has the installed cheats', async () => {
  const { root, library, internet, names, install } = setup();
  await install();
  const own = path.join(root, 'mine', SNES);
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, 'Star Courier (USA).cht'), cht('Mine'));
  internet.folder = path.join(root, 'mine');
  assert.deepEqual(await names('snes', 'Star Courier (USA).sfc'), ['name', 'Star Courier (USA)', ['Mine']]);
  assert.deepEqual(await names('arcade', 'kettle.zip'), ['name', 'kettle', ['Credits']]);
  const files = ['Star Courier (USA).sfc', 'Star Courier (Japan).sfc', 'Odd (USA).sfc'].map((name) => ({ systemId: 'snes', filePath: `/roms/${name}`, known: null }));
  const arcade = [{ systemId: 'arcade', filePath: '/roms/kettle.zip', known: null }];
  const counted = { available: true, folderMissing: false, games: 4, withCheats: 2, withVersions: 1 };
  assert.deepEqual(await library.count([...files, ...arcade]), counted, 'of both');
  files[2].known = 'Star Courier (Europe)';
  assert.deepEqual(await library.count(files), { ...counted, games: 3, withCheats: 1, withVersions: 2 }, 'the user\'s folder offers versions, so it decides');
  internet.folder = path.join(root, 'gone');
  assert.equal((await library.count(arcade)).folderMissing, true);
  assert.deepEqual((await names('snes', 'Star Courier (USA).sfc'))[2], ['Lives', 'Time'], 'its drive is out');
});

test('an update gets the console cheats again, not the fixed arcade ones', async () => {
  const { installer, requests, internet, names, install } = setup();
  await install();
  assert.equal(installer.status().downloadBytes, 1000);
  requests.length = 0;
  internet.console = zip({ [`${SNES}/Star Courier (USA).cht`]: cht('New one here') });
  assert.equal((await install()).status, 'done');
  assert.deepEqual(requests, [SOURCES.console.url]);
  assert.deepEqual((await names('snes', 'Star Courier (USA).sfc'))[2], ['New one here']);
  assert.deepEqual((await names('arcade', 'kettle.zip'))[2], ['Credits']);
});

test('an update downloads nothing when the server has nothing newer', async () => {
  const { root, installer, requests, internet, names, install } = setup();
  await install();
  const record = () => fs.readFileSync(path.join(root, 'runtime', 'cheats', 'install.json'), 'utf8');
  const before = record();
  requests.length = 0;
  const job = await install();
  assert.deepEqual([job.status, job.unchanged, job.doneBytes], ['done', true, 0]);
  assert.deepEqual(requests, [SOURCES.console.url], 'only asked');
  assert.equal(record(), before, 'the date stays that of the files');
  assert.deepEqual((await names('snes', 'Star Courier (USA).sfc'))[2], ['Lives', 'Time']);

  // A file that is gone is downloaded whatever its ETag.
  fs.rmSync(path.join(root, 'runtime', 'cheats', 'console.zip'));
  assert.equal((await install()).unchanged, undefined);
  assert.ok(installer.files().console);

  // A server without ETags: every update downloads.
  internet.noEtag = true;
  internet.console = zip({ [`${SNES}/Star Courier (USA).cht`]: cht('Another') });
  await install();
  assert.equal((await install()).doneBytes, internet.console.length);
});

test('whatever goes wrong, what was installed stays and nothing is left behind', async (t) => {
  t.mock.method(console, 'error', () => {});
  const changed = zip({ 'FBNeo-cheats-abc/cheats/kettle.ini': ini('Other') });
  for (const [answers, error] of [
    [{ console: 503 }, /HTTP 503/],
    [{ console: Buffer.from('<html>hello, this is no ZIP</html>') }, /damaged/],
    [{ console: zip({ 'Renamed/Star Courier (USA).cht': cht('A') }) }, /no cheats that Lobby240p can read/],
    [{ console: Buffer.alloc(100001) }, /broke off/],
    [{ console: 'silent' }, /stood still/],
    [{ arcade: changed }, /SHA-256/],
    [{ arcade: zip({ 'FBNeo-cheats-abc/cheats/cheat.7z': 'x' }) }, /no cheats/],
    [{ redirect: 'https://example.com/a.zip' }, /broke off/],
    [{ redirect: 'http://codeload.github.com/a.zip' }, /broke off/],
  ]) {
    const { installer, runtime, install } = setup(answers);
    const job = await install();
    assert.equal(job.status, 'failed', String(error));
    assert.match(job.error, error);
    assert.deepEqual(installer.files(), {});
    assert.deepEqual(runtime(), []);
  }
  const { installer, internet, names, install } = setup();
  await install();
  internet.console = 503;
  assert.equal((await install()).status, 'failed');
  assert.ok(installer.status().installed);
  assert.deepEqual((await names('snes', 'Star Courier (USA).sfc'))[2], ['Lives', 'Time']);
});

test('one install at a time; it can be cancelled, and not removed under way', async () => {
  const { installer, runtime } = setup({ console: 'silent' });
  installer.start();
  assert.ok(installer.isBusy());
  assert.throws(() => installer.start(), { code: 'busy' });
  assert.throws(() => installer.remove(), { code: 'busy' });
  installer.cancel();
  await installer.whenIdle();
  assert.equal(installer.status().job.status, 'cancelled');
  assert.deepEqual(runtime(), []);
});
