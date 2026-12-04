'use strict';

// The popup player's pause menu (popupMenu.js, Phase 7.9c).
const test = require('node:test');
const assert = require('node:assert/strict');
const PopupMenu = require('../system/js/popupMenu');

function fakeElement() {
  const classes = new Set();
  const listeners = {};
  return {
    hidden: false,
    textContent: '',
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    click() { for (const listener of listeners.click || []) listener({}); },
  };
}

// saves: { state: true|false, fail: true|false } or null (no adapter).
function harness({ autosave = false, saves = { state: true } } = {}) {
  const elements = new Map(['popup-menu', 'popup-menu-text', 'popup-menu-resume', 'popup-menu-save', 'popup-menu-exit']
    .map((id) => [id, fakeElement()]));
  const listeners = {};
  const timers = [];
  const calls = [];
  const win = {
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    setTimeout(callback, ms) { timers.push({ callback, ms }); return timers.length; },
    clearTimeout(id) { if (timers[id - 1]) timers[id - 1].cleared = true; },
  };
  const adapter = {
    capabilities: () => ({ state: !!saves?.state, pause: true }),
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
  };
  const api = saves ? {
    adapter,
    saveState: async (kind) => {
      calls.push(`save:${kind}`);
      if (saves.fail) throw new Error('disk full');
    },
  } : null;
  const menu = PopupMenu.install({
    win,
    doc: { getElementById: (id) => elements.get(id) || null },
    autosave,
    saves: () => api,
    demo: () => null,
    closeWindow: () => calls.push('close'),
    poll: false,
  });
  const key = (type, keyName, extra = {}) => {
    const event = { key: keyName, repeat: false, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra };
    for (const listener of listeners[type] || []) listener(event);
    return event;
  };
  const selected = () => ['resume', 'save', 'exit'].find((name) => elements.get(`popup-menu-${name}`).classList.contains('selected'));
  return { menu, elements, timers, calls, key, selected };
}

const pad = (pressed = [], axes = [0, 0, 0, 0]) => ({
  mapping: 'standard',
  axes,
  buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: pressed.includes(index), value: 0 })),
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a held Escape opens the popup\'s pause menu after 0.8 s; the game pauses and RESUME resumes it', () => {
  const h = harness();
  assert.equal(h.key('keydown', 'Escape').prevented, false, 'the key still reaches the game');
  const hold = h.timers.find((timer) => timer.ms === 800);
  assert.ok(hold);
  h.key('keyup', 'Escape');
  assert.equal(hold.cleared, true, 'let go early: nothing');

  h.key('keydown', 'Escape');
  h.timers.at(-1).callback();
  assert.equal(h.menu.isOpen(), true);
  assert.ok(h.elements.get('popup-menu').classList.contains('open'));
  assert.deepEqual(h.calls, ['pause']);
  assert.equal(h.selected(), 'resume');
  assert.equal(h.key('keydown', 'Escape', { repeat: true }).prevented, true);
  assert.equal(h.menu.isOpen(), true, 'the held Escape repeating does not close it');
  h.key('keydown', 'Enter');
  assert.equal(h.menu.isOpen(), false);
  assert.deepEqual(h.calls, ['pause', 'resume']);
});

test('the popup menu\'s EXIT closes the window; SAVE & EXIT saves a state first', async () => {
  const h = harness();
  h.menu.open();
  h.key('keydown', 'ArrowDown');
  assert.equal(h.selected(), 'save');
  h.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(h.calls, ['pause', 'resume', 'save:manual', 'close']);

  const plain = harness();
  plain.menu.open();
  plain.key('keydown', 'ArrowUp'); // wraps to EXIT
  assert.equal(plain.selected(), 'exit');
  plain.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(plain.calls, ['pause', 'close']);
  assert.match(plain.elements.get('popup-menu-text').textContent, /CLOSE THIS WINDOW/, 'in case the browser keeps it open');
});

test('with autosave on exit the popup menu has no SAVE & EXIT and EXIT saves the autosave slot', async () => {
  const h = harness({ autosave: true });
  h.menu.open();
  assert.equal(h.elements.get('popup-menu-save').hidden, true);
  h.key('keydown', 'ArrowDown');
  assert.equal(h.selected(), 'exit');
  h.key('keydown', 'Enter');
  await flush();
  assert.deepEqual(h.calls, ['pause', 'resume', 'save:autosave', 'close']);

  const noSaves = harness({ saves: null });
  noSaves.menu.open();
  assert.equal(noSaves.elements.get('popup-menu-save').hidden, true, 'no adapter: no SAVE & EXIT');
});

test('a failed save in the popup offers EXIT without saving or RESUME', async () => {
  const h = harness({ saves: { state: true, fail: true } });
  h.menu.open();
  h.elements.get('popup-menu-save').click();
  await flush();
  assert.equal(h.menu.isOpen(), true);
  assert.match(h.elements.get('popup-menu-text').textContent, /SAVE FAILED/);
  assert.equal(h.elements.get('popup-menu-save').hidden, true);
  h.elements.get('popup-menu-exit').click();
  await flush();
  assert.equal(h.calls.at(-1), 'close', 'EXIT now leaves without saving');
  assert.equal(h.calls.filter((call) => call.startsWith('save:')).length, 1);
});

test('Select+Start opens the popup menu, the pad drives it, and a held pair does not reopen it', () => {
  const h = harness();
  h.menu.pollPad([pad([8])]);
  assert.equal(h.menu.isOpen(), false, 'Select alone does nothing');
  h.menu.pollPad([null, pad([8, 9])]);
  assert.equal(h.menu.isOpen(), true, 'any standard pad');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([13])]);
  assert.equal(h.selected(), 'save', 'the D-pad walks the menu');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([], [0, -0.9, 0, 0])]);
  assert.equal(h.selected(), 'resume', 'so does the left stick');
  h.menu.pollPad([pad([8, 9])]);
  h.menu.pollPad([pad([8, 9, 1])]);
  assert.equal(h.menu.isOpen(), false, 'B resumes');
  h.menu.pollPad([pad([8, 9])]);
  assert.equal(h.menu.isOpen(), false, 'still held: no reopening');
  h.menu.pollPad([pad([])]);
  h.menu.pollPad([pad([8, 9])]);
  assert.equal(h.menu.isOpen(), true, 'a fresh press opens it');
});
