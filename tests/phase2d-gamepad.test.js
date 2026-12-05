'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const GamepadNavigation = require('../system/js/gamepadNavigation');

test('browser loads the controller adapter before the launcher authority', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'system', 'index.html'), 'utf8');
  assert.ok(html.indexOf('js/libraryDiscovery.js') >= 0);
  assert.ok(html.indexOf('js/libraryDiscovery.js') < html.indexOf('js/appState.js'));
  assert.ok(html.indexOf('js/gamepadNavigation.js') >= 0);
  assert.ok(html.indexOf('js/gamepadNavigation.js') < html.indexOf('js/appState.js'));
});

function pad({ buttons = {}, axes = [0, 0], index = 0, mapping = 'standard', connected = true } = {}) {
  const buttonList = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  for (const [buttonIndex, pressed] of Object.entries(buttons)) {
    buttonList[Number(buttonIndex)] = { pressed: !!pressed, value: pressed ? 1 : 0 };
  }
  return { buttons: buttonList, axes, index, mapping, connected };
}

test('primary and optional buttons are edge-triggered, not frame-triggered', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor({
    onPrimary: () => calls.push('primary'),
    onBack: () => calls.push('back'),
    onSurprise: () => calls.push('surprise'),
    onFavorite: () => calls.push('favorite'),
  });

  processor.update(pad(), 0);
  processor.update(pad({ buttons: { 0: true, 2: true, 3: true } }), 1);
  processor.update(pad({ buttons: { 0: true, 2: true, 3: true } }), 2);
  assert.deepEqual(calls, ['primary', 'surprise', 'favorite']);
  processor.update(pad(), 3);
  processor.update(pad({ buttons: { 0: true, 1: true } }), 4);
  assert.deepEqual(calls, ['primary', 'surprise', 'favorite', 'primary', 'back']);
});

test('held directions move immediately and repeat only after centralized timing thresholds', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor(
    { onDown: () => calls.push('down') },
    { repeatDelay: 300, repeatInterval: 100 },
  );
  const down = pad({ buttons: { 13: true } });

  processor.update(pad(), 0);
  processor.update(down, 10);
  processor.update(down, 100);
  processor.update(down, 309);
  assert.deepEqual(calls, ['down']);
  processor.update(down, 310);
  processor.update(down, 350);
  processor.update(down, 410);
  assert.deepEqual(calls, ['down', 'down', 'down']);
  processor.update(pad(), 420);
  processor.update(down, 421);
  assert.deepEqual(calls, ['down', 'down', 'down', 'down']);
});

test('a held direction\'s repeats say they are repeats', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor(
    { onDown: (event) => calls.push(event.repeat) },
    { repeatDelay: 300, repeatInterval: 100 },
  );
  const down = pad({ buttons: { 13: true } });
  processor.update(pad(), 0);
  processor.update(down, 10);
  processor.update(down, 310);
  processor.update(down, 410);
  processor.update(pad(), 420);
  processor.update(down, 430);
  assert.deepEqual(calls, [false, true, true, false]);
});

test('D-pad and intentional stick movement map to directions while drift stays neutral', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor({
    onUp: () => calls.push('up'),
    onDown: () => calls.push('down'),
    onLeft: () => calls.push('left'),
    onRight: () => calls.push('right'),
  });

  processor.update(pad(), 0);
  processor.update(pad({ axes: [0.3, -0.4] }), 1);
  assert.deepEqual(calls, []);
  processor.update(pad({ axes: [0, -0.8] }), 2);
  processor.update(pad(), 3);
  processor.update(pad({ buttons: { 15: true } }), 4);
  assert.deepEqual(calls, ['up', 'right']);
});

test('blocked input and resume reset require neutral before accepting another activation', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor({ onPrimary: () => calls.push('primary') });
  const primary = pad({ buttons: { 0: true } });

  processor.update(pad(), 0);
  processor.update(primary, 1, true);
  processor.update(primary, 2, false);
  assert.deepEqual(calls, []);
  processor.update(pad(), 3, false);
  processor.update(primary, 4, false);
  assert.deepEqual(calls, ['primary']);

  processor.reset(true);
  processor.update(primary, 5);
  processor.update(primary, 6);
  assert.deepEqual(calls, ['primary']);
  processor.update(pad(), 7);
  processor.update(primary, 8);
  assert.deepEqual(calls, ['primary', 'primary']);
});

test('runtime uses one RAF loop, the lowest standard pad, and stops cleanly on disconnect', () => {
  const frames = [];
  const listeners = {};
  let pads = [
    pad({ index: 2 }),
    pad({ index: 1, buttons: { 0: true } }),
    pad({ index: 0, mapping: '', buttons: { 0: true } }),
  ];
  const calls = [];
  const runtime = GamepadNavigation.create({
    window: {
      addEventListener(type, callback) { listeners[type] = callback; },
      removeEventListener(type) { delete listeners[type]; },
    },
    navigator: { getGamepads: () => pads },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame() {},
    actions: { onPrimary: () => calls.push('primary') },
  });

  runtime.start();
  runtime.start();
  assert.equal(frames.length, 1);
  frames.shift()(0);
  assert.equal(frames.length, 1);
  assert.deepEqual(calls, ['primary']);

  pads = [];
  listeners.gamepaddisconnected();
  frames.shift()(1);
  assert.equal(frames.length, 0);
  assert.deepEqual(calls, ['primary']);

  runtime.resume();
  assert.equal(frames.length, 0);
  runtime.destroy();
  assert.equal(listeners.gamepadconnected, undefined);
  assert.equal(listeners.gamepaddisconnected, undefined);
});

test('suspend and resume prevent a held primary button from becoming a phantom action', () => {
  const frames = [];
  const primary = pad({ buttons: { 0: true } });
  let currentPad = primary;
  let calls = 0;
  const runtime = GamepadNavigation.create({
    window: { addEventListener() {}, removeEventListener() {} },
    navigator: { getGamepads: () => [currentPad] },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame() {},
    actions: { onPrimary: () => { calls++; } },
  });

  runtime.start();
  frames.shift()(0);
  assert.equal(calls, 1);
  runtime.suspend();
  runtime.resume();
  frames.shift()(1);
  assert.equal(calls, 1);
  currentPad = pad();
  frames.shift()(2);
  currentPad = primary;
  frames.shift()(3);
  assert.equal(calls, 2);
});

test('shoulder, Select, Start and R2 map to views, the game menu, settings and search', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor({
    onPreviousView: () => calls.push('previous-view'),
    onNextView: () => calls.push('next-view'),
    onGameMenu: () => calls.push('game-menu'),
    onSettings: () => calls.push('settings'),
    onSearch: () => calls.push('search'),
  });
  processor.update(pad(), 0);
  processor.update(pad({ buttons: { 4: true } }), 1);
  processor.update(pad({ buttons: { 4: true, 5: true } }), 2);
  processor.update(pad(), 3);
  processor.update(pad({ buttons: { 8: true } }), 4);
  processor.update(pad({ buttons: { 9: true } }), 5);
  processor.update(pad({ buttons: { 7: true } }), 6);
  assert.deepEqual(calls, ['previous-view', 'next-view', 'game-menu', 'settings', 'search']);
});

test('L2 is a tap (CONTINUE) or a hold (the save picker), with the hold drawn while it runs', () => {
  const calls = [];
  const processor = GamepadNavigation.createInputProcessor({
    onContinue: () => calls.push('continue'),
    onSavePicker: () => calls.push('picker'),
    onContinueHoldStart: () => calls.push('start'),
    onContinueHoldEnd: () => calls.push('end'),
  }, { holdMs: 600 });
  const l2 = (value) => {
    const state = pad();
    state.buttons[6] = { pressed: value >= 0.5, value };
    return state;
  };
  processor.update(pad(), 0);
  processor.update(l2(0.4), 10);
  assert.deepEqual(calls, [], 'a trigger counts only past half');
  processor.update(l2(1), 20);
  processor.update(l2(1), 300);
  processor.update(pad(), 400);
  assert.deepEqual(calls, ['start', 'end', 'continue'], 'released early: a tap');

  calls.length = 0;
  processor.update(l2(1), 1000);
  processor.update(l2(1), 1599);
  assert.deepEqual(calls, ['start']);
  processor.update(l2(1), 1600);
  assert.deepEqual(calls, ['start', 'end', 'picker'], 'the hold fires while the trigger is down');
  processor.update(l2(1), 2000);
  processor.update(pad(), 2100);
  assert.deepEqual(calls, ['start', 'end', 'picker'], 'releasing after a hold does nothing more');

  calls.length = 0;
  processor.update(l2(1), 3000);
  processor.reset(true);
  assert.deepEqual(calls, ['start', 'end'], 'a reset ends the hold without an action');
});
