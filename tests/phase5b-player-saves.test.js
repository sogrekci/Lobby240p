'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SavesClient = require('../system/js/savesClient');
const EmulatorAdapter = require('../system/js/emulatorAdapter');

const source = (name) => fs.readFileSync(path.resolve(__dirname, '..', 'system', 'js', name), 'utf8');
const GAME = { systemId: 'nes', romPath: '/games/roms/nes/Game (USA).nes' };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// ---------- savesClient ----------

test('the saves client builds game queries and frames screenshot + state in one body', async () => {
  const calls = [];
  const client = SavesClient.create(async (url, init = {}) => {
    calls.push({ url, init });
    return jsonResponse({ entry: { id: 'x' }, states: [] });
  });
  await client.saveState(GAME, {
    state: new Uint8Array([9, 9, 9]),
    screenshot: { bytes: new Uint8Array([1, 2]), format: 'jpg' },
    kind: 'autosave',
    name: 'Game',
    keep: 7,
  });
  const { url, init } = calls[0];
  const query = new URLSearchParams(url.split('?')[1]);
  assert.equal(url.split('?')[0], '/api/saves/state');
  assert.deepEqual([query.get('system'), query.get('rom'), query.get('kind'), query.get('keep')], ['nes', GAME.romPath, 'autosave', '7']);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['X-Screenshot-Bytes'], '2');
  assert.equal(init.headers['X-Screenshot-Type'], 'jpeg');
  assert.deepEqual([...init.body], [1, 2, 9, 9, 9]);

  await client.saveState(GAME, { state: new Uint8Array([5]) });
  assert.equal(calls[1].init.headers['X-Screenshot-Bytes'], undefined, 'no screenshot, no framing');
  assert.equal(new URLSearchParams(calls[1].url.split('?')[1]).has('keep'), false);
});

test('the saves client reports server errors and treats a missing save file as none', async () => {
  const client = SavesClient.create(async (url) => (url.startsWith('/api/saves/sav')
    ? new Response('', { status: 404 })
    : jsonResponse({ error: 'damaged', code: 'damaged-index' }, 409)));
  await assert.rejects(client.list(GAME), (error) => error.status === 409 && error.code === 'damaged-index');
  assert.equal(await client.readNewestSav(GAME), null);
  assert.equal(SavesClient.formatSaveTime(new Date(2026, 8, 23, 4, 5).getTime()), '2026-09-23 04:05');
  assert.equal(SavesClient.formatSaveTime(NaN), '');
});

// ---------- emulatorAdapter ----------

function fakeEmulator() {
  const calls = [];
  const files = new Map();
  const emulator = {
    paused: false,
    capture: { photo: { source: 'canvas', format: 'png', upscale: 1 } },
    pause() { calls.push('pause'); },
    play() { calls.push('play'); },
    takeScreenshot: async (...args) => {
      calls.push(['shot', ...args]);
      return { blob: new Blob([new Uint8Array([7, 7])]), format: 'png' };
    },
    gameManager: {
      getState: () => new Uint8Array([4, 2]),
      loadState: (bytes) => calls.push(['load', [...bytes]]),
      getSaveFilePath: () => '/data/saves/game.srm',
      getFrameNum: () => emulator.frames ?? 42,
      loadSaveFiles: () => calls.push('loadSaveFiles'),
      FS: {
        analyzePath: (p) => ({ exists: files.has(p) }),
        mkdir: (p) => files.set(p, 'dir'),
        unlink: (p) => files.delete(p),
        writeFile: (p, data) => files.set(p, [...data]),
      },
    },
  };
  return { emulator, calls, files };
}

test('the adapter detects each capability separately and never throws on a missing emulator', async () => {
  assert.deepEqual(EmulatorAdapter.create(() => null).capabilities(), { state: false, screenshot: false, pause: false, frames: false, saveFile: false, storeSaves: false, gameSaves: false, core: false, shader: false, cheats: false, arcadeCheats: false, gamepads: false, players: false });
  assert.deepEqual(EmulatorAdapter.create(() => { throw new Error('gone'); }).capabilities().state, false);
  const empty = EmulatorAdapter.create(() => ({}));
  assert.throws(() => empty.getState(), /does not provide "state"/);
  assert.equal(await empty.screenshot(), null);
  empty.pause();
  assert.equal(empty.saveFileName(), '');

  const { emulator, calls, files } = fakeEmulator();
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.deepEqual(adapter.capabilities(), { state: true, screenshot: true, pause: true, frames: true, saveFile: true, storeSaves: false, gameSaves: false, core: false, shader: false, cheats: false, arcadeCheats: false, gamepads: false, players: false });
  assert.equal(adapter.frameCount(), 42);
  assert.equal(EmulatorAdapter.create(() => ({})).frameCount(), null);
  assert.deepEqual([...adapter.getState()], [4, 2]);
  adapter.loadState(new Uint8Array([1]));
  const shot = await adapter.screenshot();
  assert.deepEqual([[...shot.bytes], shot.format], [[7, 7], 'png']);
  assert.deepEqual(calls.find((call) => call[0] === 'shot'), ['shot', 'canvas', 'png', 1], 'EmulatorJS capture settings');
  adapter.pause();
  adapter.resume();
  assert.equal(adapter.saveFileName(), 'game.srm');
  adapter.importSaveFile(new Uint8Array([3]));
  assert.deepEqual(files.get('/data/saves/game.srm'), [3]);
  assert.equal(files.get('/data'), 'dir');
  assert.ok(calls.includes('loadSaveFiles'));
  assert.deepEqual(calls.filter((call) => typeof call === 'string'), ['pause', 'play', 'loadSaveFiles']);
});

test('cheats go to the core beside EmulatorJS\'s own list, and come back after that list is drawn or a state loaded (1.2)', async () => {
  const sets = [];
  const emulator = {
    started: true,
    cheats: [{ desc: 'typed', code: 'AAAA', checked: true }],
    updateCheatUI() {
      this.gameManager.resetCheat();
      this.cheats.forEach((cheat, index) => this.gameManager.setCheat(index, cheat.checked, cheat.code));
    },
    gameManager: { resetCheat() { sets.length = 0; }, setCheat(...args) { sets.push(args); }, loadState() { sets.length = 0; }, getState() {} },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.capabilities().cheats, true);
  adapter.setCheats(['7E000101', '7E000202']);
  const both = [[0, true, 'AAAA'], [1, true, '7E000101'], [2, true, '7E000202']];
  assert.deepEqual(sets, both);
  assert.equal(emulator.cheats.length, 1, 'never in the list EmulatorJS keeps for the next start');
  emulator.updateCheatUI();
  assert.deepEqual(sets, both, 'after a code typed into EmulatorJS\'s menu');
  adapter.loadState(new Uint8Array([1]));
  assert.deepEqual(sets, []);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(sets, both, 'after a state');
  EmulatorAdapter.create(() => emulator).setCheats([]);
  assert.deepEqual(sets, [[0, true, 'AAAA']], 'the page\'s other adapter, all off');
  emulator.started = false;
  assert.throws(() => adapter.setCheats([]), /does not provide "cheats"/);
});

test('arcade cheats are the core\'s options; none is kept for the next start (1.2)', () => {
  const calls = [];
  const files = new Map();
  const emulator = {
    started: true,
    settings: { 'fbneo-cheat-2-dinou-Select_Stage': '2 - Two', shader: 'x' },
    saveSettings() { calls.push('saved'); },
    changeSettingOption(key, value, startOnly) { calls.push(['menu', key, value, startOnly]); },
    gameManager: {
      getCoreOptions: () => 'fbneo-dipswitch-dinou-Lives|3; 3|5\nfbneo-cheat-0-dinou-Infinite_Time|0 - Disabled; 0 - Disabled|1 - Enabled\nfbneo-cheat-2-dinou-Select_Stage|0 - Disabled; 0 - Disabled|1 - One|2 - Two',
      setVariable: (key, value) => calls.push([key, value]),
      FS: { analyzePath: (file) => ({ exists: files.has(file) }), mkdir: (file) => files.set(file, 'dir'), writeFile: (file, text) => files.set(file, text) },
    },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  const time = { key: 'fbneo-cheat-0-dinou-Infinite_Time', name: 'Infinite_Time', values: ['0 - Disabled', '1 - Enabled'], value: null };
  const stage = { key: 'fbneo-cheat-2-dinou-Select_Stage', name: 'Select_Stage', values: ['0 - Disabled', '1 - One', '2 - Two'], value: '2 - Two' };
  assert.deepEqual(adapter.arcadeCheats(), [time, stage]);
  adapter.clearArcadeCheats();
  assert.deepEqual(calls, [['menu', stage.key, '0 - Disabled', true], [stage.key, '0 - Disabled'], 'saved'], 'one of EmulatorJS\'s menu, from last time');
  assert.deepEqual(emulator.settings, { shader: 'x' });
  adapter.setArcadeCheat(time.key, '1 - Enabled');
  assert.equal(adapter.arcadeCheats()[0].value, '1 - Enabled');
  assert.equal(calls.filter((call) => call === 'saved').length, 1);
  adapter.writeCheatFiles([{ name: 'dinou.ini', text: 'cheat "A"' }]);
  assert.equal(files.get('/fbneo/cheats/dinou.ini'), 'cheat "A"');
  assert.deepEqual(EmulatorAdapter.create(() => ({})).arcadeCheats(), []);
});

test('the game\'s own saves go to their file, then to the browser\'s storage (1.0.1)', async () => {
  const { emulator, calls } = fakeEmulator();
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.storeSaveFiles(), null, 'an EmulatorJS without the functions: nothing to wait for');

  let answer;
  emulator.gameManager.saveSaveFiles = () => calls.push('file');
  emulator.gameManager.FS.syncfs = (populate, done) => { calls.push(`sync:${populate}`); answer = done; };
  assert.equal(adapter.capabilities().storeSaves, true);

  emulator.started = false;
  assert.equal(adapter.storeSaveFiles(), null, 'no game yet');
  emulator.started = true;
  assert.deepEqual(calls, []);

  let stored = adapter.storeSaveFiles();
  assert.deepEqual(calls, ['file', 'sync:false'], 'from memory to storage, never the other way');
  answer(null);
  assert.equal(await stored, true);

  stored = adapter.storeSaveFiles();
  answer(new Error('quota'));
  assert.equal(await stored, false);
  assert.equal(await adapter.storeSaveFiles({ timeoutMs: 5 }), false, 'a browser that never answers does not hold the exit');

  emulator.gameManager.saveSaveFiles = () => { throw new Error('aborted'); };
  assert.equal(await adapter.storeSaveFiles(), false);
});

test('leaving the page keeps the stored saves of every game: /data/saves stays mounted (1.0.1)', () => {
  const unmounted = [];
  const listeners = [];
  const emulator = { on: (event, listener) => listeners.push([event, listener]) };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.keepSavesMounted(), false, 'on "ready" there is no file system yet');
  assert.deepEqual(listeners.map(([event]) => event), ['exit']);

  const FS = { unmount(folder) { assert.equal(this, FS); unmounted.push(folder); } };
  emulator.gameManager = { FS };
  listeners[0][1](); // "exit", before the game manager's own listener
  FS.unmount('/data/saves');
  assert.deepEqual(unmounted, [], 'the write that follows finds the saves');
  FS.unmount('/other');
  assert.deepEqual(unmounted, ['/other']);

  const kept = FS.unmount;
  assert.equal(adapter.keepSavesMounted(), true);
  assert.equal(FS.unmount, kept, 'wrapped once');
  assert.equal(listeners.length, 1, 'one listener');
  assert.equal(EmulatorAdapter.create(() => null).keepSavesMounted(), false);
  assert.equal(EmulatorAdapter.create(() => ({})).keepSavesMounted(), false);
});

test('the adapter gives a pad EmulatorJS left without a player the first free player', () => {
  let labels = 0;
  const pad = { id: 'Arcade Stick', index: 0 };
  const emulator = {
    gamepad: { gamepads: [pad, null, { id: 'Second', index: 2 }], listeners: {} },
    gamepadSelection: ['', '', '', ''],
    updateGamepadLabels: () => { labels++; },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.capabilities().gamepads, true);
  assert.equal(adapter.adoptGamepads(), 2);
  assert.deepEqual(emulator.gamepadSelection, ['Arcade Stick_0', 'Second_2', '', '']);
  assert.equal(labels, 1);
  assert.equal(adapter.adoptGamepads(), 0, 'a pad with a player keeps it');
  emulator.gamepadSelection = ['Other_5', '', '', ''];
  emulator.gamepad.gamepads = [pad];
  assert.equal(adapter.adoptGamepads(), 1);
  assert.deepEqual(emulator.gamepadSelection, ['Other_5', 'Arcade Stick_0', '', ''], 'the first free player, not player 1 taken by another pad');
  emulator.gamepadSelection = ['A_1', 'B_2', 'C_3', 'D_4'];
  assert.equal(adapter.adoptGamepads(), 0, 'no free player');
  assert.equal(EmulatorAdapter.create(() => ({})).adoptGamepads(), 0);
});

test('a player a phone has is not given to a pad, and what a phone holds is let go', () => {
  const inputs = [];
  const pad = (id, index) => ({ id, index });
  const emulator = {
    started: true,
    gamepad: { gamepads: [pad('A', 0), pad('B', 1)], listeners: {}, getGamepads: () => [] },
    gamepadSelection: ['', '', '', ''],
    gameManager: { simulateInput: (...input) => inputs.push(input) },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.capabilities().players, true);
  adapter.reservePlayers([2]);
  assert.equal(adapter.adoptGamepads(), 2);
  assert.deepEqual(emulator.gamepadSelection, ['A_0', 'phone', 'B_1', '']);
  assert.deepEqual(adapter.padPlayers(), [1, 3]);
  adapter.reservePlayers([3, 4]);
  assert.deepEqual(emulator.gamepadSelection, ['A_0', 'B_1', 'phone', 'phone'], 'a pad in the way moves; the place given back is free');
  adapter.adoptGamepads();
  assert.deepEqual(adapter.padPlayers(), [1, 2]);
  adapter.reservePlayers([]);
  assert.deepEqual(emulator.gamepadSelection, ['A_0', 'B_1', '', '']);

  assert.equal(adapter.pressFor(3, 8, 1), true);
  assert.equal(adapter.pressFor(4, 16, 20000), true);
  assert.equal(adapter.pressFor(3, 0, 1), true);
  assert.equal(adapter.pressFor(3, 0, 0), true);
  for (const wrong of [[0, 1, 1], [5, 1, 1], [1, 24, 1], [1, -1, 1], [1, undefined, 1]]) assert.equal(adapter.pressFor(...wrong), false, 'no function of EmulatorJS\'s own');
  adapter.releasePlayers();
  adapter.releasePlayers();
  assert.deepEqual(inputs, [[2, 8, 1], [3, 16, 20000], [2, 0, 1], [2, 0, 0], [2, 8, 0], [3, 16, 0]]);

  // EmulatorJS 4.2.0 has no places: its pads are players in their order.
  const older = EmulatorAdapter.create(() => ({ started: true, gamepad: { gamepads: [pad('A', 0)] }, gameManager: { simulateInput() {} } }));
  older.reservePlayers([2]);
  assert.deepEqual(older.padPlayers(), [1]);
  assert.equal(EmulatorAdapter.create(() => null).pressFor(1, 0, 1), false);
  assert.deepEqual(EmulatorAdapter.create(() => null).padPlayers(), []);
});

test('pads that appear together are ordered standard first; a pad already playing keeps its player', () => {
  const joyCon = { id: 'Joy-Con (L) Gamepad', index: 0 };
  const ds4 = { id: 'DUALSHOCK 4 Wireless Controller Extended Gamepad', index: 1 };
  const pro = { id: 'Pro Controller Extended Gamepad', index: 2 };
  const live = (...pads) => () => pads.map((pad) => ({ ...pad, mapping: pad === joyCon ? '' : 'standard' }));
  const key = (pad) => `${pad.id}_${pad.index}`;

  // The game starts with both pads: Lobby240p gives the players.
  let emulator = { gamepad: { gamepads: [joyCon, ds4], listeners: {}, getGamepads: live(joyCon, ds4) }, gamepadSelection: ['', '', '', ''] };
  assert.equal(EmulatorAdapter.create(() => emulator).adoptGamepads(), 2);
  assert.deepEqual(emulator.gamepadSelection, [key(ds4), key(joyCon), '', ''], 'the pad the launcher listens to is player 1');

  // Safari: both appear at the first press in the game, and EmulatorJS
  // gives them players in the browser's order.
  emulator = { gamepad: { gamepads: [joyCon, ds4], listeners: {}, getGamepads: live(joyCon, ds4) }, gamepadSelection: [key(joyCon), key(ds4), '', ''] };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.adoptGamepads(), 0);
  assert.deepEqual(emulator.gamepadSelection, [key(ds4), key(joyCon), '', '']);
  emulator.gamepad.gamepads.push(pro);
  emulator.gamepadSelection[2] = key(pro);
  adapter.adoptGamepads();
  assert.deepEqual(emulator.gamepadSelection, [key(ds4), key(joyCon), key(pro), ''], 'a pad joining later: the next player');

  // A Joy-Con playing alone keeps player 1 when a DualShock 4 joins.
  emulator = { gamepad: { gamepads: [joyCon], listeners: {}, getGamepads: live(joyCon) }, gamepadSelection: [key(joyCon), '', '', ''] };
  const alone = EmulatorAdapter.create(() => emulator);
  alone.adoptGamepads();
  emulator.gamepad.gamepads.push(ds4);
  emulator.gamepad.getGamepads = live(joyCon, ds4);
  emulator.gamepadSelection[1] = key(ds4);
  alone.adoptGamepads();
  assert.deepEqual(emulator.gamepadSelection, [key(joyCon), key(ds4), '', '']);

  // Without the live pads: the browser's order.
  emulator = { gamepad: { gamepads: [joyCon, ds4], listeners: {}, getGamepads: () => { throw new Error('gone'); } }, gamepadSelection: ['', '', '', ''] };
  assert.equal(EmulatorAdapter.create(() => emulator).adoptGamepads(), 2);
  assert.deepEqual(emulator.gamepadSelection, [key(joyCon), key(ds4), '', '']);
});

test('players 2-4 get player 1\'s pad buttons, not its keys; a mapping of their own is kept', () => {
  const emulator = {
    defaultControllers: {
      0: { 0: { value: 'x', value2: 'BUTTON_2' }, 4: { value: 'up arrow', value2: 'DPAD_UP' }, 24: { value: '1' }, 27: {} },
      1: {}, 2: {}, 3: {},
    },
    controls: {
      0: { 0: { value: 88, value2: 'BUTTON_2' } },
      1: {},
      2: { 0: { value2: 'BUTTON_1' } },
      3: { 0: { value: 90 } },
    },
  };
  let redrawn = 0;
  emulator.checkGamepadInputs = () => { redrawn++; };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.sharePadControls(), 2, 'players 2 and 4');
  assert.equal(redrawn, 1, 'the controls menu shows the copy');
  const copy = { 0: { value2: 'BUTTON_2' }, 4: { value2: 'DPAD_UP' } };
  assert.deepEqual(JSON.parse(JSON.stringify(emulator.controls[1])), copy, 'the pad buttons only: the keyboard stays player 1\'s');
  assert.deepEqual(JSON.parse(JSON.stringify(emulator.controls[3])), copy, 'a player with keys only has no pad mapping');
  assert.deepEqual(JSON.parse(JSON.stringify(emulator.controls[2])), { 0: { value2: 'BUTTON_1' } }, 'set in EmulatorJS\'s menu: kept');
  assert.deepEqual(JSON.parse(JSON.stringify(emulator.controls[0])), { 0: { value: 88, value2: 'BUTTON_2' } });
  for (const player of [1, 2, 3]) {
    assert.deepEqual(JSON.parse(JSON.stringify(emulator.defaultControllers[player])), copy, 'Reset in EmulatorJS\'s menu keeps the copy');
  }
  emulator.controls[1] = copy;
  assert.equal(adapter.sharePadControls(), 0, 'once is enough');
  assert.equal(redrawn, 1, 'nothing to redraw');
  assert.equal(EmulatorAdapter.create(() => ({})).sharePadControls(), 0);
  assert.equal(EmulatorAdapter.create(() => ({ controls: {}, defaultControllers: {} })).sharePadControls(), 0);
});

test('the adapter makes the settings a game of several discs writes to before EmulatorJS 4.2.3 has them', () => {
  const emulator = {};
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.prepareDisksMenu(), true);
  assert.deepEqual(emulator.allSettings, {});
  emulator.allSettings.disk = '0';
  assert.equal(adapter.prepareDisksMenu(), false, 'settings that exist are kept');
  assert.deepEqual(emulator.allSettings, { disk: '0' });
  assert.equal(EmulatorAdapter.create(() => null).prepareDisksMenu(), false);
});

test('choosing the disc already in does nothing: a game of several discs starts', () => {
  const changes = [];
  let current = 0;
  const emulator = {
    gameManager: { getCurrentDisk: () => current },
    handleSpecialOptions(name, value) { changes.push([name, value, this === emulator]); if (name === 'disk') current = Number(value); },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.keepCurrentDisk(), true);
  assert.equal(adapter.keepCurrentDisk(), false, 'once');

  // What EmulatorJS 4.2.3 does when it builds the disk menu: disc 0, already in.
  emulator.handleSpecialOptions('disk', '0');
  assert.deepEqual(changes, []);
  // Another disc, from its menu, still changes; other options pass through.
  emulator.handleSpecialOptions('disk', '1');
  emulator.handleSpecialOptions('shader', 'crt');
  assert.deepEqual(changes, [['disk', '1', true], ['shader', 'crt', true]]);
  assert.equal(current, 1);

  // Without the game manager the choice goes through as before.
  delete emulator.gameManager;
  emulator.handleSpecialOptions('disk', '1');
  assert.deepEqual(changes.at(-1), ['disk', '1', true]);

  assert.equal(EmulatorAdapter.create(() => ({})).keepCurrentDisk(), false);
  assert.equal(EmulatorAdapter.create(() => null).keepCurrentDisk(), false);
});

test('the adapter reports the threads and shader EmulatorJS runs with, its own menu first', () => {
  const saved = {};
  const emulator = { config: { threads: false, defaultOptions: { shader: 'crt-geom.glslp' } }, preGetSetting: (name) => saved[name] };
  const adapter = EmulatorAdapter.create(() => emulator);
  const sab = typeof SharedArrayBuffer === 'function';
  assert.deepEqual(adapter.runningOptions(), { threads: false, webgl2: false, shader: 'crt-geom.glslp' });
  Object.assign(emulator, { supportsWebgl2: true, webgl2Enabled: true });
  assert.equal(adapter.runningOptions().webgl2, true);
  emulator.config.threads = true;
  assert.equal(adapter.runningOptions().threads, sab);
  saved.ejs_threads = 'disabled';
  saved.shader = 'disabled';
  assert.deepEqual(adapter.runningOptions(), { threads: false, webgl2: true, shader: 'none' }, 'EmulatorJS\'s menu wins');
  assert.equal(EmulatorAdapter.create(() => null).runningOptions(), null);
});

test('the adapter shows a shader without saving it and forgets the one of EmulatorJS\'s menu', () => {
  const calls = [];
  const emulator = {
    started: true,
    settings: { shader: 'crt-beam', volume: 1 },
    config: { shaders: { 'crt-lottes': 'code' }, defaultOptions: { shader: 'crt-zfast' } },
    enableShader() {},
    saveSettings() { calls.push({ ...this.settings }); },
    changeSettingOption(...args) { calls.push(args); },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.runningOptions().shader, 'crt-beam');
  assert.equal(adapter.showShader('crt-lottes'), true);
  assert.equal(adapter.showShader('crt-unknown'), false, 'EmulatorJS would show none');
  // 4.2.0 has no allSettings to ask.
  assert.equal(adapter.runningOptions().shader, 'crt-lottes');
  assert.equal(adapter.showShader('none'), true);
  assert.equal(adapter.runningOptions().shader, 'none');
  const putBack = adapter.forgetSavedShader();
  assert.deepEqual(calls, [['shader', 'crt-lottes', true], ['shader', 'disabled', true], { volume: 1 }]);
  putBack();
  assert.deepEqual(calls.at(-1), { volume: 1, shader: 'crt-beam' });
  adapter.forgetSavedShader();

  emulator.started = false;
  assert.equal(adapter.capabilities().shader, false, 'not before the game runs');
  assert.equal(adapter.showShader('crt-lottes'), false);
});

test('a paused game runs one frame to be drawn again, and stands still after it', async () => {
  const loop = [];
  let frame = 5;
  let running = false;
  const emulator = {
    started: true,
    paused: true,
    gameManager: {
      getFrameNum: () => { if (running) frame++; return frame; },
      toggleMainLoop(on) { loop.push(on); running = on === 1; },
    },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  await Promise.all([adapter.redrawPaused(), adapter.redrawPaused()]);
  assert.deepEqual(loop, [1, 0, 1, 0], 'one after the other');

  // Resumed meanwhile: the game goes on.
  const getFrameNum = emulator.gameManager.getFrameNum;
  emulator.gameManager.getFrameNum = () => frame;
  const redraw = adapter.redrawPaused();
  await new Promise((resolve) => setTimeout(resolve, 10));
  emulator.paused = false;
  await redraw;
  assert.deepEqual(loop, [1, 0, 1, 0, 1]);

  emulator.gameManager.getFrameNum = getFrameNum;
  await adapter.redrawPaused();
  assert.equal(loop.length, 5, 'a running game draws itself');
});

test('no frame runs from the moment the saves are stored for an exit until RESUME, whichever adapter asks', async () => {
  const loop = [];
  let frame = 5;
  const emulator = {
    started: true,
    paused: true,
    pause() { this.paused = true; },
    play() { this.paused = false; },
    gameManager: {
      getFrameNum: () => frame,
      toggleMainLoop(on) { loop.push(on); },
      saveSaveFiles() { loop.push('store'); },
      FS: { syncfs: (populate, done) => done(null) },
    },
  };
  // The player page has two: its own (a window of another size) and the saves'.
  const [saves, page] = [EmulatorAdapter.create(() => emulator), EmulatorAdapter.create(() => emulator)];
  const redraws = [saves.redrawPaused(), page.redrawPaused(), saves.redrawPaused(), page.redrawPaused()];
  assert.deepEqual(loop, [1], 'one at a time, for both');
  assert.equal(await saves.storeSaveFiles(), true);
  await Promise.all(redraws);
  await page.redrawPaused();
  assert.deepEqual(loop, [1, 0, 'store'], 'the frame on its way stops first, the waiting ones never run');

  saves.resume();
  saves.pause();
  const again = page.redrawPaused();
  frame += 1;
  await again;
  assert.deepEqual(loop.slice(3), [1, 0], 'after RESUME a paused game is drawn again');

  // Back from the question to the LOAD STATE list: the game stays paused.
  await saves.storeSaveFiles();
  saves.allowRedraws();
  assert.equal(loop.at(-1), 'store', 'nothing asked for a frame meanwhile');
  const beneath = page.redrawPaused();
  frame += 1;
  await beneath;
  assert.deepEqual(loop.slice(-3), ['store', 1, 0]);
  await saves.storeSaveFiles();
  await page.redrawPaused(); // the window resized under the question
  saves.allowRedraws();
  assert.deepEqual(loop.slice(-2), ['store', 1], 'drawn on the way back');
  frame += 1;
  await page.redrawPaused();

  // An exit stops a frame on its way: it is drawn after all on the way back.
  loop.length = 0;
  const stopped = page.redrawPaused();
  saves.holdRedraws();
  await stopped;
  assert.deepEqual(loop, [1, 0]);
  saves.allowRedraws();
  assert.deepEqual(loop, [1, 0, 1]);
  frame += 1;
  await page.redrawPaused();

  // Many quick steps: the one being drawn, and one more for the last of them.
  loop.length = 0;
  const steps = Array.from({ length: 8 }, () => saves.redrawPaused());
  emulator.gameManager.getFrameNum = () => { frame += 1; return frame; };
  await Promise.all(steps);
  assert.deepEqual(loop, [1, 0, 1, 0]);
});

test('EmulatorJS 4.2.0: a shader chosen in its own menu after one shown here is the one in use', () => {
  const emulator = {
    started: true,
    settings: {},
    allSettings: {}, // prepareDisksMenu's, which 4.2.0 never fills
    config: { shaders: { 'crt-lottes': 'code', 'crt-beam': 'code' }, defaultOptions: {} },
    enableShader() {},
    saveSettings() {},
    changeSettingOption(name, value, startOnly) { if (startOnly !== true) this.settings[name] = value; },
  };
  const [saves, page] = [EmulatorAdapter.create(() => emulator), EmulatorAdapter.create(() => emulator)];
  emulator.changeSettingOption('shader', 'crt-beam');
  saves.showShader('crt-lottes');
  assert.equal(page.runningOptions().shader, 'crt-lottes');
  emulator.changeSettingOption('shader', 'crt-beam'); // the same choice as before
  assert.equal(saves.runningOptions().shader, 'crt-beam');
  assert.equal(page.runningOptions().shader, 'crt-beam');
  saves.showShader('crt-lottes');
  emulator.changeSettingOption('shader', 'disabled');
  assert.equal(saves.runningOptions().shader, 'none');
});

test('the adapter hands EmulatorJS\'s gamepad listeners the pad\'s place in its list, not the browser index', () => {
  const seen = [];
  const pad = { id: '8BitDo Arcade Stick', index: 1 };
  const listeners = {
    buttondown: (event) => seen.push(['down', event.gamepadIndex, event.label]),
    buttonup: (event) => seen.push(['up', event.gamepadIndex]),
    axischanged: (event) => seen.push(['axis', event.gamepadIndex, event.axis]),
    connected: (event) => seen.push(['connected', event.gamepadIndex]),
    disconnected: (event) => seen.push(['disconnected', event.gamepadIndex]),
  };
  const emulator = { gamepad: { gamepads: [pad], listeners }, gamepadSelection: ['', '', '', ''] };
  const adapter = EmulatorAdapter.create(() => emulator);
  assert.equal(adapter.alignGamepadEvents(), true);
  assert.equal(adapter.alignGamepadEvents(), true, 'wrapping twice is harmless');
  // EmulatorJS dispatches with the browser index (1); the pad is at place 0.
  listeners.buttondown({ type: 'buttondown', index: 9, label: 'START', gamepadIndex: 1 });
  listeners.buttonup({ type: 'buttonup', index: 9, gamepadIndex: 1 });
  listeners.axischanged({ type: 'axischanged', axis: 'LEFT_STICK_X', value: 1, gamepadIndex: 1 });
  listeners.connected({ type: 'connected', gamepadIndex: 1 });
  listeners.disconnected({ type: 'disconnected', gamepadIndex: 1 });
  assert.deepEqual(seen, [['down', 0, 'START'], ['up', 0], ['axis', 0, 'LEFT_STICK_X'], ['connected', 0], ['disconnected', 1]]);
  assert.equal(EmulatorAdapter.create(() => ({})).alignGamepadEvents(), false);
});

test('on a system without an analog stick the sticks press the D-pad too', () => {
  const seen = [];
  const listeners = {
    buttondown: (event) => seen.push(['down', event.label, event.gamepadIndex]),
    buttonup: (event) => seen.push(['up', event.label]),
    axischanged: (event) => seen.push(['axis', event.axis, event.value]),
  };
  const emulator = { gamepad: { gamepads: [{ id: 'Stick', index: 1 }], listeners }, gamepadSelection: ['', '', '', ''] };
  EmulatorAdapter.create(() => emulator).alignGamepadEvents({ stickAsDpad: true });
  listeners.axischanged({ axis: 'LEFT_STICK_Y', value: -1, gamepadIndex: 1 });
  listeners.axischanged({ axis: 'LEFT_STICK_Y', value: -0.98, gamepadIndex: 1 });
  listeners.axischanged({ axis: 'LEFT_STICK_Y', value: 0.99, gamepadIndex: 1 });
  listeners.axischanged({ axis: 'LEFT_STICK_Y', value: 0, gamepadIndex: 1 });
  listeners.axischanged({ axis: 'RIGHT_STICK_X', value: 1, gamepadIndex: 1 });
  assert.deepEqual(seen, [
    ['axis', 'LEFT_STICK_Y', -1], ['down', 'DPAD_UP', 0],
    ['axis', 'LEFT_STICK_Y', -0.98],
    ['axis', 'LEFT_STICK_Y', 0.99], ['up', 'DPAD_UP'], ['down', 'DPAD_DOWN', 0],
    ['axis', 'LEFT_STICK_Y', 0], ['up', 'DPAD_DOWN'],
    ['axis', 'RIGHT_STICK_X', 1], ['down', 'DPAD_RIGHT', 0],
  ], 'the analog event first, then the D-pad press or release, at the pad\'s place in the list');

  const analog = [];
  const plain = { gamepad: { gamepads: [{ id: 'Pad', index: 0 }], listeners: { axischanged: (event) => analog.push(event.axis), buttondown: () => analog.push('down') } }, gamepadSelection: [''] };
  EmulatorAdapter.create(() => plain).alignGamepadEvents();
  plain.gamepad.listeners.axischanged({ axis: 'LEFT_STICK_X', value: 1, gamepadIndex: 0 });
  assert.deepEqual(analog, ['LEFT_STICK_X'], 'without stickAsDpad the stick stays analog');
});

test('a direction both sticks hold is let go with the last one; a pad that leaves lets go of its own (code review part 3)', () => {
  const seen = [];
  const pads = [{ id: 'A', index: 0 }, { id: 'B', index: 1 }];
  const listeners = {
    buttondown: (event) => seen.push(`${pads[event.gamepadIndex].id} down ${event.label}`),
    buttonup: (event) => seen.push(`${pads[event.gamepadIndex].id} up ${event.label}`),
    axischanged: () => {},
    disconnected: (event) => seen.push(`${event.gamepadIndex} left`),
  };
  const emulator = { gamepad: { gamepads: pads, listeners }, gamepadSelection: ['', '', '', ''] };
  EmulatorAdapter.create(() => emulator).alignGamepadEvents({ stickAsDpad: true });
  const axis = (pad, name, value) => listeners.axischanged({ axis: name, value, gamepadIndex: pad });
  axis(0, 'LEFT_STICK_X', -1);
  axis(0, 'RIGHT_STICK_X', -1);
  axis(0, 'LEFT_STICK_X', 0);
  assert.deepEqual(seen, ['A down DPAD_LEFT'], 'the right stick still holds it');
  axis(0, 'RIGHT_STICK_X', 0);
  assert.deepEqual(seen.splice(0), ['A down DPAD_LEFT', 'A up DPAD_LEFT']);

  axis(0, 'LEFT_STICK_X', -1);
  listeners.disconnected({ gamepadIndex: 0 }); // EmulatorJS takes it off its list afterwards
  pads.shift();
  axis(1, 'LEFT_STICK_X', -1); // now first in the list
  axis(1, 'LEFT_STICK_X', 0);
  assert.deepEqual(seen, ['A down DPAD_LEFT', 'A up DPAD_LEFT', '0 left', 'B down DPAD_LEFT', 'B up DPAD_LEFT']);
});

test('pause and resume do nothing while the game still loads (code review part 3)', () => {
  // As in 4.2.3: paused before the start, and no game manager to resume.
  const emulator = {
    started: false, paused: true, gameManager: undefined,
    toggle() { this.paused = !this.paused; this.gameManager.toggleMainLoop(); },
    play() { if (this.paused) this.toggle(); },
    pause() { if (!this.paused) this.toggle(); },
  };
  const adapter = EmulatorAdapter.create(() => emulator);
  adapter.pause();
  assert.doesNotThrow(() => adapter.resume());
  Object.assign(emulator, { started: true, paused: false, gameManager: { toggleMainLoop() {} } });
  adapter.pause();
  assert.equal(emulator.paused, true);
  adapter.resume();
  assert.equal(emulator.paused, false);
});

test('the adapter names the core that runs, or null', () => {
  assert.equal(EmulatorAdapter.create(() => ({ getCore: () => 'snes9x' })).coreName(), 'snes9x');
  assert.equal(EmulatorAdapter.create(() => ({ getCore: () => 'not a core!' })).coreName(), null);
  assert.equal(EmulatorAdapter.create(() => ({ getCore() { throw new Error('no'); } })).coreName(), null);
  assert.equal(EmulatorAdapter.create(() => null).coreName(), null);
});

// ---------- playerSaves (player page) ----------

class FakeNode {
  constructor(tagName = 'div', id = '') {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    this.children = [];
    this.attributes = new Map();
    this.listeners = {};
    this.textContent = '';
    this.className = '';
    const classes = new Set();
    this.classList = {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name) || this.className.split(' ').includes(name),
    };
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  querySelector() { return null; }
  focus() {}
}

function createPlayerSavesHarness({ emulator = fakeEmulator().emulator, states = [], savBytes = null, battery = null } = {}) {
  const nodes = new Map(['player-toast', 'states-overlay', 'states-list', 'states-close'].map((id) => [id, new FakeNode('div', id)]));
  const windowListeners = {};
  const requests = [];
  const frames = [];
  const intervals = [];
  let pad = null;
  const serverStates = [...states];
  const menu = { open: false };
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, method: init.method || 'GET', init });
    const pathname = url.split('?')[0];
    const params = new URLSearchParams(url.split('?')[1]);
    if (pathname === '/api/saves') return jsonResponse({ states: serverStates, savs: [] });
    if (pathname === '/api/saves/state' && init.method === 'POST') {
      return jsonResponse({ entry: { id: 'new', kind: params.get('kind') }, states: serverStates });
    }
    if (pathname === '/api/saves/state' && init.method === 'DELETE') {
      serverStates.splice(serverStates.findIndex((entry) => entry.id === params.get('id')), 1);
      return jsonResponse({ states: serverStates });
    }
    if (pathname === '/api/saves/state') return new Response(new Uint8Array([8, params.get('id').length]));
    if (pathname === '/api/saves/sav' && init.method === 'POST') return jsonResponse({ entry: { id: 's' }, savs: [] });
    if (pathname === '/api/saves/sav') return savBytes ? new Response(savBytes) : new Response('', { status: 404 });
    return new Response('', { status: 500 });
  };
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    URLSearchParams, Response, Blob, Uint8Array, ArrayBuffer, Date, Promise, Error, Number, String, Object,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: (callback) => { const handle = { callback, cleared: false }; intervals.push(handle); return handle; },
    clearInterval: (handle) => { if (handle) handle.cleared = true; },
    fetch: fetchImpl,
    document: {
      getElementById: (id) => nodes.get(id) || null,
      createElement: (tag) => new FakeNode(tag),
    },
    navigator: { getGamepads: () => [pad] },
    requestAnimationFrame: (callback) => { frames.push(callback); return frames.length; },
    cancelAnimationFrame: () => {},
    addEventListener: (type, listener) => { (windowListeners[type] ||= []).push(listener); },
    removeEventListener: (type, listener) => {
      windowListeners[type] = (windowListeners[type] || []).filter((entry) => entry !== listener);
    },
    focus: () => {},
    EJS_emulator: emulator,
    ...(battery ? { LobbyBatterySaves: { create: () => battery } } : {}),
  });
  vm.runInContext(source('savesClient.js'), context);
  vm.runInContext(source('emulatorAdapter.js'), context);
  vm.runInContext(source('playerSaves.js'), context);
  context.LobbyPlayerSaves.install({ systemId: GAME.systemId, romPath: GAME.romPath, name: 'Game', keep: '10', isMenuOpen: () => menu.open });
  const key = (name, extra = {}) => {
    const event = {
      type: 'keydown', key: name, repeat: false, stopped: false, prevented: false,
      stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...extra,
    };
    for (const listener of windowListeners.keydown || []) listener(event);
    return event;
  };
  const runFrames = () => {
    const pending = frames.splice(0);
    pending.forEach((callback) => callback());
  };
  return {
    context, nodes, requests, key, runFrames, menu,
    async tick() {
      for (const handle of intervals.filter((entry) => !entry.cleared)) await handle.callback();
    },
    setPad(buttons) { pad = { mapping: 'standard', buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })) }; },
    toast: () => nodes.get('player-toast').textContent,
    rows: () => nodes.get('states-list').children,
    overlayOpen: () => nodes.get('states-overlay').classList.contains('open'),
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('in-game Save State stores the state with a screenshot and confirms it', async () => {
  const harness = createPlayerSavesHarness();
  harness.context.EJS_onSaveState({ screenshot: undefined, format: 'png', state: new Uint8Array([5, 5]) });
  await flush();
  await flush();
  const post = harness.requests.find((request) => request.method === 'POST');
  assert.ok(post, 'posted to the save store');
  assert.equal(post.init.headers['X-Screenshot-Bytes'], '2', 'the adapter supplied the screenshot');
  assert.equal(harness.toast(), 'STATE SAVED');
});

test('Load State opens a paused overlay; Enter loads the selected state and resumes', async () => {
  const fake = fakeEmulator();
  const harness = createPlayerSavesHarness({
    emulator: fake.emulator,
    states: [
      { id: 'autosave', kind: 'autosave', savedAt: 2000, screenshot: 'png' },
      { id: '0000000001000-abcd', kind: 'manual', savedAt: 1000, screenshot: null },
    ],
  });
  harness.context.EJS_onLoadState();
  await flush();
  assert.ok(harness.overlayOpen());
  assert.ok(fake.calls.includes('pause'), 'the game is paused under the overlay');
  assert.equal(harness.rows().length, 2);
  assert.match(harness.rows()[0].children[1].textContent, /^AUTOSAVE · /);
  assert.equal(harness.rows()[0].children[0].tagName, 'IMG');
  assert.equal(harness.rows()[1].children[0].tagName, 'DIV', 'no screenshot, placeholder box');

  const blocked = harness.key('a');
  assert.ok(blocked.stopped, 'keys never reach EmulatorJS while the overlay is open');
  harness.key('ArrowDown');
  harness.key('Enter');
  await flush();
  await flush();
  assert.equal(harness.overlayOpen(), false);
  assert.deepEqual(fake.calls.find((call) => call[0] === 'load'), ['load', [8, '0000000001000-abcd'.length]]);
  assert.ok(fake.calls.includes('play'), 'the game resumes');
  assert.equal(harness.toast(), 'STATE LOADED');
});

test('deleting from the overlay needs a second press and the gamepad drives the list', async () => {
  const harness = createPlayerSavesHarness({
    states: [
      { id: '0000000000002-aaaa', kind: 'manual', savedAt: 2, screenshot: null },
      { id: '0000000000001-bbbb', kind: 'manual', savedAt: 1, screenshot: null },
    ],
  });
  harness.context.EJS_onLoadState();
  await flush();
  harness.key('Delete');
  assert.equal(harness.rows()[0].children[1].textContent, 'PRESS DEL / X AGAIN TO DELETE');
  assert.equal(harness.requests.some((request) => request.method === 'DELETE'), false);
  harness.key('x');
  await flush();
  await flush();
  assert.equal(harness.requests.filter((request) => request.method === 'DELETE').length, 1);
  assert.equal(harness.rows().length, 1);

  harness.setPad([1]);
  harness.runFrames(); // records the held button only
  assert.ok(harness.overlayOpen());
  harness.setPad([]);
  harness.runFrames();
  harness.setPad([1]);
  harness.runFrames();
  assert.equal(harness.overlayOpen(), false, 'B closes the overlay');
});

test('CLOSE closes the LOAD STATE list with the mouse, an empty one too (code review part 3)', async () => {
  const fake = fakeEmulator();
  const harness = createPlayerSavesHarness({ emulator: fake.emulator });
  harness.context.EJS_onLoadState();
  await flush();
  for (const listener of harness.nodes.get('states-close').listeners.click) listener({});
  assert.equal(harness.overlayOpen(), false);
  assert.equal(fake.calls.at(-1), 'play');
});

test('the pause menu over the LOAD STATE list has the pad; the press that closes it loads nothing (code review part 3)', async () => {
  const fake = fakeEmulator();
  const harness = createPlayerSavesHarness({
    emulator: fake.emulator,
    states: [{ id: '0000000000001-aaaa', kind: 'manual', savedAt: 1, screenshot: null }],
  });
  const loads = () => harness.requests.filter((request) => request.url.startsWith('/api/saves/state')).length;
  harness.context.EJS_onLoadState();
  await flush();
  harness.setPad([]);
  harness.runFrames();
  harness.menu.open = true;
  harness.runFrames();
  harness.setPad([0]); // RESUME
  harness.runFrames();
  harness.menu.open = false;
  harness.runFrames();
  await flush();
  assert.equal(loads(), 0);
  assert.ok(harness.overlayOpen());
  harness.setPad([]);
  harness.runFrames();
  harness.setPad([0]);
  harness.runFrames();
  assert.equal(loads(), 1, 'the next press is the list\'s');

  harness.menu.open = true;
  const plays = fake.calls.filter((call) => call === 'play').length;
  harness.context.LobbyPlayerSaves.closeStates();
  assert.equal(fake.calls.filter((call) => call === 'play').length, plays, 'the menu keeps the game paused');
});

test('a save is reported until it is on disk or has failed (code review part 3)', async () => {
  const harness = createPlayerSavesHarness();
  const saves = harness.context.LobbyPlayerSaves;
  let requestsWhenTaken = null;
  const requests = () => harness.requests.filter((request) => request.method === 'POST').length;
  const save = saves.saveState('manual', null, () => { requestsWhenTaken = requests(); });
  assert.equal(saves.isSaving(), true);
  await save;
  assert.deepEqual([requestsWhenTaken, requests()], [0, 1], 'an exit stops the game before the state goes to the disk');
  assert.equal(saves.isSaving(), false);
  const broken = fakeEmulator().emulator;
  broken.gameManager.getState = () => { throw new Error('no'); };
  const failing = createPlayerSavesHarness({ emulator: broken }).context.LobbyPlayerSaves;
  await assert.rejects(failing.saveState('manual'));
  assert.equal(failing.isSaving(), false);
});

test('without the adapter Load State explains itself instead of opening', () => {
  const harness = createPlayerSavesHarness({ emulator: {} });
  harness.context.EJS_onLoadState();
  assert.equal(harness.overlayOpen(), false);
  assert.equal(harness.toast(), 'LOADING STATES IS NOT AVAILABLE IN THIS EMULATORJS VERSION');
});

test('save files are exported to disk and the newest one is imported', async () => {
  const fake = fakeEmulator();
  let harness = createPlayerSavesHarness({ emulator: fake.emulator, savBytes: new Uint8Array([6, 6]) });
  harness.context.EJS_onSaveSave({ save: new Uint8Array([1]) });
  await flush();
  await flush();
  const post = harness.requests.find((request) => request.url.startsWith('/api/saves/sav') && request.method === 'POST');
  assert.equal(new URLSearchParams(post.url.split('?')[1]).get('file'), 'game.srm');
  assert.equal(harness.toast(), 'SAVE FILE EXPORTED');

  await harness.context.EJS_onLoadSave();
  assert.deepEqual(fake.files.get('/data/saves/game.srm'), [6, 6]);
  assert.equal(harness.toast(), 'SAVE FILE IMPORTED');

  harness = createPlayerSavesHarness({ emulator: fakeEmulator().emulator });
  await harness.context.EJS_onLoadSave();
  assert.equal(harness.toast(), 'NO EXPORTED SAVE FILE FOR THIS GAME');
});

test('CONTINUE downloads the state at once and loads it after the core ran 30 frames', async () => {
  const fake = fakeEmulator();
  fake.emulator.frames = 0;
  fake.emulator.started = true;
  const harness = createPlayerSavesHarness({ emulator: fake.emulator });
  const done = harness.context.LobbyPlayerSaves.continueFrom('autosave');
  await flush();
  assert.ok(harness.requests.some((request) => request.url.includes('id=autosave')), 'downloaded while the game boots');
  await harness.tick();
  fake.emulator.frames = 12;
  await harness.tick();
  assert.equal(fake.calls.some((call) => call[0] === 'load'), false, 'too early for some cores');
  fake.emulator.frames = 30;
  await harness.tick();
  assert.equal(await done, true);
  assert.deepEqual(fake.calls.find((call) => call[0] === 'load'), ['load', [8, 'autosave'.length]]);
  assert.equal(harness.toast(), 'CONTINUED FROM SAVE');
  const loads = fake.calls.filter((call) => call[0] === 'load').length;
  await harness.tick();
  assert.equal(fake.calls.filter((call) => call[0] === 'load').length, loads, 'loaded once');
});

test('once a cheat was on, or a marked state was loaded, every later state is marked CHEATS (1.2)', async () => {
  const start = (states = []) => {
    const fake = fakeEmulator();
    Object.assign(fake.emulator, { started: true, frames: 30, cheats: [], updateCheatUI() {} });
    Object.assign(fake.emulator.gameManager, { resetCheat() {}, setCheat() {} });
    const harness = createPlayerSavesHarness({ emulator: fake.emulator, states });
    harness.context.LobbyPlayerSaves.gameStarted();
    const marked = async () => {
      await harness.context.LobbyPlayerSaves.saveState();
      return new URLSearchParams(harness.requests.filter((request) => request.method === 'POST').at(-1).url.split('?')[1]).get('cheats');
    };
    return { harness, marked, emulator: fake.emulator };
  };
  const states = [
    { id: 'autosave', kind: 'autosave', savedAt: 2000, screenshot: null, cheats: true },
    { id: '0000000001000-abcd', kind: 'manual', savedAt: 1000, screenshot: null },
  ];

  const list = start();
  assert.equal(await list.marked(), null);
  list.harness.context.LobbyPlayerSaves.adapter.setCheats(['7E000101']);
  list.harness.context.LobbyPlayerSaves.adapter.setCheats([]);
  assert.equal(await list.marked(), '1', 'also after it is off again');

  const typed = start(); // in EmulatorJS's own menu
  typed.emulator.gameManager.setCheat(0, false, 'AAAA');
  assert.equal(await typed.marked(), null);
  typed.emulator.gameManager.setCheat(0, true, 'AAAA');
  assert.equal(await typed.marked(), '1');

  for (const [id, expected] of [['autosave', '1'], ['0000000001000-abcd', null]]) {
    const { harness, marked } = start(states);
    const done = harness.context.LobbyPlayerSaves.continueFrom(id);
    await harness.tick();
    assert.equal(await done, true);
    assert.equal(await marked(), expected, `CONTINUE from ${id}`);
  }

  const { harness, marked } = start(states);
  harness.context.EJS_onLoadState();
  await flush();
  assert.match(harness.rows()[0].children[1].textContent, /^AUTOSAVE · .* · CHEATS$/);
  assert.doesNotMatch(harness.rows()[1].children[1].textContent, /CHEATS/);
  harness.key('Enter');
  await flush();
  await flush();
  assert.equal(await marked(), '1', 'LOAD STATE');
});

test('no state is loaded over the game\'s own save before that is on disk; choosing it again in the list does (1.1)', async () => {
  let kept = false;
  let other = null;
  const battery = { beforeStateLoad: async () => kept, heldOther: () => other, unstored: () => ({ own: !other, other }) };
  const states = [1, 2].map((n) => ({ id: `000000000000${n}-aaaa`, kind: 'manual', savedAt: n, screenshot: null }));
  const start = () => {
    const fake = fakeEmulator();
    fake.emulator.frames = 30;
    fake.emulator.started = true;
    const harness = createPlayerSavesHarness({ emulator: fake.emulator, battery, states });
    return { harness, loads: () => fake.calls.filter((call) => call[0] === 'load').length };
  };
  let { harness, loads } = start();
  let done = harness.context.LobbyPlayerSaves.continueFrom('autosave');
  await harness.tick();
  assert.deepEqual([await done, loads()], [false, 0]);
  assert.equal(harness.toast(), 'NOT CONTINUED — THE GAME\'S OWN SAVE COULD NOT BE COPIED TO DISK FIRST');
  assert.equal(harness.context.LobbyPlayerSaves.unstoredText(), 'THE GAME\'S OWN SAVE OR SCORE');
  // Another game's save that the browser still held is named.
  other = 'Zelda';
  done = harness.context.LobbyPlayerSaves.continueFrom('autosave');
  await harness.tick();
  assert.equal(await done, false);
  assert.equal(harness.toast(), 'NOT CONTINUED — THE SAVE OF ANOTHER GAME (ZELDA) COULD NOT BE COPIED TO DISK FIRST');
  assert.equal(harness.context.LobbyPlayerSaves.unstoredText(), 'THE SAVE OF ANOTHER GAME (ZELDA)');
  battery.unstored = () => ({ own: true, other });
  assert.equal(harness.context.LobbyPlayerSaves.unstoredText(), 'THIS GAME\'S SAVE AND THAT OF ZELDA');
  other = null;

  harness.context.EJS_onLoadState();
  await flush();
  harness.key('Enter');
  await flush();
  assert.deepEqual([loads(), harness.overlayOpen()], [0, true]);
  assert.match(harness.toast(), /NOT ON DISK YET/);
  // Another state, or the list opened again: said again, nothing loaded.
  harness.key('ArrowDown');
  harness.key('Enter');
  await flush();
  assert.deepEqual([loads(), harness.overlayOpen()], [0, true]);
  harness.key('Escape');
  harness.context.EJS_onLoadState();
  await flush();
  for (const key of ['ArrowDown', 'Enter']) harness.key(key);
  await flush();
  assert.deepEqual([loads(), harness.overlayOpen()], [0, true]);
  harness.key('Enter');
  await flush();
  assert.deepEqual([loads(), harness.overlayOpen()], [1, false]);

  // Closed while the disk is asked: nothing is loaded any more.
  kept = true;
  ({ harness, loads } = start());
  harness.context.EJS_onLoadState();
  await flush();
  harness.key('Enter');
  harness.key('Escape');
  await flush();
  assert.equal(loads(), 0);

  ({ harness, loads } = start());
  done = harness.context.LobbyPlayerSaves.continueFrom('autosave');
  await harness.tick();
  assert.deepEqual([await done, loads()], [true, 1]);
});
