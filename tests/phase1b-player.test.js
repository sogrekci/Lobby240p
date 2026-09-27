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

const RuntimeApi = require('../system/js/emulatorjsRuntime');

const DEFAULT_SEARCH = '?rom=%2Fgames%2Froms%2Fnes%2FGame.zip&core=nes&name=Game&gameId=12345';
const CDN_423 = 'https://cdn.emulatorjs.org/4.2.3/data/';
const LOCAL_423 = '/runtime/emulatorjs/4.2.3/';

function createPlayerHarness(extraQuery = '&runtime=cdn&fallback=1', { audioState = null, hostEvents = null, saves = null } = {}) {
  const classes = new Set();
  const elements = new Map([
    ['game', { style: {} }],
    ['load-error', { style: { display: 'none' } }],
    ['load-error-title', { textContent: '' }],
    ['load-error-detail', { textContent: '' }],
    ['press-start', {
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name) },
      focus() {},
    }],
  ]);
  const windowListeners = {};
  const audio = { resumed: false, closed: false };
  const scripts = [];
  const timers = [];
  const networkFetches = [];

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
    location: { search: DEFAULT_SEARCH + extraQuery },
    LobbyEmulatorJsRuntime: RuntimeApi,
    fetch: async (url) => {
      networkFetches.push(url);
      return new Response('{}', { status: 200 });
    },
    addEventListener(type, listener) { (windowListeners[type] ||= []).push(listener); },
    removeEventListener(type, listener) {
      windowListeners[type] = (windowListeners[type] || []).filter((entry) => entry !== listener);
    },
  };
  if (audioState) {
    window.AudioContext = class {
      constructor() { this.state = audioState; }
      resume() { audio.resumed = true; return Promise.resolve(); }
      close() { audio.closed = true; }
    };
  }
  if (saves) {
    window.location.href = `http://127.0.0.1:8080/system/player.html${window.location.search}`;
    window.LobbySavesClient = require('../system/js/savesClient');
    window.LobbyPlayerSaves = {
      install: (options) => saves.push(options),
      continueFrom: (stateId) => saves.push({ continueFrom: stateId }),
    };
  }
  if (hostEvents) {
    window.parent = { LobbyPlayerHost: { onPlayerEvent: (event) => hostEvents.push(event) } };
  }
  const quietConsole = { log() {}, warn() {}, error() {} };

  const context = vm.createContext({
    window,
    document,
    console: quietConsole,
    URLSearchParams,
    URL,
    Number,
    Promise,
    Response,
    encodeURIComponent,
    setTimeout(callback) {
      const timer = { callback, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
  });

  vm.runInContext(`${PLAYER_SOURCE}\n;globalThis.__phase1bPlayer = { loader, loadEmulatorJS };`, context);
  return {
    loader: context.__phase1bPlayer.loader, elements, scripts, timers, window, networkFetches,
    pressStartVisible: () => classes.has('visible'), windowListeners, audio,
  };
}

test('EmulatorJS loader accepts a successful CDN attempt as authoritative', () => {
  const harness = createPlayerHarness();
  assert.equal(harness.loader.state, 'loading-cdn');
  assert.equal(harness.scripts.length, 1);
  assert.equal(harness.scripts[0].src, `${CDN_423}loader.js`);
  assert.equal(harness.window.EJS_pathtodata, CDN_423);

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
  assert.equal(harness.window.EJS_pathtodata, LOCAL_423);
  assert.equal(harness.scripts[1].src, `${LOCAL_423}loader.js`);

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
  assert.match(harness.elements.get('load-error-detail').textContent, /CDN 4\.2\.3: request failed/);
  assert.match(harness.elements.get('load-error-detail').textContent, /LOCAL RUNTIME 4\.2\.3: request failed/);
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

test('offline mode loads only the local runtime of the chosen version and never falls back', () => {
  const harness = createPlayerHarness('&runtime=local&ejs=4.2.1');
  assert.equal(harness.scripts[0].src, '/runtime/emulatorjs/4.2.1/loader.js');
  harness.scripts[0].onerror();

  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.scripts.length, 1);
  assert.match(harness.elements.get('load-error-detail').textContent, /LOCAL RUNTIME 4\.2\.1: request failed/);
  assert.match(harness.elements.get('load-error-detail').textContent, /INSTALL THIS EMULATORJS VERSION/);
  assert.doesNotMatch(harness.elements.get('load-error-detail').textContent, /CDN/);
});

test('without runtime parameters the player uses the reference version from the CDN only', () => {
  const harness = createPlayerHarness('');
  assert.equal(harness.scripts[0].src, `${CDN_423}loader.js`);
  harness.scripts[0].onerror();
  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.scripts.length, 1);
});

test('an unsupported EmulatorJS version is refused before any script loads', () => {
  for (const version of ['3.1.5', 'stable', '../../evil', '4.2']) {
    const harness = createPlayerHarness(`&ejs=${encodeURIComponent(version)}`);
    assert.equal(harness.scripts.length, 0, version);
    assert.match(harness.elements.get('load-error-title').textContent, /UNSUPPORTED EMULATORJS VERSION/, version);
  }
});

test('the EmulatorJS update check is answered locally; other requests pass through', async () => {
  const harness = createPlayerHarness();
  const answer = await harness.window.fetch(RuntimeApi.UPDATE_CHECK_URL);
  assert.equal(answer.ok, false);
  assert.deepEqual(harness.networkFetches, []);

  await harness.window.fetch('/runtime/emulatorjs/4.2.3/cores/reports/fceumm.json');
  await harness.window.fetch({ url: 'https://cdn.emulatorjs.org/4.2.3/data/emulator.min.js' });
  assert.equal(harness.networkFetches.length, 2);
});

test('EmulatorJS menus use the interface language instead of the OS locale', () => {
  const harness = createPlayerHarness();
  assert.equal(harness.window.EJS_language, 'en-US');
  assert.equal(harness.window.EJS_disableAutoLang, false);
});

test('presentation parameters map to documented EmulatorJS options', () => {
  let harness = createPlayerHarness('&runtime=cdn&shader=crt-geom.glslp&volume=70&host=popup&fullscreen=1');
  assert.deepEqual({ ...harness.window.EJS_defaultOptions }, { shader: 'crt-geom.glslp' });
  assert.equal(harness.window.EJS_volume, 0.7);
  assert.equal(harness.window.EJS_fullscreenOnLoaded, true);
  assert.deepEqual({ ...harness.window.EJS_Buttons }, { exitEmulation: false });

  // Inline fullscreen belongs to the launcher; "none" and odd shaders are ignored.
  harness = createPlayerHarness('&runtime=cdn&shader=none&host=inline&fullscreen=1');
  assert.equal(harness.window.EJS_defaultOptions, undefined);
  assert.equal(harness.window.EJS_fullscreenOnLoaded, undefined);
  assert.equal(harness.window.EJS_volume, undefined);
  harness = createPlayerHarness('&runtime=cdn&shader=../evil<script>');
  assert.equal(harness.window.EJS_defaultOptions, undefined);
});

test('core options a console frame needs become EmulatorJS default options', () => {
  const query = new URLSearchParams({ runtime: 'cdn', shader: 'crt-geom.glslp' });
  query.append('coreopt', 'melonds_screen_layout=Top/Bottom');
  query.append('coreopt', 'melonds_screen_gap=98');
  query.append('coreopt', 'Bad-Key=1');
  query.append('coreopt', 'melonds_touch_mode="><script>');
  const harness = createPlayerHarness(`&${query.toString()}`);
  assert.deepEqual({ ...harness.window.EJS_defaultOptions }, {
    melonds_screen_layout: 'Top/Bottom',
    melonds_screen_gap: '98',
    shader: 'crt-geom.glslp',
  });
});

test('an inline player reports its events to the launcher; a popup has no host', () => {
  const events = [];
  let harness = createPlayerHarness('&runtime=cdn&host=inline', { hostEvents: events });
  harness.window.EJS_onGameStart();
  assert.deepEqual(events, ['started']);

  const popupEvents = [];
  harness = createPlayerHarness('&runtime=cdn&host=popup', { hostEvents: popupEvents });
  harness.window.EJS_onGameStart();
  assert.deepEqual(popupEvents, []);
});

test('PRESS START appears only when audio starts suspended and a click or Enter dismisses it', () => {
  let harness = createPlayerHarness('&runtime=cdn', { audioState: 'running' });
  harness.window.EJS_onGameStart();
  assert.equal(harness.pressStartVisible(), false);
  assert.equal(harness.audio.closed, true);

  const events = [];
  harness = createPlayerHarness('&runtime=cdn&host=inline', { audioState: 'suspended', hostEvents: events });
  assert.equal(harness.pressStartVisible(), false, 'not before EmulatorJS has created its audio');
  harness.window.EJS_onGameStart();
  assert.equal(harness.pressStartVisible(), true);
  assert.deepEqual(events, ['started', 'press-start']);

  const [keyListener] = harness.windowListeners.keydown;
  keyListener({ type: 'keydown', key: 'a' });
  assert.equal(harness.pressStartVisible(), true, 'other keys stay with the game');
  keyListener({ type: 'keydown', key: 'Enter' });
  assert.equal(harness.pressStartVisible(), false);
  assert.equal(harness.audio.resumed, true);
  assert.deepEqual(events, ['started', 'press-start', 'audio-unlocked']);
  assert.deepEqual(harness.windowListeners.keydown, []);
  assert.deepEqual(harness.windowListeners.pointerdown, []);
});

test('the player installs disk saves and continues from a chosen state', () => {
  const calls = [];
  const harness = createPlayerHarness('&system=nes&keep=7&state=0000000002000-aaaa', { saves: calls });
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { systemId: 'nes', romPath: '/games/roms/nes/Game.zip', name: 'Game', keep: '7', ejsVersion: '4.2.3' },
    { continueFrom: '0000000002000-aaaa' },
  ]);
  assert.equal(harness.window.EJS_loadStateURL, undefined, 'EmulatorJS would load it too early');

  const bogus = [];
  createPlayerHarness('&system=nes&state=../../settings', { saves: bogus });
  assert.equal(bogus.some((call) => call.continueFrom), false, 'only valid save ids are used');
  const noSystem = [];
  createPlayerHarness('&state=autosave', { saves: noSystem });
  assert.equal(noSystem.length, 0);
});
