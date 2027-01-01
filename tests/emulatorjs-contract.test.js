'use strict';

// The list of names Lobby240p relies on in EmulatorJS
// (system/data/emulatorjs-contract.json) must stay in step with the code:
// every name the code uses is listed, and every listed name is still used.
// tools/check-emulatorjs.js looks for the list in a version.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const check = require('../tools/check-emulatorjs');
const runtime = require('../system/js/emulatorjsRuntime');

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const contract = check.loadContract();
const group = (file, kind, about) => contract.groups.find((entry) => entry.file === file && entry.kind === kind && entry.about.startsWith(about));
const PLAYER_FILES = ['system/js/player.js', 'system/js/playerSaves.js', 'system/js/batterySaves.js', 'system/js/emulatorAdapter.js'];

test('every EJS_ option and callback the player sets is in the list, and every listed one is set', () => {
  const used = new Set();
  for (const file of PLAYER_FILES) {
    for (const match of read(file).matchAll(/\b(?:window|root)\.(EJS_\w+)/g)) used.add(match[1]);
  }
  const listed = new Set(group('loader.js', 'name', 'EJS_').names);
  assert.deepEqual([...used].filter((name) => !listed.has(name)), [], 'used but not listed');
  assert.deepEqual([...listed].filter((name) => !used.has(name)), [], 'listed but no longer used');
});

test('every EmulatorJS member the adapter uses is in the list, and every listed one is used', () => {
  const ARRAY_METHODS = new Set(['findIndex', 'includes', 'indexOf', 'map', 'some', 'filter', 'length']);
  const adapter = read('system/js/emulatorAdapter.js');
  const used = new Set();
  for (const match of adapter.matchAll(/\b(?:ejs|gm|handler|manager\(\)|emulator\(\))\??((?:\.[A-Za-z_$][\w$]*\??)+)/g)) {
    for (const name of match[1].split('.').map((part) => part.replace('?', '')).filter(Boolean)) {
      if (!ARRAY_METHODS.has(name)) used.add(name);
    }
  }
  used.add('started'); // playerSaves.js waits for ejs.started
  const listed = new Set(group('emulator.min.js', 'name', 'members').names);
  assert.deepEqual([...used].filter((name) => !listed.has(name)).sort(), [], 'used but not listed');
  const code = PLAYER_FILES.map(read).join('\n');
  assert.deepEqual([...listed].filter((name) => !new RegExp(`\\.${name}\\b`).test(code)), [], 'listed but no longer used');
});

test('the bar buttons the player turns off are the ones in the list', () => {
  const buttons = /EJS_Buttons = \{([^}]*)\}/.exec(read('system/js/player.js'))[1];
  assert.deepEqual([...buttons.matchAll(/(\w+):/g)].map((match) => match[1]), group('emulator.min.js', 'name', 'buttons').names);
});

test('the gamepad labels and the update check URL in the list are the ones the code uses', () => {
  const adapter = read('system/js/emulatorAdapter.js');
  for (const name of group('emulator.min.js', 'text', 'gamepad').names) {
    assert.ok(adapter.includes(`'${name}'`) || adapter.includes(`${name}:`), `${name} is used by the adapter`);
  }
  assert.deepEqual(group('emulator.min.js', 'text', 'the update check').names, [runtime.UPDATE_CHECK_URL.replace(/^https:\/\//, '')]);
});

test('the check finds whole names, reports what is missing and a file it could not read', () => {
  const small = {
    groups: [
      { file: 'loader.js', about: 'options', kind: 'name', names: ['EJS_core', 'EJS_ready'] },
      { file: 'emulator.min.js', about: 'members', kind: 'name', names: ['getState', 'controls'] },
      { file: 'emulator.min.js', about: 'labels', kind: 'text', names: ['DPAD_UP'] },
      { file: 'other.js', about: 'gone', kind: 'name', names: ['x'] },
    ],
  };
  const results = check.checkSources(small, {
    'loader.js': 'config.core=window.EJS_core;config.readyX=window.EJS_readyX;',
    'emulator.min.js': 'this.getStateX=1;this.controls={};const l={12:"DPAD_UP"}',
    'other.js': null,
  });
  assert.deepEqual(results.map((result) => [result.file, result.missing, result.absent]), [
    ['loader.js', ['EJS_ready'], false],
    ['emulator.min.js', ['getState'], false],
    ['emulator.min.js', [], false],
    ['other.js', ['x'], true],
  ]);
  const { text, missing } = check.report('9.9.9', 'test', results);
  assert.equal(missing, 3);
  assert.match(text, /MISSING EJS_ready/);
  assert.match(text, /other\.js: FILE NOT FOUND/);
  assert.equal(check.report('9.9.9', 'test', check.checkSources(small, {
    'loader.js': 'EJS_core EJS_ready', 'emulator.min.js': 'getState controls DPAD_UP', 'other.js': 'x',
  })).missing, 0);
  assert.deepEqual(check.contractFiles(contract).sort(), ['emulator.min.js', 'loader.js']);
});

test('the check reads an installed runtime before the CDN', async (t) => {
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'lobby-ejs-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const local = path.join(root, 'runtime', 'emulatorjs', '4.2.3');
  fs.mkdirSync(local, { recursive: true });
  fs.writeFileSync(path.join(local, 'loader.js'), 'EJS_core');
  fs.writeFileSync(path.join(local, 'emulator.min.js'), 'getState');
  const fetched = [];
  const fetchText = async (url) => { fetched.push(url); return 'remote'; };
  const installed = await check.readSources('4.2.3', ['loader.js', 'emulator.min.js'], { root, fetchText });
  assert.equal(installed.sources['loader.js'], 'EJS_core');
  assert.deepEqual(fetched, []);
  const remote = await check.readSources('4.3.0-pre', ['loader.js'], { root, fetchText });
  assert.deepEqual(fetched, ['https://cdn.emulatorjs.org/4.3.0-pre/data/loader.js']);
  assert.equal(remote.sources['loader.js'], 'remote');
});

test('the classes the touch buttons\' stylesheet names are in the list, and every listed one is used', () => {
  const used = new Set([...read('system/css/touchPad.css').matchAll(/\.(ejs_\w+)/g)].map((match) => match[1]));
  assert.deepEqual([...used].sort(), [...group('emulator.min.js', 'name', 'classes').names].sort());
});
