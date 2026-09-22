'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const definitions = require('../system/js/systemDefinitions');

const MANIFEST_TEXT = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'data', 'bios.json'), 'utf8');

// systemMap.js fills BIOS_MAP from system/data/bios.json (Phase 6).
async function loadSystemMap(fetchImpl = async (url) => {
  assert.equal(url, 'data/bios.json');
  return { ok: true, json: async () => JSON.parse(MANIFEST_TEXT) };
}) {
  const context = vm.createContext({
    LobbySystemDefinitions: definitions,
    fetch: fetchImpl,
    DOMParser: class {},
    console: { error() {} },
  });
  vm.runInContext(
    `${fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', 'systemMap.js'), 'utf8')}
     ;globalThis.__bios = { BIOS_MAP, getSystemInfo, loadBiosManifest };`,
    context,
  );
  await context.__bios.loadBiosManifest();
  return context.__bios;
}

test('every BIOS key used by a system definition gets its file from the manifest', async () => {
  const { BIOS_MAP } = await loadSystemMap();
  const usedKeys = new Set(Object.values(definitions.SYSTEM_DEFINITIONS)
    .map((definition) => definition.biosKey)
    .filter(Boolean));
  assert.deepEqual(Object.keys(BIOS_MAP).sort(), [...usedKeys].sort());
  for (const [key, entry] of Object.entries(BIOS_MAP)) {
    assert.equal(typeof entry.file, 'string', key);
    assert.equal(typeof entry.required, 'boolean', key);
  }
});

test('manifest details: FDS requires nes.zip, NES does not, Saturn and Game Boy map as documented', async () => {
  const { getSystemInfo } = await loadSystemMap();
  assert.deepEqual(
    { file: getSystemInfo('fds').bios.file, required: getSystemInfo('fds').bios.required },
    { file: 'nes.zip', required: true },
  );
  assert.equal(getSystemInfo('famicom').bios.required, false);
  for (const id of ['saturn', 'segasaturn']) {
    assert.equal(getSystemInfo(id).bios.file, 'saturn_bios.bin', id);
    assert.equal(getSystemInfo(id).bios.required, false, id);
  }
  assert.equal(getSystemInfo('gbc').bios.file, getSystemInfo('gba').bios.file);
  assert.equal(getSystemInfo('ps1').biosKey, 'psx');
  assert.deepEqual([...getSystemInfo('ps1').aliases], ['ps1', 'psx']);
});

test('without the manifest no BIOS is mapped (and none is passed to EmulatorJS)', async () => {
  const { BIOS_MAP, getSystemInfo } = await loadSystemMap(async () => ({ ok: false, status: 404 }));
  assert.deepEqual(Object.keys(BIOS_MAP), []);
  assert.equal(getSystemInfo('psx').bios, null);
});
