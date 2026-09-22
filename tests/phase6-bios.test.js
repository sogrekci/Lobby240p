'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const { listZip, hashZipMember } = require('../system/zipReader');
const { createBiosChecker, loadBiosManifest } = require('../system/biosCheck');

const MANIFEST_PATH = path.resolve(__dirname, '..', 'system', 'data', 'bios.json');
const md5 = (data) => crypto.createHash('md5').update(data).digest('hex');

// Builds a ZIP in memory: entries [{ name, data, method: 'store' | 'deflate' }].
function createZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data = Buffer.alloc(0), method = 'deflate', utf8 = false } of entries) {
    const nameBytes = Buffer.from(name, utf8 ? 'utf8' : 'latin1');
    const body = method === 'store' ? data : zlib.deflateRawSync(data);
    const methodId = method === 'store' ? 0 : 8;
    const crc = zlib.crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(utf8 ? 0x800 : 0, 6);
    local.writeUInt16LE(methodId, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(utf8 ? 0x800 : 0, 8);
    central.writeUInt16LE(methodId, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// A manifest in the real format with small, known member contents.
const DATA = {
  jp: Buffer.from('japan bios'),
  us: Buffer.from('usa bios'),
  eu: Buffer.from('europe bios'),
  lynx: Buffer.from('lynx boot'),
  bios7: Buffer.from('arm7'),
  bios9: Buffer.from('arm9'),
  firmware: Buffer.from('firmware'),
};
const MANIFEST = {
  version: 1,
  verified: '2026-09-22',
  files: [
    {
      file: 'psx.zip', kind: 'zip', source: 'test', systems: {
        psx: { required: true, needs: [{ oneOf: ['scph5500.bin', 'scph5501.bin', 'scph5502.bin'], label: 'region BIOS files', reportMissing: true }] },
      },
      members: [
        { name: 'scph1001.bin', note: 'fallback', md5: [md5('scph1001 v2.0')] },
        { name: 'scph5500.bin', note: 'JP', missingNote: 'JP missing — Japanese games may not start', md5: [md5(DATA.jp)] },
        { name: 'scph5501.bin', note: 'US', missingNote: 'US missing — American games may not start', md5: [md5(DATA.us)] },
        { name: 'scph5502.bin', note: 'EU', missingNote: 'EU missing — European games may not start', md5: [md5(DATA.eu)] },
      ],
    },
    {
      file: 'lynxboot.img', kind: 'file', source: 'test', systems: { lynx: { required: true, needs: ['lynxboot.img'] } },
      members: [{ name: 'lynxboot.img', note: 'Lynx', md5: [md5(DATA.lynx)] }],
    },
    {
      file: 'nds.zip', kind: 'zip', source: 'test', systems: { nds: { required: true, needs: ['bios7.bin', 'bios9.bin', 'firmware.bin'] } },
      members: [
        { name: 'bios7.bin', note: 'ARM7', md5: [md5(DATA.bios7)] },
        { name: 'bios9.bin', note: 'ARM9', md5: [md5(DATA.bios9)] },
        { name: 'firmware.bin', note: 'FW', md5: [md5(DATA.firmware)] },
        { name: 'dsi_nand.bin', note: 'DSi', md5: [] },
      ],
    },
    {
      file: 'nes.zip', kind: 'zip', source: 'test', systems: {
        nes: { required: false, needs: [] },
        fds: { required: true, needs: ['disksys.rom'] },
      },
      members: [{ name: 'disksys.rom', note: 'FDS', md5: [md5('disksys')] }],
    },
    {
      file: 'amiga.zip', kind: 'zip', source: 'test', systems: { amiga: { required: true, needs: [{ oneOf: ['amiga-os-130.rom', 'amiga-os-310-a1200.rom'], label: 'Kickstart ROMs' }] } },
      members: [
        { name: 'amiga-os-130.rom', aliases: ['kick34005.A500'], note: 'KS 1.3', md5: [md5('ks13')] },
        { name: 'amiga-os-310-a1200.rom', aliases: ['kick40068.A1200'], note: 'KS 3.1', md5: [md5('ks31')] },
      ],
    },
  ],
};

function makeLibrary(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lobby240p-phase6-'));
  const games = path.join(root, 'games');
  fs.mkdirSync(path.join(games, 'bios'), { recursive: true });
  fs.mkdirSync(path.join(games, 'roms'), { recursive: true });
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(games, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return { root, games, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function snapshot(dir) {
  const out = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const full = path.join(entry.parentPath, entry.name);
      out[path.relative(dir, full)] = md5(fs.readFileSync(full));
    }
  }
  return out;
}

// ---------- the real manifest ----------

test('the bundled BIOS manifest is complete and consistent', () => {
  const manifest = loadBiosManifest(MANIFEST_PATH);
  const seenSystems = new Set();
  const seenFiles = new Set();
  for (const entry of manifest.files) {
    assert.ok(!seenFiles.has(entry.file.toLowerCase()), `${entry.file} listed once`);
    seenFiles.add(entry.file.toLowerCase());
    assert.ok(['zip', 'file'].includes(entry.kind));
    assert.match(entry.source, /^https:\/\/emulatorjs\.org\/docs\/systems\//);
    const names = new Set(entry.members.map((member) => member.name));
    for (const member of entry.members) {
      assert.ok(member.md5.every((hash) => /^[0-9a-f]{32}$/.test(hash)), `${member.name} hashes`);
      assert.equal(typeof member.note, 'string');
    }
    if (entry.kind === 'file') assert.deepEqual([...names], [entry.file]);
    for (const [systemId, rule] of Object.entries(entry.systems)) {
      assert.ok(!seenSystems.has(systemId), `${systemId} has one BIOS file`);
      seenSystems.add(systemId);
      assert.equal(typeof rule.required, 'boolean');
      for (const need of rule.needs) {
        for (const name of typeof need === 'string' ? [need] : need.oneOf) assert.ok(names.has(name), `${systemId} needs ${name}`);
      }
    }
  }
  const { SYSTEM_DEFINITIONS } = require('../system/js/systemDefinitions');
  const biosKeys = new Set(Object.values(SYSTEM_DEFINITIONS).map((definition) => definition.biosKey).filter(Boolean));
  assert.deepEqual([...biosKeys].sort(), [...seenSystems].sort(), 'every system BIOS key has a manifest entry and vice versa');
  const psx = manifest.files.find((entry) => entry.file === 'psx.zip');
  assert.deepEqual(psx.members.find((member) => member.name === 'scph5501.bin').md5, ['490f666e1afb15b7362b406ed1cea246']);
  const psp = psx.members.find((member) => member.name === 'psxonpsp660.bin');
  assert.deepEqual(psp.aliases, ['PSXONPSP660.bin'], 'pcsx_rearmed looks for the lower-case name; the EmulatorJS page spells it in capitals');
  const megadrive = manifest.files.find((entry) => entry.file === 'bios_MD.bin');
  assert.deepEqual(megadrive.members[0].md5, ['45e298905a08f9cfb38fd504cd6dbc84', 'd3293ebaaa7f4eb2a6766b68a0fb4609']);
  assert.match(megadrive.alsoFrom, /libretro-database/);
  assert.deepEqual(Object.keys(manifest.files.find((entry) => entry.file === 'gb.zip').systems), ['gb', 'gba']);
});

// ---------- ZIP reader ----------

test('the ZIP reader lists members and hashes stored and deflated data', () => {
  const lib = makeLibrary({
    'bios/test.zip': createZip([
      { name: 'folder/', method: 'store' },
      { name: 'folder/a.bin', data: Buffer.from('alpha'), method: 'store' },
      { name: 'b.bin', data: Buffer.alloc(5000, 3) },
      { name: 'ümlaut.bin', data: Buffer.from('u'), utf8: true },
    ]),
  });
  try {
    const file = path.join(lib.games, 'bios', 'test.zip');
    const members = listZip(file);
    assert.deepEqual(members.map((member) => [member.baseName, member.directory]), [['', true], ['a.bin', false], ['b.bin', false], ['ümlaut.bin', false]]);
    assert.equal(hashZipMember(file, members[1]), md5('alpha'));
    assert.equal(hashZipMember(file, members[2]), md5(Buffer.alloc(5000, 3)));
    assert.throws(() => hashZipMember(file, members[2], { maxBytes: 100 }), { code: 'too-large' });
    assert.throws(() => hashZipMember(file, { ...members[1], method: 14 }), { code: 'unsupported' });
    assert.throws(() => hashZipMember(file, { ...members[1], encrypted: true }), { code: 'unsupported' });
  } finally {
    lib.cleanup();
  }
});

test('non-ZIP, damaged and corrupt archives are reported, never thrown past the reader', () => {
  const good = createZip([{ name: 'a.bin', data: Buffer.from('alpha') }]);
  const flipped = Buffer.from(good);
  flipped[40] ^= 0xff; // inside the deflated data → CRC mismatch or inflate error
  const lib = makeLibrary({ 'bios/text.zip': 'not a zip at all, just text', 'bios/cut.zip': good.subarray(0, good.length - 30), 'bios/flip.zip': flipped });
  try {
    assert.throws(() => listZip(path.join(lib.games, 'bios', 'text.zip')), { code: 'not-zip' });
    assert.throws(() => listZip(path.join(lib.games, 'bios', 'cut.zip')), { code: 'not-zip' });
    const flipFile = path.join(lib.games, 'bios', 'flip.zip');
    assert.throws(() => hashZipMember(flipFile, listZip(flipFile)[0]), { code: 'corrupt' });
  } finally {
    lib.cleanup();
  }
});

// ---------- checker ----------

test('a complete, partial, wrong-hash and incomplete library is classified per system', () => {
  const lib = makeLibrary({
    'bios/psx.zip': createZip([
      { name: 'scph5501.bin', data: DATA.us },
      { name: 'bios/scph5500.bin', data: DATA.jp }, // folders inside the archive do not matter
    ]),
    'bios/lynxboot.img': Buffer.from('a different lynx dump'),
    'bios/nds.zip': createZip([{ name: 'bios7.bin', data: DATA.bios7 }, { name: 'firmware.bin', data: DATA.firmware }, { name: 'dsi_nand.bin', data: Buffer.from('nand') }]),
    'bios/nes.zip': createZip([{ name: 'gamegenie.nes', data: Buffer.from('gg') }]),
  });
  try {
    const before = snapshot(lib.games);
    const report = createBiosChecker({ gamesDir: lib.games, manifest: MANIFEST }).check();
    assert.deepEqual(snapshot(lib.games), before, 'nothing under games/ changes');

    assert.equal(report.systems.psx.status, 'partial');
    assert.deepEqual(report.systems.psx.notes, ['2 of 3 region BIOS files (EU missing — European games may not start)']);
    assert.equal(report.systems.lynx.status, 'unknown-version', 'a hash matching none is a warning, not broken');
    assert.equal(report.systems.nds.status, 'incomplete');
    assert.deepEqual(report.systems.nds.notes, ['bios9.bin missing']);
    const nds = report.files.find((file) => file.file === 'nds.zip');
    assert.equal(nds.members.find((member) => member.name === 'dsi_nand.bin').status, 'unchecked', 'no documented MD5');
    assert.equal(report.systems.nes.status, 'present', 'NES needs nothing from nes.zip');
    assert.equal(report.systems.fds.status, 'incomplete', 'the same file is incomplete for FDS');
    assert.equal(report.systems.amiga.status, 'missing');
    assert.equal(report.systems.psx.required, true);
    assert.equal(report.systems.nes.required, false);
  } finally {
    lib.cleanup();
  }
});

test('hints explain loose files, wrong folders, extensions, case and renamed members', () => {
  const lib = makeLibrary({
    'bios/scph5502.bin': DATA.eu,
    'bios/NDS.ZIP': createZip([{ name: 'bios7.bin', data: DATA.bios7 }, { name: 'bios9.bin', data: DATA.bios9 }, { name: 'firmware.bin', data: DATA.firmware }]),
    'bios/amiga.zip.zip': 'x',
    'bios/nes.7z': 'x',
    'bios/old/lynxboot.img': DATA.lynx,
    'roms/psx/psx.zip': 'x',
    'bios/../bios-extra.txt': 'ignored',
  });
  fs.writeFileSync(path.join(lib.games, 'bios', 'psx.zip'), createZip([
    { name: 'SCPH5501.BIN', data: DATA.us },
    { name: 'japan.bin', data: DATA.jp },
  ]));
  try {
    const report = createBiosChecker({ gamesDir: lib.games, manifest: MANIFEST }).check();
    const messages = report.hints.map((hint) => hint.message);
    const has = (pattern) => assert.ok(messages.some((message) => pattern.test(message)), `${pattern} in\n${messages.join('\n')}`);
    has(/scph5502\.bin is loose in games\/bios\/ — put it inside psx\.zip/);
    has(/psx\.zip contains "SCPH5501\.BIN"; the emulator looks for "scph5501\.bin"/);
    has(/psx\.zip contains "japan\.bin", which is scph5500\.bin under another name/);
    has(/Found "NDS\.ZIP"; EmulatorJS asks for "nds\.zip"/);
    has(/amiga\.zip\.zip has a double extension — rename it to amiga\.zip/);
    has(/nes\.7z is not a ZIP/);
    has(/lynxboot\.img is in games\/bios\/old\/ — move it to games\/bios\//);
    // psx.zip exists in games/bios, so the copy under roms is not the problem.
    assert.ok(!messages.some((message) => message.includes('games/roms/psx/')));
    assert.equal(report.systems.psx.status, 'incomplete', 'wrong names do not count');
    assert.equal(report.systems.nds.status, 'present', 'a case variant of the file is still checked');
    assert.equal(report.files.find((file) => file.file === 'nds.zip').caseVariant, 'NDS.ZIP');
  } finally {
    lib.cleanup();
  }
});

test('aliases count, unreadable archives are reported and results are cached until the file changes', () => {
  const lib = makeLibrary({
    'bios/amiga.zip': createZip([{ name: 'kick34005.A500', data: Buffer.from('ks13') }]),
    'bios/nds.zip': 'broken',
    'roms/lynx/lynxboot.img': DATA.lynx,
  });
  try {
    const checker = createBiosChecker({ gamesDir: lib.games, manifest: MANIFEST });
    let report = checker.check();
    assert.equal(report.systems.amiga.status, 'present');
    assert.equal(report.files.find((file) => file.file === 'amiga.zip').members[0].foundAs, 'kick34005.A500');
    assert.equal(report.systems.nds.status, 'unreadable');
    assert.ok(report.hints.some((hint) => /lynxboot\.img is in games\/roms\/lynx\/ — BIOS files belong in games\/bios\//.test(hint.message)));

    // The same ROM under both accepted names (user report 2026-09-22): no rename hint.
    fs.writeFileSync(path.join(lib.games, 'bios', 'amiga.zip'), createZip([
      { name: 'kick34005.A500', data: Buffer.from('ks13') },
      { name: 'amiga-os-130.rom', data: Buffer.from('ks13') },
    ]));
    report = checker.check();
    assert.equal(report.systems.amiga.status, 'present');
    assert.equal(report.hints.some((hint) => hint.file === 'amiga.zip'), false, 'no hint for a duplicate');

    fs.writeFileSync(path.join(lib.games, 'bios', 'amiga.zip'), createZip([{ name: 'amiga-os-130.rom', data: Buffer.from('other') }]));
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(lib.games, 'bios', 'amiga.zip'), future, future);
    report = checker.check();
    assert.equal(report.systems.amiga.status, 'unknown-version', 'a changed file is checked again');
  } finally {
    lib.cleanup();
  }
});

// ---------- /api/bios ----------

test('/api/bios reports the library read-only, per system on request', async () => {
  const lib = makeLibrary({ 'bios/lynxboot.img': Buffer.from('some lynx dump'), 'bios/scph5501.bin': 'x' });
  const { spawnSync } = require('node:child_process');
  const script = `
    const { server, HOST } = require(${JSON.stringify(path.resolve(__dirname, '..', 'system', 'server.js'))});
    server.listen(0, HOST, async () => {
      const base = 'http://' + HOST + ':' + server.address().port;
      const full = await (await fetch(base + '/api/bios')).json();
      const psx = await (await fetch(base + '/api/bios?system=psx')).json();
      const unknown = await (await fetch(base + '/api/bios?system=nothing')).json();
      const post = await fetch(base + '/api/bios', { method: 'POST' });
      console.log(JSON.stringify({ full, psx, unknown, postStatus: post.status }));
      server.close();
    });`;
  try {
    const result = spawnSync(process.execPath, ['-e', script], {
      env: { ...process.env, LOBBY240P_TEST_ARCHIVE_ROOT: lib.root }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const { full, psx, unknown, postStatus } = JSON.parse(result.stdout.trim().split('\n').pop());
    assert.equal(full.verified, '2026-09-22');
    assert.equal(full.systems.lynx.status, 'unknown-version');
    assert.equal(full.systems.psx.status, 'missing');
    assert.equal(psx.system.file, 'psx.zip');
    assert.equal(psx.file.file, 'psx.zip');
    assert.ok(psx.hints.some((hint) => /scph5501\.bin is loose/.test(hint.message)));
    assert.deepEqual([unknown.system, unknown.file, unknown.hints], [null, null, []]);
    assert.equal(postStatus, 405);
  } finally {
    lib.cleanup();
  }
});

test('one Kickstart is enough, and an unknown extra file is a note, not a warning', () => {
  const lib = makeLibrary({
    'bios/amiga.zip': createZip([{ name: 'kick34005.A500', data: Buffer.from('ks13') }]),
    'bios/psx.zip': createZip([
      { name: 'scph5500.bin', data: DATA.jp },
      { name: 'scph5501.bin', data: DATA.us },
      { name: 'scph5502.bin', data: DATA.eu },
      { name: 'scph1001.bin', data: Buffer.from('scph1001 v2.2') },
    ]),
  });
  try {
    const report = createBiosChecker({ gamesDir: lib.games, manifest: MANIFEST }).check();
    assert.equal(report.systems.amiga.status, 'present', 'no "1 of 2" for model groups');
    assert.deepEqual(report.systems.amiga.notes, []);
    assert.equal(report.systems.psx.status, 'present', 'all region files are fine');
    assert.deepEqual(report.systems.psx.notes, ['unknown version: scph1001.bin (not needed)']);
  } finally {
    lib.cleanup();
  }
});
