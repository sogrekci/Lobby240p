'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PLAYER_SOURCE = fs.readFileSync(
  path.resolve(__dirname, '..', 'system', 'js', 'player.js'),
  'utf8'
);

function createPlayerHarness() {
  const elements = new Map([
    ['game', { style: {} }],
    ['load-error', { style: { display: 'none' } }],
    ['load-error-title', { textContent: '' }],
    ['load-error-detail', { textContent: '' }],
  ]);
  const scripts = [];
  const timers = [];

  const document = {
    title: '',
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) {
      assert.equal(tag, 'script');
      return {
        src: '',
        dataset: {},
        removed: false,
        onload: null,
        onerror: null,
        remove() { this.removed = true; },
      };
    },
    body: {
      appendChild(script) { scripts.push(script); return script; },
    },
  };
  const window = {
    location: {
      search: '?rom=%2Fgames%2Froms%2Fnes%2FGame.zip&core=nes&name=Game&gameId=12345',
    },
  };
  const quietConsole = { log() {}, warn() {}, error() {} };

  const context = vm.createContext({
    window,
    document,
    console: quietConsole,
    URLSearchParams,
    Number,
    encodeURIComponent,
    setTimeout(callback) {
      const timer = { callback, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
  });

  vm.runInContext(`${PLAYER_SOURCE}\n;globalThis.__phase1bPlayer = { loader, loadEmulatorJS };`, context);
  return { loader: context.__phase1bPlayer.loader, elements, scripts, timers, window };
}

test('EmulatorJS loader accepts a successful CDN attempt as authoritative', () => {
  const harness = createPlayerHarness();
  assert.equal(harness.loader.state, 'loading-cdn');
  assert.equal(harness.scripts.length, 1);

  harness.scripts[0].onload();

  assert.equal(harness.loader.state, 'loaded');
  assert.equal(harness.loader.activeScript, null);
  assert.equal(harness.scripts.length, 1);
  assert.equal(harness.elements.get('load-error').style.display, 'none');
});

test('EmulatorJS loader falls back from CDN failure to one local attempt', () => {
  const harness = createPlayerHarness();
  harness.scripts[0].onerror();
  assert.equal(harness.loader.state, 'loading-local');
  assert.equal(harness.scripts.length, 2);
  assert.equal(harness.window.EJS_pathtodata, './emulators/data/');

  harness.scripts[1].onload();
  assert.equal(harness.loader.state, 'loaded');
  assert.equal(harness.scripts.length, 2);
});

test('both EmulatorJS loader failures produce a visible diagnostic', () => {
  const harness = createPlayerHarness();
  harness.scripts[0].onerror();
  harness.scripts[1].onerror();

  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.elements.get('load-error').style.display, 'flex');
  assert.match(harness.elements.get('load-error-title').textContent, /COULD NOT LOAD/);
  assert.match(harness.elements.get('load-error-detail').textContent, /CDN:/);
  assert.match(harness.elements.get('load-error-detail').textContent, /LOCAL:/);
});

test('late CDN completion after timeout cannot supersede the local loader', () => {
  const harness = createPlayerHarness();
  const lateCdnOnload = harness.scripts[0].onload;

  harness.timers[0].callback();
  assert.equal(harness.loader.state, 'loading-local');
  assert.equal(harness.scripts.length, 2);

  lateCdnOnload();
  assert.equal(harness.loader.state, 'loading-local');
  assert.equal(harness.scripts.length, 2);

  harness.scripts[1].onload();
  assert.equal(harness.loader.state, 'loaded');
  lateCdnOnload();
  assert.equal(harness.loader.state, 'loaded');
  assert.equal(harness.scripts.length, 2);
});
