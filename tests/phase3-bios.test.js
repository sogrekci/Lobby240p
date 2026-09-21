'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const definitions = require('../system/js/systemDefinitions');

function loadSystemMap() {
  const context = vm.createContext({
    LobbySystemDefinitions: definitions,
    fetch: async () => ({ ok: false }),
    DOMParser: class {},
  });
  vm.runInContext(
    `${fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', 'systemMap.js'), 'utf8')}
     ;globalThis.__bios = { BIOS_MAP, getSystemInfo };`,
    context,
  );
  return context.__bios;
}

test('every BIOS key used by a system definition exists in BIOS_MAP and vice versa', () => {
  const { BIOS_MAP } = loadSystemMap();
  const usedKeys = new Set(Object.values(definitions.SYSTEM_DEFINITIONS)
    .map((definition) => definition.biosKey)
    .filter(Boolean));
  for (const key of usedKeys) assert.ok(BIOS_MAP[key], `missing BIOS_MAP entry for ${key}`);
  for (const key of Object.keys(BIOS_MAP)) assert.ok(usedKeys.has(key), `unused BIOS_MAP entry ${key}`);
});

test('BIOS entries are well formed: a plain file is its own content, an archive lists members', () => {
  const { BIOS_MAP } = loadSystemMap();
  for (const [key, entry] of Object.entries(BIOS_MAP)) {
    assert.equal(typeof entry.file, 'string', key);
    assert.equal(typeof entry.required, 'boolean', key);
    assert.ok(Array.isArray(entry.contents) && entry.contents.length > 0, key);
    assert.equal(new Set(entry.contents).size, entry.contents.length, `${key} lists a file twice`);
    if (entry.file.toLowerCase().endsWith('.zip')) {
      assert.ok(entry.contents.every((name) => !name.toLowerCase().endsWith('.zip')), key);
    } else {
      assert.deepEqual([...entry.contents], [entry.file], key);
    }
  }
});

test('verified 2026-09-21 details: PSX has seven variants, FDS requires its BIOS, Saturn is mapped', () => {
  const { BIOS_MAP, getSystemInfo } = loadSystemMap();
  assert.equal(BIOS_MAP.psx.contents.length, 7);
  assert.ok(BIOS_MAP.psx.contents.includes('scph1001.bin'));
  assert.equal(BIOS_MAP['3do'].contents.length, 10);

  assert.deepEqual(
    { file: getSystemInfo('fds').bios.file, required: getSystemInfo('fds').bios.required },
    { file: 'nes.zip', required: true },
  );
  assert.equal(getSystemInfo('famicom').bios.required, false);
  assert.ok(BIOS_MAP.fds.contents.includes('disksys.rom'));

  for (const id of ['saturn', 'segasaturn']) {
    assert.equal(getSystemInfo(id).bios.file, 'saturn_bios.bin', id);
    assert.equal(getSystemInfo(id).bios.required, false, id);
  }
  assert.equal(getSystemInfo('gbc').bios.file, getSystemInfo('gba').bios.file);
});
