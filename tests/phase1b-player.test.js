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

// A <video> whose play() answers from playResults ('ok' or 'blocked').
function fakeVideo(playResults = []) {
  const attributes = {};
  return {
    listeners: {}, paused: true, muted: false, volume: 1, videoWidth: 320, videoHeight: 240, plays: 0,
    set src(value) { attributes.src = value; },
    get src() { return attributes.src ?? ''; },
    getAttribute(name) { return attributes[name] ?? null; },
    removeAttribute(name) { delete attributes[name]; },
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); },
    emit(type) { for (const listener of this.listeners[type] || []) listener({ type }); },
    play() {
      this.plays++;
      if ((playResults.shift() ?? 'ok') !== 'ok') return Promise.reject(new Error('blocked'));
      this.paused = false;
      return Promise.resolve();
    },
    pause() { this.paused = true; },
  };
}

function fakeClassList() {
  const values = new Set();
  return { values, add: (name) => values.add(name), remove: (name) => values.delete(name), contains: (name) => values.has(name) };
}

async function settle5() {
  for (let index = 0; index < 5; index++) await new Promise((resolve) => setImmediate(resolve));
}

// files: { url: body } served by fetch (anything else is a 404).
function createPlayerHarness(extraQuery = '&runtime=cdn&fallback=1', { audioState = null, hostEvents = null, saves = null, search = null, video = null, emulator = null, files = null, popupMenu = null, touch = null } = {}) {
  const classes = new Set();
  const elements = new Map([
    ['demo-screen', { classList: fakeClassList() }],
    ['demo-video', video || fakeVideo()],
    ['demo-test-name', { textContent: '' }],
    ['player-toast', { textContent: '', classList: fakeClassList() }],
    ['perf-readout', { hidden: true, textContent: '' }],
    ['press-start-hint', { textContent: 'CLICK OR PRESS ENTER TO BEGIN' }],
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
  const intervals = [];
  const clock = { now: 0 };
  const networkFetches = [];
  const loaders = []; // loader.js downloads, answered by the test

  const document = {
    title: '',
    getElementById(id) { return elements.get(id) || null; },
    querySelector(selector) { return selector === '#game canvas' ? { width: 1280, height: 960 } : null; },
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
    location: { search: search ?? DEFAULT_SEARCH + extraQuery },
    LobbyEmulatorJsRuntime: RuntimeApi,
    LobbyPlaylistReferences: require('../system/js/playlistReferences'),
    fetch: async (url, init = {}) => {
      if (String(url).endsWith('/loader.js')) {
        return new Promise((resolve, reject) => {
          const settle = (action) => async () => { action(); await settle5(); };
          loaders.push({
            url, signal: init.signal,
            answer: settle(() => resolve(new Response('/* loader */', { status: 200 }))),
            refuse: settle(() => resolve(new Response('', { status: 404 }))),
            fail: settle(() => reject(new TypeError('network'))),
          });
        });
      }
      networkFetches.push(url);
      if (files) return url in files ? new Response(files[url], { status: 200 }) : new Response(null, { status: 404 });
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
  if (emulator) {
    window.LobbyEmulatorAdapter = require('../system/js/emulatorAdapter');
    window.EJS_emulator = emulator;
  }
  if (hostEvents) {
    window.parent = { LobbyPlayerHost: { onPlayerEvent: (event, detail) => hostEvents.push(event === 'touch' ? [event, detail] : event) } };
  }
  if (touch) {
    window.LobbyTouchPad = {
      layoutFor: (core) => [`the buttons of ${core}`],
      install: (options) => { touch.push(options); options.onChange(true); },
    };
  }
  if (popupMenu) {
    window.LobbyPopupMenu = {
      install: (options) => {
        popupMenu.push({ install: options });
        return { gameStarted: () => popupMenu.push('started'), isOpen: () => popupMenu.menuOpen === true };
      },
    };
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
    Blob,
    AbortController,
    encodeURIComponent,
    setTimeout(callback) {
      const timer = { callback, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    setInterval(callback) { intervals.push(callback); return intervals.length; },
    requestAnimationFrame() { return 0; },
    performance: { now: () => clock.now },
  });

  vm.runInContext(`${PLAYER_SOURCE}\n;globalThis.__phase1bPlayer = { loader, loadEmulatorJS };`, context);
  return {
    loader: context.__phase1bPlayer.loader, elements, scripts, loaders, timers, intervals, clock, window, networkFetches, document,
    pressStartVisible: () => classes.has('visible'), windowListeners, audio,
  };
}

test('EmulatorJS loader accepts a successful CDN attempt as authoritative', async () => {
  const harness = createPlayerHarness();
  assert.equal(harness.loader.state, 'loading-cdn');
  assert.deepEqual(harness.loaders.map((request) => request.url), [`${CDN_423}loader.js`]);
  assert.equal(harness.window.EJS_pathtodata, CDN_423);
  assert.equal(harness.scripts.length, 0, 'nothing runs before it has arrived');

  await harness.loaders[0].answer();

  assert.equal(harness.loader.state, 'loaded');
  assert.equal(harness.scripts.length, 1);
  assert.match(harness.scripts[0].src, /^blob:/);
  assert.equal(harness.timers[0].cleared, true);
  assert.equal(harness.loaders.length, 1);
  assert.equal(harness.elements.get('load-error').style.display, 'none');
});

test('EmulatorJS loader falls back from CDN failure to one local attempt', async () => {
  for (const failure of ['fail', 'refuse']) {
    const harness = createPlayerHarness();
    await harness.loaders[0][failure]();
    assert.equal(harness.loader.state, 'loading-local');
    assert.deepEqual(harness.loaders.map((request) => request.url), [`${CDN_423}loader.js`, `${LOCAL_423}loader.js`]);
    assert.equal(harness.window.EJS_pathtodata, LOCAL_423);

    await harness.loaders[1].answer();
    assert.equal(harness.loader.state, 'loaded');
    assert.equal(harness.scripts.length, 1);
  }
});

test('both EmulatorJS loader failures produce a visible diagnostic', async () => {
  const harness = createPlayerHarness();
  await harness.loaders[0].fail();
  await harness.loaders[1].fail();

  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.scripts.length, 0);
  assert.equal(harness.elements.get('load-error').style.display, 'flex');
  assert.match(harness.elements.get('load-error-title').textContent, /COULD NOT LOAD/);
  assert.match(harness.elements.get('load-error-detail').textContent, /CDN 4\.2\.3: request failed/);
  assert.match(harness.elements.get('load-error-detail').textContent, /LOCAL RUNTIME 4\.2\.3: request failed/);
});

test('a loader that timed out is cancelled and never runs, however late it arrives (code review part 3)', async () => {
  const harness = createPlayerHarness();
  harness.timers[0].callback();
  assert.equal(harness.loader.state, 'loading-local');
  assert.equal(harness.loaders[0].signal.aborted, true);
  assert.equal(harness.loaders.length, 2);

  await harness.loaders[0].answer();
  assert.equal(harness.loader.state, 'loading-local');
  assert.equal(harness.scripts.length, 0, 'EmulatorJS would start twice');

  await harness.loaders[1].answer();
  assert.equal(harness.loader.state, 'loaded');
  assert.equal(harness.scripts.length, 1);
  assert.equal(harness.window.EJS_pathtodata, LOCAL_423);
});

test('offline mode loads only the local runtime of the chosen version and never falls back', async () => {
  const harness = createPlayerHarness('&runtime=local&ejs=4.2.1');
  assert.equal(harness.loaders[0].url, '/runtime/emulatorjs/4.2.1/loader.js');
  await harness.loaders[0].refuse();

  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.loaders.length, 1);
  assert.match(harness.elements.get('load-error-detail').textContent, /LOCAL RUNTIME 4\.2\.1: request failed/);
  assert.match(harness.elements.get('load-error-detail').textContent, /INSTALL THIS EMULATORJS VERSION/);
  assert.doesNotMatch(harness.elements.get('load-error-detail').textContent, /CDN/);
});

test('without runtime parameters the player uses the reference version from the CDN only', async () => {
  const harness = createPlayerHarness('');
  assert.equal(harness.loaders[0].url, `${CDN_423}loader.js`);
  await harness.loaders[0].fail();
  assert.equal(harness.loader.state, 'failed');
  assert.equal(harness.loaders.length, 1);
});

test('an unsupported EmulatorJS version is refused before any script loads', () => {
  for (const version of ['3.1.5', 'stable', '../../evil', '4.2']) {
    const harness = createPlayerHarness(`&ejs=${encodeURIComponent(version)}`);
    assert.equal(harness.loaders.length, 0, version);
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
  const popupMenu = [];
  let harness = createPlayerHarness('&runtime=cdn&shader=crt-geom.glslp&volume=70&host=popup&fullscreen=1', { popupMenu });
  assert.deepEqual({ ...harness.window.EJS_defaultOptions }, { shader: 'crt-geom.glslp' });
  assert.equal(harness.window.EJS_volume, 0.7);
  // The popup's fullscreen is its own, on the whole page, so its pause menu
  // shows in it; EmulatorJS's fullscreen (and its button) covered the game
  // only and hid the menu.
  assert.equal(harness.window.EJS_fullscreenOnLoaded, undefined);
  assert.equal(popupMenu[0].install.fullscreen, true);
  assert.deepEqual({ ...harness.window.EJS_Buttons }, { exitEmulation: false, fullscreen: false });
  harness.window.EJS_onGameStart();
  assert.equal(popupMenu.at(-1), 'started', 'the popup shows its hint and asks for fullscreen once the game runs');

  // Inline fullscreen belongs to the launcher; "none" and odd shaders are ignored.
  harness = createPlayerHarness('&runtime=cdn&shader=none&host=inline&fullscreen=1');
  assert.equal(harness.window.EJS_defaultOptions, undefined);
  assert.equal(harness.window.EJS_fullscreenOnLoaded, undefined);
  assert.equal(harness.window.EJS_volume, undefined);
  harness = createPlayerHarness('&runtime=cdn&shader=../evil<script>');
  assert.equal(harness.window.EJS_defaultOptions, undefined);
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

test('a gamepad press on PRESS START only explains that a click or key starts the game', () => {
  const events = [];
  const harness = createPlayerHarness('&runtime=cdn&host=inline', { audioState: 'suspended', hostEvents: events });
  harness.window.EJS_onGameStart();
  const layer = harness.window.LobbyPressStart;
  assert.equal(layer.visible(), true);
  assert.equal(layer.explainGamepad(), true);
  assert.equal(harness.pressStartVisible(), true, 'the layer stays: the game waits for the sound');
  assert.match(harness.elements.get('press-start-hint').textContent, /ONLY AFTER A CLICK OR A KEY/);
  assert.equal(harness.audio.resumed, false, 'a gamepad press cannot turn the sound on');
  harness.windowListeners.pointerdown[0]({ type: 'pointerdown' });
  assert.equal(harness.audio.resumed, true, 'a click does');
  assert.equal(harness.pressStartVisible(), false);
  assert.equal(layer.explainGamepad(), false);
  assert.deepEqual(events, ['started', 'press-start', 'press-start-gamepad', 'audio-unlocked']);
});

test('a gamepad connected before the game starts gets player 1', () => {
  const emulator = {
    gamepad: { gamepads: [{ id: 'Arcade Stick', index: 0 }], listeners: {} },
    gamepadSelection: ['', '', '', ''],
  };
  const harness = createPlayerHarness('&runtime=cdn', { emulator });
  harness.window.EJS_onGameStart();
  assert.deepEqual(emulator.gamepadSelection, ['Arcade Stick_0', '', '', '']);
  emulator.gamepad.gamepads.push({ id: 'Second', index: 1 });
  harness.windowListeners.gamepadconnected[0]({});
  harness.timers.at(-1).callback();
  assert.deepEqual(emulator.gamepadSelection, ['Arcade Stick_0', 'Second_1', '', '']);
});

test('a playlist hands EmulatorJS its discs from its own folder, read before EmulatorJS loads', async () => {
  const diskChoices = [];
  const emulator = { gameManager: { getCurrentDisk: () => 0 }, handleSpecialOptions: (name, value) => diskChoices.push([name, value]) };
  const harness = createPlayerHarness('', {
    search: '?rom=%2Fgames%2Froms%2Fpsx%2FMGS%20(USA).m3u&core=psx&name=MGS&gameId=7&runtime=local',
    emulator,
    files: {
      '/games/roms/psx/MGS%20(USA).m3u': '\uFEFF#EXTM3U\n./MGS (Disc 1).chd\r\nCD/MGS (Disc 2).chd|Disc 2\n../Outside.chd\n/Absolute.chd\nhttp://example.com/Remote.chd\n\nMissing.chd\n',
      '/games/roms/psx/MGS%20(Disc%201).chd': 'disc one',
      '/games/roms/psx/CD/MGS%20(Disc%202).chd': 'disc two',
    },
  });
  assert.equal(harness.loaders.length, 0, 'EmulatorJS waits for the discs');
  for (let tick = 0; tick < 50 && !harness.loaders.length; tick++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.loaders.length, 1);
  const discs = harness.window.EJS_externalFiles;
  assert.deepEqual(Object.keys(discs), ['/MGS (Disc 1).chd', '/CD/MGS (Disc 2).chd']);
  assert.equal(await discs['/MGS (Disc 1).chd'].text(), 'disc one');
  assert.equal(await discs['/CD/MGS (Disc 2).chd'].text(), 'disc two');
  assert.deepEqual(harness.networkFetches, [
    '/games/roms/psx/MGS%20(USA).m3u',
    '/games/roms/psx/MGS%20(Disc%201).chd',
    '/games/roms/psx/CD/MGS%20(Disc%202).chd',
    '/games/roms/psx/Missing.chd',
  ], 'nothing outside the playlist\'s folder');

  // A game of several discs starts despite EmulatorJS 4.2.3's disk menu:
  // its settings exist, and choosing the disc already in does nothing.
  harness.window.EJS_ready();
  assert.deepEqual(emulator.allSettings, {});
  emulator.handleSpecialOptions('disk', '0');
  emulator.handleSpecialOptions('disk', '1');
  assert.deepEqual(diskChoices, [['disk', '1']]);
});

test('a playlist that cannot be read still starts EmulatorJS; other games load at once without one', async () => {
  const harness = createPlayerHarness('', {
    search: '?rom=%2Fgames%2Froms%2Fpsx%2FGone.m3u&core=psx&name=Gone&gameId=7&runtime=local',
    files: {},
  });
  for (let tick = 0; tick < 50 && !harness.loaders.length; tick++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.loaders.length, 1);
  assert.equal(harness.window.EJS_externalFiles, undefined);
  const plain = createPlayerHarness('&runtime=local');
  assert.equal(plain.loaders.length, 1);
  assert.equal(plain.window.EJS_externalFiles, undefined);
});

test('threads=1|0 sets EmulatorJS\'s threads; PSP and DOS keep them whatever the setting', () => {
  const run = (query) => createPlayerHarness('', { search: `?rom=%2Fgames%2Froms%2Fnds%2FGame.nds&name=Game&gameId=12345${query}` }).window.EJS_threads;
  assert.equal(run('&core=nds&threads=1'), true);
  assert.equal(run('&core=nds&threads=0'), false);
  assert.equal(run('&core=nds'), undefined, 'AUTO: EmulatorJS\'s own default');
  // By system id, or by the core chosen with emulatorjs.core.
  for (const core of ['psp', 'ppsspp', 'dos', 'dosbox_pure']) {
    assert.equal(run(`&core=${core}`), true, `${core} needs threads`);
    assert.equal(run(`&core=${core}&threads=0`), true, `${core} keeps threads with OFF`);
  }
});

test('perf=1 shows the game\'s and the screen\'s frame rate, the core, threads, shader and canvas', () => {
  let frames = 100;
  const emulator = {
    gameManager: { getFrameNum: () => frames },
    getCore: () => 'melonds',
    config: { threads: true, defaultOptions: { shader: 'crt-geom.glslp' } },
    preGetSetting: () => undefined,
  };
  const harness = createPlayerHarness('', { search: '?rom=%2Fgames%2Froms%2Fnds%2FGame.nds&core=nds&name=Game&gameId=12345&threads=1&perf=1', emulator });
  const box = harness.elements.get('perf-readout');
  harness.window.EJS_onGameStart();
  assert.equal(box.hidden, false);
  frames = 130;
  harness.clock.now = 1000;
  harness.intervals[0]();
  assert.match(box.textContent, /^GAME 30\.0 FPS · SCREEN 0\.0 FPS\nMELONDS · THREADS (ON|OFF) · LEGACY \(WEBGL 1\)\nSHADER CRT-GEOM · CANVAS 1280×960$/);
  const threadsAtStart = /THREADS (ON|OFF)/.exec(box.textContent)[1];
  // EmulatorJS's own menu changes threads and shader during the game: the
  // core that runs keeps its threads until the next start; the shader is live.
  emulator.preGetSetting = (name) => ({ ejs_threads: threadsAtStart === 'ON' ? 'disabled' : 'enabled', shader: 'crt-zfast.glslp' })[name];
  harness.clock.now = 2000;
  harness.intervals[0]();
  assert.match(box.textContent, new RegExp(`THREADS ${threadsAtStart}`));
  assert.match(box.textContent, /SHADER CRT-ZFAST/);

  const plain = createPlayerHarness('', { emulator });
  plain.window.EJS_onGameStart();
  assert.equal(plain.elements.get('perf-readout').hidden, true, 'off by default');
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

// ---------- the demo library's games (Phase 7.4c) ----------

const DEMO_SEARCH = '?demo=1&core=nes&system=nes&rom=%2Fgames%2Fdemo%2Froms%2Fnes%2FMoon+Quest.zip&name=Moon+Quest&gameId=77&host=inline&volume=40';

async function settle() {
  for (let index = 0; index < 4; index++) await new Promise((resolve) => setImmediate(resolve));
}

test('a demo game without a video shows the test screen and loads no EmulatorJS', () => {
  const hostEvents = [];
  const harness = createPlayerHarness('', { search: DEMO_SEARCH, hostEvents });
  const screen = harness.elements.get('demo-screen').classList;
  assert.equal(screen.contains('visible'), true);
  assert.equal(screen.contains('test'), true);
  assert.match(harness.elements.get('demo-test-name').textContent, /^MOON QUEST IS A DEMO GAME/);
  assert.equal(harness.scripts.length, 0, 'no loader.js');
  assert.equal(harness.loader.state, 'idle');
  assert.equal(harness.window.EJS_gameUrl, undefined);
  assert.deepEqual(hostEvents, ['started'], 'the session starts (play time counts)');
  assert.equal(harness.document.title, 'Lobby240p — Moon Quest (demo)');
});

test('a demo game plays its preview video, which the pause menu pauses and resumes', async () => {
  const hostEvents = [];
  const video = fakeVideo();
  const harness = createPlayerHarness('', {
    search: `${DEMO_SEARCH}&video=${encodeURIComponent('/games/demo/roms/nes/../../media/2.mp4')}`, hostEvents, video,
  });
  assert.equal(video.src, '/games/demo/roms/nes/../../media/2.mp4');
  assert.equal(video.volume, 0.4);
  assert.equal(harness.elements.get('demo-screen').classList.contains('test'), false);
  await settle();
  assert.equal(video.paused, false);
  assert.deepEqual(hostEvents, []);
  video.emit('playing');
  assert.deepEqual(hostEvents, ['started']);
  assert.equal(harness.scripts.length, 0);

  const demo = harness.window.LobbyDemoPlayer;
  demo.pause();
  assert.equal(video.paused, true);
  demo.resume();
  assert.equal(video.paused, false);
});

test('a demo video the browser will not play with sound plays muted behind PRESS START; a broken one shows the test screen', async () => {
  const hostEvents = [];
  const video = fakeVideo(['blocked', 'ok']);
  const harness = createPlayerHarness('', { search: `${DEMO_SEARCH}&video=%2Fgames%2Fdemo%2Fmedia%2F1.mp4`, hostEvents, video });
  await settle();
  assert.equal(video.muted, true);
  assert.equal(video.paused, false);
  assert.equal(harness.pressStartVisible(), true);
  assert.deepEqual(hostEvents, ['press-start']);
  for (const listener of harness.windowListeners.keydown) listener({ type: 'keydown', key: 'Enter' });
  assert.equal(video.muted, false);
  assert.equal(harness.pressStartVisible(), false);

  const broken = fakeVideo();
  const other = createPlayerHarness('', { search: `${DEMO_SEARCH}&video=%2Fgames%2Fdemo%2Fmedia%2F9.mp4`, video: broken });
  broken.emit('error');
  assert.equal(other.elements.get('demo-screen').classList.contains('test'), true);
  assert.equal(broken.getAttribute('src'), null);

  const outside = createPlayerHarness('', { search: `${DEMO_SEARCH}&video=https%3A%2F%2Fexample.com%2Fv.mp4` });
  assert.equal(outside.elements.get('demo-screen').classList.contains('test'), true, 'only library paths play');
});

test('the player gives EmulatorJS the touch buttons of its core and tells the launcher about touch', async () => {
  const touch = [];
  const hostEvents = [];
  const harness = createPlayerHarness('&host=inline', { touch, hostEvents, audioState: 'suspended' });
  assert.deepEqual([...harness.window.EJS_VirtualGamepadSettings], ['the buttons of nes']);
  assert.deepEqual(hostEvents, [['touch', true]], 'a phone: from the start');
  harness.window.EJS_onGameStart();
  assert.equal(harness.elements.get('press-start-hint').textContent, 'TAP THE SCREEN TO BEGIN');
  touch[0].onChange(false);
  assert.equal(harness.elements.get('press-start-hint').textContent, 'CLICK OR PRESS ENTER TO BEGIN');

  const demoTouch = [];
  createPlayerHarness('', { search: '?demo=1&name=Demo&host=inline', touch: demoTouch });
  assert.equal(demoTouch[0].layout, null, 'a demo game has the pause button alone');
});
